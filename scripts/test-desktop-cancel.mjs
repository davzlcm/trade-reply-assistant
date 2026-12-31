import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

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
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'settings_get') return { ok: true, settings: {
          activeSelection: { provider: 'deepl', model: 'deepl' },
          automaticModel: true,
          providers: { deepl: { hasApiKey: true, models: [] } },
        } }
        if (command === 'app_version') return '3.3.5'
        if (command === 'window_is_maximized') return false
        if (['app_set_language', 'theme_set', 'window_set_zoom', 'generation_prepare'].includes(command)) return true
        if (command === 'translate_run') {
          window.translationRequestId = args.payload.requestId
          return new Promise((resolve) => { window.completeTranslation = resolve })
        }
        if (command === 'generation_cancel') {
          window.cancelledRequestId = args.requestId
          window.completeTranslation({ ok: true, result: { translation: 'Late translation' } })
          return true
        }
        throw new Error(`Unexpected desktop command: ${command}`)
      },
    }
  })
  await page.goto(origin)
  await page.getByTestId('window-close').waitFor()
  await page.getByTestId('model-switcher').getByText('DeepL', { exact: true }).waitFor()
  const editor = page.getByTestId('composer-input')
  await editor.fill('请确认报价。')
  await editor.press('Enter')
  await page.waitForFunction(() => Boolean(window.translationRequestId))

  const cancel = page.getByRole('button', { name: '取消', exact: true })
  await cancel.waitFor()
  const assertTextOnly = async () => {
    const appearance = await cancel.evaluate((button) => {
      const { borderTopWidth, backgroundColor } = getComputedStyle(button)
      return { borderTopWidth, backgroundColor, children: button.childElementCount }
    })
    assert.deepEqual(appearance, { borderTopWidth: '0px', backgroundColor: 'rgba(0, 0, 0, 0)', children: 0 })
  }
  await assertTextOnly()
  await cancel.hover()
  await assertTextOnly()
  await cancel.click()
  await page.getByTestId('result-empty').waitFor()
  assert.equal(await editor.inputValue(), '请确认报价。')
  assert.equal(await page.evaluate(() => window.cancelledRequestId === window.translationRequestId), true)
  assert.equal(await page.getByTestId('result-text').count(), 0)
  console.log('[desktop-cancel] PASS — text-only button and cancellation')
} finally {
  await browser.close()
}
