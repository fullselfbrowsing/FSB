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

**FSB for Android 為你的 AI 代理程式提供工具，讓它使用你手邊的 Android 手機。**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 以上版本"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="透過 Wi-Fi 或 USB 配對"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="fsb-mcp-server 套件"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server 的 npm 每月下載次數"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub 星號數"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="分支"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="議題"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  應用程式和這份 README 提供 15 種語言。<br>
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
  <a href="README.zh-CN.md">简体中文</a> |
  <strong>繁體中文</strong>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a>
<a href="docs/assets/screenshots">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android，每次展示三支手機：代理程式在「設定」中工作、「概覽」分頁和一次核准；接著是「工作階段」、播放器和「防護」；最後是配對、「保險庫」和「設定」。" width="100%">
  </picture>
</a>

[這是什麼？](#what-is-fsb-for-android) · [連接代理程式](#connect-your-agent) · [裝到手機上](#put-fsb-on-your-phone) · [需要 USB 偵錯嗎？](#usb-debugging) · [第一個任務](#try-it-in-your-agent) · [架構](#architecture) · [安全](#safety) · [現況](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## FSB for Android 是什麼？

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/zh-TW/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/zh-TW/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/zh-TW/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/zh-TW/android-demo-light.avif">
    <img src="../docs/assets/zh-TW/android-demo-still-light.webp" alt="代理程式從主畫面開啟時鐘，啟動十分鐘的計時器，然後返回主畫面。FSB 的橘色光暈和狀態標籤會顯示每一步。" width="220">
  </picture>
</p>

**代理程式像你一樣使用手機：讀取畫面、輕觸、輸入和捲動。**

Claude Code、Codex 和 Cursor 等 AI 代理程式可以處理你的檔案和程式碼，有了 [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)，它們還能在你的瀏覽器中工作。但很多事情只能在手機應用程式裡完成。FSB for Android 讓代理程式使用這支手機，也就是你自己的手機，裡面的應用程式你早已登入。工具名稱與瀏覽器中的相同，手機只是 `list_browsers` 中多出的一項。

**可以交給它的事**

- **測試應用程式。** 代理程式在真正的手機上走一遍你的組建版本，填寫表單，並回報哪裡壞了、壞了什麼。
- **只能在應用程式裡辦的事。** 在沒有網站的應用程式中查看訂單、服務單或配送進度。
- **等待。** 它盯著畫面上的一行內容，有變化時可以告訴你。
- **登入。** 它從手機的保險庫填入已儲存的登入資訊，從不會看到密碼。

**為什麼用你自己的手機**

- **不需要傳輸線。** 手機透過 Wi-Fi 配對，[不需要 USB 偵錯或無線偵錯](#usb-debugging)。
- **你可以看著它，也可以叫停。** 代理程式工作時，手機會顯示狀態標示和邊緣光暈。觸碰畫面，它就會暫停。
- **你的機密不會外流。** 已儲存的密碼和卡號絕不會傳送到你的電腦或代理程式。
- **任何代理程式都能用。** 支援任何相容於 MCP 的應用程式。MCP 是 AI 應用程式接上工具的開放標準。

**各部分如何配合：** 手機上的應用程式負責讀取和輕觸。電腦上的小程式 `fsb-mcp-server` 把它連接到你的代理程式。FSB 的瀏覽器版用的也是它，所以在代理程式中加入一次，兩邊都能用。

<a id="connect-your-agent"></a>

## 連接你的代理程式

執行代理程式的電腦上需要 Node.js 18.20 以上版本。如果你的代理程式已經裝有瀏覽器版 FSB，請再執行一次指令：手機支援從 1.0.0 版開始提供。

<details open>
<summary><strong>一行指令，選擇你的代理程式。</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="安裝指令會依序切換 Claude Code、Claude Desktop、Cursor、VS Code、Antigravity、Codex、OpenCode和Cline。">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

重新啟動 Claude Code，開啟 `/mcp` 並尋找 `fsb`。

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

開啟新的 Codex 工作階段。在 CLI 中開啟 `/mcp` 並找到 `fsb`。

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

重新載入 Cursor，然後在 Cursor Settings 中開啟 MCP 工具。

</details>
<details>
<summary><strong>更多用戶端</strong> · VS Code、Claude Desktop、Antigravity、OpenCode、Cline 和 OpenClaw</summary>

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

在主機設定中，將以下內容新增為 stdio MCP 伺服器指令。

```sh
npx -y fsb-mcp-server@latest
```

**所有支援的用戶端**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

用戶端重新載入後，在它的 MCP 工具中尋找 `fsb` 和 `pair_phone`。[所有用戶端設定](../mcp/docs/clients.md)

<details>
<summary><strong>改從這個儲存庫執行伺服器</strong></summary>

伺服器位於 `mcp`。請使用 Node.js 24。在儲存庫根目錄執行：

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

接著讓你的用戶端透過 stdio 執行 `node /absolute/path/to/FSB/mcp/build/index.js`，取代 `npx` 指令。

</details>

<a id="put-fsb-on-your-phone"></a>

## 把 FSB 裝到手機上

<a id="usb-debugging"></a>

### 我需要 USB 偵錯或無線偵錯嗎？

**不需要。透過 Wi-Fi 配對和使用 FSB 都不需要。** 手機和電腦直接通訊，因此「開發人員選項」可以一直關閉。只有選擇使用傳輸線，或用 `adb` 安裝時，才需要偵錯：

| 你想做什麼 | USB 偵錯 | 無線偵錯 |
| --- | --- | --- |
| **透過 Wi-Fi 配對和使用 FSB** | **不需要** | **不需要** |
| 在手機上開啟 APK 安裝 | 不需要 | 不需要 |
| 在電腦上用 `adb` 安裝 | 擇一即可 | 擇一即可 |
| 透過 USB 傳輸線配對和使用 FSB | 需要 | 不需要 |

### 安裝和配對

需要 Android 11 以上版本。

**1. 取得 APK。** 從[發行頁面](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android)下載。檔案已簽署，之後 FSB 會[自行更新](docs/phone-capabilities.md#updates)。你也可以[自己建置](docs/android-distribution.md#install-without-usb-debugging)。

**2. 用下列任一方式安裝：**

- **在手機上，不需偵錯。** 在手機上開啟 APK，並在 Android 詢問時允許安裝。Google Play 安全防護可能會發出警告，在某些國家/地區還可能封鎖以這種方式開啟的應用程式。遇到這種情況，請使用 `adb`。
- **在電腦上，用 `adb`。** 開啟 USB 偵錯或無線偵錯，連接手機，然後執行：
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. 開啟服務。** 在手機上開啟 FSB，輕觸 **無障礙設定**，然後開啟 Full Self Browsing。如果 Android 封鎖，請先開啟 **設定 → 應用程式 → Full Self Browsing → 應用程式資訊 → ⋮ → 允許受限制的設定**。[Android 說明](https://support.google.com/android/answer/12623953)

**4. 透過 Wi-Fi 配對。** 讓手機和電腦連上同一個網路，並讓代理程式保持開啟。請它配對你的手機，或自己顯示配對碼：

```sh
npx -y fsb-mcp-server@latest pair --phone
```

在手機上選擇 **掃描配對 QR 碼**，確認顯示的位址是你電腦的位址，然後選擇 **允許配對**。每個配對碼只能使用一次，60 秒後失效。配對有效期為 60 天，或直到你終止代理程式或移除配對。

<details>
<summary><strong>手機連不到電腦</strong> · Wi-Fi 疑難排解</summary>

- **同一個網路。** 每次使用 FSB 時，兩台裝置都要在同一個網路中，而不只是配對時。
- **訪客和辦公室 Wi-Fi** 往往會隔離裝置。請使用自己的網路或傳輸線。
- **防火牆。** 如果電腦詢問，請允許 `node` 在連接埠 7227 上接受連線。
- **VPN。** 加上 `--host 192.168.1.23`，換成你自己電腦的 Wi-Fi 位址。
- **換了網路或位址。** 手機會自己重新找到電腦。找不到時，用新的配對碼重新配對。

連線經過加密，手機只接受指紋與配對碼所帶指紋相符的憑證。[進一步瞭解 Wi-Fi 配對](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>改用 USB 傳輸線</strong> · 需要 USB 偵錯</summary>

開啟 USB 偵錯，接上手機，接受 **允許 USB 偵錯**，並把 Android SDK Platform Tools 中的 `adb` 加入 PATH。然後執行：

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

或請代理程式用 `mode: "usb"` 呼叫 `pair_phone`。不要手動把手機對應到電腦的連接埠 7225：那是瀏覽器的中樞，手機上的任何應用程式都可能連到它。[傳輸線詳情](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

## 在你的代理程式中試試看

```text
在我的手機上開啟「設定」，
告訴我它執行的是哪個 Android 版本。
```

代理程式會找到手機、開啟應用程式、讀取畫面，並按 ref 輕觸。展開每個呼叫，可以看到它傳送的內容。這個範例使用 Claude Code。在另外兩個應用程式中，請把 `client` 設為 `Codex` 或 `Cursor`。

<details>
<summary><strong>找到手機</strong> · <code>list_browsers</code></summary>

手機與你的瀏覽器列在一起，帶有 `kind: "android"`、類似 `android-1a2b3c4d` 的鍵，以及目前在前景的應用程式。它從不會是預設項目，因此代理程式需要指定它一次。

```json
{}
```

</details>
<details>
<summary><strong>開啟應用程式</strong> · <code>open_tab</code></summary>

在手機上，應用程式就是分頁。`app://` 加上套件名稱即可開啟應用程式。指定 `browser: "android"` 會把工作階段移到手機上，之後沒有指定瀏覽器的呼叫也會留在手機上。

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>讀取畫面</strong> · <code>get_page_snapshot</code></summary>

快照是手機的無障礙樹狀結構，採用 FSB 的 markdown 語法。來自應用程式的文字會用不可信內容標記包起來。節錄如下：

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
<summary><strong>按 ref 輕觸</strong> · <code>click</code></summary>

快照中的 ref 可以直接當作選取器。再取一次快照，就能讀到版本那一行。

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### 還可以請代理程式做什麼？

| 交給代理程式的任務 | 手機提供的內容 |
| --- | --- |
| 「在地圖裡找一間附近的咖啡店。」 | 先 `search_capabilities`，再 `invoke_capability`。手機會請你逐一核准。 |
| 「用我儲存的登入資訊登入這個應用程式。」 | `fill_credential`，帶上輸入欄位的 `ref`。手機解鎖時會直接填入，不再詢問，機密絕不會離開手機。 |
| 「這個配送狀態改變時告訴我。」 | `trigger`，監看一個 ref 或資源 ID。代理程式稍後查看 `get_trigger_status`。 |
| 「讓我看看你在我手機上做了什麼。」 | 手機上的「工作階段」分頁可以重播每個工作階段，並能以影片形式儲存到相簿。代理程式能看到 `list_sessions` 和 `get_session_detail`。 |

<details>
<summary><strong>瀏覽器工具在手機上的對應方式</strong></summary>

| 目的 | 呼叫 |
| --- | --- |
| 開啟應用程式 | `open_tab` 或 `navigate`，帶上 `app://<package>` 或 `https` 連結 |
| 查看開啟的應用程式 | `list_tabs`，帶上 `browser: "android"` |
| 切換應用程式 | `switch_tab`，帶上視窗 ID |
| 最近使用的應用程式、主畫面 | `press_key`，帶上 `recents` 或 `home`。`close_tab` 會回到主畫面 |
| 返回 | `go_back` |
| 按名稱點選控制項 | `click`，帶上 `text` |
| 從清單中選擇 | `select_option` |
| 長按 | `right_click` |
| 設定頁面、捷徑、分享 | 先 `search_capabilities`，再 `invoke_capability` |
| 查看畫面或某個元素的影像 | `capture_screenshot` |
| 手機上 FSB 自己的設定 | `settings` |

手機會以 `TOOL_NOT_ON_PHONE` 拒絕 `hover`、`execute_js`、`upload_file`、`drop_file`、`set_attribute`、`fill_sheet`、`read_sheet`、`search`、`go_forward` 和 `refresh`，並提示可以改用什麼。它也會拒絕任務執行器（`run_task`、`stop_task`、`get_task_status`）和兩個重播工具。這些呼叫不會向手機傳送任何內容。[把手機當作瀏覽器](docs/android-distribution.md#the-phone-as-a-browser) · [能力與重播](docs/phone-capabilities.md)

</details>

<a id="voice"></a>

## 直接對它說

沒有電腦，手機也能自己工作。在 **設定** 的 **代理與安全** 中，開啟 **啟用連續語音模式**。它先使用贈送額度；在同一處連線至你自己的 [OpenRouter](https://openrouter.ai) 帳戶後，還可以自己選擇模型。開啟後，FSB 的通知上會出現一個聲波按鈕。輕觸它，說出你想做的事。FSB 從你的頭幾個字就開始，工作時可以隨時更正，輕觸狀態標示上的停止按鈕或說再見，它就會停下。

語音開啟期間，你說的話和 FSB 所操作畫面的內容會傳送給 OpenRouter：使用贈送額度時經由 FSB 的伺服器，使用你自己的金鑰時直接從手機傳送。FSB 不保存你說話的錄音或文字。同樣的核准、應用程式規則和 **終止** 依然有效，鎖定手機會結束一切，已配對的代理程式會等你用完。[語音如何運作](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## 架構

由代理程式選擇動作。本機 MCP 伺服器透過 Wi-Fi 或傳輸線把動作送到手機。在手機上，FSB 的無障礙服務把畫面變成文字，或執行手勢，結果再回到同一個對話。

```mermaid
flowchart TB
    accTitle: FSB for Android 如何把代理程式連接到手機
    accDescr: AI 代理程式透過 stdio 呼叫本機的 fsb-mcp-server。伺服器透過加密的 Wi-Fi 或 USB 傳輸線連到手機上的 FSB 應用程式。應用程式的無障礙服務在畫面上的應用程式中讀取內容並執行動作。同一個伺服器也連到瀏覽器中的 FSB 擴充功能。
    subgraph Agent["你的 AI 代理程式"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 任何 MCP 用戶端"]
    end
    subgraph Computer["你的電腦"]
        Server["fsb-mcp-server<br/>本機 MCP 伺服器"]
        Browser["FSB 擴充功能<br/>你的瀏覽器"]
    end
    subgraph Phone["你的 Android 手機"]
        direction LR
        App["FSB for Android<br/>無障礙服務"]
        Screen["畫面上的應用程式<br/>你已登入的應用程式"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi，已加密"| Phone
    Server <-->|"USB 傳輸線，經由 adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>應用程式內部</strong> · 快照、動作、疊加層、保險庫和錄製內容</summary>

- **快照。** 以文字表示的畫面，每個元素占一行並帶有一個 `eN` ref。密碼欄位和一次性驗證碼會被遮蔽。
- **動作。** 輕觸、輸入、捲動和返回都是無障礙動作和手勢。
- **疊加層。** 代理程式工作時你看到的狀態標示、邊緣光暈和動作醒目提示。
- **保險庫。** 登入資訊和卡片存放在一個加密的 KeePass (.kdbx) 檔案中，由 PIN 碼保護。代理程式能看到標題、使用者名稱和卡號末四碼，絕不會看到密碼或完整卡號。[保險庫](docs/phone-capabilities.md#the-vault)
- **錄製內容。** 「工作階段」分頁會重播代理程式做過的事。除非你把某段儲存到相簿，否則錄製內容只留在手機上。[工作階段重播](docs/phone-capabilities.md#session-playback)
- **設定。** 主題、15 種語言、保留時間、核准時限、隱私權開關等。[所有設定](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>追蹤一次呼叫經過伺服器的過程</strong> · 連接埠、工作階段和多個代理程式</summary>

伺服器在你的電腦上使用四個連接埠：

| 連接埠 | 用途 |
| --- | --- |
| 7225 | 瀏覽器擴充功能連接的中樞 |
| 7226 | HTTP 模式 |
| 7227 | 透過 Wi-Fi 連接的手機 |
| 7228 | 透過傳輸線連接的手機 |

只有 7227 對你的網路開放。它接受私人位址，而且只在有手機已配對或有配對碼等待掃描時開放。沒有指定瀏覽器的呼叫會送往瀏覽器。在 `open_tab` 或 `list_tabs` 中指定 `browser: "android"`，會把工作階段移到手機上，直到再次指定瀏覽器。[發布與安裝指南](docs/android-distribution.md)

</details>

<a id="safety"></a>

## 安全

手機是你的，所以防護措施都在手機上執行，被誤導的模型無法在那裡自行核准。

- **重要的事由你核准。** 傳送、購買、刪除、安裝、授予權限和帳號變更，都會等你在手機上輕觸。只有你能免去這一步，已儲存的卡片也包括在內：在設定中開啟 **略過權限**。此時只有設為「關閉」的應用程式仍會被封鎖。
- **每個應用程式由你決定。** 在 **防護** 中，每個應用程式設為「自動」、「詢問」或「關閉」，你沒有設定過的應用程式則遵循你選擇的預設值。一開始，除驗證器外的所有應用程式都是「自動」，所以如果不想讓代理程式接觸銀行、郵件和訊息應用程式，請先把它們設為「關閉」或「詢問」。設為「關閉」或「詢問」的應用程式，其通知仍可能在通知欄中被代理程式看到。
- **觸碰即暫停。** 觸碰畫面，代理程式就會等待，直到你選擇 **繼續代理**。
- **終止。** 在應用程式或其通知中輕觸 **終止**，或快速按三次調低音量鍵。這會結束配對並關閉服務。
- **機密留在手機上。** 手機解鎖時，已儲存的登入資訊會直接填入，不再詢問。卡片只有在你核准後才會填入。代理程式無法填寫一次性驗證碼。
- **鎖定就是鎖定。** 手機鎖定時，需要用到手機的呼叫會被拒絕，代理程式會得知原因。配對仍然保留，解鎖後即可繼續。你也可以讓 FSB 替它喚醒並解鎖手機：在設定中開啟 **允許代理喚醒手機**，它會先要求你的螢幕鎖定 PIN。
- **一次只能有一個代理程式，** 而且它永遠無法開啟 FSB 應用程式本身，也無法在其中輕觸。
- **畫面文字只是資料。** 來自應用程式的文字送達模型時會標記為不可信。

[所有規則詳解](docs/phone-capabilities.md#your-rules-for-each-app) · [為什麼沒有上架 Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## 遙測

應用程式傳送的匿名報告與 FSB 瀏覽器擴充功能相同：依代理程式和模型估算的 token 總量，加上每個語音任務的 token 總量，以及失敗呼叫的次數。報告不含畫面內容、應用程式名稱、提示詞、輸入的文字或保險庫中的任何內容，而且只在代理程式已連線時傳送，唯一的例外是一則說明應用程式已安裝的報告。兩項預設都是開啟的。要停止傳送，請在 **設定** 的 **隱私權與資料** 中關閉 **傳送匿名使用資料**。Google 的 ML Kit 在手機上讀取配對 QR 碼和掃描的卡片，並可能向 Google 傳送它自己的使用資料。[傳送的內容](docs/phone-capabilities.md#telemetry) · [隱私權政策](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## 現況

FSB for Android 0.1.0 是第一個發行版本。

- **伺服器** 從 `fsb-mcp-server` 1.0.0 開始支援手機。
- **在手機上：** Wi-Fi 配對、代理程式的工具和疊加層已在一支執行 Android 17 的三星手機上使用過。
- **在模擬器上：** 2026 年 12 月的新設計已在模擬器上檢查過，包括淺色和深色，但還沒有在手機上檢查。上面的螢幕截圖來自模擬器，其中的資料是虛構的。
- **尚待檢查：** 其餘部分有自動化測試，所有還沒做的裝置檢查都列在 [`android/DEVICE-GAP.md`](DEVICE-GAP.md) 中。

<details>
<summary><strong>從原始碼建置和測試</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

伺服器測試需要先執行 `npm ci --prefix mcp`。Android 建置還會執行 `android/check-forbidden.mjs`，一旦發現這個應用程式不得使用的權限或 API 就會失敗。

</details>

<a id="guides"></a>

## 指南

- **使用。** [安裝、配對和疑難排解](docs/android-distribution.md) · [保險庫、設定、重播和規則](docs/phone-capabilities.md) · [已知限制](docs/android-distribution.md#known-limits) · [原尺寸螢幕截圖](docs/assets/screenshots)
- **開發。** [裝置檢查](DEVICE-GAP.md) · [伺服器](../mcp/README.md) · [設計來源](design/DESIGN.md) · [鏡像頁面原型](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

圖示來自 Fonticons, Inc. 的 Font Awesome Free，CC BY 4.0 (https://fontawesome.com/license/free)。FSB 與 KeePassXC 或 KeePass 並無任何關聯。
