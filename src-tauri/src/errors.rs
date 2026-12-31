use crate::i18n::{tr, trs, Lang};
use crate::util::snippet;
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
    pub status: u16,
    pub detail: String,
    pub hint: String,
    pub endpoint: String,
    pub provider_name: String,
    pub provider_code: String,
    pub provider_type: String,
    pub technical: String,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>, status: u16) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            status,
            detail: String::new(),
            hint: String::new(),
            endpoint: String::new(),
            provider_name: String::new(),
            provider_code: String::new(),
            provider_type: String::new(),
            technical: String::new(),
        }
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = detail.into();
        self
    }

    pub fn with_hint(mut self, hint: impl Into<String>) -> Self {
        self.hint = hint.into();
        self
    }

    pub fn with_endpoint(mut self, endpoint: impl Into<String>) -> Self {
        self.endpoint = endpoint.into();
        self
    }

    pub fn with_provider(mut self, provider: impl Into<String>) -> Self {
        self.provider_name = provider.into();
        self
    }

    pub fn with_provider_fields(
        mut self,
        provider_code: impl Into<String>,
        provider_type: impl Into<String>,
    ) -> Self {
        self.provider_code = provider_code.into();
        self.provider_type = provider_type.into();
        self
    }

    pub fn with_technical(mut self, technical: impl Into<String>) -> Self {
        self.technical = technical.into();
        self
    }
}

#[derive(Debug, Clone, Default)]
pub struct ProviderErrorInfo {
    pub message: String,
    pub code: String,
    pub provider_type: String,
    pub param: String,
}

#[derive(Debug, Clone, Default)]
pub struct ErrorContext {
    pub provider_name: String,
    pub endpoint: String,
    pub locale: Lang,
}

pub fn parse_response_body(raw_text: &str) -> Option<Value> {
    if raw_text.trim().is_empty() {
        return None;
    }
    serde_json::from_str(raw_text).ok()
}

fn value_as_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

pub fn extract_provider_error(data: Option<&Value>, raw_text: &str) -> ProviderErrorInfo {
    let mut message = String::new();
    let mut code = String::new();
    let mut provider_type = String::new();
    let mut param = String::new();

    if let Some(error_value) = data.and_then(|value| value.get("error")) {
        if let Some(error_object) = error_value.as_object() {
            for key in ["message", "msg", "detail"] {
                if let Some(found) = error_object.get(key) {
                    let text = value_as_text(found);
                    if !text.is_empty() {
                        message = text;
                        break;
                    }
                }
            }
            code = error_object
                .get("code")
                .map(value_as_text)
                .unwrap_or_default();
            provider_type = error_object
                .get("type")
                .map(value_as_text)
                .unwrap_or_default();
            param = error_object
                .get("param")
                .map(value_as_text)
                .unwrap_or_default();
        } else if let Some(text) = error_value.as_str() {
            message = text.to_string();
        }
    }

    if message.is_empty() {
        if let Some(object) = data.and_then(Value::as_object) {
            for key in ["message", "msg", "responseDetails", "responseStatus"] {
                if let Some(found) = object.get(key) {
                    let text = value_as_text(found);
                    if !text.is_empty() {
                        message = text;
                        break;
                    }
                }
            }
        }
    }
    if message.is_empty() {
        message = raw_text.to_string();
    }

    ProviderErrorInfo {
        message: snippet(&message, 600),
        code,
        provider_type,
        param,
    }
}

pub fn map_provider_error(
    status: u16,
    info: &ProviderErrorInfo,
    context: &ErrorContext,
) -> AppError {
    let raw_message = snippet(&info.message, 600);
    let lower = raw_message.to_lowercase();
    let lang = context.locale;
    let provider_name = if context.provider_name.trim().is_empty() {
        tr(lang, "AI 服务", "AI service")
    } else {
        context.provider_name.clone()
    };
    let endpoint = context.endpoint.clone();

    let (code, friendly, mut hint) = if status == 400 {
        let hint = if (lower.contains("model") || lower.contains("模型"))
            && (lower.contains("not found")
                || lower.contains("does not exist")
                || lower.contains("invalid")
                || lower.contains("不存在")
                || lower.contains("不支持")
                || lower.contains("unknown")
                || lower.contains("unsupported"))
        {
            tr(
                lang,
                "模型名称/ID 可能不存在或该密钥无权使用，请点击“同步模型”重新勾选，或在模型输入框中手动输入正确的模型名称后按回车保存。",
                "The model name/ID may not exist or your key may not have access to it. Click “Sync models” to select again, or enter the correct model name in the model field and press Enter.",
            )
        } else if lower.contains("context")
            || lower.contains("token")
            || lower.contains("length")
            || lower.contains("max_tokens")
            || lower.contains("max_completion_tokens")
        {
            tr(
                lang,
                "输入长度或输出上限可能超出模型限制。可缩短文本或切换支持更长上下文的模型。",
                "The input length or output limit may exceed the model's limit. Shorten the text or switch to a model with a larger context window.",
            )
        } else if lower.contains("temperature") {
            tr(
                lang,
                "该模型不支持自定义 temperature 参数，应用已尝试自动兼容；如仍失败，请更换模型或检查网关兼容性。",
                "This model does not accept a custom temperature. The app tried to adjust automatically; if it still fails, switch models or check gateway compatibility.",
            )
        } else if lower.contains("thinking") || lower.contains("reasoning") {
            tr(
                lang,
                "该模型可能强制开启思考模式或不支持当前参数组合，请在服务商文档确认该模型的调用方式。",
                "This model may force thinking mode or reject the current parameters. Check the provider docs for the supported request format.",
            )
        } else {
            tr(
                lang,
                "请核对模型名称、请求参数和账号权限。详细信息见下方服务商返回。",
                "Check the model name, request parameters, and account permissions. See the provider response below for details.",
            )
        };
        (
            "BAD_REQUEST",
            tr(lang, format!("{provider_name} 拒绝了请求（HTTP 400）"), format!("{provider_name} rejected the request (HTTP 400)")),
            hint.to_string(),
        )
    } else if status == 401 || status == 403 {
        let hint = tr(
            lang,
            "请检查 API Key 是否填写正确、是否过期或被禁用、账户是否有该模型权限和额度。OpenAI 等服务还需要可访问的国际网络。",
            "Check that the API key is correct, not expired or disabled, and that your account has access to this model and sufficient quota. Services such as OpenAI also require an international network connection.",
        );
        let code = if status == 401 { "AUTH" } else { "FORBIDDEN" };
        (
            code,
            tr(lang, format!("{provider_name} 拒绝访问（HTTP {status}）"), format!("{provider_name} denied access (HTTP {status})")),
            hint,
        )
    } else if status == 402 {
        (
            "INSUFFICIENT_BALANCE",
            tr(lang, format!("{provider_name} 提示余额或额度不足（HTTP 402）"), format!("{provider_name} reports insufficient balance or quota (HTTP 402)")),
            tr(
                lang,
                "请到服务商控制台充值或检查套餐/额度，或切换到其他服务商。",
                "Top up your balance or check your plan and quota in the provider console, or switch to another provider.",
            ),
        )
    } else if status == 404 {
        (
            "NOT_FOUND",
            tr(lang, format!("{provider_name} 接口路径不存在（HTTP 404）"), format!("{provider_name} endpoint not found (HTTP 404)")),
            tr(
                lang,
                "请检查 Base URL：OpenAI 通常以 /v1 结尾，OpenRouter 以 /api/v1 结尾。应用会自动在末尾追加 /chat/completions 或 /models。",
                "Check the base URL: OpenAI usually ends with /v1 and OpenRouter with /api/v1. The app appends /chat/completions or /models automatically.",
            ),
        )
    } else if status == 408 {
        (
            "REQUEST_TIMEOUT",
            tr(lang, format!("{provider_name} 请求超时（HTTP 408）"), format!("{provider_name} request timed out (HTTP 408)")),
            tr(
                lang,
                "可稍后重试、缩短输入，或切换响应更快的模型。",
                "Try again later, shorten the input, or switch to a faster model.",
            ),
        )
    } else if status == 429 {
        (
            "RATE_LIMIT",
            tr(lang, format!("{provider_name} 请求过于频繁或额度不足（HTTP 429）"), format!("{provider_name} rate limit reached or quota exhausted (HTTP 429)")),
            tr(
                lang,
                "请稍后重试，检查服务商账户余额/速率限制，或降低长文分块并发与频率。",
                "Try again later, check your provider balance and rate limits, and avoid sending too many long-text requests at once.",
            ),
        )
    } else if status >= 500 {
        (
            "SERVER",
            tr(lang, format!("{provider_name} 服务暂时不可用（HTTP {status}）"), format!("{provider_name} service is temporarily unavailable (HTTP {status})")),
            tr(
                lang,
                "这是服务端或网关错误，请稍后重试；若持续失败，请查看服务商状态页或切换模型/网关。",
                "This is a server or gateway error. Try again later; if it persists, check the provider status page or switch models/gateways.",
            ),
        )
    } else {
        (
            "API_ERROR",
            tr(lang, format!("{provider_name} 返回错误（HTTP {status}）"), format!("{provider_name} returned an error (HTTP {status})")),
            tr(
                lang,
                "请检查服务地址、密钥、模型名称和账户状态；可点击“测试连接”查看本页详细返回。",
                "Check the API URL, key, model name, and account status. Click “Test connection” to view the detailed response on this page.",
            ),
        )
    };

    if hint.is_empty() {
        hint = tr(
            lang,
            "请检查服务地址、密钥、模型名称和账户状态；可点击“测试连接”查看本页详细返回。",
            "Check the API URL, key, model name, and account status. Click “Test connection” to view the detailed response on this page.",
        );
    }

    AppError::new(code, friendly, status)
        .with_detail(if raw_message.is_empty() {
            snippet(&info.message, 600)
        } else {
            raw_message
        })
        .with_hint(hint)
        .with_endpoint(endpoint)
        .with_provider(provider_name)
        .with_provider_fields(info.code.clone(), info.provider_type.clone())
}

fn network_hint(lang: Lang, code: &str) -> &'static str {
    match code {
        "ENOTFOUND" => trs(
            lang,
            "域名无法解析，请检查 API 地址拼写、网络连接或 DNS。",
            "The domain could not be resolved. Check the API URL spelling, network connection, and DNS.",
        ),
        "EAI_AGAIN" => trs(
            lang,
            "DNS 解析暂时失败，请稍后重试，或更换网络/DNS。",
            "DNS lookup failed temporarily. Try again later or switch networks/DNS.",
        ),
        "ECONNREFUSED" => trs(
            lang,
            "目标服务拒绝连接。请确认端口、本地服务是否启动，或该地址是否允许从当前网络访问。",
            "The target refused the connection. Check the port, whether the local service is running, and whether this address is reachable from your network.",
        ),
        "ECONNRESET" => trs(
            lang,
            "连接被重置，可能是网络、代理或防火墙拦截，请更换网络或使用可直连的 API 网关。",
            "The connection was reset, possibly by the network, proxy, or firewall. Switch networks or use a directly reachable API gateway.",
        ),
        "ETIMEDOUT" => trs(
            lang,
            "连接或读取超时，请检查网络、代理、防火墙和 API 地址是否可达。",
            "Connection or read timed out. Check your network, proxy, firewall, and whether the API URL is reachable.",
        ),
        "TLS_CERTIFICATE" => trs(
            lang,
            "HTTPS 证书校验失败，请检查系统时间、代理证书或改用正确的 HTTPS 地址。",
            "HTTPS certificate verification failed. Check the system clock, proxy certificate, and that you are using the correct HTTPS URL.",
        ),
        "TLS_HANDSHAKE" => trs(
            lang,
            "TLS/HTTPS 握手失败，请检查协议（http/https）、端口和代理设置。",
            "TLS/HTTPS handshake failed. Check the protocol (http/https), port, and proxy settings.",
        ),
        _ => trs(
            lang,
            "无法连接到服务。请检查网络、API 地址、代理设置，或换用可直连的网关。",
            "Could not connect to the service. Check your network, API URL, proxy settings, or use a directly reachable gateway.",
        ),
    }
}

fn classify_technical(technical: &str) -> String {
    let lower = technical.to_lowercase();
    if lower == "enotfound"
        || lower.contains("no such host")
        || lower.contains("failed to lookup")
        || lower.contains("dns")
    {
        "ENOTFOUND".to_string()
    } else if lower == "econnrefused"
        || lower.contains("connection refused")
        || lower.contains("拒绝")
    {
        "ECONNREFUSED".to_string()
    } else if lower == "econnreset"
        || lower.contains("reset by peer")
        || lower.contains("forcibly closed")
        || lower.contains("connection reset")
    {
        "ECONNRESET".to_string()
    } else if lower == "etimedout" || lower.contains("timed out") || lower.contains("timeout") {
        "ETIMEDOUT".to_string()
    } else if lower.contains("certificate")
        || lower.contains("unknown issuer")
        || lower.contains("cert")
    {
        "TLS_CERTIFICATE".to_string()
    } else if lower.contains("tls") || lower.contains("ssl") || lower.contains("handshake") {
        "TLS_HANDSHAKE".to_string()
    } else {
        technical.to_string()
    }
}

/// 纯文本版本，便于单元测试以及不同 HTTP 客户端的错误映射。
pub fn map_network_error_text(
    detail: &str,
    technical: &str,
    timed_out: bool,
    timeout_ms: u64,
    context: &ErrorContext,
) -> AppError {
    let lang = context.locale;
    let provider_name = if context.provider_name.trim().is_empty() {
        tr(lang, "AI 服务", "AI service")
    } else {
        context.provider_name.clone()
    };
    if timed_out {
        let seconds = timeout_ms / 1000;
        let suffix = if seconds > 0 {
            tr(lang, format!("（{seconds} 秒）"), format!(" ({seconds}s)"))
        } else {
            String::new()
        };
        return AppError::new(
            "TIMEOUT",
            tr(lang, format!("请求 {provider_name} 超时{suffix}"), format!("Request to {provider_name} timed out{suffix}")),
            0,
        )
        .with_detail(snippet(detail, 500))
        .with_hint(tr(
            lang,
            "可检查网络、代理和服务商状态后重试；长文可适当缩短或切换响应更快的模型。",
            "Check your network, proxy, and provider status, then try again. For long text, shorten the input or switch to a faster model.",
        ))
        .with_endpoint(context.endpoint.clone())
        .with_provider(provider_name)
        .with_technical(if technical.is_empty() {
            "request aborted by timeout"
        } else {
            technical
        });
    }
    let classified = classify_technical(technical);
    AppError::new(
        "NETWORK",
        tr(lang, format!("无法连接到 {provider_name}"), format!("Could not connect to {provider_name}")),
        0,
    )
    .with_detail(snippet(detail, 500))
    .with_hint(network_hint(lang, &classified))
    .with_endpoint(context.endpoint.clone())
    .with_provider(provider_name)
    .with_technical(classified)
}

pub fn error_chain_text(error: &(dyn std::error::Error + 'static)) -> String {
    let mut parts = vec![error.to_string()];
    let mut current = error.source();
    while let Some(source) = current {
        let text = source.to_string();
        if !parts.iter().any(|part| part == &text) {
            parts.push(text);
        }
        current = source.source();
    }
    parts.join(": ")
}

pub fn map_reqwest_error(
    error: &reqwest::Error,
    context: &ErrorContext,
    timeout_ms: u64,
) -> AppError {
    let timed_out = error.is_timeout();
    let detail = error_chain_text(error);
    let technical = if timed_out {
        "ETIMEDOUT".to_string()
    } else if std::iter::successors(std::error::Error::source(error), |source| source.source())
        .filter_map(|source| source.downcast_ref::<std::io::Error>())
        .any(|source| source.kind() == std::io::ErrorKind::ConnectionRefused)
    {
        "ECONNREFUSED".to_string()
    } else {
        detail.clone()
    };
    map_network_error_text(&detail, &technical, timed_out, timeout_ms, context)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_error_hints_can_be_localized_to_english() {
        let info = extract_provider_error(
            Some(&serde_json::json!({ "error": { "message": "Incorrect API key", "type": "invalid_request_error" } })),
            "",
        );
        let context = ErrorContext {
            provider_name: "DeepSeek".to_string(),
            endpoint: "https://api.deepseek.com/chat/completions".to_string(),
            locale: Lang::En,
        };
        let error = map_provider_error(401, &info, &context);
        assert_eq!(error.code, "AUTH");
        assert!(error.message.contains("denied access"));
        assert!(error.hint.contains("API key"));
        assert!(!error.hint.contains("请"));
    }
}
