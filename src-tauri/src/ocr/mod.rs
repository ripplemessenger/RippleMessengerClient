//! OCR module: recognize text from images via `Windows.Media.Ocr`.
//!
//! Windows-only. Non-Windows builds keep `types`/`postprocess` (pure Rust, unit-tested)
//! but compile no engine code; the frontend only invokes the command on Windows.

pub mod postprocess;
pub mod types;

#[cfg(windows)]
mod windows;

#[cfg(windows)]
pub use windows::recognize_png_b64;
