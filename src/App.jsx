import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import TitleBar from './components/TitleBar.jsx'
import Sidebar from './components/Sidebar.jsx'
import Composer from './components/Composer.jsx'
import ResultPanel from './components/ResultPanel.jsx'
import SettingsDialog from './components/SettingsDialog.jsx'
import ConfirmDialog from './components/ConfirmDialog.jsx'
import { installMobileScrollIndicator } from './lib/mobileScroll.js'
import Toast from './components/Toast.jsx'
import LanguageMenu from './components/LanguageMenu.jsx'
import ModelMenu from './components/ModelMenu.jsx'
import { MobileHeader, MobileHistory, MobileTabs } from './components/MobileNavigation.jsx'
import EmailModeMenu, { MobileEmailModeMenu } from './components/EmailModeMenu.jsx'
import { Icon } from './components/Icons.jsx'
import { formatErrorText } from './components/ErrorDetails.jsx'
import { LANGUAGE_BY_CODE, MAX_INPUT_CHARS } from './lib/languages.js'
import { PROVIDER_BY_ID, isAiProvider, providerDisplayName, workspaceModel } from './lib/providers.js'
import { EMAIL_MODE_BY_ID, DEFAULT_EMAIL_MODE } from './lib/email.js'
import { detectLanguage } from './lib/detectLanguage.js'
import { defaultWorkspaceLangs, loadHistory, loadMobileSessions, loadPrefs, normalizeZoom, saveHistory, saveMobileSessions, savePrefs, stepZoom, MAX_HISTORY } from './lib/storage.js'
import { setDocumentUiLanguage, tr, WORKSPACE_DEFAULT_LANGS } from './lib/i18n.js'

const WORKSPACES = ['translate', 'email', 'message']

function hasUnprocessedInput(draft, savedSource, attemptedSource) {
  const text = draft?.trim()
  return Boolean(text && text !== savedSource?.trim() && text !== attemptedSource?.trim())
}

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function kindOf(item) {
  if (item.kind === 'email') return 'email'
  if (item.kind === 'message') return 'message'
  return 'translate'
}

function pairFor(prefs, workspace) {
  const fallback = (WORKSPACE_DEFAULT_LANGS[prefs.uiLanguage] || WORKSPACE_DEFAULT_LANGS.zh)[workspace] || {
    sourceLang: 'en',
    targetLang: 'zh',
  }
  const pair = prefs.workspaceLangs?.[workspace]
  return {
    sourceLang: LANGUAGE_BY_CODE[pair?.sourceLang] ? pair.sourceLang : fallback.sourceLang,
    targetLang: LANGUAGE_BY_CODE[pair?.targetLang] ? pair.targetLang : fallback.targetLang,
  }
}

export default function App({ initialTheme, mobile = false }) {
  const [prefs, setPrefs] = useState(loadPrefs)
  const [history, setHistory] = useState(loadHistory)
  const [themeChoice, setThemeChoice] = useState(() => mobile ? prefs.theme : initialTheme || 'light')
  const [systemTheme, setSystemTheme] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const theme = themeChoice || systemTheme
  const [settings, setSettings] = useState(null)
  const [version, setVersion] = useState('')
  const [maximized, setMaximized] = useState(false)

  const [initialSessions] = useState(() => mobile ? loadMobileSessions() : {})
  const [draft, setDraft] = useState(() => initialSessions[prefs.workspace]?.draft ?? '')
  const [activeId, setActiveId] = useState(() => initialSessions[prefs.workspace]?.activeId ?? null)
  const [swapPreview, setSwapPreview] = useState(null)
  const [pending, setPending] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmClear, setConfirmClear] = useState(null)
  const [mobileDiscard, setMobileDiscard] = useState(null)
  const [toast, setToast] = useState(null)
  const appRef = useRef(null)
  const inputRef = useRef(null)
  const generationRef = useRef(null)
  const workspaceRef = useRef(null)
  const skipResultScroll = useRef(mobile)
  const historyDialogRef = useRef(null)
  const mobileSessions = useRef(initialSessions)

  useEffect(() => {
    if (mobile && appRef.current) return installMobileScrollIndicator(appRef.current)
  }, [mobile])

  const uiLang = prefs.uiLanguage === 'en' ? 'en' : 'zh'
  const workspace = WORKSPACES.includes(prefs.workspace) ? prefs.workspace : 'translate'
  const isEmail = workspace === 'email'
  const isMessage = workspace === 'message'
  const isAiWorkspace = isEmail || isMessage
  const activeSelection = workspaceModel(settings, isAiWorkspace)
  const automaticModel = settings?.automaticModel === true
    || (isAiWorkspace && !isAiProvider(settings?.activeSelection?.provider))
  const emailMode = EMAIL_MODE_BY_ID[prefs.emailMode] ? prefs.emailMode : DEFAULT_EMAIL_MODE
  const { sourceLang, targetLang } = pairFor(prefs, workspace)
  const workspaceHistory = useMemo(
    () => history.filter((item) => kindOf(item) === workspace),
    [history, workspace],
  )
  const activeItem = useMemo(() => {
    if (!activeId) return null
    const found = history.find((item) => item.id === activeId) || null
    if (!found) return null
    return kindOf(found) === workspace ? found : null
  }, [activeId, history, workspace])
  const resultItem = useMemo(() => {
    if (!activeItem) return null
    if (swapPreview && swapPreview.id === activeItem.id) {
      return { ...activeItem, targetText: swapPreview.targetText, targetLang }
    }
    return activeItem
  }, [activeItem, swapPreview, targetLang])
  const view = pending ? 'pending' : error ? 'error' : activeItem ? 'result' : 'empty'
  const EmailModePicker = mobile ? MobileEmailModeMenu : EmailModeMenu

  useEffect(() => {
    if (skipResultScroll.current) {
      skipResultScroll.current = false
      return
    }
    if (!mobile || view === 'empty') return
    workspaceRef.current?.querySelector('.result-panel')?.scrollIntoView({ block: 'nearest' })
  }, [activeId, mobile, view, workspace])

  const showToast = useCallback((message, tone = 'success') => {
    if (mobile && tone !== 'error' && tone !== 'copied') return
    setToast({ id: `${Date.now()}-${Math.random()}`, message, tone })
  }, [mobile])

  useEffect(() => {
    savePrefs({ ...prefs, theme: themeChoice })
  }, [prefs, themeChoice])

  useEffect(() => {
    if (!mobile) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemTheme(media.matches ? 'dark' : 'light')
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [mobile])

  useEffect(() => {
    saveHistory(history)
  }, [history])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.tone = prefs.tone
    if (!mobile) window.desktop?.theme.set(theme, prefs.tone)
  }, [mobile, prefs.tone, theme])

  useEffect(() => {
    setDocumentUiLanguage(uiLang)
    window.desktop?.app?.setLanguage?.(uiLang).catch(() => {})
  }, [uiLang])

  useEffect(() => {
    if (mobile) return
    const zoom = normalizeZoom(prefs.zoom)
    document.documentElement.dataset.zoom = String(zoom)
    const request = window.desktop?.window?.setZoom?.(zoom)
    request?.catch?.(() => {})
  }, [mobile, prefs.zoom])

  useEffect(() => {
    if (mobile) return
    let accumulated = 0
    let lastStepAt = 0
    const handleWheel = (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      accumulated += event.deltaY
      if (Math.abs(accumulated) < 40) return
      const direction = accumulated < 0 ? 1 : -1
      accumulated = 0
      const now = performance.now()
      if (now - lastStepAt < 60) return
      lastStepAt = now
      setPrefs((previous) => ({ ...previous, zoom: stepZoom(previous.zoom, direction) }))
    }
    const handleKeyDown = (event) => {
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === '0') {
        event.preventDefault()
        accumulated = 0
        setPrefs((previous) => ({ ...previous, zoom: 1 }))
      }
    }
    window.addEventListener('wheel', handleWheel, { passive: false })
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('wheel', handleWheel)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [mobile])

  // 自动识别输入框语言并切换“源语言”。翻译工作区里如果识别结果与目标语言相同，
  // 自动对调为“识别出的语言 → 原源语言”；邮件和消息允许源语言与目标语言相同。
  useEffect(() => {
    if (busy) return undefined
    const timer = window.setTimeout(() => {
      const detected = detectLanguage(draft)
      if (!detected) return
      setPrefs((previous) => {
        const current = pairFor(previous, workspace)
        if (current.sourceLang === detected) return previous
        const nextPair =
          !isAiWorkspace && detected === current.targetLang
            ? { sourceLang: detected, targetLang: current.sourceLang }
            : { sourceLang: detected, targetLang: current.targetLang }
        return {
          ...previous,
          workspaceLangs: {
            ...(previous.workspaceLangs || {}),
            [workspace]: nextPair,
          },
        }
      })
    }, 260)
    return () => window.clearTimeout(timer)
  }, [busy, draft, isAiWorkspace, workspace])

  useEffect(() => {
    if (!pending) {
      setElapsed(0)
      return undefined
    }
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - pending.startedAt) / 1000)))
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [pending])

  useEffect(() => {
    if (!toast) return undefined
    const timeout = toast.tone === 'error' ? 5200 : 3000
    const timer = window.setTimeout(() => setToast(null), timeout)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    let cancelled = false
    window.desktop.settings
      .get()
      .then((response) => {
        if (cancelled) return
        if (response.ok) setSettings(response.settings)
        else showToast(response.error.message || tr(uiLang, '读取设置失败', 'Failed to read settings'), 'error')
      })
      .catch(() => {
        if (!cancelled) {
          showToast(
            tr(uiLang, '读取设置失败，请重启应用后重试', 'Failed to read settings. Please restart the app and try again.'),
            'error',
          )
        }
      })
    window.desktop.app.version().then((value) => {
      if (!cancelled) setVersion(value)
    })
    if (!mobile) {
      window.desktop.window.isMaximized().then((value) => {
        if (!cancelled) setMaximized(Boolean(value))
      })
    }
    const unsubscribe = mobile ? undefined : window.desktop.window.onMaximizedChange(setMaximized)
    return () => {
      cancelled = true
      if (typeof unsubscribe === 'function') unsubscribe()
    }
    // 初始加载只读取一次设置；提示语随当前 uiLang 变化由后续操作触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast])

  const openSettings = useCallback(() => {
    if (settings === null) {
      showToast(tr(uiLang, '设置正在加载，请稍候', 'Settings are still loading. Please wait.'), 'info')
      return
    }
    setSettingsOpen(true)
  }, [settings, showToast, uiLang])

  const copyToClipboard = useCallback(
    async (text, label = tr(uiLang, '译文', 'Translation')) => {
      if (!text) return false
      try {
        const copied = await window.desktop.clipboard.writeText(text)
        if (copied) {
          showToast(
            mobile ? tr(uiLang, '已复制到剪贴板', 'Copied to clipboard')
              : tr(uiLang, `${label}已复制到剪贴板`, `${label} copied to clipboard`),
            mobile ? 'copied' : 'success',
          )
          return true
        }
      } catch {
        /* 下方统一提示 */
      }
      showToast(
        tr(
          uiLang,
          `复制${label}失败，请手动选择文字复制`,
          `Failed to copy ${label.toLowerCase()}. Please select the text and copy it manually.`,
        ),
        'error',
      )
      return false
    },
    [mobile, showToast, uiLang],
  )

  const beginGeneration = useCallback((request) => {
    const job = { id: createId(), previousActiveId: activeId }
    generationRef.current = job
    setBusy(true)
    setPending(request)
    setError(null)
    setActiveId(null)
    return job
  }, [activeId])

  const invokeGeneration = useCallback(async (job, method, payload) => {
    const prepared = await window.desktop.prepareGeneration(job.id)
    if (generationRef.current !== job) {
      // Also clean up if cancellation reached Rust before registration completed.
      if (prepared) void window.desktop.cancelGeneration(job.id).catch(() => {})
      return null
    }
    if (!prepared) throw new Error('Could not register generation request')
    return window.desktop[method]({ ...payload, requestId: job.id })
  }, [])

  const finishGeneration = useCallback((job) => {
    if (generationRef.current !== job) return
    generationRef.current = null
    setPending(null)
    setBusy(false)
  }, [])

  const handleCancelGeneration = useCallback(() => {
    const job = generationRef.current
    if (!job) return
    finishGeneration(job)
    setActiveId(job.previousActiveId)
    void window.desktop.cancelGeneration(job.id).catch(() => {})
  }, [finishGeneration])

  const runTranslation = useCallback(
    async (text, source, target, providerId, modelId) => {
      const value = String(text || '').trim()
      if (!value || generationRef.current) return
      if (value.length > MAX_INPUT_CHARS) {
        showToast(
          tr(
            uiLang,
            `单次最多支持 ${MAX_INPUT_CHARS.toLocaleString('en-US')} 个字符，请删减后再翻译`,
            `Up to ${MAX_INPUT_CHARS.toLocaleString('en-US')} characters per request. Shorten the text before translating.`,
          ),
          'error',
        )
        return
      }
      if (settings === null) {
        showToast(tr(uiLang, '设置正在加载，请稍候', 'Settings are still loading. Please wait.'), 'info')
        return
      }
      if (source === target) {
        showToast(tr(uiLang, '源语言和目标语言不能相同', 'Source and target languages must be different.'), 'error')
        return
      }
      if (!LANGUAGE_BY_CODE[source] || !LANGUAGE_BY_CODE[target]) {
        showToast(tr(uiLang, '请选择受支持的源语言和目标语言', 'Please choose a supported source and target language.'), 'error')
        return
      }

      const provider = providerId || activeSelection.provider
      const model = modelId || activeSelection.model
      const providerName = providerDisplayName(PROVIDER_BY_ID[provider], uiLang) || provider
      const request = {
        text: value,
        sourceLang: source,
        targetLang: target,
        provider,
        model,
        providerName,
        startedAt: Date.now(),
      }

      const job = beginGeneration(request)

      try {
        const response = await invokeGeneration(job, 'translate', {
          locale: uiLang,
          text: value,
          sourceLanguage: source,
          targetLanguage: target,
          provider,
          model,
        })

        if (generationRef.current !== job) return

        if (!response.ok) {
          const message = response.error?.message || tr(uiLang, '翻译失败，请稍后重试', 'Translation failed. Please try again later.')
          setError({ request, message, error: response.error || { message } })
          if (!mobile) showToast(message, 'error')
          return
        }

        const result = response.result
        const item = {
          id: createId(),
          kind: 'translate',
          sourceLang: source,
          targetLang: target,
          provider,
          providerName: result.providerName || providerName,
          model: result.model || model,
          sourceText: value,
          targetText: result.translation,
          mode: result.mode,
          segments: result.segments,
          ms: result.ms,
          tokens: result.tokens || null,
          truncated: Boolean(result.truncated),
          finishes: Array.isArray(result.finishes) ? result.finishes : [],
          createdAt: Date.now(),
        }
        setHistory((previous) => [item, ...previous].slice(0, MAX_HISTORY))
        setActiveId(item.id)
        showToast(tr(uiLang, '译文已生成', 'Translation ready'), 'success')
      } catch {
        if (generationRef.current !== job) return
        const message = tr(uiLang, '翻译时发生客户端错误，请稍后重试', 'A client error occurred during translation. Please try again.')
        setError({
          request,
          message,
          error: {
            code: 'CLIENT_ERROR',
            message,
            hint: tr(uiLang, '请重试；如果问题持续，请重启应用。', 'Try again. If the problem persists, restart the app.'),
          },
        })
        if (!mobile) showToast(message, 'error')
      } finally {
        finishGeneration(job)
      }
    },
    [activeSelection.model, activeSelection.provider, beginGeneration, finishGeneration, invokeGeneration, mobile, settings, showToast, uiLang],
  )

  const runEmailOptimize = useCallback(
    async (text, modeId, providerId, modelId, sourceInput, targetInput) => {
      const value = String(text || '').trim()
      if (!value || generationRef.current) return
      if (value.length > MAX_INPUT_CHARS) {
        showToast(
          tr(
            uiLang,
            `单次最多支持 ${MAX_INPUT_CHARS.toLocaleString('en-US')} 个字符，请删减后再优化`,
            `Up to ${MAX_INPUT_CHARS.toLocaleString('en-US')} characters per request. Shorten the text before optimizing.`,
          ),
          'error',
        )
        return
      }
      if (settings === null) {
        showToast(tr(uiLang, '设置正在加载，请稍候', 'Settings are still loading. Please wait.'), 'info')
        return
      }
      if (!EMAIL_MODE_BY_ID[modeId]) {
        showToast(tr(uiLang, '请选择优化方式', 'Please choose an optimization style.'), 'error')
        return
      }

      const provider = providerId || activeSelection.provider
      const model = modelId || activeSelection.model
      if (!isAiProvider(provider)) {
        showToast(
          tr(uiLang, '邮件优化需要 AI 模型，请先在顶部选择 AI 模型', 'Email optimization requires an AI model. Choose an AI model at the top first.'),
          'error',
        )
        return
      }
      const providerName = providerDisplayName(PROVIDER_BY_ID[provider], uiLang) || provider
      const currentPair = pairFor(prefs, 'email')
      const source = LANGUAGE_BY_CODE[sourceInput] ? sourceInput : currentPair.sourceLang
      const target = LANGUAGE_BY_CODE[targetInput] ? targetInput : currentPair.targetLang
      const request = {
        kind: 'email',
        text: value,
        emailMode: modeId,
        sourceLang: source,
        targetLang: target,
        provider,
        model,
        providerName,
        startedAt: Date.now(),
      }

      const job = beginGeneration(request)

      try {
        const response = await invokeGeneration(job, 'emailOptimize', {
          locale: uiLang,
          text: value,
          mode: modeId,
          targetLanguage: target,
          provider,
          model,
        })

        if (generationRef.current !== job) return

        if (!response.ok) {
          const message = response.error?.message || tr(uiLang, '邮件优化失败，请稍后重试', 'Email optimization failed. Please try again later.')
          setError({ request, message, error: response.error || { message } })
          if (!mobile) showToast(message, 'error')
          return
        }

        const result = response.result
        const item = {
          id: createId(),
          kind: 'email',
          emailMode: result.emailMode || modeId,
          sourceLang: source,
          targetLang: target,
          provider,
          providerName: result.providerName || providerName,
          model: result.model || model,
          sourceText: value,
          targetText: result.optimizedText || '',
          mode: 'email',
          segments: result.segments,
          ms: result.ms,
          tokens: result.tokens || null,
          truncated: Boolean(result.truncated),
          finishes: Array.isArray(result.finishes) ? result.finishes : [],
          createdAt: Date.now(),
        }
        setHistory((previous) => [item, ...previous].slice(0, MAX_HISTORY))
        setActiveId(item.id)
        showToast(tr(uiLang, '优化结果已生成', 'Optimized email ready'), 'success')
      } catch {
        if (generationRef.current !== job) return
        const message = tr(uiLang, '优化时发生客户端错误，请稍后重试', 'A client error occurred during optimization. Please try again.')
        setError({
          request,
          message,
          error: {
            code: 'CLIENT_ERROR',
            message,
            hint: tr(uiLang, '请重试；如果问题持续，请重启应用。', 'Try again. If the problem persists, restart the app.'),
          },
        })
        if (!mobile) showToast(message, 'error')
      } finally {
        finishGeneration(job)
      }
    },
    [activeSelection.model, activeSelection.provider, beginGeneration, finishGeneration, invokeGeneration, mobile, prefs, settings, showToast, uiLang],
  )

  const runMessageReply = useCallback(
    async (text, providerId, modelId, sourceInput, targetInput) => {
      const value = String(text || '').trim()
      if (!value || generationRef.current) return
      if (value.length > MAX_INPUT_CHARS) {
        showToast(
          tr(
            uiLang,
            `单次最多支持 ${MAX_INPUT_CHARS.toLocaleString('en-US')} 个字符，请删减后再回复`,
            `Up to ${MAX_INPUT_CHARS.toLocaleString('en-US')} characters per request. Shorten the text before generating a reply.`,
          ),
          'error',
        )
        return
      }
      if (settings === null) {
        showToast(tr(uiLang, '设置正在加载，请稍候', 'Settings are still loading. Please wait.'), 'info')
        return
      }

      const provider = providerId || activeSelection.provider
      const model = modelId || activeSelection.model
      if (!isAiProvider(provider)) {
        showToast(
          tr(uiLang, '消息回复需要 AI 模型，请先在顶部选择 AI 模型', 'Message replies require an AI model. Choose an AI model at the top first.'),
          'error',
        )
        return
      }
      const providerName = providerDisplayName(PROVIDER_BY_ID[provider], uiLang) || provider
      const currentPair = pairFor(prefs, 'message')
      const source = LANGUAGE_BY_CODE[sourceInput] ? sourceInput : currentPair.sourceLang
      const target = LANGUAGE_BY_CODE[targetInput] ? targetInput : currentPair.targetLang
      const request = {
        kind: 'message',
        text: value,
        sourceLang: source,
        targetLang: target,
        provider,
        model,
        providerName,
        startedAt: Date.now(),
      }

      const job = beginGeneration(request)

      try {
        const response = await invokeGeneration(job, 'messageReply', {
          locale: uiLang,
          text: value,
          targetLanguage: target,
          provider,
          model,
        })

        if (generationRef.current !== job) return

        if (!response.ok) {
          const message = response.error?.message || tr(uiLang, '消息回复失败，请稍后重试', 'Message reply failed. Please try again later.')
          setError({ request, message, error: response.error || { message } })
          if (!mobile) showToast(message, 'error')
          return
        }

        const result = response.result
        const item = {
          id: createId(),
          kind: 'message',
          sourceLang: source,
          targetLang: target,
          provider,
          providerName: result.providerName || providerName,
          model: result.model || model,
          sourceText: value,
          targetText: result.replyText || '',
          mode: 'message',
          segments: result.segments,
          ms: result.ms,
          tokens: result.tokens || null,
          truncated: Boolean(result.truncated),
          finishes: Array.isArray(result.finishes) ? result.finishes : [],
          createdAt: Date.now(),
        }
        setHistory((previous) => [item, ...previous].slice(0, MAX_HISTORY))
        setActiveId(item.id)
        showToast(tr(uiLang, '消息已生成', 'Message ready'), 'success')
      } catch {
        if (generationRef.current !== job) return
        const message = tr(uiLang, '生成消息时发生客户端错误，请稍后重试', 'A client error occurred while generating the message. Please try again.')
        setError({
          request,
          message,
          error: {
            code: 'CLIENT_ERROR',
            message,
            hint: tr(uiLang, '请重试；如果问题持续，请重启应用。', 'Try again. If the problem persists, restart the app.'),
          },
        })
        if (!mobile) showToast(message, 'error')
      } finally {
        finishGeneration(job)
      }
    },
    [activeSelection.model, activeSelection.provider, beginGeneration, finishGeneration, invokeGeneration, mobile, prefs, settings, showToast, uiLang],
  )

  const handleGenerate = useCallback(() => {
    if (isEmail) {
      runEmailOptimize(
        draft,
        emailMode,
        activeSelection.provider,
        activeSelection.model,
        sourceLang,
        targetLang,
      )
      return
    }
    if (isMessage) {
      runMessageReply(
        draft,
        activeSelection.provider,
        activeSelection.model,
        sourceLang,
        targetLang,
      )
      return
    }
    runTranslation(
      draft,
      sourceLang,
      targetLang,
      activeSelection.provider,
      activeSelection.model,
    )
  }, [
    activeSelection.model,
    activeSelection.provider,
    draft,
    emailMode,
    isEmail,
    isMessage,
    runEmailOptimize,
    runMessageReply,
    runTranslation,
    sourceLang,
    targetLang,
  ])

  const handleRetry = useCallback(() => {
    if (!error || busy) return
    const request = error.request
    if (request.kind === 'email') {
      runEmailOptimize(
        request.text,
        request.emailMode,
        request.provider,
        request.model,
        request.sourceLang,
        request.targetLang,
      )
      return
    }
    if (request.kind === 'message') {
      runMessageReply(
        request.text,
        request.provider,
        request.model,
        request.sourceLang,
        request.targetLang,
      )
      return
    }
    runTranslation(request.text, request.sourceLang, request.targetLang, request.provider, request.model)
  }, [busy, error, runEmailOptimize, runMessageReply, runTranslation])

  const handleNew = useCallback(() => {
    if (busy) return
    setActiveId(null)
    setSwapPreview(null)
    setError(null)
    setDraft('')
    if (mobile) {
      workspaceRef.current?.scrollTo({ top: 0 })
      inputRef.current?.focus()
    } else {
      window.setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [busy, mobile])

  const rememberMobileSession = useCallback(() => {
    mobileSessions.current[workspace] = { draft, activeId, swapPreview, error }
  }, [workspace, draft, activeId, swapPreview, error])

  useEffect(() => {
    if (!mobile) return
    rememberMobileSession()
    saveMobileSessions(mobileSessions.current)
  }, [mobile, rememberMobileSession])

  const handleClearDraft = useCallback(() => {
    if (busy) return
    setDraft('')
    inputRef.current?.focus()
  }, [busy])

  const handleSelect = useCallback(
    (id) => {
      if (busy) return
      const item = history.find((entry) => entry.id === id)
      if (!item) return
      const itemKind = kindOf(item)
      if (mobile && itemKind !== workspace) rememberMobileSession()
      setActiveId(id)
      setSwapPreview(null)
      setError(null)
      setDraft(item.sourceText)
      setPrefs((previous) => {
        const previousPair = pairFor(previous, itemKind)
        const nextPair = {
          sourceLang: LANGUAGE_BY_CODE[item.sourceLang] ? item.sourceLang : previousPair.sourceLang,
          targetLang: LANGUAGE_BY_CODE[item.targetLang] ? item.targetLang : previousPair.targetLang,
        }
        return {
          ...previous,
          workspace: itemKind,
          emailMode:
            itemKind === 'email' && EMAIL_MODE_BY_ID[item.emailMode] ? item.emailMode : previous.emailMode,
          workspaceLangs: {
            ...(previous.workspaceLangs || {}),
            [itemKind]: nextPair,
          },
        }
      })
      if (!mobile) window.requestAnimationFrame(() => inputRef.current?.focus())
    },
    [busy, history, mobile, rememberMobileSession, workspace],
  )

  const handleWorkspace = useCallback(
    (next) => {
      if (busy) return
      const target = WORKSPACES.includes(next) ? next : 'translate'
      if (target === workspace) return
      setPrefs((previous) => ({ ...previous, workspace: target }))
      if (mobile) rememberMobileSession()
      const saved = mobile ? mobileSessions.current[target] : null
      setDraft(saved?.draft || '')
      setActiveId(saved?.activeId || null)
      setSwapPreview(saved?.swapPreview || null)
      setError(saved?.error || null)
      if (mobile) {
        skipResultScroll.current = true
        workspaceRef.current?.scrollTo({ top: 0, behavior: 'instant' })
      }
      else window.setTimeout(() => inputRef.current?.focus(), 0)
    },
    [busy, mobile, rememberMobileSession, workspace],
  )

  const handleDelete = useCallback(
    (id) => {
      if (busy) return
      setHistory((previous) => previous.filter((item) => item.id !== id))
      setActiveId((current) => (current === id ? null : current))
      setSwapPreview((current) => (current?.id === id ? null : current))
    },
    [busy],
  )

  const clearLabel = confirmClear === 'email' ? tr(uiLang, '邮件', 'email')
    : confirmClear === 'message' ? tr(uiLang, '消息', 'message') : tr(uiLang, '翻译', 'translation')

  const handleClearHistory = useCallback(() => {
    if (busy || !confirmClear) return
    setHistory((previous) => previous.filter((item) => kindOf(item) !== confirmClear))
    if (confirmClear === workspace) {
      setActiveId(null)
      setSwapPreview(null)
    } else if (mobileSessions.current[confirmClear]) {
      mobileSessions.current[confirmClear].activeId = null
      mobileSessions.current[confirmClear].swapPreview = null
      saveMobileSessions(mobileSessions.current)
    }
    setConfirmClear(null)
    showToast(
      tr(uiLang, `${clearLabel}历史记录已清空`, `${clearLabel[0].toUpperCase()}${clearLabel.slice(1)} history cleared.`),
      'success',
    )
  }, [busy, clearLabel, confirmClear, showToast, uiLang, workspace])

  const restoreHistoryItem = (item) => {
    setHistory((previous) => previous.some((entry) => entry.id === item.id)
      ? previous : [item, ...previous].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_HISTORY))
  }

  const requestMobileNew = () => {
    if (hasUnprocessedInput(draft, activeItem?.sourceText, error?.request?.text)) setMobileDiscard({ kind: 'new' })
    else handleNew()
  }

  const requestMobileHistory = (item) => {
    const itemKind = kindOf(item)
    const session = itemKind === workspace ? { draft, activeId, error } : mobileSessions.current[itemKind]
    const previous = history.find((entry) => entry.id === session?.activeId)
    if (hasUnprocessedInput(session?.draft, previous?.sourceText, session?.error?.request?.text)) {
      setMobileDiscard({ kind: 'history', id: item.id })
    } else {
      handleSelect(item.id)
    }
  }

  const updateCurrentPair = useCallback(
    (updater) => {
      setPrefs((previous) => {
        const current = pairFor(previous, workspace)
        return {
          ...previous,
          workspaceLangs: {
            ...(previous.workspaceLangs || {}),
            [workspace]: updater(current),
          },
        }
      })
    },
    [workspace],
  )

  const handleChangeSource = useCallback(
    (code) => {
      updateCurrentPair((current) =>
        !isAiWorkspace && code === current.targetLang
          ? { sourceLang: code, targetLang: current.sourceLang }
          : { sourceLang: code, targetLang: current.targetLang },
      )
    },
    [isAiWorkspace, updateCurrentPair],
  )

  const handleChangeTarget = useCallback(
    (code) => {
      updateCurrentPair((current) =>
        !isAiWorkspace && code === current.sourceLang
          ? { targetLang: code, sourceLang: current.targetLang }
          : { sourceLang: current.sourceLang, targetLang: code },
      )
    },
    [isAiWorkspace, updateCurrentPair],
  )

  const handleSwap = useCallback(() => {
    if (busy) return
    updateCurrentPair((current) => ({
      sourceLang: current.targetLang,
      targetLang: current.sourceLang,
    }))
    if (view === 'result' && activeItem) {
      const rightText = swapPreview?.id === activeItem.id ? swapPreview.targetText : activeItem.targetText
      setDraft(rightText)
      setSwapPreview({ id: activeItem.id, targetText: draft })
    }
  }, [activeItem, busy, draft, swapPreview, updateCurrentPair, view])

  const handleModelSelect = useCallback(
    async (selection) => {
      if (busy) return
      try {
        const response = await window.desktop.settings.setActive({ ...selection, locale: uiLang })
        if (response.ok) setSettings(response.settings)
        else showToast(response.error?.message || tr(uiLang, '切换模型失败', 'Failed to switch model'), 'error')
      } catch {
        showToast(tr(uiLang, '切换模型失败，请稍后重试', 'Failed to switch model. Please try again.'), 'error')
      }
    },
    [busy, showToast, uiLang],
  )

  const handleSelectTone = useCallback((nextTone) => {
    setThemeChoice('light')
    setPrefs((previous) => ({ ...previous, tone: nextTone }))
  }, [])

  const handleSelectDark = useCallback(() => {
    setThemeChoice('dark')
  }, [])

  const handleInterfaceLanguage = useCallback((next) => {
    if (busy || uiLang === next) return
    setPrefs((previous) => ({
      ...previous,
      uiLanguage: next,
      workspaceLangs: mobile ? previous.workspaceLangs : defaultWorkspaceLangs(next),
    }))
    setError(null)
    if (!mobile) setSettingsOpen(false)
  }, [busy, mobile, uiLang])

  const handleCopyError = useCallback(
    (errorObject) => {
      copyToClipboard(formatErrorText(errorObject, uiLang), tr(uiLang, '错误信息', 'Error details'))
    },
    [copyToClipboard, uiLang],
  )

  const sourceCopyLabel = isEmail
    ? tr(uiLang, '邮件原文', 'Email')
    : isMessage
      ? tr(uiLang, '客户消息', 'Customer message')
      : tr(uiLang, '原文', 'Source text')
  const resultCopyLabel = isEmail
    ? tr(uiLang, '优化结果', 'Optimized email')
    : isMessage
      ? tr(uiLang, '消息', 'Message')
      : tr(uiLang, '译文', 'Translation')
  const newLabel = isEmail ? tr(uiLang, '新建邮件', 'New email')
    : isMessage ? tr(uiLang, '新建消息', 'New message') : tr(uiLang, '新建翻译', 'New translation')
  const sourceLanguageMenu = (
    <LanguageMenu value={sourceLang} onChange={handleChangeSource}
      label={tr(uiLang, '输入语言', 'Input language')} disabled={busy}
      testId="source-language" uiLang={uiLang} />
  )
  const targetLanguageMenu = (
    <LanguageMenu value={targetLang} onChange={handleChangeTarget}
      label={tr(uiLang, '输出语言', 'Output language')} disabled={busy}
      testId="target-language" uiLang={uiLang} />
  )
  const swapButton = (
    <button type="button" className={mobile ? 'mobile-language-swap' : 'swap-float'} onClick={handleSwap}
      disabled={busy} aria-label={tr(uiLang, '交换输入语言和输出语言', 'Swap input and output languages')}
      data-testid="swap-languages">
      <Icon name="swap" size={mobile ? 21 : 15} strokeWidth={1.65} />
    </button>
  )

  return (
    <div ref={appRef} className={`app${mobile ? ' app-mobile' : ''}${maximized ? ' is-maximized' : ''}`}>
      {mobile ? (
        <MobileHeader uiLang={uiLang} onHistory={() => historyDialogRef.current.showModal()} onSettings={openSettings} />
      ) : <TitleBar
        maximized={maximized}
        settings={settings}
        selection={activeSelection}
        automaticModel={automaticModel}
        onSelectModel={handleModelSelect}
        modelDisabled={busy || settings === null}
        aiOnly={isAiWorkspace}
        theme={theme}
        tone={prefs.tone}
        onSelectTone={handleSelectTone}
        onSelectDark={handleSelectDark}
        uiLang={uiLang}
        onToggleLanguage={() => handleInterfaceLanguage(uiLang === 'en' ? 'zh' : 'en')}
        onOpenSettings={openSettings}
        version={version}
      />}

      <div className="app-body">
        {!mobile && <Sidebar
          history={workspaceHistory}
          activeId={activeId}
          busy={busy}
          onNew={handleNew}
          onSelect={handleSelect}
          onDelete={handleDelete}
          onClearRequest={() => !busy && setConfirmClear(workspace)}
          workspace={workspace}
          onWorkspaceChange={handleWorkspace}
          uiLang={uiLang}
        />}

        <main className="workspace" ref={workspaceRef}>
          <div className="workspace-grid">
            {mobile && (
              <>
                <div className="mobile-workspace-actions">
                  <ModelMenu settings={settings} selection={activeSelection} onSelect={handleModelSelect}
                    disabled={busy || settings === null} aiOnly={isAiWorkspace} automaticModel={automaticModel}
                    mobile uiLang={uiLang} />
                  <button type="button" className="mobile-new" disabled={busy}
                    onClick={requestMobileNew} data-testid="new-translation">
                    <Icon name="plus" size={20} />
                    <span>{newLabel}</span>
                  </button>
                </div>
                <div className="mobile-language-row">
                  <div className="mobile-language-field">
                    {sourceLanguageMenu}
                  </div>
                  {swapButton}
                  <div className="mobile-language-field">
                    {targetLanguageMenu}
                  </div>
                </div>
              </>
            )}
            <Composer
              key={mobile ? workspace : undefined}
              mobile={mobile}
              draft={draft}
              onChangeDraft={setDraft}
              onGenerate={handleGenerate}
              onCopy={() => copyToClipboard(draft, sourceCopyLabel)}
              onClear={handleClearDraft}
              busy={busy}
              isEmail={isEmail}
              isMessage={isMessage}
              inputRef={inputRef}
              uiLang={uiLang}
              inputTabs={mobile ? null : sourceLanguageMenu}
              emailModeMenu={
                isEmail ? (
                  <EmailModePicker
                    value={emailMode}
                    onChange={(nextMode) => setPrefs((previous) => ({ ...previous, emailMode: nextMode }))}
                    disabled={busy}
                    uiLang={uiLang}
                  />
                ) : null
              }
            />
            {(!mobile || view !== 'empty') && <ResultPanel
              mobile={mobile}
              view={view}
              item={resultItem}
              pending={pending}
              error={error}
              elapsed={elapsed}
              isEmail={isEmail}
              isMessage={isMessage}
              uiLang={uiLang}
              outputTabs={mobile ? null : targetLanguageMenu}
              onCopy={(text) => copyToClipboard(text, resultCopyLabel)}
              onCopyError={handleCopyError}
              onRetry={handleRetry}
              onCancel={handleCancelGeneration}
              onOpenSettings={openSettings}
            />}
            {!mobile && swapButton}
          </div>
        </main>
      </div>

      {mobile && <>
        <MobileTabs workspace={workspace} onChange={handleWorkspace} busy={busy} uiLang={uiLang} />
        <MobileHistory key={workspace} dialogRef={historyDialogRef} items={history} workspace={workspace} busy={busy}
          onSelect={requestMobileHistory} onDelete={handleDelete} onRestore={restoreHistoryItem}
          onClear={setConfirmClear} uiLang={uiLang} />
      </>}

      {settingsOpen && settings ? (
        <SettingsDialog
          mobile={mobile}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={(nextSettings) => setSettings(nextSettings)}
          showToast={showToast}
          uiLang={uiLang}
          theme={theme}
          tone={prefs.tone}
          followSystem={themeChoice === null}
          onFollowSystem={() => setThemeChoice(null)}
          onSelectTone={handleSelectTone}
          onSelectDark={handleSelectDark}
          onSelectLanguage={handleInterfaceLanguage}
        />
      ) : null}

      {mobileDiscard && (
        <ConfirmDialog
          mobile
          title={tr(uiLang, '替换尚未生成结果的文字？', 'Replace text without a result?')}
          description={tr(uiLang, '继续会替换当前输入。已生成的历史记录会保留。', 'Continuing will replace the current input. Existing history is kept.')}
          confirmLabel={tr(uiLang, '替换输入', 'Replace input')}
          cancelLabel={tr(uiLang, '继续编辑', 'Keep editing')}
          danger
          onConfirm={() => {
            setMobileDiscard(null)
            if (mobileDiscard.kind === 'new') handleNew()
            else handleSelect(mobileDiscard.id)
          }}
          onCancel={() => setMobileDiscard(null)}
          uiLang={uiLang}
        />
      )}

      {confirmClear ? (
        <ConfirmDialog
          mobile={mobile}
          title={tr(uiLang, `清空${clearLabel}历史记录？`, `Clear ${clearLabel} history?`)}
          description={mobile ? tr(uiLang,
            `将删除「${clearLabel}」分类中的所有记录，操作无法撤销。`,
            `This will permanently delete the history in ${clearLabel}.`,
          ) : tr(
            uiLang,
            `此设备上的${clearLabel}记录将全部删除，此操作无法撤销。`,
            `All saved ${clearLabel} history will be deleted from this device. This cannot be undone.`,
          )}
          confirmLabel={tr(uiLang, '清空记录', 'Clear history')}
          cancelLabel={tr(uiLang, '取消', 'Cancel')}
          danger
          onConfirm={handleClearHistory}
          onCancel={() => setConfirmClear(null)}
          uiLang={uiLang}
        />
      ) : null}

      <Toast toast={mobile && view === 'error' && toast?.tone !== 'copied' ? null : toast}
        onDismiss={() => setToast(null)} uiLang={uiLang} mobile={mobile} />
    </div>
  )
}
