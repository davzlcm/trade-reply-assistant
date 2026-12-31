import { createRoot } from 'react-dom/client'
import { onBackButtonPress } from '@tauri-apps/api/app'
import App from './App.jsx'
import { loadPrefs } from './lib/storage.js'
import { setDocumentUiLanguage } from './lib/i18n.js'
import { desktop } from './lib/tauri.js'
import './styles.css'
import './mobile.css'

const mobile = /Android/i.test(navigator.userAgent)
window.desktop = desktop
if (mobile) {
  document.querySelector('meta[name="viewport"]')?.setAttribute(
    'content',
    'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no',
  )
  onBackButtonPress(({ canGoBack }) => {
    const openDialogs = document.querySelectorAll('dialog[open]')
    const dialog = openDialogs[openDialogs.length - 1]
    const expanded = (dialog || document).querySelector('button[aria-expanded="true"]')
    if (expanded) {
      expanded.click()
    } else if (dialog) {
      if (typeof dialog.requestClose === 'function') dialog.requestClose()
      else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    } else if (canGoBack) {
      window.history.back()
    } else {
      void desktop.app.background().catch(() => {})
    }
  }).catch(() => {})
}
window.addEventListener(
  'contextmenu',
  (event) => {
    const target = event.target
    if (mobile && target instanceof Element && target.closest('input, textarea')) return
    if (target instanceof Element && target.closest('[data-native-context-menu]')) return
    event.preventDefault()
  },
  true,
)

const prefs = loadPrefs()
const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
const initialTheme = prefs.theme || (prefersDark ? 'dark' : 'light')
document.documentElement.dataset.theme = initialTheme
document.documentElement.dataset.tone = prefs.tone || 'moon'
setDocumentUiLanguage(prefs.uiLanguage)
desktop.app.setLanguage(prefs.uiLanguage).catch(() => {})

createRoot(document.getElementById('root')).render(<App initialTheme={initialTheme} mobile={mobile} />)
