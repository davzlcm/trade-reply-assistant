import { Icon } from './Icons.jsx'
import { EMAIL_MODES } from '../lib/email.js'
import { useDropdown } from '../hooks/useDropdown.js'
import { tr } from '../lib/i18n.js'

/** 邮件优化方式下拉：更正式（默认）、更礼貌、更简洁、更符合商务表达。 */
export default function EmailModeMenu({ value, onChange, disabled = false, uiLang = 'zh' }) {
  const { open, toggle, close, rootRef, triggerRef, menuRef, onMenuKeyDown } = useDropdown(disabled)
  const current = EMAIL_MODES.find((mode) => mode.id === value) || EMAIL_MODES[0]
  const modeLabel = (mode) => (uiLang === 'en' && mode.labelEn ? mode.labelEn : mode.label)
  const modeDescription = (mode) => (uiLang === 'en' && mode.descriptionEn ? mode.descriptionEn : mode.description)
  const menuLabel = tr(uiLang, '优化方式', 'Optimization style')

  return (
    <div className="menu-root email-mode-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`mode-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={menuLabel}
        onClick={toggle}
        disabled={disabled}
        data-testid="email-mode-trigger"
      >
        <span className="mode-trigger-label">{modeLabel(current)}</span>
        <Icon name="chevronDown" size={14} strokeWidth={1.7} className="trigger-chevron" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className="menu-popover email-mode-popover align-left"
          role="listbox"
          aria-label={menuLabel}
          onKeyDown={onMenuKeyDown}
          data-testid="email-mode-menu"
        >
          <div className="menu-heading">{menuLabel}</div>
          <div className="menu-scroll">
            {EMAIL_MODES.map((mode) => {
              const selected = mode.id === current.id
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`menu-option email-mode-option${selected ? ' is-selected' : ''}`}
                  onClick={(event) => {
                    onChange(mode.id)
                    close(event.detail === 0)
                  }}
                  data-testid={`email-mode-${mode.id}`}
                >
                  <span className="email-mode-option-copy">
                    <strong>{modeLabel(mode)}</strong>
                    <span>{modeDescription(mode)}</span>
                  </span>
                  {selected ? <Icon name="check" size={15} strokeWidth={1.8} /> : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
