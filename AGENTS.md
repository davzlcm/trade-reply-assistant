# AGENTS.md — 外贸回复助手 3.3.0

本文件供编码代理（Codex 等）快速了解项目；面向用户的完整说明见 `README.md`。

## 项目概述

- **外贸回复助手 / Trade Reply 3.3.0**：Windows 10/11 x64 桌面应用，技术栈 **Tauri 2 + React + Rust**。
- 工作区：**翻译 / 邮件 / 消息**；机器翻译为 DeepL、微软翻译、谷歌翻译；AI 服务商为 DeepSeek、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter、自定义接口。
- 邮件和消息工作区仅支持 AI 模型；每个服务最多 3 个保留模型；提示词集中在 `shared/prompts.json`。
- 界面支持中文 / English；历史记录按工作区本地保存；API Key 用 Windows DPAPI 加密。
- 当前仅面向 Windows；其他平台尚未规划实现。

## 常用命令

```powershell
pnpm test                 # Rust 单元测试（85 项）
pnpm build                # 前端 Vite 构建
pnpm test:e2e             # 构建 Tauri debug 并运行 scripts/e2e.mjs
node scripts/e2e.mjs      # 复用已构建 debug exe（或通过 TRADE_REPLY_E2E_EXE 指向 release exe）
pnpm run pack             # 生成 release 便携版、NSIS 安装包与 SHA256SUMS
pnpm test:packaged        # 对 release 便携产物做打包冒烟
node scripts/build-quick-start.mjs  # 重新生成中英文图片版使用说明
```

测试只使用本地 mock 和测试字符串，不需要真实 API Key。`pnpm run pack` 会清理 `release/` 中旧版本产物。

## 关键实现提示

- **右键菜单**：`src/main.jsx` 在 `contextmenu` 捕获阶段只对 `[data-native-context-menu]` 放行；目前只有 `src/components/Composer.jsx` 的 `.composer-textarea` 带该属性。标题栏空白处、结果区、侧栏、托盘，以及设置/模型配置输入必须继续抑制右键菜单。
- **标题栏拖动**：使用 Tauri 的 `data-tauri-drag-region="deep"`，不要恢复 CSS `-webkit-app-region`（会触发 Windows 原生系统菜单）。
- **悬停提示**：自定义 TooltipLayer 与 JSX 中的 DOM `title` 悬浮属性已移除；保留 `aria-label` 以及测试/错误/Toast 结果提示。
- **设置页**：每个服务最多 3 个模型；读取旧设置时截断超限模型；测试连接直接并行检测全部已保存模型；模型下拉中专用翻译服务不显示“按字符计费”副标题。
- **窗口稳定性**：不要启用 `--in-process-gpu`，不要把主窗口改为透明/分层窗口；HTTP、DPAPI、文件 I/O 不得阻塞 UI 线程。窗口尺寸记忆见 `src-tauri/src/window_state.rs`。
- **版本与发布**：版本号在 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` / `Cargo.lock`、HTTP User-Agent 与 E2E 版本断言中保持一致；只有明确要求发布时才重建 `release/` 并更新校验值。

## 安全与协作约束

- 不把真实 API Key、真实 `%APPDATA%` 设置、客户邮件或 WebView2 LevelDB 写入源码、测试、日志、截图或提交；测试只用本地 mock 与测试字符串。
- 只改与当前请求相关的文件；不删除现有功能；不擅自新增服务商、云同步、遥测、自动更新或跨平台能力；保持中英文文案与设置兼容。
- 功能或界面变化应补测试并运行现有测试；不跳过失败测试或伪报结果。
- `node_modules/`、`dist/`、`release/`、`.tmp/`、`src-tauri/target/` 已在 `.gitignore` 中忽略。
