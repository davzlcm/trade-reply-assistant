import { Icon } from './Icons.jsx'
import { MAX_INPUT_CHARS } from '../lib/languages.js'
import { tr } from '../lib/i18n.js'

export default function Composer({
  draft,
  onChangeDraft,
  onGenerate,
  onCopy,
  onClear,
  busy,
  isEmail = false,
  isMessage = false,
  inputRef,
  inputTabs,
  emailModeMenu,
  uiLang = 'zh',
}) {
  const hasText = draft.trim().length > 0
  const overLimit = draft.length > MAX_INPUT_CHARS
  const canSend = hasText && !busy && !overLimit
  const actionLabel = isEmail
    ? tr(uiLang, '优化', 'optimize')
    : isMessage
      ? tr(uiLang, '回复', 'reply')
      : tr(uiLang, '翻译', 'translate')
  const sectionLabel = isEmail
    ? tr(uiLang, '邮件原文输入', 'Email input')
    : isMessage
      ? tr(uiLang, '客户消息输入', 'Customer message input')
      : tr(uiLang, '原文输入', 'Source text input')
  const copyLabel = isEmail
    ? tr(uiLang, '复制邮件原文全文', 'Copy full email text')
    : isMessage
      ? tr(uiLang, '复制客户消息全文', 'Copy full customer message')
      : tr(uiLang, '复制原文全文', 'Copy full source text')
  const clearLabel = isEmail
    ? tr(uiLang, '清空邮件原文', 'Clear email text')
    : isMessage
      ? tr(uiLang, '清空客户消息', 'Clear customer message')
      : tr(uiLang, '清空原文', 'Clear source text')
  const placeholder = isEmail
    ? tr(uiLang, '粘贴需要优化的邮件内容……', 'Paste the email you want to improve…')
    : isMessage
      ? tr(uiLang, '粘贴客户发来的消息……', 'Paste the message from your customer…')
      : tr(uiLang, '输入你想对客户说的话……', 'Enter what you want to say to your customer…')
  const inputLabel = isEmail
    ? tr(uiLang, '输入需要优化的邮件', 'Enter the email to optimize')
    : isMessage
      ? tr(uiLang, '输入客户消息', 'Enter the customer message')
      : tr(uiLang, '输入要翻译的原文', 'Enter the text to translate')

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) return
    event.preventDefault()
    if (canSend) onGenerate()
  }

  return (
    <section className="panel composer-panel" aria-label={sectionLabel}>
      <div className="panel-heading composer-heading">
        <div className="panel-heading-tabs">
          {inputTabs}
          {emailModeMenu}
        </div>
        <div className="panel-heading-actions">
          <button
            type="button"
            className="panel-action-button"
            onClick={onCopy}
            disabled={!hasText}
            aria-label={copyLabel}
            data-testid="copy-source"
          >
            <Icon name="copy" size={15} strokeWidth={1.6} />
          </button>
          {hasText && !busy ? (
            <button
              type="button"
              className="panel-action-button"
              onClick={onClear}
              aria-label={clearLabel}
              data-testid="clear-source"
            >
              <Icon name="trash" size={15} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="composer-editor">
        <textarea
          ref={inputRef}
          className="composer-textarea"
          value={draft}
          onChange={(event) => onChangeDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={inputLabel}
          spellCheck={false}
          readOnly={busy}
          data-testid="composer-input"
          data-native-context-menu
          autoFocus
        />
      </div>

      <div className="composer-footer">
        <div className="composer-meta">
          <span className={`char-count${overLimit ? ' is-over' : ''}`} data-testid="char-count">
            {draft.length.toLocaleString('en-US')} / {MAX_INPUT_CHARS.toLocaleString('en-US')}
          </span>
          {overLimit ? (
            <span className="over-limit-hint" role="alert">
              {tr(
                uiLang,
                `超出 ${(draft.length - MAX_INPUT_CHARS).toLocaleString('en-US')} 字，请删减后${actionLabel}`,
                `${(draft.length - MAX_INPUT_CHARS).toLocaleString('en-US')} characters over the limit. Shorten the text before you ${actionLabel}.`,
              )}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  )
}
