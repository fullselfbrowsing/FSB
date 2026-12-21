<div align="center">
<a id="fsb-v0999-full-self-browsing"></a><a id="fsb-v0995-full-self-browsing"></a><a id="fsb--full-self-browsing"></a>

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

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="https://img.shields.io/badge/Web_Store-Install-0078D4?style=for-the-badge" alt="Install from the Chrome Web Store" width="136"></a>
  <a href="extension/manifest.json"><img src="https://img.shields.io/badge/Extension-Chrome-34A853?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Chrome extension manifest" width="160"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT license" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="FSB’s Online-Mind2Web score" width="174"></a>
</p>
<p align="center">
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="FSB stars on GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/commits"><img src="https://img.shields.io/github/last-commit/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Last%20Commit" alt="Last commit"></a>
</p>

**FSB gives your AI agent tools to work in the browser you’re already signed into.**

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [Connect your agent](#connect-your-agent) · [First task](#try-it-in-your-agent) · [Architecture](#architecture) · [Benchmark](#benchmark) · [Screenshots](#screenshots)

</div>

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Works with all of them

Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) in the profile you want your agent to use. Keep a normal browser window open. On the same computer, use Node.js 18.20+ with `npx` and desktop Chromium 116+.

<!-- install-picker:start -->
<details open>
<summary><strong>Choose your client</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="The install command cycles through Claude Code, Codex, and Cursor.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Restart Claude Code, open `/mcp`, and look for `fsb`. Or install the [Full Self Browsing plugin](https://github.com/fullselfbrowsing/fsb-claude-plugin), which adds the FSB skill with a pinned server: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Use one or the other.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Start a fresh Codex session. In the CLI, open `/mcp` and find `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Reload Cursor and open MCP tools in Cursor Settings.

</details>
<details>
<summary><strong>More clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, and OpenClaw</summary>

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

Add the following as a stdio MCP server command in your host configuration.

```sh
npx -y fsb-mcp-server@latest
```

**All supported clients**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>
<!-- install-picker:end -->

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyIl19) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Once the client reloads, look for `fsb` and `open_tab` in its MCP tools. The model already connected to your client can now read and act in that browser. [All client configurations](mcp/docs/clients.md) · [See supported agents](https://full-selfbrowsing.com/#works-with)

<div><a id="overview"></a><a id="what-it-does"></a><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

## Try it in your agent

```text
Open FSB’s About page in a new tab.
Find the demo trailer and give me
its title and YouTube link.
```

The agent needs two pieces of page data, a heading and a link destination. Open each call to see where they come from.

<details>
<summary><strong>Open the task tab</strong> · <code>open_tab</code></summary>

The agent opens [FSB’s About page](https://full-selfbrowsing.com/about). The browser returns a tab ID for both reads. This example uses Codex. Use `Claude` for Claude Code or `Cursor` for Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the FSB trailer"}
```

</details>
<details>
<summary><strong>Read the trailer title</strong> · <code>get_text</code></summary>

Use `get_dom_snapshot` to locate the trailer article on the page, then read its heading. Substitute the tab ID from `open_tab` for `42` in both examples. The heading reads **FSB Demo: AI Browser Automation in Chrome**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Reveal the watch link</strong> · <code>get_attribute</code></summary>

The page labels its link **Watch on YouTube**. Reading its `href` returns the same destination you get when you follow it in Chrome. [Watch the trailer](https://www.youtube.com/watch?v=osNHSquClo0)

```json
{"tab_id":42,"selector":".video-demo-copy a","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

### What else can I ask my agent to do?

| Give the agent a task | What FSB supplies |
| --- | --- |
| “List the issues assigned to me on this board, with their links.” | The signed-in tab’s page structure, link destinations, and text. |
| “Watch this build until its status changes.” | A watcher on the status element. The agent can wait for the event or check back later. |
| “Find the operations available for this app.” | Named app capabilities, their parameters, and a readiness check for the current site. |
| “Show me the steps from that browser run.” | The session’s action history and available replay data. |

The browser also exposes site guides and saved memory as MCP resources. A client that supports resources can read `fsb://site-guides` or `fsb://memory` before choosing its next tool. [Browser tools, resources, and prompts](mcp/docs/browser-tools.md)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

## Architecture

Your agent chooses the action. The local MCP server routes it to the FSB extension in your browser. The extension’s background worker sends page operations to the content script in the task tab. Page text, links, and action results travel back to the same conversation.

<a href="mcp/docs/runtime.md#bridge-architecture">
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/local-connection-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/local-connection-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/local-connection-dark.svg">
    <img src="docs/assets/local-connection-light.svg" alt="Agent → local MCP server over stdio → browser extension over WebSocket. The task tab sends its result back to the agent.">
  </picture>
</a>

<div><a id="quick-troubleshooting"></a></div>

<details>
<summary><strong>Inside the extension</strong> · background worker, page scripts, and model providers</summary>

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

The bar on the page and the control panel talk to the same worker. Direct MCP calls use your client’s model. For a whole task, `run_task` asks the extension’s configured provider to plan and execute it. In Chrome the toolbar icon opens a bar on the page for the built-in autopilot, which runs on a rewritten agent loop ([decision 0041](design-system/decisions/0041-heads-up-replaces-the-side-panel.md)); the 0.9.99 release still runs MCP-only in Chrome until a release ships it. Safari runs MCP-only: no built-in autopilot, and the toolbar icon opens the control panel. The control panel keeps session history, memory, and site guides available between runs. [Extension guide](extension/README.md)

</details>
<details>
<summary><strong>Follow a call through the bridge</strong> · transports, profiles, and tabs</summary>

A stdio client starts `fsb-mcp-server` as a local process. A Streamable HTTP client reaches the local service’s `/mcp` endpoint. The extension connects to the WebSocket bridge. `open_tab` returns the tab ID for subsequent reads and actions, so different agents can work in their own tabs. On releases with browser routing, `list_browsers` lets an agent choose a connected profile before opening its tab.

Run `npx -y fsb-mcp-server@latest doctor` to see which browser is attached or `npx -y fsb-mcp-server@latest status --watch` to follow connections live. [Transports and diagnostics](mcp/docs/runtime.md) · [Browser and tab ownership](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Release compatibility](mcp/docs/releases.md)

</details>

## Benchmark

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Online-Mind2Web success rates. The orange bar marks FSB. Open the report for the task outcomes and review method." width="100%">
  </picture>
</a>

<details>
<summary><strong>Compare the scores as a table</strong></summary>

<!-- benchmark-table:start -->

FSB completed **277 of 300 tasks (92.3%)** in the AI-reviewed run. The other scores come from the published leaderboard.

| Agent | Average success rate |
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

[Read how the browser tasks were scored](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Benchmark guide and results](mind2web/README.md#benchmark-results)

<div><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a></div>

## Screenshots

FSB’s onboarding walks you through connecting an MCP client to Chrome. [Standalone extension guide](extension/README.md) · [Full-size gallery images](docs/assets/screenshots/)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <img src="docs/assets/screenshots/onboarding.webp" alt="FSB onboarding welcome screen." width="360">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/connect-agent-dark.webp">
    <img src="docs/assets/screenshots/connect-agent.webp" alt="MCP setup with the install command and client selector." width="360">
  </picture>
</p>

<div><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a></div>

<details>
<summary>Open the control panel gallery</summary>

The dashboard shows example usage data. The other views show appearance and execution settings, the built-in site guide categories, and setup for the local vault.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/dashboard-dark.webp">
    <img src="docs/assets/screenshots/dashboard.webp" alt="Token usage over time for a sample set of requests." width="360">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/advanced-settings-dark.webp">
    <img src="docs/assets/screenshots/advanced-settings.webp" alt="Advanced Settings with theme, language and execution limits." width="360">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/site-knowledge-dark.webp">
    <img src="docs/assets/screenshots/site-knowledge.webp" alt="Built-in site knowledge graph and category legend." width="360">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/vault-dark.webp">
    <img src="docs/assets/screenshots/vault.webp" alt="Vault setup with PIN and KeePass import options." width="360">
  </picture>
</p>

</details>

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

## Guides

- **Work in a browser.** Discover [app capabilities](mcp/docs/browser-tools.md#capabilities-2), [site guides](mcp/docs/browser-tools.md#resources-and-prompts), the [vault](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards), and [session replay](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Build with FSB.** [Agent Skill](skills/fsb/USAGE.md) · [Documentation index](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Release notes](CHANGELOG.md) · [MIT license](LICENSE)
