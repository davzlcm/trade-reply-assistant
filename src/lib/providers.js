import providers from '../../shared/providers.json'
import config from '../../shared/config.json'
import { providerDisplayName as providerDisplayNameOf, providerShortName } from './i18n.js'

export const PROVIDERS = providers
export const PROVIDER_BY_ID = Object.fromEntries(providers.map((provider) => [provider.id, provider]))
export const MAX_MODELS_PER_PROVIDER = config.maxModelsPerProvider
export const DEDICATED_MODELS = Object.freeze({
  deepl: 'DeepL',
  microsoft: 'Microsoft Translator',
  google_translate: 'Google Translate',
})

export const DEFAULT_SELECTION = Object.freeze({ provider: 'deepl', model: 'DeepL' })

export function isDedicatedProvider(providerId) {
  return Object.prototype.hasOwnProperty.call(DEDICATED_MODELS, providerId)
}

export function fixedModelFor(providerId) {
  return DEDICATED_MODELS[providerId] || providerId
}

export function isSelectionReady(settings, selection) {
  if (!settings || !selection) return false
  const provider = settings.providers?.[selection.provider]
  if (!provider?.hasApiKey) return false
  if (isDedicatedProvider(selection.provider)) return true
  return Array.isArray(provider.models) && provider.models.includes(selection.model)
}

export function providerDisplayName(provider, lang = 'zh') {
  return providerDisplayNameOf(provider, lang)
}

export function providerLabel(providerId, lang = 'zh', t = null) {
  const provider = PROVIDER_BY_ID[providerId]
  if (provider) return providerDisplayNameOf(provider, lang)
  if (providerId) return providerId
  return t ? t('common.translationModel') : '翻译模型'
}

export function providerShortLabel(providerId, lang = 'zh') {
  const provider = PROVIDER_BY_ID[providerId]
  return provider ? providerShortName(provider, lang) : providerId || ''
}

export function selectionLabel(selection, lang = 'zh') {
  if (!selection) return lang === 'en' ? 'Select model' : '选择模型'
  if (isDedicatedProvider(selection.provider)) return selection.model || providerLabel(selection.provider, lang)
  return selection.model || providerLabel(selection.provider, lang)
}

/** 只有 AI 服务商支持邮件优化和消息回复；机器翻译服务只能直译。 */
export function isAiProvider(providerId) {
  return Boolean(providerId) && !isDedicatedProvider(providerId)
}
