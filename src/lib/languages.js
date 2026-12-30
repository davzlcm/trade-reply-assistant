import languages from '../../shared/languages.json'
import config from '../../shared/config.json'

export const LANGUAGES = languages

export const LANGUAGE_BY_CODE = Object.fromEntries(LANGUAGES.map((language) => [language.code, language]))

export const MAX_INPUT_CHARS = config.maxInputChars

export function languageOf(code) {
  return LANGUAGE_BY_CODE[code] || LANGUAGE_BY_CODE.zh
}

export function examplesFor(code) {
  return languageOf(code).examples || []
}

export function langPairLabel(sourceCode, targetCode) {
  return `${languageOf(sourceCode).tag} → ${languageOf(targetCode).tag}`
}
