import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { loadPrefs } from './lib/storage.js'
import { setDocumentUiLanguage } from './lib/i18n.js'
import { desktop } from './lib/tauri.js'
import './styles.css'

window.desktop = desktop
window.addEventListener(
  'contextmenu',
  (event) => {
    const target = event.target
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

createRoot(document.getElementById('root')).render(<App initialTheme={initialTheme} />)
