export const UI_LANGS = ['zh', 'en']

export const WORKSPACE_DEFAULT_LANGS = Object.freeze({
  zh: Object.freeze({
    translate: Object.freeze({ sourceLang: 'en', targetLang: 'zh' }),
    email: Object.freeze({ sourceLang: 'zh', targetLang: 'en' }),
    message: Object.freeze({ sourceLang: 'zh', targetLang: 'en' }),
  }),
  en: Object.freeze({
    translate: Object.freeze({ sourceLang: 'zh', targetLang: 'en' }),
    email: Object.freeze({ sourceLang: 'en', targetLang: 'zh' }),
    message: Object.freeze({ sourceLang: 'en', targetLang: 'zh' }),
  }),
})

export function isUiLang(value) {
  return value === 'zh' || value === 'en'
}

export function normalizeUiLang(value, fallback = 'zh') {
  return isUiLang(value) ? value : fallback
}

export function detectSystemUiLang() {
  try {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
    const first = String(languages[0] || '').toLowerCase()
    if (!first) return 'zh'
    return first.startsWith('zh') ? 'zh' : 'en'
  } catch {
    return 'zh'
  }
}

/** 返回中英文字符串；lang 为 en 时取英文。 */
export function tr(lang, zh, en) {
  return lang === 'en' ? en : zh
}

export function providerField(provider, field, lang) {
  if (!provider) return ''
  if (lang === 'en') {
    const value = provider[`${field}En`]
    if (typeof value === 'string' && value) return value
  }
  return provider[field] || ''
}

export function providerDisplayName(provider, lang) {
  return providerField(provider, 'name', lang)
}

export function providerShortName(provider, lang) {
  return providerField(provider, 'shortName', lang) || providerDisplayName(provider, lang)
}

export function languageDisplayName(language, lang) {
  if (!language) return ''
  if (lang === 'en' && language.nameEn) return language.nameEn
  return language.name
}

export function setDocumentUiLanguage(lang) {
  const normalized = normalizeUiLang(lang)
  try {
    document.documentElement.lang = normalized === 'en' ? 'en' : 'zh-CN'
    document.title = normalized === 'en' ? 'Trade Reply' : '外贸回复助手'
  } catch {
    /* 非浏览器环境忽略 */
  }
}
