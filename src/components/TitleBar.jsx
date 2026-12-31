import { BrandMark, Icon } from './Icons.jsx'
import ModelMenu from './ModelMenu.jsx'
import AppearanceMenu from './ToneMenu.jsx'
import { tr } from '../lib/i18n.js'

export default function TitleBar({
  maximized,
  settings,
  selection,
  automaticModel,
  onSelectModel,
  modelDisabled,
  aiOnly,
  theme,
  tone,
  onSelectTone,
  onSelectDark,
  uiLang = 'zh',
  onToggleLanguage,
  onOpenSettings,
  version,
}) {
  const win = window.desktop.window
  const brand = tr(uiLang, '外贸回复助手', 'Trade Reply')
  const languageLabel = tr(uiLang, '切换界面语言为 English', 'Switch interface language to 中文')
  const settingsLabel = tr(uiLang, '模型与接口设置', 'Model and API settings')

  return (
    <header className="titlebar" aria-label={tr(uiLang, '窗口标题栏', 'Window title bar')} data-tauri-drag-region="deep">
      <div className="titlebar-brand">
        <BrandMark size={22} />
        <span className="titlebar-name">{brand}</span>
        {version ? <span className="titlebar-version">v{version}</span> : null}
      </div>

      <div className="titlebar-actions">
        <ModelMenu
          settings={settings}
          selection={selection}
          automaticModel={automaticModel}
          onSelect={onSelectModel}
          disabled={modelDisabled}
          aiOnly={aiOnly}
          uiLang={uiLang}
        />
        <AppearanceMenu
          theme={theme}
          tone={tone}
          onSelectTone={onSelectTone}
          onSelectDark={onSelectDark}
          uiLang={uiLang}
        />
        <button
          type="button"
          className="icon-button language-switch-button"
          onClick={onToggleLanguage}
          aria-label={languageLabel}
          data-testid="language-switcher"
          data-ui-lang={uiLang}
        >
          <span className="language-switch-label" aria-hidden="true">
            {uiLang === 'en' ? 'EN' : 'CN'}
          </span>
        </button>
        <button
          type="button"
          className="icon-button settings-button"
          onClick={onOpenSettings}
          aria-label={settingsLabel}
          data-testid="open-settings"
        >
          <Icon name="sliders" size={16} strokeWidth={1.55} />
        </button>
      </div>

      <div className="window-controls">
        <button
          type="button"
          className="window-control"
          aria-label={tr(uiLang, '最小化', 'Minimize')}
          onClick={() => win.minimize()}
          data-testid="window-minimize"
        >
          <Icon name="minimize" size={16} strokeWidth={1.4} />
        </button>
        <button
          type="button"
          className="window-control"
          aria-label={maximized ? tr(uiLang, '还原', 'Restore') : tr(uiLang, '最大化', 'Maximize')}
          onClick={() => win.toggleMaximize()}
        >
          <Icon name={maximized ? 'restore' : 'maximize'} size={15} strokeWidth={1.4} />
        </button>
        <button
          type="button"
          className="window-control window-control-close"
          aria-label={tr(uiLang, '关闭到系统托盘', 'Close to system tray')}
          onClick={() => win.close()}
          data-testid="window-close"
        >
          <Icon name="close" size={16} strokeWidth={1.4} />
        </button>
      </div>
    </header>
  )
}
