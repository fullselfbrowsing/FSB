# FSB · Full Self Browsing

<a id="fsb-v0999-full-self-browsing"></a>

**FSB gives your AI agent tools to work in the browser you’re already signed into.** Connect it through the Model Context Protocol (MCP). Your agent can open a tab, read a page, click a control, and bring the result back to your conversation.

<a href="https://full-selfbrowsing.com/agents#walkthrough">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/agent-browser-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/agent-browser-light.svg">
    <img src="docs/assets/agent-browser-light.svg" alt="An agent asks for the FSB trailer. The browser returns its title and YouTube link." width="100%">
  </picture>
</a>

[Connect your agent](#connect-your-agent) · [Try the walkthrough](https://full-selfbrowsing.com/agents#walkthrough) · [Browse the guides](docs/README.md) · [Benchmark](#benchmark)

<a id="quick-start"></a>
<a id="prerequisites"></a>
<a id="install-the-extension"></a>
<a id="first-run-checklist"></a>
<a id="the-fsb-vault-optional"></a>
<a id="quick-troubleshooting"></a>
<a id="local-development-setup"></a>

## Connect your agent

1. Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) in the profile you want to use. Keep a normal browser window open.
2. On the same computer, run the command for your client. The installer uses Node.js 18.20+ and `npx`. The extension runs on desktop Chromium 116+.
3. Reload the client and open its MCP tools. Look for `fsb` and `open_tab`. Direct browser calls use your client’s model, so you can start here with your existing AI account.

| Client | Install command |
| --- | --- |
| Claude Code | `npx -y fsb-mcp-server@latest install --claude-code` |
| Codex | `npx -y fsb-mcp-server@latest install --codex` |
| Cursor | `npx -y fsb-mcp-server@latest install --cursor` |

Using another host? Run `npx -y fsb-mcp-server@latest install --list` to find its flag. The [client guide](mcp/docs/clients.md) includes VS Code, Claude Desktop, Cline, OpenCode, and manual configurations.

<a id="overview"></a>
<a id="why-dom-first"></a>
<a id="quick-start-tldr"></a>
<a id="what-it-does"></a>
<a id="common-use-cases"></a>
<a id="feature-detail"></a>

## Try it in your agent

> Open FSB’s About page in a new tab. Find the demo trailer and give me its title and YouTube link.

The [About page](https://full-selfbrowsing.com/about) has a heading above its trailer description and a **Watch on YouTube** link. Your agent can read both from the page. Expect **FSB Demo: AI Browser Automation in Chrome** and the [trailer on YouTube](https://www.youtube.com/watch?v=osNHSquClo0).

<a href="https://full-selfbrowsing.com/about">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/trailer-result-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/trailer-result-light.svg">
    <img src="docs/assets/trailer-result-light.svg" alt="The heading supplies the trailer title. The watch link supplies the URL. Both come from the same page." width="100%">
  </picture>
</a>

<details>
<summary>See the browser calls behind the answer</summary>

`open_tab` opens the About page and returns a tab ID. `get_page_snapshot` helps the agent locate the trailer. `get_text` reads its heading, and `get_attribute` reads the watch link’s `href`. Your agent uses the returned tab ID for each read. [Copyable tool calls](mcp/README.md#try-your-first-task)

</details>

<details>
<summary>Try the same pattern on a page you use</summary>

Ask “Open my team’s project board in a new tab. Read the items assigned to me and return their titles and links.” Give your agent the board URL so it can open the right workspace. FSB uses the account already signed into that browser profile. The agent can inspect a card, read its link, and return a list you can open from the conversation.

To follow a changing page, ask the agent to watch one value, such as the status of a build. Keep the browser and extension connected while the watcher runs. [Watcher examples](mcp/docs/browser-tools.md#trigger-watchers)

</details>

<a id="mcp-server"></a>
<a id="one-command-install"></a>
<a id="manual-examples"></a>
<a id="mcp-usage-guidance"></a>
<a id="architecture"></a>
<a id="main-runtime-pieces"></a>
<a id="automation-flow"></a>
<a id="state-and-data-flow"></a>
<a id="browser-action-surface"></a>

## How the connection works

<a href="mcp/docs/runtime.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/local-connection-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/local-connection-light.svg">
    <img src="docs/assets/local-connection-light.svg" alt="Your AI client sends tools to a local MCP server. The FSB extension runs them in a task tab and returns the result." width="100%">
  </picture>
</a>

The extension carries out each action in the task tab. Page text, links, and action results travel back to the calling agent. When a site offers an app-specific operation, the agent can look it up with `search_capabilities`. It can also watch an element for a change or revisit a recorded session. [Browser tools and examples](mcp/docs/browser-tools.md)

For connection details, run `npx -y fsb-mcp-server@latest doctor`. To see the extension attach as you open a browser window or reload a client, use `npx -y fsb-mcp-server@latest status --watch`. [Connection diagnostics](mcp/docs/runtime.md#diagnostics)

## Benchmark

<a href="https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg">
    <img src="docs/assets/online-mind2web-light.svg" alt="Online-Mind2Web results. Open the benchmark report for the scores, task outcomes and review method." width="100%">
  </picture>
</a>

The Online-Mind2Web report includes the tasks, the review method, and individual outcomes. [Read the benchmark report](https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md) · [Results in text](mind2web/README.md#benchmark-results)

<a id="whats-new"></a>
<a id="repository-layout"></a>
<a id="screenshots"></a>
<a id="dashboard-and-analytics"></a>
<a id="memory-and-site-explorer"></a>
<a id="api-configuration"></a>
<a id="intelligence-knowledge-graph"></a>
<a id="ai-providers"></a>
<a id="provider-configuration-notes"></a>
<a id="model-discovery-and-fallbacks"></a>
<a id="site-intelligence-and-memory"></a>
<a id="guide-categories"></a>
<a id="memory-lifecycle"></a>
<a id="security-and-safety"></a>
<a id="current-boundaries"></a>
<a id="data-handling"></a>
<a id="development"></a>
<a id="change-guidelines"></a>
<a id="release-sanity-checks"></a>
<a id="documentation-ownership"></a>
<a id="acknowledgements"></a>
<a id="license"></a>
<a id="support-and-contributing"></a>

## More ways to use FSB

- **From the side panel.** Choose a provider or local model in the extension and give it a task directly. [Extension guide](extension/README.md)
- **For agent builders.** Explore tab ownership, the FSB vault, recordings, the capability catalog, and the installable FSB Agent Skill. [Documentation index](docs/README.md)
- **For contributors.** Set up the extension, server, or showcase locally. [Contributing](CONTRIBUTING.md) · [Release notes](CHANGELOG.md) · [MIT license](LICENSE)
