import { Icon } from './Icons.jsx'
import { tr } from '../lib/i18n.js'

export function formatErrorText(error, uiLang = 'zh') {
  if (!error) return ''
  const lines = [error.message || tr(uiLang, '未知错误', 'Unknown error')]
  if (error.status) lines.push(tr(uiLang, `HTTP 状态码：${error.status}`, `HTTP status: ${error.status}`))
  if (error.providerName) lines.push(tr(uiLang, `服务：${error.providerName}`, `Provider: ${error.providerName}`))
  if (error.providerCode) lines.push(tr(uiLang, `服务商错误码：${error.providerCode}`, `Provider error code: ${error.providerCode}`))
  if (error.code) lines.push(tr(uiLang, `错误代码：${error.code}`, `Error code: ${error.code}`))
  if (error.endpoint) lines.push(tr(uiLang, `请求端点：${error.endpoint}`, `Endpoint: ${error.endpoint}`))
  if (error.detail) lines.push(tr(uiLang, `服务商返回：${error.detail}`, `Provider response: ${error.detail}`))
  if (error.hint) lines.push(tr(uiLang, `排查建议：${error.hint}`, `Suggestion: ${error.hint}`))
  if (error.technical) lines.push(tr(uiLang, `技术信息：${error.technical}`, `Technical details: ${error.technical}`))
  return lines.join('\n')
}

export default function ErrorDetails({ error, compact = false, uiLang = 'zh' }) {
  if (!error) return null
  const meta = []
  if (error.status) meta.push(`HTTP ${error.status}`)
  if (error.providerName) meta.push(error.providerName)
  if (error.providerCode) meta.push(tr(uiLang, `错误码 ${error.providerCode}`, `Code ${error.providerCode}`))
  if (error.technical) meta.push(error.technical)

  return (
    <div className={`error-details${compact ? ' is-compact' : ''}`}>
      {error.detail ? (
        <div className="error-detail-block">
          <span className="error-detail-label">{tr(uiLang, '服务商返回', 'Provider response')}</span>
          <p>{error.detail}</p>
        </div>
      ) : null}
      {error.hint ? (
        <p className="error-hint">
          <Icon name="info" size={14} strokeWidth={1.6} />
          <span>{error.hint}</span>
        </p>
      ) : null}
      {meta.length > 0 ? (
        <div className="error-meta-row">
          {meta.map((item, index) => (
            <span key={`${item}-${index}`}>{item}</span>
          ))}
        </div>
      ) : null}
      {error.endpoint ? (
        <div className="error-endpoint">
          <span>{tr(uiLang, '请求端点', 'Endpoint')}</span>
          <code>{error.endpoint}</code>
        </div>
      ) : null}
    </div>
  )
}
