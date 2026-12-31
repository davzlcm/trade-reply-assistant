import { Icon } from './Icons.jsx'
import ErrorDetails from './ErrorDetails.jsx'
import { isDedicatedProvider } from '../lib/providers.js'
import { emailModeLabel } from '../lib/email.js'
import { tr } from '../lib/i18n.js'

function EmptyState({ isEmail, isMessage, uiLang }) {
  if (isEmail) {
    return (
      <div className="result-empty" data-testid="email-empty-ready">
        <h2>{tr(uiLang, '输入内容，开始优化', 'Enter content to start optimizing')}</h2>
        <p>
          {tr(
            uiLang,
            '在左侧输入邮件，按 Enter 键开始优化，Shift+Enter 换行。',
            'Enter the email on the left, press Enter to optimize, and use Shift+Enter for a new line.',
          )}
        </p>
      </div>
    )
  }
  if (isMessage) {
    return (
      <div className="result-empty" data-testid="message-empty-ready">
        <h2>{tr(uiLang, '输入内容，开始回复', 'Enter content to write a reply')}</h2>
        <p>
          {tr(
            uiLang,
            '在左侧输入客户消息，按 Enter 键生成回复，Shift+Enter 换行。',
            'Enter the customer message on the left, press Enter to generate a reply, and use Shift+Enter for a new line.',
          )}
        </p>
      </div>
    )
  }
  return (
    <div className="result-empty" data-testid="result-empty">
      <h2>{tr(uiLang, '输入内容，开始翻译', 'Enter content to start translating')}</h2>
      <p>
        {tr(
          uiLang,
          '在左侧输入内容，按 Enter 键翻译，Shift+Enter 换行。',
          'Enter content on the left, press Enter to translate, and use Shift+Enter for a new line.',
        )}
      </p>
    </div>
  )
}

function SkeletonLines() {
  return (
    <div className="skeleton-lines" aria-hidden="true">
      <span className="skeleton-line line-long" />
      <span className="skeleton-line line-medium" />
      <span className="skeleton-line line-short" />
    </div>
  )
}

function tokenLabel(item, uiLang) {
  if (isDedicatedProvider(item.provider)) return tr(uiLang, '按字符计费', 'Billed per character')
  const total = Number(item.tokens?.total)
  if (Number.isFinite(total) && total >= 0) return `${Math.round(total).toLocaleString('en-US')} Tokens`
  return tr(uiLang, 'Token 未返回', 'Tokens not returned')
}

export default function ResultPanel({
  view,
  item,
  pending,
  error,
  elapsed,
  isEmail = false,
  isMessage = false,
  outputTabs,
  onCopy,
  onCopyError,
  onRetry,
  onCancel,
  onOpenSettings,
  uiLang = 'zh',
  mobile = false,
}) {
  const pendingLabel = isEmail
    ? tr(uiLang, '正在优化', 'Optimizing')
    : isMessage
      ? tr(uiLang, '正在生成', 'Generating')
      : tr(uiLang, '正在翻译', 'Translating')
  const errorTitle = isEmail
    ? tr(uiLang, '优化失败', 'Optimization failed')
    : isMessage
      ? tr(uiLang, '生成失败', 'Generation failed')
      : tr(uiLang, '翻译失败', 'Translation failed')
  const copyLabel = isEmail
    ? tr(uiLang, '复制优化结果全文', 'Copy full optimized email')
    : isMessage
      ? tr(uiLang, '复制消息全文', 'Copy full message')
      : tr(uiLang, '复制译文全文', 'Copy full translation')
  const panelLabel = isEmail
    ? tr(uiLang, '邮件优化结果', 'Email optimization result')
    : isMessage
      ? tr(uiLang, '消息回复结果', 'Message reply result')
      : tr(uiLang, '译文结果', 'Translation result')
  const modeChip = isEmail && view === 'result' && item.emailMode ? emailModeLabel(item.emailMode, uiLang) : ''
  const truncatedText = isEmail
    ? tr(uiLang, '优化结果可能达到模型输出上限，建议分段重新优化。', 'The result may have reached the model output limit. Try optimizing in smaller sections.')
    : isMessage
      ? tr(uiLang, '回复可能达到模型输出上限，建议缩短输入或分段生成。', 'The reply may have reached the model output limit. Shorten the input or generate in sections.')
      : tr(uiLang, '译文可能达到模型输出上限，建议分段重新翻译。', 'The translation may have reached the model output limit. Try translating in smaller sections.')

  return (
    <section className="panel result-panel" aria-label={panelLabel}>
      <div className="panel-heading result-heading">
        <div className="panel-heading-tabs">
          {mobile && <span className="mobile-panel-label">{panelLabel}</span>}
          {outputTabs}
          {!mobile && modeChip ? (
            <span className="result-mode-chip" data-testid="result-mode-chip">
              {modeChip}
            </span>
          ) : null}
        </div>
        <div className="panel-heading-actions">
          {view === 'result' ? (
            <button
              type="button"
              className="panel-action-button"
              onClick={() => onCopy(item.targetText)}
              data-testid="copy-result"
              aria-label={copyLabel}
            >
              <Icon name="copy" size={15} strokeWidth={1.6} />
            </button>
          ) : null}
        </div>
      </div>

      {view === 'empty' && !mobile ? <EmptyState isEmail={isEmail} isMessage={isMessage} uiLang={uiLang} /> : null}

      {view === 'pending' ? (
        <div className="result-scroll result-pending" data-testid="result-pending">
          <div className="result-target">
            <SkeletonLines />
            <div className="pending-status">
              <span className="button-spinner" aria-hidden="true" />
              <span>
                {pendingLabel}
                {!mobile && elapsed > 0 ? ` · ${elapsed}s` : '…'}
              </span>
              <button
                type="button"
                className={!mobile && !isEmail && !isMessage ? 'text-button pending-cancel' : 'secondary-button'}
                onClick={onCancel}
                data-testid="cancel-generation"
              >
                {tr(uiLang, '取消', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {view === 'error' ? (
        <div className="result-scroll" data-testid="result-error">
          <div className="error-card" role="alert">
            <div className="error-card-head">
              <span className="error-icon">
                <Icon name="alert" size={18} strokeWidth={1.7} />
              </span>
              <div className="error-body">
                <strong>{errorTitle}</strong>
                <p className="error-message">{error.message}</p>
              </div>
            </div>
            {mobile ? <details className="mobile-error-details">
              <summary>{tr(uiLang, '错误详情', 'Error details')}</summary>
              <ErrorDetails error={error.error || error} uiLang={uiLang} />
              <button type="button" className="mobile-form-action" onClick={() => onCopyError(error.error || error)}
                data-testid="copy-error">{tr(uiLang, '复制错误信息', 'Copy error details')}</button>
            </details> : <ErrorDetails error={error.error || error} uiLang={uiLang} />}
            <div className="error-actions">
              <button type="button" className="secondary-button" onClick={onRetry} data-testid="retry-button">
                <Icon name="refresh" size={14} strokeWidth={1.7} />
                <span>{tr(uiLang, '重试', 'Retry')}</span>
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={onOpenSettings}
                data-testid="error-open-settings"
              >
                <Icon name="sliders" size={14} strokeWidth={1.6} />
                <span>{tr(uiLang, '检查设置', 'Check settings')}</span>
              </button>
              {!mobile && <button
                type="button"
                className="text-button"
                onClick={() => onCopyError(error.error || error)}
                data-testid="copy-error"
              >
                {tr(uiLang, '复制错误信息', 'Copy error details')}
              </button>}
            </div>
          </div>
        </div>
      ) : null}

      {view === 'result' ? (
        <>
          <div className="result-scroll" data-testid="result-scroll">
            <div className="result-target">
              <p
                className="translation-text"
                data-testid="result-text"
                lang={isEmail ? undefined : item.targetLang}
              >
                {item.targetText}
              </p>
              {item.truncated ? (
                <div className="warning-note">
                  <Icon name="info" size={14} strokeWidth={1.6} />
                  <span>{truncatedText}</span>
                </div>
              ) : null}
            </div>
          </div>
          {!mobile && <footer className="result-footer" data-testid="result-footer">
            <span className="result-footer-item">{tokenLabel(item, uiLang)}</span>
          </footer>}
        </>
      ) : null}
    </section>
  )
}
