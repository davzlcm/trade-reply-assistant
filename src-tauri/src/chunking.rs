use crate::definitions::config;
use crate::util::{utf16_len, utf16_prefix};
use regex::Regex;
use std::sync::OnceLock;

pub fn max_input_chars() -> usize {
    config().max_input_chars
}

pub fn chunk_chars() -> usize {
    config().chunk_chars
}

pub fn normalize_text(text: &str) -> String {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim()
        .to_string()
}

fn separators() -> &'static Vec<Regex> {
    static SEPARATORS: OnceLock<Vec<Regex>> = OnceLock::new();
    SEPARATORS.get_or_init(|| {
        vec![
            Regex::new(r"\n{2,}").expect("valid separator"),
            Regex::new(r"\n").expect("valid separator"),
            Regex::new(r##"[。！？!?]+[”’"'）)\]】》]*"##).expect("valid separator"),
            Regex::new(r##"\.[”’"')\]]*\s+"##).expect("valid separator"),
            Regex::new(r"[，,；;：:]+").expect("valid separator"),
            Regex::new(r"\s+").expect("valid separator"),
        ]
    })
}

/// 在当前窗口里从后往前找优先级最高的自然断点。
fn find_chunk_cut(window: &str, min_cut: usize) -> usize {
    for separator in separators() {
        let mut best = 0usize;
        for found in separator.find_iter(window) {
            let candidate = found.end();
            let units = utf16_len(&window[..candidate]);
            if units >= min_cut {
                best = candidate;
            }
        }
        if best > 0 {
            return best;
        }
    }
    window.len()
}

/// 按自然边界切分长文；长度上限与前端 JS 的 `.length` 一样按 UTF-16 计。
pub fn split_text(text: &str, limit: usize) -> Vec<String> {
    let normalised = normalize_text(text);
    if normalised.is_empty() {
        return Vec::new();
    }
    if utf16_len(&normalised) <= limit {
        return vec![normalised];
    }

    let mut chunks = Vec::new();
    let mut rest = normalised.clone();
    let min_cut = std::cmp::max(1, ((limit as f64) * 0.4).ceil() as usize);

    while utf16_len(&rest) > limit {
        let window = utf16_prefix(&rest, limit);
        let mut cut = find_chunk_cut(window, min_cut);
        if cut <= 0 {
            cut = window.len();
        }
        let chunk = window[..cut].trim().to_string();
        if !chunk.is_empty() {
            chunks.push(chunk);
        }
        rest = rest[cut..].trim_start().to_string();
    }
    if !rest.trim().is_empty() {
        chunks.push(rest.trim().to_string());
    }
    if chunks.is_empty() {
        vec![normalised]
    } else {
        chunks
    }
}

fn normalize_gap(gap: &str) -> String {
    if gap.is_empty() {
        return " ".to_string();
    }
    let newlines = gap.chars().filter(|character| *character == '\n').count();
    if newlines >= 2 {
        "\n\n".to_string()
    } else if newlines == 1 {
        "\n".to_string()
    } else {
        " ".to_string()
    }
}

/// 找出原文分块之间被裁掉的空白，重建译文时恢复原始空行/换行。
pub fn compute_joiners(original: &str, chunks: &[String]) -> Vec<String> {
    let source = normalize_text(original);
    let mut joiners = Vec::new();
    let mut cursor = 0usize;
    if chunks.len() < 2 {
        return joiners;
    }
    for index in 0..chunks.len() - 1 {
        let current = &chunks[index];
        let at = match source[cursor..].find(current) {
            Some(relative) => cursor + relative,
            None => {
                joiners.push(" ".to_string());
                cursor = (cursor + current.len()).min(source.len());
                continue;
            }
        };
        let end = at + current.len();
        let gap = source[end..]
            .find(&chunks[index + 1])
            .map(|relative| &source[end..end + relative])
            .unwrap_or("");
        joiners.push(normalize_gap(gap));
        cursor = end;
    }
    joiners
}

pub fn join_translations(
    translations: &[String],
    joiners: &[String],
    default_joiner: &str,
) -> String {
    if translations.is_empty() {
        return String::new();
    }
    let mut result = translations[0].clone();
    for index in 1..translations.len() {
        let joiner = joiners
            .get(index - 1)
            .map(|value| {
                if value == " " || value.is_empty() {
                    default_joiner
                } else {
                    value.as_str()
                }
            })
            .unwrap_or(default_joiner);
        result.push_str(joiner);
        result.push_str(&translations[index]);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_limits_match_the_supported_product_bounds() {
        assert_eq!(max_input_chars(), 12000);
        assert_eq!(chunk_chars(), 3000);
    }

    #[test]
    fn normalize_text_converts_line_endings_and_trims() {
        assert_eq!(normalize_text("  a\r\nb\rc  "), "a\nb\nc");
    }

    #[test]
    fn split_text_respects_limit_and_keeps_content() {
        let paragraph = "这是第一段内容，用来验证分块。".repeat(260);
        assert!(utf16_len(&paragraph) > chunk_chars());
        let chunks = split_text(&paragraph, chunk_chars());
        assert!(chunks.len() > 1);
        assert!(chunks.iter().all(|chunk| utf16_len(chunk) <= chunk_chars()));
        assert_eq!(chunks.join(""), paragraph);
    }

    #[test]
    fn split_text_keeps_sentences_and_newlines_for_long_multiline_text() {
        let text = (1..=220)
            .map(|index| format!("第{index}条：请报 100 件的价格。"))
            .collect::<Vec<_>>()
            .join("\n");
        assert!(utf16_len(&text) > chunk_chars());
        let chunks = split_text(&text, chunk_chars());
        assert!(chunks.len() > 1);
        assert!(chunks.iter().all(|chunk| utf16_len(chunk) <= chunk_chars()));
        let compact = |value: &str| {
            value
                .chars()
                .filter(|character| !character.is_whitespace())
                .collect::<String>()
        };
        assert_eq!(compact(&chunks.join("\n")), compact(&text));
    }

    #[test]
    fn split_text_does_not_break_emoji_surrogate_pairs() {
        let text = "😀".repeat(900);
        let chunks = split_text(&text, 501);
        assert!(chunks.len() > 1);
        assert!(chunks
            .iter()
            .all(|chunk| !chunk.contains('\u{fffd}') && utf16_len(chunk) <= 501));
        assert_eq!(chunks.join(""), text);
    }

    #[test]
    fn joiners_restore_paragraph_and_line_breaks() {
        let joiners = compute_joiners(
            "First paragraph.\n\nSecond paragraph.\nSecond line.",
            &[
                "First paragraph.".to_string(),
                "Second paragraph.".to_string(),
                "Second line.".to_string(),
            ],
        );
        assert_eq!(joiners, vec!["\n\n".to_string(), "\n".to_string()]);
        let joined = join_translations(
            &["A".to_string(), "B".to_string(), "C".to_string()],
            &joiners,
            " ",
        );
        assert_eq!(joined, "A\n\nB\nC");
        assert_eq!(
            join_translations(
                &["甲".to_string(), "乙".to_string()],
                &[" ".to_string()],
                ""
            ),
            "甲乙"
        );
    }
}
