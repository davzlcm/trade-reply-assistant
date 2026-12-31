import { Icon } from './Icons.jsx'
import { PROVIDERS, PROVIDER_BY_ID, fixedModelFor, isDedicatedProvider, providerLabel, providerShortLabel } from '../lib/providers.js'
import { useDropdown } from '../hooks/useDropdown.js'
import { tr } from '../lib/i18n.js'

function isSameSelection(a, b) {
  return Boolean(a && b && a.provider === b.provider && a.model === b.model)
}

export default function ModelMenu({
  settings,
  selection,
  automaticModel = false,
  onSelect,
  disabled = false,
  aiOnly = false,
  mobile = false,
  uiLang = 'zh',
}) {
  const { open, toggle, close, rootRef, triggerRef, menuRef, onMenuKeyDown } = useDropdown(disabled)
  const dedicated = selection ? isDedicatedProvider(selection.provider) : false
  const isAi = Boolean(selection) && !dedicated
  const provider = selection ? PROVIDER_BY_ID[selection.provider] : null
  const configuredProviders = PROVIDERS.filter((definition) => {
    if (aiOnly && isDedicatedProvider(definition.id)) return false
    const providerSettings = settings?.providers?.[definition.id]
    if (!providerSettings?.hasApiKey) return false
    return isDedicatedProvider(definition.id) || providerSettings.models.length > 0
  })
  const menuTitle = aiOnly
    ? tr(uiLang, '选择 AI 模型', 'Choose AI model')
    : tr(uiLang, '切换翻译模型', 'Switch translation model')
  const needsAiModel = aiOnly && !isAi
  const needsAiTip = tr(
    uiLang,
    '邮件优化和消息回复需要 AI 模型',
    'Email optimization and message replies require an AI model',
  )

  const triggerMain = needsAiModel
    ? tr(uiLang, '选择 AI 模型', 'Choose AI model')
    : dedicated
      ? providerLabel(selection.provider, uiLang)
      : selection?.model || tr(uiLang, '选择模型', 'Select model')

  const triggeringLabel = `${menuTitle}${
    needsAiModel
      ? `（${needsAiTip}）`
      : provider
        ? `（${providerLabel(provider.id, uiLang)}）`
        : ''
  }`

  const choose = (nextSelection, event) => {
    onSelect(nextSelection)
    close(event.detail === 0)
  }

  return (
    <div className="menu-root model-menu-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`model-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={triggeringLabel}
        onClick={toggle}
        disabled={disabled}
        data-testid="model-switcher"
      >
        <span className="model-trigger-label">{triggerMain}</span>
        <Icon name="chevronDown" size={14} strokeWidth={1.7} className="trigger-chevron" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className="menu-popover model-menu-popover align-right"
          role="listbox"
          aria-label={aiOnly ? tr(uiLang, 'AI 模型', 'AI models') : tr(uiLang, '翻译模型', 'Translation models')}
          onKeyDown={onMenuKeyDown}
          data-testid="model-menu"
        >
          <div className="menu-scroll model-menu-scroll">
            {configuredProviders.length > 0 && (
              <div className="model-group">
                <button type="button" role="option" aria-selected={automaticModel}
                  className={`menu-option model-option model-option-child${automaticModel ? ' is-selected' : ''}`}
                  onClick={(event) => choose({ automatic: true }, event)} data-testid="model-automatic">
                  <span className="model-option-copy"><strong>{tr(uiLang, '自动选择 · 优先快速', 'Automatic · prefer fast models')}</strong></span>
                  {automaticModel && <Icon name="check" size={15} strokeWidth={1.8} />}
                </button>
              </div>
            )}
            {configuredProviders.map((definition) => {
              const providerSettings = settings.providers[definition.id]
              if (isDedicatedProvider(definition.id)) {
                const model = fixedModelFor(definition.id)
                const candidate = { provider: definition.id, model }
                const selected = !automaticModel && isSameSelection(selection, candidate)
                return (
                  <div className="model-group" key={definition.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`menu-option model-option model-option-child${selected ? ' is-selected' : ''}`}
                      onClick={(event) => choose(candidate, event)}
                      data-testid="model-option"
                      data-provider={definition.id}
                      data-model={model}
                    >
                      <span className="model-option-copy">
                        <strong>{providerLabel(definition.id, uiLang)}</strong>
                      </span>
                      {selected ? <Icon name="check" size={15} strokeWidth={1.8} /> : null}
                    </button>
                  </div>
                )
              }
              return (
                <div className="model-group" key={definition.id}>
                  {providerSettings.models.map((model) => {
                    const candidate = { provider: definition.id, model }
                    const selected = !automaticModel && isSameSelection(selection, candidate)
                    return (
                      <button
                        key={`${definition.id}-${model}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`menu-option model-option model-option-child${selected ? ' is-selected' : ''}`}
                        onClick={(event) => choose(candidate, event)}
                        data-testid="model-option"
                        data-provider={definition.id}
                        data-model={model}
                      >
                        <span className="model-option-copy">
                          <strong>{model}</strong>
                          <span>{mobile && definition.id === 'glm' ? 'GLM' : providerShortLabel(definition.id, uiLang)}</span>
                        </span>
                        {selected ? <Icon name="check" size={15} strokeWidth={1.8} /> : null}
                      </button>
                    )
                  })}
                </div>
              )
            })}

            {configuredProviders.length === 0 ? (
              <div className="model-menu-empty">
                <Icon name="info" size={15} strokeWidth={1.5} />
                <span>
                  {aiOnly
                    ? tr(
                        uiLang,
                        '还没有可用的 AI 模型。请在设置中配置 DeepSeek、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter 等服务商并保留模型；机器翻译服务不支持邮件优化和消息回复。',
                        'No AI models are available yet. Configure DeepSeek, ChatGPT, Anthropic, Gemini, Qwen, OpenRouter, or another AI provider in Settings and keep at least one model. Machine translation services do not support email optimization or message replies.',
                      )
                    : tr(
                        uiLang,
                        '还没有保存其他服务。配置 API Key、保留模型或填写 DeepL / 微软翻译 / 谷歌翻译 API Key 后，会显示在这里。',
                        'No services saved yet. Configured API keys, kept models, and your DeepL, Microsoft Translate, or Google Translate API key will appear here.',
                      )}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
