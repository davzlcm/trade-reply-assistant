import { Icon } from './Icons.jsx'
import { tr } from '../lib/i18n.js'

export default function Toast({ toast, onDismiss, uiLang = 'zh', mobile = false }) {
  if (!toast) return null
  const icon = toast.tone === 'error' ? 'alert' : toast.tone === 'info' ? 'info' : 'check'
  return (
    <div className={`toast toast-${toast.tone || 'success'}`} role="status" aria-live="polite">
      <span className="toast-icon">
        <Icon name={icon} size={15} strokeWidth={1.8} />
      </span>
      <span className="toast-message">{toast.message}</span>
      {(!mobile || toast.tone !== 'copied') && <button
        type="button"
        className="toast-close"
        onClick={onDismiss}
        aria-label={tr(uiLang, '关闭提示', 'Dismiss notification')}
      >
        <Icon name="close" size={13} strokeWidth={1.7} />
      </button>}
    </div>
  )
}
