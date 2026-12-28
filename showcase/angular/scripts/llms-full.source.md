# FSB (Full Self-Browsing)

FSB gives your AI agent tools to work in the browser you’re already signed into. The client’s model chooses actions. A local MCP server passes calls to the extension, and the agent can read the results in the task tab.

FSB also has an agent of its own, Autopilot. Click FSB in the toolbar and Heads up, a bar on the page, takes the task: type it, or say it once voice input is on. A new install runs on Complimentary Credits, so it needs no API key. FSB for Android lets an agent work in the apps on your phone.

Source versions: FSB v1.1.0 (extension) with fsb-mcp-server 1.1.0. Check the [release guide](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) for the feature set that belongs to each release.

License: [MIT License](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE).

## Connect and try a task

1. Install the [Chrome extension](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk) in the chosen profile and keep a normal browser window open.
2. On that computer run `npx -y fsb-mcp-server@latest install --claude-code`, `npx -y fsb-mcp-server@latest install --codex`, or `npx -y fsb-mcp-server@latest install --cursor`. Use `install --list` to find other supported clients.
3. Reload the client and check its MCP tools for FSB. Direct tools use the client’s model.

> Open FSB’s About page in a new tab. Find the featured demo and give me its title and YouTube link.

On the [About page](https://full-selfbrowsing.com/about), the heading reads **Nine agents in nine tabs with FSB**. Its [watch link](https://www.youtube.com/watch?v=1rHZUAl3YYM) comes from the featured demo. [First-task walkthrough](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/README.md#try-your-first-task)

## How a task moves through FSB

The calling agent opens a task tab with `open_tab` and passes its returned `tabId` as `tab_id` on subsequent reads. Actions carry the host’s `client` label and a short `visual_reason` for the on-page status pill. Use a snapshot to locate an element, `get_text` for rendered text, and `get_attribute` for an anchor’s `href`. [First task with JSON arguments](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/README.md#try-your-first-task)

- **Page actions.** Navigate, click, type, work with forms, upload a selected file, or capture the visible page. Inspect the result in the task tab.
- **Verified sites.** The About page and the control panel’s Memory tab list the sites where FSB has completed a task, with an example for each. The memory explorer and session history are available from the extension control panel.
- **Capabilities.** `search_capabilities` looks up an app operation. `invoke_capability` uses the returned slug and its validated arguments in an agent-owned tab for that origin. The search result includes readiness and consent information.
- **Watchers.** `trigger` watches an element in an open tab. The agent can inspect its status or stop it. In-page watches observe changes and refresh-poll watches reload the page on their schedule.
- **Session records.** Inspect actions and timing in the session detail. Available recordings can be opened in the player. Replaying actions from MCP asks for approval in a card FSB shows on the page.
- **Saved logins and cards.** FSB’s encrypted local vault fills matching fields inside the extension. The client receives fill metadata. FSB asks the user before filling a card. [Vault reference](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards)
- **Profiles.** The multi-browser release lists connected browsers and profiles using `list_browsers`. Pass its `browser` value to `open_tab`, `list_tabs`, or `run_task` to select where an agent works.

To monitor a value, arm `trigger` on a selector and use `get_trigger_status`, `list_triggers`, or `stop_trigger` to manage it. The 128-app catalog identifies operations by readiness, including `t1-ready` and `t1-guarded-fail-closed`. Read the returned schema before invoking an operation. For file inputs use `upload_file`. A drag-and-drop zone can use `drop_file`. Vault tools `fill_credential` and `use_payment_method` resolve secrets inside the extension. Raw passwords and card numbers never reach the MCP client or the model.

OpenClaw, Hermes, and other hosts that accept a stdio server can use the client guide’s manual entry.

The server offers resources for DOM state, tabs, site guides, memory, and configuration. MCP prompt templates cover common tasks such as reading a page, extracting search results, filling forms, and monitoring a change. [Tool, resource, and prompt reference](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/browser-tools.md)

## Setup and connection status

Use Node.js 18.20+ for the MCP package and desktop Chromium 116+ for the extension. Most clients launch `npx` with the arguments `-y fsb-mcp-server@latest` over stdio. The extension connects to the local WebSocket bridge on port 7225. Optional Streamable HTTP serves a local MCP endpoint. Use `npx -y fsb-mcp-server@latest doctor` for a diagnostic and `npx -y fsb-mcp-server@latest status --watch` to follow the connection. [Client configurations](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/clients.md) · [Local MCP server](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/runtime.md)

The installable FSB Agent Skill explains the fields for each action, tab ownership, verification, and vault-backed fills. Its package includes local reference files. Frontmatter ships with `name: fsb`, `version: 1.1.0` under metadata, and the project homepage. [Install the skill](https://github.com/fullselfbrowsing/FSB/blob/main/skills/fsb/USAGE.md)

## Use the extension directly

Click FSB in the toolbar on any website. Heads up, a bar at the bottom of the page, opens: type the task and press Enter. Autopilot, the agent built into FSB, reads the page and acts while the bar becomes a small status pill, and the answer opens in a card above it. Press the pill to add an instruction or to stop the task. Voice is off by default. Voice input in Advanced Settings adds a mic to Heads up for dictating a task, and continuous voice mode keeps the mic on while FSB works, so you can correct a task as it runs.

A new install runs on Complimentary Credits, with no API key. To use another provider, choose xAI, Gemini, OpenAI, Anthropic, OpenRouter, LM Studio, or a custom endpoint in API Configuration. Local CLI delegation to Claude Code or Grok Build has separate settings. [Extension guide](https://github.com/fullselfbrowsing/FSB/blob/main/extension/README.md)

## Use FSB on an Android phone

FSB for Android gives an agent the phone next to you: it reads the screen, taps, types and scrolls in the apps you are signed in to. [Download the app](https://full-selfbrowsing.com/android), open the file and allow the install, then turn on Full Self Browsing in the accessibility settings. With FSB added to the agent on your computer, tell it "Pair my phone's FSB", scan the code in the app and allow the pairing. The phone is then one more entry in `list_browsers`, with the same tool names. Sends, purchases and deletions wait for your tap unless you turn on Bypass permissions, and touching the screen pauses the agent.

The phone can also work without a computer. Turn on continuous voice mode in the app's settings and say what you want done. It runs on Complimentary Credits or your own OpenRouter key. [Android guide](https://github.com/fullselfbrowsing/FSB/blob/main/android/README.md)

## Online-Mind2Web benchmark

Average success rates on [Online-Mind2Web](https://huggingface.co/spaces/osunlp/Online_Mind2Web_Leaderboard), with FSB included.

| # | Agent | Average success rate |
| ---: | --- | ---: |
| 01 | Hark | 97.7% |
| 02 | Navigator (n1.5) | 97.3% |
| 03 | ACT-2 | 92.7% |
| 04 | FSB | 92.3% |
| 05 | Navigator (n1-preview) | 78.7% |
| 06 | Google Computer Use | 69.0% |
| 07 | Operator | 61.3% |
| 08 | ACT-1 (Aug 2025) | 57.3% |
| 09 | Claude Computer Use | 56.3% |
| 10 | ACT-1 (Jul 2025) | 45.7% |

FSB: AI-reviewed result (277/300). Other values are transcribed from the leaderboard. Evaluation methods differ; numerical placement is illustrative, not an official leaderboard ranking. Tested on FSB v0.9.92 · MCP v0.11.2.

- **What is FSB's Online-Mind2Web result?** AI-reviewed result (277/300), shown as 92.3% in the top 10 chart on https://full-selfbrowsing.com.
- **Which versions were tested?** FSB v0.9.92 (Chrome extension) with MCP v0.11.2.
- **Where is the report?** https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md

## Common questions

### Is FSB free?

Yes, FSB is free and open source. New installs run Autopilot and its mic on Complimentary Credits, with limited usage and for up to 30 days. After that, add your own API key, whose provider sets and bills the usage, or run a local model in LM Studio. An agent connected over MCP uses its own model.

### What leaves my device?

Your vault, API keys, memories and session history stay on it. A task's instructions and the page or screen content it needs go to the AI provider or agent that runs it. With Complimentary Credits, that content and the mic's audio pass through FSB's server, which keeps none of it, only how much of the credits is used. Anonymous usage statistics are on by default and can be turned off. [Privacy policy](https://full-selfbrowsing.com/privacy)

### Which browsers and phones are supported?

Chrome 116 or later on a computer, and other Chromium browsers such as Edge, Brave, Opera and Vivaldi. FSB for Android needs Android 11 or later. Safari on the Mac is still being tested. Firefox is not supported, and there is no iPhone app.

## Docs

- [About](https://full-selfbrowsing.com/about): The nine-agent demo, the original trailer, an interactive knowledge graph of FSB's site intelligence, and a categorized library of the browser actions FSB exposes to agents.
- [FSB for Android](https://full-selfbrowsing.com/android): The Android app that lets the agent on your computer read the screen, tap, type and swipe in the apps on your phone. Setup, what the agent can and cannot do, and the download.
- [Connect an agent](https://full-selfbrowsing.com/#works-with): Find supported agents and install commands on Home.
- [Blog](https://full-selfbrowsing.com/blog): Research and field notes on browser automation.
- [Support](https://full-selfbrowsing.com/support): The questions people ask first, troubleshooting for the browser, the MCP server and the phone, and GitHub issues.
- [Release notes](https://full-selfbrowsing.com/release-notes): Versioned feature summaries.
- [Privacy](https://full-selfbrowsing.com/privacy): What stays on your device, what your agent or AI provider receives, how Complimentary Credits pass through FSB's server, and how to turn off anonymous usage statistics.
- [Lattice](https://full-selfbrowsing.com/lattice): Capability runtime SDK for multimodal AI applications -- typed outputs, inspectable plans, provider routing, artifacts, tools, audit receipts, and replay-friendly records.
- [Concierge](https://full-selfbrowsing.com/concierge): Safe action layer for agent-ready web applications -- typed verbs, live catalogs, consent-bound dispatch, and signed replay-protected batches.
- [PhantomStream](https://full-selfbrowsing.com/phantom-stream): DOM-native live browser mirroring -- one style-inlined snapshot, then MutationObserver diffs instead of pixels.
- [Prometheus](https://full-selfbrowsing.com/prometheus): The autonomous browser build behind FSB -- native control spine, stdio MCP bridge, multi-agent tab ownership, runtime sidebar, and DOM-based action tracing.
- [Site Maps](https://full-selfbrowsing.com/sitemaps): Community site maps hub (under development) -- contribute well-tested site schemas that can become built-in browser knowledge.
- [Legal](https://full-selfbrowsing.com/legal): Public non-indexed legal reference for automation posture, consent model, audit-log retention, and service-denylist rationale. It is intentionally excluded from sitemap and indexed SEO surfaces.
- [Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk): One-click extension install.
- [GitHub repository](https://github.com/fullselfbrowsing/FSB): MIT source code, install instructions, issue tracker.
- [llms-full.txt](https://full-selfbrowsing.com/llms-full.txt): Detailed guide to installation, tools, and browser sessions.

## Demo Videos

### Can FSB run several agents in parallel across browser profiles?

Yes. [Nine agents in nine tabs with FSB](https://full-selfbrowsing.com/videos/nine-agents) ([YouTube, 1:30](https://www.youtube.com/watch?v=1rHZUAl3YYM)) shows nine agents using separate tabs across two Chrome profiles and one Brave window. They look for templates, icons and fonts for three projects. See the [agent assignments at 0:22](https://www.youtube.com/watch?v=1rHZUAl3YYM&t=22s) and the [tab map at 0:32](https://www.youtube.com/watch?v=1rHZUAl3YYM&t=32s).

### How do I connect Cursor to Chrome with FSB?

[Watch the setup walkthrough](https://full-selfbrowsing.com/videos/onboarding) ([YouTube, 0:36](https://www.youtube.com/watch?v=a39uVFqV0UI)). Install FSB in Chrome and choose Cursor on the [MCP setup screen at 0:18](https://www.youtube.com/watch?v=a39uVFqV0UI&t=18s). Run `npx -y fsb-mcp-server@latest install --cursor` in a terminal, then reload Cursor and check its MCP tools. For all supported clients, see the [`--all` example at 0:30](https://www.youtube.com/watch?v=a39uVFqV0UI&t=30s).

### More videos

- [Original FSB trailer](https://www.youtube.com/watch?v=osNHSquClo0) (0:33), linked from the [About page](https://full-selfbrowsing.com/about#demo-osNHSquClo0).
- [FSB: E-Commerce Autopilot by Grok 4.1](https://www.youtube.com/watch?v=_iQ4_LSXcTU)
- [Flight Booking: Powered by Codex MCP](https://www.youtube.com/watch?v=WbpOrFwgGME)
- [OpenClaw Monitoring Doge Price](https://www.youtube.com/watch?v=PNTGCWGopf8)
- [An Aha Moment by Claude Opus 4.6](https://www.youtube.com/watch?v=mD9oGB2JqVM)
- [YouTube channel](https://www.youtube.com/@parzival5707): More FSB demos.
