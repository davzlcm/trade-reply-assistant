import { detectSystemUiLang, isUiLang, WORKSPACE_DEFAULT_LANGS } from './i18n.js'
import { LANGUAGE_BY_CODE } from './languages.js'

const HISTORY_KEY = 'trade-reply-assistant:history:v1'
const PREFS_KEY = 'trade-reply-assistant:prefs:v1'
const MOBILE_SESSION_KEY = 'trade-reply-assistant:android-sessions:v1'

export const MAX_HISTORY = 60
export const MIN_ZOOM = 0.8
export const MAX_ZOOM = 1.5
export const ZOOM_STEP = 0.1
const WORKSPACES = ['translate', 'email', 'message']

export function normalizeZoom(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 1
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, number))
  return Math.round(clamped * 10) / 10
}

export function stepZoom(current, direction) {
  return normalizeZoom(normalizeZoom(current) + direction * ZOOM_STEP)
}

export const DEFAULT_PREFS = Object.freeze({
  uiLanguage: 'zh',
  theme: null,
  tone: 'moon',
  workspace: 'translate',
  emailMode: 'formal',
  zoom: 1,
  workspaceLangs: WORKSPACE_DEFAULT_LANGS.zh,
})

export const TONE_IDS = ['moon', 'warm', 'sage', 'mist']

function isWorkspace(value) {
  return WORKSPACES.includes(value)
}

function safeGet(key) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function loadMobileSessions() {
  try {
    const saved = JSON.parse(safeGet(MOBILE_SESSION_KEY))
    return Object.fromEntries(WORKSPACES.flatMap((workspace) => {
      const session = saved?.[workspace]
      if (typeof session?.draft !== 'string') return []
      return [[workspace, {
        draft: session.draft,
        activeId: typeof session.activeId === 'string' ? session.activeId : null,
      }]]
    }))
  } catch {
    return {}
  }
}

export function saveMobileSessions(sessions) {
  const snapshot = Object.fromEntries(WORKSPACES.flatMap((workspace) => {
    const session = sessions[workspace]
    return session ? [[workspace, { draft: session.draft, activeId: session.activeId }]] : []
  }))
  safeSet(MOBILE_SESSION_KEY, JSON.stringify(snapshot))
}

function isHistoryItem(item) {
  if (
    !(
      item &&
      typeof item === 'object' &&
      typeof item.id === 'string' &&
      typeof item.sourceText === 'string' &&
      typeof item.targetText === 'string' &&
      typeof item.createdAt === 'number'
    )
  ) {
    return false
  }
  if (item.kind === 'email') {
    return typeof item.emailMode === 'string'
  }
  if (item.kind === 'message') {
    return typeof item.sourceLang === 'string' && typeof item.targetLang === 'string'
  }
  return typeof item.sourceLang === 'string' && typeof item.targetLang === 'string'
}

export function loadHistory() {
  const raw = safeGet(HISTORY_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isHistoryItem).slice(0, MAX_HISTORY)
  } catch {
    return []
  }
}

export function saveHistory(history) {
  return safeSet(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)))
}

export function defaultWorkspaceLangs(uiLanguage) {
  const source = WORKSPACE_DEFAULT_LANGS[uiLanguage] || WORKSPACE_DEFAULT_LANGS.zh
  return Object.fromEntries(
    WORKSPACES.map((workspace) => [
      workspace,
      { sourceLang: source[workspace].sourceLang, targetLang: source[workspace].targetLang },
    ]),
  )
}

function normalizePair(pair, fallback) {
  const sourceLang = LANGUAGE_BY_CODE[pair?.sourceLang] ? pair.sourceLang : fallback.sourceLang
  const targetLang = LANGUAGE_BY_CODE[pair?.targetLang] ? pair.targetLang : fallback.targetLang
  return { sourceLang, targetLang }
}

function loadWorkspaceLangs(parsed, uiLanguage, workspace) {
  const defaults = WORKSPACE_DEFAULT_LANGS[uiLanguage] || WORKSPACE_DEFAULT_LANGS.zh
  const stored = parsed.workspaceLangs && typeof parsed.workspaceLangs === 'object' ? parsed.workspaceLangs : null
  return Object.fromEntries(
    WORKSPACES.map((id) => {
      if (stored) return [id, normalizePair(stored[id], defaults[id])]
      if (id === workspace && (parsed.sourceLang || parsed.targetLang)) {
        return [
          id,
          normalizePair({ sourceLang: parsed.sourceLang, targetLang: parsed.targetLang }, defaults[id]),
        ]
      }
      return [id, { sourceLang: defaults[id].sourceLang, targetLang: defaults[id].targetLang }]
    }),
  )
}

export function loadPrefs() {
  const raw = safeGet(PREFS_KEY)
  if (!raw) {
    const uiLanguage = detectSystemUiLang()
    return {
      ...DEFAULT_PREFS,
      uiLanguage,
      workspaceLangs: defaultWorkspaceLangs(uiLanguage),
    }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      const uiLanguage = detectSystemUiLang()
      return { ...DEFAULT_PREFS, uiLanguage, workspaceLangs: defaultWorkspaceLangs(uiLanguage) }
    }
    const uiLanguage = isUiLang(parsed.uiLanguage) ? parsed.uiLanguage : detectSystemUiLang()
    const workspace = isWorkspace(parsed.workspace) ? parsed.workspace : DEFAULT_PREFS.workspace
    return {
      uiLanguage,
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : null,
      tone: TONE_IDS.includes(parsed.tone) ? parsed.tone : DEFAULT_PREFS.tone,
      workspace,
      emailMode: typeof parsed.emailMode === 'string' && parsed.emailMode ? parsed.emailMode : DEFAULT_PREFS.emailMode,
      zoom: normalizeZoom(parsed.zoom),
      workspaceLangs: loadWorkspaceLangs(parsed, uiLanguage, workspace),
    }
  } catch {
    const uiLanguage = detectSystemUiLang()
    return { ...DEFAULT_PREFS, uiLanguage, workspaceLangs: defaultWorkspaceLangs(uiLanguage) }
  }
}

export function savePrefs(prefs) {
  return safeSet(PREFS_KEY, JSON.stringify(prefs))
}
