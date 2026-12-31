//! 消息回复：把用户想回复客户的内容改成可直接发送的 WhatsApp 或在线客服消息。
//!
//! 提示词集中在 `shared/prompts.json`，按“公共底线 + 聊天回复提示词”拼装。

use crate::chunking::{chunk_chars, compute_joiners, max_input_chars, split_text};
use crate::definitions::provider_name as provider_name_by_id;
use crate::errors::AppError;
use crate::i18n::{tr, Lang};
use crate::prompts;
use crate::translator::{
    add_usage, completion_endpoint_lang, is_incomplete_finish, reply_tokens, request_completion,
    validate_model_lang, TranslationSettings, Usage, CHUNK_TIMEOUT_MS,
};
use crate::util::{format_count, utf16_len};
use serde::Serialize;
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageReplyResult {
    pub reply_text: String,
    pub segments: usize,
    pub finishes: Vec<String>,
    pub truncated: bool,
    pub model: String,
    pub provider_id: String,
    pub provider_name: String,
    pub ms: u64,
    pub tokens: Option<Usage>,
}

fn validate_message_input(text: &str, lang: Lang) -> Result<(), AppError> {
    if text.trim().is_empty() {
        return Err(AppError::new(
            "EMPTY_TEXT",
            tr(lang, "请输入要回复客户的内容", "Enter the content you want to send to your customer"),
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
            "请删减内容，或分成几条较短的消息分别生成。",
            "Shorten the content or split it into several shorter messages and generate them separately.",
        )));
    }
    Ok(())
}

fn join_message_parts(parts: &[String], joiners: &[String]) -> String {
    if parts.is_empty() {
        return String::new();
    }
    let mut result = parts[0].clone();
    for index in 1..parts.len() {
        let joiner = joiners.get(index - 1).map(String::as_str).unwrap_or("\n");
        result.push_str(if joiner.trim().is_empty() { "\n" } else { joiner });
        result.push_str(&parts[index]);
    }
    result
}

/// 生成可直接发送的客户消息回复。`target_language` 是当前输出语言。
pub async fn reply_message(
    text: &str,
    target_language: &str,
    settings: &TranslationSettings,
) -> Result<MessageReplyResult, AppError> {
    let locale = settings.locale;
    validate_message_input(text, locale)?;
    let target = target_language.trim();
    if target.is_empty() {
        return Err(AppError::new(
            "INVALID_LANGUAGE",
            tr(locale, "请选择输出语言", "Choose an output language"),
            400,
        ));
    }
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
    let system = prompts::message_system(target, with_context)?;
    let joiners = compute_joiners(text, &chunks);
    let mut finishes = Vec::new();
    let mut parts = Vec::new();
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
            Some(0.3),
            locale,
        )
        .await?;
        usage = add_usage(usage, attempt.usage.clone());

        if attempt.reply.is_empty() {
            return Err(AppError::new(
                "EMPTY_RESULT",
                tr(
                    locale,
                    format!("{provider_name} 已响应，但没有返回消息内容"),
                    format!("{provider_name} responded but returned no message content"),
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

    let truncated = finishes.iter().any(|finish| is_incomplete_finish(finish));
    Ok(MessageReplyResult {
        reply_text: join_message_parts(&parts, &joiners),
        segments: chunks.len(),
        finishes,
        truncated,
        model,
        provider_id,
        provider_name,
        ms: started_at.elapsed().as_millis() as u64,
        tokens: usage,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_http::{start_mock, MockResponse};
    use serde_json::{json, Value};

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

    fn settings(base_url: &str) -> TranslationSettings {
        TranslationSettings {
            provider_id: "deepseek".to_string(),
            provider_name: "DeepSeek".to_string(),
            base_url: base_url.to_string(),
            api_key: "sk-test-secret".to_string(),
            model: "deepseek-chat".to_string(),
            locale: Lang::Zh,
        }
    }

    #[tokio::test]
    async fn reply_message_uses_chat_prompt_and_returns_text_with_usage() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion(
                    "Sample sent yesterday. DHL tracking number: 7788123456. It should arrive in about 3-5 days; please confirm the color once you receive it.",
                    "stop",
                    Some(json!({ "prompt_tokens": 20, "completion_tokens": 30, "total_tokens": 50 })),
                ),
            )
        })
        .await;
        let result = reply_message(
            "样品昨天已经发了，DHL单号7788123456，大概3到5天到，收到后麻烦确认一下颜色",
            "en",
            &settings(&server.base_url),
        )
        .await
        .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        let body = requests[0].json();
        assert_eq!(body["temperature"], 0.3);
        let system = body["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("你是经验丰富的外贸业务语言专家"));
        assert!(system.contains("本次任务：把用户想回复客户的内容改成可直接发送的 WhatsApp 或在线客服消息，用 English 输出"));
        assert!(system.contains("原文没有表情符号就不添加"));
        assert_eq!(
            body["messages"][1]["content"],
            "<text>\n样品昨天已经发了，DHL单号7788123456，大概3到5天到，收到后麻烦确认一下颜色\n</text>"
        );
        assert!(result.reply_text.contains("DHL"));
        assert_eq!(result.tokens.unwrap().total, Some(50));
        assert!(!result.truncated);
    }

    #[tokio::test]
    async fn empty_message_input_is_rejected_before_network() {
        let server = start_mock(|_, _| MockResponse::json(200, completion("x", "stop", None))).await;
        let error = reply_message("   ", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "EMPTY_TEXT");
        assert!(server.requests.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn message_finish_length_does_not_return_partial_text() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, completion("Sample sent", "length", None))
        })
        .await;
        let error = reply_message("已发货", "en", &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "INCOMPLETE_RESULT");
    }

    #[tokio::test]
    async fn english_locale_validation_returns_english_text() {
        let mut config = settings("http://127.0.0.1:9");
        config.locale = Lang::En;
        let error = reply_message("   ", "en", &config).await.unwrap_err();
        assert_eq!(error.code, "EMPTY_TEXT");
        assert!(error.message.contains("Enter the content"));
        assert!(!error.message.contains("请"));
    }
}
