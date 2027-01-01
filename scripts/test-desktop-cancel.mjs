import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import packageJson from '../package.json' with { type: 'json' }

// Run after the frontend build. Serve its assets through Playwright without a local server.
const origin = 'https://trade-reply.test'
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
try {
  const page = await browser.newPage({ locale: 'zh-CN' })
  await page.route(`${origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    const asset = pathname === '/' ? 'index.html' : pathname.slice(1)
    if (asset !== 'index.html' && !/^assets\/[\w.-]+$/.test(asset)) return route.abort()
    return route.fulfill({ path: fileURLToPath(new URL(`../dist/${asset}`, import.meta.url)) })
  })
  await page.addInitScript((version) => {
    const resultFields = {
      translate_run: 'translation',
      email_optimize_run: 'optimizedText',
      message_reply_run: 'replyText',
    }
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'settings_get') return { ok: true, settings: {
          activeSelection: { provider: 'deepseek', model: 'deepseek-chat' },
          automaticModel: false,
          providers: { deepseek: { hasApiKey: true, models: ['deepseek-chat'] } },
        } }
        if (command === 'app_version') return version
        if (command === 'window_is_maximized') return false
        if (['app_set_language', 'theme_set', 'window_set_zoom', 'generation_prepare'].includes(command)) return true
        if (Object.hasOwn(resultFields, command)) {
          return new Promise((resolve) => {
            window.pendingGeneration = { command, id: args.payload.requestId, resolve }
          })
        }
        if (command === 'generation_cancel') {
          window.cancelledRequestId = args.requestId
          const pending = window.pendingGeneration
          pending.resolve({ ok: true, result: { [resultFields[pending.command]]: 'Late result' } })
          return true
        }
        throw new Error(`Unexpected desktop command: ${command}`)
      },
    }
  }, packageJson.version)
  await page.goto(origin)
  await page.getByTestId('window-close').waitFor()
  await page.getByTestId('model-switcher').getByText('deepseek-chat', { exact: true }).waitFor()
  const editor = page.getByTestId('composer-input')
  const cancel = page.getByRole('button', { name: '取消', exact: true })
  const assertBoldTextOnly = async () => {
    const appearance = await cancel.evaluate((button) => {
      const { borderTopWidth, backgroundColor, fontWeight } = getComputedStyle(button)
      return { borderTopWidth, backgroundColor, fontWeight, children: button.childElementCount }
    })
    assert.deepEqual(appearance, {
      borderTopWidth: '0px', backgroundColor: 'rgba(0, 0, 0, 0)', fontWeight: '700', children: 0,
    })
  }

  for (const [workspace, command, emptyState] of [
    ['translate', 'translate_run', 'result-empty'],
    ['email', 'email_optimize_run', 'email-empty-ready'],
    ['message', 'message_reply_run', 'message-empty-ready'],
  ]) {
    await page.getByTestId(`workspace-${workspace}`).click()
    await editor.fill('请确认报价。')
    await editor.press('Enter')
    await page.waitForFunction((expected) => window.pendingGeneration?.command === expected, command)
    await cancel.waitFor()
    await assertBoldTextOnly()
    await cancel.hover()
    await assertBoldTextOnly()
    await cancel.click()
    await page.getByTestId(emptyState).waitFor()
    assert.equal(await editor.inputValue(), '请确认报价。')
    assert.equal(await page.evaluate(() => window.cancelledRequestId === window.pendingGeneration.id), true)
    assert.equal(await page.getByTestId('result-text').count(), 0)
    console.log(`[desktop-cancel] PASS — ${workspace}: bold text-only button and cancellation`)
  }
} finally {
  await browser.close()
}
