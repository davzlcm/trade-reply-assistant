import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { loadPrefs } from './lib/storage.js'
import { tr } from './lib/i18n.js'
import './tray.css'

function applyPrefs(prefs) {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.dataset.theme = prefs.theme || (prefersDark ? 'dark' : 'light')
  document.documentElement.dataset.tone = prefs.tone || 'moon'
  document.documentElement.lang = prefs.uiLanguage === 'en' ? 'en' : 'zh-CN'
  document.title = prefs.uiLanguage === 'en' ? 'Trade Reply' : '外贸回复助手'
}

applyPrefs(loadPrefs())
window.addEventListener('contextmenu', (event) => event.preventDefault(), true)

function runCommand(command) {
  void invoke(command).catch(() => {})
}

function TrayMenu() {
  const [version, setVersion] = useState('')
  const [uiLang, setUiLang] = useState(() => (loadPrefs().uiLanguage === 'en' ? 'en' : 'zh'))

  useEffect(() => {
    let active = true
    invoke('app_version')
      .then((value) => {
        if (active) setVersion(String(value || ''))
      })
      .catch(() => {})
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        runCommand('tray_menu_hide')
      }
    }
    const onStorage = () => {
      const prefs = loadPrefs()
      applyPrefs(prefs)
      setUiLang(prefs.uiLanguage === 'en' ? 'en' : 'zh')
    }
    const onFocus = () => onStorage()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  return (
    <div className="tray-shell" data-testid="tray-menu-panel">
      <div className="tray-card">
        <header className="tray-head">
          <strong>{tr(uiLang, '外贸回复助手', 'Trade Reply')}</strong>
          <span className="tray-subtitle">
            {uiLang === 'en' ? (version ? `v${version}` : '') : `Trade Reply${version ? ` · v${version}` : ''}`}
          </span>
        </header>

        <div className="tray-divider" aria-hidden="true" />

        <div className="tray-actions">
          <button
            type="button"
            className="tray-action"
            onClick={() => runCommand('tray_menu_show')}
            data-testid="tray-show"
            autoFocus
          >
            {tr(uiLang, '显示主窗口', 'Show main window')}
          </button>

          <button
            type="button"
            className="tray-action"
            onClick={() => runCommand('tray_menu_quit')}
            data-testid="tray-quit"
          >
            {tr(uiLang, '退出外贸回复助手', 'Quit Trade Reply')}
          </button>
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')).render(<TrayMenu />)
