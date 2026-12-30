import { Icon } from './Icons.jsx'
import { useDropdown } from '../hooks/useDropdown.js'
import { tr } from '../lib/i18n.js'

/** 浅色调选项（月白为默认）；深色模式合并放在同一个外观菜单底部。 */
export const LIGHT_TONES = [
  { id: 'moon', label: '月白', labelEn: 'Moon White', hint: '白灰底色，配石墨色', hintEn: 'Soft white-gray with graphite accents', swatch: '#e4e7eb' },
  { id: 'warm', label: '暖砂', labelEn: 'Warm Sand', hint: '暖白纸感，配陶土色', hintEn: 'Warm paper white with terracotta accents', swatch: '#e7d6c1' },
  { id: 'sage', label: '青瓷', labelEn: 'Celadon', hint: '柔和灰绿，配松绿色', hintEn: 'Gentle gray-green with pine accents', swatch: '#cbd9cc' },
  { id: 'mist', label: '雾蓝', labelEn: 'Mist Blue', hint: '清淡蓝灰，配雾蓝色', hintEn: 'Light blue-gray with mist-blue accents', swatch: '#cbd6e4' },
]

export default function AppearanceMenu({ theme, tone, onSelectTone, onSelectDark, disabled = false, uiLang = 'zh' }) {
  const { open, toggle, close, rootRef, triggerRef, menuRef, onMenuKeyDown } = useDropdown(disabled)
  const isDark = theme === 'dark'
  const current = LIGHT_TONES.find((item) => item.id === tone) || LIGHT_TONES[0]
  const toneLabel = (item) => tr(uiLang, item.label, item.labelEn)
  const toneHint = (item) => tr(uiLang, item.hint, item.hintEn)
  const menuLabel = tr(uiLang, '外观与色调', 'Appearance & color')

  return (
    <div className="menu-root appearance-menu-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`icon-button appearance-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={menuLabel}
        onClick={toggle}
        disabled={disabled}
        data-testid="appearance-switcher"
      >
        <span className={`tone-dot${isDark ? ' is-dark' : ''}`} aria-hidden="true" />
        <Icon name="chevronDown" size={14} strokeWidth={1.7} className="trigger-chevron" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className="menu-popover appearance-popover align-right"
          role="listbox"
          aria-label={menuLabel}
          onKeyDown={onMenuKeyDown}
          data-testid="appearance-menu"
        >
          <div className="menu-heading">{tr(uiLang, '色调', 'Color tone')}</div>
          <div className="menu-scroll">
            {LIGHT_TONES.map((item) => {
              const selected = !isDark && item.id === current.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`menu-option tone-option${selected ? ' is-selected' : ''}`}
                  onClick={(event) => {
                    onSelectTone(item.id)
                    close(event.detail === 0)
                  }}
                  data-testid={`appearance-option-${item.id}`}
                >
                  <span className="tone-swatch" style={{ background: item.swatch }} aria-hidden="true" />
                  <span className="tone-option-copy">
                    <strong>{toneLabel(item)}</strong>
                    <span>{toneHint(item)}</span>
                  </span>
                  {selected ? <Icon name="check" size={15} strokeWidth={1.8} /> : null}
                </button>
              )
            })}
          </div>
          <div className="appearance-divider" aria-hidden="true" />
          <div className="menu-scroll">
            <button
              type="button"
              role="option"
              aria-selected={isDark}
              className={`menu-option tone-option${isDark ? ' is-selected' : ''}`}
              onClick={(event) => {
                onSelectDark()
                close(event.detail === 0)
              }}
              data-testid="appearance-option-dark"
            >
              <span className="tone-swatch tone-swatch-dark" aria-hidden="true" />
              <span className="tone-option-copy">
                <strong>{tr(uiLang, '深色', 'Dark')}</strong>
                <span>{tr(uiLang, '黑底，白灰强调', 'Dark background with white-gray accents')}</span>
              </span>
              {isDark ? <Icon name="check" size={15} strokeWidth={1.8} /> : null}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
