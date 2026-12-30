use crate::i18n::{tr, Lang};
use serde::Deserialize;
use std::sync::OnceLock;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderDef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub name_en: String,
    pub short_name: String,
    #[serde(default)]
    pub short_name_en: String,
    pub base_url: String,
    pub description: String,
    #[serde(default)]
    pub description_en: String,
    pub docs_url: String,
    pub key_url: String,
    pub hint: String,
    #[serde(default)]
    pub hint_en: String,
}

pub fn provider_display_name(definition: &ProviderDef, lang: Lang) -> String {
    match lang {
        Lang::En if !definition.name_en.trim().is_empty() => definition.name_en.clone(),
        _ => definition.name.clone(),
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub max_input_chars: usize,
    pub chunk_chars: usize,
    pub max_models_per_provider: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Language {
    pub code: String,
    pub prompt: String,
    #[serde(rename = "myMemory")]
    pub my_memory: String,
}

static PROVIDERS: OnceLock<Vec<ProviderDef>> = OnceLock::new();
static CONFIG: OnceLock<AppConfig> = OnceLock::new();
static LANGUAGES: OnceLock<Vec<Language>> = OnceLock::new();

pub fn provider_defs() -> &'static Vec<ProviderDef> {
    PROVIDERS.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/providers.json"))
            .expect("shared/providers.json 必须是有效的服务商配置")
    })
}

pub fn provider_def(provider_id: &str) -> Option<&'static ProviderDef> {
    provider_defs()
        .iter()
        .find(|provider| provider.id == provider_id)
}

pub fn provider_name(provider_id: &str) -> String {
    provider_name_lang(provider_id, Lang::Zh)
}

pub fn provider_name_lang(provider_id: &str, lang: Lang) -> String {
    provider_def(provider_id)
        .map(|provider| provider_display_name(provider, lang))
        .unwrap_or_else(|| {
            if provider_id.trim().is_empty() {
                tr(lang, "AI 服务", "AI service")
            } else {
                provider_id.to_string()
            }
        })
}

pub fn config() -> &'static AppConfig {
    CONFIG.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/config.json"))
            .expect("shared/config.json 必须是有效配置")
    })
}

pub fn languages() -> &'static Vec<Language> {
    LANGUAGES.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/languages.json"))
            .expect("shared/languages.json 必须是有效的语言配置")
    })
}

pub fn language_of(code: &str) -> Option<Language> {
    languages()
        .iter()
        .find(|language| language.code == code)
        .cloned()
}
