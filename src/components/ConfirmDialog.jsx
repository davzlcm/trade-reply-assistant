import { useEffect, useRef } from 'react'
import { Icon } from './Icons.jsx'
import { tr } from '../lib/i18n.js'

export default function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
  uiLang = 'zh',
  mobile = false,
}) {
  const dialogRef = useRef(null)
  const confirmText = confirmLabel || tr(uiLang, '确认', 'Confirm')
  const cancelText = cancelLabel || tr(uiLang, '取消', 'Cancel')

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog && dialog.open) dialog.close()
    }
  }, [])

  const handleCancel = (event) => {
    event.preventDefault()
    onCancel()
  }

  const handleBackdrop = (event) => {
    if (event.target === dialogRef.current) onCancel()
  }

  return (
    <dialog
      ref={dialogRef}
      className={`dialog confirm-dialog${mobile ? ' mobile-confirm-dialog' : ''}`}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
      onCancel={handleCancel}
      onClick={handleBackdrop}
    >
      <div className="dialog-card confirm-card">
        {!mobile && <div className="confirm-icon">
          <Icon name={danger ? 'alert' : 'info'} size={22} strokeWidth={1.6} />
        </div>}
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-description">{description}</p>
        <div className="confirm-actions">
          <button type="button" className="secondary-button" onClick={onCancel}>
            {cancelText}
          </button>
          <button
            type="button"
            className={danger ? 'danger-button' : 'primary-button'}
            onClick={onConfirm}
            data-testid="confirm-action"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </dialog>
  )
}
