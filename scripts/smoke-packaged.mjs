import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
const releaseDir = path.join(projectRoot, 'release')
const expectedExe = path.join(projectRoot, 'release', `TradeReplyAssistant-${packageJson.version}-portable.exe`)
const portableZip = path.join(releaseDir, `TradeReplyAssistant-${packageJson.version}-portable.zip`)

const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-reply-packaged-'))
const userDataDir = path.join(temporaryRoot, 'data')
const appDir = path.join(temporaryRoot, 'app')
fs.mkdirSync(appDir, { recursive: true })

let tauriExecutable
if (process.env.TRADE_REPLY_SMOKE_EXE) {
  const source = process.env.TRADE_REPLY_SMOKE_EXE
  assert.ok(fs.existsSync(source), `Smoke executable not found: ${source}`)
  const sourceDir = path.dirname(source)
  fs.copyFileSync(source, path.join(appDir, path.basename(source)))
  for (const name of fs.readdirSync(sourceDir)) {
    if (name.toLowerCase().endsWith('.dll')) {
      fs.copyFileSync(path.join(sourceDir, name), path.join(appDir, name))
    }
  }
  tauriExecutable = path.join(appDir, path.basename(source))
} else if (fs.existsSync(expectedExe)) {
  fs.copyFileSync(expectedExe, path.join(appDir, 'TradeReplyAssistant.exe'))
  tauriExecutable = path.join(appDir, 'TradeReplyAssistant.exe')
} else if (fs.existsSync(portableZip)) {
  const extracted = spawnSync('tar.exe', ['-xf', portableZip, '-C', appDir], { encoding: 'utf8', windowsHide: true })
  assert.equal(extracted.status, 0, `Could not extract portable ZIP: ${(extracted.stderr || '').trim()}`)
  tauriExecutable = path.join(appDir, 'TradeReplyAssistant.exe')
} else {
  throw new Error(`Packaged Tauri app not found. Expected ${expectedExe} or ${portableZip}. Run the pack command first.`)
}
assert.ok(fs.existsSync(tauriExecutable), `Packaged Tauri executable missing after staging: ${tauriExecutable}`)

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

function environmentFor(cdpPort) {
  const env = {
    ...process.env,
    TRADE_REPLY_USER_DATA_DIR: userDataDir,
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  delete env.TRADE_REPLY_CDP_PORT
  if (cdpPort) {
    env.TRADE_REPLY_CDP_PORT = String(cdpPort)
  }
  return env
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

let child = null
let browser = null
let page = null
try {
  const port = await findFreePort()
  child = spawn(tauriExecutable, [], {
    cwd: path.dirname(tauriExecutable),
    env: environmentFor(port),
    stdio: 'ignore',
  })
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
  assert.ok(page, 'Tauri WebView2 page was not exposed through CDP')
  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 20000 })
  const packagedWindow = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    availWidth: window.screen.availWidth,
    availHeight: window.screen.availHeight,
  }))
  const packagedAreaRatio =
    (packagedWindow.width * packagedWindow.height) / (packagedWindow.availWidth * packagedWindow.availHeight)
  assert.ok(
    packagedWindow.width >= 560 && packagedWindow.height >= 320,
    `packaged window must respect the compact minimum size: ${JSON.stringify(packagedWindow)}`,
  )
  assert.ok(
    packagedAreaRatio > 0.27 && packagedAreaRatio < 0.4,
    `packaged window must default to about one third of the display: ${JSON.stringify(packagedWindow)} ratio=${packagedAreaRatio}`,
  )
  const languageSwitcher = page.getByTestId('language-switcher')
  if ((await languageSwitcher.innerText()).trim() === 'EN') {
    await languageSwitcher.click()
    await page.waitForFunction(() => document.querySelector('.titlebar-name')?.textContent?.trim() === '外贸回复助手')
  }
  assert.match(await page.title(), /外贸回复助手/)
  assert.match(await page.locator('.result-empty').innerText(), /输入内容，开始翻译/)
  assert.equal(await page.locator('.titlebar-name').innerText(), '外贸回复助手')
  assert.equal(await page.locator('.titlebar-subtitle').count(), 0, 'Trade Reply subtitle must be removed')
  assert.equal(await page.locator('.titlebar-version').innerText(), `v${packageJson.version}`)
  assert.equal(await page.locator('.sidebar-bottom').count(), 0, 'sidebar bottom status area must be removed')
  assert.equal(await page.locator('.sidebar-meta').count(), 0, 'sidebar version text must be removed')
  assert.equal(await page.getByTestId('language-switcher').count(), 1, 'titlebar language switcher must exist')
  assert.equal((await page.getByTestId('language-switcher').innerText()).trim(), 'CN')
  assert.equal(await page.getByTestId('open-settings').count(), 1, 'titlebar settings icon must exist')
  assert.equal(await page.getByTestId('open-settings').innerText(), '', 'settings entry must be icon-only')
  assert.equal(await page.getByTestId('workspace-message').count(), 1, 'packaged app must expose the message workspace')
  assert.match(await page.locator('.workspace-tab.is-active').innerText(), /翻译/)
  await page.waitForFunction(() => {
    const source = document.querySelector('[data-testid="source-language"]')?.textContent || ''
    const target = document.querySelector('[data-testid="target-language"]')?.textContent || ''
    return source.includes('English') && target.includes('中文（简体）')
  })
  const rendererInfo = await page.evaluate(() => ({
    protocol: window.location.protocol,
    hasTauri: Boolean(window.__TAURI_INTERNALS__),
    hasDesktop: Boolean(window.desktop),
  }))
  assert.equal(rendererInfo.hasTauri, true, 'packaged renderer must run inside Tauri')
  assert.equal(rendererInfo.hasDesktop, true, 'packaged renderer must expose the Tauri bridge')

  await page.getByTestId('language-switcher').click()
  await page.waitForFunction(() => document.querySelector('.titlebar-name')?.textContent?.trim() === 'Trade Reply')
  assert.equal((await page.getByTestId('language-switcher').innerText()).trim(), 'EN')
  assert.match(await page.locator('.workspace-tab.is-active').innerText(), /Translate/)
  await page.waitForFunction(() => {
    const source = document.querySelector('[data-testid="source-language"]')?.textContent || ''
    const target = document.querySelector('[data-testid="target-language"]')?.textContent || ''
    return source.includes('中文（简体）') && target.includes('English')
  })
  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  await page.waitForTimeout(260)
  const packagedSettingsRatio = await page.evaluate(() => {
    const card = document.querySelector('.settings-card').getBoundingClientRect()
    return (card.width * card.height) / (window.innerWidth * window.innerHeight)
  })
  assert.ok(
    packagedSettingsRatio > 0.64 && packagedSettingsRatio < 0.69,
    `packaged settings dialog should occupy about two thirds of the main window: ${packagedSettingsRatio}`,
  )
  assert.equal(await page.locator('.dialog-heading p').count(), 0, 'settings header subtitle must be removed')
  assert.equal(await page.locator('.provider-panel .field-helper').count(), 0, 'settings helper texts must be removed')
  assert.equal(await page.getByTestId('provider-api-key').getAttribute('type'), 'password', 'API Key must stay masked')
  assert.equal(await page.locator('.provider-panel .input-action').count(), 0, 'API Key eye toggle must be removed')
  assert.equal(await page.getByTestId('provider-test-button').locator('.icon').count(), 0, 'test connection must be text only')
  assert.equal((await page.getByTestId('provider-test-button').innerText()).trim(), 'Test connection')
  assert.equal(await page.getByTestId('provider-test-button').evaluate((element) => element.classList.contains('badge-action')), true)
  const packagedDeeplEn = await page.locator('.provider-panel').innerText()
  assert.match(packagedDeeplEn, /one-time allowance of 1,000,000 characters/)
  assert.match(packagedDeeplEn, /500,000 characters per month/)
  await page.getByTestId('settings-tab-microsoft').click()
  assert.equal((await page.getByTestId('settings-tab-microsoft').innerText()).trim(), 'Microsoft Translate')
  assert.equal((await page.locator('.provider-title-row h3').innerText()).trim(), 'Microsoft Translate')
  assert.equal((await page.locator('label[for="provider-region"]').innerText()).trim(), 'Region')
  const packagedMicrosoftEn = await page.locator('.provider-panel').innerText()
  assert.match(packagedMicrosoftEn, /Microsoft Translate/)
  assert.match(packagedMicrosoftEn, /2,000,000 characters per month/)
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })
  await page.getByTestId('language-switcher').click()
  await page.waitForFunction(() => document.querySelector('.titlebar-name')?.textContent?.trim() === '外贸回复助手')
  assert.equal((await page.getByTestId('language-switcher').innerText()).trim(), 'CN')

  await page.getByTestId('open-settings').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'visible' })
  const packagedDeeplZh = await page.locator('.provider-panel').innerText()
  assert.match(packagedDeeplZh, /一次性 100 万字符免费额度/)
  assert.match(packagedDeeplZh, /每月 50 万字符/)
  await page.getByTestId('settings-tab-microsoft').click()
  assert.equal((await page.getByTestId('settings-tab-microsoft').innerText()).trim(), '微软翻译')
  assert.equal((await page.locator('.provider-title-row h3').innerText()).trim(), '微软翻译')
  assert.equal((await page.locator('label[for="provider-region"]').innerText()).trim(), '区域')
  const packagedMicrosoftZh = await page.locator('.provider-panel').innerText()
  assert.match(packagedMicrosoftZh, /微软翻译/)
  assert.match(packagedMicrosoftZh, /免费层 F0 每月 200 万字符/)
  await page.getByTestId('settings-tab-deepseek').click()
  assert.equal((await page.locator('.model-field .field-label-row label').innerText()).trim(), '模型')
  assert.equal((await page.getByTestId('provider-models-fetch').innerText()).trim(), '同步模型')
  assert.equal(await page.getByTestId('provider-model-add-button').count(), 0, 'manual Add button must be removed')
  for (const id of [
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
  ]) {
    assert.equal(await page.getByTestId(`settings-tab-${id}`).count(), 1)
  }
  for (const removed of ['free', 'doubao', 'hunyuan', 'ernie', 'zhipu']) {
    assert.equal(await page.getByTestId(`settings-tab-${removed}`).count(), 0, `${removed} must not exist in the packaged app`)
  }
  await page.getByTestId('settings-close').click()
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })

  // In the packaged app, clicking close must hide to the tray (not quit).
  await page.getByTestId('window-close').click()
  let hidden = false
  for (let attempt = 0; attempt < 60; attempt += 1) {
    hidden = await page.evaluate(() => window.desktop.window.isVisible()).then((visible) => !visible).catch(() => false)
    if (hidden) break
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  assert.equal(hidden, true, 'close-to-tray should hide the window')
  assert.equal(child.exitCode, null, 'close-to-tray must not quit')

  // A second launch must activate the existing instance instead of starting another UI.
  const second = spawn(tauriExecutable, [], {
    cwd: path.dirname(tauriExecutable),
    env: environmentFor(null),
    stdio: 'ignore',
  })
  assert.equal(await waitForExit(second, 15000), true, 'second instance should exit quickly')
  let visible = false
  for (let attempt = 0; attempt < 60; attempt += 1) {
    visible = await page.evaluate(() => window.desktop.window.isVisible()).catch(() => false)
    if (visible) break
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  assert.equal(visible, true, 'single-instance activation should restore the tray window')

  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(projectRoot, 'docs', 'packaged-smoke.png') })
  if (errors.length > 0) throw new Error(`Packaged renderer errors:\n${errors.join('\n')}`)
  console.log(`[packaged] PASS — ${tauriExecutable} (Tauri v2, WebView2 CDP bridge verified)`)
} finally {
  if (page && !page.isClosed()) await page.evaluate(() => window.desktop?.app?.quit()).catch(() => {})
  if (child && child.exitCode === null) {
    if (!(await waitForExit(child, 5000))) {
      child.kill()
      await waitForExit(child, 3000)
    }
  }
  if (browser) await browser.close().catch(() => {})
  fs.rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
