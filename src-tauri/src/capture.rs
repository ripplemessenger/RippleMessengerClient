//! Screen capture for the global-hotkey screenshot (feature 1).
//!
//! Windows reports monitor geometry and the cursor position in the same physical
//! virtual-desktop space, so both sides of the comparison below stay in physical
//! pixels — never mix in logical/DIP coordinates here.

use xcap::Monitor;

/// Geometry of one monitor, in physical pixels.
#[derive(Clone, Debug)]
pub struct MonitorInfo {
    pub name: String,
    pub is_primary: bool,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    /// Windows display scale for this monitor (1.0, 1.5, 2.0 …).
    pub scale: f64,
}

/// One monitor together with the pixels captured from it (taken up front).
pub struct Shot {
    pub info: MonitorInfo,
    pub image: image::RgbaImage,
}

/// Index of the monitor under the cursor, falling back to the primary one.
pub fn pick_monitor(monitors: &[MonitorInfo], cursor: Option<(i32, i32)>) -> Option<usize> {
    if monitors.is_empty() {
        return None;
    }

    if let Some((cx, cy)) = cursor {
        let hit = monitors.iter().position(|monitor| {
            let right = i64::from(monitor.x) + i64::from(monitor.width);
            let bottom = i64::from(monitor.y) + i64::from(monitor.height);
            i64::from(cx) >= i64::from(monitor.x)
                && i64::from(cx) < right
                && i64::from(cy) >= i64::from(monitor.y)
                && i64::from(cy) < bottom
        });
        if let Some(index) = hit {
            return Some(index);
        }
    }

    Some(
        monitors
            .iter()
            .position(|monitor| monitor.is_primary)
            .unwrap_or(0),
    )
}

/// Read one monitor's geometry, falling back to zeros for individual getter failures.
fn monitor_info(monitor: &Monitor) -> MonitorInfo {
    MonitorInfo {
        name: monitor.name().unwrap_or_default(),
        is_primary: monitor.is_primary().unwrap_or(false),
        x: monitor.x().unwrap_or(0),
        y: monitor.y().unwrap_or(0),
        width: monitor.width().unwrap_or(0),
        height: monitor.height().unwrap_or(0),
        scale: f64::from(monitor.scale_factor().unwrap_or(1.0)),
    }
}

/// Capture every monitor once, up front, so a selection never depends on what the
/// screen looks like while the user is still dragging.
pub fn capture_all_monitors() -> Result<Vec<Shot>, String> {
    let monitors = Monitor::all().map_err(|error| format!("截图失败：{error}"))?;
    let mut shots = Vec::with_capacity(monitors.len());
    let mut last_error = String::new();

    for monitor in &monitors {
        match monitor.capture_image() {
            Ok(image) => shots.push(Shot {
                info: monitor_info(monitor),
                image,
            }),
            Err(error) => last_error = format!("截图失败：{error}"),
        }
    }

    if shots.is_empty() {
        return Err(if last_error.is_empty() {
            "没有检测到可用显示器".to_string()
        } else {
            last_error
        });
    }
    for shot in &shots {
        log::debug!(
            "[Capture] {} at ({},{}) {}x{} scale={}",
            shot.info.name,
            shot.info.x,
            shot.info.y,
            shot.info.width,
            shot.info.height,
            shot.info.scale
        );
    }
    Ok(shots)
}

/// Cursor position in physical pixels of the virtual desktop.
pub fn cursor_position() -> Option<(i32, i32)> {
    let mut point = windows::Win32::Foundation::POINT::default();
    // SAFETY: GetCursorPos only writes into the provided POINT.
    unsafe { windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut point) }.ok()?;
    Some((point.x, point.y))
}

/// Cut `rect` (physical pixels) out of an already-captured monitor.
pub fn crop_shot(shot: &Shot, rect: (u32, u32, u32, u32)) -> Result<image::RgbaImage, String> {
    let (x, y, width, height) = rect;
    if width == 0 || height == 0 {
        return Err("选区为空，请重新按热键".to_string());
    }
    Ok(image::imageops::crop_imm(&shot.image, x, y, width, height).to_image())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(name: &str, primary: bool, x: i32, y: i32, w: u32, h: u32) -> MonitorInfo {
        MonitorInfo {
            name: name.into(),
            is_primary: primary,
            x,
            y,
            width: w,
            height: h,
            scale: 1.0,
        }
    }

    fn two_screens() -> Vec<MonitorInfo> {
        vec![
            monitor("DISPLAY1", true, 0, 0, 2560, 1440),
            monitor("DISPLAY2", false, 2560, 0, 1920, 1080),
        ]
    }

    #[test]
    fn picks_the_monitor_under_the_cursor() {
        assert_eq!(pick_monitor(&two_screens(), Some((10, 10))), Some(0));
        assert_eq!(pick_monitor(&two_screens(), Some((3000, 500))), Some(1));
    }

    #[test]
    fn picks_at_the_exact_edges() {
        assert_eq!(pick_monitor(&two_screens(), Some((2559, 1439))), Some(0));
        assert_eq!(pick_monitor(&two_screens(), Some((2560, 0))), Some(1));
    }

    #[test]
    fn falls_back_to_primary_when_cursor_is_off_every_monitor() {
        assert_eq!(pick_monitor(&two_screens(), Some((-500, -500))), Some(0));
        assert_eq!(pick_monitor(&two_screens(), None), Some(0));
    }

    #[test]
    fn falls_back_to_first_when_no_primary_is_flagged() {
        let screens = vec![monitor("A", false, 0, 0, 800, 600)];
        assert_eq!(pick_monitor(&screens, Some((5000, 5000))), Some(0));
    }

    #[test]
    fn empty_list_has_no_choice() {
        assert_eq!(pick_monitor(&[], Some((1, 1))), None);
    }

    #[test]
    fn crop_keeps_the_requested_size() {
        let shot = Shot {
            info: monitor("TEST", true, 0, 0, 100, 80),
            image: image::RgbaImage::new(100, 80),
        };
        let cropped = crop_shot(&shot, (10, 10, 30, 20)).unwrap();
        assert_eq!((cropped.width(), cropped.height()), (30, 20));
    }

    #[test]
    fn empty_rect_is_an_error() {
        let shot = Shot {
            info: monitor("TEST", true, 0, 0, 100, 80),
            image: image::RgbaImage::new(100, 80),
        };
        let error = crop_shot(&shot, (10, 10, 0, 20)).unwrap_err();
        assert!(error.contains("选区为空"), "实际：{error}");
    }
}
