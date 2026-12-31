# AGENTS.md — 外贸回复助手 3.3.5

本文件供编码代理（Codex 等）快速了解项目；接手交接请先阅读 `CODEX_HANDOFF.md`，面向用户的完整说明见 `README.md`。

## 项目概述

- **外贸回复助手 / Trade Reply 3.3.5**：Windows 10/11 x64 桌面应用，技术栈 **Tauri 2 + React + Rust**；公开仓库 <https://github.com/davzlcm/trade-reply-assistant>。
- 工作区：**翻译 / 邮件 / 消息**；机器翻译为 DeepL、微软翻译、谷歌翻译；AI 服务商为 DeepSeek、GLM、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter、自定义接口。
- 邮件和消息工作区仅支持 AI 模型；每个服务最多 3 个保留模型；提示词集中在 `shared/prompts.json`。
- 界面支持中文 / English；历史记录按工作区本地保存；API Key 用 Windows DPAPI 加密。
- Windows x64 为主线。Android ARM64 提供内测构建，与 Windows 共用业务代码。Android 的原生工程位于 `src-tauri/gen/android/`，其他平台由用户决定。

## 平台子项与验证边界

在同一仓库按 Windows、Android、macOS、iOS 四个子项管理。共享的翻译、邮件、消息与服务商逻辑继续复用。原生入口、平台专属界面、测试命令和打包产物按平台维护。

- **Windows**：桌面窗口、托盘及安装包由 Windows 子项验证。仅做 Android 界面或原生交互时，不启动 Windows 桌面应用跑端到端测试。
- **Android**：维护 `src-tauri/gen/android/`、移动专属界面和 APK。浏览器触屏测试可快速验证页面逻辑，Android 模拟器安装 APK 验证 WebView、系统键盘和触摸手势，实体手机负责确认机型特有表现。模拟器构建与 ARM64 手机安装包独立产出。
- **macOS**：独立记录桌面适配、测试和发布任务，待该平台子项启动后执行。
- **iOS**：独立记录手机适配、模拟器验证和发布任务，待该平台子项启动后执行。

单平台任务默认只运行该平台的构建和测试。共享业务逻辑有变更时先运行对应单元测试；如果确实需要启动另一个平台做回归，先说明具体影响和测试范围。

当前优先维护已有翻译、邮件和消息流程。流式输出从本期开发计划移除，WPF 计划已取消。

## 常用命令

```powershell
pnpm test                 # Rust 单元测试
pnpm test:android-ui      # 手机界面测试（在 Edge 中模拟触屏）
pnpm android:apk          # Android ARM64 调试签名 APK
pnpm build                # 前端 Vite 构建
pnpm test:e2e             # 构建 Tauri debug 并运行 scripts/e2e.mjs
node scripts/e2e.mjs      # 复用已构建 debug exe（或通过 TRADE_REPLY_E2E_EXE 指向 release exe）
pnpm run pack             # 生成 release 便携版、NSIS 安装包与 SHA256SUMS
pnpm test:packaged        # 对 release 便携产物做打包冒烟
node scripts/build-quick-start.mjs  # 重新生成中英文图片版使用说明
```

测试只使用本地 mock 和测试字符串，不需要真实 API Key。`pnpm run pack` 会清理 `release/` 中旧版本产物。

## 关键实现提示

- **右键菜单**：`src/main.jsx` 在 `contextmenu` 捕获阶段只对 `[data-native-context-menu]` 放行。目前只有 `src/components/Composer.jsx` 的 `.composer-textarea` 使用原生菜单。API 配置的文本输入使用 `SettingsInputMenu.jsx` 提供复制、粘贴和剪切。标题栏空白处、结果区、侧栏、托盘和设置页其他区域继续抑制默认菜单。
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
