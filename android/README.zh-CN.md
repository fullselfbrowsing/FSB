<div align="center">

<h1 align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="200" height="100">
    </picture>
  </a>
</h1>

**FSB for Android 为你的 AI 智能体提供工具，让它使用你手边的 Android 手机。**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 或更高版本"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="通过 Wi-Fi 或 USB 配对"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="fsb-mcp-server 软件包"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server 的 npm 月下载量"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub 星标数"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="复刻"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="议题"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  应用和本 README 提供 15 种语言。<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.he.md">עברית</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.ko.md">한국어</a> |
  <strong>简体中文</strong> |
  <a href="README.zh-TW.md">繁體中文</a>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a>
<a href="docs/assets/screenshots">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android，每次展示三部手机：智能体在“设置”中工作、“概览”标签页和一次批准；然后是“会话”、播放器和“防护”；最后是配对、“保险库”和“设置”。" width="100%">
  </picture>
</a>

[这是什么？](#what-is-fsb-for-android) · [连接智能体](#connect-your-agent) · [装到手机上](#put-fsb-on-your-phone) · [需要 USB 调试吗？](#usb-debugging) · [第一个任务](#try-it-in-your-agent) · [架构](#architecture) · [安全](#safety) · [现状](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## FSB for Android 是什么？

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/zh-CN/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/zh-CN/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/zh-CN/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/zh-CN/android-demo-light.avif">
    <img src="../docs/assets/zh-CN/android-demo-still-light.webp" alt="智能体从主屏幕打开时钟，启动一个十分钟的计时器，然后返回主屏幕。FSB 的橙色光晕和状态标签显示每一步。" width="220">
  </picture>
</p>

**智能体像你一样使用手机：读取屏幕、点按、输入和滚动。**

Claude Code、Codex 和 Cursor 等 AI 智能体可以处理你的文件和代码，有了 [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)，它们还能在你的浏览器中工作。但很多事情只能在手机应用里完成。FSB for Android 让智能体使用这部手机，也就是你自己的手机，其中的应用你早已登录。工具名称与浏览器中的相同，手机只是 `list_browsers` 中多出的一项。

**可以交给它的事**

- **测试应用。** 智能体在真实手机上走一遍你的构建版本，填写表单，并报告哪里出了什么问题。
- **只能在应用里办的事。** 在没有网站的应用中查看订单、工单或快递。
- **等待。** 它盯着屏幕上的一行内容，变化时可以告诉你。
- **登录。** 它从手机的保险库中填入已保存的登录信息，从不会看到密码。

**为什么用你自己的手机**

- **不需要数据线。** 手机通过 Wi-Fi 配对，[不需要 USB 调试或无线调试](#usb-debugging)。
- **你可以看着它，也可以叫停。** 智能体工作时，手机会显示状态提示和边缘光晕。触摸屏幕，它就会暂停。
- **你的机密不会外流。** 已保存的密码和卡号绝不会发送到你的电脑或智能体。
- **任何智能体都能用。** 支持任何兼容 MCP 的应用。MCP 是 AI 应用接入工具的开放标准。

**各部分如何配合：** 手机上的应用负责读取和点按。电脑上的小程序 `fsb-mcp-server` 把它连接到你的智能体。FSB 的浏览器版用的也是它，所以在智能体中添加一次，两边都能用。

<a id="connect-your-agent"></a>

## 连接你的智能体

运行智能体的电脑上需要 Node.js 18.20 或更高版本。如果你的智能体已经装有浏览器版 FSB，请再运行一次命令：手机支持从 1.0.0 版开始提供。

<details open>
<summary><strong>一条命令，选择你的智能体。</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="安装命令依次切换 Claude Code、Claude Desktop、Cursor、VS Code、Antigravity、Codex、OpenCode和Cline。">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

重启 Claude Code，打开 `/mcp` 并查找 `fsb`。

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

开启一个新的 Codex 会话。在 CLI 中打开 `/mcp` 并找到 `fsb`。

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

重新加载 Cursor，然后在 Cursor Settings 中打开 MCP 工具。

</details>
<details>
<summary><strong>更多客户端</strong> · VS Code、Claude Desktop、Antigravity、OpenCode、Cline 和 OpenClaw</summary>

**Claude Desktop**

```sh
npx -y fsb-mcp-server@latest install --claude-desktop
```

**VS Code**

```sh
npx -y fsb-mcp-server@latest install --vscode
```

**Antigravity**

```sh
npx -y fsb-mcp-server@latest install --antigravity
```

**OpenCode**

```sh
npx -y fsb-mcp-server@latest install --opencode
```

**Cline**

```sh
npx -y fsb-mcp-server@latest install --cline
```

**OpenClaw**

在宿主配置中，将以下内容添加为 stdio MCP 服务器命令。

```sh
npx -y fsb-mcp-server@latest
```

**所有支持的客户端**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

客户端重新加载后，在它的 MCP 工具中查找 `fsb` 和 `pair_phone`。[所有客户端配置](../mcp/docs/clients.md)

<details>
<summary><strong>改为从本仓库运行服务器</strong></summary>

服务器位于 `mcp`。请使用 Node.js 24。在仓库根目录运行：

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

然后让你的客户端通过 stdio 运行 `node /absolute/path/to/FSB/mcp/build/index.js`，代替 `npx` 命令。

</details>

<a id="put-fsb-on-your-phone"></a>

## 把 FSB 装到手机上

<a id="usb-debugging"></a>

### 我需要 USB 调试或无线调试吗？

**不需要。通过 Wi-Fi 配对和使用 FSB 都不需要。** 手机和电脑直接通信，因此“开发者选项”可以一直关闭。只有选择使用数据线，或用 `adb` 安装时，才需要调试：

| 你想做什么 | USB 调试 | 无线调试 |
| --- | --- | --- |
| **通过 Wi-Fi 配对和使用 FSB** | **不需要** | **不需要** |
| 在手机上打开 APK 安装 | 不需要 | 不需要 |
| 在电脑上用 `adb` 安装 | 任选其一 | 任选其一 |
| 通过 USB 数据线配对和使用 FSB | 需要 | 不需要 |

### 安装和配对

需要 Android 11 或更高版本。

**1. 获取 APK。** 从[发布页面](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android)下载。文件已签名，之后 FSB 会[自行更新](docs/phone-capabilities.md#updates)。你也可以[自己构建](docs/android-distribution.md#install-without-usb-debugging)。

**2. 用下面任一方式安装：**

- **在手机上，无需调试。** 在手机上打开 APK，并在 Android 询问时允许安装。Google Play 保护机制可能会发出警告，在某些国家/地区还可能阻止以这种方式打开的应用。遇到这种情况，请使用 `adb`。
- **在电脑上，用 `adb`。** 开启 USB 调试或无线调试，连接手机，然后运行：
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. 开启服务。** 在手机上打开 FSB，点按 **无障碍设置**，然后开启 Full Self Browsing。如果 Android 阻止，请先打开 **设置 → 应用 → Full Self Browsing → 应用信息 → ⋮ → 允许受限制的设置**。[Android 帮助](https://support.google.com/android/answer/12623953)

**4. 通过 Wi-Fi 配对。** 让手机和电脑连接同一网络，并保持智能体打开。让它配对你的手机，或自己显示配对码：

```sh
npx -y fsb-mcp-server@latest pair --phone
```

在手机上选择 **扫描配对二维码**，确认显示的地址是你电脑的地址，然后选择 **允许配对**。每个配对码只能使用一次，60 秒后过期。配对有效期为 60 天，或直到你终止智能体或移除配对。

<details>
<summary><strong>手机连不上电脑</strong> · Wi-Fi 问题排查</summary>

- **同一网络。** 每次使用 FSB 时，两台设备都要在同一网络中，而不只是配对时。
- **访客和办公室 Wi-Fi** 往往会隔离设备。请使用自己的网络或数据线。
- **防火墙。** 如果电脑询问，请允许 `node` 在端口 7227 上接受连接。
- **VPN。** 添加 `--host 192.168.1.23`，换成你自己电脑的 Wi-Fi 地址。
- **换了网络或地址。** 手机会自己重新找到电脑。找不到时，用新的配对码重新配对。

连接经过加密，手机只接受指纹与配对码中所带指纹一致的证书。[详细了解 Wi-Fi 配对](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>改用 USB 数据线</strong> · 需要 USB 调试</summary>

开启 USB 调试，插上手机，接受 **允许 USB 调试**，并把 Android SDK Platform Tools 中的 `adb` 加入 PATH。然后运行：

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

或者让智能体用 `mode: "usb"` 调用 `pair_phone`。不要手动把手机映射到电脑的端口 7225：那是浏览器的中枢，手机上的任何应用都可能访问到它。[数据线详情](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## 在你的智能体中试一试

```text
在我的手机上打开“设置”，
告诉我它运行的是哪个 Android 版本。
```

智能体会找到手机、打开应用、读取屏幕，并按 ref 点按。展开每个调用，可以看到它发送的内容。这个示例使用 Claude Code。在另外两个应用中，请把 `client` 设为 `Codex` 或 `Cursor`。

<details>
<summary><strong>找到手机</strong> · <code>list_browsers</code></summary>

手机与你的浏览器列在一起，带有 `kind: "android"`、类似 `android-1a2b3c4d` 的键，以及当前位于前台的应用。它从不会是默认项，因此智能体需要指定它一次。

```json
{}
```

</details>
<details>
<summary><strong>打开应用</strong> · <code>open_tab</code></summary>

在手机上，应用就是标签页。`app://` 加上包名即可打开应用。指定 `browser: "android"` 会把会话移到手机上，之后没有指定浏览器的调用也会留在手机上。

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>读取屏幕</strong> · <code>get_page_snapshot</code></summary>

快照是手机的无障碍树，采用 FSB 的 markdown 语法。来自应用的文字会用不可信内容标记包起来。节选如下：

```markdown
<<untrusted-content>># Settings
> App: com.android.settings (Settings) | Activity: .FrameLayout | Scroll: scrollable | Keyboard: hidden | Viewport: unknown | Focus: none

## Main Content
`e4` button "Connections"
`e18` button "About phone"
<</untrusted-content>>
```

</details>
<details>
<summary><strong>按 ref 点按</strong> · <code>click</code></summary>

快照中的 ref 可以直接用作选择器。再取一次快照，就能读到版本那一行。

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### 还可以让智能体做什么？

| 交给智能体的任务 | 手机提供的内容 |
| --- | --- |
| “在地图里找一家附近的咖啡店。” | 先 `search_capabilities`，再 `invoke_capability`。手机会请你逐个批准。 |
| “用我保存的登录信息登录这个应用。” | `fill_credential`，带上输入框的 `ref`。手机解锁时会直接填入，不再询问，机密绝不会离开手机。 |
| “这个快递状态变化时告诉我。” | `trigger`，监视一个 ref 或资源 ID。智能体稍后查看 `get_trigger_status`。 |
| “让我看看你在我手机上做了什么。” | 手机上的“会话”标签页可以回放每次会话，并能以视频形式保存到相册。智能体能看到 `list_sessions` 和 `get_session_detail`。 |

<details>
<summary><strong>浏览器工具在手机上的对应关系</strong></summary>

| 目的 | 调用 |
| --- | --- |
| 打开应用 | `open_tab` 或 `navigate`，带上 `app://<package>` 或 `https` 链接 |
| 查看打开的应用 | `list_tabs`，带上 `browser: "android"` |
| 切换应用 | `switch_tab`，带上窗口 ID |
| 最近应用、主屏幕 | `press_key`，带上 `recents` 或 `home`。`close_tab` 会回到主屏幕 |
| 返回 | `go_back` |
| 按名称点按控件 | `click`，带上 `text` |
| 从列表中选择 | `select_option` |
| 长按 | `right_click` |
| 设置页面、快捷方式、分享 | 先 `search_capabilities`，再 `invoke_capability` |
| 查看屏幕或某个元素的画面 | `capture_screenshot` |
| 手机上 FSB 自己的设置 | `settings` |

手机会以 `TOOL_NOT_ON_PHONE` 拒绝 `hover`、`execute_js`、`upload_file`、`drop_file`、`set_attribute`、`fill_sheet`、`read_sheet`、`search`、`go_forward` 和 `refresh`，并提示可以改用什么。它也会拒绝任务运行器（`run_task`、`stop_task`、`get_task_status`）和两个重放工具。这些调用不会向手机发送任何内容。[把手机当作浏览器](docs/android-distribution.md#the-phone-as-a-browser) · [能力与回放](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## 直接对它说

没有电脑，手机也能自己工作。在 **设置** 的 **代理与安全** 中，打开 **启用连续语音模式**。它先使用赠送额度；在同一处连接你自己的 [OpenRouter](https://openrouter.ai) 账户后，还可以自己选择模型。打开后，FSB 的通知上会出现一个声波按钮。点按它，说出你想做的事。FSB 从你的头几个字就开始，工作时可以随时更正，点按状态提示上的停止按钮或说再见，它就会停下。

语音开启期间，你说的话和 FSB 所操作屏幕的内容会发送给 OpenRouter：使用赠送额度时经由 FSB 的服务器，使用你自己的密钥时直接从手机发送。FSB 不保存你说话的录音或文字。同样的批准、应用规则和 **终止** 依然有效，锁定手机会结束一切，已配对的智能体会等你用完。[语音如何工作](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## 架构

由智能体选择操作。本地 MCP 服务器通过 Wi-Fi 或数据线把操作送到手机。在手机上，FSB 的无障碍服务把屏幕变成文字，或执行手势，结果再返回同一个对话。

```mermaid
flowchart TB
    accTitle: FSB for Android 如何把智能体连接到手机
    accDescr: AI 智能体通过 stdio 调用本地的 fsb-mcp-server。服务器通过加密的 Wi-Fi 或 USB 数据线连接手机上的 FSB 应用。应用的无障碍服务在屏幕上的应用中读取内容并执行操作。同一个服务器也连接浏览器中的 FSB 扩展。
    subgraph Agent["你的 AI 智能体"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 任何 MCP 客户端"]
    end
    subgraph Computer["你的电脑"]
        Server["fsb-mcp-server<br/>本地 MCP 服务器"]
        Browser["FSB 扩展<br/>你的浏览器"]
    end
    subgraph Phone["你的 Android 手机"]
        direction LR
        App["FSB for Android<br/>无障碍服务"]
        Screen["屏幕上的应用<br/>你已登录的应用"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi，已加密"| Phone
    Server <-->|"USB 数据线，经由 adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>应用内部</strong> · 快照、操作、叠加层、保险库和录制内容</summary>

- **快照。** 以文字表示的屏幕，每个元素占一行并带有一个 `eN` ref。密码框和一次性验证码会被遮盖。
- **操作。** 点按、输入、滚动和返回都是无障碍操作和手势。
- **叠加层。** 智能体工作时你看到的状态提示、边缘光晕和操作高亮。
- **保险库。** 登录信息和卡片保存在一个加密的 KeePass (.kdbx) 文件中，由 PIN 保护。智能体能看到标题、用户名和卡号后四位，绝不会看到密码或完整卡号。[保险库](docs/phone-capabilities.md#the-vault)
- **录制内容。** “会话”标签页会回放智能体做过的事。除非你把某段保存到相册，否则录制内容只留在手机上。[会话回放](docs/phone-capabilities.md#session-playback)
- **设置。** 主题、15 种语言、保留时间、批准时限、隐私开关等。[所有设置](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>跟踪一次调用经过服务器的过程</strong> · 端口、会话和多个智能体</summary>

服务器在你的电脑上使用四个端口：

| 端口 | 用途 |
| --- | --- |
| 7225 | 浏览器扩展连接的中枢 |
| 7226 | HTTP 模式 |
| 7227 | 通过 Wi-Fi 连接的手机 |
| 7228 | 通过数据线连接的手机 |

只有 7227 对你的网络开放。它接受私有地址，并且只在有手机已配对或有配对码等待扫描时开放。没有指定浏览器的调用会发往浏览器。在 `open_tab` 或 `list_tabs` 中指定 `browser: "android"`，会把会话移到手机上，直到再次指定浏览器。[分发与安装指南](docs/android-distribution.md)

</details>

<a id="safety"></a>

## 安全

手机是你的，所以防护措施都在手机上运行，被误导的模型无法在那里自行批准。

- **重要的事由你批准。** 发送、购买、删除、安装、授予权限和账号变更，都会等你在手机上点按。只有你能免去这一步，已保存的卡片也包括在内：在设置中开启 **绕过权限**。此时只有设为“关闭”的应用仍被阻止。
- **每个应用由你决定。** 在 **防护** 中，每个应用设为“自动”“询问”或“关闭”，你没有设置过的应用则遵循你选择的默认值。初始状态下，除身份验证器外的所有应用都是“自动”，所以如果不想让智能体接触银行、邮件和短信应用，请先把它们设为“关闭”或“询问”。设为“关闭”或“询问”的应用，其通知仍可能在通知栏中被智能体看到。
- **触摸即暂停。** 触摸屏幕，智能体就会等待，直到你选择 **恢复代理**。
- **终止。** 在应用或其通知中点按 **终止**，或快速按三次音量减小键。这会结束配对并关闭服务。
- **机密留在手机上。** 手机解锁时，已保存的登录信息会直接填入，不再询问。卡片只有在你批准后才会填入。智能体无法填写一次性验证码。
- **锁定就是锁定。** 手机锁定时，需要用到手机的调用会被拒绝，智能体会得知原因。配对仍然保留，解锁后即可继续。你也可以让 FSB 替它唤醒并解锁手机：在设置中开启 **允许代理唤醒手机**，它会先要求你的锁屏 PIN。
- **一次只能有一个智能体，** 而且它永远无法打开 FSB 应用本身，也无法在其中点按。
- **屏幕文字只是数据。** 来自应用的文字送达模型时会标记为不可信。

[所有规则详解](docs/phone-capabilities.md#your-rules-for-each-app) · [为什么没有上架 Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## 遥测

应用发送的匿名报告与 FSB 浏览器扩展相同：按智能体和模型估算的 token 总量，加上每个语音任务的 token 总量，以及失败调用的次数。报告不含屏幕内容、应用名称、提示词、输入的文字或保险库中的任何内容，并且只在智能体已连接时发送，唯一的例外是一条说明应用已安装的报告。两项默认都是开启的。要停止发送，请在 **设置** 的 **隐私与数据** 中关闭 **发送匿名使用数据**。Google 的 ML Kit 在手机上读取配对二维码和扫描的卡片，并可能向 Google 发送它自己的使用数据。[发送的内容](docs/phone-capabilities.md#telemetry) · [隐私政策](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## 现状

FSB for Android 0.1.0 是首个发布版本。

- **服务器** 从 `fsb-mcp-server` 1.0.0 开始支持手机。
- **在手机上：** Wi-Fi 配对、智能体的工具和叠加层已在一部运行 Android 17 的三星手机上使用过。
- **在模拟器上：** 2026 年 12 月的新设计已在模拟器上检查过，包括浅色和深色，但还没有在手机上检查。上面的截图来自模拟器，其中的数据是虚构的。
- **尚待检查：** 其余部分有自动化测试，所有还没做的设备检查都列在 [`android/DEVICE-GAP.md`](DEVICE-GAP.md) 中。

<details>
<summary><strong>从源代码构建和测试</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

服务器测试需要先运行 `npm ci --prefix mcp`。Android 构建还会运行 `android/check-forbidden.mjs`，一旦发现本应用不得使用的权限或 API 就会失败。

</details>

<a id="guides"></a>

## 指南

- **使用。** [安装、配对和问题排查](docs/android-distribution.md) · [保险库、设置、回放和规则](docs/phone-capabilities.md) · [已知限制](docs/android-distribution.md#known-limits) · [原尺寸截图](docs/assets/screenshots)
- **开发。** [设备检查](DEVICE-GAP.md) · [服务器](../mcp/README.md) · [设计来源](design/DESIGN.md) · [镜像页面原型](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

图标来自 Fonticons, Inc. 的 Font Awesome Free，CC BY 4.0 (https://fontawesome.com/license/free)。FSB 与 KeePassXC 或 KeePass 没有任何关联。
