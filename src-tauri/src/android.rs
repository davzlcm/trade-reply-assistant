use crate::{commands, i18n::Lang, settings::SettingsStore};
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use tauri::plugin::{Builder as PluginBuilder, PluginHandle};
use tauri::{Manager, Wry};

pub struct AppState {
    pub settings: Mutex<SettingsStore>,
    pub language: Mutex<Lang>,
}

static PLATFORM: OnceLock<PluginHandle<Wry>> = OnceLock::new();

#[tauri::command]
async fn android_background() -> Result<(), String> {
    platform_call::<serde_json::Value>("backgroundApp", serde_json::json!({})).map(|_| ())
}

pub fn platform_call<T: DeserializeOwned>(
    command: &str,
    payload: impl Serialize,
) -> Result<T, String> {
    PLATFORM
        .get()
        .ok_or_else(|| "Android platform services are unavailable".to_string())?
        .run_mobile_plugin(command, payload)
        .map_err(|error| error.to_string())
}

#[tauri::mobile_entry_point]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::GenerationRequests::default())
        .plugin(
            PluginBuilder::<Wry>::new("android-platform")
                .setup(|_, api| {
                    let handle = api.register_android_plugin("com.tradereply.mobile", "PlatformPlugin")?;
                    PLATFORM.set(handle).map_err(|_| "Android platform already registered")?;
                    Ok(())
                })
                .build(),
        )
        .setup(|app| {
            let user_data_dir = app.path().app_data_dir()?;
            app.manage(AppState {
                settings: Mutex::new(SettingsStore::open(user_data_dir, false)),
                language: Mutex::new(Lang::Zh),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            android_background,
            commands::settings_get,
            commands::settings_save,
            commands::settings_set_active,
            commands::settings_list_models,
            commands::settings_test,
            commands::generation_prepare,
            commands::generation_cancel,
            commands::translate_run,
            commands::email_optimize_run,
            commands::message_reply_run,
            commands::app_version,
            commands::app_set_language,
            commands::app_open_external,
            commands::clipboard_write,
            commands::clipboard_read,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Trade Reply on Android");
}
