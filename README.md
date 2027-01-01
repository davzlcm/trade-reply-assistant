# 外贸回复助手 / Trade Reply 3.3.6

一个面向外贸业务的 **翻译与回复工具（Windows 桌面版与 Android 预览版）**：翻译客户消息、优化邮件、生成简短自然的聊天回复。

基于 **Tauri 2 + React + Rust**，安装包轻巧，不内置任何 API Key。支持 DeepL、微软翻译、谷歌翻译，以及 DeepSeek、GLM、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter 或自定义 AI 接口。

![外贸回复助手 · 浅色界面](docs/preview-light.png)

![外贸回复助手 · 深色界面](docs/preview-dark.png)

## 功能亮点

- **三个工作区**：翻译 / 邮件 / 消息，历史记录按工作区分开保存。
- **机器翻译**：DeepL、微软翻译（Azure AI Translator v3）、谷歌翻译。
- **AI 大模型**：DeepSeek、GLM（智谱）、ChatGPT、Anthropic（Claude）、Gemini、Qwen、OpenRouter、自定义 OpenAI 兼容接口。
- **邮件优化**：更正式 / 更礼貌 / 更简洁 / 更符合商务表达四种方式。
- **消息回复**：把想法改成简短自然的 WhatsApp / 在线客服回复。
- **中英文界面**：标题栏 `CN / EN` 一键切换，适合分享给海外客户。
- **本地与隐私**：API Key 经 Windows DPAPI 加密，只保存在本机；请求由 Rust 主进程直接发往所选服务商，没有中间服务器。
- **桌面体验**：4 套浅色调 + 深色模式、托盘菜单、关闭到托盘、单实例、窗口尺寸记忆、`Ctrl + 滚轮` 界面缩放（80%–150%）。

## 下载与安装

前往 [Releases](https://github.com/davzlcm/trade-reply-assistant/releases/latest) 下载最新版本：

- **安装版（推荐）**：[TradeReplyAssistant-3.3.6-x64-setup.exe](https://github.com/davzlcm/trade-reply-assistant/releases/download/v3.3.6/TradeReplyAssistant-3.3.6-x64-setup.exe)
- **单文件便携版**：[TradeReplyAssistant-3.3.6-portable.exe](https://github.com/davzlcm/trade-reply-assistant/releases/download/v3.3.6/TradeReplyAssistant-3.3.6-portable.exe)
- **校验值**：[SHA256SUMS.txt](https://github.com/davzlcm/trade-reply-assistant/releases/download/v3.3.6/SHA256SUMS.txt)
- **中文图片说明**：[使用说明.png](docs/使用说明.png)
- **English Quick Start**：[Quick-Start-Guide.png](docs/Quick-Start-Guide.png)

系统要求：**Windows 10 / 11 x64**，需要 Microsoft Edge WebView2 Runtime（Windows 10 21H2 / Windows 11 通常已自带；安装版在缺少时会尝试自动安装）。安装版按当前用户安装，不需要管理员权限。

程序当前未签名，Windows SmartScreen 可能提示“未知发布者”；选择“更多信息 → 仍要运行”即可。便携版删除 exe 即可移除程序；如需同时清除配置与历史，可删除 `%APPDATA%\com.tradereply.desktop`。

## 快速上手

1. **选择工作区**：左侧切换 **翻译 / 邮件 / 消息**。翻译可使用机器翻译或 AI 模型；邮件和消息仅使用 AI 模型。
2. **配置翻译模型**：点击右上角 **滑杆图标**，选择 DeepL / 微软翻译 / 谷歌翻译，点击“获取 API 密钥”到官网申请并粘贴到 API Key，点击 **测试连接**。
3. **配置 AI 模型**：在同一设置窗口选择服务商，填写 API Key；点击 **同步模型** 勾选需要的模型（每个服务最多 **3** 个，自动保存），也可手动输入模型名，多个用分号分隔后按回车。点击 **测试连接** 会自动检测全部已保存模型并逐个显示结果。
4. **切换模型**：点击标题栏中的模型名称选择已配置的模型。
5. **开始使用**：选好输入 / 输出语言并输入内容，按 `Enter` 生成，`Shift + Enter` 换行；点击中间 `⇄` 可互换左右语言和内容；结果区右上角按钮可一键复制，生成中可在进度区点「取消」并继续编辑。工作区输入框的右键菜单可剪切、复制、粘贴和全选。API 配置的文本输入框可右键复制、粘贴和剪切。
6. **界面操作**：`Ctrl + 滚轮` 缩放 80%–150%，`Ctrl + 0` 恢复 100%；点击 `CN / EN` 切换中英文；点击外观按钮选择色调或深色模式；点击关闭按钮会收起到系统托盘，右键托盘图标可退出。

![外贸回复助手快速上手说明](docs/使用说明.png)

![Trade Reply Quick Start Guide](docs/Quick-Start-Guide.png)

## 模型与额度说明

### 机器翻译（仅用于“翻译”工作区）

| 服务 | 说明 |
| --- | --- |
| **DeepL** | 默认地址 `https://api-free.deepl.com`；付费 Growth / Pro 改为 `https://api.deepl.com`。新注册 Developer 套餐为一次性 100 万字符免费额度；原有 API Free 老账户每月 50 万字符，以 DeepL 后台为准。 |
| **微软翻译** | Azure AI Translator v3，默认 `https://api.cognitive.microsofttranslator.com`。免费层 F0 每月 200 万字符；区域型资源需填写区域（如 `eastasia`）。 |
| **谷歌翻译** | Google Cloud Translation Basic v2，默认 `https://translation.googleapis.com`。每月 50 万字符免费，超出后按字符计费；需在 Google Cloud 启用 Cloud Translation API。 |

### AI 大语言模型（翻译 / 邮件 / 消息）

支持 **DeepSeek、GLM（智谱）、ChatGPT、Anthropic、Gemini、Qwen、OpenRouter、自定义接口**。每个服务可保存最多 3 个模型。使用 GLM 时，如果模型列表接口不可用，可以选择内置目录中的模型或手动输入模型 ID。使用 AI 模型时，内容会发送到你所配置的服务商或网关。请自行向相应服务商申请 API Key。部分海外服务可能需要可访问的网络或兼容网关，本工具不提供代理，也不代为开通服务或额度。

## 数据与隐私

- 应用没有自有服务器；翻译与 AI 请求由本机 Rust 主进程直接发送到所选服务端点。
- API Key 使用 Windows DPAPI 加密后保存在本机设置文件中，不写入明文、不返回给界面进程、不写入日志。
- 设置与窗口尺寸：`%APPDATA%\com.tradereply.desktop\settings.json`、`window-state.json`；历史记录、语言与主题偏好等 WebView2 数据位于 `%APPDATA%\com.tradereply.desktop\EBWebView`。
- 每个工作区最多保存 60 条历史记录；“清空”只影响当前工作区且不可撤销。
- 卸载时可在 Windows“设置 → 应用”中卸载，或运行安装目录下的 `uninstall.exe`；勾选“删除应用数据”会一并清理设置与历史。

### 真实服务商测试

在应用的 API 配置页直接填写自己的测试密钥。Windows 使用 DPAPI，Android 使用系统 Keystore 保护保存的密钥。测试通过应用现有的翻译、邮件和消息入口使用已保存的密钥，建议只发送合成样例。报告只记录平台、服务商、模型 ID、耗时和错误码。使用独立且限额的测试密钥有助于控制费用。密钥由使用者留存在本机配置中。

模型菜单的「自动选择 · 优先快速」仅在已配置的服务中选择。翻译优先使用已配置的机器翻译；邮件和消息优先使用已保留的快速 AI 模型。手动选过的模型可继续使用，可随时切回自动。连接失败或超时后仍可重试当前模型，切换服务商需手动操作。长邮件优化将原文作为一封邮件发给当前模型，便于保留前后条件和统一称呼。

## 从源码构建

环境要求：Windows x64、Node.js 22+、pnpm 10/11、Rust stable（推荐 MSVC 工具链）、Visual Studio C++ Build Tools、WebView2 Runtime。

```powershell
pnpm install
pnpm start          # tauri dev（开发窗口）
pnpm dev            # 仅 Vite 前端开发服务器
pnpm build          # 仅构建 React 前端到 dist/
pnpm test           # Rust 单元测试
pnpm test:e2e       # 构建 Tauri debug 并通过真实 WebView2 运行端到端测试
pnpm run pack       # 生成安装包与单文件便携 exe，并更新 release/SHA256SUMS.txt
pnpm test:packaged  # 对 release 中便携产物做打包冒烟测试
pnpm test:all       # Rust 单元测试 + 端到端测试
node scripts/build-quick-start.mjs  # 重新生成中英文图片版使用说明
```

测试只使用本地 mock 服务和测试字符串，不需要真实 API Key。`pnpm run pack` 会清理 `release/` 中与当前版本/目标不符的旧产物。

### 项目结构

```text
src/                 React 界面与工作区（翻译 / 邮件 / 消息）
src/lib/             前端 API 适配、中英文文案、语言检测、偏好存储
src-tauri/           Tauri 2 + Rust 后端（窗口/托盘、翻译、AI 请求、DPAPI 设置存储）
shared/              语言、服务商、模型目录、邮件方式与提示词配置
scripts/             E2E、打包冒烟、发布收尾、图标与使用说明图生成脚本
assets/              应用图标源文件
docs/                界面截图与中英文图片版使用说明
release/             本地打包输出（已在 .gitignore 中忽略）
```

## Android 预览

Android 预览版面向 Android 7.0 及以上的 ARM64 手机。安装包在 [GitHub Releases](https://github.com/davzlcm/trade-reply-assistant/releases/tag/android-v3.3.0-preview.3) 提供。Android 版与 Windows 版共用 React 界面组件、Rust 服务调用和提示词。手机上提供翻译、邮件和消息三个工作区，支持 API 配置、模型切换、复制与本地历史。系统会保留各平台各自的设置，Android 的 API Key 由 Android Keystore 保护。

- 在底部切换工作区，切换期间保留各工作区的草稿。输入栏支持粘贴，输入和输出语言可以在同一行切换。
- 在右上角打开历史，可搜索原文或结果、按工作区筛选，点一条记录返回工作区。
- 在设置列表中点选服务商可进入全屏配置页。外观页提供月白、暖砂、青瓷、雾蓝和深色。

构建需要 JDK 21、Android SDK Platform 36、Build-Tools 36、Android NDK 和 Rust 的 `aarch64-linux-android` 目标。设置 `JAVA_HOME`、`ANDROID_HOME` 和 `NDK_HOME` 后，在仓库根目录执行下列命令。[Tauri 的 Android 环境说明](https://v2.tauri.app/start/prerequisites/#android)

```powershell
pnpm install --frozen-lockfile
pnpm test:android-ui
pnpm android:apk
```

内测命令生成由 Android 调试密钥签名的 ARM64 APK，生成目录为 `src-tauri/gen/android/app/build/outputs/apk/`。打开应用后在右上角设置里填写自己的服务商 API Key。GitHub 预览 APK 使用维护者的发布密钥。设备上已有调试签名版本时，需先备份所需内容，再卸载调试版并安装预览 APK。卸载会清除现有应用数据。

## 已知限制

- 稳定发布为 **Windows x64**，Android 目前为 **ARM64 内测**。
- 可执行文件未签名，首次运行可能出现 SmartScreen 提示。
- 每个服务只保存一套 API Key；翻译以完整结果返回。当前开发优先提高跨服务商的输出可靠性和邮件连贯性。
- 无应用内代理设置；无自动更新与云同步。
- 多显示器与不同 DPI 组合下的窗口/托盘位置尚未完整实机验证。

## 参与贡献

欢迎提交 Issue 或 Pull Request。改动后请运行相关测试（至少 `pnpm test`；涉及界面/交互时运行 `pnpm test:e2e`），不要在源码、测试或截图中加入真实 API Key、客户邮件或个人数据。

## 许可与致谢

本项目使用 **MIT License**，详见 [LICENSE](LICENSE)。

提示词、长文分块和空结果重试策略改编自 MIT 许可的 [dsh-chat-translator](https://github.com/davzlcm/dsh-chat-translator)；Tauri、React、Rust crates 与 WebView2 的许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
