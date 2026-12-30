import emailModes from '../../shared/email-modes.json'

export const EMAIL_MODES = emailModes

export const EMAIL_MODE_BY_ID = Object.fromEntries(emailModes.map((mode) => [mode.id, mode]))

export const DEFAULT_EMAIL_MODE = emailModes[0]?.id || 'formal'

export function emailModeOf(id) {
  return EMAIL_MODE_BY_ID[id] || null
}

export function emailModeLabel(id, lang = 'zh') {
  const mode = EMAIL_MODE_BY_ID[id]
  if (!mode) return lang === 'en' ? 'Email optimization' : '邮件优化'
  return lang === 'en' && mode.labelEn ? mode.labelEn : mode.label
}

export function emailModeDescription(id, lang = 'zh') {
  const mode = EMAIL_MODE_BY_ID[id]
  if (!mode) return ''
  return lang === 'en' && mode.descriptionEn ? mode.descriptionEn : mode.description
}
