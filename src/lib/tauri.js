import { invoke } from '@tauri-apps/api/core'

const call = (command, args) => invoke(command, args)

const windowApi = {
  minimize: () => call('window_minimize'),
  toggleMaximize: () => call('window_toggle_maximize'),
  close: () => call('window_close'),
  isMaximized: () => call('window_is_maximized'),
  isMinimized: () => call('window_is_minimized'),
  isVisible: () => call('window_is_visible'),
  restore: () => call('window_unminimize'),
  setSize: (width, height) => call('window_set_size', { width, height }),
  setZoom: (scale) => call('window_set_zoom', { scale }),
  onMaximizedChange: (callback) => {
    let active = true
    let last = null
    let timer = null
    const check = async () => {
      try {
        const maximized = Boolean(await call('window_is_maximized'))
        if (active && maximized !== last) {
          last = maximized
          callback(maximized)
        }
      } catch {
        /* 窗口正在关闭时忽略状态查询失败 */
      }
    }
    const schedule = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(check, 50)
    }
    window.addEventListener('resize', schedule)
    check()
    return () => {
      active = false
      window.removeEventListener('resize', schedule)
      if (timer) window.clearTimeout(timer)
    }
  },
}

export const desktop = {
  window: windowApi,
  settings: {
    get: () => call('settings_get'),
    save: (payload) => call('settings_save', { payload }),
    setActive: (payload) => call('settings_set_active', { payload }),
    listModels: (payload) => call('settings_list_models', { payload }),
    test: (payload) => call('settings_test', { payload }),
  },
  prepareGeneration: (requestId) => call('generation_prepare', { requestId }),
  cancelGeneration: (requestId) => call('generation_cancel', { requestId }),
  translate: (payload) => call('translate_run', { payload }),
  emailOptimize: (payload) => call('email_optimize_run', { payload }),
  messageReply: (payload) => call('message_reply_run', { payload }),
  theme: {
    set: (theme, tone) => call('theme_set', { theme, tone }),
  },
  app: {
    background: () => call('android_background'),
    version: () => call('app_version'),
    openExternal: (url) => call('app_open_external', { url }),
    quit: () => call('app_quit'),
    setLanguage: (lang) => call('app_set_language', { lang }),
  },
  clipboard: {
    writeText: (text) => call('clipboard_write', { text }),
    readText: () => call('clipboard_read'),
  },
  trayMenu: {
    preview: () => call('tray_menu_preview'),
    show: () => call('tray_menu_show'),
    hide: () => call('tray_menu_hide'),
    iconRect: () => call('tray_icon_rect'),
  },
}

export default desktop
