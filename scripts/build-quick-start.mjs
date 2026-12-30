import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const docsDir = path.join(projectRoot, 'docs')
const releaseDir = path.join(projectRoot, 'release')
const logoPath = path.join(projectRoot, 'assets', 'albatross.png')
const logo = fs.readFileSync(logoPath).toString('base64')
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
const version = packageJson.version
const setupFile = `TradeReplyAssistant-${version}-x64-setup.exe`
const portableFile = `TradeReplyAssistant-${version}-portable.exe`

const guides = [
  {
    lang: 'zh-CN',
    font: '"Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", sans-serif',
    screenshot: path.join(docsDir, 'preview-empty.png'),
    outputs: [path.join(docsDir, '使用说明.png'), path.join(releaseDir, '使用说明.png')],
    title: '外贸回复助手 · 快速上手',
    subtitle: '翻译 · 邮件 · 消息 ｜ 配置一次，即可开始',
    versionLabel: `版本 ${version}`,
    legend: [
      ['1', '工作区'],
      ['2', '模型'],
      ['3', '外观'],
      ['4', '语言'],
      ['5', '配置'],
    ],
    workspaces: [
      ['翻译', '翻译客户邮件、聊天消息或文档。', '机器翻译 / AI 模型'],
      ['邮件', '把要发给客户的邮件改得更好。', '仅 AI 模型'],
      ['消息', '把回复改写成简短自然的聊天消息。', '仅 AI 模型'],
    ],
    controls: [
      ['翻译 / 邮件 / 消息', '切换工作区，历史记录按工作区分开保存'],
      ['＋ 新翻译 / 新优化 / 新消息', '清空当前内容，开始一条新记录'],
      ['历史记录', '点击恢复；垃圾桶删除单条；“清空”删除全部'],
      ['模型下拉', '切换已配置的翻译模型或 AI 模型'],
      ['● 外观', '选择月白 / 暖砂 / 青瓷 / 雾蓝或深色'],
      ['CN / EN', '切换中文 / English 界面'],
      ['滑杆图标', '打开翻译服务与 AI 模型配置'],
      ['— □ ×', '最小化 / 最大化 / 关闭到托盘（右键托盘可退出）'],
      ['语言与 ⇄', '选择输入 / 输出语言；点 ⇄ 互换语言和内容'],
      ['复制 / 垃圾桶', '复制原文或结果；清空输入'],
      ['邮件优化方式', '更正式 / 更礼貌 / 更简洁 / 更符合商务表达'],
      ['输入框右键', '剪切 / 复制 / 粘贴 / 全选'],
    ],
    steps: [
      {
        title: '安装与启动',
        html: `<p><strong>安装版</strong>：双击 <span class="code">${setupFile}</span>，按当前用户安装，无需管理员权限。</p>
        <p><strong>便携版</strong>：双击 <span class="code">${portableFile}</span> 即可运行，无需安装。</p>
        <p>若 Windows 提示“已保护你的电脑”，点 <strong>更多信息 → 仍要运行</strong>。缺少 WebView2 时安装版会联网自动安装。</p>`,
      },
      {
        title: '配置翻译模型（DeepL / 微软翻译 / 谷歌翻译）',
        html: `<p>点右上角 <strong>滑杆图标</strong>，选择翻译服务，再点“获取 API 密钥”到官网申请。</p>
        <p>把密钥粘贴到 <strong>API Key</strong>，自动加密保存。微软区域型资源填写“区域”（如 <span class="code">eastasia</span>）；DeepL 免费 Key 用默认地址，付费套餐改为 <span class="code">api.deepl.com</span>。</p>
        <p>点 <strong>测试连接</strong>，面板显示成功即可使用。</p>
        <p class="note">免费额度：DeepL 新账户一次性 100 万字符；微软 F0 每月 200 万字符；谷歌每月 50 万字符免费，超出按字符计费。</p>`,
      },
      {
        title: '配置大语言模型（DeepSeek / ChatGPT / Anthropic / Gemini / Qwen / OpenRouter / 自定义）',
        html: `<p>在同一个设置窗口选择服务并填写 <strong>API Key</strong>。</p>
        <p>点 <strong>同步模型</strong> 勾选需要的模型（最多 3 个，自动保存）；也可在“模型”框输入完整模型名，多个用分号分隔后按回车。</p>
        <p>点 <strong>测试连接</strong> 会检测全部已保存模型，并逐个显示结果。邮件和消息工作区只能使用 AI 模型。</p>`,
      },
      {
        title: '切换模型与日常使用',
        html: `<p>点顶部 <strong>模型名称</strong> 切换：翻译可用机器翻译或 AI，邮件 / 消息只列出 AI 模型。</p>
        <p>选好语言并输入内容，按 <span class="kbd">Enter</span> 开始，<span class="kbd">Shift + Enter</span> 换行；<span class="kbd">Ctrl</span> + 滚轮缩放（80%–150%），<span class="kbd">Ctrl + 0</span> 复原；输入框右键可剪切、复制、粘贴、全选。</p>
        <p>点中间 <strong>⇄</strong> 互换左右语言和内容；结果区右上角复制按钮一键复制；历史自动保存，点击即可恢复。</p>`,
      },
      {
        title: '数据、卸载与清理',
        html: `<p>API Key 经 Windows DPAPI 加密，仅保存在本机，不内置、不上传；历史记录也只存本机。</p>
        <p>卸载：在 Windows“设置 → 应用”中卸载，或运行安装目录里的 <span class="code">uninstall.exe</span>；勾选“删除应用数据”可同时清理配置与历史。</p>
        <p>便携版删除 exe 即可；如需清除配置与历史，再删除 <span class="code">%APPDATA%\\com.tradereply.desktop</span>。</p>`,
      },
    ],
    footer: `<strong>使用前请知悉：</strong>需要联网，API Key 需自行向服务商申请；部分海外服务可能需要可访问的网络或兼容网关。本工具不提供代理，也不代为开通服务或额度。程序未签名，SmartScreen 提示属正常现象。`,
  },
  {
    lang: 'en',
    font: '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
    screenshot: path.join(docsDir, 'preview-en.png'),
    outputs: [path.join(docsDir, 'Quick-Start-Guide.png'), path.join(releaseDir, 'Quick-Start-Guide.png')],
    title: 'Trade Reply · Quick Start',
    subtitle: 'Translate · Email · Message  |  Set up once and start',
    versionLabel: `Version ${version}`,
    legend: [
      ['1', 'Workspaces'],
      ['2', 'Model'],
      ['3', 'Appearance'],
      ['4', 'Language'],
      ['5', 'Settings'],
    ],
    workspaces: [
      ['Translate', 'Translate customer emails, chats, or documents.', 'Machine translation / AI models'],
      ['Email', 'Improve an email before you send it to a customer.', 'AI models only'],
      ['Message', 'Turn a reply into a short, natural chat message.', 'AI models only'],
    ],
    controls: [
      ['Translate / Email / Message', 'Switch workspace; history is saved separately per workspace'],
      ['+ New translation / email / message', 'Clear the current text and start a new entry'],
      ['History', 'Click to restore; trash deletes one item; Clear removes all'],
      ['Model menu', 'Switch the configured translation or AI model'],
      ['● Appearance', 'Choose Moon White / Warm Sand / Celadon / Mist Blue or Dark'],
      ['CN / EN', 'Switch the interface between Chinese and English'],
      ['Sliders icon', 'Open translation and AI model settings'],
      ['— □ ×', 'Minimize / maximize / close to tray (right-click the tray icon to quit)'],
      ['Language + ⇄', 'Choose input/output languages; click ⇄ to swap language and text'],
      ['Copy / Trash', 'Copy the source or result; clear the input'],
      ['Email style', 'More formal / more polite / more concise / more business-ready'],
      ['Right-click in input', 'Cut / copy / paste / select all'],
    ],
    steps: [
      {
        title: 'Install and start',
        html: `<p><strong>Installer</strong>: double-click <span class="code">${setupFile}</span>. It installs for the current user; no admin rights needed.</p>
        <p><strong>Portable</strong>: double-click <span class="code">${portableFile}</span> to run without installing.</p>
        <p>If Windows says “Windows protected your PC”, click <strong>More info → Run anyway</strong>. If WebView2 is missing, the installer downloads and installs it automatically (internet required).</p>`,
      },
      {
        title: 'Configure translation models (DeepL / Microsoft Translate / Google Translate)',
        html: `<p>Click the <strong>sliders icon</strong> at top right, choose a translation service, then click “Get API key” to apply on its website.</p>
        <p>Paste the key into <strong>API Key</strong>; it saves automatically and stays encrypted. For regional Microsoft resources fill in Region (e.g. <span class="code">eastasia</span>); DeepL free keys use the default URL, paid plans use <span class="code">api.deepl.com</span>.</p>
        <p>Click <strong>Test connection</strong>; once it succeeds in the panel, you are ready.</p>
        <p class="note">Free quotas: DeepL new accounts 1M characters one-time; Microsoft F0 2M characters per month; Google 500K characters per month free, then billed per character.</p>`,
      },
      {
        title: 'Configure AI models (DeepSeek / ChatGPT / Anthropic / Gemini / Qwen / OpenRouter / Custom)',
        html: `<p>In the same settings window, choose a provider and paste its <strong>API Key</strong>.</p>
        <p>Click <strong>Sync models</strong> and tick the models you want (up to 3, saved automatically). Or type full model names in Models, separate with semicolons, and press Enter.</p>
        <p><strong>Test connection</strong> checks every saved model and shows each result. Email and Message workspaces work with AI models only.</p>`,
      },
      {
        title: 'Switch models and daily use',
        html: `<p>Click the <strong>model name</strong> at the top to switch. Translate supports machine translation or AI; Email and Message list AI models only.</p>
        <p>Choose languages and enter text: press <span class="kbd">Enter</span> to start, <span class="kbd">Shift + Enter</span> for a new line. <span class="kbd">Ctrl</span> + wheel zooms (80%–150%), <span class="kbd">Ctrl + 0</span> resets. Right-click the input for cut, copy, paste, and select all.</p>
        <p>Click <strong>⇄</strong> in the middle to swap languages and text. Use the copy icon at the top right of the result to copy it; history is saved automatically — click an item to restore.</p>`,
      },
      {
        title: 'Data, uninstall, and clean-up',
        html: `<p>API keys are encrypted with Windows DPAPI and stored only on this PC — never built in or uploaded. History is stored locally too.</p>
        <p>Uninstall from Windows Settings → Apps → Uninstall, or run <span class="code">uninstall.exe</span> in the install folder. Tick “delete app data” to remove settings and history as well.</p>
        <p>Portable: just delete the exe. To also remove settings and history, delete <span class="code">%APPDATA%\\com.tradereply.desktop</span>.</p>`,
      },
    ],
    footer: `<strong>Before you start:</strong> Internet access is required. You must obtain your own API keys. Some overseas providers may need an accessible network or compatible gateway. This tool provides no proxy and does not activate services or quotas. The app is unsigned, so a SmartScreen warning is normal.`,
  },
]

function buildHtml(guide, screenshotBase64) {
  const workspaceCards = guide.workspaces
    .map(
      ([name, description, tag]) => `<div class="ws">
          <h3>${name}</h3>
          <p>${description}</p>
          <span class="tag">${tag}</span>
        </div>`,
    )
    .join('\n        ')
  const legend = guide.legend
    .map(([number, label]) => `<span><b>${number}</b>${label}</span>`)
    .join('\n        ')
  const controls = guide.controls
    .map(([name, description]) => `<div class="control"><b>${name}</b><span>${description}</span></div>`)
    .join('\n        ')
  const steps = guide.steps
    .map(
      (step, index) => `<div class="step">
        <div class="step-head"><span class="num">${index + 1}</span><h2>${step.title}</h2></div>
        ${step.html}
      </div>`,
    )
    .join('\n      ')

  return `<!doctype html>
<html lang="${guide.lang}">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    width: 1600px;
    background: #f5f2ec;
    color: #1f2a33;
    font-family: ${guide.font};
    padding: 48px 56px 44px;
  }
  .header { display: flex; align-items: center; justify-content: space-between; gap: 24px; margin-bottom: 22px; }
  .brand { display: flex; align-items: center; gap: 18px; }
  .brand img { width: 64px; height: 64px; border-radius: 18px; box-shadow: 0 6px 18px rgba(32, 44, 54, 0.14); }
  h1 { margin: 0; font-size: 44px; line-height: 1.15; letter-spacing: 0.5px; font-weight: 700; }
  .subtitle { margin-top: 7px; font-size: 19px; color: #5c6872; letter-spacing: 0.3px; }
  .badges { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
  .badge { display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border-radius: 999px; background: #ffffff; border: 1px solid #e3ddd3; color: #3d4a54; font-size: 16px; font-weight: 600; }
  .badge.accent { background: #2f6b5e; color: #ffffff; border-color: #2f6b5e; }

  .main { display: flex; gap: 30px; align-items: flex-start; }
  .left { width: 860px; flex: 0 0 860px; }
  .shot-wrap { position: relative; border-radius: 18px; overflow: visible; }
  .shot { display: block; width: 860px; border-radius: 16px; border: 1px solid #ded8cd; box-shadow: 0 18px 42px rgba(36, 48, 58, 0.16); }
  .marker {
    position: absolute;
    width: 23px; height: 23px; margin: -11.5px 0 0 -11.5px;
    border-radius: 50%;
    background: #2f6b5e;
    color: #ffffff;
    display: grid; place-items: center;
    font-size: 12.5px; font-weight: 700;
    box-shadow: 0 0 0 3px #ffffff, 0 6px 16px rgba(24, 48, 42, 0.32);
  }
  .m1 { left: 1.0%; top: 8.2%; }
  .m2 { left: 56.8%; top: 9.4%; }
  .m3 { left: 67.0%; top: 9.4%; }
  .m4 { left: 72.6%; top: 9.4%; }
  .m5 { left: 76.4%; top: 9.4%; }

  .legend { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 14px 2px 0; font-size: 14px; color: #3f4c56; }
  .legend span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
  .legend b { width: 21px; height: 21px; border-radius: 50%; background: #2f6b5e; color: #fff; display: inline-grid; place-items: center; font-size: 12px; }

  .workspaces { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 16px; }
  .ws { background: #ffffff; border: 1px solid #e3ddd3; border-radius: 14px; padding: 13px 15px; }
  .ws h3 { margin: 0 0 5px; font-size: 20px; color: #1f2a33; }
  .ws p { margin: 0; font-size: 14px; line-height: 1.5; color: #586570; }
  .ws .tag { display: inline-block; margin-top: 8px; padding: 3px 9px; border-radius: 999px; background: #edf4f1; color: #2f6b5e; font-size: 12.5px; font-weight: 600; }

  .controls-card { margin-top: 14px; background: #ffffff; border: 1px solid #e3ddd3; border-radius: 14px; padding: 14px 16px 15px; }
  .controls-card h3 { margin: 0 0 9px; font-size: 17px; color: #1f2a33; }
  .controls { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 18px; }
  .control { display: flex; gap: 7px; font-size: 13px; line-height: 1.45; color: #586570; }
  .control b { color: #2f4f46; font-weight: 700; white-space: nowrap; }

  .right { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 13px; }
  .step { background: #ffffff; border: 1px solid #e3ddd3; border-radius: 16px; padding: 16px 19px 15px; box-shadow: 0 4px 14px rgba(36, 48, 58, 0.05); }
  .step-head { display: flex; align-items: flex-start; gap: 11px; margin-bottom: 8px; }
  .num { width: 31px; height: 31px; flex: 0 0 31px; border-radius: 50%; background: #2f6b5e; color: #fff; display: grid; place-items: center; font-size: 16px; font-weight: 700; }
  .step h2 { margin: 2px 0 0; font-size: 19px; line-height: 1.3; letter-spacing: 0.2px; }
  .step p { margin: 0; font-size: 15px; line-height: 1.62; color: #44515c; overflow-wrap: break-word; }
  .step p + p { margin-top: 5px; }
  .step p.note { margin-top: 8px; padding: 8px 10px; border-radius: 9px; background: #fff8e9; border: 1px solid #ecd9ae; color: #6b5321; font-size: 13.5px; line-height: 1.55; }
  .kbd { display: inline-block; padding: 1px 7px; border: 1px solid #d7d0c4; border-bottom-width: 2px; border-radius: 6px; background: #faf8f4; font-size: 13px; font-weight: 600; color: #35424c; }
  .code { font-family: Consolas, "Cascadia Mono", monospace; background: #f1eee8; padding: 1px 6px; border-radius: 5px; font-size: 13px; overflow-wrap: anywhere; }

  .footer { margin-top: 20px; background: #ffffff; border: 1px solid #e3ddd3; border-radius: 16px; padding: 14px 20px; font-size: 14.5px; line-height: 1.65; color: #4a5762; }
  .footer strong { color: #1f2a33; }
</style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <img src="data:image/png;base64,${logo}" alt="">
      <div>
        <h1>${guide.title}</h1>
        <div class="subtitle">${guide.subtitle}</div>
      </div>
    </div>
    <div class="badges">
      <span class="badge accent">${guide.versionLabel}</span>
      <span class="badge">Windows 10 / 11 · x64</span>
    </div>
  </div>

  <div class="main">
    <div class="left">
      <div class="shot-wrap">
        <img class="shot" src="data:image/png;base64,${screenshotBase64}" alt="">
        <span class="marker m1">1</span>
        <span class="marker m2">2</span>
        <span class="marker m3">3</span>
        <span class="marker m4">4</span>
        <span class="marker m5">5</span>
      </div>
      <div class="legend">
        ${legend}
      </div>
      <div class="workspaces">
        ${workspaceCards}
      </div>
      <div class="controls-card">
        <h3>${guide.lang === 'en' ? 'Buttons & icons at a glance' : '按钮与图标速查'}</h3>
        <div class="controls">
          ${controls}
        </div>
      </div>
    </div>

    <div class="right">
      ${steps}
    </div>
  </div>

  <div class="footer">
    ${guide.footer}
  </div>
</body>
</html>`
}

const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 })
  for (const guide of guides) {
    const screenshotBase64 = fs.readFileSync(guide.screenshot).toString('base64')
    await page.setContent(buildHtml(guide, screenshotBase64), { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    for (const output of guide.outputs) {
      fs.mkdirSync(path.dirname(output), { recursive: true })
      await page.screenshot({ path: output, fullPage: true })
    }
    console.log(`[quick-start] wrote ${guide.outputs.map((output) => path.relative(projectRoot, output)).join(', ')}`)
  }
} finally {
  await browser.close()
}
