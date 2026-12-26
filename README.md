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

**FSB gives your AI agent tools to work in the browser you’re already signed into.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing" width="180"></a>
  <a href="https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk"><img src="docs/assets/extension-badge.svg" alt="FSB extension for Chrome and Safari" width="216"></a>
  <a href="https://full-selfbrowsing.com/android"><img src="docs/assets/android-badge.svg" alt="FSB for Android" width="122"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT license" width="102"></a>
  <a href="#benchmark"><img src="docs/assets/online-mind2web-badge.svg" alt="FSB’s Online-Mind2Web score" width="174"></a>
</p>
<p align="center">
  <a href="https://full-selfbrowsing.com/stats"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffull-selfbrowsing.com%2Fapi%2Fpublic-stats%2Fglobal&amp;query=%24.users_365d&amp;label=Users&amp;style=flat-square&amp;color=ff6b35&amp;cacheSeconds=3600" alt="FSB users, from the public stats page"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Monthly npm downloads of fsb-mcp-server"></a>
  <a href="https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews"><img src="https://img.shields.io/chrome-web-store/rating/badgafnfchcihdfnjneklogedcdkmjfk?style=flat-square&amp;logo=googlechrome&amp;logoColor=white&amp;label=Web%20Store%20rating" alt="Chrome Web Store rating"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="FSB stars on GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  The extension, website, and README are available in 14 languages.<br>
  <strong>English</strong> |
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
  <a href="README.zh-TW.md">繁體中文</a>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a><a id="more-ways-to-use-fsb"></a><a id="ai-providers"></a><a id="provider-configuration-notes"></a><a id="model-discovery-and-fallbacks"></a><a id="dashboard-and-analytics"></a><a id="api-configuration"></a><a id="memory-and-site-explorer"></a><a id="intelligence-knowledge-graph"></a><a id="site-intelligence-and-memory"></a><a id="guide-categories"></a><a id="memory-lifecycle"></a>
<a href="https://full-selfbrowsing.com">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/screenshots/onboarding.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="FSB’s onboarding, agent setup, dashboard, site knowledge, vault and settings screens, shown in turn." width="100%">
  </picture>
</a>

<!-- featured-video:start -->
<a href="https://full-selfbrowsing.com/videos/nine-agents">
  <img src="showcase/assets/og/nine-agents.jpg" alt="FSB’s nine-tab map beside an agent browsing templates in Brave" width="480"><br>
  <strong>Nine agents in nine tabs with FSB</strong> (1:30)
</a>
<!-- featured-video:end -->

<!-- android-screens:start -->
<p align="center">
  <br>
  <a href="https://full-selfbrowsing.com/android#setup"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-setup-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-setup-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-setup-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-setup-light.avif">
    <img src="docs/assets/android-setup-still-light.webp" alt="FSB’s onboarding: turn FSB on in Android’s settings, scan the code from your agent, allow pairing, and you’re all set." width="220" hspace="8"></picture></a>
  <a href="https://full-selfbrowsing.com/android"><picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp" width="128">
    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp" width="128">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif" width="128">
    <source media="(max-width: 560px)" type="image/avif" srcset="docs/assets/android-demo-light.avif" width="128">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="docs/assets/android-demo-light.avif">
    <img src="docs/assets/android-demo-still-light.webp" alt="From the home screen, an agent opens the clock, starts a ten-minute timer and goes back home. FSB’s orange glow and status pill show each step." width="220" hspace="8"></picture></a>
  <br>
  Your agent taps and types in your own apps. Touch the screen and it pauses.<br>
  <a href="https://full-selfbrowsing.com/android"><strong>Get the Android app</strong></a>
</p>
<!-- android-screens:end -->

[Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) · [What is FSB?](#what-is-fsb) · [Connect your agent](#connect-your-agent) · [Why FSB](#why-fsb) · [First task](#try-it-in-your-agent) · [FSB for Android](#fsb-for-android) · [Architecture](#architecture) · [Benchmark](#benchmark) · [Blog](#from-the-blog)

</div>

<a id="what-is-fsb"></a><a id="overview"></a><a id="what-it-does"></a>

## What is FSB?

**If you can do it in your browser, your agent can do it for you.**

AI agents like Claude Code, Codex and Cursor can work with your files, your code and the few services that have a connector. Most of the web has none: vendor portals, admin panels, ticket systems, staging builds, a competitor’s pricing page. You reach those through a browser and a login. FSB gives your agent that browser, your own Chrome signed in as you, so it can do the work there.

**What people use it for**

- **UAT and QA.** The agent clicks through a staging build like a real user: it signs in, runs the flow, fills the forms and reports what broke and where.
- **Competitive analysis.** It works through competitors’ sites, pricing pages and changelogs and comes back with one comparison.
- **Tickets and orders.** It checks support tickets, orders and applications in portals that have no API, or waits on a page until a status changes.
- **Unsubscribing and cleanup.** It goes through newsletters, trials and subscriptions and turns off the ones you don’t want.
- **Checking out.** It finds the item, compares sellers, and fills the cart and the shipping form. Your saved card goes in only after you approve it, and filling the card never places the order.
- **Everyday browser chores.** It copies data between a spreadsheet and a web form, uploads files, and changes the same setting across a dozen dashboards.

**Why your own browser**

- **Your sign-ins stay safe.** The agent uses sites you’re already signed in to. When a site asks for a login, FSB types it from your vault, so the password never passes through the chat.
- **You can watch.** The agent works in its own tabs and shows a badge on the page while it acts.
- **Any agent.** FSB works with Claude Code, Codex, Cursor, VS Code and any app that speaks MCP, the open standard AI apps use to plug in tools.

**How it fits together:** the FSB extension does the reading and clicking in your browser. A small helper on your computer, `fsb-mcp-server`, connects the extension to your agent, and one command sets it up. The same helper connects [your Android phone](#fsb-for-android), so one entry in your agent serves both.

<div><a id="quick-start"></a><a id="quick-start-tldr"></a><a id="prerequisites"></a><a id="install-the-extension"></a><a id="first-run-checklist"></a><a id="one-command-install"></a><a id="manual-examples"></a><a id="mcp-server"></a></div>

<a id="connect-your-agent"></a>

## Works with all of them

Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) in the profile you want your agent to use. Keep a normal browser window open. On the same computer, use Node.js 18.20+ with `npx` and desktop Chromium 116+.

<!-- install-picker:start -->
<details open>
<summary><strong>One command. Pick your agent.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/install-picker-light.svg">
    <img src="docs/assets/install-picker-compact-light.svg" alt="The install command cycles through Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode, and Cline.">
  </picture>
</summary>

[Watch the 36-second setup](https://full-selfbrowsing.com/videos/onboarding)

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

**LM Studio (0.3.17+):** [![Add MCP Server fsb to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](lmstudio://add_mcp?name=fsb&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImZzYi1tY3Atc2VydmVyQGxhdGVzdCJdfQ%3D%3D) · **Gemini CLI:** `gemini extensions install https://github.com/fullselfbrowsing/FSB`

Once the client reloads, look for `fsb` and `open_tab` in its MCP tools. The model already connected to your client can now read and act in that browser. [All client configurations](mcp/docs/clients.md) · [See supported agents](https://full-selfbrowsing.com/#works-with)

<a id="why-fsb"></a>

## Why FSB

Other ways to give an agent a browser either start a fresh one with none of your sign-ins, or attach to Chrome through its debugging port, which means restarting it in a special mode. Here is how they compare with FSB:

<!-- browser-access:start -->

| | Sandbox or headless | CDP attach | **FSB extension** |
| --- | --- | --- | --- |
| Sign-ins | Fresh by default | Sessions in the debug profile | **Existing Chrome sign-ins** |
| Setup | Launch a browser or context | Start Chrome with remote debugging enabled | **Add the extension to your profile** |
| Visibility | Screenshots, traces, or a headed window | Debug browser window or client logs | **On-page client badge** |
| Agent isolation | Separate browser contexts | Client manages contexts or tabs | **Tabs scoped per agent** |

<!-- browser-access:end -->

<!-- research-callout:start -->

> FSB’s change report inspired Gregory Shevchenko’s action receipts. His controlled browser MCP experiment shows how stable output can help prompt caching.
>
> [What an independent researcher learned from FSB’s action receipts](https://full-selfbrowsing.com/blog/action-receipts)

<!-- research-callout:end -->

> I've used it for research, filling out forms, and a few repetitive tasks, and it's already saved me a lot of time.
>
> [Chrome Web Store review](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk/reviews)

Grok Bot compared FSB with its own screenshot browser on the same tasks and published the results. [Read the comparison](https://full-selfbrowsing.com/blog/grok-bot-benchmark) · [Why FSB runs inside your Chrome](https://full-selfbrowsing.com/blog/why-fsb-runs-in-chrome)

<div><a id="why-dom-first"></a><a id="mcp-usage-guidance"></a></div>

<a id="try-it-in-your-agent"></a>

## Try it in your agent

```text
Open FSB’s About page in a new tab.
Find the featured demo and give me
its title and YouTube link.
```

The agent needs two pieces of page data, a heading and a link destination. Open each call to see where they come from.

<details>
<summary><strong>Open the task tab</strong> · <code>open_tab</code></summary>

The agent opens [FSB’s About page](https://full-selfbrowsing.com/about). The browser returns a tab ID for both reads. This example uses Codex. Use `Claude` for Claude Code or `Cursor` for Cursor.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

</details>
<details>
<summary><strong>Read the demo title</strong> · <code>get_text</code></summary>

Use `get_dom_snapshot` to locate the demo article on the page, then read its heading. Substitute the tab ID from `open_tab` for `42` in both examples. The heading reads **Nine agents in nine tabs with FSB**.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

</details>
<details>
<summary><strong>Reveal the watch link</strong> · <code>get_attribute</code></summary>

The page labels its link **Watch on YouTube**. Reading its `href` returns the same destination you get when you follow it in Chrome. [Watch the demo](https://www.youtube.com/watch?v=1rHZUAl3YYM)

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

</details>

<div><a id="common-use-cases"></a><a id="feature-detail"></a><a id="browser-action-surface"></a></div>

<a id="what-else-can-i-ask-my-agent-to-do"></a>

### What else can I ask my agent to do?

| Give the agent a task | What FSB supplies |
| --- | --- |
| “List the issues assigned to me on this board, with their links.” | The signed-in tab’s page structure, link destinations, and text. |
| “Watch this build until its status changes.” | A watcher on the status element. The agent can wait for the event or check back later. |
| “Find the operations available for this app.” | Named app capabilities, their parameters, and a readiness check for the current site. |
| “Show me the steps from that browser run.” | The session’s action history and available replay data. |
| “Search Maps for a coffee shop near me.” | A ready-made search in Maps on [your Android phone](#fsb-for-android). The phone asks you to approve it first. |

MCP clients can read saved memory at `fsb://memory`. The reserved `fsb://site-guides` resource currently returns a null guide. [Browser tools, resources, and prompts](mcp/docs/browser-tools.md)

<a id="fsb-for-android"></a>

## FSB for Android

**Your agent uses your phone the way you do: it reads the screen, taps, types and scrolls.**

Plenty of things only happen in a phone app. [FSB for Android](android/README.md) gives your agent that phone, your own, with the apps you’re already signed in to. It uses the same tool names as in the browser, and the phone is one more entry in `list_browsers`.

**What you can hand it**

- **Testing an app.** The agent walks through your build on a real phone, fills the forms and reports what broke and where.
- **Errands that live in an app.** It checks an order, a ticket or a delivery in an app that has no website.
- **Waiting.** It watches one line on a screen and can report when it changes.
- **Signing in.** It fills a saved login from the phone’s vault and never sees the password.

**Why your own phone**

- **No cable needed.** The phone pairs over Wi-Fi, with [no USB or wireless debugging](android/README.md#usb-debugging).
- **You can watch, and stop it.** The phone shows a pill and a glow while the agent works. Touch the screen and it pauses.
- **Your secrets stay put.** Saved passwords and card numbers are never sent to your computer or your agent.

Once the phone is paired, try this:

```text
On my phone, open Settings and tell
me which Android version it runs.
```

<details>
<summary><strong>Put FSB on your phone</strong> · Android 11 or later</summary>

<!-- android-setup:start -->

1. **Install it** · [Get the Android app](https://full-selfbrowsing.com/android#download)<br>Open the file and allow the install. Google Play Protect may warn you first.
2. **Turn it on**<br>In FSB, tap <strong>Get started</strong>, then <strong>Open settings</strong>. Turn on <strong>Full Self Browsing</strong>.<br>**Android blocks it?** In FSB, open <strong>App info</strong>, tap <strong>⋮</strong> and choose <strong>Allow restricted settings</strong>. Then try again. <a href="https://support.google.com/android/answer/12623953">Android Help</a>
3. **[Add FSB to your agent](#connect-your-agent)**
4. **Pair them**<br>On the same Wi-Fi, tell your agent <strong>“Pair my phone’s FSB”</strong>. In FSB, tap <strong>Scan code</strong>, then <strong>Allow pairing</strong>.

<!-- android-setup:end -->

[More ways to install and pair](android/README.md#put-fsb-on-your-phone)

</details>
<details>
<summary><strong>You’re in charge</strong> · approvals, app rules and Kill</summary>

The phone is yours, so the guardrails run on the phone, where a misled model cannot approve them.

- **You approve what matters.** Sends, purchases, deletions, installs, permission grants and account changes wait for your tap on the phone.
- **You decide per app.** Under **Safeguard**, each app is Auto, Ask or Off, and an app you have not set follows a default you choose. Out of the box every app is Auto except authenticator apps, so set your bank, mail and messages to Off or Ask first if you want them kept out. An app set to Off or Ask can still show its notifications to the agent in the notification shade.
- **Kill.** Tap **Kill** in the app or its notification, or press volume down three times fast. It ends the pairing and turns the service off.
- **Locked means locked.** A call that needs the phone while it is locked is refused, and the agent is told why. You can let FSB wake and unlock the phone for it: turn on **Allow agent to wake phone** in Settings, which asks for your lock screen PIN first.

[Every rule in detail](android/docs/phone-capabilities.md#your-rules-for-each-app)

</details>

The phone can also work with no computer at all. In the app’s **Settings**, turn on **Enable continuous voice mode**, then tap the waveform button in FSB’s notification and say what you want done. While voice is on, what you say and the content of the screens FSB works on go to OpenRouter: through FSB’s server on the free trial, and straight from the phone with your own key.

[The full FSB for Android guide](android/README.md) · [How voice works](android/README.md#voice)

<div><a id="how-the-connection-works"></a><a id="main-runtime-pieces"></a><a id="automation-flow"></a><a id="state-and-data-flow"></a></div>

<a id="architecture"></a>

## Architecture

Your agent chooses the action. The local MCP server routes it to the FSB extension in your browser. The extension’s background worker sends page operations to the content script in the task tab. On a paired Android phone, which the server reaches over Wi-Fi or the cable, FSB’s accessibility service turns the screen into text or performs the gesture. Page text, links, and action results travel back to the same conversation.

<!-- architecture:start -->

```mermaid
flowchart TB
    accTitle: How FSB connects your agent to your browser and your phone
    accDescr: Your AI agent calls the local fsb-mcp-server over stdio or Streamable HTTP. The server reaches the extension’s background worker over a WebSocket on localhost. The worker sends page operations to the content script in the task tab, where your sign-ins already live. The same server reaches the FSB app on an Android phone over encrypted Wi-Fi or the USB cable, and the app’s accessibility service reads and acts in the app on screen.
    subgraph Agent["Your AI agent"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · any MCP client"]
    end
    subgraph Phone["Your Android phone"]
        App["FSB for Android<br/>accessibility service"]
        Screen["The app on screen<br/>your signed-in apps"]
        App <--> Screen
    end
    subgraph Computer["Your computer"]
        Server["fsb-mcp-server<br/>local MCP server"]
        subgraph Browser["Your browser"]
            Worker["FSB extension<br/>background worker"]
            Script["Content script"]
            Page["Task tab<br/>your signed-in sites"]
            Worker <--> Script <--> Page
        end
    end
    Client <-->|"stdio or Streamable HTTP"| Server
    Server <-->|"WebSocket on localhost"| Worker
    Server <-->|"Wi-Fi or USB"| App
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,Worker,App fsb
```

[Bridge architecture in detail](mcp/docs/runtime.md#bridge-architecture)

<!-- architecture:end -->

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

The bar on the page and the control panel talk to the same worker. Direct MCP calls use your client’s model. For a whole task, `run_task` asks the extension’s configured provider to plan and execute it. In Chrome the toolbar icon opens a bar on the page for the built-in autopilot, which runs on a rewritten agent loop ([decision 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)); it needs extension 1.1.0 or later, and 1.0.0 runs MCP-only in Chrome. Safari has the same bar, with an API provider as its engine ([decision 0063](design-system/decisions/0063-safari-gets-the-autopilot.md)); `run_task` is not available there. In Safari, `upload_file` is not available yet and returns `no_granted_folders`, so ask the user to attach the file, or use `drop_file` for text content ([known limitation](safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)). The control panel keeps session history, memory, and the tested sites graph available between runs. [Extension guide](extension/README.md)

</details>
<details>
<summary><strong>Follow a call through the bridge</strong> · transports, profiles, and tabs</summary>

A stdio client starts `fsb-mcp-server` as a local process. A Streamable HTTP client reaches the local service’s `/mcp` endpoint. The extension connects to the WebSocket bridge. `open_tab` returns the tab ID for subsequent reads and actions, so different agents can work in their own tabs. `close_tab` refuses the active tab unless the call passes `allow_active: true`. On releases with browser routing, `list_browsers` lets an agent choose a connected profile before opening its tab.

Run `npx -y fsb-mcp-server@latest doctor` to see which browser is attached or `npx -y fsb-mcp-server@latest status --watch` to follow connections live. [Transports and diagnostics](mcp/docs/runtime.md) · [Browser and tab ownership](mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) · [Release compatibility](mcp/docs/releases.md)

</details>

<a id="benchmark"></a>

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

<a id="from-the-blog"></a>

## From the blog

<!-- blog-posts:start -->

- **[FSB is MIT licensed](https://full-selfbrowsing.com/blog/fsb-is-mit)**<br>The Chrome extension, MCP server, and showcase are back under MIT. Here is what you can do with the code and how to update older references.
- **[Give Claude Code your real Chrome](https://full-selfbrowsing.com/blog/claude-code-real-chrome)**<br>Connect Claude Code to the Chrome profile you already use. Install FSB, register the browser MCP server, and try your first signed-in workflow.
- **[What an independent researcher learned from FSB’s action receipts](https://full-selfbrowsing.com/blog/action-receipts)**<br>FSB’s change report inspired Gregory Shevchenko’s action receipts. His controlled browser MCP experiment shows how stable output can help prompt caching.
- **[Webwright and the case for real sessions](https://full-selfbrowsing.com/blog/webwright-real-sessions)**<br>Microsoft’s Webwright turns browser work into reusable scripts. FSB connects an MCP client to your existing Chrome profile. Each approach preserves a different kind of state.
- **[Why FSB runs inside your Chrome](https://full-selfbrowsing.com/blog/why-fsb-runs-in-chrome)**<br>FSB works through a Chrome extension in your existing browser profile. See how that compares with headless browsers and CDP attach, and what each extension permission does.
- **[Grok Bot benchmarked FSB against its own browser](https://full-selfbrowsing.com/blog/grok-bot-benchmark)**<br>Grok Bot compared FSB with its screenshot browser on the same tasks. The published summary gives overall and category results, selected task results, and caveats.

<!-- blog-posts:end -->

[All posts](https://full-selfbrowsing.com/blog)

<div><a id="passwords-manager"></a><a id="the-fsb-vault-optional"></a><a id="security-and-safety"></a><a id="current-boundaries"></a><a id="data-handling"></a><a id="whats-new"></a><a id="repository-layout"></a><a id="local-development-setup"></a><a id="development"></a><a id="change-guidelines"></a><a id="release-sanity-checks"></a><a id="documentation-ownership"></a><a id="acknowledgements"></a><a id="license"></a><a id="support-and-contributing"></a></div>

<a id="guides"></a>

## Guides

- **Work in a browser.** Discover [app capabilities](mcp/docs/browser-tools.md#capabilities-2), [MCP resources](mcp/docs/browser-tools.md#resources-and-prompts), the [vault](mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards), and [session replay](mcp/docs/browser-tools.md#observability-and-replay-7).
- **Work on a phone.** [FSB for Android](android/README.md) · [Install, pair and troubleshoot](android/docs/android-distribution.md) · [Vault, settings, playback and rules](android/docs/phone-capabilities.md)
- **See it.** [Full-size screenshots](docs/assets/screenshots/) · [Demo trailer](https://www.youtube.com/watch?v=osNHSquClo0) · [Live usage stats](https://full-selfbrowsing.com/stats)
- **Build with FSB.** [Agent Skill](skills/fsb/USAGE.md) · [Documentation index](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Release notes](CHANGELOG.md) · [MIT license](LICENSE)

---

**Join the community:** [GitHub Discussions](https://github.com/fullselfbrowsing/FSB/discussions) · [X](https://x.com/fsb0804)

FSB is not affiliated with KeePassXC or KeePass.

The Android robot is reproduced or modified from work created and shared by Google and used according to terms described in the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).
