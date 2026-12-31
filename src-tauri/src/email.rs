//! 邮件优化：把用户写好的邮件改写为更正式、更礼貌、更简洁或更符合商务表达的可直接发送版本。
//!
//! 提示词集中在 `shared/prompts.json`；请求按“公共底线 + 场景提示词 + 模式提示词”拼装，
//! 用户原文放入 `<text>` 标签发送。

use crate::chunking::{chunk_chars, max_input_chars, normalize_text};
use crate::definitions::provider_name as provider_name_by_id;
use crate::errors::AppError;
use crate::i18n::{tr, Lang};
use crate::prompts;
use crate::translator::{
    completion_endpoint_lang, reply_tokens, request_completion,
    validate_model_lang, TranslationSettings, Usage, CHUNK_TIMEOUT_MS,
};
use crate::util::{format_count, utf16_len};
use serde::Serialize;
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EmailMode {
    pub id: &'static str,
    pub label: &'static str,
}

/// 四种优化方式。id 必须与 `shared/email-modes.json` 和 `shared/prompts.json` 保持一致。
pub const EMAIL_MODES: [EmailMode; 4] = [
    EmailMode {
        id: "formal",
        label: "更正式",
    },
    EmailMode {
        id: "polite",
        label: "更礼貌",
    },
    EmailMode {
        id: "concise",
        label: "更简洁",
    },
    EmailMode {
        id: "business",
        label: "更符合商务表达",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailOptimizeResult {
    pub optimized_text: String,
    pub email_mode: String,
    pub segments: usize,
    pub finishes: Vec<String>,
    pub truncated: bool,
    pub model: String,
    pub provider_id: String,
    pub provider_name: String,
    pub ms: u64,
    pub tokens: Option<Usage>,
}

pub fn email_mode(mode_id: &str) -> Option<&'static EmailMode> {
    let wanted = mode_id.trim();
    EMAIL_MODES.iter().find(|mode| mode.id == wanted)
}

pub fn validate_email_mode(mode_id: &str) -> Result<&'static EmailMode, AppError> {
    validate_email_mode_lang(mode_id, Lang::Zh)
}

pub fn validate_email_mode_lang(mode_id: &str, lang: Lang) -> Result<&'static EmailMode, AppError> {
    email_mode(mode_id).ok_or_else(|| {
        AppError::new(
            "INVALID_EMAIL_MODE",
            tr(
                lang,
                format!("不支持的优化方式：{}", mode_id.trim()),
                format!("Unsupported optimization style: {}", mode_id.trim()),
            ),
            400,
        )
        .with_hint(tr(
            lang,
            format!(
                "可选方式：{}。",
                EMAIL_MODES
                    .iter()
                    .map(|mode| mode.label)
                    .collect::<Vec<_>>()
                    .join("、")
            ),
            "Available styles: More formal, More polite, More concise, More business-ready.",
        ))
    })
}

pub fn validate_email_input(text: &str, mode_id: &str) -> Result<&'static EmailMode, AppError> {
    validate_email_input_lang(text, mode_id, Lang::Zh)
}

pub fn validate_email_input_lang(
    text: &str,
    mode_id: &str,
    lang: Lang,
) -> Result<&'static EmailMode, AppError> {
    let mode = validate_email_mode_lang(mode_id, lang)?;
    if text.trim().is_empty() {
        return Err(AppError::new(
            "EMPTY_TEXT",
            tr(lang, "请输入需要优化的邮件内容", "Enter the email you want to optimize"),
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
            "请删减内容，或分成几封较短的邮件分别优化。",
            "Shorten the content or split it into several shorter emails and optimize them separately.",
        )));
    }
    Ok(mode)
}

/// 优化邮件。`target_language` 是当前输出语言，提示词用 {{target_language}} 写入该语言。
pub async fn optimize_email_with_language(
    text: &str,
    mode_id: &str,
    target_language: Option<&str>,
    settings: &TranslationSettings,
) -> Result<EmailOptimizeResult, AppError> {
    let locale = settings.locale;
    let mode = validate_email_input_lang(text, mode_id, locale)?;
    let target = target_language
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            AppError::new(
                "INVALID_LANGUAGE",
                tr(locale, "请选择输出语言", "Choose an output language"),
                400,
            )
        })?;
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
    let text = normalize_text(text);
    let units = utf16_len(&text);
    let long_email = units > chunk_chars();
    let output_budget = if long_email { (units as u64 * 3).min(16_384) } else { reply_tokens(&text) };
    let timeout = if long_email { 180_000 } else { CHUNK_TIMEOUT_MS };
    let system = prompts::email_system(target, mode.id, false)?;
    let user_text = prompts::wrap_user_text(&text);
    let attempt = request_completion(
        &provider_id, &endpoint, api_key, &model, &provider_name, &system,
        &user_text, output_budget, timeout, Some(0.3), locale,
    ).await?;
    if attempt.reply.is_empty() {
        return Err(AppError::new(
            "EMPTY_RESULT",
            tr(
                locale,
                format!("{provider_name} 已响应，但没有返回优化后的邮件"),
                format!("{provider_name} responded but returned no optimized email"),
            ),
            0,
        )
        .with_hint(tr(locale, "可缩短邮件或选用支持更长输出的模型。", "Shorten the email or choose a model with a larger output limit."))
        .with_endpoint(&endpoint)
        .with_provider(&provider_name));
    }

    Ok(EmailOptimizeResult {
        optimized_text: attempt.reply,
        email_mode: mode.id.to_string(),
        segments: 1,
        finishes: vec![if attempt.finish.is_empty() { "stop".into() } else { attempt.finish }],
        truncated: false,
        model,
        provider_id,
        provider_name,
        ms: started_at.elapsed().as_millis() as u64,
        tokens: attempt.usage,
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
            provider_id: "custom".to_string(),
            provider_name: "测试服务".to_string(),
            base_url: base_url.to_string(),
            api_key: "sk-test-secret".to_string(),
            model: "test-model".to_string(),
            locale: Lang::Zh,
        }
    }

    #[test]
    fn email_modes_match_shared_ui_metadata() {
        let ui: Value = serde_json::from_str(include_str!("../../shared/email-modes.json")).unwrap();
        let ui_ids: Vec<&str> = ui
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["id"].as_str().unwrap())
            .collect();
        let ids: Vec<&str> = EMAIL_MODES.iter().map(|mode| mode.id).collect();
        assert_eq!(ui_ids, ids);
        let prompts: Value = serde_json::from_str(include_str!("../../shared/prompts.json")).unwrap();
        for mode in EMAIL_MODES {
            assert!(prompts["emailModes"].get(mode.id).is_some());
        }
    }

    #[test]
    fn invalid_inputs_are_rejected_before_network() {
        assert_eq!(validate_email_mode("unknown").unwrap_err().code, "INVALID_EMAIL_MODE");
        assert_eq!(
            validate_email_input("  ", "formal").unwrap_err().code,
            "EMPTY_TEXT"
        );
    }

    #[tokio::test]
    async fn optimize_email_uses_combined_quality_prompts_and_returns_usage() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion(
                    "Dear John,\n\nWe will replace the 3 damaged cartons in the next shipment.",
                    "stop",
                    Some(json!({ "prompt_tokens": 50, "completion_tokens": 30, "total_tokens": 80 })),
                ),
            )
        })
        .await;
        let result = optimize_email_with_language(
            "dear john, 3 cartons damaged, we will replace in next shipment",
            "polite",
            Some("en"),
            &settings(&server.base_url),
        )
        .await
        .unwrap();
        let requests = server.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        let body = requests[0].json();
        assert_eq!(body["temperature"], 0.3);
        assert!(body["max_tokens"].as_u64().unwrap() >= 1024);
        let system = body["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("你是经验丰富的外贸业务语言专家"));
        assert!(system.contains("本次任务：优化一封准备发给客户的邮件，用 English 输出可直接发送的版本"));
        assert!(system.contains("本次风格：礼貌、体贴"));
        assert!(system.contains("先问候或致谢再说正事"));
        assert_eq!(
            body["messages"][1]["content"],
            "<text>\ndear john, 3 cartons damaged, we will replace in next shipment\n</text>"
        );
        assert_eq!(
            result.optimized_text,
            "Dear John,\n\nWe will replace the 3 damaged cartons in the next shipment."
        );
        assert_eq!(result.email_mode, "polite");
        assert_eq!(result.segments, 1);
        assert_eq!(result.tokens.unwrap().total, Some(80));
        assert!(!result.truncated);
    }

    #[tokio::test]
    async fn email_requires_target_language() {
        let server = start_mock(|_, _| MockResponse::json(200, completion("x", "stop", None))).await;
        let error = optimize_email_with_language("hello", "formal", None, &settings(&server.base_url))
            .await
            .unwrap_err();
        assert_eq!(error.code, "INVALID_LANGUAGE");
        assert!(server.requests.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn empty_content_is_reported_as_incomplete_error_without_retry() {
        let server = start_mock(|_, _| {
            MockResponse::json(
                200,
                completion("  ", "stop", Some(json!({ "prompt_tokens": 7, "completion_tokens": 1 }))),
            )
        })
        .await;
        let error = optimize_email_with_language(
            "hello",
            "formal",
            Some("en"),
            &settings(&server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "EMPTY_RESULT");
        assert_eq!(server.requests.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn incomplete_email_is_retried_once_then_rejected() {
        let server = start_mock(|_, _| {
            MockResponse::json(200, completion("Dear John,", "length", None))
        })
        .await;
        let error = optimize_email_with_language(
            "hello",
            "formal",
            Some("en"),
            &settings(&server.base_url),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "INCOMPLETE_RESULT");
        assert_eq!(server.requests.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn glm_flash_and_openrouter_recover_from_reasoning_only_response() {
        for (provider, model) in [("glm", "glm-5.3-flash"), ("openrouter", "z-ai/glm-5.3-flash:free")] {
            let server = start_mock(|request, count| {
                let body = request.json();
                assert!(body.get("thinking").is_none());
                assert!(body.get("reasoning").is_none());
                if count == 1 {
                    assert_eq!(body["max_tokens"], 5120);
                    MockResponse::json(200, json!({"choices": [{
                        "message": {"reasoning_content": "internal", "content": null},
                        "finish_reason": "length"
                    }], "usage": {"total_tokens": 5129}}))
                } else {
                    assert_eq!(body["max_tokens"], 10240);
                    MockResponse::json(200, completion("Please confirm the price.", "stop", Some(json!({"total_tokens": 55}))))
                }
            }).await;
            let mut config = settings(&server.base_url);
            config.provider_id = provider.to_string();
            config.model = model.to_string();
            let result = optimize_email_with_language("请确认价格。", "formal", Some("en"), &config).await.unwrap();
            assert_eq!(result.optimized_text, "Please confirm the price.");
            assert_eq!(result.tokens.unwrap().total, Some(5184));
            assert_eq!(server.requests.lock().unwrap().len(), 2);
        }
    }

    #[tokio::test]
    async fn whole_email_comparison_keeps_every_section_and_business_condition() {
        use crate::chunking::split_text;
        use std::time::Duration;

        let price = "报价为 USD 12.50，数量为 800 件。";
        let delivery = "交期为收到定金后 25 天，未经书面确认不得提前发货。";
        let payment = "付款条件为 30% T/T 定金，余款在验货通过后支付。";
        let cases = [
            ("报价", price.to_string()),
            ("短邮件", format!("Hi Amy,\n\n{price}\n{delivery}\n{payment}\n\nJohn")),
            ("长邮件", format!("Hi Amy,\n\n{price}\n\n{}\n\n{delivery}\n\n{}\n\n{payment}\n\nJohn",
                "Please retain all confirmed product and packing details in the attached order.\n".repeat(54),
                "The specification sheet and inspection checklist remain part of the purchase order.\n".repeat(54),
            )),
        ];
        let server = start_mock(move |request, _| {
            // Fixed round-trip time to measure the effect of serial requests without live keys.
            std::thread::sleep(Duration::from_millis(75));
            let body = request.json();
            let user = body["messages"][1]["content"].as_str().unwrap();
            let text = user.rsplit_once("<text>\n").unwrap().1.strip_suffix("\n</text>").unwrap();
            let fixture = text.replace(price, "USD 12.50 for 800 units.")
                .replace(delivery, "Delivery is 25 days after receipt of the deposit. Do not ship early without written confirmation.")
                .replace(payment, "A 30% T/T deposit is required. Pay the balance after the inspection passes.");
            MockResponse::json(200, completion(&fixture, "stop", None))
        }).await;
        let config = settings(&server.base_url);
        let normalize = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
        for (name, text) in cases {
            let chunks = split_text(&text, chunk_chars());
            let baseline_started = Instant::now();
            let system = prompts::email_system("en", "formal", chunks.len() > 1).unwrap();
            let mut old_parts = Vec::new();
            for (index, chunk) in chunks.iter().enumerate() {
                let previous = index.checked_sub(1).map(|previous| chunks[previous].as_str());
                let part = request_completion("custom", &format!("{}/chat/completions", server.base_url),
                    &config.api_key, &config.model, &config.provider_name, &system,
                    &prompts::wrap_user_with_context(previous, chunk), reply_tokens(chunk),
                    CHUNK_TIMEOUT_MS, Some(0.3), Lang::Zh).await.unwrap();
                old_parts.push(part.reply);
            }
            let baseline_ms = baseline_started.elapsed().as_millis();
            let received_before = server.requests.lock().unwrap().len();
            let result = optimize_email_with_language(&text, "formal", Some("en"), &config).await.unwrap();
            let requests = server.requests.lock().unwrap();
            assert_eq!(requests.len() - received_before, 1);
            assert_eq!(result.segments, 1);
            let body = requests.last().unwrap().json();
            assert_eq!(body["messages"][1]["content"], prompts::wrap_user_text(&normalize_text(&text)));
            assert!(!body["messages"][0]["content"].as_str().unwrap().contains("上一段原文"));
            assert!(result.optimized_text.contains("USD 12.50 for 800 units."));
            if name != "报价" {
                assert!(result.optimized_text.contains("25 days after receipt of the deposit"));
                assert!(result.optimized_text.contains("Do not ship early without written confirmation"));
                assert!(result.optimized_text.contains("30% T/T deposit"));
                assert!(result.optimized_text.contains("balance after the inspection passes"));
            }
            assert_eq!(normalize(&result.optimized_text), normalize(&old_parts.join(" ")));
            if name == "长邮件" {
                assert!(body["max_tokens"].as_u64().unwrap() > 8192);
                assert!(chunks.len() > 1);
            }
            println!("[email mock comparison] {name}: {} -> 1 requests, {baseline_ms} -> {} ms", chunks.len(), result.ms);
        }
    }
}
