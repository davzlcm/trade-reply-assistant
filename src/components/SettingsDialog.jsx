import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import ErrorDetails, { formatErrorText } from './ErrorDetails.jsx'
import SettingsInputMenu from './SettingsInputMenu.jsx'
import { MobileSavedModels, MobileModelCatalog } from './MobileModels.jsx'
import { LIGHT_TONES } from './ToneMenu.jsx'
import {
  PROVIDERS,
  PROVIDER_BY_ID,
  MAX_MODELS_PER_PROVIDER,
  fixedModelFor,
  isDedicatedProvider,
} from '../lib/providers.js'
import { providerDisplayName, providerField, tr } from '../lib/i18n.js'

// 服务商分为两组：机器翻译（DeepL、微软翻译、谷歌翻译）与大语言模型（含自定义接口）。
const MACHINE_TABS = PROVIDERS.filter((item) => isDedicatedProvider(item.id))
const LLM_TABS = PROVIDERS.filter((item) => !isDedicatedProvider(item.id))

function dedicatedDetails(providerId, uiLang) {
  if (providerId === 'deepl') {
    return {
      title: tr(uiLang, '按字符计费 · 免费额度以账户为准', 'Billed per character · Allowance depends on your plan'),
      body: tr(
        uiLang,
        '新注册的 DeepL API Developer 套餐提供一次性 100 万字符免费额度，用完不重置；原有 API Free 老账户保留每月 50 万字符。API Pro / Growth 按字符计费。应用会直接调用 /v2/translate；失败时不会自动把内容改发给其他服务商。',
        'New DeepL API Developer accounts include a one-time allowance of 1,000,000 characters that does not reset; legacy API Free accounts keep 500,000 characters per month. API Pro / Growth is billed per character. The app calls /v2/translate directly and never sends your text to another provider if the request fails.',
      ),
    }
  }
  if (providerId === 'microsoft') {
    return {
      title: tr(uiLang, '按字符计费 · 免费层 F0 每月 200 万字符', 'Billed per character · Free tier F0: 2,000,000 characters per month'),
      body: tr(
        uiLang,
        'Azure AI Translator v3 按字符计费，不消耗 Token。区域型或多服务资源需要填写与 Azure 资源一致的区域；应用会直接调用 /translate，失败时不会自动把内容改发给其他服务商。',
        'Azure AI Translator v3 is billed per character with no token usage. Regional or multi-service resources require the Region that matches the Azure resource. The app calls /translate directly and never sends your text to another provider if the request fails.',
      ),
    }
  }
  if (providerId === 'google_translate') {
    return {
      title: tr(
        uiLang,
        '每月 50 万字符免费 · 超出后按字符计费',
        '500,000 free characters per month · billed per character after',
      ),
      body: tr(
        uiLang,
        'Google Cloud Translation Basic v2 每月提供 50 万字符免费额度，不消耗 Token；超出免费额度后按字符计费，具体单价与阶梯以 Google Cloud 官网价格和账单为准。请使用已启用 Cloud Translation API 的项目 API Key；应用会直接调用 /language/translate/v2，失败时不会自动把内容改发给其他服务商。',
        'Google Cloud Translation Basic v2 includes 500,000 free characters per month with no token usage. Usage beyond the free allowance is billed per character; see Google Cloud pricing and your bill for current rates and tiers. Use an API key from a project with the Cloud Translation API enabled. The app calls /language/translate/v2 directly and never sends your text to another provider if the request fails.',
      ),
    }
  }
  return null
}

function buildDraft(settings) {
  const providers = {}
  for (const definition of PROVIDERS) {
    const saved = settings.providers?.[definition.id] || {}
    providers[definition.id] = {
      baseUrl: saved.baseUrl ?? definition.baseUrl,
      apiKey: '',
      clearKey: false,
      initialHasKey: Boolean(saved.hasApiKey),
      models: Array.isArray(saved.models) ? [...saved.models] : [],
      region: saved.region || '',
    }
  }
  return { providers }
}

function successMessage(result, uiLang) {
  if (result?.reply) {
    return tr(
      uiLang,
      `连接成功 · ${result.ms} ms · 模型返回「${result.reply}」`,
      `Connected · ${result.ms} ms · Model replied “${result.reply}”`,
    )
  }
  return tr(
    uiLang,
    `连接成功 · ${result.ms} ms · 接口已响应（未返回文本）`,
    `Connected · ${result.ms} ms · Endpoint responded (no text returned)`,
  )
}

function formatContext(length, uiLang) {
  if (!length) return ''
  if (length >= 1000000) {
    const value = Math.round(length / 100000) / 10
    return tr(uiLang, `${value}M 上下文`, `${value}M context`)
  }
  if (length >= 1000) return tr(uiLang, `${Math.round(length / 1000)}K 上下文`, `${Math.round(length / 1000)}K context`)
  return tr(uiLang, `${length} 上下文`, `${length} context`)
}

export default function SettingsDialog({
  settings, onClose, onSaved, showToast, uiLang = 'zh', mobile = false,
  theme, tone, onSelectTone, onSelectDark, onSelectLanguage, followSystem, onFollowSystem,
}) {
  const dialogRef = useRef(null)
  const formRef = useRef(null)
  const [draft, setDraft] = useState(() => buildDraft(settings))
  const [activeTab, setActiveTab] = useState('deepl')
  const [mobilePage, setMobilePage] = useState('root')
  const mobileListRef = useRef(null)
  const mobileListScroll = useRef(0)
  const mobileBackRef = useRef(null)
  const [catalog, setCatalog] = useState({})
  const [catalogQuery, setCatalogQuery] = useState({})
  const [dropdownOpen, setDropdownOpen] = useState({})
  const [manualModel, setManualModel] = useState({})
  const [modelError, setModelError] = useState({})
  const [testResults, setTestResults] = useState({})
  const [saveError, setSaveError] = useState(null)
  const [testing, setTesting] = useState(false)
  const [copied, setCopied] = useState(false)

  const draftRef = useRef(draft)
  draftRef.current = draft
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const dialogMountedRef = useRef(true)
  const modelFieldRef = useRef(null)
  const savingRef = useRef(false)
  const pendingSaveRef = useRef(false)
  const dirtyRef = useRef(false)
  const saveTimerRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    dialogMountedRef.current = true
    return () => {
      dialogMountedRef.current = false
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
      if (dialog && dialog.open) dialog.close()
    }
  }, [])

  useEffect(() => {
    if (!dropdownOpen[activeTab]) return undefined
    const handleDocumentClick = (event) => {
      if (modelFieldRef.current && !modelFieldRef.current.contains(event.target)) {
        setDropdownOpen((previous) => ({ ...previous, [activeTab]: false }))
      }
    }
    document.addEventListener('click', handleDocumentClick)
    return () => document.removeEventListener('click', handleDocumentClick)
  }, [dropdownOpen, activeTab])

  const buildPayload = (source) => {
    const payload = {
      locale: uiLang,
      providers: {},
    }
    for (const providerDefinition of PROVIDERS) {
      const provider = source.providers[providerDefinition.id]
      payload.providers[providerDefinition.id] = {
        baseUrl: provider.baseUrl,
        models: provider.models,
        region: (provider.region || '').trim(),
        clearKey: Boolean(provider.clearKey),
      }
      if (provider.apiKey.trim()) {
        payload.providers[providerDefinition.id].apiKey = provider.apiKey.trim()
      }
    }
    return payload
  }

  const syncDraftAfterSave = (previous, savedSettings, sent) => {
    const providers = {}
    for (const providerDefinition of PROVIDERS) {
      const current = previous.providers[providerDefinition.id]
      const sentProvider = sent.providers[providerDefinition.id]
      const savedProvider = savedSettings?.providers?.[providerDefinition.id]
      const sentKey = sentProvider.apiKey || ''
      const keyUnchanged = current.apiKey.trim() === sentKey
      providers[providerDefinition.id] = {
        ...current,
        baseUrl:
          current.baseUrl === sentProvider.baseUrl
            ? savedProvider?.baseUrl ?? current.baseUrl
            : current.baseUrl,
        apiKey: keyUnchanged ? '' : current.apiKey,
        clearKey: false,
        initialHasKey: Boolean(savedProvider?.hasApiKey),
      }
    }
    return {
      ...previous,
      providers,
    }
  }

  const persist = async () => {
    if (!dialogMountedRef.current) return false
    if (savingRef.current) {
      pendingSaveRef.current = true
      return false
    }
    const snapshot = buildPayload(draftRef.current)
    const snapshotSignature = JSON.stringify(snapshot)
    savingRef.current = true
    setSaveError(null)
    let ok = false
    try {
      const response = await window.desktop.settings.save(snapshot)
      if (!dialogMountedRef.current) return false
      if (response.ok) {
        ok = true
        onSavedRef.current(response.settings)
        const nextDraft = syncDraftAfterSave(draftRef.current, response.settings, snapshot)
        setDraft(nextDraft)
        const latestSignature = JSON.stringify(buildPayload(nextDraft))
        if (latestSignature !== snapshotSignature) {
          dirtyRef.current = true
          pendingSaveRef.current = true
        } else {
          dirtyRef.current = false
        }
      } else {
        setSaveError({ kind: 'error', message: response.error.message, error: response.error })
      }
    } catch {
      if (dialogMountedRef.current) {
        const message = tr(uiLang, '保存失败，请稍后重试。', 'Save failed. Please try again later.')
        setSaveError({
          kind: 'error',
          message,
          error: { message },
        })
      }
    } finally {
      savingRef.current = false
      if (pendingSaveRef.current && dialogMountedRef.current) {
        pendingSaveRef.current = false
        scheduleSave(0)
      }
    }
    return ok
  }

  const scheduleSave = (delay = 500) => {
    if (!dialogMountedRef.current) return
    dirtyRef.current = true
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      void persist()
    }, delay)
  }

  const flushPendingSave = async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (savingRef.current) {
        await new Promise((resolve) => {
          window.setTimeout(resolve, 60)
        })
        continue
      }
      if (!dirtyRef.current) break
      await persist()
    }
  }

  const busy = testing
  const isDedicatedTab = isDedicatedProvider(activeTab)
  const details = isDedicatedTab ? dedicatedDetails(activeTab, uiLang) : null
  const definition = PROVIDER_BY_ID[activeTab]
  const definitionName = mobile && activeTab === 'glm' ? 'GLM' : definition ? providerDisplayName(definition, uiLang) : ''
  const providerDraft = draft.providers[activeTab]
  const currentCatalog = catalog[activeTab] || {
    status: 'idle',
    models: [],
    error: null,
    warning: null,
    fallback: false,
    endpoint: '',
  }
  const query = catalogQuery[activeTab] || ''

  const navGroups = [
    { id: 'machine', label: tr(uiLang, '机器翻译', 'Machine translation'), tabs: MACHINE_TABS },
    { id: 'llm', label: tr(uiLang, '大语言模型', 'Large language models'), tabs: LLM_TABS },
  ]
  const appearanceLabel = tr(uiLang, '外观与色调', 'Appearance & color')
  const languageLabel = tr(uiLang, '界面语言', 'App language')
  const toneDefinition = LIGHT_TONES.find((item) => item.id === tone)
  const currentAppearance = followSystem ? tr(uiLang, '跟随系统', 'System default') : theme === 'dark' ? tr(uiLang, '深色', 'Dark')
    : toneDefinition ? tr(uiLang, toneDefinition.label, toneDefinition.labelEn) : ''
  const mobileTitle = mobilePage === 'provider' ? definitionName
    : mobilePage === 'models' ? tr(uiLang, '选择模型', 'Choose models')
    : mobilePage === 'appearance' ? appearanceLabel
    : mobilePage === 'language' ? languageLabel : tr(uiLang, '设置', 'Settings')

  useLayoutEffect(() => {
    if (!mobile) return
    if (mobilePage === 'root' && mobileListRef.current) mobileListRef.current.scrollTop = mobileListScroll.current
    mobileBackRef.current?.focus({ preventScroll: true })
  }, [mobile, mobilePage])

  const openMobilePage = (page) => {
    mobileListScroll.current = mobileListRef.current?.scrollTop || 0
    setMobilePage(page)
  }

  const clearTabStatus = (tab) => {
    setTestResults((previous) => {
      if (!previous[tab]) return previous
      const next = { ...previous }
      delete next[tab]
      return next
    })
  }

  const clearModelError = (tab) => {
    setModelError((previous) => {
      if (!previous[tab]) return previous
      const next = { ...previous }
      delete next[tab]
      return next
    })
  }

  const updateProvider = (providerId, patch) => {
    setDraft((previous) => ({
      ...previous,
      providers: {
        ...previous.providers,
        [providerId]: { ...previous.providers[providerId], ...patch },
      },
    }))
    clearTabStatus(providerId)
    if (Object.prototype.hasOwnProperty.call(patch, 'baseUrl')) {
      clearModelError(providerId)
      setCatalog((previous) => {
        if (!previous[providerId]) return previous
        const next = { ...previous }
        delete next[providerId]
        return next
      })
      setDropdownOpen((previous) => {
        if (!previous[providerId]) return previous
        return { ...previous, [providerId]: false }
      })
    }
    setSaveError(null)
    const immediate =
      Object.prototype.hasOwnProperty.call(patch, 'models') ||
      Object.prototype.hasOwnProperty.call(patch, 'clearKey')
    scheduleSave(immediate ? 0 : 500)
  }

  const tabStatus = (tabId) => {
    const provider = draft.providers[tabId]
    const hasKey = Boolean(provider.apiKey.trim()) || Boolean(provider.initialHasKey && !provider.clearKey)
    if (isDedicatedProvider(tabId)) return hasKey ? 'ready' : 'empty'
    if (hasKey && provider.models.length > 0) return 'ready'
    if (hasKey || provider.models.length > 0) return 'partial'
    return 'empty'
  }

  const finalizeClose = () => {
    if (testing) return
    void flushPendingSave().then(() => {
      if (dialogMountedRef.current) onClose()
    })
  }

  const handleBackdrop = (event) => {
    if (event.target === dialogRef.current) finalizeClose()
  }

  const handleCancel = (event) => {
    event.preventDefault()
    handleClose()
  }

  const handleClose = () => {
    if (testing) return
    if (mobile && mobilePage !== 'root') {
      setMobilePage(mobilePage === 'models' ? 'provider' : 'root')
      return
    }
    finalizeClose()
  }

  const changeTab = (tabId) => {
    if (busy) return
    setActiveTab(tabId)
    setCopied(false)
    if (mobile) openMobilePage('provider')
  }

  const openExternal = (url) => {
    if (url) window.desktop.app.openExternal(url)
  }

  const handleListModels = async () => {
    if (busy) return
    const tab = activeTab
    if (mobile) setMobilePage('models')
    if (currentCatalog.status === 'loading') return
    const provider = draft.providers[tab]
    clearModelError(tab)
    setDropdownOpen((previous) => ({ ...previous, [tab]: false }))
    setCatalogQuery((previous) => ({ ...previous, [tab]: '' }))
    setCatalog((previous) => ({
      ...previous,
      [tab]: { status: 'loading', models: [], error: null, warning: null, fallback: false, endpoint: '' },
    }))
    try {
      const response = await window.desktop.settings.listModels({
        locale: uiLang,
        providerId: tab,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey.trim() || undefined,
        skipSavedKey: provider.clearKey,
      })
      if (response.ok) {
        setCatalog((previous) => ({
          ...previous,
          [tab]: {
            status: 'success',
            models: response.models,
            error: null,
            warning: response.warning || null,
            fallback: Boolean(response.fallback),
            endpoint: response.endpoint,
          },
        }))
        if (!mobile) setDropdownOpen((previous) => ({ ...previous, [tab]: true }))
      } else {
        setCatalog((previous) => ({
          ...previous,
          [tab]: {
            status: 'error',
            models: [],
            error: response.error,
            warning: null,
            fallback: false,
            endpoint: response.error.endpoint || '',
          },
        }))
      }
    } catch {
      setCatalog((previous) => ({
        ...previous,
        [tab]: {
          status: 'error',
          models: [],
          error: { message: tr(uiLang, '同步模型失败，请稍后重试。', 'Failed to sync models. Please try again later.') },
          warning: null,
          fallback: false,
          endpoint: '',
        },
      }))
    }
  }

  const toggleModel = (modelId) => {
    if (busy) return
    const provider = providerDraft
    clearModelError(activeTab)
    if (provider.models.includes(modelId)) {
      updateProvider(activeTab, { models: provider.models.filter((item) => item !== modelId) })
      return
    }
    if (provider.models.length >= MAX_MODELS_PER_PROVIDER) {
      setModelError((previous) => ({
        ...previous,
        [activeTab]: tr(
          uiLang,
          `每个服务最多保留 ${MAX_MODELS_PER_PROVIDER} 个模型；请先移除一个，再换选其他模型。`,
          `You can keep up to ${MAX_MODELS_PER_PROVIDER} models per provider. Remove one before choosing another.`,
        ),
      }))
      return
    }
    updateProvider(activeTab, { models: [...provider.models, modelId] })
  }

  const addModelsFromInput = () => {
    if (busy) return
    const tab = activeTab
    const raw = String(manualModel[tab] || '').trim()
    if (!raw) return
    const parts = raw
      .split(/[;；]/)
      .map((item) => item.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    if (parts.some((item) => item.length > 200 || /[\r\n\t]/.test(item))) {
      setModelError((previous) => ({
        ...previous,
        [tab]: tr(uiLang, '模型名称过长或包含非法字符。', 'The model name is too long or contains invalid characters.'),
      }))
      return
    }
    const existing = draftRef.current.providers[tab].models
    const next = [...existing]
    for (const part of parts) {
      if (!next.includes(part)) next.push(part)
    }
    if (next.length > MAX_MODELS_PER_PROVIDER) {
      setModelError((previous) => ({
        ...previous,
        [tab]: tr(
          uiLang,
          `每个服务最多保留 ${MAX_MODELS_PER_PROVIDER} 个模型；请先移除多余的模型。`,
          `You can keep up to ${MAX_MODELS_PER_PROVIDER} models per provider. Remove extra models first.`,
        ),
      }))
      return
    }
    if (next.length === existing.length) {
      setModelError((previous) => ({
        ...previous,
        [tab]: tr(uiLang, '这些模型已经在保留列表中。', 'These models are already in your kept list.'),
      }))
      return
    }
    updateProvider(tab, { models: next })
    setManualModel((previous) => ({ ...previous, [tab]: '' }))
    clearModelError(tab)
  }

  const handleModelInputKeyDown = (event) => {
    if (event.key !== 'Enter' || event.nativeEvent?.isComposing) return
    event.preventDefault()
    addModelsFromInput()
  }

  const runTest = async (tab, models) => {
    if (busy) return
    const dedicated = isDedicatedProvider(tab)
    const targets = dedicated ? [fixedModelFor(tab)] : models
    setSaveError(null)
    setTestResults((previous) => ({ ...previous, [tab]: null }))
    if (!dedicated && targets.length === 0) {
      const label = providerDisplayName(PROVIDER_BY_ID[tab], uiLang) || tab
      const message = mobile ? tr(uiLang, '请先添加一个模型。', 'Add a model first.') : tr(
        uiLang,
        `${label}：请先同步模型并勾选至少一个模型，再测试连接`,
        `${label}: sync models and select at least one model before testing the connection`,
      )
      const hint = tr(
        uiLang,
        '也可以在模型输入框中输入完整模型名称后按回车保存，再点击“测试连接”。',
        'You can also enter a full model name in the model field and press Enter, then click “Test connection”.',
      )
      setTestResults((previous) => ({
        ...previous,
        [tab]: { kind: 'error', message, error: { message, hint, providerName: label } },
      }))
      return
    }
    setTesting(true)
    const provider = draft.providers[tab]
    const requestFor = async (model) => {
      try {
        const response = await window.desktop.settings.test({
          locale: uiLang,
          providerId: tab,
          baseUrl: provider.baseUrl,
          model,
          region: provider.region.trim(),
          apiKey: provider.apiKey.trim() || undefined,
          skipSavedKey: provider.clearKey,
        })
        if (response.ok) {
          return { model, kind: 'success', message: successMessage(response.result, uiLang) }
        }
        return { model, kind: 'error', message: response.error.message, error: response.error }
      } catch {
        const message = tr(uiLang, '测试连接失败，请稍后重试。', 'Connection test failed. Please try again later.')
        return { model, kind: 'error', message, error: { message } }
      }
    }
    try {
      const checks = await Promise.all(targets.map((model) => requestFor(model)))
      if (!mobile && checks.length === 1) {
        const [only] = checks
        setTestResults((previous) => ({
          ...previous,
          [tab]:
            only.kind === 'success'
              ? { kind: 'success', message: only.message }
              : { kind: 'error', message: only.message, error: only.error },
        }))
        return
      }
      const failed = checks.filter((check) => check.kind === 'error')
      const message =
        failed.length === 0
          ? tr(
              uiLang,
              `连接成功 · ${checks.length} 个模型均可用`,
              `Connected · all ${checks.length} models are available`,
            )
          : tr(
              uiLang,
              `连接测试完成 · ${failed.length} 个模型失败（共 ${checks.length} 个）`,
              `Connection test finished · ${failed.length} of ${checks.length} models failed`,
            )
      setTestResults((previous) => ({
        ...previous,
        [tab]: { kind: failed.length === 0 ? 'success' : 'error', message, checks },
      }))
    } finally {
      setTesting(false)
    }
  }

  const openProviderTest = () => {
    if (busy) return
    if (isDedicatedTab) {
      void runTest(activeTab, [fixedModelFor(activeTab)])
      return
    }
    void runTest(activeTab, [...providerDraft.models])
  }

  const copyError = async (error) => {
    try {
      const copiedOk = await window.desktop.clipboard.writeText(formatErrorText(error, uiLang))
      if (copiedOk) {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1600)
      }
    } catch {
      /* 复制失败不影响错误展示 */
    }
  }

  const renderTestResult = (tabId) => {
    const result = testResults[tabId]
    if (!result) return null
    if (mobile) {
      const passed = result.checks?.filter((check) => check.kind === 'success').length
      return <section className="mobile-connection-result" aria-live="polite" data-testid="settings-result">
        <h3>{result.checks ? passed === result.checks.length
          ? tr(uiLang, '连接成功', 'Connected')
          : tr(uiLang, `${passed}/${result.checks.length} 项连接成功`, `${passed}/${result.checks.length} connected`)
          : result.message}</h3>
        {result.checks && <ul>
          {result.checks.map((check) => <li key={check.model} data-testid="settings-result-check">
            <div className="mobile-connection-row">
              <span>{isDedicatedProvider(tabId) ? definitionName : check.model}</span>
              <span className={check.kind === 'error' ? 'is-failed' : ''}>{check.kind === 'success'
                ? tr(uiLang, '可用', 'Available') : tr(uiLang, '失败', 'Failed')}</span>
            </div>
            {check.kind === 'error' && <details><summary>{tr(uiLang, '查看原因', 'Show reason')}</summary>
              <p>{check.message}</p><ErrorDetails error={check.error} compact uiLang={uiLang} />
              <button type="button" className="mobile-form-action" onClick={() => copyError(check.error)}>
                {copied ? tr(uiLang, '已复制', 'Copied') : tr(uiLang, '复制错误信息', 'Copy error details')}
              </button>
            </details>}
          </li>)}
        </ul>}
      </section>
    }
    return (
      <div className={`test-result ${result.kind === 'success' ? 'is-success' : 'is-error'}`} data-testid="settings-result">
        <div className="test-result-main">
          <Icon name={result.kind === 'success' ? 'check' : 'alert'} size={16} strokeWidth={1.8} />
          <div className="test-result-body">
            <strong>{result.message}</strong>
            {result.checks?.length ? (
              <div className="test-result-checks">
                {result.checks.map((check) => (
                  <div
                    className={`test-result-check is-${check.kind}`}
                    key={check.model}
                    data-testid="settings-result-check"
                    data-model={check.model}
                  >
                    <div className="test-result-check-head">
                      <Icon name={check.kind === 'success' ? 'check' : 'alert'} size={14} strokeWidth={1.8} />
                      <strong>{check.model}</strong>
                    </div>
                    <p>{check.message}</p>
                    {check.kind === 'error' && check.error ? (
                      <>
                        <ErrorDetails error={check.error} compact uiLang={uiLang} />
                        <div className="test-result-actions">
                          <button type="button" className="text-button" onClick={() => copyError(check.error)}>
                            {copied
                              ? tr(uiLang, '已复制错误信息', 'Error details copied')
                              : tr(uiLang, '复制错误信息', 'Copy error details')}
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {!result.checks?.length && result.kind === 'error' && result.error ? (
              <>
                <ErrorDetails error={result.error} compact uiLang={uiLang} />
                <div className="test-result-actions">
                  <button type="button" className="text-button" onClick={() => copyError(result.error)}>
                    {copied
                      ? tr(uiLang, '已复制错误信息', 'Error details copied')
                      : tr(uiLang, '复制错误信息', 'Copy error details')}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  const filteredModels = useMemo(() => {
    const models = currentCatalog.models || []
    const needle = query.trim().toLowerCase()
    if (!needle) return models
    return models.filter(
      (model) => model.id.toLowerCase().includes(needle) || model.name?.toLowerCase().includes(needle),
    )
  }, [currentCatalog.models, query])
  const visibleModels = filteredModels.slice(0, 120)

  const clearKeyButton = providerDraft && providerDraft.initialHasKey && !providerDraft.clearKey ? (
    <button
      type="button"
      className="text-button danger-text"
      onClick={() => updateProvider(activeTab, { apiKey: '', clearKey: true })}
      disabled={busy}
      data-testid="provider-clear-key"
    >
      {tr(uiLang, '清除已保存的密钥', 'Remove saved key')}
    </button>
  ) : null

  return (
    <dialog
      ref={dialogRef}
      className={`dialog settings-dialog${mobile ? ' mobile-page' : ''}`}
      aria-labelledby="settings-title"
      onCancel={handleCancel}
      onClick={handleBackdrop}
      data-testid="settings-dialog"
    >
      <div className="dialog-card settings-card">
        {mobile ? (
          <header className="mobile-page-header">
            <button type="button" ref={mobileBackRef} className="mobile-page-back"
              onClick={handleClose} disabled={busy} aria-label={tr(uiLang, '返回', 'Back')} data-testid="settings-close">
              <Icon name="chevronLeft" size={24} />
            </button>
            <h2 id="settings-title">{mobileTitle}</h2>
          </header>
        ) : <header className="dialog-header">
          <div className="dialog-heading">
            <div>
              <h2 id="settings-title">{tr(uiLang, '模型与接口', 'Models & APIs')}</h2>
            </div>
          </div>
          <button
            type="button"
            className="icon-button dialog-close"
            onClick={handleClose}
            disabled={busy}
            aria-label={tr(uiLang, '关闭设置', 'Close settings')}
            data-testid="settings-close"
          >
            <Icon name="close" size={17} strokeWidth={1.6} />
          </button>
        </header>}

        <div className="settings-shell">
          {(!mobile || mobilePage === 'root') && (
          <nav ref={mobileListRef} className="provider-nav" aria-label={tr(uiLang, '设置选项', 'Settings options')}>
            {mobile && (
              <section className="provider-nav-group">
                <h3 className="provider-nav-group-label">{tr(uiLang, '偏好设置', 'Preferences')}</h3>
                <button className="mobile-settings-row" type="button" onClick={() => openMobilePage('appearance')}
                  data-testid="settings-appearance">
                  <Icon name="sun" size={21} />
                  <span>{appearanceLabel}</span>
                  <span className="mobile-settings-status">{currentAppearance}</span>
                  <Icon name="chevronRight" size={17} />
                </button>
                <button className="mobile-settings-row" type="button" onClick={() => openMobilePage('language')}
                  data-testid="settings-language">
                  <Icon name="globe" size={21} />
                  <span>{languageLabel}</span>
                  <span className="mobile-settings-status">{uiLang === 'en' ? 'English' : '简体中文'}</span>
                  <Icon name="chevronRight" size={17} />
                </button>
              </section>
            )}
            {navGroups.map((group) => (
              <div className="provider-nav-group" key={group.id} role="group" aria-label={group.label}>
                <div className="provider-nav-group-label">{group.label}</div>
                {group.tabs.map((tab) => {
                  const state = tabStatus(tab.id)
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className={mobile ? 'mobile-settings-row' : `provider-nav-item${activeTab === tab.id ? ' is-active' : ''}`}
                      onClick={() => changeTab(tab.id)}
                      disabled={busy}
                      data-testid={`settings-tab-${tab.id}`}
                    >
                      {mobile ? <>
                        <span>{tab.id === 'glm' ? 'GLM' : providerDisplayName(tab, uiLang)}</span>
                        {state === 'ready' && <span className="mobile-settings-status">{tr(uiLang, '已配置', 'Configured')}</span>}
                        <Icon name="chevronRight" size={17} />
                      </> : <>
                        <span className="provider-nav-name">{providerDisplayName(tab, uiLang) === tab.name ? tab.shortName : providerField(tab, 'shortName', uiLang)}</span>
                        <span className={`provider-nav-dot is-${state}`} aria-hidden="true" />
                      </>}
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>
          )}

          {mobile && mobilePage === 'appearance' && (
            <div className="mobile-settings-options" data-testid="mobile-appearance-page">
              <button type="button" className="mobile-settings-row mobile-appearance-choice" aria-pressed={followSystem}
                data-testid="appearance-option-system" onClick={onFollowSystem}>
                <span className="mobile-option-text"><strong>{tr(uiLang, '跟随系统', 'System default')}</strong>
                  <span>{tr(uiLang, '根据手机设置切换浅色和深色', 'Switch with your phone’s appearance')}</span></span>
                {followSystem && <Icon name="check" size={20} />}
              </button>
              {[...LIGHT_TONES, {
                id: 'dark', label: '深色', labelEn: 'Dark',
                hint: '黑色与灰白色', hintEn: 'Black and grayscale', swatch: '#171717',
              }].map((item) => {
                const selected = !followSystem && (theme === 'dark' ? item.id === 'dark' : item.id === tone)
                return (
                  <button key={item.id} type="button" className="mobile-settings-row mobile-appearance-choice"
                    aria-pressed={selected} data-testid={`appearance-option-${item.id}`}
                    onClick={() => item.id === 'dark' ? onSelectDark() : onSelectTone(item.id)}>
                    <span className="mobile-color-swatch" style={{ background: item.swatch }} aria-hidden="true" />
                    <span className="mobile-option-text">
                      <strong>{tr(uiLang, item.label, item.labelEn)}</strong>
                      <span>{tr(uiLang, item.hint, item.hintEn)}</span>
                    </span>
                    {selected && <Icon name="check" size={20} />}
                  </button>
                )
              })}
            </div>
          )}

          {mobile && mobilePage === 'language' && (
            <div className="mobile-settings-options" data-testid="mobile-language-page">
              {[['zh', '简体中文'], ['en', 'English']].map(([id, label]) => (
                <button key={id} type="button" className="mobile-settings-row" aria-pressed={uiLang === id}
                  data-testid={`settings-language-${id}`} onClick={() => onSelectLanguage(id)}>
                  <span>{label}</span>
                  {uiLang === id && <Icon name="check" size={20} />}
                </button>
              ))}
            </div>
          )}

          {mobile && mobilePage === 'models' && (
            <MobileModelCatalog provider={activeTab} saved={providerDraft.models} catalog={currentCatalog}
              models={filteredModels} query={query} onToggle={toggleModel} onRetry={handleListModels} uiLang={uiLang}
              onQuery={(event) => setCatalogQuery((previous) => ({ ...previous, [activeTab]: event.target.value }))} />
          )}
          {(!mobile || mobilePage === 'provider') && (
          <section className="provider-panel" aria-label={tr(uiLang, `${definitionName}设置`, `${definitionName} settings`)}>
            {!mobile && <div className="provider-panel-head">
              <div className="provider-title-row">
                <div>
                  <h3>{definitionName}</h3>
                </div>
              </div>
              <div className="provider-links">
                {definition.keyUrl ? (
                  <button type="button" className="link-button" onClick={() => openExternal(definition.keyUrl)}>
                    <span>{tr(uiLang, '获取 API Key', 'Get API key')}</span>
                    <Icon name="external" size={13} strokeWidth={1.5} />
                  </button>
                ) : null}
                {definition.docsUrl ? (
                  <button type="button" className="link-button" onClick={() => openExternal(definition.docsUrl)}>
                    <span>{tr(uiLang, '接口文档', 'API docs')}</span>
                    <Icon name="external" size={13} strokeWidth={1.5} />
                  </button>
                ) : null}
              </div>
            </div>}

            <div className="provider-form" ref={formRef}>
              <div className="field">
                <label htmlFor="provider-base-url">{tr(uiLang, 'API 地址', 'API URL')}</label>
                <div className="input-shell">
                  {!mobile && <Icon name="globe" size={16} strokeWidth={1.5} />}
                  <input
                    id="provider-base-url"
                    type="url"
                    value={providerDraft.baseUrl}
                    onChange={(event) => updateProvider(activeTab, { baseUrl: event.target.value })}
                    placeholder={definition.baseUrl || 'https://gateway.example/v1'}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                    data-testid="provider-base-url"
                  />
                </div>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="provider-api-key">API Key</label>
                  {!mobile && <div className="field-label-actions">
                    {providerDraft.apiKey.trim() ? (
                      <span className="saved-badge">{tr(uiLang, '保存时更新', 'Updates on save')}</span>
                    ) : providerDraft.initialHasKey && !providerDraft.clearKey ? (
                      <span className="saved-badge">
                        <Icon name="shield" size={12} strokeWidth={1.6} />
                        {tr(uiLang, '已加密保存', 'Saved encrypted')}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="badge-action provider-test-trigger"
                      onClick={openProviderTest}
                      disabled={busy}
                      data-testid="provider-test-button"
                    >
                      {testing ? tr(uiLang, '测试中…', 'Testing…') : tr(uiLang, '测试连接', 'Test connection')}
                    </button>
                  </div>}
                </div>
                <div className="input-shell">
                  {!mobile && <Icon name="key" size={16} strokeWidth={1.5} />}
                  <input
                    id="provider-api-key"
                    type="password"
                    value={providerDraft.apiKey}
                    onChange={(event) => updateProvider(activeTab, { apiKey: event.target.value, clearKey: false })}
                    placeholder={
                      providerDraft.initialHasKey && !providerDraft.clearKey
                        ? mobile ? tr(uiLang, '已保存', 'Key saved') : tr(uiLang, '已保存，留空表示不修改', 'Saved — leave blank to keep unchanged')
                        : providerDraft.clearKey && !mobile
                          ? tr(uiLang, '已清除，请重新填写', 'Removed — enter a new key')
                          : tr(uiLang, '输入 API Key', 'Enter API key')
                    }
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                    data-testid="provider-api-key"
                  />
                </div>
                {mobile ? <div className="mobile-key-actions">
                  {definition.keyUrl && <button type="button" className="mobile-form-action"
                    onClick={() => openExternal(definition.keyUrl)}>
                    {tr(uiLang, '获取 API Key', 'Get API key')}<Icon name="external" size={15} />
                  </button>}
                  {clearKeyButton}
                </div> : clearKeyButton && <div className="field-meta-row is-end">{clearKeyButton}</div>}
              </div>

              {isDedicatedTab ? (
                <>
                  {activeTab === 'microsoft' ? (
                    <div className="field">
                      <label htmlFor="provider-region">{tr(uiLang, '区域', 'Region')}</label>
                      <div className="input-shell">
                        {!mobile && <Icon name="globe" size={16} strokeWidth={1.5} />}
                        <input
                          id="provider-region"
                          type="text"
                          value={providerDraft.region}
                          onChange={(event) => updateProvider(activeTab, { region: event.target.value })}
                          placeholder={tr(uiLang, '例如 eastasia', 'e.g. eastasia')}
                          autoComplete="off"
                          spellCheck={false}
                          disabled={busy}
                          data-testid="provider-region"
                        />
                      </div>
                    </div>
                  ) : null}

                  {!mobile && details ? (
                    <div className="info-panel">
                      <span className="info-panel-icon">
                        <Icon name="shield" size={17} strokeWidth={1.5} />
                      </span>
                      <div>
                        <strong>{details.title}</strong>
                        <p>{details.body}</p>
                      </div>
                    </div>
                  ) : null}
                  {!mobile && renderTestResult(activeTab)}
                </>
              ) : mobile ? (
                <MobileSavedModels provider={activeTab} saved={providerDraft.models} catalog={currentCatalog}
                  input={manualModel[activeTab] || ''} busy={busy} error={modelError[activeTab]} uiLang={uiLang}
                  onInput={(event) => setManualModel((previous) => ({ ...previous, [activeTab]: event.target.value }))}
                  onInputKeyDown={handleModelInputKeyDown} onAdd={addModelsFromInput}
                  onRemove={toggleModel} onSync={handleListModels} />
              ) : (
                <div className="field model-field" ref={modelFieldRef}>
                  <div className="field-label-row">
                    <label htmlFor="provider-model-input">{tr(uiLang, '模型', 'Models')}</label>
                    <button
                      type="button"
                      className="badge-action"
                      onClick={handleListModels}
                      disabled={busy || currentCatalog.status === 'loading'}
                      data-testid="provider-models-fetch"
                    >
                      {currentCatalog.status === 'loading'
                        ? tr(uiLang, '同步中…', 'Syncing…')
                        : tr(uiLang, '同步模型', 'Sync models')}
                    </button>
                  </div>
                  <div className="model-picker">
                    <div className="input-shell model-input-shell">
                      <Icon name="cube" size={15} strokeWidth={1.5} />
                      {providerDraft.models.map((model) => (
                        <span className="selected-model-chip" key={model}>
                          <span>{model}</span>
                          <button
                            type="button"
                            aria-label={tr(uiLang, `移除模型 ${model}`, `Remove model ${model}`)}
                            onClick={() => toggleModel(model)}
                            disabled={busy}
                            data-testid="provider-model-remove"
                            data-model={model}
                          >
                            <Icon name="close" size={12} strokeWidth={1.8} />
                          </button>
                        </span>
                      ))}
                      <input
                        id="provider-model-input"
                        type="text"
                        value={manualModel[activeTab] || ''}
                        onChange={(event) =>
                          setManualModel((previous) => ({ ...previous, [activeTab]: event.target.value }))
                        }
                        onKeyDown={handleModelInputKeyDown}
                        placeholder={
                          providerDraft.models.length === 0
                            ? tr(
                                uiLang,
                                '输入模型名称后按回车保存，多个用分号分隔',
                                'Enter a model name and press Enter; separate multiple with ;',
                              )
                            : tr(
                                uiLang,
                                '继续输入模型名称，按回车保存',
                                'Add another model name and press Enter',
                              )
                        }
                        aria-label={tr(uiLang, '模型名称，多个用分号分隔', 'Model names, separated by semicolons')}
                        autoComplete="off"
                        spellCheck={false}
                        disabled={busy}
                        data-testid="provider-model-add-input"
                      />
                    </div>

                    {dropdownOpen[activeTab] ? (
                      <div className="model-dropdown" data-testid="model-dropdown">
                        {currentCatalog.warning ? (
                          <div className="model-dropdown-warning" role="status" data-testid="catalog-fallback-notice">
                            {tr(
                              uiLang,
                              '官方模型接口不可用，已载入内置官方模型目录',
                              'The official models endpoint is unavailable. Showing the built-in official catalog instead.',
                            )}
                          </div>
                        ) : null}
                        <div className="catalog-toolbar model-dropdown-toolbar">
                          <div className="input-shell catalog-search">
                            <Icon name="search" size={15} strokeWidth={1.5} />
                            <input
                              type="search"
                              value={query}
                              onChange={(event) =>
                                setCatalogQuery((previous) => ({ ...previous, [activeTab]: event.target.value }))
                              }
                              placeholder={tr(uiLang, '搜索模型 ID 或名称', 'Search model ID or name')}
                              aria-label={tr(uiLang, '搜索官方模型', 'Search official models')}
                              autoComplete="off"
                              spellCheck={false}
                              disabled={busy}
                              data-testid="provider-model-search"
                            />
                          </div>
                          <span className="catalog-total">
                            {tr(uiLang, `${filteredModels.length} 个可选`, `${filteredModels.length} available`)}
                          </span>
                        </div>
                        <div
                          className="model-dropdown-list"
                          role="listbox"
                          aria-multiselectable="true"
                          aria-label={tr(uiLang, '可选模型', 'Available models')}
                        >
                          {visibleModels.length === 0 ? (
                            <div className="model-dropdown-empty">
                              {tr(
                                uiLang,
                                '没有匹配的模型，可在输入框手动输入模型名称。',
                                'No matching models. Enter a model name in the field above.',
                              )}
                            </div>
                          ) : (
                            visibleModels.map((model) => {
                              const selected = providerDraft.models.includes(model.id)
                              const atLimit = providerDraft.models.length >= MAX_MODELS_PER_PROVIDER
                              return (
                                <button
                                  key={model.id}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  className={`model-catalog-row${selected ? ' is-selected' : ''}`}
                                  onClick={() => toggleModel(model.id)}
                                  disabled={busy || (!selected && atLimit)}
                                  data-testid="provider-model-option"
                                  data-model={model.id}
                                >
                                  <span className="model-catalog-check" aria-hidden="true">
                                    {selected ? <Icon name="check" size={12} strokeWidth={2} /> : null}
                                  </span>
                                  <span className="model-catalog-copy">
                                    <strong>{model.id}</strong>
                                    <span>{model.name !== model.id ? model.name : tr(uiLang, '官方模型', 'Official model')}</span>
                                  </span>
                                  {model.contextLength ? (
                                    <span className="model-context">{formatContext(model.contextLength, uiLang)}</span>
                                  ) : null}
                                </button>
                              )
                            })
                          )}
                        </div>
                        {filteredModels.length > visibleModels.length ? (
                          <div className="model-dropdown-more">
                            {tr(
                              uiLang,
                              `当前显示前 ${visibleModels.length} 个，请继续输入关键词缩小范围。`,
                              `Showing the first ${visibleModels.length} models. Keep typing to narrow the list.`,
                            )}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {modelError[activeTab] ? (
                    <p className="field-helper is-error" role="alert">
                      {modelError[activeTab]}
                    </p>
                  ) : null}

                  {currentCatalog.status === 'error' ? (
                    <div className="catalog-error" role="alert">
                      <strong>{tr(uiLang, '同步模型失败', 'Failed to sync models')}</strong>
                      <p>{currentCatalog.error?.message}</p>
                      <ErrorDetails error={currentCatalog.error} compact uiLang={uiLang} />
                    </div>
                  ) : null}
                  {renderTestResult(activeTab)}
                </div>
              )}
              {mobile && <>
                <div className="mobile-provider-actions">
                  <button type="button" className="mobile-test-connection" onClick={openProviderTest}
                    disabled={busy} data-testid="provider-test-button">
                    {testing ? tr(uiLang, '测试中…', 'Testing…') : tr(uiLang, '测试连接', 'Test connection')}
                  </button>
                  {definition.docsUrl && <button type="button" className="mobile-form-action"
                    onClick={() => openExternal(definition.docsUrl)}>
                    {tr(uiLang, '接口文档', 'API docs')}<Icon name="external" size={15} />
                  </button>}
                </div>
                {renderTestResult(activeTab)}
              </>}
            </div>
          </section>
          )}
        </div>

        {saveError ? (
          <div className="dialog-status-region">
            <div className="test-result is-error" role="alert">
              <div className="test-result-main">
                <Icon name="alert" size={16} strokeWidth={1.8} />
                <div className="test-result-body">
                  <strong>{saveError.message}</strong>
                  <ErrorDetails error={saveError.error} compact uiLang={uiLang} />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {!mobile && <SettingsInputMenu formRef={formRef} providerId={activeTab} uiLang={uiLang} showToast={showToast} />}
    </dialog>
  )
}
