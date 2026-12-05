//! Region-selection overlays: one borderless, always-on-top window per monitor,
//! each showing a dimmed mask while the user drags a rectangle.
//!
//! The screenshots are taken *before* any window appears, so the result never
//! depends on what the screen looked like during the drag.
//!
//! Output: a PNG file under `<resourceDir()>/screenshots/`, plus the cropped image
//! written to the system clipboard so ctrl+v / the OCR button can use it.
//! Failure of any step is logged only.

use std::io::Write;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl};
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::capture::{self, Shot};
use crate::selection::{self, Selection};

/// Holds the pre-drag screenshots. `None` means "no selection in progress", which is
/// also how a late callback from a torn-down overlay recognises itself as stale.
pub struct OverlayState(pub Mutex<Option<Vec<Shot>>>);

fn close_overlays(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with("overlay-") {
            // `destroy` bypasses the main window's close-to-tray interception.
            let _ = window.destroy();
        }
    }
}

fn take_shots(app: &AppHandle) -> Option<Vec<Shot>> {
    let state = app.state::<OverlayState>();
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

fn store_shots(app: &AppHandle, shots: Vec<Shot>) {
    let state = app.state::<OverlayState>();
    // Bind the guard to a local so it drops before `state`; edition 2021
    // temporary lifetimes otherwise outlive the `state` borrow (E0597).
    let mut guard = match state.0.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    *guard = Some(shots);
}

/// Capture every monitor and put a mask window on each one.
pub fn start(app: &AppHandle) {
    // A second hotkey press means "start over": drop the old masks and re-capture.
    close_overlays(app);
    let _ = take_shots(app);

    let shots = match capture::capture_all_monitors() {
        Ok(shots) => shots,
        Err(message) => {
            log::error!("[Overlay] capture failed: {message}");
            return;
        }
    };

    let infos: Vec<capture::MonitorInfo> = shots.iter().map(|shot| shot.info.clone()).collect();
    let focused_index = capture::pick_monitor(&infos, capture::cursor_position());
    store_shots(app, shots);

    for index in 0..infos.len() {
        let info = &infos[index];
        let label = format!("overlay-{index}");
        let url = WebviewUrl::App(format!("overlay.html?m={index}").into());

        let built = tauri::WebviewWindowBuilder::new(app, &label, url)
            .title("选择区域")
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .visible(false)
            .focused(focused_index == Some(index))
            .build();

        match built {
            Ok(window) => {
                // Physical pixels keep mixed-DPI setups from drifting.
                if let Err(error) = window.set_position(PhysicalPosition::new(info.x, info.y)) {
                    log::error!("[Overlay] set_position failed for {}: {error}", label);
                }
                if let Err(error) = window.set_size(PhysicalSize::new(info.width, info.height)) {
                    log::error!(
                        "[Overlay] set_size failed for {} to {}x{}: {error}",
                        label,
                        info.width,
                        info.height
                    );
                }
                let _ = window.show();
                // Diagnose: what did the window actually end up as?
                match (window.outer_position(), window.outer_size(), window.inner_size()) {
                    (Ok(pos), Ok(osize), Ok(isize)) => log::info!(
                        "[Overlay] {} actual: pos=({},{}) outer={}x{} inner={}x{} (requested {}x{} @ {}x{} scale={})",
                        label, pos.x, pos.y, osize.width, osize.height, isize.width, isize.height,
                        info.width, info.height, info.x, info.y, info.scale
                    ),
                    _ => log::info!("[Overlay] {} actual: could not read geometry", label),
                }
            }
            Err(error) => {
                log::error!("[Overlay] failed to create overlay-{index}: {error}");
                close_overlays(app);
                let _ = take_shots(app);
                return;
            }
        }
    }
}

/// Encode `image` as PNG bytes.
fn encode_png(image: &image::RgbaImage) -> Result<Vec<u8>, String> {
    let mut buffer = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image.clone())
        .write_to(&mut buffer, image::ImageFormat::Png)
        .map_err(|error| format!("截图失败：PNG 编码出错：{error}"))?;
    Ok(buffer.into_inner())
}

/// Write the cropped RGBA image to the system clipboard. Failure must never block
/// the PNG save, so this is best-effort: log only.
fn write_clipboard_image(app: &AppHandle, image: &image::RgbaImage) {
    let img = tauri::image::Image::new_owned(image.as_raw().clone(), image.width(), image.height());
    if let Err(error) = app.clipboard().write_image(&img) {
        log::error!("[Overlay] clipboard write failed: {error}");
    }
}

/// `<resourceDir()>/screenshots/`, created on demand.
fn screenshots_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .resource_dir()
        .map_err(|error| format!("无法解析 resourceDir：{error}"))?
        .join("screenshots");
    std::fs::create_dir_all(&dir).map_err(|error| format!("创建 screenshots 目录失败：{error}"))?;
    Ok(dir)
}

fn finish(app: &AppHandle, index: usize, sel: Selection, whole: bool) {
    // Late callback (overlay already torn down): ignore silently.
    let Some(shots) = take_shots(app) else {
        return;
    };
    close_overlays(app);

    let Some(shot) = shots.get(index) else {
        return;
    };
    let (width, height) = (shot.image.width(), shot.image.height());
    let rect = if whole {
        selection::whole_screen(&sel, width, height)
    } else {
        match selection::to_physical(&sel, width, height) {
            Some(rect) => rect,
            // Degenerate drag: treat as "no selection", not an error.
            None => return,
        }
    };

    let cropped = match capture::crop_shot(shot, rect) {
        Ok(image) => image,
        Err(message) => {
            log::error!("[Overlay] crop failed: {message}");
            return;
        }
    };

    let now = chrono::Local::now();
    let file_name = format!("{}.png", now.format("%Y%m%d-%H%M%S"));

    let bytes = match encode_png(&cropped) {
        Ok(bytes) => bytes,
        Err(message) => {
            log::error!("[Overlay] {message}");
            return;
        }
    };

    write_clipboard_image(app, &cropped);

    let dir = match screenshots_dir(app) {
        Ok(dir) => dir,
        Err(message) => {
            log::error!("[Overlay] {message}");
            return;
        }
    };

    let path = dir.join(&file_name);
    match std::fs::File::create(&path).and_then(|mut file| file.write_all(&bytes)) {
        Ok(()) => {
            log::info!("[Overlay] saved screenshot to {}", path.display());
        }
        Err(error) => log::error!("[Overlay] failed to write {}: {error}", path.display()),
    }
}

pub fn cancel(app: &AppHandle) {
    close_overlays(app);
    let _ = take_shots(app);
}

/// Runs on a worker thread: `finish` destroys the calling overlay window, so doing it
/// inline would kill the IPC response before the webview could receive it.
#[tauri::command]
pub fn overlay_selection(
    app: AppHandle,
    index: usize,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    dpr: f64,
    whole: bool,
) {
    let sel = Selection { x, y, w, h, dpr };
    std::thread::spawn(move || finish(&app, index, sel, whole));
}

#[tauri::command]
pub fn overlay_cancel(app: AppHandle) {
    std::thread::spawn(move || cancel(&app));
}


