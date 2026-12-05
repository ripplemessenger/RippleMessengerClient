//! Overlay selection maths: CSS pixels inside an overlay window → physical pixels
//! of that monitor's screenshot. Mixed-DPI setups make this the only safe conversion
//! point, so it stays pure and unit-tested.

/// A rectangle dragged inside an overlay window, in that window's CSS pixels.
pub struct Selection {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// `window.devicePixelRatio` of the overlay: the monitor's scale factor.
    pub dpr: f64,
}

fn scale_clamp(value: f64, scale: f64, limit: u32) -> u32 {
    let scaled = (value * scale).round();
    scaled.clamp(0.0, f64::from(limit)) as u32
}

/// CSS rectangle → physical `(x, y, w, h)` inside `image_w × image_h`, or `None` when empty.
pub fn to_physical(sel: &Selection, image_w: u32, image_h: u32) -> Option<(u32, u32, u32, u32)> {
    let scale = if sel.dpr > 0.0 { sel.dpr } else { 1.0 };
    let left = scale_clamp(sel.x, scale, image_w);
    let top = scale_clamp(sel.y, scale, image_h);
    let right = scale_clamp(sel.x + sel.w, scale, image_w);
    let bottom = scale_clamp(sel.y + sel.h, scale, image_h);

    let width = right.saturating_sub(left);
    let height = bottom.saturating_sub(top);
    if width == 0 || height == 0 {
        return None;
    }
    Some((left, top, width, height))
}

/// "Click without dragging" selects the whole screen.
pub fn whole_screen(_sel: &Selection, image_w: u32, image_h: u32) -> (u32, u32, u32, u32) {
    (0, 0, image_w, image_h)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sel(x: f64, y: f64, w: f64, h: f64, dpr: f64) -> Selection {
        Selection { x, y, w, h, dpr }
    }

    #[test]
    fn scales_by_dpr() {
        assert_eq!(
            to_physical(&sel(0.0, 0.0, 100.0, 100.0, 1.5), 3840, 2160),
            Some((0, 0, 150, 150))
        );
        assert_eq!(
            to_physical(&sel(10.0, 20.0, 100.0, 50.0, 1.0), 1920, 1080),
            Some((10, 20, 100, 50))
        );
    }

    #[test]
    fn rounds_instead_of_truncating() {
        assert_eq!(
            to_physical(&sel(0.0, 0.0, 10.4, 10.6, 1.5), 3840, 2160),
            Some((0, 0, 16, 16))
        );
    }

    #[test]
    fn clamps_negative_origin_to_zero() {
        assert_eq!(
            to_physical(&sel(-20.0, -10.0, 50.0, 50.0, 1.0), 1920, 1080),
            Some((0, 0, 30, 40))
        );
    }

    #[test]
    fn clamps_overflow_to_image_edges() {
        assert_eq!(
            to_physical(&sel(900.0, 500.0, 2000.0, 2000.0, 1.0), 1920, 1080),
            Some((900, 500, 1020, 580))
        );
    }

    #[test]
    fn zero_size_is_dropped() {
        assert_eq!(
            to_physical(&sel(10.0, 10.0, 0.0, 50.0, 1.0), 1920, 1080),
            None
        );
        assert_eq!(
            to_physical(&sel(5000.0, 5000.0, 10.0, 10.0, 1.0), 1920, 1080),
            None
        );
    }

    #[test]
    fn whole_screen_ignores_the_rect() {
        assert_eq!(
            whole_screen(&sel(5.0, 5.0, 1.0, 1.0, 1.5), 3840, 2160),
            (0, 0, 3840, 2160)
        );
    }
}
