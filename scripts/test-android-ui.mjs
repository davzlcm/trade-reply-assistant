import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const frontend = await createServer({ server: { host: '127.0.0.1', port: 0 } })
let browser
try {
  await frontend.listen()
  const url = frontend.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
  const page = await browser.newPage({
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36',
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  await page.addInitScript(() => {
    const glm = { provider: 'glm', model: 'glm-4.7' }
    const settings = { activeSelection: glm, automaticModel: true, providers: {
      deepl: { hasApiKey: true, models: [] },
      glm: { hasApiKey: true, models: [glm.model] },
      deepseek: { hasApiKey: true, models: ['deepseek-v4-pro', 'deepseek-flash'] },
    } }
    const deferredGeneration = new Map()
    const cancelledGeneration = new Set()
    window.testGeneration = { deferredGeneration, cancelledGeneration }
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'settings_get') return { ok: true, settings: structuredClone(settings) }
        if (command === 'settings_set_active') {
          const { provider, model, automatic } = args.payload
          settings.automaticModel = automatic === true
          if (!automatic) settings.activeSelection = { provider, model }
          return { ok: true, settings: structuredClone(settings) }
        }
        if (command === 'generation_prepare') return true
        if (command === 'generation_cancel') {
          cancelledGeneration.add(args.requestId)
          return true
        }
        if (args?.payload?.text?.startsWith('Deferred ')) {
          return new Promise((resolve) => {
            deferredGeneration.set(args.payload.text, { resolve, id: args.payload.requestId })
          })
        }
        if (command === 'app_version') return '3.3.0'
        if (command === 'app_set_language') return true
        if (command === 'clipboard_write') return Boolean(args.text)
        if (command === 'settings_save') {
          for (const [id, value] of Object.entries(args.payload.providers)) {
            settings.providers[id] = { baseUrl: value.baseUrl, models: value.models, region: value.region,
              hasApiKey: !value.clearKey && Boolean(value.apiKey || settings.providers[id]?.hasApiKey) }
          }
          return { ok: true, settings: structuredClone(settings) }
        }
        if (command === 'settings_test') return args.payload.model === 'anthropic/test-model'
          ? { ok: false, error: { message: '测试模型不可用' } }
          : { ok: true, result: { ms: 12, reply: 'OK' } }
        if (command === 'settings_list_models') {
          const models = args.payload.providerId === 'openrouter' ? [
            { id: 'z-ai/glm-4.7', name: 'Z.ai: GLM 4.7', ownedBy: 'openrouter', contextLength: 200000 },
            { id: 'openai/gpt-5', name: 'OpenAI: GPT-5', ownedBy: 'openrouter', contextLength: 400000 },
            ...Array.from({ length: 35 }, (_, n) => ({ id: `example/test-${n}`, name: `Test ${n}` })),
          ] : [{ id: 'glm-4.7', name: 'GLM 4.7', contextLength: 200000 }]
          return { ok: true, models }
        }
        if (command === 'translate_run') return { ok: true, result: { translation: 'Translation result' } }
        if (command === 'email_optimize_run') return args.payload.text === 'Temporary test failure'
          ? { ok: false, error: { code: 'INCOMPLETE_RESULT', message: 'Test incomplete response' } }
          : { ok: true, result: { optimizedText: 'Email result' } }
        if (command === 'message_reply_run') return { ok: true, result: { replyText: 'Reply result' } }
        throw new Error(`Unexpected Android command: ${command}`)
      },
    }
  })
  await page.goto(url)
  assert.equal(await page.getByTestId('window-close').count(), 0)
  assert.equal(await page.locator('.mobile-header img').count(), 0)
  assert.equal(await page.getByTestId('mobile-paste').count(), 0)
  assert.match(await page.locator('meta[name="viewport"]').getAttribute('content'), /maximum-scale=1, user-scalable=no/)
  assert.equal(await page.getByTestId('swap-languages').evaluate((button) => getComputedStyle(button).backgroundColor), 'rgba(0, 0, 0, 0)')
  const editor = page.getByTestId('composer-input')
  const modelTrigger = page.getByTestId('model-switcher')
  await modelTrigger.getByText('DeepL', { exact: true }).waitFor()
  const editorHeight = (await editor.boundingBox()).height
  const editorTop = (await editor.boundingBox()).y
  const panelHeight = (await page.locator('.composer-panel').boundingBox()).height
  for (const workspace of ['email', 'message', 'translate']) {
    await page.getByTestId(`workspace-${workspace}`).click()
    assert.equal((await editor.boundingBox()).height, editorHeight)
    assert.equal((await editor.boundingBox()).y, editorTop)
    assert.equal((await page.locator('.composer-panel').boundingBox()).height, panelHeight)
    assert.equal(await page.getByTestId('mobile-send').locator('svg').count(), 0)
    if (workspace === 'email') {
      await modelTrigger.getByText('deepseek-flash', { exact: true }).waitFor()
      await modelTrigger.click()
      assert.equal(await page.getByTestId('model-automatic').getAttribute('aria-selected'), 'true')
      await page.locator('[data-testid="model-option"][data-provider="glm"]').click()
      await modelTrigger.getByText('glm-4.7', { exact: true }).waitFor()
      await page.getByTestId('workspace-message').click()
      await modelTrigger.getByText('glm-4.7', { exact: true }).waitFor()
      await page.getByTestId('workspace-email').click()
      await modelTrigger.click()
      await page.getByTestId('model-automatic').click()
      await modelTrigger.getByText('deepseek-flash', { exact: true }).waitFor()
      const mode = page.getByTestId('email-mode-trigger')
      assert.equal(await mode.locator('svg').count(), 0)
      const menu = page.getByTestId('email-mode-menu')
      assert.ok((await mode.boundingBox()).y >= editorTop + editorHeight)
      await mode.click()
      await menu.waitFor({ state: 'visible' })
      assert.equal(await menu.locator('button[aria-pressed]').count(), 4)
      await page.getByTestId('email-mode-concise').click()
      await menu.waitFor({ state: 'hidden' })
      assert.equal(await mode.innerText(), '更简洁')
      assert.equal((await editor.boundingBox()).y, editorTop)
    }
  }
  await editor.focus()
  await page.setViewportSize({ width: 360, height: 420 })
  assert.equal((await editor.boundingBox()).height, editorHeight, 'the editor stays the same height when the keyboard reduces the viewport')
  await page.setViewportSize({ width: 360, height: 780 })
  await editor.fill('客户需要报价')
  assert.equal(await page.getByTestId('char-count').innerText(), '6')
  await editor.fill('译'.repeat(12001))
  assert.match(await page.getByRole('alert').innerText(), /超出 1 字/)
  assert.equal(await page.getByTestId('mobile-send').isDisabled(), true)
  await editor.fill('客户需要报价')
  await editor.press('End')
  await editor.press('Enter')
  assert.match(await editor.inputValue(), /\n/)
  assert.equal(await page.getByTestId('result-text').count(), 0)
  await page.getByTestId('workspace-email').click()
  await editor.fill('未发送的邮件')
  await page.getByTestId('workspace-translate').click()
  assert.match(await editor.inputValue(), /客户需要报价/)
  await page.getByTestId('workspace-email').click()
  assert.equal(await editor.inputValue(), '未发送的邮件')
  await page.getByTestId('new-translation').click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  assert.equal(await editor.inputValue(), '未发送的邮件')
  await page.getByTestId('new-translation').click()
  await page.getByRole('button', { name: '替换输入' }).click()
  assert.equal(await editor.inputValue(), '')
  await editor.fill('Temporary test failure')
  await page.getByTestId('mobile-send').click()
  await page.getByTestId('result-error').waitFor()
  await page.getByTestId('new-translation').click()
  assert.equal(await editor.inputValue(), '')

  for (const [workspace, expected] of [
    ['translate', 'Translation result'],
    ['email', 'Email result'],
    ['message', 'Reply result'],
  ]) {
    await page.getByTestId(`workspace-${workspace}`).click()
    await editor.fill('客户需要报价 \n')
    await page.getByTestId('mobile-send').click()
    const result = page.getByTestId('result-text')
    await result.waitFor()
    assert.equal(await result.innerText(), expected)
    assert.equal(await page.getByTestId('result-footer').count(), 0)
    assert.equal(await page.locator('.toast').count(), 0)
    assert.equal(await editor.evaluate((input) => getComputedStyle(input).fontSize),
      await result.evaluate((text) => getComputedStyle(text).fontSize))
    const [editorBox, resultBox] = await Promise.all([editor.boundingBox(), result.boundingBox()])
    assert.ok(resultBox.y >= editorBox.y + editorBox.height, 'the result follows the editor vertically')
    if (workspace === 'email') {
      await page.getByTestId('new-translation').click()
      assert.equal(await editor.inputValue(), '', 'a generated email with trailing whitespace can be cleared directly')
    }
  }

  await page.setViewportSize({ width: 360, height: 430 })
  for (const workspace of ['translate', 'email', 'message']) {
    await page.getByTestId(`workspace-${workspace}`).click()
    assert.equal(await page.locator('.workspace').evaluate((element) => element.scrollTop), 0)
    assert.equal((await editor.boundingBox()).y, editorTop)
  }
  await page.setViewportSize({ width: 360, height: 780 })
  await page.getByTestId('open-mobile-history').click()
  await page.getByTestId('history-list').waitFor({ state: 'visible' })
  const historyItem = page.getByTestId('history-item')
  const historySearch = page.getByTestId('mobile-history-search')
  const clearHistory = page.getByTestId('mobile-history-clear')
  assert.equal(await historyItem.count(), 1)
  assert.equal(await historyItem.getAttribute('data-kind'), 'message')
  assert.equal(await page.getByTestId('mobile-history-filter-all').count(), 0)
  assert.equal(await page.locator('.mobile-history time, .mobile-history-delete').count(), 0)
  await page.getByTestId('mobile-history-filter-email').click()
  await historySearch.fill('Reply result')
  assert.equal(await historySearch.evaluate((input) => getComputedStyle(input).outlineStyle), 'none')
  assert.equal(await historyItem.count(), 0)
  await historySearch.fill('')
  const cdp = await page.context().newCDPSession(page)
  const swipe = async (distanceX, distanceY, cancel = false) => {
    const row = await historyItem.locator('strong').boundingBox()
    const x = Math.round(row.x + row.width * .83)
    const y = Math.round(row.y + row.height / 2)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let step = 1; step <= 5; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
        { x: x + distanceX * step / 5, y: y + distanceY * step / 5 },
      ] })
    }
    if (cancel) {
      await page.waitForFunction((distance) => {
        const row = document.querySelector('[data-testid="history-item"]')?.parentElement
        return row?.classList.contains('is-swiping')
          && Math.abs(parseFloat(row.style.getPropertyValue('--history-offset')) - distance) < 2
      }, distanceX)
      assert.equal(await page.locator('.mobile-history-swipe-label').innerText(), '删除')
    }
    await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] })
  }
  await swipe(-12, 65)
  assert.equal(await historyItem.count(), 1)
  await swipe(-110, 0, true)
  assert.equal(await historyItem.count(), 1)
  await swipe(-52, -14)
  assert.equal(await historyItem.count(), 1)
  const waitForHistoryRest = () => page.waitForFunction(() => {
    const row = document.querySelector('[data-testid="history-item"]')
    return row && new DOMMatrixReadOnly(getComputedStyle(row).transform).m41 === 0
  })
  await waitForHistoryRest()
  await swipe(-152, 0)
  await historyItem.waitFor({ state: 'detached' })
  assert.equal(await clearHistory.count(), 0)
  await page.getByRole('button', { name: '撤销' }).click()
  await historyItem.waitFor()
  await waitForHistoryRest()
  await clearHistory.click()
  await page.getByRole('heading', { name: '清空邮件历史记录？' }).waitFor()
  assert.match(await page.locator('.mobile-confirm-dialog p').innerText(), /「邮件」分类/)
  await page.getByRole('button', { name: '清空记录' }).click()
  await historyItem.waitFor({ state: 'detached' })
  await page.getByTestId('mobile-history-filter-translate').click()
  assert.equal(await historyItem.count(), 1)
  await page.getByTestId('mobile-history-filter-message').click()
  await historySearch.fill('Reply result')
  await historyItem.click()
  assert.equal(await page.getByTestId('result-text').innerText(), 'Reply result')
  for (const button of ['copy-source', 'copy-result']) {
    await page.getByTestId(button).click()
    await page.getByText('已复制到剪贴板', { exact: true }).waitFor()
  }

  await page.getByTestId('open-settings').click()
  const settings = page.getByTestId('settings-dialog')
  await settings.waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('provider-api-key').count(), 0)
  await page.getByTestId('settings-tab-glm').click()
  await page.getByTestId('provider-api-key').waitFor()
  assert.equal(await settings.locator('h2').innerText(), 'GLM')
  assert.equal(await page.getByTestId('settings-tab-glm').count(), 0)
  await page.getByTestId('provider-test-button').click()
  await page.getByTestId('settings-result').getByText(/连接成功/).waitFor()
  await page.getByTestId('provider-models-fetch').click()
  const catalog = page.getByTestId('mobile-model-catalog')
  const available = page.getByTestId('provider-model-option')
  await available.waitFor()
  assert.equal(await page.getByTestId('provider-api-key').count(), 0)
  assert.equal(await available.innerText(), 'GLM 4.7')
  assert.equal(await available.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  assert.equal(await settings.locator('h2').innerText(), 'GLM')
  assert.match(await settings.locator('.mobile-saved-model').innerText(), /GLM 4.7/)

  for (const width of [320, 360, 430]) {
    await page.setViewportSize({ width, height: 780 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `no page overflow at ${width}px`)
    const form = await page.getByTestId('provider-api-key').boundingBox()
    assert.ok(form.x >= 0 && form.x + form.width <= width, `settings fit within ${width}px`)
    const pageBounds = await settings.boundingBox()
    assert.ok(pageBounds.x === 0 && Math.abs(pageBounds.width - width) <= 1, 'provider opens full-screen')
  }
  await page.setViewportSize({ width: 320, height: 640 })
  for (const scale of [.85, 1.6]) {
    const overflows = await settings.locator('.provider-panel').evaluate((panel, factor) => {
      const controls = [...panel.querySelectorAll('button, input, label, h3, .mobile-model-name span')]
      const sizes = controls.map((element) => parseFloat(getComputedStyle(element).fontSize))
      const previous = controls.map((element) => element.style.fontSize)
      controls.forEach((element, index) => { element.style.fontSize = `${sizes[index] * factor}px` })
      const edge = panel.getBoundingClientRect().left + panel.clientWidth
      const overflow = panel.scrollWidth > panel.clientWidth
        ? [...panel.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().right > edge)
          .map((element) => element.className || element.id || element.tagName).join(', ') || 'overflowing text'
        : ''
      controls.forEach((element, index) => { element.style.fontSize = previous[index] })
      return overflow
    }, scale)
    assert.equal(overflows, '', `provider controls wrap at ${scale * 100}% font size`)
  }
  await page.setViewportSize({ width: 430, height: 780 })
  await page.keyboard.press('Escape')
  await page.getByTestId('settings-tab-openrouter').click()
  await page.getByTestId('provider-models-fetch').click()
  await catalog.getByText('z-ai/glm-4.7', { exact: true }).waitFor()
  const widthBeforeScroll = await catalog.evaluate((panel) => panel.clientWidth)
  await catalog.evaluate((panel) => { panel.scrollTop = 260 })
  const thumb = settings.locator('.mobile-scroll-thumb.is-visible')
  await thumb.waitFor()
  assert.equal(await catalog.evaluate((panel) => panel.clientWidth), widthBeforeScroll)
  assert.equal((await thumb.boundingBox()).height, 68)
  await thumb.waitFor({ state: 'detached' })
  await page.getByTestId('provider-model-search').fill('z-ai/')
  assert.equal(await available.count(), 1)
  assert.equal(await available.innerText(), 'z-ai/glm-4.7')
  assert.equal(await catalog.getByTestId('model-hosts').count(), 0)
  await available.click()
  assert.equal(await available.getAttribute('aria-pressed'), 'true')
  await page.getByTestId('settings-close').click()
  assert.equal(await settings.locator('.mobile-saved-model').innerText(), 'z-ai/glm-4.7')
  await page.getByTestId('provider-model-add-input').fill('anthropic/test-model')
  await page.getByTestId('mobile-model-add').click()
  assert.equal(await page.getByTestId('provider-model-remove').count(), 2)
  await page.getByTestId('provider-test-button').click()
  const summary = page.getByTestId('settings-result')
  await summary.getByText('1/2 项连接成功', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('settings-result-check').count(), 2)
  await summary.getByText('查看原因', { exact: true }).click()
  await summary.getByText('测试模型不可用', { exact: true }).waitFor()
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-appearance').click()
  const appearance = page.getByTestId('mobile-appearance-page')
  await appearance.waitFor()
  await page.getByTestId('appearance-option-system').click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  const colors = new Set()
  for (const id of ['moon', 'warm', 'sage', 'mist', 'dark']) {
    const choice = page.getByTestId(`appearance-option-${id}`)
    await choice.click()
    assert.equal(await choice.getAttribute('aria-pressed'), 'true')
    await page.waitForFunction((name) => name === 'dark'
      ? document.documentElement.dataset.theme === 'dark'
      : document.documentElement.dataset.tone === name && document.documentElement.dataset.theme === 'light', id)
    colors.add(await appearance.evaluate((element) => getComputedStyle(element).getPropertyValue('--phone-paper')))
  }
  assert.equal(colors.size, 5)
  const dark = await appearance.evaluate((element) => {
    const theme = getComputedStyle(element)
    return ['--phone-paper', '--phone-result', '--phone-ink'].map((key) => theme.getPropertyValue(key).trim())
  })
  assert.deepEqual(dark, ['#101010', '#2b2b2b', '#f5f5f5'])
  await page.getByTestId('appearance-option-warm').click()
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-language').click()
  await page.getByTestId('settings-language-en').click()
  assert.equal(await settings.locator('h2').innerText(), 'App language')
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-tab-glm').click()
  assert.equal(await page.getByTestId('provider-api-key').getAttribute('placeholder'), 'Key saved')
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-language').click()
  await page.getByTestId('settings-language-zh').click()
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-close').click()
  await settings.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.getByTestId('model-switcher').click()
  const modelMenu = await page.getByTestId('model-menu').boundingBox()
  assert.ok(modelMenu.x >= 0 && modelMenu.x + modelMenu.width <= 320,
    'the model picker stays inside a narrow phone screen')
  await page.getByTestId('model-switcher').click()
  for (const workspace of ['translate', 'email', 'message']) {
    await page.getByTestId(`workspace-${workspace}`).click()
    await editor.fill(`Test draft ${workspace}`)
  }
  await page.reload()
  for (const workspace of ['message', 'email', 'translate']) {
    await page.getByTestId(`workspace-${workspace}`).click()
    assert.equal(await editor.inputValue(), `Test draft ${workspace}`)
  }
  const cancelButton = page.getByTestId('cancel-generation')
  const send = page.getByTestId('mobile-send')
  const late = 'Deferred old translation'
  const current = 'Deferred new translation'
  const release = (text, result) => page.evaluate(({ text, result }) => {
    window.testGeneration.deferredGeneration.get(text).resolve(result)
  }, { text, result })
  const waitForRequest = (text) => page.waitForFunction((input) =>
    window.testGeneration.deferredGeneration.has(input), text)
  await editor.fill(late)
  await send.click()
  await waitForRequest(late)
  await cancelButton.click()
  assert.equal(await editor.inputValue(), late)
  assert.equal(await editor.isEditable(), true)
  assert.equal(await send.isEnabled(), true)
  await page.waitForFunction((text) => {
    const { deferredGeneration, cancelledGeneration } = window.testGeneration
    return cancelledGeneration.has(deferredGeneration.get(text).id)
  }, late)

  await editor.fill(current)
  await send.click()
  await waitForRequest(current)
  await release(late, { ok: true, result: { translation: 'Cancelled stale output' } })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  assert.equal(await cancelButton.isVisible(), true, 'the late request must not clear the new pending state')
  assert.equal(await editor.isEditable(), false)
  await release(current, { ok: true, result: { translation: 'Current output' } })
  const result = page.getByTestId('result-text')
  await result.waitFor()
  assert.equal(await result.innerText(), 'Current output')

  for (const workspace of ['email', 'message']) {
    await page.getByTestId('workspace-' + workspace).click()
    const input = 'Deferred ' + workspace
    await editor.fill(input)
    await send.click()
    await waitForRequest(input)
    await cancelButton.click()
    assert.equal(await editor.inputValue(), input)
    assert.equal(await editor.isEditable(), true)
    await release(input, { ok: false, error: { code: 'TIMEOUT', message: 'Cancelled stale error' } })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    assert.equal(await page.getByTestId('result-error').count(), 0)
  }
  const history = await page.evaluate(() => JSON.parse(localStorage.getItem('trade-reply-assistant:history:v1')))
  assert.ok(history.some((item) => item.targetText === 'Current output'))
  assert.ok(history.every((item) => item.targetText !== 'Cancelled stale output'))
  console.log('[android-ui] PASS — all three workspaces, scoped history search and clear, swipe and undo, model catalog, request cancellation, five appearances, and 320–430px layouts')
} finally {
  await browser?.close()
  await frontend.close()
}
