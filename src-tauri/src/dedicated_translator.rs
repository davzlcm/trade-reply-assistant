use crate::chunking::normalize_text;
use crate::errors::{
    extract_provider_error, map_provider_error, map_reqwest_error, parse_response_body, AppError,
    ErrorContext,
};
use crate::http::client;
use crate::i18n::{tr, Lang};
use crate::providers::provider_endpoint_lang;
use crate::translator::{
    validate_input_lang, TestConnectionResult, TranslationResult, CHUNK_TIMEOUT_MS,
    TEST_TIMEOUT_MS,
};
use crate::util::snippet;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use url::Url;

pub fn is_dedicated_provider(provider_id: &str) -> bool {
    matches!(provider_id, "deepl" | "microsoft" | "google_translate")
}

/// 这些服务按字符计费，不选择模型；使用固定标签满足历史记录和界面展示。
pub fn fixed_model(provider_id: &str) -> Option<&'static str> {
    match provider_id {
        "deepl" => Some("DeepL"),
        "microsoft" => Some("Microsoft Translator"),
        "google_translate" => Some("Google Translate"),
        _ => None,
    }
}

#[derive(Debug, Clone)]
pub struct DedicatedSettings {
    pub provider_id: String,
    pub provider_name: String,
    pub base_url: String,
    pub api_key: String,
    pub region: String,
    pub locale: Lang,
}

fn unknown_provider_error(provider_id: &str, lang: Lang) -> AppError {
    AppError::new(
        "UNKNOWN_PROVIDER",
        tr(
            lang,
            format!("未知的专用翻译服务：{provider_id}"),
            format!("Unknown dedicated translation provider: {provider_id}"),
        ),
        400,
    )
}

fn language_codes(
    provider_id: &str,
    source_language: &str,
    target_language: &str,
) -> Result<(String, String), AppError> {
    language_codes_lang(provider_id, source_language, target_language, Lang::Zh)
}

fn language_codes_lang(
    provider_id: &str,
    source_language: &str,
    target_language: &str,
    lang: Lang,
) -> Result<(String, String), AppError> {
    let source = match provider_id {
        "deepl" => match source_language {
            "zh" | "zh-TW" => "ZH".to_string(),
            "en" => "EN".to_string(),
            "pt" => "PT".to_string(),
            other => other.to_ascii_uppercase(),
        },
        "microsoft" => match source_language {
            "zh" => "zh-Hans".to_string(),
            "zh-TW" => "zh-Hant".to_string(),
            other => other.to_string(),
        },
        "google_translate" => match source_language {
            "zh" => "zh-CN".to_string(),
            "zh-TW" => "zh-TW".to_string(),
            other => other.to_string(),
        },
        _ => return Err(unknown_provider_error(provider_id, lang)),
    };
    let target = match provider_id {
        "deepl" => match target_language {
            "zh" => "ZH-HANS".to_string(),
            "zh-TW" => "ZH-HANT".to_string(),
            "en" => "EN-US".to_string(),
            "pt" => "PT-PT".to_string(),
            other => other.to_ascii_uppercase(),
        },
        "microsoft" => match target_language {
            "zh" => "zh-Hans".to_string(),
            "zh-TW" => "zh-Hant".to_string(),
            other => other.to_string(),
        },
        "google_translate" => match target_language {
            "zh" => "zh-CN".to_string(),
            "zh-TW" => "zh-TW".to_string(),
            other => other.to_string(),
        },
        _ => return Err(unknown_provider_error(provider_id, lang)),
    };
    Ok((source, target))
}

fn endpoint(
    provider_id: &str,
    base_url: &str,
    source_code: &str,
    target_code: &str,
    lang: Lang,
) -> Result<String, AppError> {
    match provider_id {
        "deepl" => provider_endpoint_lang("deepl", Some(base_url), "/v2/translate", lang),
        "microsoft" => {
            let raw = provider_endpoint_lang("microsoft", Some(base_url), "/translate", lang)?;
            let mut url = Url::parse(&raw).map_err(|_| {
                AppError::new(
                    "INVALID_URL",
                    tr(
                        lang,
                        "微软翻译接口地址格式不正确",
                        "Invalid Microsoft Translate API URL",
                    ),
                    400,
                )
            })?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs.append_pair("api-version", "3.0");
                pairs.append_pair("from", source_code);
                pairs.append_pair("to", target_code);
            }
            Ok(url.to_string())
        }
        "google_translate" => provider_endpoint_lang(
            "google_translate",
            Some(base_url),
            "/language/translate/v2",
            lang,
        ),
        _ => Err(unknown_provider_error(provider_id, lang)),
    }
}

fn invalid_response_error(detail: &str, lang: Lang) -> AppError {
    AppError::new(
        "INVALID_RESPONSE",
        tr(lang, "翻译服务返回了无法识别的数据", "The translation service returned unrecognized data"),
        0,
    )
    .with_detail(snippet(detail, 500))
    .with_hint(tr(
        lang,
        "请确认 API 地址指向 DeepL、微软翻译或谷歌翻译官方接口（或同协议代理）。",
        "Make sure the API URL points to the official DeepL, Microsoft Translate, or Google Translate API (or a compatible proxy).",
    ))
}

pub fn parse_deepl_response(data: Option<&Value>, raw_text: &str) -> Result<String, AppError> {
    parse_deepl_response_lang(data, raw_text, Lang::Zh)
}

pub fn parse_deepl_response_lang(
    data: Option<&Value>,
    raw_text: &str,
    lang: Lang,
) -> Result<String, AppError> {
    let text = data
        .and_then(|value| value.get("translations"))
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("text"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if text.is_empty() {
        return Err(invalid_response_error(raw_text, lang));
    }
    Ok(text.to_string())
}

pub fn parse_microsoft_response(data: Option<&Value>, raw_text: &str) -> Result<String, AppError> {
    parse_microsoft_response_lang(data, raw_text, Lang::Zh)
}

pub fn parse_microsoft_response_lang(
    data: Option<&Value>,
    raw_text: &str,
    lang: Lang,
) -> Result<String, AppError> {
    let text = data
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("translations"))
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("text"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if text.is_empty() {
        return Err(invalid_response_error(raw_text, lang));
    }
    Ok(text.to_string())
}

pub fn parse_google_response(data: Option<&Value>, raw_text: &str) -> Result<String, AppError> {
    parse_google_response_lang(data, raw_text, Lang::Zh)
}

pub fn parse_google_response_lang(
    data: Option<&Value>,
    raw_text: &str,
    lang: Lang,
) -> Result<String, AppError> {
    let text = data
        .and_then(|value| value.pointer("/data/translations/0/translatedText"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if text.is_empty() {
        return Err(invalid_response_error(raw_text, lang));
    }
    Ok(text.to_string())
}

fn attach_context(mut error: AppError, provider_name: &str, endpoint: &str, lang: Lang) -> AppError {
    if error.endpoint.is_empty() {
        error.endpoint = endpoint.to_string();
    }
    if error.provider_name.is_empty() {
        error.provider_name = provider_name.to_string();
    }
    if error.code == "INVALID_RESPONSE" {
        error.message = tr(
            lang,
            format!("{provider_name} 返回了无法识别的数据"),
            format!("{provider_name} returned unrecognized data"),
        );
    }
    error
}

fn adjust_error_hint(
    mut error: AppError,
    provider_id: &str,
    status: u16,
    provider_name: &str,
    lang: Lang,
) -> AppError {
    match provider_id {
        "deepl" => match status {
            456 => {
                error.code = "QUOTA".to_string();
                error.message = tr(
                    lang,
                    format!("{provider_name} 字符额度已用完（HTTP 456）"),
                    format!("{provider_name} character quota exhausted (HTTP 456)"),
                );
                error.hint = tr(
                    lang,
                    "DeepL 新注册的 Developer 套餐提供一次性 100 万字符免费额度，用完后不会重置；原有的 API Free 老账户保留每月 50 万字符额度。请升级 DeepL API Growth 等付费套餐，或在设置中切换其他翻译服务；具体套餐与额度以 DeepL 账户显示为准。",
                    "New DeepL API Developer accounts include a one-time allowance of 1,000,000 characters that does not reset; legacy API Free accounts keep 500,000 characters per month. Upgrade to DeepL API Growth or another paid plan, or switch to another translation provider in Settings. Check your DeepL account for your exact plan and quota.",
                );
            }
            401 | 403 => {
                error.hint = tr(
                    lang,
                    "请检查 DeepL API Key 是否正确且未过期。API Free Key 通常以 :fx 结尾，接口地址应为 https://api-free.deepl.com；API Pro Key 请使用 https://api.deepl.com。",
                    "Check that your DeepL API key is correct and active. Free/Developer keys usually end with :fx and use https://api-free.deepl.com; paid Growth/Pro keys use https://api.deepl.com.",
                );
            }
            429 => {
                error.hint = tr(
                    lang,
                    "请求过于频繁或额度受限。请稍后重试，并在 DeepL 控制台检查本月字符用量。",
                    "Too many requests or the quota is restricted. Try again later and check your character usage in the DeepL console.",
                );
            }
            400 => {
                error.hint = tr(
                    lang,
                    "请检查源语言和目标语言是否受支持、输入内容是否为空或过长；应用会自动换算 DeepL 的语言代码。",
                    "Check that the source and target languages are supported and the input is not empty or too long. The app converts language codes for DeepL automatically.",
                );
            }
            404 => {
                error.hint = tr(
                    lang,
                    "API Free 地址应为 https://api-free.deepl.com（Pro 使用 https://api.deepl.com）；应用会自动追加 /v2/translate。",
                    "Free/Developer keys use https://api-free.deepl.com; paid Growth/Pro keys use https://api.deepl.com. The app appends /v2/translate automatically.",
                );
            }
            _ => {}
        },
        "microsoft" => match status {
            401 | 403 => {
                error.hint = tr(
                    lang,
                    "请检查 Azure Translator 的订阅密钥和区域。区域型或多服务资源必须填写与资源一致的区域（如 eastasia）；免费层 F0 每月 200 万字符。",
                    "Check the Azure Translator subscription key and Region. Regional or multi-service resources require the Region that matches the resource (for example eastasia); the free F0 tier includes 2,000,000 characters per month.",
                );
            }
            429 => {
                error.hint = tr(
                    lang,
                    "请求过于频繁或已达到免费层额度。请稍后重试，并在 Azure 门户的 Translator 资源中检查字符用量和配额。",
                    "Too many requests or the free tier quota has been reached. Try again later and check character usage and quota in the Azure portal Translator resource.",
                );
            }
            400 => {
                error.hint = tr(
                    lang,
                    "请检查源语言、目标语言和输入长度；微软翻译请求头需要 Subscription Key，区域资源还需要填写区域。",
                    "Check the source and target languages and input length. Microsoft Translate requests require a Subscription Key header, and regional resources also require Region.",
                );
            }
            404 => {
                error.hint = tr(
                    lang,
                    "接口地址应为 https://api.cognitive.microsofttranslator.com；应用会自动追加 /translate?api-version=3.0&from=…&to=…。",
                    "The API URL should be https://api.cognitive.microsofttranslator.com; the app appends /translate?api-version=3.0&from=...&to=... automatically.",
                );
            }
            _ => {}
        },
        "google_translate" => match status {
            401 | 403 => {
                error.hint = tr(
                    lang,
                    "请检查 Google Cloud Translation API Key 是否正确，并确认已在对应 Google Cloud 项目中启用 Cloud Translation API。",
                    "Check that the Google Cloud Translation API key is correct and that the Cloud Translation API is enabled in the matching Google Cloud project.",
                );
            }
            429 => {
                error.hint = tr(
                    lang,
                    "请求过于频繁或已达到配额限制。请稍后重试，并在 Google Cloud 控制台检查 Cloud Translation 配额和结算状态。",
                    "Too many requests or the quota limit has been reached. Try again later and check Cloud Translation quota and billing in the Google Cloud console.",
                );
            }
            400 => {
                error.hint = tr(
                    lang,
                    "请检查源语言和目标语言是否受支持、输入内容是否为空或过长，以及 Cloud Translation API 是否已启用。",
                    "Check that the source and target languages are supported, the input is not empty or too long, and the Cloud Translation API is enabled.",
                );
            }
            404 => {
                error.hint = tr(
                    lang,
                    "接口地址应为 https://translation.googleapis.com；应用会自动追加 /language/translate/v2。",
                    "The API URL should be https://translation.googleapis.com; the app appends /language/translate/v2 automatically.",
                );
            }
            _ => {}
        },
        _ => {}
    }
    error
}

async fn request_translation(
    settings: &DedicatedSettings,
    source_language: &str,
    target_language: &str,
    text: &str,
    timeout_ms: u64,
) -> Result<(String, String), AppError> {
    let provider_id = settings.provider_id.as_str();
    let provider_name = settings.provider_name.as_str();
    let locale = settings.locale;
    if !is_dedicated_provider(provider_id) {
        return Err(unknown_provider_error(provider_id, locale));
    }
    let api_key = settings.api_key.trim();
    if api_key.is_empty() {
        return Err(AppError::new(
            "NO_API_KEY",
            tr(
                locale,
                format!("{provider_name} 尚未填写 API Key"),
                format!("No API key has been entered for {provider_name}"),
            ),
            400,
        )
        .with_hint(tr(
            locale,
            "请在设置中填写该服务的 API Key 并保存。",
            "Enter and save the API key for this provider in Settings.",
        ))
        .with_provider(provider_name));
    }
    let (source_code, target_code) =
        language_codes_lang(provider_id, source_language, target_language, locale)?;
    let endpoint = endpoint(
        provider_id,
        &settings.base_url,
        &source_code,
        &target_code,
        locale,
    )?;
    let context = ErrorContext {
        provider_name: provider_name.to_string(),
        endpoint: endpoint.clone(),
        locale,
    };
    let mut request = client()
        .post(&endpoint)
        .timeout(Duration::from_millis(timeout_ms))
        .header(ACCEPT, "application/json")
        .header(CONTENT_TYPE, "application/json");
    match provider_id {
        "deepl" => {
            request = request
                .header(AUTHORIZATION, format!("DeepL-Auth-Key {api_key}"))
                .json(&json!({
                    "text": [text],
                    "source_lang": source_code,
                    "target_lang": target_code
                }));
        }
        "microsoft" => {
            request = request.header("Ocp-Apim-Subscription-Key", api_key);
            let region = settings.region.trim();
            if !region.is_empty() {
                request = request.header("Ocp-Apim-Subscription-Region", region);
            }
            request = request.json(&json!([{ "Text": text }]));
        }
        "google_translate" => {
            request = request.header("x-goog-api-key", api_key).json(&json!({
                "q": text,
                "source": source_code,
                "target": target_code,
                "format": "text"
            }));
        }
        _ => unreachable!(),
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
        let error = map_provider_error(status, &info, &context);
        return Err(adjust_error_hint(
            error,
            provider_id,
            status,
            provider_name,
            locale,
        ));
    }
    let parsed = match provider_id {
        "deepl" => parse_deepl_response_lang(data.as_ref(), &raw_text, locale),
        "microsoft" => parse_microsoft_response_lang(data.as_ref(), &raw_text, locale),
        "google_translate" => parse_google_response_lang(data.as_ref(), &raw_text, locale),
        _ => unreachable!(),
    }
    .map_err(|error| attach_context(error, provider_name, &endpoint, locale))?;
    Ok((parsed, endpoint))
}

pub async fn translate(
    text: &str,
    source_language: &str,
    target_language: &str,
    settings: &DedicatedSettings,
) -> Result<TranslationResult, AppError> {
    let locale = settings.locale;
    validate_input_lang(text, source_language, target_language, locale)?;
    let provider_id = settings.provider_id.as_str();
    let Some(model) = fixed_model(provider_id) else {
        return Err(unknown_provider_error(provider_id, locale));
    };
    let normalized = normalize_text(text);
    let started_at = Instant::now();
    let (translation, _) = request_translation(
        settings,
        source_language,
        target_language,
        &normalized,
        CHUNK_TIMEOUT_MS,
    )
    .await?;
    Ok(TranslationResult {
        translation,
        segments: 1,
        mode: "mt".to_string(),
        finishes: Vec::new(),
        truncated: false,
        model: model.to_string(),
        provider_id: provider_id.to_string(),
        provider_name: settings.provider_name.clone(),
        ms: started_at.elapsed().as_millis() as u64,
        tokens: None,
        source_language: source_language.to_string(),
        target_language: target_language.to_string(),
    })
}

pub async fn test_connection(
    settings: &DedicatedSettings,
) -> Result<TestConnectionResult, AppError> {
    let Some(model) = fixed_model(&settings.provider_id) else {
        return Err(unknown_provider_error(&settings.provider_id, settings.locale));
    };
    let started_at = Instant::now();
    let (reply, endpoint) =
        request_translation(settings, "zh", "en", "你好", TEST_TIMEOUT_MS).await?;
    Ok(TestConnectionResult {
        ok: true,
        ms: started_at.elapsed().as_millis() as u64,
        reply,
        provider_name: settings.provider_name.clone(),
        model: model.to_string(),
        endpoint,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_http::{start_mock, MockResponse};

    fn settings(provider_id: &str, base_url: &str) -> DedicatedSettings {
        DedicatedSettings {
            provider_id: provider_id.to_string(),
            provider_name: match provider_id {
                "deepl" => "DeepL".to_string(),
                "google_translate" => "谷歌翻译".to_string(),
                _ => "微软翻译".to_string(),
            },
            base_url: base_url.to_string(),
            api_key: "test-secret".to_string(),
            region: if provider_id == "microsoft" {
                "eastasia".to_string()
            } else {
                String::new()
            },
            locale: Lang::Zh,
        }
    }

    #[test]
    fn provider_language_codes_cover_chinese_variants() {
        assert_eq!(
            language_codes("deepl", "zh", "zh-TW").unwrap(),
            ("ZH".to_string(), "ZH-HANT".to_string())
        );
        assert_eq!(
            language_codes("deepl", "en", "pt").unwrap(),
            ("EN".to_string(), "PT-PT".to_string())
        );
        assert_eq!(
            language_codes("microsoft", "zh", "zh-TW").unwrap(),
            ("zh-Hans".to_string(), "zh-Hant".to_string())
        );
        assert_eq!(
            language_codes("google_translate", "zh", "en").unwrap(),
            ("zh-CN".to_string(), "en".to_string())
        );
        assert_eq!(
            language_codes("google_translate", "en", "zh-TW").unwrap(),
            ("en".to_string(), "zh-TW".to_string())
        );
        assert_eq!(fixed_model("deepl"), Some("DeepL"));
        assert_eq!(fixed_model("microsoft"), Some("Microsoft Translator"));
        assert_eq!(fixed_model("google_translate"), Some("Google Translate"));
        assert!(!is_dedicated_provider("deepseek"));
    }

    #[tokio::test]
    async fn deepl_translate_uses_header_auth_and_language_codes() {
        let server = start_mock(|request, _| {
            if request.path == "/v2/translate"
                && request.headers.get("authorization").map(String::as_str)
                    == Some("DeepL-Auth-Key test-secret")
            {
                let body = request.json();
                assert_eq!(body["text"][0], "你好");
                assert_eq!(body["source_lang"], "ZH");
                assert_eq!(body["target_lang"], "EN-US");
                MockResponse::json(
                    200,
                    json!({ "translations": [{ "text": "Hello", "detected_source_language": "ZH" }] }),
                )
            } else {
                MockResponse::json(401, json!({ "message": "bad key" }))
            }
        })
        .await;
        let result = translate("你好", "zh", "en", &settings("deepl", &server.base_url))
            .await
            .unwrap();
        assert_eq!(result.translation, "Hello");
        assert_eq!(result.provider_id, "deepl");
        assert_eq!(result.model, "DeepL");
        assert_eq!(result.segments, 1);
        assert!(result.tokens.is_none());
        assert_eq!(server.requests.lock().unwrap()[0].path, "/v2/translate");
    }

    #[tokio::test]
    async fn microsoft_translate_uses_region_header_and_query() {
        let server = start_mock(|request, _| {
            if request.path.starts_with("/translate?")
                && request.headers.get("ocp-apim-subscription-key").map(String::as_str)
                    == Some("test-secret")
                && request.headers.get("ocp-apim-subscription-region").map(String::as_str)
                    == Some("eastasia")
            {
                let body = request.json();
                assert_eq!(body[0]["Text"], "你好");
                MockResponse::json(
                    200,
                    json!([{ "detectedLanguage": { "language": "zh-Hans" }, "translations": [{ "text": "Hello", "to": "en" }] }]),
                )
            } else {
                MockResponse::json(401, json!({ "error": { "code": 401000, "message": "bad credential" } }))
            }
        })
        .await;
        let result = translate("你好", "zh", "en", &settings("microsoft", &server.base_url))
            .await
            .unwrap();
        assert_eq!(result.translation, "Hello");
        assert_eq!(result.model, "Microsoft Translator");
        assert_eq!(result.provider_id, "microsoft");
        assert!(result.tokens.is_none());
        let requests = server.requests.lock().unwrap();
        assert!(requests[0].path.contains("api-version=3.0"));
        assert!(requests[0].path.contains("from=zh-Hans"));
        assert!(requests[0].path.contains("to=en"));
    }

    #[tokio::test]
    async fn deepl_quota_and_microsoft_auth_errors_have_specific_hints() {
        let quota_server =
            start_mock(|_, _| MockResponse::json(456, json!({ "message": "Quota exceeded" })))
                .await;
        let quota = translate(
            "你好",
            "zh",
            "en",
            &settings("deepl", &quota_server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(quota.code, "QUOTA");
        assert!(quota.message.contains("字符额度已用完"));
        assert!(!quota.message.contains("本月"));
        assert!(quota.hint.contains("一次性 100 万"));
        assert!(quota.hint.contains("每月 50 万"));

        let auth_server = start_mock(|_, _| {
            MockResponse::json(401, json!({ "message": "Wrong auth key" }))
        })
        .await;
        let auth = translate(
            "你好",
            "zh",
            "en",
            &settings("deepl", &auth_server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(auth.status, 401);
        assert!(auth.hint.contains("DeepL API Key"));

        let microsoft_server = start_mock(|_, _| {
            MockResponse::json(
                401,
                json!({ "error": { "code": 401000, "message": "invalid subscription" } }),
            )
        })
        .await;
        let microsoft_auth = translate(
            "你好",
            "zh",
            "en",
            &settings("microsoft", &microsoft_server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(microsoft_auth.status, 401);
        assert!(microsoft_auth.message.contains("微软翻译"));
        assert!(microsoft_auth.hint.contains("区域"));
        assert!(microsoft_auth.hint.contains("200 万"));
    }

    #[tokio::test]
    async fn google_translate_uses_api_key_header_and_v2_body() {
        let server = start_mock(|request, _| {
            if request.path == "/language/translate/v2"
                && request.headers.get("x-goog-api-key").map(String::as_str)
                    == Some("test-secret")
            {
                let body = request.json();
                assert_eq!(body["q"], "你好");
                assert_eq!(body["source"], "zh-CN");
                assert_eq!(body["target"], "en");
                assert_eq!(body["format"], "text");
                MockResponse::json(
                    200,
                    json!({ "data": { "translations": [{ "translatedText": "Hello", "detectedSourceLanguage": "zh-CN" }] } }),
                )
            } else {
                MockResponse::json(403, json!({ "error": { "message": "bad key" } }))
            }
        })
        .await;
        let result = translate("你好", "zh", "en", &settings("google_translate", &server.base_url))
            .await
            .unwrap();
        assert_eq!(result.translation, "Hello");
        assert_eq!(result.provider_id, "google_translate");
        assert_eq!(result.model, "Google Translate");
        assert!(result.tokens.is_none());
        assert_eq!(server.requests.lock().unwrap()[0].path, "/language/translate/v2");
    }

    #[tokio::test]
    async fn google_translate_auth_errors_have_specific_hints() {
        let server = start_mock(|_, _| {
            MockResponse::json(403, json!({ "error": { "message": "API key not valid" } }))
        })
        .await;
        let error = translate(
            "你好",
            "zh",
            "en",
            &settings("google_translate", &server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(error.status, 403);
        assert!(error.hint.contains("Cloud Translation API"));
    }

    #[tokio::test]
    async fn english_locale_explains_updated_deepl_quota() {
        let server =
            start_mock(|_, _| MockResponse::json(456, json!({ "message": "Quota exceeded" })))
                .await;
        let mut config = settings("deepl", &server.base_url);
        config.locale = Lang::En;
        let error = translate("你好", "zh", "en", &config).await.unwrap_err();
        assert_eq!(error.code, "QUOTA");
        assert!(error.hint.contains("one-time allowance of 1,000,000 characters"));
        assert!(error.hint.contains("500,000 characters per month"));
        assert!(!error.hint.contains("字符"));
    }

    #[test]
    fn malformed_or_empty_responses_are_rejected() {
        assert_eq!(
            parse_deepl_response(Some(&json!({ "translations": [{ "text": "ok" }] })), "").unwrap(),
            "ok"
        );
        assert_eq!(
            parse_microsoft_response(Some(&json!([{ "translations": [{ "text": "ok" }] }])), "")
                .unwrap(),
            "ok"
        );
        assert_eq!(
            parse_deepl_response(Some(&json!({ "translations": [] })), "{}")
                .unwrap_err()
                .code,
            "INVALID_RESPONSE"
        );
        assert_eq!(
            parse_microsoft_response(Some(&json!({})), "{}")
                .unwrap_err()
                .code,
            "INVALID_RESPONSE"
        );
        assert_eq!(
            parse_google_response(
                Some(&json!({ "data": { "translations": [{ "translatedText": "ok" }] } })),
                ""
            )
            .unwrap(),
            "ok"
        );
        assert_eq!(
            parse_google_response(Some(&json!({ "data": { "translations": [] } })), "{}")
                .unwrap_err()
                .code,
            "INVALID_RESPONSE"
        );
    }
}
