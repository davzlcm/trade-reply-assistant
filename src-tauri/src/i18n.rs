#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Lang {
    #[default]
    Zh,
    En,
}

impl Lang {
    pub fn from_code(value: Option<&str>) -> Self {
        match value.map(|code| code.trim().to_ascii_lowercase()).as_deref() {
            Some("en") => Lang::En,
            _ => Lang::Zh,
        }
    }

    pub fn from_payload(payload: &serde_json::Value) -> Self {
        Self::from_code(payload.get("locale").and_then(|value| value.as_str()))
    }
}

pub fn tr(lang: Lang, zh: impl Into<String>, en: impl Into<String>) -> String {
    match lang {
        Lang::Zh => zh.into(),
        Lang::En => en.into(),
    }
}

pub fn trs(lang: Lang, zh: &'static str, en: &'static str) -> &'static str {
    match lang {
        Lang::Zh => zh,
        Lang::En => en,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn locale_comes_from_payload_and_defaults_to_chinese() {
        assert_eq!(Lang::from_payload(&json!({ "locale": "en" })), Lang::En);
        assert_eq!(Lang::from_payload(&json!({ "locale": "zh" })), Lang::Zh);
        assert_eq!(Lang::from_payload(&json!({})), Lang::Zh);
        assert_eq!(tr(Lang::En, "中文", "English"), "English");
        assert_eq!(tr(Lang::Zh, "中文", "English"), "中文");
    }
}
