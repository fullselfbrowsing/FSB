# FSB MCP server

<div align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="360" height="100">
    </picture>
  </a>
  <p align="center">
    <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge" alt="FSB · Full Self Browsing"></a>
    <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/npm-fsb--mcp--server-0078D4?style=for-the-badge" alt="fsb-mcp-server on npm"></a>
    <a href="#architecture"><img src="https://img.shields.io/badge/MCP-Server-00B4D8?style=for-the-badge" alt="MCP server architecture"></a>
    <a href="https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge" alt="MIT license"></a>
  </p>

**FSB gives your AI agent tools to work in the browser and phone you’re already signed into.**

[Quick start](#quick-start) · [First tool call](#try-your-first-task) · [Tools](#tools) · [Architecture](#architecture) · [Diagnostics](#diagnostics)

</div>

The client’s model chooses the actions. This local Model Context Protocol server connects those calls to the FSB extension, which reads and acts on the page, and to [the FSB app on your Android phone](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/android.md), which does the same on the screen. The text, links, and action results return to the same conversation. [Client directory](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/clients.md) · [Browser tool reference](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md)

<a id="what-it-is"></a>
<a id="whats-new-in-v0950"></a>
<a id="whats-new-in-v0115"></a>
<a id="whats-new-in-v0112"></a>
<a id="whats-new-in-v0111"></a>
<a id="whats-new-in-v0110"></a>
<a id="whats-new-in-v0100"></a>
<a id="whats-new-in-v080"></a>
<a id="whats-new-in-v074"></a>

## Which model runs the task?

For direct MCP use, the model already connected to Claude Code, Codex, Cursor, or your other client does the reasoning. It chooses each tool and can inspect the result before its next call. You can also explicitly delegate a whole task to the extension’s configured provider with `run_task`. That needs FSB extension 1.1.0 or later in Chrome. Extensions 0.9.99 and 1.0.0 run MCP-only: they refuse `run_task` with `capability_unavailable` and your client drives the direct tools. Safari refuses `run_task` in every version. [Release compatibility](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md)

<a id="supported-clients"></a>
<a id="openclaw"></a>
<a id="agent-skill"></a>
<a id="installer-behavior"></a>
<a id="prerequisites"></a>
<a id="one-command-install"></a>
<a id="manual-setup"></a>

## Quick start

Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) in the profile you use for the task. Keep a normal browser window open. Use desktop Chromium 116+ and Node.js 18.20+ with `npx` on the same computer.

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

Reload your client and open its MCP tools. Look for the FSB server with `open_tab` and `get_text`. Some hosts display a prefix such as `fsb` on each tool name.

Run `npx -y fsb-mcp-server@latest install` with no flag to set up every agent the installer detects on this machine. Each agent with a skills folder also gets the FSB skill; add `--no-skill` to leave it out.

For the full directory run `npx -y fsb-mcp-server@latest install --list`. Append `--dry-run` to an install command to preview what it writes. If your host accepts a manual stdio entry, use `npx` as the command and `["-y", "fsb-mcp-server@latest"]` as its arguments. [Platform-specific configurations and agent skills](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/clients.md)

## Try your first task

> Open FSB’s About page in a new tab. Find the featured demo and give me its title and YouTube link.

A client can make the following calls against the public [FSB About page](https://full-selfbrowsing.com/about). These examples use Codex. For Claude Code set `client` to `Claude`, or use `Cursor` in Grok Build (formerly Cursor). The short `visual_reason` appears on the page while FSB acts.

**Open a task tab** with `open_tab`.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the featured FSB demo"}
```

Use the returned `tabId` for subsequent reads. The examples use `42` as an example ID. A page snapshot can identify the demo article and its watch link when exploring a new layout.

**Read the title** with `get_text`.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

**Read the watch URL** with `get_attribute`.

```json
{"tab_id":42,"selector":".video-demo-copy .video-watch","attribute":"href"}
```

The answer is **Nine agents in nine tabs with FSB** and the [YouTube watch link](https://www.youtube.com/watch?v=1rHZUAl3YYM). The result comes from the heading text and the link’s destination. You can repeat this pattern on a signed-in dashboard to retrieve a report title and its download link.

<details>
<summary>Find the selector on another page</summary>

Start with `get_page_snapshot` and the task’s tab ID to see the page layout. Use `get_dom_snapshot` when you need a selector for a particular control. For text inside an element, use `get_text`. For a destination stored on a link, request its `href` with `get_attribute`. An element’s visible label and its destination can differ, as they do for the demo’s **Watch on YouTube** link.

A client that supports MCP resources can also read `fsb://site-guides` as a reserved resource. It currently returns a null guide. [Resource and prompt directory](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md#resources-and-prompts)

</details>

<a id="local-streamable-http"></a>
<a id="common-failure-modes"></a>
<a id="restricted-tabs"></a>
<a id="native-messaging-host"></a>
<a id="grok-build-as-the-extensions-ai-provider"></a>

## Diagnostics

For a connection check, run `npx -y fsb-mcp-server@latest doctor`. It identifies the browser connection, active extension, and next action. `npx -y fsb-mcp-server@latest status --watch` shows changes as clients or browser windows open. A provider configuration message concerns the extension’s autopilot. Direct tool calls use the client’s model.

The browser bridge listens on port 7225. The optional local HTTP service exposes its health check at `http://127.0.0.1:7226/health`. [Transports, diagnostics, and native host setup](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/runtime.md)

<a id="visual-session-lifecycle"></a>
<a id="manual-tool-selection"></a>
<a id="queueing-model"></a>
<a id="trigger-watchers"></a>
<a id="several-browsers-and-profiles-on-one-server"></a>
<a id="seeing-what-is-connected"></a>
<a id="how-a-calls-browser-is-chosen"></a>
<a id="what-an-agent-sees"></a>
<a id="how-a-browser-is-told-apart"></a>
<a id="how-profiles-are-named"></a>
<a id="pairing-and-versions"></a>
<a id="multi-agent-contract-v080"></a>
<a id="agent-identity"></a>
<a id="concurrency-cap"></a>
<a id="ownership-enforcement"></a>
<a id="lock-release"></a>
<a id="resilience-heartbeat--persistence--sw_evicted-recovery"></a>
<a id="going-back-in-history"></a>
<a id="background-tab-execution"></a>
<a id="autopilot-3"></a>
<a id="trigger-watchers-4"></a>
<a id="manual-browser-control-37"></a>
<a id="read-only-8"></a>
<a id="task-outcome-3"></a>
<a id="developer--uat-1"></a>
<a id="capabilities-2"></a>
<a id="observability-and-replay-7"></a>
<a id="vault-4"></a>
<a id="settings-1"></a>
<a id="browsers-and-profiles-1"></a>
<a id="tool-count-contract"></a>
<a id="the-fsb-vault-for-logins-and-cards"></a>

## Tools

Keep a task’s returned tab ID with its results. When another agent starts a task, it gets its own identity and can open its own tab. `close_tab` refuses the active tab unless the call passes `allow_active: true`. In a release with multi-browser routing, `list_browsers` shows the available browsers and profiles. Pass the returned browser name to `open_tab` to choose where the work takes place. The [compatibility guide](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) identifies which pair supports this.

Chrome pairing does not reserve the bridge for Chrome: Safari can stay connected alongside it. Use `list_browsers` and pass the selected `browser` to `open_tab` or `list_tabs`. Safari uses the ordinary browser automation channel; Chrome's pairing does not authorize Safari to make privileged reverse-channel agent requests. Existing Chrome pairings do not need to be reset.


- **Read and interact.** Inspect text, forms, and links, take a screenshot, or act on a specific element. Keep the task tab’s ID as you move between pages.
- **Use an app’s capabilities.** Search for an operation by intent and inspect its readiness before invoking it in a signed-in tab.
- **Watch a change.** Arm a trigger on a page element and read its status from the client. [Watcher conditions and timing](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md#trigger-watchers)
- **Use saved information.** The FSB vault fills a login inside the extension. FSB asks you to choose or approve a card when a task needs one.
- **Review a run.** Open the session record to inspect actions, timing, and available replay data.
- **Upload a file.** `upload_file` sets a local file on a page’s file input. In Safari it is not available yet and returns `no_granted_folders`, so ask the user to attach the file, or use `drop_file` for text content. [Safari known limitation](https://github.com/fullselfbrowsing/FSB/blob/main/safari/README.md#known-limitation-the-grant-probably-never-reaches-the-extension)

**Compact mode.** A client sends every tool’s description to its model before the first call. To send four tools instead, start the server with `--tools compact` (as stdio arguments, `["-y", "fsb-mcp-server@latest", "--tools", "compact"]`), set `FSB_MCP_TOOLS=compact` in its environment, or connect over HTTP to `/mcp?tools=compact`. The four are `fsb_read`, `fsb_nav`, `fsb_act` and `fsb_sensitive`, one for each kind of effect, and each also runs the kinds below it. Every tool above is still there as an operation with its own name and arguments: `fsb_act {"op": "click", "args": {"selector": "#buy"}}` does what `click` does. `{"steps": [...]}` runs up to 12 operations in order and stops at the first that fails. `fsb_read {"op": "help"}` lists the operations, and `{"op": "help", "args": {"op": "click"}}` gives one in full. In this mode a `change_report` lists only what changed, so `{}` means nothing did. The full list stays the default.

[Tool families, parameters, browser profiles, resources, and prompts](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md)

## Architecture

The usual client starts `fsb-mcp-server` over stdio. Streamable HTTP clients reach the same tools through the local HTTP endpoint. The extension’s WebSocket carries tool calls to the browser and returns the task tab’s results.

<p align="center">
  <a href="https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/runtime.md#bridge-architecture">
    <picture>
      <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-dark.svg#still">
      <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-compact-light.svg#still">
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/local-connection-light.svg#still">
      <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/assets/local-connection-compact-dark.svg">
      <source media="(max-width: 560px)" srcset="docs/assets/local-connection-compact-light.svg">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/local-connection-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/local-connection-light.svg">
      <img src="docs/assets/local-connection-compact-light.svg" alt="The AI client calls the local server over stdio. The extension connects over WebSocket, reads the task tab, and returns the result.">
    </picture>
  </a>
</p>

<details>
<summary><strong>Follow a page read and its return value</strong></summary>

| Where | What happens when the agent calls `get_attribute` |
| --- | --- |
| Client | Sends the tab ID, selector, and attribute name from the current task. |
| Local server | Validates the tool arguments and sends the request across the browser bridge. |
| Extension and task tab | Routes the read to the tab’s content script, which gets the matching element’s `href`. |
| Client | Receives the URL as the tool result. Its model can quote that link or use it in the next call. |

For a whole delegated task, `run_task` starts the extension’s own agent loop. The tab, browser tools, and session history still live in the extension. [Bridge architecture and full tool diagram](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/runtime.md#bridge-architecture)

</details>

<a id="development"></a>
<a id="package-contents"></a>
<a id="versioning"></a>
<a id="releasing-0115"></a>
<a id="releasing-0950"></a>
<a id="links"></a>

## Package guides

The installed package includes `docs/clients.md`, `docs/browser-tools.md`, `docs/android.md`, `docs/runtime.md`, and `docs/releases.md` for offline use. [Compatibility and development](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) · [Extension guide](https://github.com/fullselfbrowsing/FSB/blob/main/extension/README.md) · [MIT license](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE)
