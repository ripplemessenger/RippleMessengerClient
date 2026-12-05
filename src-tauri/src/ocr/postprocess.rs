/// Whitespace the Windows OCR engine sprinkles between CJK characters.
fn is_space_char(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\u{00a0}' | '\u{3000}')
}

/// CJK code-point ranges: punctuation, ext-A, basic, compatibility ideographs, full-width forms.
fn is_cjk(c: char) -> bool {
    matches!(c as u32,
        0x3000..=0x303F | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0xFF00..=0xFFEF)
}

/// Drop whitespace runs that sit between two CJK characters; keep every other run.
pub fn strip_cjk_spaces(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut prev: Option<char> = None;
    let mut i = 0;

    while i < chars.len() {
        if is_space_char(chars[i]) {
            let start = i;
            while i < chars.len() && is_space_char(chars[i]) {
                i += 1;
            }
            let next = chars.get(i).copied();
            let collapse = matches!((prev, next), (Some(p), Some(n)) if is_cjk(p) && is_cjk(n));
            if !collapse {
                for c in &chars[start..i] {
                    out.push(*c);
                    prev = Some(*c);
                }
            }
        } else {
            out.push(chars[i]);
            prev = Some(chars[i]);
            i += 1;
        }
    }

    out
}

/// Trim each line, drop empty ones, join with newlines.
pub fn format_lines(lines: &[String]) -> String {
    lines
        .iter()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_spaces_between_han() {
        assert_eq!(
            strip_cjk_spaces("提 取 图 片 中 的 文 字 内 容"),
            "提取图片中的文字内容"
        );
    }

    #[test]
    fn keeps_spaces_inside_latin_runs() {
        assert_eq!(
            strip_cjk_spaces("包 含 English 和 12345"),
            "包含 English 和 12345"
        );
        assert_eq!(strip_cjk_spaces("hello  world"), "hello  world");
    }

    #[test]
    fn strips_space_next_to_fullwidth_punctuation() {
        assert_eq!(strip_cjk_spaces("第 二 行 ． 混 合"), "第二行．混合");
    }

    #[test]
    fn format_lines_trims_and_drops_empty() {
        let input = vec![
            " a ".to_string(),
            "".to_string(),
            "  ".to_string(),
            "b".to_string(),
        ];
        assert_eq!(format_lines(&input), "a\nb");
        assert_eq!(format_lines(&[]), "");
    }
}
