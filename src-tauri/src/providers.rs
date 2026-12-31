use crate::definitions::{provider_def, provider_defs, provider_display_name, provider_name};
use crate::errors::{
    extract_provider_error, map_provider_error, map_reqwest_error, parse_response_body, AppError,
    ErrorContext,
};
use crate::http::client;
use crate::i18n::{tr, Lang};
use crate::util::snippet;
use reqwest::header::{ACCEPT, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use std::time::Duration;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub context_length: Option<u64>,
    pub owned_by: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelListResult {
    pub provider_id: String,
    pub provider_name: String,
    pub endpoint: String,
    pub models: Vec<ModelInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallback: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<AppError>,
}

#[derive(Debug, Clone, Deserialize)]
struct CatalogModel {
    id: String,
    name: Option<String>,
    #[serde(rename = "contextLength")]
    context_length: Option<u64>,
}

fn catalogs() -> &'static HashMap<String, Vec<CatalogModel>> {
    static CATALOGS: OnceLock<HashMap<String, Vec<CatalogModel>>> = OnceLock::new();
    CATALOGS.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/model-catalogs.json"))
            .expect("shared/model-catalogs.json 必须是有效的模型目录")
    })
}

fn strip_suffix_case_insensitive(path: &str, suffix: &str) -> String {
    if path.to_ascii_lowercase().ends_with(suffix) {
        path[..path.len() - suffix.len()].to_string()
    } else {
        path.to_string()
    }
}

/// 把用户填写的地址规范为 Base URL，接受完整 /chat/completions 或 /models 地址。
pub fn normalize_base_url_for_provider(
    provider_id: &str,
    base_url: Option<&str>,
) -> Result<String, AppError> {
    normalize_base_url_for_provider_lang(provider_id, base_url, Lang::Zh)
}

pub fn normalize_base_url_for_provider_lang(
    provider_id: &str,
    base_url: Option<&str>,
    lang: Lang,
) -> Result<String, AppError> {
    let definition = provider_def(provider_id);
    if definition.is_none() && provider_id != "custom" {
        return Err(AppError::new(
            "UNKNOWN_PROVIDER",
            tr(
                lang,
                format!("未知的服务类型：{provider_id}"),
                format!("Unknown provider type: {provider_id}"),
            ),
            400,
        ));
    }
    let raw = base_url.unwrap_or("").trim();
    if raw.is_empty() {
        if provider_id == "custom" {
            return Ok(String::new());
        }
        return Ok(definition
            .map(|item| item.base_url.clone())
            .unwrap_or_default());
    }

    let mut url = Url::parse(raw).map_err(|_| {
        AppError::new(
            "INVALID_URL",
            tr(
                lang,
                format!(
                    "{} 的 API 地址格式不正确，请填写完整的 http(s) 地址",
                    provider_name(provider_id)
                ),
                format!(
                    "The API URL for {} is invalid. Enter a complete http(s) URL.",
                    provider_name(provider_id)
                ),
            ),
            400,
        )
    })?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err(AppError::new(
            "INVALID_URL",
            tr(
                lang,
                format!(
                    "{} 的 API 地址只支持 http:// 或 https://",
                    provider_name(provider_id)
                ),
                format!("The API URL for {} must use http:// or https://", provider_name(provider_id)),
            ),
            400,
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::new(
            "INVALID_URL",
            tr(
                lang,
                "请不要把账号或密钥写在 API 地址中",
                "Do not put an account name or key in the API URL",
            ),
            400,
        ));
    }
    url.set_fragment(None);

    let mut pathname = url.path().trim_end_matches('/').to_string();
    pathname = strip_suffix_case_insensitive(&pathname, "/chat/completions");
    pathname = strip_suffix_case_insensitive(&pathname, "/messages");
    pathname = strip_suffix_case_insensitive(&pathname, "/models");
    if provider_id == "deepl" {
        pathname = strip_suffix_case_insensitive(&pathname, "/v2/translate");
        pathname = strip_suffix_case_insensitive(&pathname, "/v2");
    } else if provider_id == "microsoft" {
        pathname = strip_suffix_case_insensitive(&pathname, "/translate");
    } else if provider_id == "google_translate" {
        pathname = strip_suffix_case_insensitive(&pathname, "/language/translate/v2");
        pathname = strip_suffix_case_insensitive(&pathname, "/language/translate");
    }
    if pathname.is_empty() {
        let default_path = match provider_id {
            "openai" | "anthropic" => "/v1",
            "openrouter" => "/api/v1",
            "google" => "/v1beta/openai",
            "qwen" => "/compatible-mode/v1",
            "glm" => "/api/paas/v4",
            _ => "",
        };
        if !default_path.is_empty() {
            pathname = default_path.to_string();
        }
    }
    url.set_path(if pathname.is_empty() { "/" } else { &pathname });
    Ok(url.to_string().trim_end_matches('/').to_string())
}

pub fn provider_endpoint(
    provider_id: &str,
    base_url: Option<&str>,
    suffix: &str,
) -> Result<String, AppError> {
    provider_endpoint_lang(provider_id, base_url, suffix, Lang::Zh)
}

pub fn provider_endpoint_lang(
    provider_id: &str,
    base_url: Option<&str>,
    suffix: &str,
    lang: Lang,
) -> Result<String, AppError> {
    let base = normalize_base_url_for_provider_lang(provider_id, base_url, lang)?;
    if base.is_empty() {
        return Err(AppError::new(
            "INVALID_URL",
            tr(lang, "请填写 API 地址", "Enter an API URL"),
            400,
        ));
    }
    let mut url = Url::parse(&base).map_err(|_| {
        AppError::new(
            "INVALID_URL",
            tr(lang, "API 地址格式不正确", "Invalid API URL format"),
            400,
        )
    })?;
    let clean_suffix = if suffix.starts_with('/') {
        suffix.to_string()
    } else {
        format!("/{suffix}")
    };
    let mut pathname = url.path().trim_end_matches('/').to_string();
    if !pathname.ends_with(&clean_suffix) {
        pathname.push_str(&clean_suffix);
    }
    url.set_path(&pathname);
    Ok(url.to_string())
}

fn is_text_chat_model(provider_id: &str, item: &Value) -> bool {
    if provider_id == "openrouter" {
        if let Some(outputs) = item
            .pointer("/architecture/output_modalities")
            .and_then(Value::as_array)
        {
            if !outputs.is_empty() {
                return outputs.iter().any(|value| value.as_str() == Some("text"));
            }
        }
        if let Some(modality) = item
            .pointer("/architecture/modality")
            .and_then(Value::as_str)
        {
            if let Some(output) = modality.split("->").last() {
                return output.contains("text");
            }
        }
    }
    true
}

fn model_context_length(item: &Value) -> Option<u64> {
    let candidates = [
        item.get("context_length"),
        item.get("context_window"),
        item.get("contextLength"),
        item.get("max_context_length"),
        item.get("inputTokenLimit"),
        item.get("maxInputTokens"),
        item.pointer("/token_limits/context_window"),
        item.pointer("/top_provider/context_length"),
    ];
    for candidate in candidates.into_iter().flatten() {
        let parsed = candidate
            .as_u64()
            .or_else(|| {
                candidate
                    .as_f64()
                    .filter(|value| *value > 0.0)
                    .map(|value| value as u64)
            })
            .or_else(|| candidate.as_str().and_then(|text| text.parse::<u64>().ok()));
        if let Some(value) = parsed {
            if value > 0 {
                return Some(value);
            }
        }
    }
    None
}

fn value_to_model_id(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        return Some(text.trim().to_string());
    }
    let object = value.as_object()?;
    for key in ["id", "slug", "model_name", "modelName", "name"] {
        if let Some(found) = object.get(key).and_then(Value::as_str) {
            let trimmed = found.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

pub fn normalize_model_list(provider_id: &str, payload: &Value) -> Option<Vec<ModelInfo>> {
    let list = if let Some(array) = payload.as_array() {
        array
    } else if let Some(array) = payload.get("data").and_then(Value::as_array) {
        array
    } else if let Some(array) = payload.get("models").and_then(Value::as_array) {
        array
    } else if let Some(array) = payload.pointer("/output/models").and_then(Value::as_array) {
        array
    } else {
        return None;
    };

    let mut models = Vec::new();
    let mut seen = HashSet::new();
    for item in list {
        let Some(raw_id) = value_to_model_id(item) else {
            continue;
        };
        let id = if provider_id == "google" {
            raw_id
                .strip_prefix("models/")
                .unwrap_or(&raw_id)
                .trim()
                .to_string()
        } else {
            raw_id
        };
        if id.is_empty() || !seen.insert(id.clone()) {
            continue;
        }
        if item.is_object() && !is_text_chat_model(provider_id, item) {
            continue;
        }
        let display_source = if provider_id == "google" {
            item.get("displayName")
                .and_then(Value::as_str)
                .or_else(|| item.get("display_name").and_then(Value::as_str))
        } else {
            item.get("name")
                .and_then(Value::as_str)
                .or_else(|| item.get("display_name").and_then(Value::as_str))
                .or_else(|| item.get("displayName").and_then(Value::as_str))
        };
        let display_name = snippet(display_source.unwrap_or(&id), 160);
        models.push(ModelInfo {
            id,
            name: display_name,
            context_length: if item.is_object() {
                model_context_length(item)
            } else {
                None
            },
            owned_by: item
                .get("owned_by")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        });
    }
    models.sort_by(|left, right| left.id.to_lowercase().cmp(&right.id.to_lowercase()));
    models.truncate(1000);
    Some(models)
}

pub fn get_fallback_models(provider_id: &str) -> Option<Vec<ModelInfo>> {
    let catalog = catalogs().get(provider_id)?;
    if catalog.is_empty() {
        return None;
    }
    Some(
        catalog
            .iter()
            .map(|model| ModelInfo {
                id: model.id.trim().to_string(),
                name: model.name.clone().unwrap_or_else(|| model.id.clone()),
                context_length: model.context_length,
                owned_by: provider_id.to_string(),
            })
            .collect(),
    )
}

pub fn model_endpoint_candidates(
    provider_id: &str,
    base_url: Option<&str>,
) -> Result<Vec<String>, AppError> {
    let primary = provider_endpoint(provider_id, base_url, "/models")?;
    if provider_id == "google" {
        let base = normalize_base_url_for_provider(provider_id, base_url)?;
        if let Some(prefix) = base.strip_suffix("/openai") {
            let native = format!("{}/models", prefix.trim_end_matches('/'));
            if native != primary {
                return Ok(vec![primary, native]);
            }
        }
    } else if provider_id == "qwen" {
        let base = normalize_base_url_for_provider(provider_id, base_url)?;
        if let Some(prefix) = base.strip_suffix("/compatible-mode/v1") {
            let native = format!("{}/api/v1/models", prefix.trim_end_matches('/'));
            if native != primary {
                return Ok(vec![primary, native]);
            }
        }
    }
    Ok(vec![primary])
}

async fn fetch_model_list_at(
    provider_id: &str,
    endpoint: &str,
    api_key: &str,
    name: &str,
    timeout_ms: u64,
    locale: Lang,
) -> Result<Vec<ModelInfo>, AppError> {
    let context = ErrorContext {
        provider_name: name.to_string(),
        endpoint: endpoint.to_string(),
        locale,
    };
    let mut request = client()
        .get(endpoint)
        .timeout(Duration::from_millis(timeout_ms))
        .header(ACCEPT, "application/json")
        .header(CONTENT_TYPE, "application/json");
    if crate::translator::is_anthropic(provider_id) {
        request = request
            .header("x-api-key", api_key)
            .header("anthropic-version", crate::translator::ANTHROPIC_VERSION);
    } else if provider_id == "google" && endpoint.ends_with("/v1beta/models") {
        request = request.header("x-goog-api-key", api_key);
    } else if !api_key.is_empty() {
        request = request.bearer_auth(api_key);
    }
    let response = request
        .send()
        .await
        .map_err(|error| map_reqwest_error(&error, &context, timeout_ms))?;
    let status = response.status().as_u16();
    let raw_text = response
        .text()
        .await
        .map_err(|error| map_reqwest_error(&error, &context, timeout_ms))?;
    let data = parse_response_body(&raw_text);
    if !(200..300).contains(&status) {
        let info = extract_provider_error(data.as_ref(), &raw_text);
        return Err(map_provider_error(status, &info, &context));
    }
    let Some(payload) = data.as_ref() else {
        return Err(AppError::new(
            "INVALID_RESPONSE",
            tr(
                locale,
                format!("{name} 的模型列表响应格式无法识别"),
                format!("{name} returned an unrecognized model list"),
            ),
            status,
        )
        .with_detail(snippet(&raw_text, 500))
        .with_hint(tr(
            locale,
            "该服务可能不支持 /models，或接口返回了非 JSON 内容。可在模型输入框输入完整模型名称后按回车保存。",
            "This service may not support /models or returned non-JSON content. Enter the full model name in the model field and press Enter.",
        ))
        .with_endpoint(endpoint)
        .with_provider(name));
    };
    let Some(models) = normalize_model_list(provider_id, payload) else {
        return Err(AppError::new(
            "INVALID_RESPONSE",
            tr(
                locale,
                format!("{name} 的模型列表响应格式无法识别"),
                format!("{name} returned an unrecognized model list"),
            ),
            status,
        )
        .with_detail(snippet(&raw_text, 500))
        .with_hint(tr(
            locale,
            "该服务可能不支持 /models，或接口返回了非 JSON 内容。可在模型输入框输入完整模型名称后按回车保存。",
            "This service may not support /models or returned non-JSON content. Enter the full model name in the model field and press Enter.",
        ))
        .with_endpoint(endpoint)
        .with_provider(name));
    };
    Ok(models)
}

pub async fn list_provider_models(
    provider_id: &str,
    base_url: Option<&str>,
    api_key: &str,
    timeout_ms: u64,
) -> Result<ModelListResult, AppError> {
    list_provider_models_lang(provider_id, base_url, api_key, timeout_ms, Lang::Zh).await
}

pub async fn list_provider_models_lang(
    provider_id: &str,
    base_url: Option<&str>,
    api_key: &str,
    timeout_ms: u64,
    locale: Lang,
) -> Result<ModelListResult, AppError> {
    let Some(definition) = provider_def(provider_id) else {
        return Err(AppError::new(
            "UNKNOWN_PROVIDER",
            tr(
                locale,
                format!("未知的服务类型：{provider_id}"),
                format!("Unknown provider type: {provider_id}"),
            ),
            400,
        ));
    };
    let provider_label = provider_display_name(definition, locale);
    let base = match base_url {
        Some(value) => Some(normalize_base_url_for_provider_lang(provider_id, Some(value), locale)?),
        None => None,
    };
    let candidates = model_endpoint_candidates(provider_id, base.as_deref())?;
    let mut errors: Vec<AppError> = Vec::new();
    for endpoint in &candidates {
        match fetch_model_list_at(
            provider_id,
            endpoint,
            api_key,
            &provider_label,
            timeout_ms,
            locale,
        )
        .await
        {
            Ok(models) => {
                return Ok(ModelListResult {
                    provider_id: provider_id.to_string(),
                    provider_name: provider_label,
                    endpoint: endpoint.clone(),
                    models,
                    fallback: None,
                    warning: None,
                })
            }
            Err(error) => {
                let stop = error.code == "NETWORK" || error.code == "TIMEOUT";
                errors.push(error);
                if stop {
                    break;
                }
            }
        }
    }
    let primary = errors.into_iter().next().unwrap_or_else(|| {
        AppError::new(
            "MODEL_LIST_FAILED",
            tr(
                locale,
                format!("{} 的模型列表读取失败", provider_label),
                format!("Failed to load the model list for {provider_label}"),
            ),
            0,
        )
    });
    if let Some(models) = get_fallback_models(provider_id) {
        if !models.is_empty() {
            return Ok(ModelListResult {
                provider_id: provider_id.to_string(),
                provider_name: provider_label,
                endpoint: candidates[0].clone(),
                models,
                fallback: Some(true),
                warning: Some(primary),
            });
        }
    }
    Err(primary)
}

pub fn provider_requires_key(provider_id: &str) -> bool {
    matches!(
        provider_id,
        "deepseek" | "glm" | "openai" | "anthropic" | "google" | "qwen" | "deepl" | "microsoft" | "google_translate"
    )
}

pub fn known_provider_ids() -> Vec<String> {
    provider_defs()
        .iter()
        .map(|provider| provider.id.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_http::{start_mock, MockResponse};
    use serde_json::json;

    #[test]
    fn official_base_urls_are_normalized_and_full_endpoints_are_accepted() {
        assert_eq!(
            normalize_base_url_for_provider("deepseek", Some("https://api.deepseek.com")).unwrap(),
            "https://api.deepseek.com"
        );
        assert_eq!(
            normalize_base_url_for_provider("deepseek", Some("")).unwrap(),
            "https://api.deepseek.com"
        );
        assert_eq!(
            normalize_base_url_for_provider("deepseek", Some("https://api.deepseek.com/v1"))
                .unwrap(),
            "https://api.deepseek.com/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider("openai", Some("https://api.openai.com")).unwrap(),
            "https://api.openai.com/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "openai",
                Some("https://api.openai.com/v1/chat/completions")
            )
            .unwrap(),
            "https://api.openai.com/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider("openrouter", Some("https://openrouter.ai")).unwrap(),
            "https://openrouter.ai/api/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "deepl",
                Some("https://api-free.deepl.com/v2/translate")
            )
            .unwrap(),
            "https://api-free.deepl.com"
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "microsoft",
                Some("https://api.cognitive.microsofttranslator.com/translate")
            )
            .unwrap(),
            "https://api.cognitive.microsofttranslator.com"
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "google_translate",
                Some("https://translation.googleapis.com/language/translate/v2")
            )
            .unwrap(),
            "https://translation.googleapis.com"
        );
        assert_eq!(
            normalize_base_url_for_provider("google", Some("https://generativelanguage.googleapis.com"))
                .unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "google",
                Some("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
            )
            .unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(
            normalize_base_url_for_provider("qwen", Some("https://dashscope.aliyuncs.com")).unwrap(),
            "https://dashscope.aliyuncs.com/compatible-mode/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider("custom", Some("")).unwrap(),
            ""
        );
        assert_eq!(
            normalize_base_url_for_provider(
                "custom",
                Some("https://gateway.example/v1/chat/completions")
            )
            .unwrap(),
            "https://gateway.example/v1"
        );
        assert_eq!(
            normalize_base_url_for_provider("deepseek", Some("ftp://api.deepseek.com"))
                .unwrap_err()
                .code,
            "INVALID_URL"
        );
        assert_eq!(
            normalize_base_url_for_provider("deepseek", Some("https://user:pass@api.deepseek.com"))
                .unwrap_err()
                .code,
            "INVALID_URL"
        );
        assert_eq!(
            normalize_base_url_for_provider("unknown-provider", Some("https://example.com"))
                .unwrap_err()
                .code,
            "UNKNOWN_PROVIDER"
        );
    }

    #[test]
    fn model_and_chat_endpoints_follow_the_selected_provider() {
        assert_eq!(
            provider_endpoint("deepseek", Some("https://api.deepseek.com"), "/models").unwrap(),
            "https://api.deepseek.com/models"
        );
        assert_eq!(
            provider_endpoint(
                "openai",
                Some("https://api.openai.com"),
                "/chat/completions"
            )
            .unwrap(),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            provider_endpoint("openrouter", Some("https://openrouter.ai"), "/models").unwrap(),
            "https://openrouter.ai/api/v1/models"
        );
        assert_eq!(
            provider_endpoint("deepseek", Some("https://api.deepseek.com/v1"), "/models").unwrap(),
            "https://api.deepseek.com/v1/models"
        );
        assert_eq!(
            model_endpoint_candidates("qwen", Some("https://dashscope.aliyuncs.com")).unwrap(),
            vec![
                "https://dashscope.aliyuncs.com/compatible-mode/v1/models".to_string(),
                "https://dashscope.aliyuncs.com/api/v1/models".to_string()
            ]
        );
        assert_eq!(
            model_endpoint_candidates(
                "google",
                Some("https://generativelanguage.googleapis.com")
            )
            .unwrap(),
            vec![
                "https://generativelanguage.googleapis.com/v1beta/openai/models".to_string(),
                "https://generativelanguage.googleapis.com/v1beta/models".to_string()
            ]
        );
    }

    #[test]
    fn model_payload_shapes_are_normalized_and_deduplicated() {
        let from_data = normalize_model_list("deepseek", &json!({ "data": [{ "id": "deepseek-a", "name": "DeepSeek A" }, { "id": "deepseek-b" }, { "id": "deepseek-a" }] })).unwrap();
        assert_eq!(
            from_data
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["deepseek-a", "deepseek-b"]
        );
        let from_models = normalize_model_list(
            "openai",
            &json!({ "models": [{ "slug": "c", "name": "C Model" }, { "id": "d" }] }),
        )
        .unwrap();
        assert_eq!(
            from_models
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["c", "d"]
        );
        assert!(normalize_model_list("deepseek", &json!({ "object": "list" })).is_none());
        let strings = normalize_model_list("custom", &json!({ "data": ["a", "a", "b"] })).unwrap();
        assert_eq!(
            strings
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["a", "b"]
        );
        let google = normalize_model_list(
            "google",
            &json!({ "models": [{ "name": "models/gemini-2.5-flash", "displayName": "Gemini 2.5 Flash", "inputTokenLimit": 1048576 }, { "name": "models/gemini-2.5-pro", "displayName": "Gemini 2.5 Pro" }] }),
        )
        .unwrap();
        assert_eq!(
            google
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["gemini-2.5-flash", "gemini-2.5-pro"]
        );
        assert_eq!(google[0].name, "Gemini 2.5 Flash");
        assert_eq!(google[0].context_length, Some(1048576));
        let qwen = normalize_model_list(
            "qwen",
            &json!({ "output": { "models": [{ "model_name": "qwen-plus", "name": "Qwen Plus" }] } }),
        )
        .unwrap();
        assert_eq!(qwen[0].id, "qwen-plus");
        assert_eq!(qwen[0].name, "Qwen Plus");
    }

    #[test]
    fn openrouter_filters_non_text_models_and_sorts_by_id() {
        let models = normalize_model_list(
            "openrouter",
            &json!({
                "data": [
                    { "id": "vendor/text-model", "name": "Text Model", "context_length": 128000, "architecture": { "output_modalities": ["text"] } },
                    { "id": "vendor/image-model", "name": "Image Model", "architecture": { "output_modalities": ["image"] } },
                    { "id": "vendor/another-text", "name": "Another Text", "top_provider": { "context_length": 32000 }, "architecture": { "modality": "text+image->text" } }
                ]
            }),
        )
        .unwrap();
        assert_eq!(
            models
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["vendor/another-text", "vendor/text-model"]
        );
        assert_eq!(models[0].context_length, Some(32000));
    }

    #[test]
    fn known_providers_include_machine_translation_and_ai_providers_in_order() {
        let ids = known_provider_ids();
        assert_eq!(
            ids,
            vec![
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
                "custom"
            ]
        );
        for removed in ["free", "doubao", "hunyuan", "ernie", "zhipu"] {
            assert!(!ids.contains(&removed.to_string()), "{removed} should be removed");
        }
        assert!(get_fallback_models("deepseek").is_none());
        assert_eq!(provider_def("deepl").unwrap().base_url, "https://api-free.deepl.com");
        assert_eq!(
            provider_def("microsoft").unwrap().base_url,
            "https://api.cognitive.microsofttranslator.com"
        );
        assert_eq!(provider_def("microsoft").unwrap().name, "微软翻译");
        assert_eq!(
            provider_def("microsoft").unwrap().name_en,
            "Microsoft Translate"
        );
        assert_eq!(
            provider_def("microsoft").unwrap().short_name_en,
            "Microsoft Translate"
        );
        assert_eq!(
            provider_def("google_translate").unwrap().base_url,
            "https://translation.googleapis.com"
        );
        assert_eq!(provider_def("openai").unwrap().name, "ChatGPT");
        assert_eq!(provider_def("anthropic").unwrap().base_url, "https://api.anthropic.com/v1");
        assert_eq!(
            provider_def("google").unwrap().base_url,
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(provider_def("google").unwrap().name, "Gemini");
        assert_eq!(
            provider_def("qwen").unwrap().base_url,
            "https://dashscope.aliyuncs.com/compatible-mode/v1"
        );
        assert_eq!(provider_def("qwen").unwrap().name, "Qwen");
    }

    #[tokio::test]
    async fn lists_anthropic_models_with_anthropic_headers() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                json!({
                    "data": [
                        { "id": "claude-sonnet-4-5", "display_name": "Claude Sonnet 4.5", "type": "model" },
                        { "id": "claude-opus-4-1", "display_name": "Claude Opus 4.1", "type": "model" }
                    ],
                    "has_more": false
                }),
            )
        })
        .await;
        let result = list_provider_models("anthropic", Some(&server.base_url), "sk-ant", 5000)
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].path, "/v1/models");
        assert_eq!(
            requests[0].headers.get("x-api-key").map(String::as_str),
            Some("sk-ant")
        );
        assert_eq!(
            requests[0].headers.get("anthropic-version").map(String::as_str),
            Some(crate::translator::ANTHROPIC_VERSION)
        );
        let ids: Vec<&str> = result.models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, vec!["claude-opus-4-1", "claude-sonnet-4-5"]);
        assert_eq!(result.models[1].name, "Claude Sonnet 4.5");
    }

    #[tokio::test]
    async fn lists_deepseek_models_with_auth_and_context_metadata() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                json!({
                    "object": "list",
                    "data": [
                        { "id": "deepseek-chat", "name": "DeepSeek Chat", "owned_by": "deepseek", "context_window": 131072 },
                        { "id": "deepseek-reasoner", "name": "DeepSeek Reasoner", "owned_by": "deepseek", "context_window": 1048576 }
                    ]
                }),
            )
        })
        .await;
        let result = list_provider_models("deepseek", Some(&server.base_url), "sk-deepseek", 5000)
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests[0].path, "/models");
        assert_eq!(
            requests[0].headers.get("authorization").map(String::as_str),
            Some("Bearer sk-deepseek")
        );
        assert_eq!(result.provider_name, "DeepSeek");
        assert_eq!(result.models.len(), 2);
        assert_eq!(result.models[0].context_length, Some(131072));
        assert_eq!(result.models[1].context_length, Some(1048576));
        assert_eq!(result.endpoint, format!("{}/models", server.base_url));
        assert!(result.fallback.is_none());
    }

    #[tokio::test]
    async fn glm_offers_official_catalog_when_model_list_is_unavailable() {
        let server = start_mock(|_, _| MockResponse::json(404, json!({"error": {"message": "Not found"}}))).await;
        let endpoint = format!("{}/mock/glm", server.base_url);
        let result = list_provider_models("glm", Some(&endpoint), "glm-test-key", 5000)
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests[0].path, "/mock/glm/models");
        assert_eq!(requests[0].headers.get("authorization").map(String::as_str), Some("Bearer glm-test-key"));
        assert_eq!(result.fallback, Some(true));
        assert!(result.models.iter().any(|model| model.id == "glm-4.7"));
    }

    #[tokio::test]
    async fn openrouter_models_are_read_without_an_api_key() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                json!({ "data": [{ "id": "vendor/text", "name": "Text", "architecture": { "output_modalities": ["text"] } }] }),
            )
        })
        .await;
        let result = list_provider_models("openrouter", Some(&server.base_url), "", 5000)
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests[0].path, "/api/v1/models");
        assert!(!requests[0].headers.contains_key("authorization"));
        assert_eq!(result.models[0].id, "vendor/text");
    }

    #[tokio::test]
    async fn http_errors_are_mapped_with_provider_name_endpoint_detail_and_hints() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                401,
                json!({ "error": { "message": "Authentication Fails (governor)", "type": "authentication_error", "code": "auth" } }),
            )
        })
        .await;
        let error = list_provider_models("deepseek", Some(&server.base_url), "bad-key", 5000)
            .await
            .unwrap_err();
        assert_eq!(error.code, "AUTH");
        assert_eq!(error.status, 401);
        assert_eq!(error.provider_name, "DeepSeek");
        assert_eq!(error.endpoint, format!("{}/models", server.base_url));
        assert_eq!(error.provider_code, "auth");
        assert!(error.detail.contains("Authentication Fails"));
        assert!(error.hint.contains("API Key"));
    }

    #[tokio::test]
    async fn invalid_model_list_explains_manual_model_entry() {
        let server = start_mock(|_, _| MockResponse::text(200, "<html>not an api</html>")).await;
        let error =
            list_provider_models("custom", Some(&format!("{}/v1", server.base_url)), "", 5000)
                .await
                .unwrap_err();
        assert_eq!(error.code, "INVALID_RESPONSE");
        assert!(error.detail.contains("not an api"));
        assert!(error.hint.contains("模型输入框"));
        assert!(error.endpoint.ends_with("/v1/models"));
    }

    #[tokio::test]
    async fn google_model_list_falls_back_to_native_endpoint() {
        let server = start_mock(|request, _| match request.path.as_str() {
            "/v1beta/openai/models" => {
                MockResponse::json(404, json!({ "error": { "message": "not found" } }))
            }
            "/v1beta/models" => {
                assert_eq!(
                    request.headers.get("x-goog-api-key").map(String::as_str),
                    Some("g-key")
                );
                assert!(!request.headers.contains_key("authorization"));
                MockResponse::json(
                    200,
                    json!({
                        "models": [
                            { "name": "models/gemini-2.5-flash", "displayName": "Gemini 2.5 Flash", "inputTokenLimit": 1048576 },
                            { "name": "models/gemini-2.5-pro", "displayName": "Gemini 2.5 Pro" }
                        ]
                    }),
                )
            }
            _ => MockResponse::json(404, json!({ "error": { "message": "not found" } })),
        })
        .await;
        let base = format!("{}/v1beta/openai", server.base_url);
        let result = list_provider_models("google", Some(&base), "g-key", 5000)
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].path, "/v1beta/openai/models");
        assert_eq!(requests[1].path, "/v1beta/models");
        assert_eq!(result.endpoint, format!("{}/v1beta/models", server.base_url));
        let ids: Vec<&str> = result.models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, vec!["gemini-2.5-flash", "gemini-2.5-pro"]);
        assert_eq!(result.models[0].name, "Gemini 2.5 Flash");
        assert_eq!(result.models[0].context_length, Some(1048576));
    }

    #[tokio::test]
    async fn network_failures_carry_connection_hints() {
        let error = list_provider_models("openai", Some("http://127.0.0.1:9/v1"), "k", 3000)
            .await
            .unwrap_err();
        assert_eq!(error.code, "NETWORK");
        assert_eq!(error.technical, "ECONNREFUSED");
        assert!(error.hint.contains("拒绝连接"));
    }
}
