import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { tr } from '../lib/i18n.js'

const destinations = [
  { id: 'translate', icon: 'language', zh: '翻译', en: 'Translate' },
  { id: 'email', icon: 'mail', zh: '邮件', en: 'Email' },
  { id: 'message', icon: 'message', zh: '消息', en: 'Message' },
]

export function MobileHeader({ uiLang, onHistory, onSettings }) {
  return (
    <header className="mobile-header">
      <h1>{tr(uiLang, '外贸回复助手', 'Trade Reply')}</h1>
      <button type="button" className="mobile-header-action" onClick={onHistory} data-testid="open-mobile-history">
        <Icon name="clock" size={20} />
        <span>{tr(uiLang, '历史', 'History')}</span>
      </button>
      <button type="button" className="mobile-header-action" onClick={onSettings} data-testid="open-settings">
        <Icon name="sliders" size={20} />
        <span>{tr(uiLang, '设置', 'Settings')}</span>
      </button>
    </header>
  )
}

export function MobileTabs({ workspace, onChange, busy, uiLang }) {
  return (
    <nav className="mobile-tabs" aria-label={tr(uiLang, '工作区', 'Workspaces')}>
      {destinations.map(({ id, icon, zh, en }) => (
        <button key={id} type="button" aria-current={workspace === id ? 'page' : undefined}
          disabled={busy} data-testid={`workspace-${id}`} onClick={() => onChange(id)}>
          <span className="mobile-tab-mark"><Icon name={icon} size={21} /></span>
          <span>{tr(uiLang, zh, en)}</span>
        </button>
      ))}
    </nav>
  )
}

function SwipeHistoryEntry({ item, busy, onOpen, onRemove, uiLang }) {
  const gesture = useRef(null)
  const suppressClick = useRef(false)
  const removalTimer = useRef(null)
  const [removing, setRemoving] = useState(false)
  useEffect(() => () => window.clearTimeout(removalTimer.current), [])

  const remove = () => {
    if (busy || removing) return
    setRemoving(true)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    removalTimer.current = window.setTimeout(onRemove, reduced ? 0 : 225)
  }

  const start = (event) => {
    if (busy || removing || !event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    const row = event.currentTarget.querySelector('.mobile-history-open')
    const transform = getComputedStyle(row).transform
    const offset = transform === 'none' ? 0 : -new DOMMatrixReadOnly(transform).m41
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
      width: event.currentTarget.clientWidth, offset, axis: null }
  }

  const move = (event) => {
    const active = gesture.current
    if (active?.id !== event.pointerId) return
    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
    if (!active.axis) {
      if (dx <= -7 && -dx >= Math.abs(dy)) {
        active.axis = 'swipe'
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.classList.add('is-swiping')
      } else if (Math.abs(dy) > Math.abs(dx) + 5) {
        active.axis = 'scroll'
      }
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 7) suppressClick.current = true
    }
    if (active.axis === 'swipe') {
      const offset = Math.max(0, Math.min(active.width, active.offset - dx))
      event.currentTarget.style.setProperty('--history-offset', `${-offset}px`)
    }
  }

  const finish = (event) => {
    const active = gesture.current
    if (active?.id !== event.pointerId) return
    // Moving capture from a touched child to the row can fire a bubbling lost-capture event.
    if (event.type === 'lostpointercapture' && event.target !== event.currentTarget) return
    gesture.current = null
    event.currentTarget.classList.remove('is-swiping')
    event.currentTarget.style.removeProperty('--history-offset')
    if (event.type !== 'pointerup' || active.axis !== 'swipe' || busy) return
    const distance = active.x - event.clientX
    if (distance >= Math.max(115, active.width * .40)) remove()
  }

  return (
    <div className={`mobile-history-entry${removing ? ' is-removing' : ''}`}
        onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
        onLostPointerCapture={finish}>
      <span className="mobile-history-swipe-label" aria-hidden="true">{tr(uiLang, '删除', 'Delete')}</span>
      <button type="button" className="mobile-history-open" disabled={busy || removing}
        data-testid="history-item" data-kind={item.kind || 'translate'}
        onClick={(event) => {
          if (suppressClick.current && event.detail !== 0) return
          onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Delete' && !busy) {
            event.preventDefault()
            remove()
          }
        }}>
        <strong>{item.sourceText}</strong>
        <span className="mobile-history-result">{item.targetText}</span>
      </button>
    </div>
  )
}

export function MobileHistory({ dialogRef, items, workspace, busy, onSelect, onDelete, onRestore, onClear, uiLang }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(workspace)
  const [deleted, setDeleted] = useState(null)
  const needle = query.trim().toLowerCase()
  const kindOf = (item) => item.kind || 'translate'
  const category = items.filter((item) => kindOf(item) === filter)
  const visible = category.filter((item) =>
    (!needle || [item.sourceText, item.targetText].some((text) => text?.toLowerCase().includes(needle))),
  )
  const close = () => dialogRef.current.close()
  useEffect(() => {
    if (!deleted) return
    const timer = window.setTimeout(() => setDeleted(null), 7000)
    return () => window.clearTimeout(timer)
  }, [deleted])

  return (
    <dialog ref={dialogRef} className="dialog mobile-page mobile-history" aria-labelledby="mobile-history-title">
      <div className="mobile-page-header">
        <button className="mobile-page-back" type="button" onClick={close} aria-label={tr(uiLang, '返回', 'Back')}>
          <Icon name="chevronLeft" size={24} />
        </button>
        <h2 id="mobile-history-title">{tr(uiLang, '历史记录', 'History')}</h2>
        {category.length > 0 && (
          <button type="button" className="mobile-clear-history" data-testid="mobile-history-clear" disabled={busy}
            onClick={() => {
              setDeleted(null)
              onClear(filter)
            }}>{tr(uiLang, '清空', 'Clear')}</button>
        )}
      </div>
      <div className="mobile-history-controls">
        <label className="mobile-search">
          <Icon name="search" size={20} />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder={tr(uiLang, '搜索记录', 'Search history')}
            aria-label={tr(uiLang, '搜索历史记录', 'Search history')} data-testid="mobile-history-search" />
        </label>
        <div className="mobile-history-filters" aria-label={tr(uiLang, '筛选历史记录', 'Filter history')}>
          {destinations.map(({ id, zh, en }) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              data-testid={`mobile-history-filter-${id}`}>{tr(uiLang, zh, en)}</button>
          ))}
        </div>
      </div>
      <div className="mobile-history-list" data-testid="history-list">
        {visible.length === 0 && (
          <p className="mobile-history-empty">{needle
            ? tr(uiLang, '没有匹配的记录', 'No matching history')
            : tr(uiLang, '还没有记录', 'No history yet')}</p>
        )}
        {visible.map((item) => (
          <SwipeHistoryEntry key={item.id} item={item} busy={busy} uiLang={uiLang}
            onOpen={() => { close(); onSelect(item) }}
            onRemove={() => { onDelete(item.id); setDeleted(item) }} />
        ))}
      </div>
      {deleted && kindOf(deleted) === filter && (
        <div className="mobile-history-undo" role="status">
          <span>{tr(uiLang, '已删除一条记录', 'History entry deleted')}</span>
          <button type="button" onClick={() => { onRestore(deleted); setDeleted(null) }}>
            {tr(uiLang, '撤销', 'Undo')}
          </button>
        </div>
      )}
    </dialog>
  )
}
