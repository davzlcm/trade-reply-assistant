pub fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

/// 按 UTF-16 code unit 截取前缀，行为与前端 JavaScript 的 `String.length` 一致。
/// UTF-16 代理对不会被从中间切开。
pub fn utf16_prefix(value: &str, max_units: usize) -> &str {
    let mut units = 0usize;
    for (index, character) in value.char_indices() {
        let next = character.len_utf16();
        if units + next > max_units {
            return &value[..index];
        }
        units += next;
    }
    value
}

pub fn format_count(value: usize) -> String {
    let raw = value.to_string();
    let mut out = String::with_capacity(raw.len() + raw.len() / 3);
    for (index, character) in raw.chars().enumerate() {
        if index > 0 && (raw.len() - index) % 3 == 0 {
            out.push(',');
        }
        out.push(character);
    }
    out
}

pub fn snippet(value: &str, max_chars: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(max_chars).collect()
}
