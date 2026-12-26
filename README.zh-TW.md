<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

<h1 align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
</h1>

**FSB 為你的 AI 代理程式提供工具，讓它在你已登入的瀏覽器中工作。**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="適用於 Chrome 和 Safari 的 FSB 擴充功能" width="216"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT 授權" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="FSB 的 Online-Mind2Web 分數" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/zh-TW/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="FSB 使用者人數，資料來自公開統計頁面"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="fsb-mcp-server 的 npm 每月下載次數"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Chrome Web Store 評分"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="FSB 在 GitHub 上的星標數"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="分支數"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="問題回報"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  擴充功能、網站與 README 均提供 14 種語言版本。<br>
  <a href="README.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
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

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="依序展示 FSB 的初始設定、代理程式設定、儀表板、網站知識、保險庫和設定畫面。" width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/zh-TW/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="FSB 的九個分頁配置圖，旁邊是代理程式在 Brave 中瀏覽範本的畫面" width="480"><br>
  <strong>用 FSB 讓九個代理程式在九個分頁中工作</strong> (1:30)
</a>
<!-- featured-video:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [FSB 是什麼？](#what-is-fsb) · [連接你的代理程式](#connect-your-agent) · [為什麼選擇 FSB](#why-fsb) · [第一項任務](#try-it-in-your-agent) · [架構](#architecture) · [基準測試](#benchmark) · [部落格](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## FSB 是什麼？

**能在瀏覽器裡做的事，你的代理程式都能替你做。**

Claude Code、Codex、Cursor 等 AI 代理程式可以處理你的檔案、程式碼，以及少數有連接器的服務。網路上大部分的地方都沒有連接器：供應商入口網站、管理後台、工單系統、預備環境、競爭對手的價格頁面。這些地方只能透過瀏覽器登入進去。FSB 把這個瀏覽器，也就是以你的身分登入的 Chrome，交給你的代理程式，讓它在那裡完成工作。

**大家用它做什麼**

- **UAT 與 QA。** 代理程式像真實使用者一樣操作預備環境的版本：登入、走完流程、填寫表單，並回報哪裡壞了。
- **競品分析。** 瀏覽競爭對手的網站、價格頁面和更新紀錄，整理成一份比較。
- **工單與訂單。** 在沒有 API 的入口網站查看支援工單、訂單和申請的狀態，或守在頁面上直到狀態改變。
- **取消訂閱與整理。** 逐一檢查電子報、免費試用和訂閱服務，關掉你不需要的。
- **購物結帳。** 找到商品、比較賣家，填好購物車和收件表單。儲存的信用卡只有在你核准後才會填入，而且填卡本身絕不會送出訂單。
- **日常瀏覽器雜事。** 在試算表和網頁表單之間搬移資料、上傳檔案，在十幾個後台裡修改同一項設定。

**為什麼用你自己的瀏覽器**

- **登入資訊安全。** 代理程式使用你已經登入的網站。網站要求登入時，FSB 會從你的保險庫填入，密碼不會經過聊天。
- **你可以在旁觀看。** 代理程式在自己的分頁中工作，操作時頁面上會顯示標示。
- **任何代理程式都能用。** FSB 支援 Claude Code、Codex、Cursor、VS Code，以及任何支援 MCP 的應用程式。MCP 是 AI 應用程式接上工具的開放標準。

**各部分如何搭配：** FSB 擴充功能在你的瀏覽器裡閱讀和點擊。你電腦上的小型輔助程式 `fsb-mcp-server` 把擴充功能和代理程式連起來，一行指令就能完成設定。

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## 支援所有主流代理程式

在你希望代理程式使用的設定檔中安裝 [Chrome Web Store 上的 FSB](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk)。保持一個一般的瀏覽器視窗開啟。在同一台電腦上使用附有 `npx` 的 Node.js 18.20+ 與桌面版 Chromium 116+。

<!-- install-picker:start -->
<details open>
<summary><strong>一行指令，選擇你的代理程式。</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="安裝指令會依序切換 Claude Code、Claude Desktop、Cursor、VS Code、Antigravity、Codex、OpenCode和Cline。">
  </picture>
</summary>

[觀看 36 秒設定教學](https://full-selfbrowsing.com/zh-TW/videos/onboarding)

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

重新啟動 Claude Code，開啟 `/mcp` 並尋找 `fsb`。也可以安裝 [Full Self Browsing 外掛程式](https://github.com/fullselfbrowsing/fsb-claude-plugin)，它會加入 FSB 技能並附帶固定版本的伺服器：`claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`。兩種方式擇一使用。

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
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

用戶端重新載入後，在它的 MCP 工具中尋找 `fsb` 和 `open_tab`。已連接到用戶端的模型現在就能在該瀏覽器中讀取內容並執行操作。[所有用戶端設定](mcp/docs/clients.md) · [查看支援的代理程式](https://full-selfbrowsing.com/zh-TW#works-with)

<a id="why-fsb"></a>

## 為什麼選擇 FSB

讓代理程式使用瀏覽器的其他方式，要不是啟動一個沒有任何登入狀態的新瀏覽器，就是透過偵錯連接埠連到 Chrome，而這需要以特殊模式重新啟動 Chrome。它們和 FSB 的比較如下：

<!-- browser-access:start -->

| | 沙箱或無介面瀏覽器 | 透過 CDP 附加連線 | **FSB 擴充套件** |
| --- | --- | --- | --- |
| 登入狀態 | 預設是新的工作階段 | 使用偵錯設定檔的工作階段 | **沿用 Chrome 的登入狀態** |
| 設定方式 | 啟動瀏覽器或建立隔離環境 | 以啟用遠端偵錯的方式啟動 Chrome | **將擴充套件新增至設定檔** |
| 可觀察資訊 | 螢幕擷取畫面、追蹤紀錄或有介面的視窗 | 偵錯用瀏覽器視窗或用戶端紀錄 | **網頁上顯示用戶端標示** |
| 代理程式隔離 | 各自使用隔離的瀏覽器環境 | 由用戶端管理瀏覽器環境或分頁 | **各代理程式各自使用分頁** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> FSB 的變更報告啟發了 Gregory Shevchenko 的動作回執設計。他在受控的瀏覽器 MCP 實驗中說明，穩定的輸出如何改善提示快取的重用。
>
> [一位獨立研究者從 FSB 的動作回執學到什麼](https://full-selfbrowsing.com/zh-TW/blog/action-receipts)

<!-- research-callout:end -->

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Chrome Web Store 評論](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot 用相同的任務比較了 FSB 與自己的畫面擷取瀏覽器，並公開了結果。[閱讀比較](https://full-selfbrowsing.com/zh-TW/blog/grok-bot-benchmark) · [為什麼 FSB 在你的 Chrome 裡執行](https://full-selfbrowsing.com/zh-TW/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## 在你的代理程式中試試看

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

代理程式需要兩項頁面資料：一個標題和一個連結目標。展開每個呼叫，看看它們從何而來。

<details>
<summary><strong>開啟任務分頁</strong> · <code>open_tab</code></summary>

代理程式開啟 [FSB 的「關於」頁面](https://full-selfbrowsing.com/about)。瀏覽器會傳回一個分頁 ID，供後面兩次讀取使用。本範例使用 Codex。若使用 Claude Code，請填入 `Claude`；若使用 Cursor，請填入 `Cursor`。

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>讀取示範影片標題</strong> · <code>get_text</code></summary>

使用 `get_dom_snapshot` 在頁面上找到示範影片所在的文章，再讀取它的標題。在兩個範例中，把 `42` 換成 `open_tab` 傳回的分頁 ID。標題是 **Nine agents in nine tabs with FSB**。

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>取得觀看連結</strong> · <code>get_attribute</code></summary>

頁面上這個連結的文字是 **Watch on YouTube**。讀取它的 `href`，得到的目標與你在 Chrome 中點選它時開啟的相同。[觀看示範影片](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### 還可以請代理程式做什麼？

| 交給代理程式的任務 | FSB 提供的內容 |
| --- | --- |
| 「列出這個看板上指派給我的問題，並附上連結。」 | 已登入分頁的頁面結構、連結目標和文字。 |
| 「盯著這次建置，直到它的狀態改變。」 | 狀態元素上的監看器。代理程式可以等待事件發生，也可以稍後再回來查看。 |
| 「找出這個應用程式可用的操作。」 | 具名的應用程式能力及其參數，以及針對目前網站的就緒檢查。 |
| 「給我看看那次瀏覽器執行的步驟。」 | 該工作階段的操作紀錄和可用的重播資料。 |

MCP 用戶端可透過 `fsb://memory` 讀取已儲存的記憶。保留資源 `fsb://site-guides` 目前傳回的指南為 null。[瀏覽器工具、資源與提示詞](mcp/docs/browser-tools.md)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## 架構

代理程式選擇要執行的動作。本機 MCP 伺服器將它轉送到瀏覽器中的 FSB 擴充功能。擴充功能的背景工作執行緒把頁面操作傳送給任務分頁中的內容指令碼。頁面文字、連結和動作結果會回到同一段對話中。

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: FSB 如何把代理程式連接到你的瀏覽器
    accDescr: AI 代理程式透過 stdio 或 Streamable HTTP 呼叫本機的 fsb-mcp-server。伺服器透過 localhost 上的 WebSocket 連到擴充功能的背景工作執行緒。工作執行緒把頁面操作傳送給任務分頁中的內容指令碼，你原本就在那裡登入。
    subgraph Agent["你的 AI 代理程式"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · 任何 MCP 用戶端"]
    end
    subgraph Computer["你的電腦"]
        Server["fsb-mcp-server<br/>本機 MCP 伺服器"]
        subgraph Browser["你的瀏覽器 · Chrome 或 Safari"]
            direction LR
            Worker["FSB 擴充功能<br/>背景工作執行緒"]
            Script["內容指令碼"]
            Page["任務分頁<br/>已登入的網站"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio 或 Streamable HTTP"| Server
    Server <-->|"localhost 上的 WebSocket"| Browser
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker fsb
```

[查看橋接架構詳情](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>擴充功能內部</strong> · 背景工作執行緒、頁面指令碼和模型供應商</summary>

```mermaid
flowchart TB
    accTitle: FSB runtime architecture
    accDescr: The bar on the page and the control panel share the background worker. It connects to the model provider, content scripts, memory and MCP bridge. Content scripts reach the page DOM and AI clients use the bridge.
    UI["Bar on the page / Control panel"] --> BG["MV3 background worker"]
    BG --> AI["Universal provider"]
    BG <--> CS["Content scripts"]
    BG <--> MEM[("Memory + analytics")]
    BG <--> MCP["MCP bridge"]
    AI --> APIs["xAI / Gemini / OpenAI<br/>Anthropic / OpenRouter / Local"]
    CS <--> PAGE["Web page DOM"]
    MCP <--> CLIENTS["Claude Code / Codex / Cursor<br/>VS Code / Other clients"]
    classDef worker fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class BG worker
```

頁面上的操作列和控制面板與同一個背景工作執行緒通訊。直接的 MCP 呼叫會使用你的用戶端的模型。若要交付整項任務，`run_task` 會請擴充功能中設定的供應商來規劃並執行。在 Chrome 中，點選工具列圖示會在頁面上開啟內建自動駕駛的操作列，自動駕駛以重寫的代理程式迴圈執行（[決策 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)）；自動駕駛從 1.1.0 版開始提供，1.0.0 版在 Chrome 中只支援 MCP。Safari 有同樣的操作列，以 API 供應商作為引擎（[決策 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)）；`run_task` 在 Safari 中無法使用。在 Safari 中，`upload_file` 尚無法使用，會回傳 `no_granted_folders`，因此請讓使用者自行附加檔案，或對文字內容使用 `drop_file`（[已知限制](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)）。控制面板會在多次執行之間保留工作階段紀錄、記憶和已測試網站的關聯圖。[擴充功能指南](extension/README.md)

</details>
<details>
<summary><strong>追蹤一次呼叫如何通過橋接器</strong> · 傳輸方式、設定檔與分頁</summary>

stdio 用戶端會將 `fsb-mcp-server` 作為本機程序啟動。Streamable HTTP 用戶端會連到本機服務的 `/mcp` 端點。擴充功能會連接到 WebSocket 橋接器。`open_tab` 會傳回分頁 ID，供後續讀取與操作使用，因此不同的代理程式可以在各自的分頁中工作。在支援瀏覽器路由的版本中，`list_browsers` 讓代理程式在開啟分頁之前選擇一個已連線的設定檔。

執行 `npx -y fsb-mcp-server@latest doctor` 查看連接的是哪個瀏覽器，或執行 `npx -y fsb-mcp-server@latest status --watch` 即時追蹤連線狀況。[傳輸方式與診斷](mcp/docs/runtime.md) · [瀏覽器與分頁歸屬](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [版本相容性](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

## 基準測試

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Online-Mind2Web 成功率。橘色長條代表 FSB。開啟報告即可查看各項任務結果與審查方法。" width="100%">
  </picture>
</a>

<details>
<summary><strong>以表格比較分數</strong></summary>

<!-- benchmark-table:start -->

在 AI 審核的執行中，FSB 完成了 **300 項任務中的 277 項（92.3%）**。其他分數來自公開的排行榜。

| 代理程式 | 平均成功率 |
| --- | ---: |
| Hark | 97.7% |
| Navigator (n1.5) | 97.3% |
| ACT-2 | 92.7% |
| **FSB** | **92.3%** |
| Navigator (n1-preview) | 78.7% |
| Google Computer Use | 69.0% |
| Operator | 61.3% |
| ACT-1 (Aug 2025) | 57.3% |
| Claude Computer Use | 56.3% |
| ACT-1 (Jul 2025) | 45.7% |

<!-- benchmark-table:end -->

</details>

[瞭解瀏覽器任務的計分方式](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [基準測試指南與結果](mind2web/README.md#benchmark-results)

<a id="from-the-blog"></a>

## 部落格文章

<!-- blog-posts:start -->

- **[FSB 採用 MIT 授權](https://full-selfbrowsing.com/zh-TW/blog/fsb-is-mit)**<br>Chrome 擴充套件、MCP 伺服器和展示網站都重新採用 MIT 授權。看看你可以如何使用程式碼，以及如何更新舊有的引用。
- **[讓 Claude Code 使用你平常用的 Chrome](https://full-selfbrowsing.com/zh-TW/blog/claude-code-real-chrome)**<br>將 Claude Code 連到你平常使用的 Chrome 設定檔。安裝 FSB、註冊瀏覽器 MCP 伺服器，並試著完成一項需要登入的任務。
- **[一位獨立研究者從 FSB 的動作回執學到什麼](https://full-selfbrowsing.com/zh-TW/blog/action-receipts)**<br>FSB 的變更報告啟發了 Gregory Shevchenko 的動作回執設計。他在受控的瀏覽器 MCP 實驗中說明，穩定的輸出如何改善提示快取的重用。
- **[Webwright 與實際瀏覽工作階段的價值](https://full-selfbrowsing.com/zh-TW/blog/webwright-real-sessions)**<br>Microsoft 的 Webwright 將瀏覽器操作變成可重用的指令碼。FSB 把 MCP 用戶端連到現有的 Chrome 設定檔。兩種做法各自保留不同的狀態。
- **[為什麼 FSB 在你的 Chrome 裡執行](https://full-selfbrowsing.com/zh-TW/blog/why-fsb-runs-in-chrome)**<br>FSB 透過 Chrome 擴充套件在現有的瀏覽器設定檔中運作。本文比較這種方式與無介面瀏覽器和 CDP 附加連線，並說明各項擴充套件權限的用途。
- **[Grok Bot 拿 FSB 來對照自己的瀏覽器，做了基準測試](https://full-selfbrowsing.com/zh-TW/blog/grok-bot-benchmark)**<br>Grok Bot 用相同的任務比較了 FSB 與自己的畫面擷取瀏覽器。公開的摘要列出整體結果、各類別的結果、部分任務的結果及限制。

<!-- blog-posts:end -->

[所有文章](https://full-selfbrowsing.com/zh-TW/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## 指南

- **在瀏覽器中工作。** 探索[應用程式能力](mcp/docs/browser-tools.md#capabilities-2)、[MCP 資源](mcp/docs/browser-tools.md#resources-and-prompts)、[保險庫](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards)和[工作階段重播](mcp/docs/browser-tools.md#observability-and-replay-7)。
- **親眼看看。** [完整尺寸螢幕截圖](docs/assets/screenshots/) · [示範預告片](https://www.youtube.com/watch?v=osNHSquClo0) · [即時使用統計](https://full-selfbrowsing.com/zh-TW/stats)
- **用 FSB 開發。** [代理程式技能](skills/fsb/USAGE.md) · [文件索引](docs/README.md) · [貢獻指南](CONTRIBUTING.md) · [版本說明](CHANGELOG.md) · [MIT 授權](LICENSE)

---

**加入社群：** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB 與 KeePassXC 或 KeePass 並無任何關聯。
