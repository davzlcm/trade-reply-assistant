use crate::chunking::{chunk_chars, compute_joiners, join_translations, max_input_chars, split_text};
use crate::definitions::{language_of, languages, provider_name as provider_name_by_id, Language};
use crate::errors::{
    extract_provider_error, map_provider_error, map_reqwest_error, parse_response_body, AppError,
    ErrorContext,
};
use crate::http::client;
use crate::i18n::{tr, Lang};
use crate::prompts;
use crate::providers::provider_endpoint_lang;
use crate::util::{format_count, utf16_len};
use regex::Regex;
use reqwest::header::{ACCEPT, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

pub const CHUNK_TIMEOUT_MS: u64 = 120_000;
pub const TEST_TIMEOUT_MS: u64 = 25_000;
pub const ANTHROPIC_VERSION: &str = "2023-06-01";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct Usage {
    pub input: Option<u64>,
    pub output: Option<u64>,
    pub total: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct TranslationSettings {
    pub provider_id: String,
    pub provider_name: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub locale: Lang,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationResult {
    pub translation: String,
    pub segments: usize,
    pub mode: String,
    pub finishes: Vec<String>,
    pub truncated: bool,
    pub model: String,
    pub provider_id: String,
    pub provider_name: String,
    pub ms: u64,
    pub tokens: Option<Usage>,
    pub source_language: String,
    pub target_language: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionResult {
    pub ok: bool,
    pub ms: u64,
    pub reply: String,
    pub provider_name: String,
    pub model: String,
    pub endpoint: String,
}

#[derive(Debug, Clone)]
pub(crate) struct CompletionResult {
    pub(crate) reply: String,
    pub(crate) finish: String,
    pub(crate) usage: Option<Usage>,
}

struct RawAttempt {
    status: u16,
    data: Option<Value>,
    raw_text: String,
}

pub fn supported_language_codes() -> Vec<String> {
    languages()
        .iter()
        .map(|language| language.code.clone())
        .collect()
}

pub fn language_of_code(code: &str) -> Result<Language, AppError> {
    language_of_code_lang(code, Lang::Zh)
}

pub fn language_of_code_lang(code: &str, lang: Lang) -> Result<Language, AppError> {
    language_of(code).ok_or_else(|| {
        AppError::new(
            "INVALID_LANGUAGE",
            tr(lang, format!("不支持的语言：{code}"), format!("Unsupported language: {code}")),
            400,
        )
    })
}

pub fn reply_tokens(chunk: &str) -> u64 {
    let estimated = ((utf16_len(chunk) as f64) * 2.8).ceil() as u64;
    estimated.clamp(1024, 8192)
}

pub fn validate_model(model: &str) -> Result<String, AppError> {
    validate_model_lang(model, Lang::Zh)
}

pub fn validate_model_lang(model: &str, lang: Lang) -> Result<String, AppError> {
    let value = model.trim();
    if value.is_empty() {
        return Err(AppError::new(
            "INVALID_MODEL",
            tr(lang, "请填写或选择模型", "Enter or select a model"),
            400,
        ));
    }
    if utf16_len(value) > 200 {
        return Err(AppError::new(
            "INVALID_MODEL",
            tr(lang, "模型名称过长", "The model name is too long"),
            400,
        ));
    }
    Ok(value.to_string())
}

pub fn validate_input(
    text: &str,
    source_language: &str,
    target_language: &str,
) -> Result<(), AppError> {
    validate_input_lang(text, source_language, target_language, Lang::Zh)
}

pub fn validate_input_lang(
    text: &str,
    source_language: &str,
    target_language: &str,
    lang: Lang,
) -> Result<(), AppError> {
    if text.trim().is_empty() {
        return Err(AppError::new(
            "EMPTY_TEXT",
            tr(lang, "请输入要翻译的内容", "Enter the text to translate"),
            400,
        ));
    }
    if utf16_len(text) > max_input_chars() {
        return Err(AppError::new(
            "TEXT_TOO_LONG",
            tr(
                lang,
                format!(
                    "单次最多支持 {} 个字符，当前为 {} 个字符",
                    format_count(max_input_chars()),
                    format_count(utf16_len(text))
                ),
                format!(
                    "Up to {} characters per request; the current text has {} characters",
                    format_count(max_input_chars()),
                    format_count(utf16_len(text))
                ),
            ),
            413,
        )
        .with_hint(tr(
            lang,
            "请删减内容，或分成多篇较短的文章分别翻译。",
            "Shorten the text or split it into shorter passages and translate them separately.",
        )));
    }
    language_of_code_lang(source_language, lang)?;
    language_of_code_lang(target_language, lang)?;
    if source_language == target_language {
        return Err(AppError::new(
            "SAME_LANGUAGE",
            tr(lang, "源语言和目标语言不能相同", "Source and target languages must be different"),
            400,
        ));
    }
    Ok(())
}

pub fn is_anthropic(provider_id: &str) -> bool {
    provider_id.eq_ignore_ascii_case("anthropic")
}

pub(crate) fn completion_endpoint(
    provider_id: &str,
    base_url: Option<&str>,
) -> Result<String, AppError> {
    completion_endpoint_lang(provider_id, base_url, Lang::Zh)
}

pub(crate) fn completion_endpoint_lang(
    provider_id: &str,
    base_url: Option<&str>,
    lang: Lang,
) -> Result<String, AppError> {
    let suffix = if is_anthropic(provider_id) {
        "/messages"
    } else {
        "/chat/completions"
    };
    provider_endpoint_lang(provider_id, base_url, suffix, lang)
}

pub fn is_incomplete_finish(finish: &str) -> bool {
    matches!(finish, "length" | "content_filter" | "error" | "refusal" | "pause" | "tool_calls" | "function_call" | "tool_use")
}

fn max_tokens_too_large(message: &str) -> bool {
    let mentions_budget =
        message.contains("max_tokens") || message.contains("max_completion_tokens");
    let too_large = message.contains("too large")
        || message.contains("too long")
        || message.contains("exceed")
        || message.contains("maximum")
        || message.contains("at most")
        || message.contains("greater than")
        || message.contains("must be less")
        || message.contains("must be <=")
        || message.contains("<=")
        || message.contains("max value")
        || message.contains("valid range");
    mentions_budget && too_large
}

fn strip_code_fence_start_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"^```[a-zA-Z]*\s*\n?").expect("valid regex"))
}

fn strip_code_fence_end_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"\n?```$").expect("valid regex"))
}

/// 轻量清洗：去掉代码块围栏、`<text>` 标签和首尾空行，保留正文中的换行。
pub fn clean_reply(text: &str) -> String {
    let trimmed = text.trim_matches(|character: char| {
        character == ' ' || character == '\t' || character == '\r' || character == '\n'
    });
    let mut value = strip_code_fence_start_regex()
        .replace(trimmed, "")
        .to_string();
    value = strip_code_fence_end_regex()
        .replace(value.trim_end(), "")
        .to_string();
    prompts::strip_text_tags(&value)
        .trim_matches(|character: char| {
            character == ' ' || character == '\t' || character == '\r' || character == '\n'
        })
        .to_string()
}

fn extract_message_content(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => {
            let mut result = String::new();
            for part in parts {
                if let Some(text) = part.as_str() {
                    result.push_str(text);
                    continue;
                }
                let kind = part.get("type").and_then(Value::as_str).unwrap_or("");
                if !matches!(kind, "" | "text" | "output_text") {
                    continue;
                }
                if let Some(text) = part.get("text").and_then(Value::as_str) {
                    result.push_str(text);
                } else if let Some(text) = part.get("content").and_then(Value::as_str) {
                    result.push_str(text);
                }
            }
            result
        }
        _ => String::new(),
    }
}

/// Anthropic Messages API 的 content 是内容块数组，只取正文文本块，跳过思考过程。
fn extract_anthropic_content(content: Option<&Value>) -> Option<String> {
    let parts = content?.as_array()?;
    let mut result = String::new();
    for part in parts {
        let kind = part.get("type").and_then(Value::as_str).unwrap_or("text");
        if kind != "text" {
            continue;
        }
        if let Some(text) = part.get("text").and_then(Value::as_str) {
            result.push_str(text);
        }
    }
    Some(result)
}

fn normalize_anthropic_finish(stop_reason: &str) -> String {
    match stop_reason {
        "" => String::new(),
        "max_tokens" => "length".to_string(),
        "end_turn" | "stop_sequence" => "stop".to_string(),
        "pause_turn" => "pause".to_string(),
        "refusal" => "content_filter".to_string(),
        other => other.to_string(),
    }
}

fn token_number(value: Option<&Value>) -> Option<u64> {
    let number = match value {
        Some(Value::Number(number)) => number.as_f64(),
        Some(Value::String(text)) => text.trim().parse::<f64>().ok(),
        _ => None,
    }?;
    if number.is_finite() && number >= 0.0 {
        Some(number.round() as u64)
    } else {
        None
    }
}

pub fn extract_usage(data: Option<&Value>) -> Option<Usage> {
    let usage = data?.get("usage")?.as_object()?;
    let input = token_number(
        usage
            .get("prompt_tokens")
            .or_else(|| usage.get("input_tokens"))
            .or_else(|| usage.get("promptTokens")),
    );
    let output = token_number(
        usage
            .get("completion_tokens")
            .or_else(|| usage.get("output_tokens"))
            .or_else(|| usage.get("completionTokens")),
    );
    let mut total = token_number(
        usage
            .get("total_tokens")
            .or_else(|| usage.get("totalTokens")),
    );
    if total.is_none() && (input.is_some() || output.is_some()) {
        total = Some(input.unwrap_or(0) + output.unwrap_or(0));
    }
    if input.is_none() && output.is_none() && total.is_none() {
        return None;
    }
    Some(Usage {
        input,
        output,
        total,
    })
}

pub fn add_usage(accumulator: Option<Usage>, usage: Option<Usage>) -> Option<Usage> {
    let Some(usage) = usage else {
        return accumulator;
    };
    let mut next = accumulator.unwrap_or_default();
    if let Some(value) = usage.input {
        next.input = Some(next.input.unwrap_or(0) + value);
    }
    if let Some(value) = usage.output {
        next.output = Some(next.output.unwrap_or(0) + value);
    }
    if let Some(value) = usage.total {
        next.total = Some(next.total.unwrap_or(0) + value);
    }
    Some(next)
}

async fn send_completion(
    endpoint: &str,
    api_key: &str,
    payload: &Value,
    timeout_ms: u64,
    context: &ErrorContext,
    provider_id: &str,
) -> Result<RawAttempt, AppError> {
    let mut request = client()
        .post(endpoint)
        .timeout(Duration::from_millis(timeout_ms))
        .header(CONTENT_TYPE, "application/json")
        .header(ACCEPT, "application/json");
    request = if is_anthropic(provider_id) {
        request
            .header("x-api-key", api_key)
            .header("anthropic-version", ANTHROPIC_VERSION)
    } else {
        request.bearer_auth(api_key)
    };
    let request = request.json(payload);
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    let retry = request.try_clone();
    let mut result = request.send().await;
    if let (Some(retry), Err(error)) = (retry, &result) {
        // Only repeat failures before the connection is established.
        if error.is_connect() && !error.is_timeout() {
            tokio::time::sleep(Duration::from_millis(200)).await;
            let remaining = deadline.saturating_duration_since(Instant::now());
            if !remaining.is_zero() {
                result = retry.timeout(remaining).send().await;
            }
        }
    }
    let response = result.map_err(|error| map_reqwest_error(&error, context, timeout_ms))?;
    let status = response.status().as_u16();
    let raw_text = response
        .text()
        .await
        .map_err(|error| map_reqwest_error(&error, context, timeout_ms))?;
    let data = parse_response_body(&raw_text);
    Ok(RawAttempt {
        status,
        data,
        raw_text,
    })
}

fn add_reasoning_options(provider_id: &str, model: &str, body: &mut Value) {
    let model = model.to_ascii_lowercase();
    let model_name = model.rsplit('/').next().unwrap_or(&model);
    let glm_requires_reasoning = model_name.starts_with("glm-5.3");
    if provider_id == "deepseek" && matches!(model_name, "deepseek-flash" | "deepseek-chat") {
        body["thinking"] = json!({ "type": "disabled" });
    }
    if provider_id == "glm" && !glm_requires_reasoning &&
        (model_name.starts_with("glm-4.7") || model_name.starts_with("glm-5.1")) {
        body["thinking"] = json!({ "type": "disabled" });
    }
    if provider_id == "openrouter" && !glm_requires_reasoning {
        body["reasoning"] = json!({ "enabled": false });
    }
    if matches!(provider_id, "glm" | "openrouter") && glm_requires_reasoning {
        let budget = body["max_tokens"].as_u64().unwrap_or_default();
        body["max_tokens"] = json!(budget + 4096);
    }
}

fn has_reasoning_without_answer(data: Option<&Value>) -> bool {
    let Some(message) = data.and_then(|data| data.pointer("/choices/0/message")) else {
        return false;
    };
    ["reasoning", "reasoning_content"].iter().any(|key| {
        message.get(key).and_then(Value::as_str).is_some_and(|text| !text.trim().is_empty())
    }) || message.get("reasoning_details").and_then(Value::as_array).is_some_and(|parts| !parts.is_empty())
}

pub(crate) async fn request_completion(
    provider_id: &str,
    endpoint: &str,
    api_key: &str,
    model: &str,
    provider_name: &str,
    system: &str,
    user_text: &str,
    max_tokens: u64,
    timeout_ms: u64,
    temperature: Option<f64>,
    locale: Lang,
) -> Result<CompletionResult, AppError> {
    let context = ErrorContext {
        provider_name: provider_name.to_string(),
        endpoint: endpoint.to_string(),
        locale,
    };
    let anthropic = is_anthropic(provider_id);
    let mut body = if anthropic {
        json!({
            "model": model,
            "system": system,
            "messages": [{ "role": "user", "content": user_text }],
            "max_tokens": max_tokens,
            "stream": false
        })
    } else {
        json!({
            "model": model,
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": user_text }
            ],
            "max_tokens": max_tokens,
            "stream": false
        })
    };
    if let Some(value) = temperature {
        if let Some(object) = body.as_object_mut() {
            object.insert("temperature".to_string(), json!(value));
        }
    }
    add_reasoning_options(provider_id, model, &mut body);

    let started = Instant::now();
    let mut adjustments = 0usize;
    let mut retried_budget = false;
    let mut reduced_budget = false;
    let mut usage = None;
    loop {
        let remaining = Duration::from_millis(timeout_ms).saturating_sub(started.elapsed());
        if remaining.is_zero() {
            return Err(crate::errors::map_network_error_text("", "ETIMEDOUT", true, timeout_ms, &context));
        }
        let attempt = send_completion(endpoint, api_key, &body, remaining.as_millis().max(1) as u64, &context, provider_id).await?;
        let token_field = if body.get("max_completion_tokens").is_some() { "max_completion_tokens" } else { "max_tokens" };
        if (200..300).contains(&attempt.status) && !attempt.data.as_ref().and_then(|data| data.get("error")).is_some_and(|error| !error.is_null()) {
            let mut result = parse_completion(&attempt, &context, provider_id)?;
            usage = add_usage(usage, result.usage.take());
            let current_budget = body[token_field].as_u64().unwrap_or_default();
            let reasoning_only = result.reply.is_empty() && has_reasoning_without_answer(attempt.data.as_ref())
                && matches!(result.finish.as_str(), "stop" | "");
            if !retried_budget && !reduced_budget && (result.finish == "length" || reasoning_only) && current_budget < 16_384 {
                retried_budget = true;
                body[token_field] = json!(current_budget.saturating_mul(2).clamp(4096, 16_384));
                continue;
            }
            if is_incomplete_finish(&result.finish) {
                return Err(incomplete_result_error(&result.finish, &context));
            }
            result.usage = usage;
            return Ok(result);
        }

        let mut info = extract_provider_error(attempt.data.as_ref(), &attempt.raw_text);
        if !api_key.is_empty() {
            info.message = info.message.replace(api_key, "[API key redacted]");
        }
        let status = if (200..300).contains(&attempt.status) {
            info.code.parse::<u16>().ok().filter(|value| (400..600).contains(value)).unwrap_or(502)
        } else {
            attempt.status
        };
        if !matches!(status, 400 | 422) || adjustments >= 3 {
            return Err(map_provider_error(status, &info, &context));
        }
        let message = info.message.to_lowercase();
        let mut changed = false;
        if !anthropic
            && message.contains("max_completion_tokens")
            && body.get("max_tokens").is_some()
        {
            if let Some(object) = body.as_object_mut() {
                if let Some(value) = object.remove("max_tokens") {
                    object.insert("max_completion_tokens".to_string(), value);
                    changed = true;
                }
            }
        } else if let Some(field) = ["thinking", "reasoning"].into_iter().find(|field| {
            body.get(*field).is_some() && (info.param == *field || message.contains(*field))
                && ["support", "invalid", "unknown", "not allowed", "reject", "not permitted", "cannot", "does not allow"].iter().any(|term| message.contains(term))
        }) {
            body.as_object_mut().expect("completion payload object").remove(field);
            changed = true;
        } else if message.contains("temperature")
            && (message.contains("support")
                || message.contains("unsupported")
                || message.contains("not allowed")
                || message.contains("invalid"))
            && body.get("temperature").is_some()
        {
            if let Some(object) = body.as_object_mut() {
                object.remove("temperature");
                changed = true;
            }
        } else if max_tokens_too_large(&message) {
            let field = if body.get("max_completion_tokens").is_some() {
                "max_completion_tokens"
            } else {
                "max_tokens"
            };
            if let Some(current) = body.get(field).and_then(Value::as_u64) {
                let reduced = if current > 8192 {
                    8192
                } else if current > 4096 {
                    4096
                } else if current > 2048 {
                    2048
                } else if current > 1024 {
                    1024
                } else {
                    0
                };
                if reduced > 0 {
                    if let Some(object) = body.as_object_mut() {
                        object.insert(field.to_string(), json!(reduced));
                        reduced_budget = true;
                        changed = true;
                    }
                }
            }
        }
        if !changed {
            return Err(map_provider_error(status, &info, &context));
        }
        adjustments += 1;
    }
}

fn incomplete_result_error(finish: &str, context: &ErrorContext) -> AppError {
    let locale = context.locale;
    let hint = match finish {
        "length" => tr(locale, "模型在输出额度用完前没有完成。可缩短输入或选用支持更长输出的模型。", "The model ran out of output tokens. Try shorter text or a model with a larger output limit."),
        "content_filter" | "refusal" => tr(locale, "服务商停止了输出。请查看服务商的使用规则。", "The provider stopped the output. Check its usage rules."),
        _ => tr(locale, "模型未正常完成正文，请重试或选择其他模型。", "The model did not complete the text. Retry or choose another model."),
    };
    AppError::new("INCOMPLETE_RESULT", tr(locale, "模型没有返回完整结果", "The model did not return a complete result"), 0)
        .with_detail(format!("finish_reason: {finish}"))
        .with_hint(hint)
        .with_endpoint(&context.endpoint)
        .with_provider(&context.provider_name)
}

fn parse_completion(attempt: &RawAttempt, context: &ErrorContext, provider_id: &str) -> Result<CompletionResult, AppError> {
    let locale = context.locale;
    let endpoint = &context.endpoint;
    let provider_name = &context.provider_name;

    if is_anthropic(provider_id) {
        let data = attempt
            .data
            .as_ref()
            .ok_or_else(|| {
                invalid_response_error(
                    attempt.status,
                    endpoint,
                    provider_name,
                    provider_id,
                    locale,
                )
            })?;
        let content = extract_anthropic_content(data.get("content")).ok_or_else(|| {
            invalid_response_error(
                attempt.status,
                endpoint,
                provider_name,
                provider_id,
                locale,
            )
        })?;
        let finish = normalize_anthropic_finish(
            data.get("stop_reason").and_then(Value::as_str).unwrap_or(""),
        );
        return Ok(CompletionResult {
            reply: clean_reply(&content),
            finish,
            usage: extract_usage(Some(data)),
        });
    }

    let Some(choices) = attempt
        .data
        .as_ref()
        .and_then(|data| data.get("choices"))
        .and_then(Value::as_array)
    else {
        return Err(invalid_response_error(
            attempt.status,
            endpoint,
            provider_name,
            provider_id,
            locale,
        ));
    };
    if choices.is_empty() {
        return Err(invalid_response_error(
            attempt.status,
            endpoint,
            provider_name,
            provider_id,
            locale,
        ));
    }
    let choice = &choices[0];
    let content = choice.pointer("/message/content").filter(|value| !value.is_null())
        .or_else(|| choice.get("text"));
    let reply = clean_reply(&extract_message_content(content));
    let finish = choice
        .get("finish_reason")
        .and_then(Value::as_str)
        .unwrap_or("");
    let finish = if choice.get("error").is_some_and(|error| !error.is_null()) {
        "error"
    } else if choice.pointer("/message/refusal").and_then(Value::as_str).is_some_and(|text| !text.is_empty()) {
        "refusal"
    } else {
        finish
    };
    Ok(CompletionResult {
        reply,
        finish: finish.to_string(),
        usage: extract_usage(attempt.data.as_ref()),
    })
}

fn invalid_response_error(
    status: u16,
    endpoint: &str,
    provider_name: &str,
    provider_id: &str,
    locale: Lang,
) -> AppError {
    let hint = if is_anthropic(provider_id) {
        tr(
            locale,
            "请确认 API 地址指向 Anthropic Messages API，并检查服务商返回的 JSON 结构。",
            "Make sure the API URL points to the Anthropic Messages API and check the JSON structure returned by the provider.",
        )
    } else {
        tr(
            locale,
            "请确认 API 地址指向兼容 OpenAI Chat Completions 的接口，并检查服务商返回的 JSON 结构。",
            "Make sure the API URL points to an OpenAI Chat Completions-compatible endpoint and check the JSON structure returned by the provider.",
        )
    };
    AppError::new(
        "INVALID_RESPONSE",
        tr(
            locale,
            format!("{provider_name} 返回了无法识别的响应"),
            format!("{provider_name} returned an unrecognized response"),
        ),
        status,
    )
    .with_hint(hint)
    .with_endpoint(endpoint)
    .with_provider(provider_name)
}

pub async fn translate(
    text: &str,
    source_language: &str,
    target_language: &str,
    settings: &TranslationSettings,
) -> Result<TranslationResult, AppError> {
    let locale = settings.locale;
    validate_input_lang(text, source_language, target_language, locale)?;
    let model = validate_model_lang(&settings.model, locale)?;
    let api_key = settings.api_key.trim();
    if api_key.is_empty() {
        return Err(AppError::new(
            "NO_API_KEY",
            tr(locale, "请先在设置中填写 API Key", "Enter an API key in Settings first"),
            400,
        ));
    }
    let provider_id = if settings.provider_id.trim().is_empty() {
        "custom".to_string()
    } else {
        settings.provider_id.clone()
    };
    let provider_name = if settings.provider_name.trim().is_empty() {
        provider_name_by_id(&provider_id)
    } else {
        settings.provider_name.clone()
    };
    let base_url = if settings.base_url.trim().is_empty() {
        None
    } else {
        Some(settings.base_url.as_str())
    };
    let endpoint = completion_endpoint_lang(&provider_id, base_url, locale)?;

    let started_at = Instant::now();
    let chunks = split_text(text, chunk_chars());
    let with_context = chunks.len() > 1;
    let system = prompts::translate_system(target_language, with_context)?;
    let mut finishes = Vec::new();
    let mut parts = Vec::new();
    let joiners = compute_joiners(text, &chunks);
    let mut usage: Option<Usage> = None;

    for (index, chunk) in chunks.iter().enumerate() {
        let previous = if index > 0 {
            Some(chunks[index - 1].as_str())
        } else {
            None
        };
        let attempt = request_completion(
            &provider_id,
            &endpoint,
            api_key,
            &model,
            &provider_name,
            &system,
            &prompts::wrap_user_with_context(previous, chunk),
            reply_tokens(chunk),
            CHUNK_TIMEOUT_MS,
            Some(0.1),
            locale,
        )
        .await?;
        usage = add_usage(usage, attempt.usage.clone());

        if attempt.reply.is_empty() {
            return Err(AppError::new(
                "EMPTY_RESULT",
                tr(
                    locale,
                    format!("{provider_name} 已响应，但没有返回译文"),
                    format!("{provider_name} responded but returned no translation"),
                ),
                0,
            )
            .with_detail(tr(locale, "服务端返回的内容为空。", "The server returned empty content."))
            .with_hint(tr(
                locale,
                "结果不完整；思考型模型可能因输出额度不足返回空内容，可重试、缩短输入或切换其他模型。",
                "The result is incomplete; reasoning models may return empty content when the output budget is too small. Retry, shorten the input, or switch to another model.",
            ))
            .with_endpoint(&endpoint)
            .with_provider(&provider_name));
        }
        finishes.push(if attempt.finish.is_empty() {
            "stop".to_string()
        } else {
            attempt.finish
        });
        parts.push(attempt.reply);
    }

    let default_joiner = if matches!(target_language, "zh" | "zh-TW" | "ja") {
        ""
    } else {
        " "
    };
    let truncated = finishes.iter().any(|finish| is_incomplete_finish(finish));
    Ok(TranslationResult {
        translation: join_translations(&parts, &joiners, default_joiner),
        segments: chunks.len(),
        mode: if chunks.len() > 1 {
            "chunked".to_string()
        } else {
            "full".to_string()
        },
        finishes,
        truncated,
        model,
        provider_id,
        provider_name,
        ms: started_at.elapsed().as_millis() as u64,
        tokens: usage,
        source_language: source_language.to_string(),
        target_language: target_language.to_string(),
    })
}

pub async fn test_connection(
    base_url: &str,
    api_key: &str,
    model: &str,
    provider_id: &str,
    provider_name: Option<&str>,
) -> Result<TestConnectionResult, AppError> {
    test_connection_lang(base_url, api_key, model, provider_id, provider_name, Lang::Zh).await
}

pub async fn test_connection_lang(
    base_url: &str,
    api_key: &str,
    model: &str,
    provider_id: &str,
    provider_name: Option<&str>,
    locale: Lang,
) -> Result<TestConnectionResult, AppError> {
    let provider_id = if provider_id.trim().is_empty() {
        "custom"
    } else {
        provider_id
    };
    let name = provider_name
        .filter(|value| !value.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| provider_name_by_id(provider_id));
    let base = if base_url.trim().is_empty() {
        None
    } else {
        Some(base_url)
    };
    let endpoint = completion_endpoint_lang(provider_id, base, locale)?;
    let key = api_key.trim();
    let model_name = validate_model_lang(model, locale)?;
    if key.is_empty() {
        return Err(
            AppError::new(
                "NO_API_KEY",
                tr(locale, "请先填写 API Key 再测试连接", "Enter an API key before testing the connection"),
                400,
            )
            .with_hint(tr(
                locale,
                "密钥尚未填写或已清除。密钥输入框留空表示继续使用已保存的密钥。",
                "The key has not been entered or was removed. Leaving the key field blank keeps using the saved key.",
            ))
            .with_provider(&name),
        );
    }
    let started_at = Instant::now();
    let result = request_completion(
        provider_id,
        &endpoint,
        key,
        &model_name,
        &name,
        "You are a connection test. Follow the instruction exactly.",
        "Reply with OK only.",
        32,
        TEST_TIMEOUT_MS,
        Some(0.0),
        locale,
    )
    .await?;
    if result.reply.is_empty() {
        return Err(AppError::new("EMPTY_RESULT", tr(locale,
            "接口已响应，但模型没有生成测试正文。", "The endpoint replied, but the model returned no test text."), 0)
            .with_provider(&name)
            .with_endpoint(&endpoint));
    }
    Ok(TestConnectionResult {
        ok: true,
        ms: started_at.elapsed().as_millis() as u64,
        reply: result.reply,
        provider_name: name,
        model: model_name,
        endpoint,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_http::{start_mock, MockResponse};
    use serde_json::json;

    fn completion(content: &str, finish: &str, usage: Option<Value>) -> Value {
        let mut payload = json!({
            "choices": [{
                "message": { "role": "assistant", "content": content },
                "finish_reason": finish
            }]
        });
        if let Some(usage) = usage {
            payload["usage"] = usage;
        }
        payload
    }

    fn anthropic_completion(text: &str, stop_reason: &str) -> Value {
        json!({
            "content": [
                { "type": "thinking", "thinking": "internal reasoning" },
                { "type": "text", "text": text }
            ],
            "stop_reason": stop_reason,
            "usage": { "input_tokens": 10, "output_tokens": 20 }
        })
    }

    fn settings(base_url: &str) -> TranslationSettings {
        TranslationSettings {
            provider_id: "custom".to_string(),
            provider_name: "测试服务".to_string(),
            base_url: base_url.to_string(),
            api_key: "sk-test-secret".to_string(),
            model: "test-model".to_string(),
            locale: Lang::Zh,
        }
    }

    fn anthropic_settings(base_url: &str) -> TranslationSettings {
        TranslationSettings {
            provider_id: "anthropic".to_string(),
            provider_name: "Anthropic".to_string(),
            base_url: base_url.to_string(),
            api_key: "sk-ant-secret".to_string(),
            model: "claude-sonnet-4-5".to_string(),
            locale: Lang::Zh,
        }
    }

    #[test]
    fn supported_languages_include_traditional_chinese() {
        let codes = supported_language_codes();
        assert_eq!(codes.len(), 16);
        assert!(codes.contains(&"zh-TW".to_string()));
        assert!(codes.contains(&"en".to_string()));
    }

    #[test]
    fn clean_reply_strips_fences_text_tags_and_outer_blank_lines() {
        assert_eq!(
            clean_reply("```text\n  <text>\nDear Tom,\n\nThanks.\n</text>\n```\n"),
            "Dear Tom,\n\nThanks."
        );
        assert_eq!(clean_reply("Reply: Keep this label"), "Reply: Keep this label");
        assert_eq!(clean_reply("   "), "");
    }

    #[test]
    fn reply_budget_is_clamped_between_1024_and_8192() {
        assert_eq!(reply_tokens("hi"), 1024);
        assert_eq!(reply_tokens(&"a".repeat(5000)), 8192);
        assert!(reply_tokens(&"a".repeat(1000)) >= 1024);
        assert!(reply_tokens(&"a".repeat(3000)) > 4096);
    }

    #[test]
    fn openai_content_arrays_skip_reasoning_parts() {
        let content = json!([
            { "type": "reasoning", "text": "hidden chain of thought" },
            { "type": "thinking", "content": "hidden thinking" },
            { "type": "text", "text": "Visible answer" }
        ]);
        assert_eq!(extract_message_content(Some(&content)), "Visible answer");
    }

    #[test]
    fn pause_turn_is_treated_as_incomplete() {
        assert_eq!(normalize_anthropic_finish("pause_turn"), "pause");
        assert!(is_incomplete_finish("pause"));
    }

    #[test]
    fn usage_helpers_support_field_aliases_and_accumulate() {
        let openai = extract_usage(Some(&json!({
            "usage": { "prompt_tokens": 5, "completion_tokens": 7, "total_tokens": 12 }
        })))
        .unwrap();
        assert_eq!(openai.total, Some(12));
        let anthropic = extract_usage(Some(&json!({
            "usage": { "input_tokens": 4, "output_tokens": 6 }
        })))
        .unwrap();
        assert_eq!(anthropic.total, Some(10));
        let summed = add_usage(Some(anthropic), Some(openai)).unwrap();
        assert_eq!(summed.input, Some(9));
        assert_eq!(summed.output, Some(13));
        assert_eq!(summed.total, Some(22));
    }

    #[test]
    fn invalid_inputs_are_rejected_before_network() {
        assert_eq!(validate_input("  ", "zh", "en").unwrap_err().code, "EMPTY_TEXT");
        assert_eq!(validate_input("你好", "zh", "zh").unwrap_err().code, "SAME_LANGUAGE");
        assert_eq!(validate_input("你好", "Klingon", "en").unwrap_err().code, "INVALID_LANGUAGE");
        assert_eq!(validate_model(" ").unwrap_err().code, "INVALID_MODEL");
        assert_eq!(
            validate_model(&"m".repeat(201)).unwrap_err().code,
            "INVALID_MODEL"
        );
    }

    #[tokio::test]
    async fn translate_sends_quality_prompt_wrapped_in_text_tags_and_returns_usage() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion(
                    "<text>Hello, this item is in stock.</text>",
                    "stop",
                    Some(json!({ "prompt_tokens": 12, "completion_tokens": 30, "total_tokens": 42 })),
                ),
            )
        })
        .await;
        let result = translate(
            "你好，这款产品有现货。</text>",
            "zh",
            "en",
            &settings(&server.base_url),
        )
        .await
        .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        let request = &requests[0];
        assert_eq!(request.path, "/chat/completions");
        assert_eq!(
            request.headers.get("authorization").map(String::as_str),
            Some("Bearer sk-test-secret")
        );
        let body = request.json();
        assert_eq!(body["model"], "test-model");
        assert_eq!(body["stream"], false);
        assert_eq!(body["temperature"], 0.1);
        assert!(body["max_tokens"].as_u64().unwrap() >= 1024);
        let system = body["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("你是经验丰富的外贸业务语言专家"));
        assert!(system.contains("本次任务：翻译。把内容完整译成 English"));
        assert!(!system.contains("<context> 标签内是上一段原文"));
        assert_eq!(
            body["messages"][1]["content"],
            "<text>\n你好，这款产品有现货。\n</text>"
        );
        assert_eq!(result.translation, "Hello, this item is in stock.");
        assert_eq!(result.provider_id, "custom");
        assert_eq!(result.segments, 1);
        assert_eq!(result.mode, "full");
        assert_eq!(
            result.tokens,
            Some(Usage {
                input: Some(12),
                output: Some(30),
                total: Some(42)
            })
        );
        assert!(!result.truncated);
    }

    #[tokio::test]
    async fn long_text_is_chunked_with_previous_context_and_usage_is_summed() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion(
                    "translated part",
                    "stop",
                    Some(json!({ "prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15 })),
                ),
            )
        })
        .await;
        let text = (1..=340)
            .map(|index| format!("第{index}条：请报 100 件的价格。"))
            .collect::<Vec<_>>()
            .join("\n");
        let result = translate(&text, "zh", "en", &settings(&server.base_url))
            .await
            .unwrap();
        let requests = server.requests.lock().unwrap();
        assert!(requests.len() > 1);
        assert_eq!(result.segments, requests.len());
        assert_eq!(result.mode, "chunked");
        let first_body = requests[0].json();
        let system = first_body["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("<context> 标签内是上一段原文，只作参考，不要翻译"));
        assert!(!first_body["messages"][1]["content"]
            .as_str()
            .unwrap()
            .starts_with("<context>"));
        for request in requests.iter().skip(1) {
            let body = request.json();
            let user = body["messages"][1]["content"].as_str().unwrap();
            assert!(user.starts_with("<context>\n"));
            assert!(user.contains("\n</context>\n\n<text>\n"));
        }
        let count = requests.len() as u64;
        assert_eq!(result.tokens.unwrap().total, Some(count * 15));
    }

    #[tokio::test]
    async fn empty_content_is_reported_as_incomplete_error_without_retry() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion("   ", "stop", Some(json!({ "prompt_tokens": 7, "completion_tokens": 1, "total_tokens": 8 }))),
            )
        })
        .await;
        let error = translate("有现货吗？", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "EMPTY_RESULT");
        assert_eq!(server.requests.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn incomplete_finish_reasons_are_rejected() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, completion("A truncated translation", "length", None))
        })
        .await;
        let error = translate("你好", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "INCOMPLETE_RESULT");
        assert_eq!(server.requests.lock().unwrap().len(), 2);

        let server = start_mock(|_, _| {
            MockResponse::json(200, completion("Filtered translation", "content_filter", None))
        })
        .await;
        let error = translate("你好", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "INCOMPLETE_RESULT");
        assert_eq!(server.requests.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn openrouter_optional_reasoning_control_can_be_rejected_by_upstream() {
        let server = start_mock(|request, count| {
            let body = request.json();
            if count == 1 {
                assert_eq!(body["reasoning"]["enabled"], false);
                MockResponse::json(422, json!({"error": {"message": "reasoning is not supported", "param": "reasoning"}}))
            } else {
                assert!(body.get("reasoning").is_none());
                MockResponse::json(200, completion("In stock.", "stop", None))
            }
        }).await;
        let mut config = settings(&server.base_url);
        config.provider_id = "openrouter".into();
        let result = translate("有现货。", "zh", "en", &config).await.unwrap();
        assert_eq!(result.translation, "In stock.");
        assert_eq!(server.requests.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn http_success_with_provider_error_is_not_a_completion_or_retried() {
        let server = start_mock(|_, _| MockResponse::json(200, json!({"error": {"code": 429, "message": "Rate limited"}, "choices": []}))).await;
        let error = translate("有现货。", "zh", "en", &settings(&server.base_url)).await.unwrap_err();
        assert_eq!(error.code, "RATE_LIMIT");
        assert_eq!(server.requests.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn anthropic_uses_messages_api_headers_and_text_blocks() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, anthropic_completion("Hello from Claude.", "end_turn"))
        })
        .await;
        let result = translate(
            "你好",
            "zh",
            "en",
            &anthropic_settings(&server.base_url),
        )
        .await
        .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        let request = &requests[0];
        assert_eq!(request.path, "/v1/messages");
        assert_eq!(
            request.headers.get("x-api-key").map(String::as_str),
            Some("sk-ant-secret")
        );
        assert_eq!(
            request.headers.get("anthropic-version").map(String::as_str),
            Some(ANTHROPIC_VERSION)
        );
        assert!(request.headers.get("authorization").is_none());
        let body = request.json();
        assert_eq!(body["model"], "claude-sonnet-4-5");
        assert_eq!(body["temperature"], 0.1);
        assert!(body["system"]
            .as_str()
            .unwrap()
            .contains("本次任务：翻译"));
        assert_eq!(body["messages"][0]["role"], "user");
        assert_eq!(body["messages"][0]["content"], "<text>\n你好\n</text>");
        assert!(body.get("messages").and_then(|m| m.get(1)).is_none());
        assert_eq!(result.translation, "Hello from Claude.");
        assert_eq!(result.finishes, vec!["stop".to_string()]);
        assert_eq!(result.tokens.unwrap().total, Some(30));
        assert!(!result.truncated);
    }

    #[tokio::test]
    async fn anthropic_max_tokens_stop_reason_is_incomplete() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, anthropic_completion("Claude partial", "max_tokens"))
        })
        .await;
        let error = translate(
            "你好",
            "zh",
            "en",
            &anthropic_settings(&server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "INCOMPLETE_RESULT");
    }

    #[tokio::test]
    async fn retries_with_max_completion_tokens_when_provider_requests_it() {
        let server = start_mock(|request, count| {
            if count == 1 {
                MockResponse::json(
                    400,
                    json!({ "error": { "message": "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." } }),
                )
            } else {
                let body = request.json();
                assert_eq!(body["max_completion_tokens"], 1024);
                assert!(body.get("max_tokens").is_none());
                MockResponse::json(200, completion("OK", "stop", None))
            }
        })
        .await;
        let result = translate("你好", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap();
        assert_eq!(result.translation, "OK");
        assert_eq!(server.requests.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn retries_with_smaller_budget_when_provider_rejects_max_tokens() {
        let server = start_mock(|request, count| {
            if count == 1 {
                assert!(request.json()["max_tokens"].as_u64().unwrap() > 4096);
                MockResponse::json(
                    400,
                    json!({ "error": { "message": "max_tokens: 5600 > 4096, which is the maximum allowed number of output tokens for this model" } }),
                )
            } else {
                let body = request.json();
                assert_eq!(body["max_tokens"], 4096);
                MockResponse::json(200, completion("OK", "stop", None))
            }
        })
        .await;
        let result = translate(&"你".repeat(2000), "zh", "en", &settings(&server.base_url))
            .await
            .unwrap();
        assert_eq!(result.translation, "OK");
        assert_eq!(server.requests.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn provider_errors_include_status_endpoint_detail_and_hints() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                401,
                json!({ "error": { "message": "Incorrect API key provided", "type": "invalid_request_error", "param": "api_key" } }),
            )
        })
        .await;
        let error = translate("你好", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "AUTH");
        assert!(!error.message.is_empty());
        assert!(error.endpoint.contains("/chat/completions"));
        assert!(!error.hint.is_empty());
    }

    #[tokio::test]
    async fn invalid_json_choices_produce_detailed_invalid_response() {
        let server = start_mock(|_, _| MockResponse::text(200, "{\"choices\":\"nope\"}")).await;
        let error = translate("你好", "zh", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "INVALID_RESPONSE");
        assert!(error.hint.contains("OpenAI"));
    }

    #[tokio::test]
    async fn test_connection_uses_a_tiny_request_and_rejects_empty_content() {
        let server = start_mock(|_, _| MockResponse::json(200, completion("   ", "stop", None))).await;
        let error = test_connection(
            &server.base_url,
            "sk-test",
            "test-model",
            "custom",
            Some("测试服务"),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "EMPTY_RESULT");
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests[0].json()["max_tokens"], 32);
        assert_eq!(requests[0].json()["temperature"], 0.0);
    }

    #[tokio::test]
    async fn anthropic_test_connection_uses_messages_endpoint() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, anthropic_completion("OK", "end_turn"))
        })
        .await;
        let result = test_connection(
            &server.base_url,
            "sk-ant",
            "claude-sonnet-4-5",
            "anthropic",
            Some("Anthropic"),
        )
        .await
        .unwrap();
        assert_eq!(result.reply, "OK");
        assert!(result.endpoint.ends_with("/messages"));
    }

    #[tokio::test]
    async fn test_connection_rejects_success_without_choices() {
        let server = start_mock(|_, _| MockResponse::json(200, json!({ "ok": true }))).await;
        let error = test_connection(
            &server.base_url,
            "sk-test",
            "test-model",
            "custom",
            Some("测试服务"),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "INVALID_RESPONSE");
    }
}
