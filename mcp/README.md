# FSB MCP server

**FSB gives your AI agent tools to work in the browser you’re already signed into.** The client’s model chooses the actions. This local Model Context Protocol server connects those calls to the FSB extension, which reads and acts on the page. Your agent gets the page’s text, links, and action results in the same conversation.

[Interactive walkthrough](https://full-selfbrowsing.com/agents#walkthrough) · [Client directory](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/clients.md) · [Browser tool reference](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md)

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

For direct MCP use, the model already connected to Claude Code, Codex, Cursor, or your other client does the reasoning. It chooses each tool and can inspect the result before its next call. You can also explicitly delegate a whole task to the extension’s configured provider with `run_task`. [Release compatibility](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md)

<a id="supported-clients"></a>
<a id="agent-skill"></a>
<a id="installer-behavior"></a>
<a id="prerequisites"></a>
<a id="one-command-install"></a>
<a id="manual-setup"></a>

## Quick start

1. Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) in the profile you use for the task. Keep a normal browser window open. Use a supported desktop Chromium 116+ browser and Node.js 18.20+ with `npx` on the same machine.
2. Choose your client and run its install command.

   | Client | Command |
   | --- | --- |
   | Claude Code | `npx -y fsb-mcp-server@latest install --claude-code` |
   | Codex | `npx -y fsb-mcp-server@latest install --codex` |
   | Cursor | `npx -y fsb-mcp-server@latest install --cursor` |

3. Restart or reload the client and open its MCP tools. In Claude Code, use `/mcp`. Look for the FSB server with `open_tab` and `get_text`. Hosts may prefix their tool names with `fsb`.

For the full directory run `npx -y fsb-mcp-server@latest install --list`. Append `--dry-run` to an install command to preview what it writes. If your host accepts a manual stdio entry, use `npx` as the command and `["-y", "fsb-mcp-server@latest"]` as its arguments. [Platform-specific configurations and agent skills](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/clients.md)

## Try your first task

> Open FSB’s About page in a new tab. Find the demo trailer and give me its title and YouTube link.

A client can make the following calls against the public [FSB About page](https://full-selfbrowsing.com/about). These examples use Codex. For Claude Code set `client` to `Claude`, or use `Cursor` in Cursor. The short `visual_reason` appears on the page while FSB acts.

**Open a task tab** with `open_tab`.

```json
{"url":"https://full-selfbrowsing.com/about","active":false,"client":"Codex","visual_reason":"Finding the FSB trailer"}
```

Use the returned `tabId` for subsequent reads. The examples use `42` as an example ID. A page snapshot can identify the trailer article and its watch link when exploring a new layout.

**Read the title** with `get_text`.

```json
{"tab_id":42,"selector":".video-demo-copy h3"}
```

**Read the watch URL** with `get_attribute`.

```json
{"tab_id":42,"selector":".video-demo-copy a","attribute":"href"}
```

The answer is **FSB Demo: AI Browser Automation in Chrome** and the [YouTube watch link](https://www.youtube.com/watch?v=osNHSquClo0). The result comes from the heading text and the link’s destination. You can repeat this pattern on a signed-in dashboard to retrieve a report title and its download link.

<details>
<summary>Find the selector on another page</summary>

Start with `get_page_snapshot` and the task’s tab ID to see the page layout. Use `get_dom_snapshot` when you need a selector for a particular control. For text inside an element, use `get_text`. For a destination stored on a link, request its `href` with `get_attribute`. An element’s visible label and its destination can differ, as they do for the trailer’s **Watch on YouTube** link.

A client that supports MCP resources can also read `fsb://site-guides` for guidance on familiar sites. [Resource and prompt directory](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md#resources-and-prompts)

</details>

<a id="local-streamable-http"></a>
<a id="common-failure-modes"></a>
<a id="restricted-tabs"></a>
<a id="native-messaging-host"></a>
<a id="grok-build-as-the-extensions-ai-provider"></a>

## Diagnostics

For a connection check, run `npx -y fsb-mcp-server@latest doctor`. It identifies the browser connection, active extension, and next action. `npx -y fsb-mcp-server@latest status --watch` shows changes as clients or browser windows open. A provider configuration message concerns the extension’s autopilot. Direct tool calls use the client’s model.

Most clients start the server over stdio. The extension connects to the local WebSocket bridge on port 7225. Clients configured for Streamable HTTP can use the optional loopback endpoint. [Transports, diagnostics, and native host setup](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/runtime.md)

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

Keep a task’s returned tab ID with its results. When another agent starts a task, it gets its own identity and can open its own tab. In a release with multi-browser routing, `list_browsers` shows the available browsers and profiles. Pass the returned browser name to `open_tab` to choose where the work takes place. The [compatibility guide](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) identifies which pair supports this.

- **Read and interact.** Inspect text, forms, and links, take a screenshot, or act on a specific element. Keep the task tab’s ID as you move between pages.
- **Use an app’s capabilities.** Search for an operation by intent and inspect its readiness before invoking it in a signed-in tab.
- **Watch a change.** Arm a trigger on a page element and read its status from the client. [Watcher conditions and timing](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md#trigger-watchers)
- **Use saved information.** The FSB vault fills a login inside the extension. FSB asks you to choose or approve a card when a task needs one.
- **Review a run.** Open the session record to inspect actions, timing, and available replay data.

[Tool families, parameters, browser profiles, resources, and prompts](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md)

<a id="architecture"></a>
<a id="development"></a>
<a id="package-contents"></a>
<a id="versioning"></a>
<a id="releasing-0950"></a>
<a id="links"></a>

## Package guides

The installed package includes `docs/clients.md`, `docs/browser-tools.md`, `docs/runtime.md`, and `docs/releases.md` for offline use. [Compatibility and development](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) · [Extension guide](https://github.com/fullselfbrowsing/FSB/blob/main/extension/README.md) · [MIT license](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE)
