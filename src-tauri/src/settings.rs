use crate::dedicated_translator::{fixed_model, is_dedicated_provider, DedicatedSettings};
use crate::definitions::{config, provider_def, provider_defs, provider_display_name};
use crate::dpapi;
use crate::errors::AppError;
use crate::i18n::{tr, Lang};
use crate::providers::normalize_base_url_for_provider_lang;
use crate::translator::TranslationSettings;
use crate::util::utf16_len;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_SELECTION_PROVIDER: &str = "deepl";
pub const DEFAULT_SELECTION_MODEL: &str = "DeepL";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderState {
    pub base_url: String,
    pub encrypted_api_key: String,
    pub models: Vec<String>,
    #[serde(default)]
    pub region: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSelection {
    pub provider: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsState {
    pub version: u32,
    pub providers: BTreeMap<String, ProviderState>,
    pub active_selection: ActiveSelection,
    #[serde(default)]
    pub automatic_model: bool,
}

#[derive(Debug)]
pub struct SettingsStore {
    pub user_data_path: PathBuf,
    pub file_path: PathBuf,
    state: SettingsState,
}

fn default_selection() -> ActiveSelection {
    ActiveSelection {
        provider: DEFAULT_SELECTION_PROVIDER.to_string(),
        model: DEFAULT_SELECTION_MODEL.to_string(),
    }
}

fn fallback_selection(state: &SettingsState) -> ActiveSelection {
    for definition in provider_defs() {
        let Some(provider) = state.providers.get(&definition.id) else {
            continue;
        };
        if provider.encrypted_api_key.is_empty() {
            continue;
        }
        if is_dedicated_provider(&definition.id) {
            if let Some(model) = fixed_model(&definition.id) {
                return ActiveSelection {
                    provider: definition.id.clone(),
                    model: model.to_string(),
                };
            }
        } else if let Some(model) = provider.models.first() {
            return ActiveSelection {
                provider: definition.id.clone(),
                model: model.clone(),
            };
        }
    }
    default_selection()
}

pub fn default_state() -> SettingsState {
    let mut providers = BTreeMap::new();
    for definition in provider_defs() {
        providers.insert(
            definition.id.clone(),
            ProviderState {
                base_url: definition.base_url.clone(),
                encrypted_api_key: String::new(),
                models: Vec::new(),
                region: String::new(),
            },
        );
    }
    SettingsState {
        version: 2,
        providers,
        active_selection: default_selection(),
        automatic_model: true,
    }
}

fn normalize_key(value: Option<&str>) -> String {
    value.unwrap_or("").trim().to_string()
}

fn normalize_model_id(value: Option<&str>) -> String {
    normalize_key(value)
}

pub(crate) fn normalize_region(value: Option<&str>, provider_id: &str) -> Result<String, AppError> {
    normalize_region_lang(value, provider_id, Lang::Zh)
}

pub(crate) fn normalize_region_lang(
    value: Option<&str>,
    provider_id: &str,
    lang: Lang,
) -> Result<String, AppError> {
    if provider_id != "microsoft" {
        return Ok(String::new());
    }
    let region = normalize_key(value);
    if region.is_empty() {
        return Ok(region);
    }
    if region.len() > 64
        || !region.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '-' || character == '_'
        })
    {
        return Err(AppError::new(
            "INVALID_REGION",
            tr(
                lang,
                "微软翻译：区域格式不正确，请填写 Azure 资源所在的区域代码（例如 eastasia）",
                "Microsoft Translate: invalid Region format. Enter the Azure resource region code (for example eastasia).",
            ),
            400,
        ));
    }
    Ok(region)
}

fn sanitize_models(
    models: Option<&Value>,
    provider_label: &str,
    lang: Lang,
) -> Result<Vec<String>, AppError> {
    let Some(value) = models else {
        return Ok(Vec::new());
    };
    if value.is_null() {
        return Ok(Vec::new());
    }
    let Some(array) = value.as_array() else {
        return Err(AppError::new(
            "INVALID_MODELS",
            tr(
                lang,
                format!("{provider_label}：保留的模型列表格式不正确"),
                format!("{provider_label}: the kept model list has an invalid format"),
            ),
            400,
        ));
    };
    let mut result = Vec::new();
    for item in array {
        let value = normalize_model_id(item.as_str());
        if value.is_empty() {
            continue;
        }
        if utf16_len(&value) > 200 || value.contains(['\r', '\n', '\t']) {
            return Err(AppError::new(
                "INVALID_MODELS",
                tr(
                    lang,
                    format!("{provider_label}：模型名称格式不正确"),
                    format!("{provider_label}: the model name has an invalid format"),
                ),
                400,
            ));
        }
        if !result.contains(&value) {
            result.push(value);
        }
    }
    let max_models = config().max_models_per_provider;
    if result.len() > max_models {
        return Err(AppError::new(
            "TOO_MANY_MODELS",
            tr(
                lang,
                format!(
                    "{provider_label}：每个服务最多保留 {max_models} 个模型，请取消多余的模型后再保存"
                ),
                format!(
                    "{provider_label}: keep at most {max_models} models per provider. Remove extra models before saving."
                ),
            ),
            400,
        ));
    }
    Ok(result)
}

fn sanitize_stored_models(models: Option<&Value>) -> Vec<String> {
    let Some(array) = models.and_then(Value::as_array) else {
        return Vec::new();
    };
    let max_models = config().max_models_per_provider;
    let mut result = Vec::new();
    for item in array {
        let value = normalize_model_id(item.as_str());
        if value.is_empty() || result.contains(&value) {
            continue;
        }
        if utf16_len(&value) > 200 || value.contains(['\r', '\n', '\t']) {
            continue;
        }
        result.push(value);
        if result.len() >= max_models {
            break;
        }
    }
    result
}

fn provider_id_from_legacy_url(base_url: &str) -> String {
    let value = base_url.to_lowercase();
    if value.contains("api.deepseek.com") {
        "deepseek".to_string()
    } else if value.contains("api.openai.com") {
        "openai".to_string()
    } else if value.contains("openrouter.ai") {
        "openrouter".to_string()
    } else {
        "custom".to_string()
    }
}

fn is_selection_available(state: &SettingsState, selection: &ActiveSelection) -> bool {
    let Some(definition) = provider_def(&selection.provider) else {
        return false;
    };
    let Some(provider) = state.providers.get(&definition.id) else {
        return false;
    };
    if is_dedicated_provider(&definition.id) {
        return !provider.encrypted_api_key.is_empty()
            && selection.model == fixed_model(&definition.id).unwrap_or_default();
    }
    !selection.model.is_empty()
        && !provider.encrypted_api_key.is_empty()
        && provider.models.contains(&selection.model)
}

fn truthy_string(object: &Map<String, Value>, key: &str) -> bool {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false)
}

fn state_from_value(parsed: &Value) -> SettingsState {
    let Some(object) = parsed.as_object() else {
        return default_state();
    };
    let has_providers = object
        .get("providers")
        .map(|value| value.is_object())
        .unwrap_or(false);
    let looks_like_v1 = !has_providers
        && (truthy_string(object, "baseUrl")
            || truthy_string(object, "model")
            || truthy_string(object, "encryptedApiKey"));
    if looks_like_v1 {
        let mut state = default_state();
        let base_url_input = object.get("baseUrl").and_then(Value::as_str).unwrap_or("");
        let provider_id = provider_id_from_legacy_url(base_url_input);
        let definition = provider_def(&provider_id);
        let mut base_url = definition
            .map(|item| item.base_url.clone())
            .unwrap_or_default();
        if let Ok(normalized) =
            normalize_base_url_for_provider_lang(&provider_id, Some(base_url_input), Lang::Zh)
        {
            base_url = normalized;
        }
        let models = object
            .get("model")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| vec![value.chars().take(200).collect::<String>()])
            .unwrap_or_default();
        let encrypted = object
            .get("encryptedApiKey")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        state.providers.insert(
            provider_id.clone(),
            ProviderState {
                base_url,
                encrypted_api_key: encrypted.clone(),
                models: models.clone(),
                region: String::new(),
            },
        );
        if !encrypted.is_empty() && !models.is_empty() {
            state.active_selection = ActiveSelection {
                provider: provider_id,
                model: models[0].clone(),
            };
            state.automatic_model = false;
        }
        return state;
    }

    let mut state = default_state();
    let saved_providers = object.get("providers").and_then(Value::as_object);
    for definition in provider_defs() {
        let saved = saved_providers
            .and_then(|providers| providers.get(&definition.id))
            .and_then(Value::as_object);
        let mut base_url = definition.base_url.clone();
        if let Some(saved) = saved {
            let input = saved.get("baseUrl").and_then(Value::as_str);
            if let Ok(normalized) = normalize_base_url_for_provider_lang(&definition.id, input, Lang::Zh)
            {
                base_url = normalized;
            }
        }
        if let Some(current) = state.providers.get_mut(&definition.id) {
            current.base_url = base_url;
            current.encrypted_api_key = saved
                .and_then(|value| value.get("encryptedApiKey"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            current.models = sanitize_stored_models(saved.and_then(|value| value.get("models")));
            current.region = saved
                .and_then(|value| value.get("region"))
                .and_then(Value::as_str)
                .and_then(|value| normalize_region(Some(value), &definition.id).ok())
                .unwrap_or_default();
        }
    }

    if let Some(selection) = object.get("activeSelection").and_then(Value::as_object) {
        let provider = selection
            .get("provider")
            .and_then(Value::as_str)
            .unwrap_or("");
        let model = selection.get("model").and_then(Value::as_str).unwrap_or("");
        let candidate = ActiveSelection {
            provider: provider.to_string(),
            model: model.to_string(),
        };
        if is_selection_available(&state, &candidate) {
            state.active_selection = candidate;
            // Preserve choices recorded by earlier versions that had no automatic mode.
            state.automatic_model = object.get("automaticModel").and_then(Value::as_bool).unwrap_or(false);
        }
    }
    if !is_selection_available(&state, &state.active_selection) {
        state.active_selection = fallback_selection(&state);
    }
    state
}

fn load_state_from_file(path: &Path) -> Option<SettingsState> {
    let raw = fs::read_to_string(path).ok()?;
    let parsed: Value = serde_json::from_str(&raw).ok()?;
    Some(state_from_value(&parsed))
}

fn legacy_settings_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let base = PathBuf::from(appdata);
        candidates.push(base.join("外贸回复助手").join("settings.json"));
        candidates.push(base.join("trade-reply-assistant").join("settings.json"));
    }
    candidates
}

impl SettingsStore {
    pub fn open(user_data_path: PathBuf, allow_legacy_migration: bool) -> Self {
        let file_path = user_data_path.join("settings.json");
        let mut migrated_from_legacy = false;
        let state = if file_path.exists() {
            load_state_from_file(&file_path).unwrap_or_else(default_state)
        } else if allow_legacy_migration {
            let legacy = legacy_settings_candidates()
                .into_iter()
                .find_map(|candidate| {
                    if candidate.exists() {
                        load_state_from_file(&candidate)
                    } else {
                        None
                    }
                });
            if legacy.is_some() {
                migrated_from_legacy = true;
            }
            legacy.unwrap_or_else(default_state)
        } else {
            default_state()
        };
        let store = Self {
            user_data_path,
            file_path,
            state,
        };
        if migrated_from_legacy {
            let _ = store.persist();
        }
        store
    }

    pub fn public_settings(&self) -> Value {
        let mut providers = Map::new();
        for definition in provider_defs() {
            let provider = self.state.providers.get(&definition.id);
            providers.insert(
                definition.id.clone(),
                json!({
                    "id": definition.id,
                    "baseUrl": provider.map(|item| item.base_url.clone()).unwrap_or_else(|| definition.base_url.clone()),
                    "hasApiKey": provider.map(|item| !item.encrypted_api_key.is_empty()).unwrap_or(false),
                    "models": provider.map(|item| item.models.clone()).unwrap_or_default(),
                    "region": provider.map(|item| item.region.clone()).unwrap_or_default()
                }),
            );
        }
        json!({
            "version": 2,
            "providers": Value::Object(providers),
            "automaticModel": self.state.automatic_model,
            "activeSelection": {
                "provider": self.state.active_selection.provider,
                "model": self.state.active_selection.model
            }
        })
    }

    fn persist(&self) -> Result<(), AppError> {
        self.persist_lang(Lang::Zh)
    }

    fn persist_lang(&self, lang: Lang) -> Result<(), AppError> {
        let save_error = |error: std::io::Error| {
            AppError::new(
                "SAVE_FAILED",
                tr(
                    lang,
                    format!("无法保存设置：{error}"),
                    format!("Could not save settings: {error}"),
                ),
                500,
            )
        };
        fs::create_dir_all(&self.user_data_path).map_err(save_error)?;
        let temp_path = PathBuf::from(format!("{}.tmp", self.file_path.display()));
        let content = serde_json::to_string_pretty(&self.state).map_err(|error| {
            AppError::new(
                "SAVE_FAILED",
                tr(
                    lang,
                    format!("无法保存设置：{error}"),
                    format!("Could not save settings: {error}"),
                ),
                500,
            )
        })?;
        fs::write(&temp_path, content).map_err(save_error)?;
        fs::rename(&temp_path, &self.file_path).map_err(save_error)
    }

    fn encrypt_api_key(&self, api_key: &str, lang: Lang) -> Result<String, AppError> {
        dpapi::encrypt_to_base64(api_key).map_err(|_| {
            AppError::new(
                "SECURE_STORAGE_UNAVAILABLE",
                tr(
                    lang,
                    "当前系统的安全存储不可用，无法加密保存 API Key。请确认系统凭据服务正常后重试。",
                    "System secure storage is unavailable, so the API key cannot be saved encrypted.",
                ),
                500,
            )
        })
    }

    fn decrypt_stored_api_key(&self, encrypted: &str, lang: Lang) -> Result<String, AppError> {
        if encrypted.is_empty() {
            return Ok(String::new());
        }
        dpapi::decrypt_from_base64(encrypted).map_err(|_| {
            AppError::new(
                "API_KEY_DECRYPT_FAILED",
                tr(
                    lang,
                    "已保存的 API Key 无法解密，请重新填写并保存。",
                    "The saved API key could not be decrypted. Enter it again and save.",
                ),
                500,
            )
        })
    }

    pub fn save(&mut self, payload: &Value) -> Result<Value, AppError> {
        self.save_lang(payload, Lang::Zh)
    }

    pub fn save_lang(&mut self, payload: &Value, lang: Lang) -> Result<Value, AppError> {
        let payload_object = payload.as_object();
        let incoming_providers = payload_object
            .and_then(|object| object.get("providers"))
            .and_then(Value::as_object);
        let mut next = self.state.clone();

        for definition in provider_defs() {
            let provider_label = provider_display_name(definition, lang);
            let incoming = incoming_providers
                .and_then(|providers| providers.get(&definition.id))
                .and_then(Value::as_object);
            let current = self
                .state
                .providers
                .get(&definition.id)
                .cloned()
                .unwrap_or_else(|| ProviderState {
                    base_url: definition.base_url.clone(),
                    encrypted_api_key: String::new(),
                    models: Vec::new(),
                    region: String::new(),
                });

            let base_url_input = match incoming {
                Some(value) => match value.get("baseUrl") {
                    Some(found) => Some(found.as_str().unwrap_or("")),
                    None => Some(current.base_url.as_str()),
                },
                None => Some(current.base_url.as_str()),
            };
            let base_url = normalize_base_url_for_provider_lang(&definition.id, base_url_input, lang)
                .map_err(|mut error| {
                    error.message = format!("{provider_label}：{}", error.message);
                    error
                })?;
            let new_key = normalize_key(
                incoming
                    .and_then(|value| value.get("apiKey"))
                    .and_then(Value::as_str),
            );
            let incoming_models_len = incoming
                .and_then(|value| value.get("models"))
                .and_then(Value::as_array)
                .map(Vec::len)
                .unwrap_or(0);
            if definition.id == "custom"
                && base_url.is_empty()
                && (!new_key.is_empty() || incoming_models_len > 0)
            {
                return Err(AppError::new(
                    "INVALID_URL",
                    tr(lang, "自定义接口：请填写 API 地址", "Custom API: enter an API URL"),
                    400,
                ));
            }

            let mut encrypted_api_key = current.encrypted_api_key.clone();
            if incoming
                .and_then(|value| value.get("clearKey"))
                .and_then(Value::as_bool)
                .unwrap_or(false)
            {
                encrypted_api_key.clear();
            }
            if !new_key.is_empty() {
                encrypted_api_key = self.encrypt_api_key(&new_key, lang)?;
            }

            let models = match incoming.and_then(|value| value.get("models")) {
                Some(value) => sanitize_models(Some(value), &provider_label, lang)?,
                None => current.models.clone(),
            };
            let region_input = match incoming.and_then(|value| value.get("region")) {
                Some(value) => Some(value.as_str().unwrap_or("")),
                None => Some(current.region.as_str()),
            };
            let region = normalize_region_lang(region_input, &definition.id, lang)?;
            next.providers.insert(
                definition.id.clone(),
                ProviderState {
                    base_url,
                    encrypted_api_key,
                    models,
                    region,
                },
            );
        }

        if !is_selection_available(&next, &next.active_selection) {
            next.active_selection = fallback_selection(&next);
            next.automatic_model = true;
        }

        let previous = self.state.clone();
        self.state = next;
        if let Err(error) = self.persist_lang(lang) {
            self.state = previous;
            return Err(AppError::new(
                "SAVE_FAILED",
                tr(
                    lang,
                    format!("无法保存设置：{}", error.message),
                    format!("Could not save settings: {}", error.message),
                ),
                500,
            ));
        }
        Ok(self.public_settings())
    }

    pub fn set_active_selection(&mut self, selection: &Value) -> Result<Value, AppError> {
        self.set_active_selection_lang(selection, Lang::Zh)
    }

    pub fn set_active_selection_lang(
        &mut self,
        selection: &Value,
        lang: Lang,
    ) -> Result<Value, AppError> {
        let Some(object) = selection.as_object() else {
            return Err(AppError::new(
                "INVALID_SELECTION",
                tr(lang, "请选择要使用的翻译模型", "Choose the model you want to use"),
                400,
            ));
        };
        if object.get("automatic").and_then(Value::as_bool) == Some(true) {
            return self.persist_selection(self.state.active_selection.clone(), true, lang);
        }
        let provider_id = object.get("provider").and_then(Value::as_str).unwrap_or("");
        let Some(definition) = provider_def(provider_id) else {
            return Err(AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            ));
        };
        let provider_label = provider_display_name(definition, lang);
        let provider = self.state.providers.get(provider_id);
        let model = normalize_model_id(object.get("model").and_then(Value::as_str));
        if provider
            .map(|item| item.encrypted_api_key.is_empty())
            .unwrap_or(true)
        {
            return Err(AppError::new(
                "NO_API_KEY",
                tr(
                    lang,
                    format!("{provider_label} 尚未保存 API Key，请先在设置中完成配置"),
                    format!("No API key is saved for {provider_label}. Configure it in Settings first."),
                ),
                400,
            ));
        }
        let next_selection = if is_dedicated_provider(provider_id) {
            ActiveSelection {
                provider: provider_id.to_string(),
                model: fixed_model(provider_id).unwrap_or_default().to_string(),
            }
        } else {
            if model.is_empty()
                || !provider
                    .map(|item| item.models.contains(&model))
                    .unwrap_or(false)
            {
                return Err(AppError::new(
                    "MODEL_NOT_SELECTED",
                    tr(
                        lang,
                        format!(
                            "{provider_label} 的模型尚未保留在可选列表中，请先在设置中读取并保留该模型"
                        ),
                        format!(
                            "The model for {provider_label} is not in your kept list. Load and keep it in Settings first."
                        ),
                    ),
                    400,
                ));
            }
            ActiveSelection {
                provider: provider_id.to_string(),
                model,
            }
        };
        self.persist_selection(next_selection, false, lang)
    }

    fn persist_selection(&mut self, selection: ActiveSelection, automatic: bool, lang: Lang) -> Result<Value, AppError> {
        let previous = self.state.clone();
        self.state.active_selection = selection;
        self.state.automatic_model = automatic;
        if let Err(error) = self.persist_lang(lang) {
            self.state = previous;
            return Err(AppError::new(
                "SAVE_FAILED",
                tr(
                    lang,
                    format!("无法保存当前模型选择：{}", error.message),
                    format!("Could not save the current model selection: {}", error.message),
                ),
                500,
            ));
        }
        Ok(self.public_settings())
    }

    pub fn resolve_api_key_for_provider(
        &self,
        provider_id: &str,
        api_key_override: Option<&str>,
        skip_saved_key: bool,
    ) -> Result<String, AppError> {
        self.resolve_api_key_for_provider_lang(provider_id, api_key_override, skip_saved_key, Lang::Zh)
    }

    pub fn resolve_api_key_for_provider_lang(
        &self,
        provider_id: &str,
        api_key_override: Option<&str>,
        skip_saved_key: bool,
        lang: Lang,
    ) -> Result<String, AppError> {
        let Some(definition) = provider_def(provider_id) else {
            return Err(AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            ));
        };
        let provider_label = provider_display_name(definition, lang);
        let direct = normalize_key(api_key_override);
        if !direct.is_empty() {
            return Ok(direct);
        }
        if skip_saved_key {
            return Err(AppError::new(
                "NO_API_KEY",
                tr(
                    lang,
                    format!("{provider_label}：请先填写 API Key"),
                    format!("{provider_label}: enter an API key first"),
                ),
                400,
            )
            .with_hint(tr(
                lang,
                "如果密钥输入框为空，请先输入 API Key；如果已清除密钥，请重新填写。",
                "If the key field is empty, enter an API key; if the key was removed, enter it again.",
            ))
            .with_provider(provider_label));
        }
        let provider = self.state.providers.get(provider_id);
        let stored = self.decrypt_stored_api_key(
            provider
                .map(|item| item.encrypted_api_key.as_str())
                .unwrap_or(""),
            lang,
        )?;
        if stored.is_empty() {
            return Err(AppError::new(
                "NO_API_KEY",
                tr(
                    lang,
                    format!("{provider_label}：尚未保存 API Key"),
                    format!("{provider_label}: no API key is saved"),
                ),
                400,
            )
            .with_hint(tr(
                lang,
                "请在该服务的设置中填写 API Key 并保存。",
                "Enter and save the API key in this provider's settings.",
            ))
            .with_provider(provider_label));
        }
        Ok(stored)
    }

    pub fn resolve_translation_settings(
        &self,
        provider_id: &str,
        model: &str,
    ) -> Result<TranslationSettings, AppError> {
        self.resolve_translation_settings_lang(provider_id, model, Lang::Zh)
    }

    pub fn resolve_translation_settings_lang(
        &self,
        provider_id: &str,
        model: &str,
        lang: Lang,
    ) -> Result<TranslationSettings, AppError> {
        let Some(definition) = provider_def(provider_id) else {
            return Err(AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            ));
        };
        let provider_label = provider_display_name(definition, lang);
        let provider = self.state.providers.get(provider_id).ok_or_else(|| {
            AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            )
        })?;
        let api_key = self.decrypt_stored_api_key(&provider.encrypted_api_key, lang)?;
        if api_key.is_empty() {
            return Err(AppError::new(
                "NO_API_KEY",
                tr(
                    lang,
                    format!("{provider_label} 尚未保存 API Key，请先在设置中完成配置"),
                    format!("No API key is saved for {provider_label}. Configure it in Settings first."),
                ),
                400,
            ));
        }
        let model_id = normalize_model_id(Some(model));
        if model_id.is_empty() || !provider.models.contains(&model_id) {
            return Err(AppError::new(
                "MODEL_NOT_SELECTED",
                tr(
                    lang,
                    format!(
                        "{provider_label} 的模型“{}”未保留在可选列表中",
                        if model_id.is_empty() {
                            "未选择"
                        } else {
                            &model_id
                        }
                    ),
                    format!(
                        "Model “{}” for {provider_label} is not in your kept list",
                        if model_id.is_empty() {
                            "(none)"
                        } else {
                            &model_id
                        }
                    ),
                ),
                400,
            ));
        }
        Ok(TranslationSettings {
            provider_id: provider_id.to_string(),
            provider_name: provider_label,
            base_url: provider.base_url.clone(),
            api_key,
            model: model_id,
            locale: lang,
        })
    }

    pub fn resolve_dedicated_settings(
        &self,
        provider_id: &str,
    ) -> Result<DedicatedSettings, AppError> {
        self.resolve_dedicated_settings_lang(provider_id, Lang::Zh)
    }

    pub fn resolve_dedicated_settings_lang(
        &self,
        provider_id: &str,
        lang: Lang,
    ) -> Result<DedicatedSettings, AppError> {
        let Some(definition) = provider_def(provider_id) else {
            return Err(AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            ));
        };
        if !is_dedicated_provider(provider_id) {
            return Err(AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("{provider_id} 不是专用翻译服务"),
                    format!("{provider_id} is not a dedicated translation provider"),
                ),
                400,
            ));
        }
        let provider_label = provider_display_name(definition, lang);
        let provider = self.state.providers.get(provider_id).ok_or_else(|| {
            AppError::new(
                "UNKNOWN_PROVIDER",
                tr(
                    lang,
                    format!("未知的服务类型：{provider_id}"),
                    format!("Unknown provider type: {provider_id}"),
                ),
                400,
            )
        })?;
        let api_key = self.decrypt_stored_api_key(&provider.encrypted_api_key, lang)?;
        if api_key.is_empty() {
            return Err(AppError::new(
                "NO_API_KEY",
                tr(
                    lang,
                    format!("{provider_label} 尚未保存 API Key，请先在设置中完成配置"),
                    format!("No API key is saved for {provider_label}. Configure it in Settings first."),
                ),
                400,
            ));
        }
        Ok(DedicatedSettings {
            provider_id: provider_id.to_string(),
            provider_name: provider_label,
            base_url: provider.base_url.clone(),
            api_key,
            region: provider.region.clone(),
            locale: lang,
        })
    }
}

pub fn unique_model_count(models: &[String]) -> usize {
    let mut seen = HashSet::new();
    for model in models {
        seen.insert(model);
    }
    seen.len()
}

#[allow(dead_code)]
fn _persisted_file_name() -> &'static str {
    "settings.json"
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct TempDirectory {
        path: PathBuf,
    }

    impl TempDirectory {
        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn tempdir() -> std::io::Result<TempDirectory> {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let index = COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp")
            .join(format!("settings-{}-{index}", std::process::id()));
        fs::create_dir_all(&path)?;
        Ok(TempDirectory { path })
    }

    fn new_store() -> (TempDirectory, SettingsStore) {
        let directory = tempdir().unwrap();
        let store = SettingsStore::open(directory.path().to_path_buf(), false);
        (directory, store)
    }

    #[test]
    fn defaults_to_deepl_with_all_configured_providers() {
        let (_directory, store) = new_store();
        let public = store.public_settings();
        assert_eq!(public["version"], 2);
        assert_eq!(public["activeSelection"]["provider"], "deepl");
        assert_eq!(public["activeSelection"]["model"], "DeepL");
        assert!(public.get("free").is_none());
        let providers = public["providers"].as_object().unwrap();
        assert_eq!(providers.len(), 11);
        for id in [
            "deepl",
            "microsoft",
            "google_translate",
            "deepseek",
            "glm",
            "openai",
            "anthropic",
            "google",
            "qwen",
            "openrouter",
            "custom",
        ] {
            assert!(providers.contains_key(id), "missing provider {id}");
        }
        for removed in ["free", "doubao", "hunyuan", "ernie", "zhipu"] {
            assert!(!providers.contains_key(removed), "{removed} should be removed");
        }
        assert_eq!(providers["deepl"]["baseUrl"], "https://api-free.deepl.com");
        assert_eq!(
            providers["microsoft"]["baseUrl"],
            "https://api.cognitive.microsofttranslator.com"
        );
        assert_eq!(providers["google_translate"]["baseUrl"], "https://translation.googleapis.com");
        assert_eq!(providers["deepseek"]["baseUrl"], "https://api.deepseek.com");
        assert_eq!(providers["glm"]["baseUrl"], "https://open.bigmodel.cn/api/paas/v4");
        assert_eq!(providers["openai"]["baseUrl"], "https://api.openai.com/v1");
        assert_eq!(providers["anthropic"]["baseUrl"], "https://api.anthropic.com/v1");
        assert_eq!(
            providers["google"]["baseUrl"],
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(
            providers["qwen"]["baseUrl"],
            "https://dashscope.aliyuncs.com/compatible-mode/v1"
        );
        assert_eq!(providers["openrouter"]["baseUrl"], "https://openrouter.ai/api/v1");
        assert_eq!(providers["custom"]["baseUrl"], "");
        assert_eq!(providers["openai"]["hasApiKey"], false);
    }

    #[test]
    fn dedicated_providers_store_keys_and_region_and_select_fixed_models() {
        let (directory, mut store) = new_store();
        let saved = store
            .save(&json!({
                "providers": {
                    "deepl": { "apiKey": "deepl-secret", "region": "ignored" },
                    "microsoft": { "apiKey": "microsoft-secret", "region": "eastasia" },
                    "google_translate": { "apiKey": "google-translate-secret", "region": "ignored" }
                }
            }))
            .unwrap();
        assert_eq!(saved["providers"]["deepl"]["hasApiKey"], true);
        assert_eq!(saved["providers"]["deepl"]["region"], "");
        assert_eq!(saved["providers"]["microsoft"]["hasApiKey"], true);
        assert_eq!(saved["providers"]["microsoft"]["region"], "eastasia");
        assert_eq!(saved["providers"]["google_translate"]["hasApiKey"], true);
        assert_eq!(saved["providers"]["google_translate"]["region"], "");
        let raw = fs::read_to_string(directory.path().join("settings.json")).unwrap();
        assert!(!raw.contains("deepl-secret"));
        assert!(!raw.contains("microsoft-secret"));
        assert!(!raw.contains("google-translate-secret"));

        let deepl = store
            .set_active_selection(&json!({ "provider": "deepl", "model": "ignored" }))
            .unwrap();
        assert_eq!(deepl["activeSelection"]["provider"], "deepl");
        assert_eq!(deepl["activeSelection"]["model"], "DeepL");
        let resolved = store.resolve_dedicated_settings("deepl").unwrap();
        assert_eq!(resolved.api_key, "deepl-secret");
        assert_eq!(resolved.region, "");
        assert!(store.resolve_dedicated_settings("deepseek").is_err());

        let google_translate = store
            .set_active_selection(&json!({ "provider": "google_translate", "model": "ignored" }))
            .unwrap();
        assert_eq!(google_translate["activeSelection"]["provider"], "google_translate");
        assert_eq!(google_translate["activeSelection"]["model"], "Google Translate");
        let google_settings = store
            .resolve_dedicated_settings("google_translate")
            .unwrap();
        assert_eq!(google_settings.api_key, "google-translate-secret");
        assert_eq!(google_settings.region, "");

        let microsoft = store
            .set_active_selection(&json!({ "provider": "microsoft", "model": "whatever" }))
            .unwrap();
        assert_eq!(microsoft["activeSelection"]["provider"], "microsoft");
        assert_eq!(microsoft["activeSelection"]["model"], "Microsoft Translator");
        let microsoft_settings = store.resolve_dedicated_settings("microsoft").unwrap();
        assert_eq!(microsoft_settings.api_key, "microsoft-secret");
        assert_eq!(microsoft_settings.region, "eastasia");

        let reloaded = SettingsStore::open(directory.path().to_path_buf(), false);
        assert_eq!(
            reloaded.public_settings()["activeSelection"]["provider"],
            "microsoft"
        );
        assert_eq!(
            reloaded
                .resolve_dedicated_settings("microsoft")
                .unwrap()
                .region,
            "eastasia"
        );

        let invalid = store
            .save(&json!({
                "providers": { "microsoft": { "region": "east asia" } }
            }))
            .unwrap_err();
        assert_eq!(invalid.code, "INVALID_REGION");
        assert!(invalid.message.contains("微软翻译"));
        assert!(invalid.message.contains("区域"));
        let invalid_en = store
            .save_lang(
                &json!({
                    "providers": { "microsoft": { "region": "east asia" } }
                }),
                Lang::En,
            )
            .unwrap_err();
        assert_eq!(invalid_en.code, "INVALID_REGION");
        assert!(invalid_en.message.contains("Microsoft Translate"));
        assert!(invalid_en.message.contains("Region"));
        let invalid_en = store
            .save_lang(
                &json!({
                    "providers": { "microsoft": { "region": "east asia" } }
                }),
                Lang::En,
            )
            .unwrap_err();
        assert_eq!(invalid_en.code, "INVALID_REGION");
        assert!(invalid_en.message.contains("Microsoft Translate"));
    }

    #[test]
    fn saves_separate_encrypted_keys_models_and_remembers_active_model() {
        let (directory, mut store) = new_store();
        let saved = store
            .save(&json!({
                "providers": {
                    "deepseek": { "apiKey": "sk-deepseek-secret", "models": ["deepseek-chat", "deepseek-reasoner"] },
                    "openai": { "apiKey": "sk-openai-secret", "models": ["gpt-4o-mini"] }
                }
            }))
            .unwrap();
        assert_eq!(saved["providers"]["deepseek"]["hasApiKey"], true);
        assert_eq!(saved["providers"]["openai"]["hasApiKey"], true);
        assert_eq!(
            saved["providers"]["deepseek"]["models"],
            json!(["deepseek-chat", "deepseek-reasoner"])
        );
        assert_eq!(
            saved["providers"]["openai"]["models"],
            json!(["gpt-4o-mini"])
        );
        let raw = fs::read_to_string(directory.path().join("settings.json")).unwrap();
        assert!(!raw.contains("sk-deepseek-secret"));
        assert!(!raw.contains("sk-openai-secret"));
        assert!(raw.contains("\"encryptedApiKey\""));
        let parsed: Value = serde_json::from_str(&raw).unwrap();
        assert!(parsed["providers"]["deepseek"]["encryptedApiKey"]
            .as_str()
            .unwrap()
            .starts_with("djEw"));
        assert!(raw.contains("\"version\": 2"));

        let next = store
            .set_active_selection(&json!({ "provider": "deepseek", "model": "deepseek-reasoner" }))
            .unwrap();
        assert_eq!(next["activeSelection"]["provider"], "deepseek");
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", None, false)
                .unwrap(),
            "sk-deepseek-secret"
        );
        assert_eq!(
            store
                .resolve_api_key_for_provider("openai", None, false)
                .unwrap(),
            "sk-openai-secret"
        );
        let reloaded = SettingsStore::open(directory.path().to_path_buf(), false);
        let public = reloaded.public_settings();
        assert_eq!(public["activeSelection"]["model"], "deepseek-reasoner");
        assert_eq!(
            reloaded
                .resolve_api_key_for_provider("deepseek", None, false)
                .unwrap(),
            "sk-deepseek-secret"
        );
        assert_eq!(
            reloaded
                .resolve_translation_settings("openai", "gpt-4o-mini")
                .unwrap()
                .api_key,
            "sk-openai-secret"
        );
    }

    #[test]
    fn each_provider_is_limited_to_three_unique_models() {
        let (_directory, mut store) = new_store();
        let error = store
            .save(&json!({ "providers": { "deepseek": { "models": ["a", "b", "c", "d"] } } }))
            .unwrap_err();
        assert_eq!(error.code, "TOO_MANY_MODELS");
        assert!(error.message.contains("最多保留 3 个模型"));
        let saved = store
            .save(&json!({ "providers": { "deepseek": { "models": ["a", "a", "b"] } } }))
            .unwrap();
        assert_eq!(saved["providers"]["deepseek"]["models"], json!(["a", "b"]));
        let invalid = store
            .save(&json!({ "providers": { "deepseek": { "models": ["bad\nmodel"] } } }))
            .unwrap_err();
        assert_eq!(invalid.code, "INVALID_MODELS");
    }

    #[test]
    fn loading_settings_trims_models_to_the_current_limit() {
        let state = state_from_value(&json!({
            "providers": { "deepseek": { "models": ["a", "b", "c", "d", "e"] } }
        }));
        assert_eq!(
            state.providers.get("deepseek").unwrap().models,
            vec!["a", "b", "c"]
        );
    }

    #[test]
    fn saving_without_a_key_keeps_it_and_clear_key_removes_it() {
        let (_directory, mut store) = new_store();
        store
            .save(&json!({
                "providers": { "deepseek": { "apiKey": "sk-keep", "models": ["deepseek-chat"] } }
            }))
            .unwrap();
        store
            .set_active_selection(&json!({ "provider": "deepseek", "model": "deepseek-chat" }))
            .unwrap();
        let saved = store
            .save(&json!({ "providers": { "deepseek": { "models": ["deepseek-chat"] } } }))
            .unwrap();
        assert_eq!(saved["providers"]["deepseek"]["hasApiKey"], true);
        assert_eq!(store.state.active_selection.provider, "deepseek");
        let saved = store
            .save(&json!({
                "providers": { "deepseek": { "clearKey": true, "models": ["deepseek-chat"] } }
            }))
            .unwrap();
        assert_eq!(saved["providers"]["deepseek"]["hasApiKey"], false);
        assert_eq!(saved["activeSelection"]["provider"], "deepl");
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", None, false)
                .unwrap_err()
                .code,
            "NO_API_KEY"
        );
        store
            .save(&json!({
                "providers": { "deepseek": { "apiKey": "sk-new", "models": ["deepseek-chat"] } }
            }))
            .unwrap();
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", None, false)
                .unwrap(),
            "sk-new"
        );
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", Some("sk-override"), false)
                .unwrap(),
            "sk-override"
        );
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", Some("sk-override"), true)
                .unwrap(),
            "sk-override"
        );
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", None, true)
                .unwrap_err()
                .code,
            "NO_API_KEY"
        );
    }

    #[test]
    fn active_selection_requires_saved_key_and_retained_model() {
        let (_directory, mut store) = new_store();
        let error = store
            .set_active_selection(&json!({ "provider": "deepseek", "model": "deepseek-chat" }))
            .unwrap_err();
        assert_eq!(error.code, "NO_API_KEY");
        store
            .save(&json!({
                "providers": { "deepseek": { "apiKey": "sk", "models": ["deepseek-chat"] } }
            }))
            .unwrap();
        assert_eq!(
            store
                .set_active_selection(&json!({ "provider": "deepseek", "model": "other" }))
                .unwrap_err()
                .code,
            "MODEL_NOT_SELECTED"
        );
        assert_eq!(
            store
                .set_active_selection(&json!({ "provider": "zhipu", "model": "glm-5.4" }))
                .unwrap_err()
                .code,
            "UNKNOWN_PROVIDER"
        );
        let saved = store
            .set_active_selection(&json!({ "provider": "deepseek", "model": "deepseek-chat" }))
            .unwrap();
        assert_eq!(saved["activeSelection"]["model"], "deepseek-chat");
        assert_eq!(saved["automaticModel"], false);
        assert_eq!(
            store
                .set_active_selection(&json!({ "provider": "free" }))
                .unwrap_err()
                .code,
            "UNKNOWN_PROVIDER"
        );
        let automatic = store.set_active_selection(&json!({ "automatic": true })).unwrap();
        assert_eq!(automatic["automaticModel"], true);
        let reloaded = SettingsStore::open(store.user_data_path.clone(), false);
        assert_eq!(reloaded.public_settings()["automaticModel"], true);
    }

    #[test]
    fn custom_provider_requires_a_base_url_when_a_key_or_model_is_provided() {
        let (_directory, mut store) = new_store();
        let error = store
            .save(&json!({ "providers": { "custom": { "apiKey": "sk", "models": ["local-model"] } } }))
            .unwrap_err();
        assert_eq!(error.code, "INVALID_URL");
        assert!(error.message.contains("自定义接口"));
        let empty = store
            .save(&json!({ "providers": { "custom": { "models": [] } } }))
            .unwrap();
        assert_eq!(empty["providers"]["custom"]["baseUrl"], "");
        let full = store
            .save(&json!({ "providers": { "custom": { "baseUrl": "https://gateway.example/v1/chat/completions", "apiKey": "sk", "models": ["m"] } } }))
            .unwrap();
        assert_eq!(
            full["providers"]["custom"]["baseUrl"],
            "https://gateway.example/v1"
        );
    }

    #[test]
    fn v1_single_provider_settings_are_migrated() {
        let directory = tempdir().unwrap();
        let encrypted = dpapi::encrypt_to_base64("sk-v1-secret").unwrap();
        let legacy = json!({
            "version": 1,
            "baseUrl": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
            "encryptedApiKey": encrypted
        });
        fs::write(
            directory.path().join("settings.json"),
            serde_json::to_string_pretty(&legacy).unwrap(),
        )
        .unwrap();
        let store = SettingsStore::open(directory.path().to_path_buf(), false);
        let public = store.public_settings();
        assert_eq!(
            public["providers"]["deepseek"]["baseUrl"],
            "https://api.deepseek.com/v1"
        );
        assert_eq!(
            public["providers"]["deepseek"]["models"],
            json!(["deepseek-chat"])
        );
        assert_eq!(public["activeSelection"]["provider"], "deepseek");
        assert_eq!(
            store
                .resolve_api_key_for_provider("deepseek", None, false)
                .unwrap(),
            "sk-v1-secret"
        );
    }

    #[test]
    fn old_zhipu_selection_is_discarded_and_falls_back_to_default_deepl() {
        let directory = tempdir().unwrap();
        let encrypted = dpapi::encrypt_to_base64("glm-key").unwrap();
        let old = json!({
            "version": 2,
            "providers": {
                "zhipu": { "baseUrl": "https://open.bigmodel.cn/api/paas/v4", "encryptedApiKey": encrypted, "models": ["glm-5.4"] },
                "doubao": { "baseUrl": "https://ark.cn-beijing.volces.com/api/v3", "encryptedApiKey": "", "models": ["doubao-seed-translation-250915"] }
            },
            "free": { "endpoint": "https://api.mymemory.translated.net/get", "email": "" },
            "activeSelection": { "provider": "zhipu", "model": "glm-5.4" }
        });
        fs::write(
            directory.path().join("settings.json"),
            serde_json::to_string_pretty(&old).unwrap(),
        )
        .unwrap();
        let store = SettingsStore::open(directory.path().to_path_buf(), false);
        let public = store.public_settings();
        assert!(!public["providers"]
            .as_object()
            .unwrap()
            .contains_key("zhipu"));
        assert_eq!(public["activeSelection"]["provider"], "deepl");
        assert_eq!(public["activeSelection"]["model"], "DeepL");
        assert!(!public["providers"].as_object().unwrap().contains_key("doubao"));
    }

    #[test]
    fn saved_free_selection_migrates_to_configured_provider_or_deepl() {
        let directory = tempdir().unwrap();
        let encrypted = dpapi::encrypt_to_base64("sk-deepseek").unwrap();
        let old = json!({
            "version": 2,
            "providers": {
                "deepseek": { "baseUrl": "https://api.deepseek.com", "encryptedApiKey": encrypted, "models": ["deepseek-chat"] }
            },
            "free": { "endpoint": "https://api.mymemory.translated.net/get", "email": "" },
            "activeSelection": { "provider": "free", "model": "mymemory" }
        });
        fs::write(
            directory.path().join("settings.json"),
            serde_json::to_string_pretty(&old).unwrap(),
        )
        .unwrap();
        let store = SettingsStore::open(directory.path().to_path_buf(), false);
        let public = store.public_settings();
        assert_eq!(public["activeSelection"]["provider"], "deepseek");
        assert_eq!(public["activeSelection"]["model"], "deepseek-chat");

        let empty_directory = tempdir().unwrap();
        let free_only = json!({
            "version": 2,
            "providers": {},
            "free": { "endpoint": "https://api.mymemory.translated.net/get", "email": "" },
            "activeSelection": { "provider": "free", "model": "mymemory" }
        });
        fs::write(
            empty_directory.path().join("settings.json"),
            serde_json::to_string_pretty(&free_only).unwrap(),
        )
        .unwrap();
        let store = SettingsStore::open(empty_directory.path().to_path_buf(), false);
        assert_eq!(
            store.public_settings()["activeSelection"]["provider"],
            "deepl"
        );
    }

    #[test]
    fn corrupt_files_fall_back_to_defaults_and_bad_ciphertext_is_reported() {
        let directory = tempdir().unwrap();
        fs::write(directory.path().join("settings.json"), "{not-json").unwrap();
        let mut store = SettingsStore::open(directory.path().to_path_buf(), false);
        assert_eq!(
            store.public_settings()["activeSelection"]["provider"],
            "deepl"
        );
        store
            .state
            .providers
            .get_mut("deepseek")
            .unwrap()
            .encrypted_api_key = "not-base64!!!".to_string();
        let error = store
            .resolve_api_key_for_provider("deepseek", None, false)
            .unwrap_err();
        assert_eq!(error.code, "API_KEY_DECRYPT_FAILED");
    }

    #[test]
    fn dpapi_round_trip_uses_electron_compatible_v10_format() {
        let encrypted = dpapi::encrypt_to_base64("dpapi-test-secret").unwrap();
        assert!(encrypted.starts_with("djEw"));
        assert_eq!(
            dpapi::decrypt_from_base64(&encrypted).unwrap(),
            "dpapi-test-secret"
        );
        assert!(dpapi::decrypt_from_base64("not-valid-base64").is_err());
    }
}
