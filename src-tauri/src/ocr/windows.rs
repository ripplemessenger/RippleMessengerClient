//! Windows implementation: `Windows.Media.Ocr` through the `windows` crate.
//!
//! Everything here blocks for the duration of the WinRT async calls, so callers must
//! run these functions off the UI thread (see `lib.rs`, which uses `spawn_blocking`).

use std::time::Instant;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapDecoder, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

use super::postprocess::{format_lines, strip_cjk_spaces};
use super::types::{OcrLine, OcrOutcome};

const NO_ENGINE_MSG: &str =
    "未安装可用的 OCR 语言包，请在 设置 → 语言 → 中文 → 语言选项 中安装 OCR 可选功能";

/// Installed recognizer languages as BCP-47 tags (e.g. `zh-Hans-CN`). Never fails: an
/// enumeration error yields an empty list.
fn installed_language_tags() -> Vec<String> {
    (|| -> windows::core::Result<Vec<String>> {
        let languages = OcrEngine::AvailableRecognizerLanguages()?;
        let mut tags = Vec::new();
        for index in 0..languages.Size()? {
            tags.push(languages.GetAt(index)?.LanguageTag()?.to_string_lossy());
        }
        Ok(tags)
    })()
    .unwrap_or_default()
}


/// Chinese first when available, because the Chinese engine also reads Latin text while
/// the reverse is not true.
fn preferred_tag() -> Option<String> {
    let tags = installed_language_tags();
    tags.iter()
        .find(|tag| tag.eq_ignore_ascii_case("zh-Hans-CN"))
        .or_else(|| tags.iter().find(|tag| tag.to_lowercase().starts_with("zh")))
        .or_else(|| tags.first())
        .cloned()
}

fn create_engine(lang: Option<&str>) -> Result<OcrEngine, String> {
    let tag = lang.map(str::to_string).or_else(preferred_tag);
    if let Some(tag) = tag {
        if let Ok(language) = Language::CreateLanguage(&HSTRING::from(tag.as_str())) {
            if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&language) {
                return Ok(engine);
            }
        }
    }
    OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| NO_ENGINE_MSG.to_string())
}

fn is_oversized(message: &str) -> bool {
    let lowered = message.to_lowercase();
    message.contains("10000")
        || lowered.contains("maximagedimension")
        || lowered.contains("invalidarg")
        || lowered.contains("-2147024809")
}

fn oversized_message(message: &str) -> String {
    format!("图片超过 10000px 上限，请先缩小后再识别（原始信息：{message}）")
}

/// Engine failures (language pack, recognition limits).
fn map_error(error: &windows::core::Error) -> String {
    let message = error.message().to_string();
    if is_oversized(&message) {
        oversized_message(&message)
    } else {
        format!("识别失败：{message}")
    }
}

/// Decoder failures: a corrupt or unsupported file must never surface an English
/// system string, and must never be mistaken for the 10000px limit.
fn map_decode_error(context: &str, error: &windows::core::Error) -> String {
    let message = error.message().to_string();
    if is_oversized(&message) {
        oversized_message(&message)
    } else {
        format!("图片数据无效：{context}（原始信息：{message}）")
    }
}

/// Decode PNG (or any `BitmapDecoder`-supported) bytes held in memory.
fn decode_png_bytes(bytes: &[u8]) -> Result<SoftwareBitmap, String> {
    let stream = InMemoryRandomAccessStream::new()
        .map_err(|error| map_decode_error("无法创建内存流", &error))?;
    let writer = DataWriter::CreateDataWriter(&stream)
        .map_err(|error| map_decode_error("无法写入内存流", &error))?;
    writer
        .WriteBytes(bytes)
        .map_err(|error| map_decode_error("无法写入图片字节", &error))?;
    writer
        .StoreAsync()
        .and_then(|op| op.join())
        .map_err(|error| map_decode_error("写入图片字节未完成", &error))?;
    writer
        .FlushAsync()
        .and_then(|op| op.join())
        .map_err(|error| map_decode_error("刷新图片字节失败", &error))?;
    stream
        .Seek(0)
        .map_err(|error| map_decode_error("无法回绕内存流", &error))?;

    BitmapDecoder::CreateAsync(&stream)
        .and_then(|op| op.join())
        .and_then(|decoder| decoder.GetSoftwareBitmapAsync())
        .and_then(|op| op.join())
        .map_err(|error| map_decode_error("无法解码该图片", &error))
}

/// Recognize text from base64-encoded image bytes (the pasted-clipboard path).
pub fn recognize_png_b64(b64: &str, lang: Option<String>) -> Result<OcrOutcome, String> {
    let bytes = STANDARD
        .decode(b64)
        .map_err(|_| "图片数据无效：base64 解码失败".to_string())?;
    let started = Instant::now();
    let bitmap = decode_png_bytes(&bytes)?;
    recognize_bitmap(&bitmap, lang, started)
}

/// Run the OCR engine over an already-decoded bitmap.
fn recognize_bitmap(
    bitmap: &SoftwareBitmap,
    lang: Option<String>,
    started: Instant,
) -> Result<OcrOutcome, String> {
    let engine = create_engine(lang.as_deref())?;
    let lang = engine
        .RecognizerLanguage()
        .and_then(|language| language.LanguageTag())
        .map(|tag| tag.to_string_lossy())
        .unwrap_or_default();

    let result = engine
        .RecognizeAsync(bitmap)
        .and_then(|op| op.join())
        .map_err(|error| map_error(&error))?;
    let raw_lines = result.Lines().map_err(|error| map_error(&error))?;

    let mut lines = Vec::new();
    for index in 0..raw_lines.Size().map_err(|error| map_error(&error))? {
        let raw = raw_lines
            .GetAt(index)
            .and_then(|line| line.Text())
            .map_err(|error| map_error(&error))?;
        lines.push(OcrLine {
            text: strip_cjk_spaces(&raw.to_string_lossy()),
        });
    }

    let texts: Vec<String> = lines.iter().map(|line| line.text.clone()).collect();
    Ok(OcrOutcome {
        text: format_lines(&texts),
        lang,
        lines,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}
