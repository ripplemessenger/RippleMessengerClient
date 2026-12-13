use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri_plugin_log::{
    log::{self, LevelFilter},
    Builder as LogBuilder, RotationStrategy, Target, TargetKind,
};

mod sync_server;

// Feature 1: global-hotkey region screenshot. Screen capture + selection maths +
// per-monitor overlay windows. Windows-only (xcap / WinRT cursor).
#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod overlay;
#[cfg(windows)]
mod selection;

/* ── constants ─────────────────────────────────────────────── */
const FLASH_INTERVAL_MS: u64 = 600;
const TRAY_ID: &str = "main_tray";
const MAIN_WINDOW_LABEL: &str = "main";

/* ── shared state ──────────────────────────────────────────── */
static IS_FLASHING: AtomicBool = AtomicBool::new(false);
static FLASH_TASK: Mutex<Option<tokio::task::AbortHandle>> = Mutex::new(None);
/// Flash icon queue: (session_key, sender address, avatar PNG bytes; empty bytes = no avatar → default alert icon)
/// session_key = `private:<addr>` or `group:<hash>` — the single source of truth for tray-click navigation.
static FLASH_ICONS: Mutex<Vec<(String, String, Vec<u8>)>> = Mutex::new(Vec::new());

/// true  = close → hide to tray (default)
/// false = close → quit the app
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);

/// true  = start hidden in tray, no window shown
/// false = show window normally (default)
static START_MINIMIZED: AtomicBool = AtomicBool::new(false);

/* ── helpers (non-command, reusable by tray callbacks) ─────── */
fn get_normal_icon(app: &AppHandle) -> Option<Image<'_>> {
    app.default_window_icon()
        .cloned()
        .or_else(|| Image::from_bytes(include_bytes!("../icons/icon.png")).ok())
}

fn refresh_tray_menu_internal(app: &AppHandle) {
    let flashing = IS_FLASHING.load(Ordering::SeqCst);

    let show = match MenuItem::with_id(app, "show", "Show", true, None::<String>) {
        Ok(item) => item,
        Err(e) => {
            log::warn!("Failed to create 'show' menu item: {}", e);
            return;
        }
    };
    let quit = match MenuItem::with_id(app, "quit", "Quit", true, None::<String>) {
        Ok(item) => item,
        Err(e) => {
            log::warn!("Failed to create 'quit' menu item: {}", e);
            return;
        }
    };

    let menu = if flashing {
        let stop = match MenuItem::with_id(app, "stop_flash", "Stop flash", true, None::<String>) {
            Ok(item) => item,
            Err(e) => {
                log::warn!("Failed to create 'stop_flash' menu item: {}", e);
                return;
            }
        };
        match Menu::with_items(app, &[&show, &stop, &quit]) {
            Ok(m) => m,
            Err(e) => {
                log::warn!("Failed to build tray menu: {}", e);
                return;
            }
        }
    } else {
        match Menu::with_items(app, &[&show, &quit]) {
            Ok(m) => m,
            Err(e) => {
                log::warn!("Failed to build tray menu: {}", e);
                return;
            }
        }
    };

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Err(e) = tray.set_menu(Some(menu)) {
            log::warn!("Failed to set tray menu: {}", e);
        }
    }
}

async fn start_message_flash_internal(
    app: &AppHandle,
    session_key: String,
    sender: String,
    icon: Vec<u8>,
) {
    // Upsert sender into the flash icon queue (newest message wins the icon)
    {
        let mut icons = match FLASH_ICONS.lock() {
            Ok(i) => i,
            Err(poisoned) => poisoned.into_inner(),
        };
        match icons.iter_mut().find(|(_, s, _)| *s == sender) {
            Some(entry) => {
                entry.0 = session_key;
                entry.2 = icon;
            }
            None => icons.push((session_key, sender, icon)),
        }
    }

    // Abort any existing flash task before starting a new one
    {
        let mut task = match FLASH_TASK.lock() {
            Ok(t) => t,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(handle) = task.take() {
            handle.abort();
        }
    }

    if IS_FLASHING.load(Ordering::SeqCst) {
        IS_FLASHING.store(false, Ordering::SeqCst);
    }

    IS_FLASHING.store(true, Ordering::SeqCst);
    refresh_tray_menu_internal(app);

    let tray = match app.tray_by_id(TRAY_ID) {
        Some(t) => t,
        None => {
            log::warn!("Tray '{}' not found, cannot start flash", TRAY_ID);
            IS_FLASHING.store(false, Ordering::SeqCst);
            return;
        }
    };

    // Use include_bytes! directly — 'static byte slices, no lifetime issues
    let normal_icon_bytes: &'static [u8] = include_bytes!("../icons/icon.png");
    let alert_icon_bytes: &'static [u8] = include_bytes!("../icons/tray-alert.png");

    let tray_clone = tray.clone();
    let handle = tokio::spawn(async move {
        // Cycle through senders: icon[0], normal, icon[1], normal, ...
        let mut step: u64 = 0;
        while IS_FLASHING.load(Ordering::SeqCst) {
            let icons = match FLASH_ICONS.lock() {
                Ok(i) => i.clone(),
                Err(poisoned) => poisoned.into_inner().clone(),
            };
            let icon_bytes: &[u8] = if icons.is_empty() {
                alert_icon_bytes
            } else if step.is_multiple_of(2) {
                let sender_icon = &icons[(step / 2) as usize % icons.len()].2;
                if sender_icon.is_empty() {
                    alert_icon_bytes
                } else {
                    sender_icon
                }
            } else {
                normal_icon_bytes
            };
            if let Ok(ic) = Image::from_bytes(icon_bytes) {
                if let Err(e) = tray_clone.set_icon(Some(ic)) {
                    log::warn!("Failed to set tray icon during flash: {}", e);
                }
            }
            step += 1;
            tokio::time::sleep(Duration::from_millis(FLASH_INTERVAL_MS)).await;
        }
        // Restore normal icon when flash stops
        if let Ok(ic) = Image::from_bytes(normal_icon_bytes) {
            if let Err(e) = tray_clone.set_icon(Some(ic)) {
                log::warn!("Failed to restore tray icon: {}", e);
            }
        }
    });

    let mut task = match FLASH_TASK.lock() {
        Ok(t) => t,
        Err(poisoned) => poisoned.into_inner(),
    };
    *task = Some(handle.abort_handle());
}

#[tauri::command]
async fn start_message_flash(app: AppHandle, session_key: String, sender: String, icon: Vec<u8>) {
    start_message_flash_internal(&app, session_key, sender, icon).await;
}

/// Return the distinct session keys currently flashing (`private:<addr>` / `group:<hash>`).
/// Single source of truth for tray-click navigation — the frontend no longer keeps its own copy.
#[tauri::command]
fn get_flashing_sessions() -> Vec<String> {
    let icons = match FLASH_ICONS.lock() {
        Ok(i) => i,
        Err(poisoned) => poisoned.into_inner(),
    };
    let mut keys: Vec<String> = icons.iter().map(|(k, _, _)| k.clone()).collect();
    keys.sort();
    keys.dedup();
    keys
}

fn stop_message_flash_internal(app: &AppHandle) {
    if !IS_FLASHING.load(Ordering::SeqCst) {
        return;
    }
    IS_FLASHING.store(false, Ordering::SeqCst);

    // Abort the flash task if running
    let mut task = match FLASH_TASK.lock() {
        Ok(t) => t,
        Err(poisoned) => poisoned.into_inner(),
    };
    if let Some(handle) = task.take() {
        handle.abort();
    }

    // Clear the flash icon queue
    if let Ok(mut icons) = FLASH_ICONS.lock() {
        icons.clear();
    }

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Some(icon) = get_normal_icon(app) {
            if let Err(e) = tray.set_icon(Some(icon)) {
                log::warn!("Failed to restore tray icon on stop: {}", e);
            }
        }
    }
    refresh_tray_menu_internal(app);
}

#[tauri::command]
fn stop_message_flash(app: AppHandle) {
    stop_message_flash_internal(&app);
}

fn show_main_window_internal(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        // Tell the frontend the user clicked the tray, so it can decide where to
        // navigate (single flashing session → open it; multiple → chat page).
        // We do NOT stop the flash here: it should only clear when the user
        // actually opens the conversation (handled by the JS session-load path).
        let _ = window.emit("tray-show-requested", ());
        if let Err(e) = window.unminimize() {
            log::warn!("Failed to unminimize window: {}", e);
        }
        if let Err(e) = window.show() {
            log::warn!("Failed to show window: {}", e);
        }
        if let Err(e) = window.set_focus() {
            log::warn!("Failed to focus window: {}", e);
        }
    }
}

/// Left-click tray: toggle window show/hide.
/// While flashing (new message pending) keep the old behaviour: always show.
static LAST_TOGGLE_MS: AtomicU64 = AtomicU64::new(0);

fn toggle_main_window_internal(app: &AppHandle) {
    // Debounce: Windows tray can emit two Click events for one physical click.
    // Without this, the first shows the window and the second hides it → "flash".
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let last = LAST_TOGGLE_MS.swap(now_ms, Ordering::SeqCst);
    if now_ms.saturating_sub(last) < 300 {
        return;
    }

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        if IS_FLASHING.load(Ordering::SeqCst) {
            show_main_window_internal(app);
            return;
        }
        if window.is_visible().unwrap_or(false) {
            if let Err(e) = window.hide() {
                log::warn!("Failed to hide window on toggle: {}", e);
            }
        } else {
            let _ = window.emit("tray-show-requested", ());
            if let Err(e) = window.unminimize() {
                log::warn!("Failed to unminimize window: {}", e);
            }
            if let Err(e) = window.show() {
                log::warn!("Failed to show window: {}", e);
            }
            if let Err(e) = window.set_focus() {
                log::warn!("Failed to focus window: {}", e);
            }
        }
    }
}

/// Toggle the "close to tray" behaviour from the frontend.
/// Returns the new value so the UI can stay in sync.
#[tauri::command]
fn set_close_to_tray(close_to_tray: bool) -> bool {
    CLOSE_TO_TRAY.store(close_to_tray, Ordering::SeqCst);
    close_to_tray
}

/// Toggle "start minimized to tray" behaviour.
/// Persists to a file so the setting survives app restarts.
#[tauri::command]
fn set_start_minimized(app: AppHandle, start_minimized: bool) -> bool {
    START_MINIMIZED.store(start_minimized, Ordering::SeqCst);
    // Persist to file
    if let Ok(path) = settings_path(&app) {
        let _ = fs::write(&path, start_minimized.to_string());
    }
    start_minimized
}

/// Read the persisted start-minimized setting from disk.
fn read_start_minimized(app: &AppHandle) -> bool {
    if let Ok(path) = settings_path(app) {
        if let Ok(content) = fs::read_to_string(&path) {
            return content.trim() == "true";
        }
    }
    false
}

/// Get the path to the settings file in the app config directory.
fn settings_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    let config_dir = app.path().app_config_dir()?;
    Ok(config_dir.join("settings.json"))
}

pub fn setup_tray(app: &App) -> tauri::Result<()> {
    let handle = app.handle();

    let show_item = MenuItem::with_id(handle, "show", "Show", true, None::<String>)?;
    let quit_item = MenuItem::with_id(handle, "quit", "Quit", true, None::<String>)?;

    let menu = Menu::with_items(handle, &[&show_item, &quit_item])?;

    let tray_icon = app
        .default_window_icon()
        .cloned()
        .or_else(|| Image::from_bytes(include_bytes!("../icons/icon.png")).ok())
        .expect("No default window icon and failed to load fallback icon for tray");

    let _tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(tray_icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("RippleMessenger")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button, .. } = event {
                if button == MouseButton::Left {
                    toggle_main_window_internal(tray.app_handle());
                }
            }
        })
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "show" => show_main_window_internal(app_handle),
            "stop_flash" => stop_message_flash_internal(app_handle),
            "quit" => app_handle.exit(0),
            _ => {}
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Start the LAN sync server (axum HTTP + mDNS broadcast).
/// Called from JS when the user enables sync or on app startup.
///
/// Runs the axum server on a DEDICATED thread with its own multi-thread tokio
/// runtime. This is required because `tokio::spawn` inside a Tauri async command
/// spawns a task on Tauri's per-command runtime, which is torn down when the
/// command returns — dropping the server task before it binds the port.
/// (The mDNS daemon is a separate OS thread, so it survives; the axum serve task
/// does not. Symptom: mDNS on UDP 5353 is up but TCP 52343 never binds.)
#[tauri::command]
fn start_sync_server(app: AppHandle, address: String) -> Result<String, String> {
    let handle = app.clone();
    std::thread::Builder::new()
        .name("sync-server".to_string())
        .spawn(move || {
            let rt = tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
                .expect("failed to build sync-server tokio runtime");
            if let Err(e) =
                rt.block_on(async move { sync_server::start_sync_server(handle, address).await })
            {
                log::error!("[SyncServer] Failed to start: {}", e);
            }
        })
        .map_err(|e| format!("failed to spawn sync-server thread: {}", e))?;
    Ok("started".to_string())
}

#[tauri::command]
fn set_sync_pubkey(pubkey: String) -> Result<String, String> {
    let mut guard = sync_server::SYNC_PUBKEY.lock().map_err(|e| e.to_string())?;
    *guard = Some(pubkey);
    Ok("ok".to_string())
}

#[cfg(windows)]
mod ocr;

/// OCR command: recognize text from a base64-encoded image (clipboard path).
/// Blocks on WinRT calls, so it runs on `spawn_blocking`. Errors are logged
/// here; the frontend logs the returned message too (never swallows).
#[cfg(windows)]
#[tauri::command]
async fn ocr_from_png_b64(
    b64: String,
    lang: Option<String>,
) -> Result<ocr::types::OcrOutcome, String> {
    let result = tauri::async_runtime::spawn_blocking(move || ocr::recognize_png_b64(&b64, lang))
        .await
        .unwrap_or_else(|error| Err(format!("识别失败：{error}")));
    if let Err(error) = &result {
        log::error!("[ocr_from_png_b64] {}", error);
    }
    result
}

#[cfg(not(windows))]
#[tauri::command]
async fn ocr_from_png_b64(_b64: String, _lang: Option<String>) -> Result<(), String> {
    Err("OCR 仅支持 Windows".to_string())
}

/* ── feature 1: global-hotkey region screenshot ─────────────── */

/// Tried in order; the first one nobody else owns wins. The rest are ignored.
const HOTKEY_CANDIDATES: [&str; 3] = ["Ctrl+Alt+O", "Ctrl+Alt+Q", "Ctrl+Alt+F9"];

/// Track which hotkey is currently registered (for re-registration on change).
static ACTIVE_HOTKEY: Mutex<Option<String>> = Mutex::new(None);

/// Read the persisted screenshot hotkey from disk.
fn read_screenshot_hotkey(app: &AppHandle) -> Option<String> {
    let config_dir = app.path().app_config_dir().ok()?;
    let path = config_dir.join("screenshot_hotkey.txt");
    fs::read_to_string(&path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Write the screenshot hotkey to disk.
fn write_screenshot_hotkey(app: &AppHandle, hotkey: &str) {
    if let Ok(config_dir) = app.path().app_config_dir() {
        let path = config_dir.join("screenshot_hotkey.txt");
        let _ = fs::write(&path, hotkey);
    }
}

fn register_screenshot_hotkey(app: &AppHandle) {
    // First try the persisted hotkey (if any)
    if let Some(persisted) = read_screenshot_hotkey(app) {
        if app.global_shortcut().register(persisted.as_str()).is_ok() {
            log::info!("[Hotkey] screenshot hotkey registered (persisted): {persisted}");
            *ACTIVE_HOTKEY.lock().unwrap() = Some(persisted);
            return;
        }
        log::warn!("[Hotkey] persisted hotkey {persisted} 被占用，尝试候选列表");
    }

    // Fall back to the hardcoded candidates
    for (index, candidate) in HOTKEY_CANDIDATES.iter().enumerate() {
        if app.global_shortcut().register(*candidate).is_ok() {
            if index > 0 {
                log::warn!(
                    "[Hotkey] {primary} 被占用，改用 {candidate}",
                    primary = HOTKEY_CANDIDATES[0]
                );
            }
            log::info!("[Hotkey] screenshot hotkey registered: {candidate}");
            *ACTIVE_HOTKEY.lock().unwrap() = Some(candidate.to_string());
            return;
        }
    }
    log::error!(
        "[Hotkey] 全局热键注册失败（{} 都被占用），热键截图不可用",
        HOTKEY_CANDIDATES.join(" / ")
    );
}

/// Change the screenshot hotkey from the frontend.
/// Unregisters the current hotkey, registers the new one, and persists it.
#[tauri::command]
fn set_screenshot_hotkey(app: AppHandle, hotkey: String) -> Result<bool, String> {
    // Unregister the current hotkey
    if let Some(current) = ACTIVE_HOTKEY.lock().unwrap().take() {
        let _ = app.global_shortcut().unregister(current.as_str());
    }

    // Register the new hotkey
    if app.global_shortcut().register(hotkey.as_str()).is_ok() {
        *ACTIVE_HOTKEY.lock().unwrap() = Some(hotkey.clone());
        write_screenshot_hotkey(&app, &hotkey);
        log::info!("[Hotkey] screenshot hotkey changed to: {hotkey}");
        Ok(true)
    } else {
        log::error!("[Hotkey] 无法注册热键 {hotkey}（被占用）");
        Err(format!("热键 {hotkey} 被其他应用占用"))
    }
}

/// Get the currently registered screenshot hotkey.
#[tauri::command]
fn get_screenshot_hotkey() -> Option<String> {
    ACTIVE_HOTKEY.lock().unwrap().clone()
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            setup_tray(app).map_err(|e| format!("Failed to setup tray: {}", e))?;

            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                // Read persisted setting from disk (survives restarts)
                let start_min = read_start_minimized(app.handle());
                if start_min {
                    START_MINIMIZED.store(true, Ordering::SeqCst);
                    if let Err(e) = window.hide() {
                        log::warn!("Failed to hide window on startup: {}", e);
                    }
                }

                window.clone().on_window_event(move |event| {
                    // NOTE: We deliberately do NOT stop the flash on window focus.
                    // The flash (and badge) should only clear when the user
                    // actually opens the conversation (handled by the JS
                    // session-load path). Showing the window (taskbar / Alt+Tab /
                    // tray) is not enough — the user may still be on bulletin /
                    // settings and needs the reminder.
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if CLOSE_TO_TRAY.load(Ordering::SeqCst) {
                            // Hide to tray (default)
                            api.prevent_close();
                            if let Err(e) = window.hide() {
                                log::warn!("Failed to hide window on close: {}", e);
                            }
                        }
                        // else: do nothing → window closes and app quits
                    }
                });
            }
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_single_instance::init(
                |app_handle, _args, _cwd| {
                    if let Some(window) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                },
            ))?;

            // Feature 1: global-hotkey region screenshot. Register the hotkey and
            // stash the pre-drag screenshots state before any overlay window exists.
            #[cfg(windows)]
            {
                app.manage(overlay::OverlayState(Mutex::new(None)));
                register_screenshot_hotkey(app.handle());
            }

            Ok(())
        })
        .plugin(
            LogBuilder::new()
                .level_for("sqlx", LevelFilter::Warn)
                .level_for("sqlx::query", LevelFilter::Off)
                .level_for("sqlx::sqlite", LevelFilter::Off)
                .targets([Target::new(TargetKind::LogDir { file_name: None })])
                .rotation_strategy(RotationStrategy::KeepSome(5))
                .build(),
        )
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // Feature 2: read the system clipboard image natively (the webview's
        // navigator.clipboard.read() does not expose images copied from external
        // Windows apps). Backs the 公告发布页「图片转文本」 button.
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        // Feature 1: global hotkey → region-selection overlay → save PNG.
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        #[cfg(windows)]
                        {
                            overlay::start(app);
                        }
                        #[cfg(not(windows))]
                        {
                            let _ = app;
                        }
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            start_message_flash,
            stop_message_flash,
            get_flashing_sessions,
            set_close_to_tray,
            set_start_minimized,
            set_screenshot_hotkey,
            get_screenshot_hotkey,
            start_sync_server,
            set_sync_pubkey,
            sync_server::sync_auth_response,
            sync_server::sync_verify_response,
            sync_server::sync_device_response,
            ocr_from_png_b64,
            #[cfg(windows)]
            overlay::overlay_selection,
            #[cfg(windows)]
            overlay::overlay_cancel
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
