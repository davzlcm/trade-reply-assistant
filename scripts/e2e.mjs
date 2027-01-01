import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const docsDir = path.join(projectRoot, 'docs')
fs.mkdirSync(docsDir, { recursive: true })
const tauriExecutable =
  process.env.TRADE_REPLY_E2E_EXE ||
  path.join(projectRoot, 'src-tauri', 'target', 'debug', 'TradeReplyAssistant.exe')
assert.ok(fs.existsSync(tauriExecutable), `Tauri debug executable not found: ${tauriExecutable}`)

// 与 Electron 时期相同，应用需要在普通完整性目录中运行，避免工作区低完整性
// 文件影响 WebView2 的创建。GNU 调试产物还依赖同目录的 WebView2Loader.dll。
const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-reply-tauri-runtime-'))
const runtimeExe = path.join(runtimeDir, path.basename(tauriExecutable))
fs.copyFileSync(tauriExecutable, runtimeExe)
for (const sibling of fs.readdirSync(path.dirname(tauriExecutable))) {
  if (sibling.toLowerCase().endsWith('.dll')) {
    fs.copyFileSync(path.join(path.dirname(tauriExecutable), sibling), path.join(runtimeDir, sibling))
  }
}

const DEEPSEEK_API_KEY = 'sk-e2e-deepseek-secret'
const ANTHROPIC_API_KEY = 'sk-ant-e2e-secret'
const DEEPL_API_KEY = 'dl-e2e-secret:fx'
const MICROSOFT_API_KEY = 'ms-e2e-secret'
const GOOGLE_TRANSLATE_API_KEY = 'gt-e2e-secret'
const GOOGLE_API_KEY = 'gg-e2e-secret'
const QWEN_API_KEY = 'qw-e2e-secret'
const DEEPSEEK_MODELS = [
  { id: 'deepseek-chat', name: 'DeepSeek Chat', owned_by: 'deepseek', context_window: 131072 },
  { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', owned_by: 'deepseek', context_window: 1048576 },
  { id: 'deepseek-extra', name: 'DeepSeek Extra', owned_by: 'deepseek', context_window: 65536 },
  { id: 'deepseek-coder', name: 'DeepSeek Coder', owned_by: 'deepseek', context_window: 131072 },
  { id: 'deepseek-lite', name: 'DeepSeek Lite', owned_by: 'deepseek', context_window: 65536 },
  { id: 'deepseek-v4', name: 'DeepSeek V4', owned_by: 'deepseek', context_window: 262144 },
]
const ANTHROPIC_MODELS = [
  { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', type: 'model' },
  { id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', type: 'model' },
]
const GOOGLE_MODELS = [
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', owned_by: 'google', context_window: 1048576 },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', owned_by: 'google', context_window: 1048576 },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', owned_by: 'google', context_window: 1048576 },
]
const QWEN_MODELS = [
  { id: 'qwen-max', name: 'Qwen Max', owned_by: 'qwen', context_window: 131072 },
  { id: 'qwen-plus', name: 'Qwen Plus', owned_by: 'qwen', context_window: 131072 },
  { id: 'qwen-turbo', name: 'Qwen Turbo', owned_by: 'qwen', context_window: 131072 },
  { id: 'qwen-long', name: 'Qwen Long', owned_by: 'qwen', context_window: 1000000 },
]

const DEEPSEEK_SHORT_INPUT = '请报 100 件的最优价格。'
const DEEPSEEK_SHORT_OUTPUT = 'Please quote your best price for 100 pcs.'
const ANTHROPIC_INPUT = '请确认样品寄送地址。'
const ANTHROPIC_OUTPUT = 'Please confirm the sample delivery address.'
const DEEPL_INPUT = '请报 200 件的最优价格。'
const DEEPL_SHORT_OUTPUT = 'Please quote your best price for 200 pcs. (DeepL)'
const MICROSOFT_SHORT_OUTPUT = 'Please quote your best price for 100 pcs. (Microsoft)'
const GOOGLE_TRANSLATE_INPUT = '请报 300 件的最优价格。'
const GOOGLE_TRANSLATE_OUTPUT = 'Please quote your best price for 300 pcs. (Google Translate)'
const GOOGLE_INPUT = '请确认谷歌模型的交期。'
const GOOGLE_OUTPUT = 'Please confirm the delivery date from Google.'
const QWEN_INPUT = '请确认 Qwen 模型的付款方式。'
const QWEN_OUTPUT = 'Please confirm the payment terms from Qwen.'
const TRADITIONAL_INPUT = 'Please confirm the delivery date.'
const TRADITIONAL_OUTPUT = '請確認交貨日期。'
const EMAIL_INPUT = 'Hi Tom, the price for 300 pcs is USD 12.50, delivery on 2026-03-01. Please confirm.'
const EMAIL_FORMAL_OUTPUT =
  'Dear Tom,\n\nWe confirm that the price for 300 pcs is USD 12.50, and delivery is scheduled for 2026-03-01. Please confirm.\n\nBest regards'
const EMAIL_POLITE_OUTPUT =
  'Dear Tom,\n\nCould you please confirm the price of USD 12.50 for 300 pcs, with delivery on 2026-03-01?\n\nThank you and best regards'
const MESSAGE_INPUT = '好的，我明天把样品寄出，请确认收货地址。'
const MESSAGE_OUTPUT = "Sure, I'll ship the samples tomorrow. Could you please confirm the delivery address?"
const LONG_INPUT = '尊敬的客户，您好：感谢您对本次报价的关注。我们已收到贵司关于 500 台设备的询盘，现就交期、付款方式与质保条款说明如下。'.repeat(14)
const LONG_OUTPUT = [
  'Dear customer,',
  '',
  'Thank you for your inquiry. We have received your request for 500 units and are pleased to confirm the following terms:',
  '',
  '1. Lead time: about 20 working days after receipt of deposit. The final schedule is subject to the formal proforma invoice.',
  '2. Payment: 30% T/T deposit and 70% before shipment. Letter of credit terms can be discussed separately.',
  '3. Warranty: 12 months for the machine, excluding wearing parts. A complete quality inspection report and packing list will be provided before shipment.',
  '',
  'If the above terms meet your requirements, we would be glad to issue a formal PI for your confirmation.',
  '',
  'Best regards,',
  '',
  'This extra explanatory paragraph is intentionally repeated to verify that long translations scroll inside the result panel while the header and footer stay fixed. Please review the delivery schedule, payment terms, warranty conditions, packing details, and the final invoice before confirming the order. We remain at your service for any further questions regarding specifications, certification documents, shipping arrangements, or after-sales support.',
  '',
  'This extra explanatory paragraph is intentionally repeated to verify that long translations scroll inside the result panel while the header and footer stay fixed. Please review the delivery schedule, payment terms, warranty conditions, packing details, and the final invoice before confirming the order. We remain at your service for any further questions regarding specifications, certification documents, shipping arrangements, or after-sales support.',
  '',
  'This extra explanatory paragraph is intentionally repeated to verify that long translations scroll inside the result panel while the header and footer stay fixed. Please review the delivery schedule, payment terms, warranty conditions, packing details, and the final invoice before confirming the order. We remain at your service for any further questions regarding specifications, certification documents, shipping arrangements, or after-sales support.',
].join('\n')

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function startMockApi() {
  const chatRequests = []
  const anthropicRequests = []
  const dedicatedRequests = []
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const send = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(payload))
      }

      if (url.pathname.startsWith('/mock/glm/')) {
        if (req.headers.authorization !== 'Bearer glm-e2e-key') {
          send(401, { error: { message: 'Invalid test key' } })
        } else if (url.pathname === '/mock/glm/models' && req.method === 'GET') {
          send(200, { data: [{ id: 'glm-4.7' }] })
        } else if (url.pathname === '/mock/glm/chat/completions' && req.method === 'POST') {
          const body = JSON.parse(await readRequestBody(req))
          if (body.model === 'glm-4.7') {
            send(200, { choices: [{ message: { content: 'GLM mock OK' }, finish_reason: 'stop' }] })
          } else {
            send(400, { error: { message: 'Unexpected GLM model' } })
          }
        } else {
          send(404, { error: { message: 'Unknown GLM route' } })
        }
        return
      }

      if (url.pathname === '/mock/deepseek/models' && req.method === 'GET') {
        if (req.headers.authorization !== `Bearer ${DEEPSEEK_API_KEY}`) {
          send(401, { error: { message: 'Authentication Fails', type: 'authentication_error', code: 'auth' } })
          return
        }
        send(200, { object: 'list', data: DEEPSEEK_MODELS })
        return
      }

      if (url.pathname === '/mock/deepseek/chat/completions' && req.method === 'POST') {
        if (req.headers.authorization !== `Bearer ${DEEPSEEK_API_KEY}`) {
          send(401, {
            error: {
              message: 'Authentication Fails',
              type: 'authentication_error',
              code: 'auth',
            },
          })
          return
        }
        const body = JSON.parse(await readRequestBody(req))
        chatRequests.push({ provider: 'deepseek', headers: req.headers, body, url: req.url })
        const system = String(body.messages?.[0]?.content || '')
        const userText = String(body.messages?.[1]?.content || '')
        let content = 'Translated by mock.'
        let usage = { prompt_tokens: 180, completion_tokens: 24, total_tokens: 204 }
        if (Number(body.max_tokens) <= 32 || /connection test/i.test(system)) {
          content = 'OK'
          usage = { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 }
        } else if (system.includes('优化一封准备发给客户的邮件')) {
          content = system.includes('礼貌、体贴') ? EMAIL_POLITE_OUTPUT : EMAIL_FORMAL_OUTPUT
          usage = { prompt_tokens: 150, completion_tokens: 60, total_tokens: 210 }
        } else if (system.includes('WhatsApp 或在线客服消息')) {
          content = MESSAGE_OUTPUT
          usage = { prompt_tokens: 90, completion_tokens: 30, total_tokens: 120 }
        } else if (system.includes('Traditional Chinese')) {
          content = TRADITIONAL_OUTPUT
        } else if (userText.includes('LONG_E2E') || userText.length > 500) {
          content = LONG_OUTPUT
          usage = { prompt_tokens: 920, completion_tokens: 1380, total_tokens: 2300 }
        } else if (userText.includes('100 件')) {
          content = DEEPSEEK_SHORT_OUTPUT
        }
        send(200, {
          choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage,
        })
        return
      }

      if (url.pathname === '/mock/anthropic/models' && req.method === 'GET') {
        if (
          req.headers['x-api-key'] !== ANTHROPIC_API_KEY ||
          req.headers['anthropic-version'] !== '2023-06-01'
        ) {
          send(401, {
            type: 'error',
            error: { type: 'authentication_error', message: 'invalid x-api-key' },
          })
          return
        }
        send(200, {
          data: ANTHROPIC_MODELS,
          has_more: false,
          first_id: ANTHROPIC_MODELS[0].id,
          last_id: ANTHROPIC_MODELS[ANTHROPIC_MODELS.length - 1].id,
        })
        return
      }

      if (url.pathname === '/mock/anthropic/messages' && req.method === 'POST') {
        if (req.headers.authorization || req.headers['x-api-key'] !== ANTHROPIC_API_KEY) {
          send(401, {
            type: 'error',
            error: { type: 'authentication_error', message: 'invalid x-api-key' },
          })
          return
        }
        if (req.headers['anthropic-version'] !== '2023-06-01') {
          send(400, {
            type: 'error',
            error: { type: 'invalid_request_error', message: 'anthropic-version header is required' },
          })
          return
        }
        const body = JSON.parse(await readRequestBody(req))
        anthropicRequests.push({ headers: req.headers, body, url: req.url })
        if (Number(body.max_tokens) <= 32) {
          send(200, {
            id: 'msg_test',
            type: 'message',
            role: 'assistant',
            model: body.model,
            content: [{ type: 'text', text: 'OK' }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 5, output_tokens: 1 },
          })
          return
        }
        const system = String(body.system || '')
        let text = ANTHROPIC_OUTPUT
        if (system.includes('优化一封准备发给客户的邮件')) text = EMAIL_POLITE_OUTPUT
        else if (system.includes('WhatsApp 或在线客服消息')) text = MESSAGE_OUTPUT
        send(200, {
          id: 'msg_e2e',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [
            { type: 'thinking', thinking: 'internal reasoning must not leak into results', signature: 'sig' },
            { type: 'text', text },
          ],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 30, output_tokens: 12 },
        })
        return
      }

      if (url.pathname === '/mock/deepl/v2/translate' && req.method === 'POST') {
        const body = JSON.parse(await readRequestBody(req))
        dedicatedRequests.push({ provider: 'deepl', headers: req.headers, body, url: req.url })
        if (req.headers.authorization !== `DeepL-Auth-Key ${DEEPL_API_KEY}`) {
          send(401, { message: 'Wrong DeepL API key' })
          return
        }
        assert.equal(body.source_lang, 'ZH')
        assert.equal(body.target_lang, 'EN-US')
        const text = String(body.text?.[0] || '')
        send(200, {
          translations: [
            {
              detected_source_language: body.source_lang,
              text: text.includes('200 件') ? DEEPL_SHORT_OUTPUT : 'Hello',
            },
          ],
        })
        return
      }

      if (url.pathname === '/mock/microsoft/translate' && req.method === 'POST') {
        const body = JSON.parse(await readRequestBody(req))
        dedicatedRequests.push({ provider: 'microsoft', headers: req.headers, body, url: req.url })
        if (
          req.headers['ocp-apim-subscription-key'] !== MICROSOFT_API_KEY ||
          req.headers['ocp-apim-subscription-region'] !== 'eastasia'
        ) {
          send(401, { error: { code: 401000, message: 'Check subscription key and region' } })
          return
        }
        assert.equal(url.searchParams.get('api-version'), '3.0')
        assert.equal(url.searchParams.get('from'), 'zh-Hans')
        assert.equal(url.searchParams.get('to'), 'en')
        const text = String(body[0]?.Text || '')
        send(200, [
          {
            detectedLanguage: { language: 'zh-Hans' },
            translations: [{ text: text.includes('100 件') ? MICROSOFT_SHORT_OUTPUT : 'Hello', to: 'en' }],
          },
        ])
        return
      }

      if (url.pathname === '/mock/google_translate/language/translate/v2' && req.method === 'POST') {
        const body = JSON.parse(await readRequestBody(req))
        dedicatedRequests.push({ provider: 'google_translate', headers: req.headers, body, url: req.url })
        if (req.headers['x-goog-api-key'] !== GOOGLE_TRANSLATE_API_KEY) {
          send(403, { error: { message: 'API key not valid' } })
          return
        }
        assert.equal(body.source, 'zh-CN')
        assert.equal(body.target, 'en')
        assert.equal(body.format, 'text')
        const text = String(body.q || '')
        send(200, {
          data: {
            translations: [
              {
                detectedSourceLanguage: 'zh-CN',
                translatedText: text.includes('300 件') ? GOOGLE_TRANSLATE_OUTPUT : 'Hello',
              },
            ],
          },
        })
        return
      }

      if (url.pathname === '/mock/google/models' && req.method === 'GET') {
        if (req.headers.authorization !== `Bearer ${GOOGLE_API_KEY}`) {
          send(401, { error: { message: 'Invalid Google API key' } })
          return
        }
        send(200, { object: 'list', data: GOOGLE_MODELS })
        return
      }

      if (url.pathname === '/mock/google/chat/completions' && req.method === 'POST') {
        if (req.headers.authorization !== `Bearer ${GOOGLE_API_KEY}`) {
          send(401, { error: { message: 'Invalid Google API key' } })
          return
        }
        const body = JSON.parse(await readRequestBody(req))
        chatRequests.push({ provider: 'google', headers: req.headers, body, url: req.url })
        const content = Number(body.max_tokens) <= 32 ? 'OK' : GOOGLE_OUTPUT
        send(200, {
          choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
        })
        return
      }

      if (url.pathname === '/mock/qwen/models' && req.method === 'GET') {
        if (req.headers.authorization !== `Bearer ${QWEN_API_KEY}`) {
          send(401, { error: { message: 'Invalid Qwen API key' } })
          return
        }
        send(200, { object: 'list', data: QWEN_MODELS })
        return
      }

      if (url.pathname === '/mock/qwen/chat/completions' && req.method === 'POST') {
        if (req.headers.authorization !== `Bearer ${QWEN_API_KEY}`) {
          send(401, { error: { message: 'Invalid Qwen API key' } })
          return
        }
        const body = JSON.parse(await readRequestBody(req))
        chatRequests.push({ provider: 'qwen', headers: req.headers, body, url: req.url })
        const content = Number(body.max_tokens) <= 32 ? 'OK' : QWEN_OUTPUT
        send(200, {
          choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 90, completion_tokens: 18, total_tokens: 108 },
        })
        return
      }

      if (url.pathname.startsWith('/mock/unauthorized/')) {
        send(401, {
          error: {
            message: 'Incorrect API key provided: sk-bad',
            type: 'invalid_request_error',
            code: 'invalid_api_key',
          },
        })
        return
      }

      send(404, { error: { message: 'Not found' } })
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: String(error?.message || error) } }))
    }
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    chatRequests,
    anthropicRequests,
    dedicatedRequests,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function appEnvironment(userDataDir, cdpPort) {
  const env = {
    ...process.env,
    TRADE_REPLY_USER_DATA_DIR: userDataDir,
    RUST_BACKTRACE: '1',
    TRADE_REPLY_TRAY_MENU_PREVIEW: '1',
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  delete env.TRADE_REPLY_CDP_PORT
  if (cdpPort) {
    env.TRADE_REPLY_CDP_PORT = String(cdpPort)
  }
  return env
}

async function waitForCdp(port, timeout = 45000) {
  const deadline = Date.now() + timeout
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) return
      lastError = `HTTP ${response.status}`
    } catch (error) {
      lastError = String(error?.message || error)
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`WebView2 CDP endpoint did not become ready: ${lastError}`)
}

function waitForExit(child, timeout = 8000) {
  if (child.exitCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    const finish = (exited) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.removeListener('exit', onExit)
      resolve(exited)
    }
    const onExit = () => finish(true)
    const timer = setTimeout(() => finish(false), timeout)
    child.once('exit', onExit)
  })
}

async function quitApp(app) {
  if (!app) return
  try {
    if (app.page && !app.page.isClosed()) {
      await app.page.evaluate(() => window.desktop?.app?.quit()).catch(() => {})
    }
  } catch {
    /* 进程可能已经退出 */
  }
  if (app.child && app.child.exitCode === null) {
    const exited = await waitForExit(app.child, 6000)
    if (!exited) {
      app.child.kill()
      await waitForExit(app.child, 3000)
    }
  }
  await app.browser.close().catch(() => {})
  app.child = null
}

async function launchApp(userDataDir) {
  const port = await findFreePort()
  const child = spawn(runtimeExe, [], {
    cwd: runtimeDir,
    env: appEnvironment(userDataDir, port),
    stdio: 'ignore',
    windowsHide: false,
  })
  let page = null
  let browser = null
  try {
    await waitForCdp(port)
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 30000 })
    const deadline = Date.now() + 20000
    while (Date.now() < deadline && !page) {
      for (const context of browser.contexts()) {
        page = context.pages().find((candidate) => !candidate.url().startsWith('devtools://')) || context.pages()[0] || null
        if (page) break
      }
      if (!page) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    if (!page) throw new Error('Tauri WebView2 page not exposed through CDP')
    const consoleErrors = []
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))
    await page.waitForLoadState('domcontentloaded')
    await page.waitForSelector('[data-testid="composer-input"]', { timeout: 20000 })
    return { app: { child, browser, page, port }, page, consoleErrors }
  } catch (error) {
    child.kill()
    if (browser) await browser.close().catch(() => {})
    throw error
  }
}

async function spawnSecondInstance(userDataDir) {
  const child = spawn(runtimeExe, [], {
    cwd: runtimeDir,
    env: appEnvironment(userDataDir),
    stdio: 'ignore',
  })
  const exited = await waitForExit(child, 15000)
  assert.equal(exited, true, 'second instance should hand activation to the first instance and exit')
}

async function waitForTrayPage(browser, exclude = null, timeout = 25000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    for (const context of browser.contexts()) {
      const page = context.pages().find(
        (candidate) => candidate !== exclude && candidate.url().includes('tray.html'),
      )
      if (page) return page
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('Tray menu WebView page did not appear')
}

async function waitForText(locator, expected, timeout = 20000) {
  const deadline = Date.now() + timeout
  let last = ''
  while (Date.now() < deadline) {
    last = await locator.textContent().catch(() => '')
    if ((last || '').includes(expected)) return last
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`Timed out waiting for text "${expected}". Last value: ${last}`)
}

async function waitForWindowStateFile(userDataDir, predicate, timeout = 8000) {
  const file = path.join(userDataDir, 'window-state.json')
  const deadline = Date.now() + timeout
  let last = ''
  while (Date.now() < deadline) {
    try {
      last = fs.readFileSync(file, 'utf8')
      if (predicate(last)) return last
    } catch {
      /* 窗口尺寸文件可能尚未生成 */
    }
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(`window-state.json did not match within ${timeout}ms (last: ${last})`)
}

async function waitForWindowInnerSize(page, expectedWidth, expectedHeight, tolerance = 3, timeout = 8000) {
  const deadline = Date.now() + timeout
  let last = null
  while (Date.now() < deadline) {
    last = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    if (Math.abs(last.width - expectedWidth) <= tolerance && Math.abs(last.height - expectedHeight) <= tolerance) {
      return last
    }
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(
    `Window size did not become ${expectedWidth}x${expectedHeight}. Last: ${JSON.stringify(last)}`,
  )
}

async function waitForSettingsFile(userDataDir, predicate, timeout = 8000) {
  const file = path.join(userDataDir, 'settings.json')
  const deadline = Date.now() + timeout
  let last = ''
  while (Date.now() < deadline) {
    try {
      last = fs.readFileSync(file, 'utf8')
      if (predicate(last)) return last
    } catch {
      /* 设置文件可能尚未生成 */
    }
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(`settings.json did not match within ${timeout}ms (last length: ${last.length})`)
}

async function scrollSettingsPanelToTop(page) {
  await page
    .locator('.provider-panel')
    .evaluate((element) => {
      element.scrollTop = 0
    })
    .catch(() => {})
  await page.waitForTimeout(180)
}

async function dismissToast(page) {
  const close = page.locator('.toast-close')
  if ((await close.count()) > 0) await close.first().click().catch(() => {})
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {})
}

async function readClipboard(app) {
  return app.page.evaluate(() => window.desktop.clipboard.readText())
}

async function waitForWindowVisibility(app, expected, timeout = 8000) {
  const deadline = Date.now() + timeout
  let visible = null
  while (Date.now() < deadline) {
    visible = await app.page.evaluate(() => window.desktop.window.isVisible()).catch(() => null)
    if (visible === expected) return
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(`Window visibility did not become ${expected}. Last value: ${visible}`)
}

async function waitForWindowMinimized(app, expected, timeout = 8000) {
  const deadline = Date.now() + timeout
  let minimized = null
  while (Date.now() < deadline) {
    minimized = await app.page.evaluate(() => window.desktop.window.isMinimized()).catch(() => null)
    if (minimized === expected) return
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(`Window minimized state did not become ${expected}. Last value: ${minimized}`)
}

const mock = await startMockApi()
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-reply-e2e-data-'))
let app = null
let page = null
let consoleErrors = []
let savedWindowSize = null
let moonTestButton = null

try {
  ;({ app, page, consoleErrors } = await launchApp(userDataDir))

  // Fresh install: the window opens at about one third of the available screen area.
  const initialWindow = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    availWidth: window.screen.availWidth,
    availHeight: window.screen.availHeight,
  }))
  const initialAreaRatio = (initialWindow.width * initialWindow.height) / (initialWindow.availWidth * initialWindow.availHeight)
  assert.ok(
    initialWindow.width >= 560 && initialWindow.height >= 320,
    `first-launch window must respect the compact minimum size: ${JSON.stringify(initialWindow)}`,
  )
  assert.ok(
    initialAreaRatio > 0.27 && initialAreaRatio < 0.4,
    `first-launch window must occupy about one third of the display: ${JSON.stringify(initialWindow)} ratio=${initialAreaRatio}`,
  )
  console.log(`[e2e] first-launch window ${initialWindow.width}x${initialWindow.height} (${(initialAreaRatio * 100).toFixed(1)}% of work area)`)

  // Fresh install: DeepL is the default selection; the settings entry is a titlebar icon after the language switch.
  await page.getByTestId('open-settings').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('open-settings').innerText(), '', 'settings entry must be icon-only')
  assert.equal(await page.locator('.sidebar-bottom').count(), 0, 'sidebar bottom status area must be removed')
  assert.equal(await page.locator('.api-card').count(), 0, 'sidebar configuration card must be removed')
  assert.equal(await page.locator('.sidebar-meta').count(), 0, 'sidebar version text must be removed')
  assert.equal(await page.locator('.titlebar-version').innerText(), 'v3.3.6', 'version must be shown after the titlebar brand')
  assert.equal(
    await page.evaluate(() => {
      const brand = document.querySelector('.titlebar-name').getBoundingClientRect()
      const version = document.querySelector('.titlebar-version').getBoundingClientRect()
      return version.left >= brand.right - 0.5 && Math.abs(version.top + version.height / 2 - (brand.top + brand.height / 2)) <= 2
    }),
    true,
    'version must follow the brand name on the same line',
  )
  const languageSwitcher = page.getByTestId('language-switcher')
  const initialLanguage = await page.evaluate(() => navigator.languages[0] || navigator.language)
  const expectedLanguage = !initialLanguage || /^zh/i.test(initialLanguage) ? 'CN' : 'EN'
  assert.equal((await languageSwitcher.innerText()).trim(), expectedLanguage, 'first launch must follow the system language')
  if (expectedLanguage === 'EN') {
    await languageSwitcher.click()
    await waitForText(languageSwitcher, 'CN')
  }
  assert.match(await page.getByTestId('model-switcher').innerText(), /DeepL/)
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  const workspaceLabels = (await page.locator('.workspace-tab').allInnerTexts()).map((label) => label.trim())
  assert.deepEqual(workspaceLabels, ['翻译', '邮件', '消息'])
  assert.equal(await page.getByTestId('workspace-translate').getAttribute('aria-selected'), 'true')
  assert.equal((await page.locator('.titlebar-name').innerText()).trim(), '外贸回复助手')
  assert.equal(await page.locator('.titlebar-subtitle').count(), 0, 'Trade Reply subtitle must be removed from the titlebar')
  assert.equal(await page.locator('.titlebar-divider').count(), 0, 'titlebar divider must be removed')
  const languageSwitchGeometry = await page.evaluate(() => {
    const appearance = document.querySelector('.titlebar [data-testid="appearance-switcher"]').getBoundingClientRect()
    const switcher = document.querySelector('.titlebar [data-testid="language-switcher"]').getBoundingClientRect()
    const settings = document.querySelector('.titlebar [data-testid="open-settings"]').getBoundingClientRect()
    const controls = document.querySelector('.titlebar .window-controls').getBoundingClientRect()
    const titlebar = document.querySelector('.titlebar').getBoundingClientRect()
    const modelChevron = document.querySelector('[data-testid="model-switcher"] .trigger-chevron').getBoundingClientRect()
    const appearanceChevron = document.querySelector('.titlebar [data-testid="appearance-switcher"] .trigger-chevron').getBoundingClientRect()
    return {
      afterAppearance: switcher.left >= appearance.right - 0.5,
      settingsAfterLanguage: settings.left >= switcher.right - 0.5,
      beforeControls: settings.right <= controls.left + 0.5,
      topRight: switcher.left > titlebar.left + titlebar.width * 0.6,
      sameRow: Math.abs(switcher.top + switcher.height / 2 - (appearance.top + appearance.height / 2)) <= 1.5,
      chevronsMatch:
        Math.abs(modelChevron.width - appearanceChevron.width) <= 0.5 &&
        Math.abs(modelChevron.height - appearanceChevron.height) <= 0.5 &&
        Math.abs(modelChevron.top + modelChevron.height / 2 - (appearanceChevron.top + appearanceChevron.height / 2)) <= 0.5,
    }
  })
  assert.deepEqual(languageSwitchGeometry, {
    afterAppearance: true,
    settingsAfterLanguage: true,
    beforeControls: true,
    topRight: true,
    sameRow: true,
    chevronsMatch: true,
  })
  const titlebarBehavior = await page.evaluate(() => {
    const titlebar = document.querySelector('.titlebar')
    const style = getComputedStyle(titlebar)
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    return {
      appRegion: style.getPropertyValue('-webkit-app-region') || 'none',
      contextMenuPrevented: !titlebar.dispatchEvent(event),
      titleAttributes: document.querySelectorAll('[title]').length,
    }
  })
  assert.ok(
    ['none', ''].includes(titlebarBehavior.appRegion),
    `titlebar must not rely on native app-region dragging: ${JSON.stringify(titlebarBehavior)}`,
  )
  assert.equal(titlebarBehavior.contextMenuPrevented, true, 'context menus must be suppressed outside the composer input')
  assert.equal(titlebarBehavior.titleAttributes, 0, 'hover tooltips must be removed')
  const composerContextMenu = await page.getByTestId('composer-input').evaluate((input) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    return { dispatchResult: input.dispatchEvent(event), defaultPrevented: event.defaultPrevented }
  })
  assert.deepEqual(
    composerContextMenu,
    { dispatchResult: true, defaultPrevented: false },
    'composer input must keep its native cut/copy/paste context menu',
  )
  await page.locator('.titlebar').click({ button: 'right', position: { x: 320, y: 12 } })
  await page.waitForTimeout(150)
  await page.keyboard.press('Escape')
  await page.getByTestId('composer-input').fill('')
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(docsDir, 'preview-empty.png') })
  console.log('[e2e] default DeepL selection, three workspaces, titlebar language switch and settings icon verified')

  // Auto-copy is removed; the language swap button is a circle centered in the gap between the two panels.
  assert.equal(await page.getByTestId('auto-copy-toggle').count(), 0, 'auto-copy toggle must be removed')
  assert.equal(await page.locator('.titlebar [data-testid="swap-languages"]').count(), 0, 'swap must not be in the titlebar')
  assert.equal(await page.locator('.result-panel [data-testid="swap-languages"]').count(), 0, 'swap must not be in the result panel heading')
  assert.equal(await page.locator('.composer-panel [data-testid="swap-languages"]').count(), 0, 'swap must not be in the composer heading')
  assert.equal(await page.locator('.workspace-grid > [data-testid="swap-languages"]').count(), 1, 'swap button must sit in the workspace gap')
  const swapGeometry = await page.evaluate(() => {
    const grid = document.querySelector('.workspace-grid')
    const button = document.querySelector('.workspace-grid > [data-testid="swap-languages"]')
    const composer = document.querySelector('.composer-panel')
    const result = document.querySelector('.result-panel')
    const gridBox = grid.getBoundingClientRect()
    const buttonBox = button.getBoundingClientRect()
    const composerBox = composer.getBoundingClientRect()
    const resultBox = result.getBoundingClientRect()
    const style = getComputedStyle(button)
    return {
      buttonCenterX: buttonBox.left + buttonBox.width / 2,
      gapCenterX: (composerBox.right + resultBox.left) / 2,
      gapWidth: resultBox.left - composerBox.right,
      width: buttonBox.width,
      height: buttonBox.height,
      minWidth: window.matchMedia('(max-width: 700px)').matches ? 24 : 26,
      borderRadius: style.borderRadius,
      position: style.position,
      insideGrid: buttonBox.left >= gridBox.left && buttonBox.right <= gridBox.right,
    }
  })
  assert.equal(swapGeometry.position, 'absolute')
  assert.equal(swapGeometry.insideGrid, true)
  assert.ok(
    Math.abs(swapGeometry.buttonCenterX - swapGeometry.gapCenterX) <= 1.5,
    `swap button must be horizontally centered in the gap: ${JSON.stringify(swapGeometry)}`,
  )
  assert.ok(
    swapGeometry.width >= swapGeometry.minWidth && swapGeometry.width <= 34 && Math.abs(swapGeometry.width - swapGeometry.height) <= 0.5,
    `swap button must be a compact circle: ${JSON.stringify(swapGeometry)}`,
  )
  assert.ok(
    swapGeometry.borderRadius === '50%' || parseFloat(swapGeometry.borderRadius) >= swapGeometry.width / 2,
    `swap button must be round: ${JSON.stringify(swapGeometry)}`,
  )
  await page.getByTestId('swap-languages').click()
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  await page.getByTestId('swap-languages').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')

  // Hover tooltips are removed; success/failure messages remain as toasts and test results.
  await page.getByTestId('appearance-switcher').hover()
  await page.waitForTimeout(350)
  assert.equal(await page.locator('.app-tooltip').count(), 0, 'hovering controls must not render a tooltip')
  assert.equal(await page.locator('[title]').count(), 0, 'hover tooltip title attributes must be removed')
  await page.mouse.move(8, 320)
  console.log('[e2e] auto-copy removal, centered rounded swap button and removed hover tooltips verified')

  // Ctrl + mouse wheel zooms the whole WebView uniformly; Ctrl+0 resets to 100%.
  const initialInnerWidth = await page.evaluate(() => window.innerWidth)
  const ctrlWheel = async (deltaY, times = 1) => {
    await page.keyboard.down('Control')
    await page.mouse.move(420, 220)
    for (let index = 0; index < times; index += 1) {
      await page.mouse.wheel(0, deltaY)
      await page.waitForTimeout(90)
    }
    await page.keyboard.up('Control')
  }
  await ctrlWheel(-120)
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1.1')
  await page.waitForFunction((width) => Math.abs(window.innerWidth - width / 1.1) <= 4, initialInnerWidth)
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('trade-reply-assistant:prefs:v1') || '{}').zoom === 1.1,
  )
  await page.mouse.wheel(0, -120)
  await page.waitForTimeout(150)
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.zoom),
    '1.1',
    'wheel without Ctrl must not change zoom',
  )
  await ctrlWheel(-120, 6)
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1.5')
  await page.keyboard.press('Control+0')
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1')
  await page.waitForFunction((width) => Math.abs(window.innerWidth - width) <= 4, initialInnerWidth)
  await ctrlWheel(120)
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '0.9')
  await page.waitForFunction((width) => Math.abs(window.innerWidth - width / 0.9) <= 4, initialInnerWidth)
  await page.keyboard.press('Control+0')
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1')
  await page.waitForFunction((width) => Math.abs(window.innerWidth - width) <= 4, initialInnerWidth)
  console.log('[e2e] Ctrl+wheel zoom, range clamp, persistence and Ctrl+0 reset verified')

  // Configure DeepSeek models in the settings dialog.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  assert.match(await page.getByTestId('settings-tab-deepl').getAttribute('class'), /is-active/, 'DeepL should be the default settings tab')
  await page.waitForTimeout(260)
  const defaultSettingsRatio = await page.evaluate(() => {
    const card = document.querySelector('.settings-card').getBoundingClientRect()
    return (card.width * card.height) / (window.innerWidth * window.innerHeight)
  })
  assert.ok(
    defaultSettingsRatio > 0.64 && defaultSettingsRatio < 0.69,
    `settings dialog should occupy about two thirds of the main window: ${defaultSettingsRatio}`,
  )
  const deeplDialogBox = await page.locator('.settings-card').boundingBox()
  await page.getByTestId('settings-tab-anthropic').click()
  const anthropicDialogBox = await page.locator('.settings-card').boundingBox()
  await page.getByTestId('settings-tab-microsoft').click()
  const microsoftDialogBox = await page.locator('.settings-card').boundingBox()
  await page.getByTestId('settings-tab-openrouter').click()
  const openRouterDialogBox = await page.locator('.settings-card').boundingBox()
  assert.ok(
    deeplDialogBox &&
      anthropicDialogBox &&
      microsoftDialogBox &&
      openRouterDialogBox &&
      Math.abs(deeplDialogBox.height - anthropicDialogBox.height) < 1 &&
      Math.abs(deeplDialogBox.height - microsoftDialogBox.height) < 1 &&
      Math.abs(deeplDialogBox.height - openRouterDialogBox.height) < 1,
    `settings dialog height must be uniform (deepl ${deeplDialogBox?.height}, anthropic ${anthropicDialogBox?.height}, microsoft ${microsoftDialogBox?.height}, openrouter ${openRouterDialogBox?.height})`,
  )
  assert.equal(await page.locator('.provider-nav-item').count(), 11)
  const navIds = await page.locator('.provider-nav-item').evaluateAll((items) =>
    items.map((item) => item.dataset.testid.replace('settings-tab-', '')),
  )
  assert.deepEqual(navIds, [
    'deepl',
    'microsoft',
    'google_translate',
    'deepseek',
    'glm',
    'openai',
    'anthropic',
    'google',
    'qwen',
    'openrouter',
    'custom',
  ])
  for (const removed of ['free', 'doubao', 'hunyuan', 'ernie', 'zhipu']) {
    assert.equal(await page.getByTestId(`settings-tab-${removed}`).count(), 0, `${removed} must be removed from the provider list`)
  }
  assert.equal(await page.locator('.dialog-heading p').count(), 0, 'settings header subtitle must be removed')
  assert.equal(await page.locator('[title]').count(), 0, 'settings dialog must not use hover tooltip attributes')
  await page.getByTestId('settings-tab-deepl').click()
  const deeplInitialText = await page.locator('.provider-panel').innerText()
  assert.doesNotMatch(deeplInitialText, /DeepL 官方翻译 API/)
  assert.doesNotMatch(deeplInitialText, /免费\/Developer Key 使用/)
  assert.doesNotMatch(deeplInitialText, /保存后，在右上角模型菜单/)
  assert.match(deeplInitialText, /一次性 100 万字符免费额度/)
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0, 'DeepL helper texts must be removed')
  assert.equal(await page.locator('.provider-panel .info-panel').count(), 1, 'DeepL info panel must stay')
  assert.equal(await page.getByTestId('provider-api-key').getAttribute('type'), 'password')
  assert.equal(await page.locator('.provider-panel .input-action').count(), 0, 'API Key eye toggle must be removed')
  const testTrigger = page.getByTestId('provider-test-button')
  assert.equal(await testTrigger.locator('.icon').count(), 0, 'test connection button must not show an icon')
  assert.equal((await testTrigger.innerText()).trim(), '测试连接')
  assert.equal(await page.locator('.provider-test-row').count(), 0, 'old bottom test row must be removed')
  const testTriggerStyle = await testTrigger.evaluate((element) => {
    const row = element.closest('.field-label-row')
    const label = row?.querySelector('label')
    const style = getComputedStyle(element)
    const probe = document.createElement('span')
    probe.style.backgroundColor = 'var(--accent-soft-2)'
    probe.style.color = 'var(--accent-strong)'
    document.body.appendChild(probe)
    const expectedBg = getComputedStyle(probe).backgroundColor
    const expectedFg = getComputedStyle(probe).color
    probe.remove()
    const box = element.getBoundingClientRect()
    const labelBox = label?.getBoundingClientRect()
    return {
      inLabelRow: Boolean(row),
      sameRow: labelBox ? Math.abs(box.top + box.height / 2 - (labelBox.top + labelBox.height / 2)) <= 2 : false,
      isBadgeAction: element.classList.contains('badge-action'),
      borderWidth: style.borderTopWidth,
      bg: style.backgroundColor,
      fg: style.color,
      expectedBg,
      expectedFg,
      radius: parseFloat(style.borderRadius),
    }
  })
  assert.equal(testTriggerStyle.inLabelRow, true, 'test connection must sit in the API Key label row')
  assert.equal(testTriggerStyle.sameRow, true)
  assert.equal(testTriggerStyle.isBadgeAction, true)
  assert.ok(['0px', '0'].includes(testTriggerStyle.borderWidth), `test connection must be borderless: ${JSON.stringify(testTriggerStyle)}`)
  assert.equal(testTriggerStyle.bg, testTriggerStyle.expectedBg, 'test connection must use theme accent soft color')
  assert.equal(testTriggerStyle.fg, testTriggerStyle.expectedFg, 'test connection must use theme accent strong color')
  assert.ok(testTriggerStyle.radius >= 999, 'test connection badge should be pill-shaped like the saved badge')
  moonTestButton = testTriggerStyle

  await page.getByTestId('settings-tab-deepseek').click()
  const deepseekEmptyText = await page.locator('.provider-panel').innerText()
  assert.doesNotMatch(deepseekEmptyText, /DeepSeek 开放平台官方 API/)
  assert.doesNotMatch(deepseekEmptyText, /同步模型需要 API Key/)
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0, 'LLM helper texts must be removed')
  assert.equal(await page.locator('.provider-panel .info-panel').count(), 0)
  assert.equal(await page.getByTestId('provider-model-add-button').count(), 0, 'Add model button must be removed')
  assert.equal(await page.locator('.selected-models-empty').count(), 0, 'old empty model hint must be removed')
  assert.equal(await page.getByTestId('provider-models-count').count(), 0, 'old model counter must be removed')
  assert.equal(await page.locator('.provider-panel .provider-test-row').count(), 0)
  assert.equal((await page.locator('.model-field .field-label-row label').innerText()).trim(), '模型')
  const syncButton = page.getByTestId('provider-models-fetch')
  assert.equal((await syncButton.innerText()).trim(), '同步模型')
  assert.equal(await syncButton.locator('.icon').count(), 0, 'sync models action must be text only')
  assert.equal(await syncButton.evaluate((element) => element.classList.contains('badge-action')), true)
  assert.equal(await page.locator('.model-input-shell [data-testid="provider-model-add-input"]').count(), 1)
  assert.equal(await page.locator('.model-field .provider-test-button').count(), 0)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/deepseek`)
  await page.getByTestId('provider-api-key').fill(DEEPSEEK_API_KEY)
  assert.equal(await page.getByTestId('provider-api-key').getAttribute('type'), 'password', 'API Key must stay masked')
  assert.equal(await page.locator('.provider-panel .input-action').count(), 0)
  await waitForText(page.locator('.field-label-actions .saved-badge'), '保存时更新')
  const badgeOrder = await page.evaluate(() => {
    const badge = document.querySelector('.field-label-actions .saved-badge').getBoundingClientRect()
    const button = document.querySelector('[data-testid="provider-test-button"]').getBoundingClientRect()
    return { buttonAfterBadge: button.left >= badge.right - 0.5 }
  })
  assert.equal(badgeOrder.buttonAfterBadge, true, 'test connection must sit to the right of the saved badge')

  await page.getByTestId('provider-models-fetch').click()
  await page.getByTestId('model-dropdown').waitFor({ state: 'visible' })
  await page.locator('[data-testid="provider-model-option"]').first().waitFor({ state: 'visible', timeout: 15000 })
  assert.equal(await page.locator('[data-testid="provider-model-option"]').count(), 6)
  await page.locator('[data-testid="provider-model-option"][data-model="deepseek-chat"]').click()
  await waitForSettingsFile(
    userDataDir,
    (raw) => /"encryptedApiKey": "[A-Za-z0-9+/=]+"/.test(raw) && raw.includes('deepseek-chat'),
  )
  for (const model of ['deepseek-reasoner', 'deepseek-extra']) {
    await page.locator(`[data-testid="provider-model-option"][data-model="${model}"]`).click()
  }
  assert.equal(await page.locator('[data-testid="provider-model-remove"]').count(), 3, 'up to three models may be selected')
  assert.equal(
    await page.locator('[data-testid="provider-model-option"][data-model="deepseek-coder"]').isDisabled(),
    true,
    'a fourth model must not be selectable',
  )
  assert.equal(
    await page.locator('[data-testid="provider-model-option"][data-model="deepseek-chat"]').getAttribute('aria-selected'),
    'true',
  )
  await page.getByTestId('provider-test-button').click()
  assert.equal(await page.getByTestId('test-model-dialog').count(), 0, 'test connection must not open a model selection dialog')
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.match(await page.getByTestId('settings-result').innerText(), /3 个模型均可用/)
  assert.equal(await page.getByTestId('settings-result-check').count(), 3)
  const deepseekTestModels = mock.chatRequests.slice(-3).map((request) => request.body.model).sort()
  assert.deepEqual(deepseekTestModels, ['deepseek-chat', 'deepseek-extra', 'deepseek-reasoner'])
  await page.waitForTimeout(250)
  assert.equal(await page.getByTestId('settings-save').count(), 0, 'settings dialog auto-saves without a save button')
  const autoSavedRaw = await waitForSettingsFile(
    userDataDir,
    (raw) =>
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 1 &&
      raw.includes('deepseek-chat') &&
      raw.includes('deepseek-reasoner') &&
      raw.includes('deepseek-extra'),
  )
  assert.equal(autoSavedRaw.includes(DEEPSEEK_API_KEY), false, 'auto-saved API key must not be plaintext')
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await waitForText(page.getByTestId('model-switcher'), 'deepseek-chat')
  await dismissToast(page)

  const settingsRaw = fs.readFileSync(path.join(userDataDir, 'settings.json'), 'utf8')
  assert.equal(settingsRaw.includes(DEEPSEEK_API_KEY), false, 'API key must not be stored in plaintext')
  assert.match(settingsRaw, /"version": 2/)
  assert.match(settingsRaw, /"encryptedApiKey": "[A-Za-z0-9+/=]+"/)
  assert.equal(settingsRaw.includes('"free"'), false, 'free translation settings must not be persisted')
  assert.match(settingsRaw, new RegExp(`${mock.baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/mock/deepseek`))
  assert.equal((settingsRaw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length, 1)
  const localStorageDump = await page.evaluate(() => JSON.stringify(localStorage))
  assert.equal(localStorageDump.includes(DEEPSEEK_API_KEY), false, 'API key must not be in renderer storage')
  console.log('[e2e] multi-provider settings auto-saved, keys encrypted at rest')

  // Language menu contains Traditional Chinese and uses a custom, theme-aware listbox.
  await page.getByTestId('target-language').click()
  await page.getByTestId('target-language-menu').waitFor({ state: 'visible' })
  assert.equal(await page.locator('[data-testid^="target-language-option-"]').count(), 16)
  assert.equal(await page.getByTestId('target-language-option-zh-TW').count(), 1)
  assert.match(await page.getByTestId('target-language-option-zh-TW').innerText(), /繁體中文/)
  await page.keyboard.press('Escape')
  await page.getByTestId('target-language-menu').waitFor({ state: 'hidden' })

  // DeepSeek translation: Enter submits (no submit button), prompt wrapping, temperature and copy actions.
  assert.equal(await page.getByTestId('translate-submit').count(), 0, 'submit button is removed; Enter starts translation')
  await page.getByTestId('composer-input').fill(DEEPSEEK_SHORT_INPUT)
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), DEEPSEEK_SHORT_OUTPUT)
  assert.equal(await page.getByTestId('composer-input').inputValue(), DEEPSEEK_SHORT_INPUT, 'input must be preserved')
  assert.equal((await page.locator('.result-panel').innerText()).includes(DEEPSEEK_SHORT_INPUT), false, 'result panel must not repeat the source')
  const deepseekFooter = await page.getByTestId('result-footer').innerText()
  assert.match(deepseekFooter, /204 Tokens/)
  assert.doesNotMatch(deepseekFooter, /deepseek-chat|外贸短句|单段|完整翻译/, 'result footer should only show token usage')
  const translateRequest = mock.chatRequests.at(-1)
  assert.equal(translateRequest.body.model, 'deepseek-chat')
  assert.equal(translateRequest.headers.authorization, `Bearer ${DEEPSEEK_API_KEY}`)
  assert.equal(translateRequest.body.temperature, 0.1)
  assert.ok(translateRequest.body.max_tokens >= 1024, 'translation must leave enough output budget')
  assert.match(translateRequest.body.messages[0].content, /你是经验丰富的外贸业务语言专家/)
  assert.match(translateRequest.body.messages[0].content, /本次任务：翻译/)
  assert.match(translateRequest.body.messages[0].content, /English/)
  assert.match(translateRequest.body.messages[0].content, /last price \/ best price 指最低价（底价）/)
  assert.match(translateRequest.body.messages[0].content, /check the goods 指验货/)
  assert.equal(translateRequest.body.messages[1].content, `<text>\n${DEEPSEEK_SHORT_INPUT}\n</text>`)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  assert.equal(
    await page.locator('.history-meta, .history-pair, .history-time, .history-group-label').count(),
    0,
    'history items must not show language pairs, relative times, or time groups',
  )
  const firstHistoryText = await page.locator('[data-testid="history-item"]').first().innerText()
  assert.match(firstHistoryText, /请报 100 件的最优价格/)
  assert.match(firstHistoryText, /Please quote your best price for 100 pcs/)
  assert.doesNotMatch(firstHistoryText, /→|English|中文|分钟前|刚刚/)
  await dismissToast(page)
  await page.getByTestId('copy-source').click()
  assert.equal(await readClipboard(app), DEEPSEEK_SHORT_INPUT, 'copy source should copy the full original')
  await page.getByTestId('copy-result').click()
  assert.equal(await readClipboard(app), DEEPSEEK_SHORT_OUTPUT, 'copy result should copy the full translation')
  await dismissToast(page)
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(docsDir, 'preview-light.png') })
  console.log('[e2e] DeepSeek translation prompts, temperature, retained input and copy buttons verified')

  // Swapping languages also swaps the source and result content between the two panels.
  await page.getByTestId('swap-languages').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  await page.waitForTimeout(350)
  assert.equal(await page.getByTestId('composer-input').inputValue(), DEEPSEEK_SHORT_OUTPUT)
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), DEEPSEEK_SHORT_INPUT)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1, 'swap must not add a history item')
  await page.getByTestId('swap-languages').click()
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  await page.waitForTimeout(350)
  assert.equal(await page.getByTestId('composer-input').inputValue(), DEEPSEEK_SHORT_INPUT)
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), DEEPSEEK_SHORT_OUTPUT)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1, 'swap back must not add a history item')
  console.log('[e2e] language swap also swaps left/right content verified')

  // Anthropic provider: Messages API dialect, x-api-key headers and thinking blocks ignored.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-anthropic').click()
  assert.equal(await page.getByTestId('provider-base-url').inputValue(), 'https://api.anthropic.com/v1')
  const anthropicPanelText = await page.locator('.provider-panel').innerText()
  assert.doesNotMatch(anthropicPanelText, /Anthropic 官方 Claude API/)
  assert.doesNotMatch(anthropicPanelText, /\/messages、\/models/)
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/anthropic`)
  await page.getByTestId('provider-api-key').fill(ANTHROPIC_API_KEY)
  await page.getByTestId('provider-models-fetch').click()
  await page.locator('[data-testid="provider-model-option"]').first().waitFor({ state: 'visible', timeout: 15000 })
  assert.equal(await page.locator('[data-testid="provider-model-option"]').count(), 2)
  await page.locator('[data-testid="provider-model-option"][data-model="claude-sonnet-5-6"]').click()
  await page.getByTestId('provider-test-button').click()
  assert.equal(await page.getByTestId('test-model-dialog').count(), 0, 'test connection must not open a model selection dialog')
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.equal(mock.anthropicRequests.at(-1).url, '/mock/anthropic/messages')
  assert.equal(mock.anthropicRequests.at(-1).body.model, 'claude-sonnet-5-6')
  assert.equal(mock.anthropicRequests.at(-1).headers['x-api-key'], ANTHROPIC_API_KEY)
  assert.equal(mock.anthropicRequests.at(-1).headers['anthropic-version'], '2023-06-01')
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-anthropic.png') })
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"anthropic"') &&
      raw.includes('claude-sonnet-5-6') &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 2,
  )
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="anthropic"][data-model="claude-sonnet-5-6"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'claude-sonnet-5-6')
  await page.getByTestId('composer-input').fill(ANTHROPIC_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), ANTHROPIC_OUTPUT)
  const anthropicFooter = await page.getByTestId('result-footer').innerText()
  assert.match(anthropicFooter, /42 Tokens/)
  const anthropicRequest = mock.anthropicRequests.at(-1)
  assert.equal(anthropicRequest.body.model, 'claude-sonnet-5-6')
  assert.equal(anthropicRequest.body.temperature, 0.1)
  assert.ok(Number(anthropicRequest.body.max_tokens) >= 1024)
  assert.match(anthropicRequest.body.system, /本次任务：翻译/)
  assert.match(anthropicRequest.body.system, /English/)
  assert.equal(anthropicRequest.body.messages[0].role, 'user')
  assert.equal(anthropicRequest.body.messages[0].content, `<text>\n${ANTHROPIC_INPUT}\n</text>`)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 2)
  await dismissToast(page)
  console.log('[e2e] Anthropic Messages API headers, thinking blocks and translation verified')

  // Return to DeepSeek for the DeepL and error checks.
  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="deepseek"][data-model="deepseek-chat"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'deepseek-chat')

  // DeepL: dedicated character-billed API, no model catalog, key encrypted at rest.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-deepl').click()
  assert.equal(await page.getByTestId('provider-base-url').inputValue(), 'https://api-free.deepl.com')
  assert.equal(await page.getByTestId('provider-models-fetch').count(), 0, 'DeepL should not expose a model catalog')
  const deeplPanelZh = await page.locator('.provider-panel').innerText()
  assert.match(deeplPanelZh, /一次性 100 万字符免费额度/, 'DeepL quota copy must mention the one-time 1M Developer allowance')
  assert.match(deeplPanelZh, /每月 50 万字符/, 'DeepL quota copy must mention the legacy monthly 500K API Free allowance')
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/deepl`)
  await page.getByTestId('provider-api-key').fill(DEEPL_API_KEY)
  await page.getByTestId('provider-test-button').click()
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'deepl')
  assert.equal(mock.dedicatedRequests.at(-1).headers.authorization, `DeepL-Auth-Key ${DEEPL_API_KEY}`)
  assert.deepEqual(mock.dedicatedRequests.at(-1).body.text, ['你好'])
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-deepl.png') })
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"deepl"') &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 3,
  )
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)
  const settingsWithDeepL = fs.readFileSync(path.join(userDataDir, 'settings.json'), 'utf8')
  assert.equal(settingsWithDeepL.includes(DEEPL_API_KEY), false)
  assert.match(settingsWithDeepL, /"deepl"/)
  assert.equal((settingsWithDeepL.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length, 3)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  const deeplModelMenuText = await page.getByTestId('model-menu').innerText()
  assert.doesNotMatch(
    deeplModelMenuText,
    /按字符计费|Billed per character/,
    'model menu must not show per-character billing subtitles',
  )
  await page.locator('[data-testid="model-option"][data-provider="deepl"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'DeepL')
  await page.getByTestId('composer-input').fill(DEEPL_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), DEEPL_SHORT_OUTPUT)
  const deeplFooter = await page.getByTestId('result-footer').innerText()
  assert.match(deeplFooter, /按字符计费/)
  assert.doesNotMatch(deeplFooter, /DeepL/)
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'deepl')
  assert.deepEqual(mock.dedicatedRequests.at(-1).body.text, [DEEPL_INPUT])
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 3)
  await dismissToast(page)
  console.log('[e2e] DeepL API key, connection test, language codes and translation verified')

  // Microsoft Translator: dedicated API with an extra optional Region field.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-microsoft').click()
  assert.equal((await page.getByTestId('settings-tab-microsoft').innerText()).trim(), '微软翻译')
  assert.equal((await page.locator('.provider-title-row h3').innerText()).trim(), '微软翻译')
  assert.equal(
    await page.getByTestId('provider-base-url').inputValue(),
    'https://api.cognitive.microsofttranslator.com',
  )
  assert.equal(await page.getByTestId('provider-models-fetch').count(), 0, 'Microsoft Translator should not expose a model catalog')
  assert.equal((await page.locator('label[for="provider-region"]').innerText()).trim(), '区域', 'Chinese UI must label Region as 区域')
  const microsoftPanelZh = await page.locator('.provider-panel').innerText()
  assert.match(microsoftPanelZh, /免费层 F0 每月 200 万字符/)
  assert.doesNotMatch(microsoftPanelZh, /区域型或多服务资源必须填写与 Azure 资源一致的 Region；全局资源可留空/)
  assert.doesNotMatch(microsoftPanelZh, /发送一次“你好”到英文的极小测试请求/)
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/microsoft`)
  await page.getByTestId('provider-api-key').fill(MICROSOFT_API_KEY)
  await page.getByTestId('provider-region').fill('eastasia')
  await page.getByTestId('provider-test-button').click()
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'microsoft')
  assert.equal(mock.dedicatedRequests.at(-1).headers['ocp-apim-subscription-key'], MICROSOFT_API_KEY)
  assert.equal(mock.dedicatedRequests.at(-1).headers['ocp-apim-subscription-region'], 'eastasia')
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-microsoft.png') })
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"microsoft"') &&
      raw.includes('"region": "eastasia"') &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 4,
  )
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)
  const settingsWithMicrosoft = fs.readFileSync(path.join(userDataDir, 'settings.json'), 'utf8')
  assert.equal(settingsWithMicrosoft.includes(MICROSOFT_API_KEY), false, 'Microsoft key must not be stored in plaintext')
  assert.match(settingsWithMicrosoft, /"region": "eastasia"/)
  assert.equal((settingsWithMicrosoft.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length, 4)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="microsoft"]').click()
  await waitForText(page.getByTestId('model-switcher'), '微软翻译')
  await page.getByTestId('composer-input').fill(DEEPSEEK_SHORT_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), MICROSOFT_SHORT_OUTPUT)
  const microsoftFooter = await page.getByTestId('result-footer').innerText()
  assert.match(microsoftFooter, /按字符计费/)
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'microsoft')
  assert.ok(mock.dedicatedRequests.at(-1).url.includes('from=zh-Hans'))
  assert.ok(mock.dedicatedRequests.at(-1).url.includes('to=en'))
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 4)
  await dismissToast(page)
  console.log('[e2e] Microsoft Translator key, Region, connection test and translation verified')

  // Google Translate: dedicated machine translation placed right after Microsoft Translator.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-google_translate').click()
  assert.equal(await page.getByTestId('provider-base-url').inputValue(), 'https://translation.googleapis.com')
  assert.equal(await page.getByTestId('provider-models-fetch').count(), 0, 'Google Translate should not expose a model catalog')
  assert.equal(await page.getByTestId('provider-region').count(), 0, 'Google Translate has no Region field')
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  assert.equal(await page.locator('.provider-panel .info-panel').count(), 1)
  const googleTranslatePanelZh = await page.locator('.provider-panel').innerText()
  assert.match(googleTranslatePanelZh, /50 万字符免费/)
  assert.match(googleTranslatePanelZh, /超出免费额度后按字符计费/)
  assert.match(googleTranslatePanelZh, /Cloud Translation API/)
  assert.doesNotMatch(googleTranslatePanelZh, /Google Cloud Translation Basic v2，按字符计费/)
  assert.doesNotMatch(googleTranslatePanelZh, /应用会自动追加 \/language\/translate\/v2/)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/google_translate`)
  await page.getByTestId('provider-api-key').fill(GOOGLE_TRANSLATE_API_KEY)
  await page.getByTestId('provider-test-button').click()
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'google_translate')
  assert.equal(mock.dedicatedRequests.at(-1).headers['x-goog-api-key'], GOOGLE_TRANSLATE_API_KEY)
  assert.equal(mock.dedicatedRequests.at(-1).body.q, '你好')
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-google-translate.png') })
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"google_translate"') &&
      raw.includes(GOOGLE_TRANSLATE_API_KEY) === false &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 5,
  )
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="google_translate"]').click()
  await waitForText(page.getByTestId('model-switcher'), '谷歌翻译')
  await page.getByTestId('composer-input').fill(GOOGLE_TRANSLATE_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), GOOGLE_TRANSLATE_OUTPUT)
  assert.match(await page.getByTestId('result-footer').innerText(), /按字符计费/)
  assert.equal(mock.dedicatedRequests.at(-1).provider, 'google_translate')
  assert.equal(mock.dedicatedRequests.at(-1).body.q, GOOGLE_TRANSLATE_INPUT)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 5)
  await dismissToast(page)
  console.log('[e2e] Google Translate API key, connection test, headers and translation verified')

  // Gemini: OpenAI-compatible LLM placed after Anthropic.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-google').click()
  assert.equal(
    await page.getByTestId('provider-base-url').inputValue(),
    'https://generativelanguage.googleapis.com/v1beta/openai',
  )
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  assert.equal(await page.getByTestId('provider-model-add-button').count(), 0)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/google`)
  await page.getByTestId('provider-api-key').fill(GOOGLE_API_KEY)
  await page.getByTestId('provider-models-fetch').click()
  await page.locator('[data-testid="provider-model-option"]').first().waitFor({ state: 'visible', timeout: 15000 })
  assert.equal(await page.locator('[data-testid="provider-model-option"]').count(), 3)
  await page.locator('[data-testid="provider-model-option"][data-model="gemini-2.5-flash"]').click()
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"google"') &&
      raw.includes('gemini-2.5-flash') &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 6,
  )
  await page.getByTestId('provider-test-button').click()
  assert.equal(await page.getByTestId('test-model-dialog').count(), 0, 'test connection must not open a model selection dialog')
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.equal(mock.chatRequests.at(-1).provider, 'google')
  assert.equal(mock.chatRequests.at(-1).headers.authorization, `Bearer ${GOOGLE_API_KEY}`)
  assert.equal(mock.chatRequests.at(-1).body.model, 'gemini-2.5-flash')
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-google.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="google"][data-model="gemini-2.5-flash"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'gemini-2.5-flash')
  await page.getByTestId('composer-input').fill(GOOGLE_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), GOOGLE_OUTPUT)
  assert.equal(mock.chatRequests.at(-1).provider, 'google')
  assert.equal(mock.chatRequests.at(-1).body.model, 'gemini-2.5-flash')
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 6)
  await dismissToast(page)
  console.log('[e2e] Gemini key, model sync, connection test and translation verified')

  // Qwen: list follows Google, manual multi-model entry with semicolons and checkbox sync.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-qwen').click()
  assert.equal(
    await page.getByTestId('provider-base-url').inputValue(),
    'https://dashscope.aliyuncs.com/compatible-mode/v1',
  )
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/qwen`)
  await page.getByTestId('provider-api-key').fill(QWEN_API_KEY)
  const qwenModelInput = page.getByTestId('provider-model-add-input')
  await qwenModelInput.fill('qwen-max; qwen-plus；qwen-turbo')
  await qwenModelInput.press('Enter')
  assert.equal(await qwenModelInput.inputValue(), '', 'model input must clear after Enter saves models')
  assert.equal(await page.locator('[data-testid="provider-model-remove"]').count(), 3)
  assert.deepEqual(
    await page.locator('[data-testid="provider-model-remove"]').evaluateAll((items) => items.map((item) => item.dataset.model)),
    ['qwen-max', 'qwen-plus', 'qwen-turbo'],
  )
  await waitForSettingsFile(
    userDataDir,
    (raw) =>
      raw.includes('"qwen"') &&
      raw.includes('qwen-max') &&
      raw.includes('qwen-plus') &&
      raw.includes('qwen-turbo') &&
      (raw.match(/"encryptedApiKey": "[A-Za-z0-9+/=]+"/g) || []).length === 7,
  )
  await page.getByTestId('provider-models-fetch').click()
  await page.getByTestId('model-dropdown').waitFor({ state: 'visible' })
  await page.locator('[data-testid="provider-model-option"]').first().waitFor({ state: 'visible', timeout: 15000 })
  assert.equal(await page.locator('[data-testid="provider-model-option"]').count(), 4)
  assert.equal(
    await page.locator('[data-testid="provider-model-option"][data-model="qwen-max"]').getAttribute('aria-selected'),
    'true',
    'manually entered models must show as checked after syncing',
  )
  assert.equal(
    await page.locator('[data-testid="provider-model-option"][data-model="qwen-long"]').isDisabled(),
    true,
    'a fourth model must not be selectable',
  )
  await page.getByTestId('provider-test-button').click()
  assert.equal(await page.getByTestId('test-model-dialog').count(), 0, 'test connection must not open a model selection dialog')
  await waitForText(page.getByTestId('settings-result'), '连接成功')
  assert.match(await page.getByTestId('settings-result').innerText(), /3 个模型均可用/)
  const qwenTestRequests = mock.chatRequests.slice(-3)
  assert.deepEqual(
    qwenTestRequests.map((request) => request.body.model).sort(),
    ['qwen-max', 'qwen-plus', 'qwen-turbo'],
  )
  assert.ok(qwenTestRequests.every((request) => request.provider === 'qwen'))
  assert.ok(qwenTestRequests.every((request) => request.headers.authorization === `Bearer ${QWEN_API_KEY}`))
  await page.waitForTimeout(200)
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-qwen.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await dismissToast(page)

  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="qwen"][data-model="qwen-max"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'qwen-max')
  await page.getByTestId('composer-input').fill(QWEN_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), QWEN_OUTPUT)
  assert.equal(mock.chatRequests.at(-1).provider, 'qwen')
  assert.equal(mock.chatRequests.at(-1).body.model, 'qwen-max')
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 7)
  await dismissToast(page)
  console.log('[e2e] Qwen key, semicolon model entry, checkbox sync, connection test and translation verified')

  // Return to DeepSeek for the remaining long-text, history and restart assertions.
  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  await page.locator('[data-testid="model-option"][data-provider="deepseek"][data-model="deepseek-chat"]').click()
  await waitForText(page.getByTestId('model-switcher'), 'deepseek-chat')

  // Interface language switch: English brand, menus, DeepL quota copy and per-workspace default languages.
  await page.getByTestId('language-switcher').click()
  await waitForText(page.locator('.titlebar-name'), 'Trade Reply')
  assert.equal(await page.locator('[data-testid="language-switcher"]').getAttribute('data-ui-lang'), 'en')
  assert.equal((await page.getByTestId('language-switcher').innerText()).trim(), 'EN')
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  const englishWorkspaceLabels = (await page.locator('.workspace-tab').allInnerTexts()).map((label) => label.trim())
  assert.deepEqual(englishWorkspaceLabels, ['Translate', 'Email', 'Message'])
  const englishWorkspaceLayout = await page.evaluate(() => {
    const sidebar = document.querySelector('.sidebar').getBoundingClientRect()
    const switcher = document.querySelector('.workspace-switch')
    const tabs = [...document.querySelectorAll('.workspace-tab')].map((element) => element.getBoundingClientRect())
    return {
      insideSidebar: tabs.every((tab) => tab.left >= sidebar.left - 0.5 && tab.right <= sidebar.right - 0.5),
      noOverflow: switcher.scrollWidth <= switcher.clientWidth + 1,
      fitsRows: window.matchMedia('(max-width: 700px)').matches ||
        new Set(tabs.map((tab) => Math.round(tab.top))).size === 1,
    }
  })
  assert.deepEqual(
    englishWorkspaceLayout,
    { insideSidebar: true, noOverflow: true, fitsRows: true },
    `English workspace tabs must stay inside the compact sidebar: ${JSON.stringify(englishWorkspaceLayout)}`,
  )
  await page.getByTestId('new-translation').click()
  await waitForText(page.getByTestId('result-empty'), 'Enter content to start translating')
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await waitForText(page.locator('#settings-title'), 'Models & APIs')
  assert.equal(await page.locator('.dialog-heading p').count(), 0, 'settings header subtitle must stay removed in English UI')
  await page.getByTestId('settings-tab-deepl').click()
  const deeplPanelEn = await page.locator('.provider-panel').innerText()
  assert.match(deeplPanelEn, /one-time allowance of 1,000,000 characters/)
  assert.match(deeplPanelEn, /legacy API Free accounts keep 500,000 characters per month/)
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0)
  assert.equal((await page.getByTestId('provider-test-button').innerText()).trim(), 'Test connection')
  assert.match(await page.locator('.field-label-actions .saved-badge').innerText(), /Saved encrypted/)
  await page.getByTestId('settings-tab-microsoft').click()
  assert.equal((await page.getByTestId('settings-tab-microsoft').innerText()).trim(), 'Microsoft Translate')
  assert.equal((await page.locator('.provider-title-row h3').innerText()).trim(), 'Microsoft Translate')
  assert.equal((await page.locator('label[for="provider-region"]').innerText()).trim(), 'Region')
  const microsoftPanelEn = await page.locator('.provider-panel').innerText()
  assert.match(microsoftPanelEn, /Microsoft Translate/)
  assert.match(microsoftPanelEn, /2,000,000 characters per month/)
  await page.getByTestId('settings-tab-google_translate').click()
  const googleTranslatePanelEn = await page.locator('.provider-panel').innerText()
  assert.match(googleTranslatePanelEn, /500,000 free characters per month/)
  assert.match(googleTranslatePanelEn, /billed per character/)
  await page.getByTestId('settings-tab-deepl').click()
  await scrollSettingsPanelToTop(page)
  await page.screenshot({ path: path.join(docsDir, 'settings-deepl-en.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(docsDir, 'preview-en.png') })
  await page.getByTestId('workspace-email').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  await waitForText(page.getByTestId('email-empty-ready'), 'Enter content to start optimizing')
  await page.getByTestId('workspace-message').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  await waitForText(page.getByTestId('message-empty-ready'), 'Enter content to write a reply')
  await page.getByTestId('workspace-translate').click()
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  assert.equal(await page.evaluate(() => document.title), 'Trade Reply')
  // Tray menu follows the selected interface language.
  assert.equal(await page.evaluate(() => window.desktop.window.close()), true)
  await waitForWindowVisibility(app, false)
  assert.equal(await page.evaluate(() => window.desktop.trayMenu.preview()), true)
  const trayPageEn = await waitForTrayPage(app.browser)
  await trayPageEn.getByTestId('tray-menu-panel').waitFor({ state: 'visible', timeout: 20000 })
  await waitForText(trayPageEn.getByTestId('tray-show'), 'Show main window')
  await waitForText(trayPageEn.getByTestId('tray-quit'), 'Quit Trade Reply')
  await waitForText(trayPageEn.locator('.tray-head strong'), 'Trade Reply')
  await trayPageEn.waitForTimeout(250)
  await trayPageEn.screenshot({ path: path.join(docsDir, 'tray-menu-en.png') })
  await trayPageEn.getByTestId('tray-show').click()
  await waitForWindowVisibility(app, true)
  await page.waitForTimeout(300)
  // Switch back to Chinese; the three workspaces reset to Chinese-interface defaults.
  await page.getByTestId('language-switcher').click()
  await waitForText(page.locator('.titlebar-name'), '外贸回复助手')
  assert.equal(await page.locator('[data-testid="language-switcher"]').getAttribute('data-ui-lang'), 'zh')
  assert.equal((await page.getByTestId('language-switcher').innerText()).trim(), 'CN')
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  await page.getByTestId('workspace-email').click()
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await waitForText(page.getByTestId('target-language'), 'English')
  await page.getByTestId('workspace-translate').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  await dismissToast(page)
  console.log('[e2e] Chinese/English UI, titlebar switch, per-workspace defaults and bilingual tray verified')

  // Detailed API error in the settings dialog.
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-openai').click()
  await page.getByTestId('provider-base-url').fill(`${mock.baseUrl}/mock/unauthorized`)
  await page.getByTestId('provider-api-key').fill('sk-bad')
  const openAiModelInput = page.getByTestId('provider-model-add-input')
  await openAiModelInput.fill('gpt-bad')
  await openAiModelInput.press('Enter')
  await page.locator('[data-testid="provider-model-remove"][data-model="gpt-bad"]').waitFor({ state: 'visible' })
  assert.equal(await openAiModelInput.inputValue(), '', 'Enter must clear the model input after saving')
  await page.getByTestId('provider-test-button').click()
  assert.equal(await page.getByTestId('test-model-dialog').count(), 0, 'test connection must not open a model selection dialog')
  const errorStrip = page.getByTestId('settings-result')
  await waitForText(errorStrip, 'HTTP 401')
  const errorText = await errorStrip.innerText()
  assert.match(errorText, /API Key/)
  assert.match(errorText, /Incorrect API key provided/)
  assert.match(errorText, /请检查 API Key 是否填写正确/)
  assert.match(errorText, /chat\/completions/)
  await page.getByRole('button', { name: '复制错误信息' }).click()
  const errorClipboard = await readClipboard(app)
  assert.match(errorClipboard, /HTTP 状态码：401/)
  assert.match(errorClipboard, /Incorrect API key provided/)
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(docsDir, 'settings-error.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  console.log('[e2e] detailed API error and error copy verified')

  // Dark mode (merged into the appearance/color menu) language menu readability + Traditional Chinese translation.
  await page.getByTestId('appearance-switcher').click()
  await page.getByTestId('appearance-menu').waitFor({ state: 'visible' })
  await page.getByTestId('appearance-option-dark').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.getByTestId('target-language').click()
  await page.getByTestId('target-language-menu').waitFor({ state: 'visible' })
  const contrast = await page.evaluate(() => {
    const menu = document.querySelector('[data-testid="target-language-menu"]')
    const option = menu.querySelector('[role="option"]')
    const parse = (value) => (value.match(/[\d.]+/g) || []).map(Number)
    const luminance = (rgb) => {
      const colors = rgb.slice(0, 3).map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * colors[0] + 0.7152 * colors[1] + 0.0722 * colors[2]
    }
    const bg = parse(getComputedStyle(menu).backgroundColor)
    const fg = parse(getComputedStyle(option).color)
    const l1 = luminance(bg)
    const l2 = luminance(fg)
    return {
      bg: getComputedStyle(menu).backgroundColor,
      fg: getComputedStyle(option).color,
      ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05),
    }
  })
  assert.ok(contrast.ratio >= 4.5, `dark dropdown contrast too low: ${JSON.stringify(contrast)}`)
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(docsDir, 'menu-dark.png') })
  await page.getByTestId('target-language-option-zh-TW').click()
  await waitForText(page.getByTestId('target-language'), '繁體中文')
  await page.getByTestId('source-language').click()
  await page.getByTestId('source-language-option-en').click()
  await waitForText(page.getByTestId('source-language'), 'English')
  await page.getByTestId('composer-input').fill(TRADITIONAL_INPUT)
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), TRADITIONAL_OUTPUT)
  assert.equal(await page.getByTestId('composer-input').inputValue(), TRADITIONAL_INPUT)
  assert.match(mock.chatRequests.at(-1).body.messages[0].content, /Traditional Chinese/)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 8)
  await dismissToast(page)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(docsDir, 'preview-dark.png') })
  console.log(`[e2e] dark dropdown contrast ${contrast.ratio.toFixed(2)}:1 and zh-TW translation verified`)

  // Appearance menu also switches light tones; choosing a light tone returns to the light theme.
  await page.getByTestId('appearance-switcher').click()
  await page.getByTestId('appearance-menu').waitFor({ state: 'visible' })
  await page.getByTestId('appearance-option-moon').click()
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.tone === 'moon',
  )
  await page.getByTestId('appearance-switcher').click()
  await page.getByTestId('appearance-option-sage').click()
  await page.waitForFunction(() => document.documentElement.dataset.tone === 'sage')
  await page.getByTestId('appearance-switcher').click()
  await page.getByTestId('appearance-option-warm').click()
  await page.waitForFunction(() => document.documentElement.dataset.tone === 'warm')
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-deepl').click()
  const warmTestButton = await page.getByTestId('provider-test-button').evaluate((element) => {
    const style = getComputedStyle(element)
    const probe = document.createElement('span')
    probe.style.backgroundColor = 'var(--accent-soft-2)'
    probe.style.color = 'var(--accent-strong)'
    document.body.appendChild(probe)
    const expectedBg = getComputedStyle(probe).backgroundColor
    const expectedFg = getComputedStyle(probe).color
    probe.remove()
    return { bg: style.backgroundColor, fg: style.color, expectedBg, expectedFg }
  })
  assert.equal(warmTestButton.bg, warmTestButton.expectedBg, 'test connection reminder must follow the warm accent')
  assert.equal(warmTestButton.fg, warmTestButton.expectedFg, 'test connection reminder must follow the warm accent')
  assert.notEqual(warmTestButton.bg, moonTestButton.bg, 'test connection reminder color must change with the theme accent')
  assert.notEqual(warmTestButton.fg, moonTestButton.fg, 'test connection reminder color must change with the theme accent')
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  // Back to dark for the remaining tests and the restart persistence check.
  await page.getByTestId('appearance-switcher').click()
  await page.getByTestId('appearance-option-dark').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  console.log('[e2e] appearance menu (light tones + dark mode) verified')

  // Switch back to zh -> en for the long-text test.
  await page.getByTestId('source-language').click()
  await page.getByTestId('source-language-option-zh').click()
  await page.getByTestId('target-language').click()
  await page.getByTestId('target-language-option-en').click()
  await page.getByTestId('composer-input').fill(LONG_INPUT)
  const inputScrollable = await page.getByTestId('composer-input').evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      overflowY: style.overflowY,
      scrolls: element.scrollHeight > element.clientHeight,
    }
  })
  assert.ok(['auto', 'scroll'].includes(inputScrollable.overflowY))
  assert.equal(inputScrollable.scrolls, true, 'long source should scroll inside the input')
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), LONG_OUTPUT)
  const resultScrollable = await page.getByTestId('result-scroll').evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      overflowY: style.overflowY,
      scrolls: element.scrollHeight > element.clientHeight,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }
  })
  assert.ok(['auto', 'scroll'].includes(resultScrollable.overflowY))
  assert.equal(resultScrollable.scrolls, true, 'long result should scroll inside the result panel')
  const longFooter = await page.getByTestId('result-footer').innerText()
  assert.match(longFooter, /2,300 Tokens/)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 9)
  await dismissToast(page)
  await page.getByTestId('copy-result').click()
  assert.equal(await readClipboard(app), LONG_OUTPUT, 'copy result must copy the whole long translation')
  await page.waitForTimeout(300)
  await dismissToast(page)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(docsDir, 'preview-long.png') })
  console.log('[e2e] long input/result scrolling and full copy verified')

  // Email optimization workspace: four modes, AI-only model menu, history isolated from translation.
  await page.getByTestId('workspace-email').click()
  await page.getByTestId('email-mode-trigger').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('workspace-email').getAttribute('aria-selected'), 'true')
  assert.equal(await page.getByTestId('composer-input').inputValue(), '', 'switching workspace must clear the previous input')
  assert.equal(await page.getByTestId('result-text').count(), 0, 'switching workspace must clear the previous result')
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 0, 'email workspace must not show translation history')
  assert.match(await page.locator('.history-empty').innerText(), /优化过的邮件会保存在这里/)
  assert.equal(await page.getByTestId('source-language').count(), 1, 'email mode must offer a source language menu')
  assert.equal(await page.getByTestId('target-language').count(), 1, 'email mode must offer a target language menu')
  assert.match(await page.getByTestId('email-mode-trigger').innerText(), /更正式/, 'email mode should default to formal')
  assert.equal(await page.getByTestId('email-empty-ready').count(), 1, 'email mode should show the ready empty state')
  await page.getByTestId('email-mode-trigger').click()
  await page.getByTestId('email-mode-menu').waitFor({ state: 'visible' })
  assert.equal(await page.locator('[data-testid^="email-mode-"][role="option"]').count(), 4)
  await page.getByTestId('email-mode-polite').click()
  await waitForText(page.getByTestId('email-mode-trigger'), '更礼貌')
  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('model-option-free').count(), 0, 'free translation is removed')
  assert.equal(await page.locator('[data-testid="model-option"][data-provider="deepl"]').count(), 0)
  assert.equal(await page.locator('[data-testid="model-option"][data-provider="microsoft"]').count(), 0)
  const emailMenuProviders = await page
    .locator('[data-testid="model-option"]')
    .evaluateAll((items) => items.map((item) => item.dataset.provider))
  assert.ok(emailMenuProviders.includes('anthropic'), 'Anthropic must be selectable for AI workspaces')
  assert.ok(
    emailMenuProviders.indexOf('openai') === -1 ||
      emailMenuProviders.indexOf('anthropic') > emailMenuProviders.indexOf('openai'),
    `Anthropic must be listed after ChatGPT: ${JSON.stringify(emailMenuProviders)}`,
  )
  assert.ok(emailMenuProviders.includes('google'), 'Gemini must be selectable for AI workspaces')
  assert.ok(emailMenuProviders.includes('qwen'), 'Qwen must be selectable for AI workspaces')
  assert.ok(
    emailMenuProviders.indexOf('google') > emailMenuProviders.indexOf('anthropic') &&
      emailMenuProviders.indexOf('qwen') > emailMenuProviders.indexOf('google'),
    `Google must follow Anthropic and Qwen must follow Google: ${JSON.stringify(emailMenuProviders)}`,
  )
  await page.keyboard.press('Escape')
  await page.getByTestId('model-menu').waitFor({ state: 'hidden' })
  await page.getByTestId('composer-input').fill(EMAIL_INPUT)
  // English input in email mode is auto-detected and switches the source language to English.
  await waitForText(page.getByTestId('source-language'), 'English')
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), EMAIL_POLITE_OUTPUT)
  assert.equal(await page.getByTestId('composer-input').inputValue(), EMAIL_INPUT, 'email input must be preserved')
  assert.equal(await page.getByTestId('fact-warning').count(), 0, 'fact verification warning must be removed')
  assert.equal(await page.locator('.fact-warning').count(), 0, 'fact warning styles and nodes must be removed')
  const emailFooter = await page.getByTestId('result-footer').innerText()
  assert.match(emailFooter, /210 Tokens/)
  assert.doesNotMatch(emailFooter, /deepseek-chat/)
  const emailRequest = mock.chatRequests.at(-1)
  assert.equal(emailRequest.provider, 'deepseek')
  assert.equal(emailRequest.body.model, 'deepseek-chat')
  assert.equal(emailRequest.body.temperature, 0.3)
  assert.ok(emailRequest.body.max_tokens >= 1024, 'email optimization must leave enough output budget')
  assert.match(emailRequest.body.messages[0].content, /你是经验丰富的外贸业务语言专家/)
  assert.match(emailRequest.body.messages[0].content, /优化一封准备发给客户的邮件/)
  assert.match(emailRequest.body.messages[0].content, /礼貌、体贴/)
  assert.match(emailRequest.body.messages[0].content, /English/)
  assert.match(emailRequest.body.messages[0].content, /只改表达，不扩写内容/)
  assert.match(emailRequest.body.messages[0].content, /原文“会尽力”就只写会尽力/)
  assert.match(emailRequest.body.messages[0].content, /按沟通逻辑排顺序：先回应迟复等问题，再说主要事项/)
  assert.equal(emailRequest.body.messages[1].content, `<text>\n${EMAIL_INPUT}\n</text>`)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  assert.equal(await page.locator('[data-testid="history-item"]').first().getAttribute('data-kind'), 'email')
  const emailHistoryText = await page.locator('[data-testid="history-item"]').first().innerText()
  assert.match(emailHistoryText, /Hi Tom, the price for 300 pcs/)
  assert.doesNotMatch(emailHistoryText, /邮件优化|→|分钟前|刚刚/)
  assert.equal(await page.locator('.history-meta, .history-pair, .history-time, .history-group-label').count(), 0)
  await dismissToast(page)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(docsDir, 'email-optimize-dark.png') })
  console.log('[e2e] email optimization verified')

  // Message workspace: short, natural replies with isolated history and AI-only models.
  await page.getByTestId('workspace-message').click()
  await page.getByTestId('message-empty-ready').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('workspace-message').getAttribute('aria-selected'), 'true')
  assert.equal(await page.getByTestId('composer-input').inputValue(), '', 'switching workspace must clear the previous email input')
  assert.equal(await page.getByTestId('result-text').count(), 0, 'switching workspace must clear the previous email result')
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 0, 'message workspace must not show email or translation history')
  assert.match(await page.locator('.history-empty').innerText(), /消息回复会保存在这里/)
  assert.equal(await page.getByTestId('source-language').count(), 1, 'message mode must offer a source language menu')
  assert.equal(await page.getByTestId('target-language').count(), 1, 'message mode must offer a target language menu')
  assert.equal(await page.getByTestId('email-mode-trigger').count(), 0, 'message mode must not show email optimization modes')
  await page.getByTestId('model-switcher').click()
  await page.getByTestId('model-menu').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('model-option-free').count(), 0, 'free translation is removed')
  assert.equal(await page.locator('[data-testid="model-option"][data-provider="deepl"]').count(), 0)
  await page.keyboard.press('Escape')
  await page.getByTestId('model-menu').waitFor({ state: 'hidden' })
  await page.getByTestId('composer-input').fill(MESSAGE_INPUT)
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await page.getByTestId('composer-input').press('Enter')
  await page.getByTestId('result-text').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal((await page.getByTestId('result-text').innerText()).trim(), MESSAGE_OUTPUT)
  assert.equal(await page.getByTestId('composer-input').inputValue(), MESSAGE_INPUT, 'message input must be preserved')
  const messageFooter = await page.getByTestId('result-footer').innerText()
  assert.match(messageFooter, /120 Tokens/)
  const messageRequest = mock.chatRequests.at(-1)
  assert.equal(messageRequest.provider, 'deepseek')
  assert.equal(messageRequest.body.model, 'deepseek-chat')
  assert.equal(messageRequest.body.temperature, 0.3)
  assert.ok(messageRequest.body.max_tokens >= 1024, 'message reply must leave enough output budget')
  assert.match(messageRequest.body.messages[0].content, /你是经验丰富的外贸业务语言专家/)
  assert.match(messageRequest.body.messages[0].content, /WhatsApp 或在线客服消息/)
  assert.match(messageRequest.body.messages[0].content, /English/)
  assert.match(messageRequest.body.messages[0].content, /原文没有表情符号就不添加/)
  assert.equal(messageRequest.body.messages[1].content, `<text>\n${MESSAGE_INPUT}\n</text>`)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  assert.equal(await page.locator('[data-testid="history-item"]').first().getAttribute('data-kind'), 'message')
  const messageHistoryText = await page.locator('[data-testid="history-item"]').first().innerText()
  assert.match(messageHistoryText, /好的，我明天把样品寄出/)
  assert.doesNotMatch(messageHistoryText, /消息回复|→|分钟前|刚刚/)
  await dismissToast(page)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(docsDir, 'message-reply-dark.png') })
  console.log('[e2e] message reply verified')

  // History is separated per workspace and selecting a record restores its source for comparison.
  await page.getByTestId('workspace-email').click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), '', 'switching workspace must clear the previous input')
  assert.equal(await page.getByTestId('result-text').count(), 0)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  await page.locator('[data-testid="history-item"]').first().click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), EMAIL_INPUT)
  assert.equal(await page.getByTestId('result-text').innerText(), EMAIL_POLITE_OUTPUT)
  await page.getByTestId('workspace-message').click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), '', 'switching workspace must clear the previous input')
  assert.equal(await page.getByTestId('result-text').count(), 0)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  await page.locator('[data-testid="history-item"]').first().click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), MESSAGE_INPUT)
  assert.equal(await page.getByTestId('result-text').innerText(), MESSAGE_OUTPUT)
  await page.getByTestId('workspace-translate').click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), '', 'switching workspace must clear the previous input')
  assert.equal(await page.getByTestId('result-text').count(), 0)
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 9)
  const kinds = await page
    .locator('[data-testid="history-item"]')
    .evaluateAll((items) => items.map((item) => item.dataset.kind))
  assert.deepEqual(kinds, [
    'translate',
    'translate',
    'translate',
    'translate',
    'translate',
    'translate',
    'translate',
    'translate',
    'translate',
  ])
  const historyItem = page
    .locator('[data-testid="history-item"]')
    .filter({ hasText: DEEPSEEK_SHORT_INPUT })
    .filter({ hasNotText: '(Microsoft)' })
    .first()
  await historyItem.click()
  assert.equal(await page.getByTestId('composer-input').inputValue(), DEEPSEEK_SHORT_INPUT)
  assert.equal(await page.getByTestId('result-text').innerText(), DEEPSEEK_SHORT_OUTPUT)
  console.log('[e2e] per-workspace history separation and history selection verified')

  // Auto language detection for translation: Chinese input -> 中文（简体）, English input -> English.
  await page.getByTestId('new-translation').click()
  await page.getByTestId('composer-input').fill('你好，请确认这批货物的交货日期和付款方式。')
  await waitForText(page.getByTestId('source-language'), '中文（简体）')
  await page.getByTestId('new-translation').click()
  await page.getByTestId('composer-input').fill('Hello, please confirm the delivery date and payment terms for this order.')
  await waitForText(page.getByTestId('source-language'), 'English')
  await waitForText(page.getByTestId('target-language'), '中文（简体）')
  console.log('[e2e] auto language detection verified')

  // The minimize button must still minimize normally to the taskbar.
  await page.getByTestId('window-minimize').click()
  await waitForWindowMinimized(app, true)
  await page.evaluate(() => window.desktop.window.restore())
  await waitForWindowMinimized(app, false)
  await waitForWindowVisibility(app, true)

  // The close button hides to the tray area instead of quitting;
  // a second-instance activation restores it through the same path as a tray click.
  await page.getByTestId('window-close').click()
  await waitForWindowVisibility(app, false)
  assert.equal(app.child.exitCode, null, 'close-to-tray must keep the process running')
  await spawnSecondInstance(userDataDir)
  await waitForWindowVisibility(app, true)
  assert.equal(await page.getByTestId('composer-input').isVisible(), true)
  console.log('[e2e] minimize-to-taskbar and close-to-tray restore verified')

  // Compact window: the minimum size allows about a quarter of a 14-inch laptop screen
  // (640×360 logical at 150% scaling), keeps both panels side by side, and the settings
  // dialog wraps its explanatory text and scrolls inside the provider panel.
  await page.evaluate(() => window.desktop.window.setSize(320, 180))
  await page.waitForTimeout(400)
  const clampedWindow = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  assert.ok(
    clampedWindow.width >= 558 && clampedWindow.width <= 566 && clampedWindow.height >= 318 && clampedWindow.height <= 326,
    `window must clamp to the 560x320 minimum: ${JSON.stringify(clampedWindow)}`,
  )
  await page.evaluate(() => window.desktop.window.setSize(640, 360))
  await waitForWindowInnerSize(page, 640, 360)
  await page.getByTestId('workspace-translate').click()
  await page.getByTestId('new-translation').click()
  await page.waitForTimeout(250)
  const compactLayout = await page.evaluate(() => {
    const composer = document.querySelector('.composer-panel').getBoundingClientRect()
    const result = document.querySelector('.result-panel').getBoundingClientRect()
    const sidebar = document.querySelector('.sidebar').getBoundingClientRect()
    const titlebar = document.querySelector('.titlebar')
    return {
      sideBySide: Math.abs(composer.top - result.top) <= 1 && composer.right <= result.left + 0.5,
      composerWidth: composer.width,
      sidebarWidth: sidebar.width,
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      titlebarFits: titlebar.scrollWidth <= titlebar.clientWidth + 1,
    }
  })
  assert.equal(compactLayout.sideBySide, true, `compact window must keep two columns: ${JSON.stringify(compactLayout)}`)
  assert.ok(compactLayout.composerWidth >= 190, `composer panel must stay usable: ${JSON.stringify(compactLayout)}`)
  assert.ok(compactLayout.sidebarWidth <= 150, `sidebar must compact at small widths: ${JSON.stringify(compactLayout)}`)
  assert.equal(compactLayout.noHorizontalOverflow, true, `compact window must not overflow horizontally: ${JSON.stringify(compactLayout)}`)
  assert.equal(compactLayout.titlebarFits, true, `titlebar must fit in compact width: ${JSON.stringify(compactLayout)}`)
  await page.screenshot({ path: path.join(docsDir, 'compact-window.png') })

  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.getByTestId('settings-tab-microsoft').click()
  await page.waitForTimeout(260)
  const compactSettings = await page.evaluate(() => {
    const card = document.querySelector('.settings-card').getBoundingClientRect()
    const panel = document.querySelector('.provider-panel')
    const helpers = [...panel.querySelectorAll('.field-helper, .info-panel p')]
    const lineHeightOf = (element) => {
      const style = getComputedStyle(element)
      const parsed = parseFloat(style.lineHeight)
      return Number.isFinite(parsed) ? parsed : parseFloat(style.fontSize) * 1.5
    }
    const noOverflow = helpers.every((element) => element.scrollWidth <= element.clientWidth + 1)
    const wrapped = helpers.some(
      (element) => element.getBoundingClientRect().height > lineHeightOf(element) * 1.5,
    )
    const scrollable = panel.scrollHeight > panel.clientHeight + 1
    panel.scrollTop = 0
    panel.scrollTop = panel.scrollHeight
    const scrolled = panel.scrollTop > 0
    panel.scrollTop = 0
    return {
      cardLeft: card.left,
      cardRight: card.right,
      cardTop: card.top,
      cardBottom: card.bottom,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      areaRatio: (card.width * card.height) / (window.innerWidth * window.innerHeight),
      noOverflow,
      wrapped,
      scrollable,
      scrolled,
    }
  })
  assert.ok(
    compactSettings.cardLeft >= -0.5 &&
      compactSettings.cardRight <= compactSettings.innerWidth + 0.5 &&
      compactSettings.cardTop >= -0.5 &&
      compactSettings.cardBottom <= compactSettings.innerHeight + 0.5,
    `settings card must fit inside the compact window: ${JSON.stringify(compactSettings)}`,
  )
  assert.ok(
    compactSettings.areaRatio > 0.64 && compactSettings.areaRatio < 0.69,
    `settings dialog should stay about two thirds of the compact window: ${JSON.stringify(compactSettings)}`,
  )
  assert.equal(compactSettings.noOverflow, true, `settings helper text must wrap inside the panel: ${JSON.stringify(compactSettings)}`)
  assert.equal(compactSettings.wrapped, true, `settings explanatory text must wrap to multiple lines: ${JSON.stringify(compactSettings)}`)
  assert.equal(compactSettings.scrollable, true, `settings panel must be vertically scrollable: ${JSON.stringify(compactSettings)}`)
  assert.equal(compactSettings.scrolled, true, `settings panel must scroll to reveal lower content: ${JSON.stringify(compactSettings)}`)
  await page.screenshot({ path: path.join(docsDir, 'settings-compact.png') })
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  console.log('[e2e] compact 640x360 layout and wrapping/scrollable settings dialog verified')

  // Minimum size (560×320) still fits the two-column layout and the settings card.
  await page.evaluate(() => window.desktop.window.setSize(560, 320))
  await waitForWindowInnerSize(page, 560, 320)
  await page.waitForTimeout(200)
  const minLayout = await page.evaluate(() => {
    const composer = document.querySelector('.composer-panel').getBoundingClientRect()
    const result = document.querySelector('.result-panel').getBoundingClientRect()
    const titlebar = document.querySelector('.titlebar')
    return {
      sideBySide: Math.abs(composer.top - result.top) <= 1 && composer.right <= result.left + 0.5,
      composerWidth: composer.width,
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      titlebarFits: titlebar.scrollWidth <= titlebar.clientWidth + 1,
    }
  })
  assert.equal(minLayout.sideBySide, true, `minimum window must keep two columns: ${JSON.stringify(minLayout)}`)
  assert.ok(minLayout.composerWidth >= 160, `minimum composer panel must stay usable: ${JSON.stringify(minLayout)}`)
  assert.equal(minLayout.noHorizontalOverflow, true, `minimum window must not overflow horizontally: ${JSON.stringify(minLayout)}`)
  assert.equal(minLayout.titlebarFits, true, `titlebar must fit at minimum width: ${JSON.stringify(minLayout)}`)
  await page.screenshot({ path: path.join(docsDir, 'compact-min-window.png') })
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.waitForTimeout(200)
  const minSettings = await page.evaluate(() => {
    const card = document.querySelector('.settings-card').getBoundingClientRect()
    const panel = document.querySelector('.provider-panel')
    return {
      fits:
        card.left >= -0.5 &&
        card.right <= window.innerWidth + 0.5 &&
        card.top >= -0.5 &&
        card.bottom <= window.innerHeight + 0.5,
      areaRatio: (card.width * card.height) / (window.innerWidth * window.innerHeight),
      scrollable: panel.scrollHeight > panel.clientHeight + 1,
    }
  })
  assert.equal(minSettings.fits, true, `settings card must fit at minimum window size: ${JSON.stringify(minSettings)}`)
  assert.ok(
    minSettings.areaRatio > 0.64 && minSettings.areaRatio < 0.69,
    `settings dialog should stay about two thirds of the minimum window: ${JSON.stringify(minSettings)}`,
  )
  assert.equal(minSettings.scrollable, true, `settings panel must scroll at minimum window size: ${JSON.stringify(minSettings)}`)
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  console.log('[e2e] minimum 560x320 layout verified')

  // User-adjusted window size is saved and restored on the next launch.
  await page.evaluate(() => window.desktop.window.setSize(720, 460))
  const resizedWindow = await waitForWindowInnerSize(page, 720, 460)
  savedWindowSize = resizedWindow
  const savedWindowRaw = await waitForWindowStateFile(userDataDir, (raw) => {
    try {
      const parsed = JSON.parse(raw)
      return (
        Math.abs(parsed.width - resizedWindow.width) <= 2 &&
        Math.abs(parsed.height - resizedWindow.height) <= 2
      )
    } catch {
      return false
    }
  })
  console.log(`[e2e] resized window saved: ${savedWindowRaw.replace(/\s+/g, ' ')}`)

  if (consoleErrors.length > 0) {
    throw new Error(`Renderer console errors:\n${consoleErrors.join('\n')}`)
  }

  // Persist a zoom level before restarting so the next launch restores it.
  await ctrlWheel(-120)
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1.1')
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('trade-reply-assistant:prefs:v1') || '{}').zoom === 1.1,
  )
  await page.waitForTimeout(150)

  // Restart: settings, active model, theme, window size, zoom and per-workspace history persist.
  await quitApp(app)
  app = null
  ;({ app, page, consoleErrors } = await launchApp(userDataDir))
  await waitForText(page.getByTestId('model-switcher'), 'deepseek-chat')
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1.1')
  await page.waitForFunction(
    (width) => Math.abs(window.innerWidth - width / 1.1) <= 4,
    savedWindowSize.width,
  )
  const zoomedRestartPrefs = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('trade-reply-assistant:prefs:v1') || '{}'),
  )
  assert.equal(zoomedRestartPrefs.zoom, 1.1, 'zoom preference must persist across restarts')
  await page.keyboard.press('Control+0')
  await page.waitForFunction(() => document.documentElement.dataset.zoom === '1')
  const restoredWindow = await waitForWindowInnerSize(
    page,
    savedWindowSize.width,
    savedWindowSize.height,
    3,
  )
  console.log(
    `[e2e] restored window size ${restoredWindow.width}x${restoredWindow.height} and zoom 100% after restart (saved ${savedWindowSize.width}x${savedWindowSize.height})`,
  )
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
  const restartPrefs = await page.evaluate(() => JSON.parse(localStorage.getItem('trade-reply-assistant:prefs:v1') || '{}'))
  assert.equal(restartPrefs.uiLanguage, 'zh', 'UI language preference must persist across restarts')
  assert.deepEqual(
    Object.keys(restartPrefs.workspaceLangs || {}).sort(),
    ['email', 'message', 'translate'],
    'per-workspace language pairs must persist across restarts',
  )
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 9)
  assert.equal(await page.getByTestId('composer-input').inputValue(), '')
  await page.getByTestId('workspace-email').click()
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  assert.equal(await page.locator('[data-testid="history-item"]').first().getAttribute('data-kind'), 'email')
  await page.getByTestId('workspace-message').click()
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 1)
  assert.equal(await page.locator('[data-testid="history-item"]').first().getAttribute('data-kind'), 'message')
  await page.getByTestId('workspace-translate').click()
  assert.equal(await page.locator('[data-testid="history-item"]').count(), 9)
  if (consoleErrors.length > 0) {
    throw new Error(`Renderer console errors after restart:\n${consoleErrors.join('\n')}`)
  }

  await page.getByTestId('open-settings').click()
  const inputMenu = page.getByTestId('settings-input-menu')
  const openInputMenu = async (testId) => {
    await page.getByTestId(testId).dispatchEvent('contextmenu', { button: 2 })
    await inputMenu.waitFor({ state: 'visible' })
    assert.deepEqual(await inputMenu.getByRole('button').allTextContents(), ['复制', '粘贴', '剪切'])
  }
  await page.getByTestId('settings-tab-microsoft').click()
  await openInputMenu('provider-region')
  await page.keyboard.press('Escape')
  await inputMenu.waitFor({ state: 'hidden' })
  await page.getByTestId('settings-tab-glm').click()
  const glmUrl = page.getByTestId('provider-base-url')
  assert.equal(await glmUrl.inputValue(), 'https://open.bigmodel.cn/api/paas/v4')
  await glmUrl.fill(`${mock.baseUrl}/mock/glm`)
  await glmUrl.click({ button: 'right' })
  await inputMenu.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.desktop.clipboard.writeText('glm-e2e-key'))
  await openInputMenu('provider-api-key')
  await inputMenu.getByRole('button', { name: '粘贴' }).click()
  await waitForText(page.locator('.field-label-actions .saved-badge'), '已加密保存')
  assert.equal(await page.getByTestId('provider-api-key').inputValue(), '')
  const modelInput = page.getByTestId('provider-model-add-input')
  await modelInput.fill('glm-menu-test')
  await modelInput.selectText()
  await openInputMenu('provider-model-add-input')
  await inputMenu.getByRole('button', { name: '剪切' }).click()
  await page.waitForFunction(() => document.querySelector('#provider-model-input').value === '')
  assert.equal(await page.evaluate(() => window.desktop.clipboard.readText()), 'glm-menu-test')
  await page.getByTestId('provider-models-fetch').click()
  const modelOption = page.locator('[data-testid="provider-model-option"][data-model="glm-4.7"]')
  await modelOption.waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('catalog-fallback-notice').count(), 0)
  const modelSearch = page.getByTestId('provider-model-search')
  await modelSearch.fill('glm')
  await modelSearch.selectText()
  await openInputMenu('provider-model-search')
  await inputMenu.getByRole('button', { name: '复制' }).click()
  await page.waitForFunction(async () => (await window.desktop.clipboard.readText()) === 'glm')
  await modelOption.click()
  await page.getByTestId('provider-test-button').click()
  await waitForText(page.getByTestId('settings-result'), 'GLM mock OK')
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  console.log('[e2e] GLM model sync, connection test, and settings clipboard actions verified')

  // Custom tray menu: hide the main window, open the styled popup, restore, reopen and quit.
  assert.equal(await page.evaluate(() => window.desktop.window.close()), true)
  await waitForWindowVisibility(app, false)
  assert.equal(await page.evaluate(() => window.desktop.trayMenu.preview()), true)
  const trayPage = await waitForTrayPage(app.browser)
  await trayPage.getByTestId('tray-menu-panel').waitFor({ state: 'visible', timeout: 20000 })
  assert.equal(await trayPage.locator('.tray-action').count(), 2)
  await waitForText(trayPage.getByTestId('tray-show'), '显示主窗口')
  await waitForText(trayPage.getByTestId('tray-quit'), '退出外贸回复助手')
  await waitForText(trayPage.locator('.tray-subtitle'), 'v3.3.6')
  assert.equal(await trayPage.evaluate(() => document.documentElement.dataset.theme), 'dark')
  await trayPage.waitForTimeout(300)
  await trayPage.screenshot({ path: path.join(docsDir, 'tray-menu-dark.png') })
  await trayPage.getByTestId('tray-show').click()
  await waitForWindowVisibility(app, true)
  await page.waitForTimeout(350)
  assert.equal(await page.evaluate(() => window.desktop.window.isVisible()), true)

  assert.equal(await page.evaluate(() => window.desktop.trayMenu.preview()), true)
  const trayPageToQuit = await waitForTrayPage(app.browser, trayPage)
  await trayPageToQuit.getByTestId('tray-menu-panel').waitFor({ state: 'visible', timeout: 20000 })
  await trayPageToQuit.waitForTimeout(300)
  await trayPageToQuit.getByTestId('tray-quit').click()
  const exitedByTray = await waitForExit(app.child, 8000)
  assert.equal(exitedByTray, true, 'tray quit must terminate the app')
  console.log('[e2e] custom tray menu shown, restored main window and quit app')

  const deeplCount = mock.dedicatedRequests.filter((request) => request.provider === 'deepl').length
  const microsoftCount = mock.dedicatedRequests.filter((request) => request.provider === 'microsoft').length
  const googleTranslateCount = mock.dedicatedRequests.filter((request) => request.provider === 'google_translate').length
  console.log(
    `[e2e] PASS — ${mock.chatRequests.length} mock AI requests, ${mock.anthropicRequests.length} mock Anthropic requests, ${deeplCount} mock DeepL requests, ${microsoftCount} mock Microsoft requests, ${googleTranslateCount} mock Google Translate requests, 9 translate / 1 email / 1 message history items`,
  )
} catch (error) {
  if (consoleErrors.length > 0) {
    console.error(`[e2e] renderer errors captured before failure:\n${consoleErrors.join('\n')}`)
  }
  throw error
} finally {
  if (app) await quitApp(app).catch(() => {})
  await mock.close().catch(() => {})
  fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  fs.rmSync(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
