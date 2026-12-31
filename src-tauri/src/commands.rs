use crate::dedicated_translator::{
    is_dedicated_provider, test_connection as test_dedicated_connection,
    translate as translate_dedicated, DedicatedSettings,
};
use crate::definitions::{provider_def, provider_display_name};
use crate::email::optimize_email_with_language;
use crate::errors::AppError;
use crate::i18n::{tr, Lang};
use crate::message::reply_message;
use crate::providers::{
    list_provider_models_lang, normalize_base_url_for_provider_lang, provider_requires_key,
};
use crate::settings::normalize_region_lang;
use crate::translator::{test_connection_lang, translate};
use crate::util::utf16_len;
#[cfg(desktop)]
use crate::{quit_app, show_main_window};
use crate::AppState;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;
use tokio::sync::watch;
#[cfg(desktop)]
use tauri::{window::Color, WebviewWindow};
use tauri::{AppHandle, Manager, State};

fn failure(error: AppError) -> Value {
    json!({ "ok": false, "error": error })
}

#[derive(Default)]
pub struct GenerationRequests {
    active: Mutex<HashMap<String, watch::Sender<()>>>,
}

impl GenerationRequests {
    fn prepare(&self, request_id: String) -> bool {
        use std::collections::hash_map::Entry;
        let mut active = self.active.lock().unwrap_or_else(|error| error.into_inner());
        if let Entry::Vacant(entry) = active.entry(request_id) {
            entry.insert(watch::channel(()).0);
            true
        } else {
            false
        }
    }

    fn cancel(&self, request_id: &str) -> bool {
        self.active
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(request_id)
            .is_some()
    }

    async fn run(
        &self,
        request_id: Option<&str>,
        locale: Lang,
        work: impl Future<Output = Result<Value, AppError>>,
    ) -> Value {
        let Some(request_id) = request_id else {
            return work.await.unwrap_or_else(failure);
        };
        let cancelled = || {
            failure(AppError::new(
                "CANCELLED",
                tr(locale, "已取消本次请求", "Request cancelled."),
                0,
            ))
        };
        let receiver = self
            .active
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(request_id)
            .map(watch::Sender::subscribe);
        let Some(mut receiver) = receiver else {
            return cancelled();
        };
        // The cancel command drops the sender. Dropping work stops local HTTP and retry processing.
        tokio::select! {
            biased;
            _ = receiver.changed() => cancelled(),
            result = work => {
                if self.cancel(request_id) {
                    result.unwrap_or_else(failure)
                } else {
                    cancelled()
                }
            }
        }
    }
}

#[tauri::command]
pub fn generation_prepare(request_id: String, requests: State<'_, GenerationRequests>) -> bool {
    !request_id.is_empty() && request_id.len() <= 80 && requests.prepare(request_id)
}

#[tauri::command]
pub fn generation_cancel(request_id: String, requests: State<'_, GenerationRequests>) -> bool {
    requests.cancel(&request_id)
}

fn flatten_ok<T: serde::Serialize>(value: T) -> Value {
    let mut result = serde_json::to_value(value).unwrap_or(Value::Null);
    if let Some(object) = result.as_object_mut() {
        object.insert("ok".to_string(), Value::Bool(true));
    }
    result
}

fn lock_store(state: &AppState) -> std::sync::MutexGuard<'_, crate::settings::SettingsStore> {
    state
        .settings
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn payload_string<'a>(payload: &'a Value, key: &str) -> Option<&'a str> {
    payload.get(key).and_then(Value::as_str)
}

#[tauri::command]
pub async fn settings_get(app: AppHandle) -> Value {
    let state = app.state::<AppState>();
    let store = lock_store(&state);
    json!({ "ok": true, "settings": store.public_settings() })
}

#[tauri::command]
pub async fn settings_save(app: AppHandle, payload: Value) -> Value {
    let state = app.state::<AppState>();
    let locale = Lang::from_payload(&payload);
    let mut store = lock_store(&state);
    match store.save_lang(&payload, locale) {
        Ok(settings) => json!({ "ok": true, "settings": settings }),
        Err(error) => failure(error),
    }
}

#[tauri::command]
pub async fn settings_set_active(app: AppHandle, payload: Value) -> Value {
    let state = app.state::<AppState>();
    let locale = Lang::from_payload(&payload);
    let mut store = lock_store(&state);
    match store.set_active_selection_lang(&payload, locale) {
        Ok(settings) => json!({ "ok": true, "settings": settings }),
        Err(error) => failure(error),
    }
}

#[tauri::command]
pub async fn settings_list_models(app: AppHandle, payload: Option<Value>) -> Value {
    let state = app.state::<AppState>();
    let payload = payload.unwrap_or(Value::Null);
    let locale = Lang::from_payload(&payload);
    let outcome: Result<Value, AppError> = async {
        let provider_id = payload_string(&payload, "providerId").unwrap_or("");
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
        if is_dedicated_provider(provider_id) {
            return Err(AppError::new(
                "MODEL_LIST_NOT_SUPPORTED",
                tr(
                    locale,
                    format!("{} 按字符计费，不使用模型列表", provider_label),
                    format!("{} is billed per character and does not use a model list", provider_label),
                ),
                400,
            )
            .with_hint(tr(
                locale,
                "请直接填写 API Key 并点击“测试连接”，或保存后在右上角选择该服务。",
                "Enter the API key and click “Test connection”, or save and select this provider at the top right.",
            ))
            .with_provider(&provider_label));
        }
        let (base_url, api_key) = {
            let store = lock_store(&state);
            let public = store.public_settings();
            let saved = &public["providers"][provider_id];
            let base = match payload.get("baseUrl") {
                Some(value) if !value.is_null() => Some(value.as_str().unwrap_or("").to_string()),
                _ => saved["baseUrl"].as_str().map(str::to_string),
            };
            let direct_key = payload_string(&payload, "apiKey")
                .unwrap_or("")
                .trim()
                .to_string();
            let skip_saved = payload
                .get("skipSavedKey")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let has_saved = saved["hasApiKey"].as_bool().unwrap_or(false);
            let api_key = if !direct_key.is_empty() || (has_saved && !skip_saved) {
                store.resolve_api_key_for_provider_lang(
                    provider_id,
                    Some(&direct_key),
                    skip_saved,
                    locale,
                )?
            } else if provider_requires_key(provider_id) {
                return Err(AppError::new(
                    "NO_API_KEY",
                    tr(
                        locale,
                        format!("{}：请先填写 API Key，再同步模型", provider_label),
                        format!("{}: enter an API key before syncing models", provider_label),
                    ),
                    400,
                )
                .with_hint(tr(
                    locale,
                    "密钥输入框留空时会使用已保存的密钥；首次使用请先输入 API Key。",
                    "Leaving the key field blank uses the saved key; enter an API key the first time.",
                ))
                .with_provider(&provider_label));
            } else {
                String::new()
            };
            (base, api_key)
        };
        let result =
            list_provider_models_lang(provider_id, base_url.as_deref(), &api_key, 20_000, locale)
                .await?;
        Ok(flatten_ok(result))
    }
    .await;
    outcome.unwrap_or_else(failure)
}

#[tauri::command]
pub async fn settings_test(app: AppHandle, payload: Option<Value>) -> Value {
    let state = app.state::<AppState>();
    let payload = payload.unwrap_or(Value::Null);
    let locale = Lang::from_payload(&payload);
    let outcome: Result<Value, AppError> = async {
        let provider_id = payload_string(&payload, "providerId").unwrap_or("");
        if is_dedicated_provider(provider_id) {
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
            let (base_input, saved_region) = {
                let store = lock_store(&state);
                let public = store.public_settings();
                let saved = &public["providers"][provider_id];
                let base = match payload.get("baseUrl") {
                    Some(value) if !value.is_null() => value.as_str().unwrap_or("").to_string(),
                    _ => saved["baseUrl"].as_str().unwrap_or("").to_string(),
                };
                (base, saved["region"].as_str().unwrap_or("").to_string())
            };
            let base_url =
                normalize_base_url_for_provider_lang(provider_id, Some(&base_input), locale)?;
            let region = match payload.get("region") {
                Some(value) if !value.is_null() => value.as_str().unwrap_or("").to_string(),
                _ => saved_region,
            };
            let region = normalize_region_lang(Some(&region), provider_id, locale)?;
            let api_key = {
                let store = lock_store(&state);
                store.resolve_api_key_for_provider_lang(
                    provider_id,
                    payload_string(&payload, "apiKey"),
                    payload
                        .get("skipSavedKey")
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
                    locale,
                )?
            };
            let settings = DedicatedSettings {
                provider_id: provider_id.to_string(),
                provider_name: provider_display_name(definition, locale),
                base_url,
                api_key,
                region,
                locale,
            };
            let result = test_dedicated_connection(&settings).await?;
            return Ok(json!({ "ok": true, "result": result }));
        }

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
        let (base_url, api_key, model) = {
            let store = lock_store(&state);
            let public = store.public_settings();
            let saved = &public["providers"][provider_id];
            let base = match payload.get("baseUrl") {
                Some(value) if !value.is_null() => Some(value.as_str().unwrap_or("").to_string()),
                _ => saved["baseUrl"].as_str().map(str::to_string),
            };
            let mut model = payload_string(&payload, "model")
                .unwrap_or("")
                .trim()
                .to_string();
            if model.is_empty() {
                if let Some(first) = saved["models"]
                    .as_array()
                    .and_then(|models| models.first())
                    .and_then(Value::as_str)
                {
                    model = first.to_string();
                }
            }
            if model.is_empty() {
                return Err(AppError::new(
                    "NO_MODEL",
                    tr(
                        locale,
                        format!("{provider_label}：请先同步模型并勾选至少一个模型，再测试连接"),
                        format!("{provider_label}: sync models and select at least one model before testing the connection"),
                    ),
                    400,
                )
                .with_hint(tr(
                    locale,
                    "也可以在模型输入框中输入完整模型名称后按回车保存，再点击“测试连接”。",
                    "You can also enter a full model name in the model field and press Enter, then click “Test connection”.",
                ))
                .with_provider(&provider_label));
            }
            let api_key = store.resolve_api_key_for_provider_lang(
                provider_id,
                payload_string(&payload, "apiKey"),
                payload
                    .get("skipSavedKey")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                locale,
            )?;
            (base, api_key, model)
        };
        let result = test_connection_lang(
            base_url.as_deref().unwrap_or(""),
            &api_key,
            &model,
            provider_id,
            Some(&provider_label),
            locale,
        )
        .await?;
        Ok(json!({ "ok": true, "result": result }))
    }
    .await;
    outcome.unwrap_or_else(failure)
}

#[tauri::command]
pub async fn translate_run(app: AppHandle, payload: Option<Value>) -> Value {
    let state = app.state::<AppState>();
    let payload = payload.unwrap_or(Value::Null);
    let locale = Lang::from_payload(&payload);
    let work = async {
        let text = payload_string(&payload, "text").unwrap_or("");
        let source_language = payload_string(&payload, "sourceLanguage").unwrap_or("");
        let target_language = payload_string(&payload, "targetLanguage").unwrap_or("");
        let provider_id = payload_string(&payload, "provider").unwrap_or("");
        if is_dedicated_provider(provider_id) {
            let settings = {
                let store = lock_store(&state);
                store.resolve_dedicated_settings_lang(provider_id, locale)?
            };
            let result =
                translate_dedicated(text, source_language, target_language, &settings).await?;
            return Ok(json!({ "ok": true, "result": result }));
        }
        let settings = {
            let store = lock_store(&state);
            store.resolve_translation_settings_lang(
                provider_id,
                payload_string(&payload, "model").unwrap_or(""),
                locale,
            )?
        };
        let result = translate(text, source_language, target_language, &settings).await?;
        Ok(json!({ "ok": true, "result": result }))
    };
    app.state::<GenerationRequests>()
        .run(payload_string(&payload, "requestId"), locale, work)
        .await
}

#[tauri::command]
pub async fn email_optimize_run(app: AppHandle, payload: Option<Value>) -> Value {
    let state = app.state::<AppState>();
    let payload = payload.unwrap_or(Value::Null);
    let locale = Lang::from_payload(&payload);
    let work = async {
        let text = payload_string(&payload, "text").unwrap_or("");
        let mode = payload_string(&payload, "mode").unwrap_or("");
        let provider_id = payload_string(&payload, "provider").unwrap_or("");
        if is_dedicated_provider(provider_id) {
            let name = provider_def(provider_id)
                .map(|definition| provider_display_name(definition, locale))
                .unwrap_or_else(|| provider_id.to_string());
            return Err(AppError::new(
                "AI_PROVIDER_REQUIRED",
                tr(
                    locale,
                    format!("{name}不支持邮件优化，请选择 AI 模型"),
                    format!("{name} does not support email optimization. Choose an AI model."),
                ),
                400,
            )
            .with_hint(tr(
                locale,
                "邮件优化需要理解上下文并改写表达，请配置 DeepSeek、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter 或自定义 AI 接口，并在模型菜单中选中保留的模型。",
                "Email optimization needs a model that understands context and rewrites text. Configure DeepSeek, ChatGPT, Anthropic, Gemini, Qwen, OpenRouter, or a custom AI provider, and select a kept model from the model menu.",
            ))
            .with_provider(&name));
        }
        let settings = {
            let store = lock_store(&state);
            store.resolve_translation_settings_lang(
                provider_id,
                payload_string(&payload, "model").unwrap_or(""),
                locale,
            )?
        };
        let target_language = payload
            .get("targetLanguage")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let result = optimize_email_with_language(text, mode, target_language, &settings).await?;
        Ok(json!({ "ok": true, "result": result }))
    };
    app.state::<GenerationRequests>()
        .run(payload_string(&payload, "requestId"), locale, work)
        .await
}

#[tauri::command]
pub async fn message_reply_run(app: AppHandle, payload: Option<Value>) -> Value {
    let state = app.state::<AppState>();
    let payload = payload.unwrap_or(Value::Null);
    let locale = Lang::from_payload(&payload);
    let work = async {
        let text = payload_string(&payload, "text").unwrap_or("");
        let provider_id = payload_string(&payload, "provider").unwrap_or("");
        if is_dedicated_provider(provider_id) {
            let name = provider_def(provider_id)
                .map(|definition| provider_display_name(definition, locale))
                .unwrap_or_else(|| provider_id.to_string());
            return Err(AppError::new(
                "AI_PROVIDER_REQUIRED",
                tr(
                    locale,
                    format!("{name}不支持消息回复，请选择 AI 模型"),
                    format!("{name} does not support message replies. Choose an AI model."),
                ),
                400,
            )
            .with_hint(tr(
                locale,
                "消息回复需要理解语境并生成可直接发送的内容，请配置 DeepSeek、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter 或自定义 AI 接口，并在模型菜单中选中保留的模型。",
                "Message replies need a model that understands context and writes send-ready text. Configure DeepSeek, ChatGPT, Anthropic, Gemini, Qwen, OpenRouter, or a custom AI provider, and select a kept model from the model menu.",
            ))
            .with_provider(&name));
        }
        let settings = {
            let store = lock_store(&state);
            store.resolve_translation_settings_lang(
                provider_id,
                payload_string(&payload, "model").unwrap_or(""),
                locale,
            )?
        };
        let target_language = payload_string(&payload, "targetLanguage").unwrap_or("");
        let result = reply_message(text, target_language, &settings).await?;
        Ok(json!({ "ok": true, "result": result }))
    };
    app.state::<GenerationRequests>()
        .run(payload_string(&payload, "requestId"), locale, work)
        .await
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_minimize(window: WebviewWindow) -> bool {
    window.minimize().is_ok()
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_toggle_maximize(window: WebviewWindow) -> bool {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().is_ok()
    } else {
        window.maximize().is_ok()
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_close(window: WebviewWindow) -> bool {
    window.close().is_ok()
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_is_maximized(window: WebviewWindow) -> bool {
    window.is_maximized().unwrap_or(false)
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_is_minimized(window: WebviewWindow) -> bool {
    window.is_minimized().unwrap_or(false)
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_is_visible(window: WebviewWindow) -> bool {
    window.is_visible().unwrap_or(false)
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_unminimize(window: WebviewWindow) -> bool {
    window.unminimize().is_ok()
}

const MIN_ZOOM: f64 = 0.8;
const MAX_ZOOM: f64 = 1.5;

fn bounded_zoom(scale: f64) -> Option<f64> {
    if !scale.is_finite() {
        return None;
    }
    Some(scale.clamp(MIN_ZOOM, MAX_ZOOM))
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_set_zoom(window: WebviewWindow, scale: f64) -> bool {
    let Some(scale) = bounded_zoom(scale) else {
        return false;
    };
    window.set_zoom(scale).is_ok()
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_set_size(window: WebviewWindow, width: f64, height: f64) -> bool {
    if !width.is_finite() || !height.is_finite() {
        return false;
    }
    let width = width.max(crate::window_state::MIN_WIDTH);
    let height = height.max(crate::window_state::MIN_HEIGHT);
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .is_ok()
}

/// 与前端 styles.css 里五套配色（月白 / 暖砂 / 青瓷 / 雾蓝 / 深色）的窗口底色保持一致。
fn theme_background(theme: &str, tone: &str) -> (u8, u8, u8) {
    if theme == "dark" {
        return (23, 24, 27);
    }
    match tone {
        "warm" => (240, 236, 229),
        "sage" => (237, 239, 233),
        "mist" => (236, 239, 243),
        _ => (238, 240, 242),
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn theme_set(window: WebviewWindow, theme: String, tone: Option<String>) -> bool {
    let (red, green, blue) = theme_background(&theme, tone.as_deref().unwrap_or("warm"));
    window
        .set_background_color(Some(Color(red, green, blue, 255)))
        .is_ok()
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn app_set_language(app: AppHandle, lang: String) -> bool {
    let language = Lang::from_code(Some(&lang));
    let state = app.state::<AppState>();
    *state
        .language
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = language;
    #[cfg(desktop)]
    {
        let title = tr(language, "外贸回复助手", "Trade Reply");
        for label in ["main", "tray-menu"] {
            if let Some(window) = app.get_webview_window(label) {
                let _ = window.set_title(&title);
            }
        }
        if let Some(tray) = state.tray.lock().unwrap_or_else(|error| error.into_inner()).as_ref() {
            let _ = tray.set_tooltip(Some(title.as_str()));
        }
    }
    true
}

#[tauri::command]
pub async fn app_open_external(url: String) -> bool {
    let Ok(parsed) = url::Url::parse(&url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    #[cfg(desktop)]
    return open::that(parsed.to_string()).is_ok();
    #[cfg(target_os = "android")]
    return crate::android::platform_call::<Value>("openExternal", json!({"text": parsed.as_str()})).is_ok();
}

#[tauri::command]
pub async fn clipboard_write(text: String) -> bool {
    let length = utf16_len(&text);
    if text.is_empty() || length > 200_000 {
        return false;
    }
    #[cfg(desktop)]
    return arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_text(text))
        .is_ok();
    #[cfg(target_os = "android")]
    return crate::android::platform_call::<Value>("writeClipboard", json!({"text": text})).is_ok();
}

#[tauri::command]
pub async fn clipboard_read() -> String {
    #[cfg(desktop)]
    return arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.get_text())
        .unwrap_or_default();
    #[cfg(target_os = "android")]
    return crate::android::platform_call::<Value>("readClipboard", ())
        .ok().and_then(|result| result["text"].as_str().map(str::to_owned)).unwrap_or_default();
}

#[cfg(desktop)]
#[tauri::command]
pub fn app_quit(app: AppHandle) -> bool {
    quit_app(&app);
    true
}

#[cfg(desktop)]
#[tauri::command]
pub fn tray_menu_preview(app: AppHandle) -> bool {
    crate::preview_tray_menu(&app)
}

#[cfg(desktop)]
#[tauri::command]
pub fn tray_menu_show(app: AppHandle) -> bool {
    show_main_window(&app);
    true
}

#[cfg(desktop)]
#[tauri::command]
pub fn tray_menu_hide(app: AppHandle) -> bool {
    crate::hide_tray_menu(&app);
    true
}

#[cfg(desktop)]
#[tauri::command]
pub fn tray_menu_quit(app: AppHandle) -> bool {
    quit_app(&app);
    true
}

#[cfg(desktop)]
#[tauri::command]
pub fn tray_icon_rect(app: AppHandle) -> Option<Value> {
    if std::env::var_os("TRADE_REPLY_TRAY_MENU_PREVIEW").is_none() {
        return None;
    }
    crate::tray_icon_rect(&app)
        .map(|(x, y, width, height)| json!({ "x": x, "y": y, "width": width, "height": height }))
}

#[cfg(test)]
mod tests {
    use super::{bounded_zoom, theme_background};

    #[test]
    fn zoom_is_clamped_to_supported_range() {
        assert_eq!(bounded_zoom(1.0), Some(1.0));
        assert_eq!(bounded_zoom(0.5), Some(0.8));
        assert_eq!(bounded_zoom(2.0), Some(1.5));
        assert_eq!(bounded_zoom(f64::NAN), None);
        assert_eq!(bounded_zoom(f64::INFINITY), None);
    }

    #[test]
    fn theme_background_matches_the_five_palettes() {
        assert_eq!(theme_background("light", "moon"), (238, 240, 242));
        assert_eq!(theme_background("light", "warm"), (240, 236, 229));
        assert_eq!(theme_background("light", "sage"), (237, 239, 233));
        assert_eq!(theme_background("light", "mist"), (236, 239, 243));
        assert_eq!(theme_background("dark", "moon"), (23, 24, 27));
        assert_eq!(theme_background("dark", "warm"), (23, 24, 27));
        assert_eq!(theme_background("light", "unknown"), (238, 240, 242));
    }
}

#[cfg(test)]
mod generation_tests {
    use super::*;

    #[tokio::test]
    async fn cancellation_drops_work_and_keeps_unrelated_requests() {
        let requests = GenerationRequests::default();
        assert!(requests.prepare("first".to_owned()));
        assert!(requests.prepare("second".to_owned()));

        let (started, work_started) = tokio::sync::oneshot::channel();
        let (work_guard, work_dropped) = tokio::sync::oneshot::channel::<()>();
        let work = requests.run(Some("first"), Lang::En, async move {
            let _guard = work_guard;
            started.send(()).unwrap();
            std::future::pending::<Result<Value, AppError>>().await
        });
        let cancel = async {
            work_started.await.unwrap();
            assert!(requests.cancel("first"));
        };
        let (result, _) = tokio::join!(work, cancel);
        assert_eq!(result["error"]["code"], "CANCELLED");
        assert!(work_dropped.await.is_err());

        let next = requests.run(Some("second"), Lang::En, async { Ok(json!({"ok": true})) }).await;
        assert_eq!(next["ok"], true);
        assert!(!requests.cancel("second"));
    }

    #[tokio::test]
    async fn cancellation_before_work_starts_does_not_run_it() {
        let requests = GenerationRequests::default();
        assert!(requests.prepare("queued".to_owned()));
        assert!(requests.cancel("queued"));
        let result = requests.run(Some("queued"), Lang::Zh, async {
            panic!("cancelled work must not start")
        }).await;
        assert_eq!(result["error"]["code"], "CANCELLED");
    }
}
