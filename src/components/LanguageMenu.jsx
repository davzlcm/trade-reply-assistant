import { Icon } from './Icons.jsx'
import { LANGUAGES, languageOf } from '../lib/languages.js'
import { useDropdown } from '../hooks/useDropdown.js'
import { languageDisplayName } from '../lib/i18n.js'

/** 输入/输出语言：顶栏显示当前语言，点击展开全部语言。 */
export default function LanguageMenu({ value, onChange, label, disabled = false, align = 'left', testId, uiLang = 'zh' }) {
  const current = languageOf(value)
  const { open, toggle, close, rootRef, triggerRef, menuRef, onMenuKeyDown } = useDropdown(disabled)

  return (
    <div className="menu-root lang-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`lang-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={toggle}
        disabled={disabled}
        data-testid={testId}
      >
        <span className="lang-trigger-label">{current.native}</span>
        <Icon name="chevronDown" size={14} strokeWidth={1.7} className="trigger-chevron" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className={`menu-popover language-menu-popover align-${align}`}
          role="listbox"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          data-testid={`${testId}-menu`}
        >
          <div className="menu-heading">{label}</div>
          <div className="menu-scroll">
            {LANGUAGES.map((language) => {
              const selected = language.code === value
              return (
                <button
                  key={language.code}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`menu-option language-option${selected ? ' is-selected' : ''}`}
                  onClick={(event) => {
                    onChange(language.code)
                    close(event.detail === 0)
                  }}
                  data-testid={`${testId}-option-${language.code}`}
                >
                  <span className="menu-option-mark">{language.tag}</span>
                  <span className="language-option-copy">
                    <strong>{language.native}</strong>
                    <span>{languageDisplayName(language, uiLang)}</span>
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
