import { Icon } from './Icons.jsx'
import ErrorDetails from './ErrorDetails.jsx'
import { MAX_MODELS_PER_PROVIDER } from '../lib/providers.js'
import { tr } from '../lib/i18n.js'

function ModelName({ model, isOpenRouter }) {
  return <span className="mobile-model-name">{isOpenRouter ? model.id : model.name || model.id}</span>
}

export function MobileSavedModels({ provider, saved, catalog, input, onInput, onAdd, onInputKeyDown,
  onRemove, onSync, busy, error, uiLang }) {
  return (
    <section className="mobile-saved-models" aria-label={tr(uiLang, '模型', 'Models')}>
      <div className="mobile-form-heading">
        <h3>{tr(uiLang, '已保存的模型', 'Saved models')}</h3>
        <button type="button" className="mobile-form-action" onClick={onSync} disabled={busy}
          data-testid="provider-models-fetch">
          {tr(uiLang, '同步模型', 'Sync models')}<Icon name="chevronRight" size={17} />
        </button>
      </div>
      {saved.length > 0 && <ul className="mobile-model-list">
        {saved.map((id) => (
          <li key={id} className="mobile-saved-model">
            <ModelName model={catalog.models.find((model) => model.id === id) || { id, name: id }}
              isOpenRouter={provider === 'openrouter'} />
            <button type="button" className="mobile-model-remove" disabled={busy}
              aria-label={tr(uiLang, `移除模型 ${id}`, `Remove model ${id}`)} onClick={() => onRemove(id)}
              data-testid="provider-model-remove" data-model={id}><Icon name="close" size={20} /></button>
          </li>
        ))}
      </ul>}
      <div className="mobile-model-manual">
        <div className="input-shell">
          <input id="provider-model-input" type="text" value={input} onChange={onInput} onKeyDown={onInputKeyDown}
            placeholder={tr(uiLang, '输入模型 ID', 'Enter model ID')}
            aria-label={tr(uiLang, '模型 ID', 'Model ID')} autoComplete="off" spellCheck={false}
            disabled={busy} data-testid="provider-model-add-input" />
        </div>
        <button type="button" className="mobile-form-action" disabled={busy || !input.trim()} onClick={onAdd}
          data-testid="mobile-model-add">{tr(uiLang, '添加', 'Add')}</button>
      </div>
      {error && <p className="field-helper is-error" role="alert">{error}</p>}
    </section>
  )
}

export function MobileModelCatalog({ provider, saved, catalog, models, query, onQuery, onToggle, onRetry, uiLang }) {
  return (
    <section className="mobile-model-catalog" data-testid="mobile-model-catalog">
      {catalog.status === 'loading' ? (
        <p className="mobile-catalog-status" role="status">{tr(uiLang, '正在同步模型…', 'Syncing models…')}</p>
      ) : catalog.status === 'error' ? (
        <div className="mobile-catalog-status" role="alert">
          <p>{catalog.error?.message}</p>
          <ErrorDetails error={catalog.error} compact uiLang={uiLang} />
          <button type="button" className="mobile-form-action" onClick={onRetry}>{tr(uiLang, '重试', 'Retry')}</button>
        </div>
      ) : <>
        <div className="mobile-catalog-controls">
          <label className="mobile-search">
            <Icon name="search" size={20} />
            <input type="search" value={query} onChange={onQuery} data-testid="provider-model-search"
              placeholder={tr(uiLang, '搜索模型', 'Search models')} aria-label={tr(uiLang, '搜索模型', 'Search models')} />
          </label>
          <p className="mobile-catalog-count" aria-live="polite">
            {tr(uiLang, `已选 ${saved.length}/${MAX_MODELS_PER_PROVIDER}`, `${saved.length}/${MAX_MODELS_PER_PROVIDER} selected`)}
          </p>
          {catalog.warning?.message && <p className="mobile-catalog-count" role="status">{catalog.warning.message}</p>}
        </div>
        <ul className="mobile-model-list" aria-label={tr(uiLang, '可用模型', 'Available models')}>
          {models.map((model) => {
            const selected = saved.includes(model.id)
            return <li key={model.id}>
              <button type="button" className="mobile-catalog-model" aria-pressed={selected}
                disabled={!selected && saved.length >= MAX_MODELS_PER_PROVIDER}
                onClick={() => onToggle(model.id)} data-testid="provider-model-option" data-model={model.id}>
                <ModelName model={model} isOpenRouter={provider === 'openrouter'} />
                {selected && <Icon name="check" size={20} />}
              </button>
            </li>
          })}
        </ul>
        {models.length === 0 && <p className="mobile-catalog-status">{tr(uiLang, '没有找到模型', 'No models found')}</p>}
      </>}
    </section>
  )
}
