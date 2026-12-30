import { Icon } from './Icons.jsx'
import { tr } from '../lib/i18n.js'

const WORKSPACE_IDS = ['translate', 'email', 'message']

function HistoryItem({ item, active, busy, onSelect, onDelete, uiLang }) {
  const isEmailItem = item.kind === 'email'
  const isMessageItem = item.kind === 'message'

  return (
    <div className={`history-item${active ? ' is-active' : ''}`}>
      <button
        type="button"
        className="history-main"
        onClick={() => onSelect(item.id)}
        disabled={busy}
        data-testid="history-item"
        data-kind={isEmailItem ? 'email' : isMessageItem ? 'message' : 'translate'}
      >
        <span className="history-source">{item.sourceText}</span>
        <span className="history-target">{item.targetText}</span>
      </button>
      <button
        type="button"
        className="history-delete"
        aria-label={tr(uiLang, '删除这条历史记录', 'Delete this history item')}
        onClick={() => onDelete(item.id)}
        disabled={busy}
      >
        <Icon name="trash" size={14} strokeWidth={1.5} />
      </button>
    </div>
  )
}

export default function Sidebar({
  history,
  activeId,
  busy,
  onNew,
  onSelect,
  onDelete,
  onClearRequest,
  workspace = 'translate',
  onWorkspaceChange,
  uiLang = 'zh',
}) {
  const isEmailWorkspace = workspace === 'email'
  const isMessageWorkspace = workspace === 'message'

  const tabs = [
    { id: 'translate', label: tr(uiLang, '翻译', 'Translate') },
    { id: 'email', label: tr(uiLang, '邮件', 'Email') },
    { id: 'message', label: tr(uiLang, '消息', 'Message') },
  ]
  const emptyHistoryText = {
    translate: tr(uiLang, '生成过的译文会保存在这里。', 'Your translations will be saved here.'),
    email: tr(uiLang, '优化过的邮件会保存在这里。', 'Your optimized emails will be saved here.'),
    message: tr(uiLang, '生成过的消息回复会保存在这里。', 'Your generated replies will be saved here.'),
  }

  const handleWorkspaceKeyDown = (event) => {
    if (busy) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const order = WORKSPACE_IDS
    const currentIndex = Math.max(0, order.indexOf(workspace))
    let next = workspace
    if (event.key === 'ArrowLeft') next = order[(currentIndex - 1 + order.length) % order.length]
    else if (event.key === 'ArrowRight') next = order[(currentIndex + 1) % order.length]
    else if (event.key === 'Home') next = order[0]
    else if (event.key === 'End') next = order[order.length - 1]
    onWorkspaceChange?.(next)
    requestAnimationFrame(() => {
      document.querySelector(`[data-workspace="${next}"]`)?.focus()
    })
  }

  const newLabel = isEmailWorkspace
    ? tr(uiLang, '新优化', 'New email')
    : isMessageWorkspace
      ? tr(uiLang, '新消息', 'New message')
      : tr(uiLang, '新翻译', 'New translation')

  return (
    <aside className="sidebar" aria-label={tr(uiLang, '侧栏', 'Sidebar')}>
      <div className="sidebar-top">
        <div
          className="workspace-switch"
          role="tablist"
          aria-label={tr(uiLang, '工作区', 'Workspaces')}
          onKeyDown={handleWorkspaceKeyDown}
        >
          {tabs.map((tab) => {
            const active = workspace === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={`workspace-tab${active ? ' is-active' : ''}`}
                onClick={() => onWorkspaceChange?.(tab.id)}
                disabled={busy}
                data-testid={`workspace-${tab.id}`}
                data-workspace={tab.id}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          className="new-button"
          onClick={onNew}
          disabled={busy}
          data-testid="new-translation"
        >
          <Icon name="plus" size={17} strokeWidth={1.8} />
          <span>{newLabel}</span>
        </button>
      </div>

      <div className="history-heading">
        <div className="history-heading-label">
          <Icon name="clock" size={15} strokeWidth={1.5} />
          <span>{tr(uiLang, '历史记录', 'History')}</span>
          {history.length > 0 ? <span className="history-count">{history.length}</span> : null}
        </div>
        {history.length > 0 ? (
          <button
            type="button"
            className="text-button history-clear"
            onClick={onClearRequest}
            disabled={busy}
          >
            {tr(uiLang, '清空', 'Clear')}
          </button>
        ) : null}
      </div>

      <div className="history-list" data-testid="history-list">
        {history.length === 0 ? (
          <div className="history-empty">
            <span className="history-empty-icon">
              <Icon name="message" size={20} strokeWidth={1.4} />
            </span>
            <p>{tr(uiLang, '还没有记录', 'No history yet')}</p>
            <span>{emptyHistoryText[workspace] || emptyHistoryText.translate}</span>
          </div>
        ) : (
          history.map((item) => (
            <HistoryItem
              key={item.id}
              item={item}
              active={activeId === item.id}
              busy={busy}
              onSelect={onSelect}
              onDelete={onDelete}
              uiLang={uiLang}
            />
          ))
        )}
      </div>
    </aside>
  )
}
