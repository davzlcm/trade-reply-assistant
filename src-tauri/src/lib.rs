mod chunking;
mod commands;
mod dedicated_translator;
mod definitions;
mod dpapi;
mod email;
mod errors;
mod http;
mod i18n;
mod message;
mod prompts;
mod providers;
mod settings;
mod translator;
mod util;
mod window_state;

#[cfg(test)]
mod test_http;

use i18n::Lang;
use settings::SettingsStore;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{PageLoadEvent, WebviewWindowBuilder};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, Wry};
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Copy, Debug)]
pub struct TrayMenuAnchor {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub cursor_x: f64,
    pub cursor_y: f64,
}

pub struct AppState {
    pub settings: Mutex<SettingsStore>,
    pub quitting: AtomicBool,
    pub tray_hint_shown: AtomicBool,
    pub tray_ready: AtomicBool,
    pub tray: Mutex<Option<TrayIcon<Wry>>>,
    pub tray_menu_anchor: Mutex<Option<TrayMenuAnchor>>,
    pub tray_menu_hidden_at: Mutex<Option<Instant>>,
    pub language: Mutex<Lang>,
    pub user_data_dir: PathBuf,
    pub window_size: Mutex<Option<window_state::WindowSize>>,
    pub window_size_dirty: AtomicBool,
    pub window_resize_seq: AtomicU64,
    pub window_tracking_ready: AtomicBool,
}

impl AppState {
    fn new(
        settings: SettingsStore,
        user_data_dir: PathBuf,
        initial_size: window_state::WindowSize,
    ) -> Self {
        Self {
            settings: Mutex::new(settings),
            quitting: AtomicBool::new(false),
            tray_hint_shown: AtomicBool::new(false),
            tray_ready: AtomicBool::new(false),
            tray: Mutex::new(None),
            tray_menu_anchor: Mutex::new(None),
            tray_menu_hidden_at: Mutex::new(None),
            language: Mutex::new(Lang::Zh),
            user_data_dir,
            window_size: Mutex::new(Some(initial_size)),
            window_size_dirty: AtomicBool::new(false),
            window_resize_seq: AtomicU64::new(0),
            window_tracking_ready: AtomicBool::new(false),
        }
    }
}

pub fn app_language(app: &AppHandle) -> Lang {
    let state = app.state::<AppState>();
    let language = *state
        .language
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    language
}

fn resolve_user_data_dir(app: &AppHandle) -> PathBuf {
    if let Some(value) = std::env::var_os("TRADE_REPLY_USER_DATA_DIR") {
        let path = PathBuf::from(value);
        if path.is_absolute() {
            return path;
        }
        if let Ok(current) = std::env::current_dir() {
            return current.join(path);
        }
        return path;
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("trade-reply-assistant-data"))
}

fn browser_args() -> String {
    // 本工具只加载本地静态 UI，不需要扩展、同步和后台组件更新。
    // 不启用 --in-process-gpu：该参数虽能少一个进程，但在目标 WebView2/Windows 10 上
    // 拖动调整窗口时会让浏览器进程反复露出纯白帧。这里优先保证界面稳定。
    let mut args = String::from(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
         --autoplay-policy=no-user-gesture-required \
         --disable-background-networking --disable-component-update \
         --disable-sync --disable-extensions --disable-default-apps",
    );
    if let Ok(raw_port) = std::env::var("TRADE_REPLY_CDP_PORT") {
        if let Ok(port) = raw_port.trim().parse::<u16>() {
            if port > 0 {
                args.push_str(&format!(
                    " --remote-debugging-port={port} --remote-allow-origins=*"
                ));
            }
        }
    }
    args
}

pub fn show_main_window(app: &AppHandle) {
    hide_tray_menu(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_skip_taskbar(false);
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn hide_tray_menu(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("tray-menu") {
        let _ = window.destroy();
    }
    let state = app.state::<AppState>();
    *state
        .tray_menu_hidden_at
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
}

fn monitor_work_area_logical(app: &AppHandle) -> Option<(f64, f64)> {
    let monitor = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|list| list.into_iter().next()))?;
    let scale = monitor.scale_factor();
    let scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let area = monitor.work_area();
    let width = area.size.width as f64 / scale;
    let height = area.size.height as f64 / scale;
    if width > 0.0 && height > 0.0 {
        Some((width, height))
    } else {
        None
    }
}

fn flush_window_size(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !state.window_size_dirty.swap(false, Ordering::SeqCst) {
        return;
    }
    state.window_resize_seq.fetch_add(1, Ordering::SeqCst);
    let size = *state
        .window_size
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(size) = size {
        if window_state::save(&state.user_data_dir, size).is_err() {
            state.window_size_dirty.store(true, Ordering::SeqCst);
        }
    }
}

fn record_window_resize(window: &tauri::Window<Wry>, size: PhysicalSize<u32>) {
    let app = window.app_handle();
    let state = app.state::<AppState>();
    if !state.window_tracking_ready.load(Ordering::SeqCst) {
        return;
    }
    if window.is_maximized().unwrap_or(false)
        || window.is_minimized().unwrap_or(false)
        || window.is_fullscreen().unwrap_or(false)
    {
        return;
    }
    let Ok(scale) = window.scale_factor() else {
        return;
    };
    if !scale.is_finite() || scale <= 0.0 {
        return;
    }
    let width = (size.width as f64 / scale).round();
    let height = (size.height as f64 / scale).round();
    if width < window_state::MIN_WIDTH || height < window_state::MIN_HEIGHT {
        return;
    }
    let next = window_state::WindowSize { width, height };
    {
        let mut current = state
            .window_size
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(previous) = *current {
            if (previous.width - width).abs() < 1.0 && (previous.height - height).abs() < 1.0 {
                return;
            }
        }
        *current = Some(next);
    }
    state.window_size_dirty.store(true, Ordering::SeqCst);
    let seq = state.window_resize_seq.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(450)).await;
        let state = app.state::<AppState>();
        if state.window_resize_seq.load(Ordering::SeqCst) != seq {
            return;
        }
        let size = *state
            .window_size
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(size) = size {
            if window_state::save(&state.user_data_dir, size).is_ok()
                && state.window_resize_seq.load(Ordering::SeqCst) == seq
            {
                state.window_size_dirty.store(false, Ordering::SeqCst);
            }
        }
    });
}

pub fn quit_app(app: &AppHandle) {
    flush_window_size(app);
    hide_tray_menu(app);
    let state = app.state::<AppState>();
    state.quitting.store(true, Ordering::SeqCst);
    app.exit(0);
}

fn tray_menu_position(
    anchor: &TrayMenuAnchor,
    outer_width: u32,
    outer_height: u32,
    monitor: Option<(i32, i32, u32, u32)>,
) -> (i32, i32) {
    let mut x = anchor.x + anchor.width / 2.0 - outer_width as f64 / 2.0;
    let mut y = anchor.y - outer_height as f64 - 4.0;
    if let Some((monitor_x, monitor_y, monitor_width, monitor_height)) = monitor {
        let left = monitor_x as f64 + 6.0;
        let top = monitor_y as f64 + 6.0;
        let right = (monitor_x as i64 + monitor_width as i64) as f64 - outer_width as f64 - 6.0;
        let bottom = (monitor_y as i64 + monitor_height as i64) as f64 - outer_height as f64 - 6.0;
        if y < top {
            y = anchor.y + anchor.height + 6.0;
        }
        x = x.clamp(left, right.max(left));
        y = y.clamp(top, bottom.max(top));
    } else if y < 0.0 {
        y = anchor.y + anchor.height + 6.0;
    }
    (x.round() as i32, y.round() as i32)
}

fn present_tray_menu(window: &tauri::WebviewWindow<Wry>) {
    let app = window.app_handle();
    let anchor = {
        let state = app.state::<AppState>();
        let anchor = *state
            .tray_menu_anchor
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        anchor
    };
    let Some(anchor) = anchor else {
        return;
    };
    let Ok(outer) = window.outer_size() else {
        return;
    };
    let monitor = window
        .monitor_from_point(anchor.cursor_x, anchor.cursor_y)
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
        .map(|monitor| {
            (
                monitor.position().x,
                monitor.position().y,
                monitor.size().width,
                monitor.size().height,
            )
        });
    let (x, y) = tray_menu_position(&anchor, outer.width, outer.height, monitor);
    let _ = window.set_position(PhysicalPosition::new(x, y));
    let _ = window.show();
    let _ = window.set_focus();
}

fn show_tray_menu(app: &AppHandle, anchor: TrayMenuAnchor) {
    let state = app.state::<AppState>();
    *state
        .tray_menu_anchor
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(anchor);
    *state
        .tray_menu_hidden_at
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    if let Some(existing) = app.get_webview_window("tray-menu") {
        let _ = existing.destroy();
    }

    let user_data_dir = resolve_user_data_dir(app);
    let tray_title = i18n::tr(app_language(app), "外贸回复助手", "Trade Reply");
    let builder = WebviewWindowBuilder::new(app, "tray-menu", WebviewUrl::App("tray.html".into()))
        .title(tray_title)
        .inner_size(272.0, 132.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        // 透明窗口 + CSS 圆角与阴影：系统窗口本身是矩形，不透明时外层会露出浅灰方框。
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .visible(false)
        .data_directory(user_data_dir.join("EBWebView"))
        .additional_browser_args(&browser_args())
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished {
                present_tray_menu(&window);
            }
        });
    match builder.build() {
        Ok(_) => {}
        Err(error) => eprintln!("无法创建托盘菜单窗口：{error}"),
    }
}

pub fn preview_tray_menu(app: &AppHandle) -> bool {
    if std::env::var_os("TRADE_REPLY_TRAY_MENU_PREVIEW").is_none() {
        return false;
    }
    let Ok(Some(monitor)) = app.primary_monitor() else {
        return false;
    };
    let right = (monitor.position().x as i64 + monitor.size().width as i64) as f64;
    let bottom = (monitor.position().y as i64 + monitor.size().height as i64) as f64;
    let anchor = TrayMenuAnchor {
        x: right - 96.0,
        y: bottom - 48.0,
        width: 32.0,
        height: 32.0,
        cursor_x: right - 64.0,
        cursor_y: bottom - 24.0,
    };
    let app = app.clone();
    // WebView2 窗口的创建必须由主事件循环完成；在同步命令/托盘回调中直接 build()
    // 会等待主循环而自身又占着主线程，导致界面和菜单一起卡死。
    std::thread::spawn(move || show_tray_menu(&app, anchor));
    true
}

pub fn tray_icon_rect(app: &AppHandle) -> Option<(f64, f64, f64, f64)> {
    let state = app.state::<AppState>();
    let guard = state
        .tray
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let rect = guard.as_ref()?.rect().ok()??;
    let (x, y) = match rect.position {
        tauri::Position::Physical(position) => (position.x as f64, position.y as f64),
        tauri::Position::Logical(position) => (position.x, position.y),
    };
    let (width, height) = match rect.size {
        tauri::Size::Physical(size) => (size.width as f64, size.height as f64),
        tauri::Size::Logical(size) => (size.width, size.height),
    };
    Some((x, y, width, height))
}

fn create_tray(app: &AppHandle) -> tauri::Result<TrayIcon<Wry>> {
    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("外贸回复助手")
        .show_menu_on_left_click(false)
        .show_menu_on_right_click(false)
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
                | TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                } => show_main_window(app),
                TrayIconEvent::Click {
                    button: MouseButton::Right,
                    button_state: MouseButtonState::Up,
                    position,
                    rect,
                    ..
                } => {
                    let recently_hidden = {
                        let state = app.state::<AppState>();
                        let hidden_at = state
                            .tray_menu_hidden_at
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner())
                            .map(|hidden_at| hidden_at.elapsed() < Duration::from_millis(220))
                            .unwrap_or(false);
                        hidden_at
                    };
                    if recently_hidden {
                        return;
                    }
                    if let Some(window) = app.get_webview_window("tray-menu") {
                        let _ = window.destroy();
                        let state = app.state::<AppState>();
                        *state
                            .tray_menu_hidden_at
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner()) =
                            Some(Instant::now());
                        return;
                    }
                    let (rect_x, rect_y) = match rect.position {
                        tauri::Position::Physical(position) => {
                            (position.x as f64, position.y as f64)
                        }
                        tauri::Position::Logical(position) => (position.x, position.y),
                    };
                    let (rect_width, rect_height) = match rect.size {
                        tauri::Size::Physical(size) => (size.width as f64, size.height as f64),
                        tauri::Size::Logical(size) => (size.width, size.height),
                    };
                    let (x, y, width, height) = if rect_width > 0.0 && rect_height > 0.0 {
                        (rect_x, rect_y, rect_width, rect_height)
                    } else {
                        (position.x - 16.0, position.y - 16.0, 32.0, 32.0)
                    };
                    let anchor = TrayMenuAnchor {
                        x,
                        y,
                        width,
                        height,
                        cursor_x: position.x,
                        cursor_y: position.y,
                    };
                    let handle = app.clone();
                    std::thread::spawn(move || show_tray_menu(&handle, anchor));
                }
                _ => {}
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let allow_legacy_migration = std::env::var_os("TRADE_REPLY_USER_DATA_DIR").is_none();
            let user_data_dir = resolve_user_data_dir(app.handle());
            let store = SettingsStore::open(user_data_dir.clone(), allow_legacy_migration);
            let saved_window_size = window_state::load(&user_data_dir);
            let work_area = monitor_work_area_logical(app.handle());
            let initial_size = window_state::initial_size(saved_window_size, work_area);
            app.manage(AppState::new(
                store,
                user_data_dir.clone(),
                initial_size,
            ));

            let mut window_builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("外贸回复助手")
                .inner_size(initial_size.width, initial_size.height)
                .min_inner_size(window_state::MIN_WIDTH, window_state::MIN_HEIGHT)
                .resizable(true)
                .maximizable(true)
                .minimizable(true)
                .fullscreen(false)
                .decorations(false)
                .center()
                .visible(false)
                .shadow(true)
                .data_directory(user_data_dir.join("EBWebView"));
            window_builder = window_builder.additional_browser_args(&browser_args());
            let window = window_builder
                .on_page_load(|window, payload| {
                    if payload.event() == PageLoadEvent::Finished {
                        let state = window.app_handle().state::<AppState>();
                        state.window_tracking_ready.store(true, Ordering::SeqCst);
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                })
                .build()?;
            let fallback_window = window.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(4)).await;
                if !fallback_window.is_visible().unwrap_or(true) {
                    let state = fallback_window.app_handle().state::<AppState>();
                    state.window_tracking_ready.store(true, Ordering::SeqCst);
                    let _ = fallback_window.show();
                }
            });

            match create_tray(app.handle()) {
                Ok(tray) => {
                    let state = app.state::<AppState>();
                    *state.tray.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(tray);
                    state.tray_ready.store(true, Ordering::SeqCst);
                }
                Err(error) => {
                    eprintln!("无法创建托盘图标，关闭按钮将按普通窗口退出：{error}");
                }
            }
            let _ = window.title();
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "tray-menu" {
                if matches!(event, tauri::WindowEvent::Focused(false))
                    && window.is_visible().unwrap_or(false)
                {
                    let app = window.app_handle();
                    if let Some(menu) = app.get_webview_window("tray-menu") {
                        let _ = menu.destroy();
                    }
                    let state = app.state::<AppState>();
                    *state
                        .tray_menu_hidden_at
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
                }
                return;
            }
            if window.label() == "main" {
                if let tauri::WindowEvent::Resized(size) = event {
                    record_window_resize(window, *size);
                    return;
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                if state.quitting.load(Ordering::SeqCst) {
                    return;
                }
                if !state.tray_ready.load(Ordering::SeqCst) {
                    return;
                }
                flush_window_size(&app);
                api.prevent_close();
                let _ = window.set_skip_taskbar(true);
                let _ = window.hide();
                if !state.tray_hint_shown.swap(true, Ordering::SeqCst) {
                    let language = app_language(&app);
                    let _ = app
                        .notification()
                        .builder()
                        .title(i18n::tr(language, "外贸回复助手", "Trade Reply"))
                        .body(i18n::tr(
                            language,
                            "已隐藏到通知区域。左键托盘图标可以恢复窗口，右键托盘打开菜单并选择“退出外贸回复助手”可彻底关闭。",
                            "Hidden to the notification area. Left-click the tray icon to restore the window, or right-click it and choose “Quit Trade Reply” to exit completely.",
                        ))
                        .show();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings_get,
            commands::settings_save,
            commands::settings_set_active,
            commands::settings_list_models,
            commands::settings_test,
            commands::translate_run,
            commands::email_optimize_run,
            commands::message_reply_run,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
            commands::window_is_maximized,
            commands::window_is_minimized,
            commands::window_is_visible,
            commands::window_unminimize,
            commands::window_set_size,
            commands::window_set_zoom,
            commands::theme_set,
            commands::app_version,
            commands::app_set_language,
            commands::app_open_external,
            commands::clipboard_write,
            commands::clipboard_read,
            commands::app_quit,
            commands::tray_menu_preview,
            commands::tray_menu_show,
            commands::tray_menu_hide,
            commands::tray_menu_quit,
            commands::tray_icon_rect,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn anchor(x: f64, y: f64) -> TrayMenuAnchor {
        TrayMenuAnchor {
            x,
            y,
            width: 24.0,
            height: 24.0,
            cursor_x: x + 12.0,
            cursor_y: y + 12.0,
        }
    }

    #[test]
    fn tray_menu_opens_above_bottom_taskbar_and_clamps_to_screen() {
        let (x, y) =
            tray_menu_position(&anchor(1500.0, 1040.0), 348, 318, Some((0, 0, 1920, 1080)));
        assert_eq!((x, y), (1338, 718));

        let (x, y) =
            tray_menu_position(&anchor(1800.0, 1040.0), 348, 318, Some((0, 0, 1920, 1080)));
        assert_eq!(x, 1566);
        assert_eq!(y, 718);

        let (x, _) = tray_menu_position(&anchor(10.0, 1040.0), 348, 318, Some((0, 0, 1920, 1080)));
        assert_eq!(x, 6);
    }

    #[test]
    fn tray_menu_falls_below_top_taskbar() {
        let (x, y) = tray_menu_position(&anchor(900.0, 10.0), 348, 318, Some((0, 0, 1920, 1080)));
        assert_eq!((x, y), (738, 40));
    }
}
