# FSB v0.9.99 Full Self Browsing

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="extension/assets/fsb_logo_dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="extension/assets/fsb_logo_light.png" />
  <img src="extension/assets/fsb_logo_light.png" alt="FSB Full Self Browsing" width="200" />
</picture>

![FSB](https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge)
![Version](https://img.shields.io/badge/version-0.9.99-0078D4?style=for-the-badge)
![Manifest V3](https://img.shields.io/badge/Manifest_V3-Chrome-34A853?style=for-the-badge&logo=googlechrome&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge)
[![Online-Mind2Web](https://img.shields.io/badge/Online--Mind2Web-92.3%25-FF6B35?style=for-the-badge)](#benchmark)

![Stars](https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&logo=github&label=Stars)
![Forks](https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&logo=github&label=Forks)
![Issues](https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&logo=github&label=Issues)
![Last Commit](https://img.shields.io/github/last-commit/fullselfbrowsing/FSB?style=flat-square&logo=github&label=Last%20Commit)

**AI-powered browser automation through natural language. Tell it what to do, and watch it browse for you.**

*Pure structural intelligence. Zero vision. Zero guessing.*

[Benchmark](#benchmark) · [What's New](#whats-new) · [Quick Start](#quick-start) · [MCP Server](#mcp-server) · [Architecture](#architecture) · [Providers](#ai-providers) · [Development](#development)

</div>

---

## Benchmark

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/online-mind2web-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/online-mind2web-light.svg" />
  <img src="docs/assets/online-mind2web-light.svg" alt="Online-Mind2Web, top 10 agents by average success rate: Hark 97.7%, Navigator (n1.5) 97.3%, ACT-2 92.7%, FSB 92.3% (AI-reviewed result, 277/300), Navigator (n1-preview) 78.7%, Google Computer Use 69.0%, Operator 61.3%, ACT-1 (Aug 2025) 57.3%, Claude Computer Use 56.3%, ACT-1 (Jul 2025) 45.7%." />
</picture>

Average success rates on [Online-Mind2Web](https://huggingface.co/spaces/osunlp/Online_Mind2Web_Leaderboard), with FSB included.

<details>
<summary>Top 10 agents as a table</summary>

| # | Agent | Average success rate |
| ---: | --- | ---: |
| 01 | Hark | 97.7% |
| 02 | Navigator (n1.5) | 97.3% |
| 03 | ACT-2 | 92.7% |
| **04** | **FSB** | **92.3%** |
| 05 | Navigator (n1-preview) | 78.7% |
| 06 | Google Computer Use | 69.0% |
| 07 | Operator | 61.3% |
| 08 | ACT-1 (Aug 2025) | 57.3% |
| 09 | Claude Computer Use | 56.3% |
| 10 | ACT-1 (Jul 2025) | 45.7% |

</details>

FSB: [AI-reviewed result (277/300)](https://github.com/fullselfbrowsing/FSB/blob/mind2web/mind2web/BENCHMARK-REPORT.md).

---

## Overview

FSB (Full Self Browsing) is an open source Chrome extension for AI powered browser automation. Describe a task in plain English; FSB reads the live DOM, builds a plan, executes browser actions, verifies results, and reports progress through the popup, side panel, or MCP.

> FSB v0.9.99 is functional and production ready for supervised automation. Browser automation can still behave unpredictably on complex or sensitive sites, so monitor actions and test on non critical pages first.

### Why DOM First

Project Mariner, Claude Computer Use, and OpenAI Operator rely heavily on visual page understanding. FSB uses page structure directly.

| Metric | Vision based agents | FSB |
|--------|---------------------|-----|
| Page understanding | Screenshots | DOM, selectors, ARIA, forms |
| Hidden elements | Often invisible | Available in structure |
| Typical per step latency | 1 to 3 seconds | 50 to 200 ms |
| Token/cost profile | Image heavy | Text/structure heavy |

### Quick Start TL;DR

**FSB shines when your AI client drives it directly.** Install the MCP server for your client of choice — one command, no manual config edits, and **no FSB API key needed** (your MCP client's model handles the reasoning):

| Client | One-command install |
|--------|---------------------|
| Claude Code | `npx -y fsb-mcp-server@latest install --claude-code` |
| Claude Desktop | `npx -y fsb-mcp-server@latest install --claude-desktop` |
| Cursor | `npx -y fsb-mcp-server@latest install --cursor` |
| VS Code | `npx -y fsb-mcp-server@latest install --vscode` |
| Antigravity | `npx -y fsb-mcp-server@latest install --antigravity` |
| Codex | `npx -y fsb-mcp-server@latest install --codex` |
| Cline | `npx -y fsb-mcp-server@latest install --cline` |
| All at once | `npx -y fsb-mcp-server@latest install --all` |

Preview before writing: append `--dry-run`. Sanity check with `npx -y fsb-mcp-server@latest doctor`. Restart the client so the new MCP server appears.

The install also registers FSB's local helper in each browser where FSB is installed. The helper is the native messaging host the extension uses to start its local agent service for delegated Claude Code and Grok Build runs, and FSB's server keeps it current when it starts. Add `--no-native-host` to skip it. Uninstalling the last client removes a helper that `install` set up, unless the extension has run delegated agents through it, and `uninstall --native-host` removes it outright. See [Native Messaging Host](./mcp/README.md#native-messaging-host).

**Then install the browser side** (the MCP bridge talks to the extension):

1. Get **FSB** from the [Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk).
2. From your MCP client, try: `Search for cats on Google` or `Read this page and summarize it`.

Want to run FSB standalone from the extension popup/side panel? Open settings, paste an API key (xAI, Gemini, OpenAI, Anthropic, OpenRouter, LM Studio, or custom), and start there — no MCP needed.

**On OpenClaw?** Install FSB directly from [ClawHub](https://clawhub.ai/lakshmanturlapati/full-selfbrowsing). That is the fastest onboarding route. If you need the manual fallback, the FSB skill in [`skills/fsb/`](./skills/fsb/SKILL.md) still prints the canonical OpenClaw stdio config block and runs the doctor flow. The bare `--openclaw` install flag stays manual because OpenClaw's MCP config schema is unstable across builds.

**On Hermes?** Use the same skill at [`skills/fsb/`](./skills/fsb/SKILL.md). Run `node skills/fsb/scripts/print-hermes-yaml.mjs` to print the canonical `~/.hermes/config.yaml` `mcp_servers.fsb` block, or run `node skills/fsb/scripts/install-host.mjs` to detect a local Hermes config and gate the install on consent.

**On Grok Bot?** The marketplace wrapper lives in [`plugins/grok-bot/`](./plugins/grok-bot/README.md), with a pinned npm MCP server and one FSB skill. It uses Chrome on Bot's own computer; see its setup and privacy disclosures. Marketplace listing is pending publisher review.

### What It Does

- Runs natural language browser tasks from the popup or side panel.
- Supports xAI, Gemini, OpenAI, Anthropic, OpenRouter, LM Studio, and custom OpenAI-compatible endpoints.
- Discovers live provider model lists and falls back to bundled defaults.
- Uses 57 shared definitions (53 browser tools plus 4 trigger tools) and 71 registered MCP tools for external clients.
- Provides DOM snapshots, action verification, smart waiting, stuck detection, visual feedback, and session logs.
- Searches a 128-app capability catalog and invokes verified signed, audited, denylist-gated first-party API capabilities through the MCP capability surface.
- Uploads real local files to file inputs through the supervised `upload_file` tool with sensitive-path safeguards.
- Maintains long term memory for past sites, workflows, selectors, and task outcomes.
- Signs in and fills checkout forms with logins, one-time codes, and cards from its built-in vault, a KeePassXC-compatible database on your device, without exposing them to the model.
- Exposes a local MCP server so Claude Code, Codex, Cursor, VS Code, Antigravity, Cline, and other MCP clients can drive the browser.

Background agents were removed in v0.9.45rc1. When the extension updates, it deletes the saved agent definitions and alarms they left behind. For scheduled or recurring work, use [OpenClaw](https://github.com/openclaw/openclaw) or [Claude Routines](https://www.anthropic.com/claude/routines).

### Common Use Cases

- **QA and regression checks**: repeat page flows, click through states, fill forms, and collect action logs.
- **Research**: navigate pages, extract visible information, and summarize results without relying on screenshots.
- **Data entry**: move through structured forms with validation, dropdowns, custom controls, and table inputs.
- **Ecommerce**: compare product pages, inspect prices, monitor availability manually, and prepare carts under supervision.
- **Finance and dashboards**: read charts, tables, and current page state when a human remains in control.
- **Trigger watchers**: watch one page element for changes, threshold crossings, or availability while Chrome and the extension stay open.
- **Developer workflows**: drive GitHub, issue trackers, documentation sites, coding platforms, and browser-based tools.
- **Accessibility and DOM inspection**: expose structure, labels, selectors, forms, and hidden controls for debugging.

FSB is most reliable when the task can be expressed as page structure and user actions. It is intentionally not a stealth browser, scraper farm, or unsupervised account operator.

### Feature Detail

| Area | Current behavior |
|------|------------------|
| DOM analysis | Captures visible and structural page data, element refs, selectors, forms, ARIA labels, and DOM deltas. |
| Action execution | Supports clicks, typing, keys, scrolling, navigation, tabs, spreadsheet ranges, coordinate tools, direct JavaScript, and real file uploads. |
| Capability catalog | Searches the 128-app catalog and invokes verified signed, audited, denylist-gated T1/T1b first-party API capabilities through `search_capabilities` and `invoke_capability`. Catalog-tail hits remain learn-pending, discovery-pending, or guarded fail-closed until proven. Sensitive origins are flagged, while denylisted origins remain blocked. |
| Verification | Checks post-action state, loading behavior, DOM stability, and stuck-action repetition. |
| UI surfaces | Popup chat, persistent side panel, options/control panel, logs, analytics, memory, and the vault. |
| Model support | Hosted providers, OpenRouter routing, LM Studio local models, custom endpoints, and live model discovery. |
| Output rendering | Markdown, sanitized HTML, Mermaid diagrams, Chart.js charts, and task progress messages. |
| Observability | Session history, action logs, token/cost accounting, diagnostics ring buffer, and MCP status probes. |
| Security | Encrypted keys, a built-in encrypted vault (KeePass KDBX 4) with PIN unlock and user-approved card fills, redaction helpers, DOMPurify, capability signature/audit gates, origin denylisting, upload-path denylisting, and restricted-tab recovery messaging. |
| Trigger watchers | MCP callers can arm one-element watches with blocking or detached reporting, plus status/list/stop companions. |

The core design goal is to keep the browser as the source of truth. The model receives structured page context, makes a tool decision, and the extension verifies what changed before moving to the next step.

---

## What's New

**A built-in vault that speaks KeePass.** FSB keeps logins, one-time codes, and payment cards in a vault inside the extension, with no other app to install: set a PIN on the Vault page (or at your first save), and after that FSB asks for it once per browser session. The vault is a KeePass (KDBX 4) database, so **Export .kdbx** and **Import .kdbx** move it to and from KeePassXC. MCP clients and autopilot sign in and fill checkouts from it without ever seeing a password, one-time code, or card number, and FSB asks the user to approve every card fill. See [The FSB Vault](#the-fsb-vault-optional).

**Native Capability Catalog: first-party API execution.** Beyond DOM automation, FSB can search a capability catalog covering 128 apps and invoke verified API capabilities with `search_capabilities` and `invoke_capability`. Verified capabilities run through a router that checks the origin, verifies the recipe signature, checks the denylist, serializes the action, and logs an audit record that never includes secrets. Capabilities that are not yet verified are clearly labeled instead of being presented as ready to use. Every origin is allowed by default unless it is on the denylist, and denylisted origins stay blocked. Sensitive origins are flagged in the interface and the audit trail, and reading data through network capture on a sensitive origin still asks for extra confirmation. The API integration model is inspired by **OpenTabs** (see [Acknowledgements](#acknowledgements)). Capability execution is fully supported and has been tested, including live browser testing. The automated test suite is green.

**`upload_file`: real file input uploads.** MCP clients and FSB autopilot can now call `upload_file(selector, file_path, tab_id?)` to set an absolute local disk path on a real `<input type="file">` through CDP `DOM.setFileInputFiles`, including inputs hidden behind styled dropzones. Uploads pass through one shared background chokepoint with a sensitive-path denylist and audit logging that does not persist disk paths. `drop_file` remains for synthetic drag/drop cases and pure drag-only zones.

**Live Dashboard retired.** The showcase Live Dashboard is gone, along with pairing, the extension's always-on relay connection to full-selfbrowsing.com, DOM live preview, and remote control from the web. v0.9.95 is the last version that has them; an update removes the hash key and relay settings they left behind. [PhantomStream](https://full-selfbrowsing.com/phantom-stream) continues as a standalone open-source library. MCP tool schemas and the local bridge are unchanged.

**Engineering milestone 0.11.0 — Trigger Tool (reactive DOM monitoring).** MCP callers can arm a watch on one page element with `trigger` and manage it with `stop_trigger`, `get_trigger_status`, and `list_triggers`. Watches support `live-observe` and `refresh-poll` modes, threshold/delta/regex/compound conditions, blocking or detached reporting, and a configurable concurrency cap. See [Trigger Watchers](mcp/README.md#trigger-watchers) for the full contract.

**Showcase and ecosystem pages.** [full-selfbrowsing.com](https://full-selfbrowsing.com) added pages for [Lattice](https://full-selfbrowsing.com/lattice) (capability runtime SDK), [PhantomStream](https://full-selfbrowsing.com/phantom-stream) (DOM-native browser mirroring), [Prometheus](https://full-selfbrowsing.com/prometheus) (the autonomous browser build behind FSB), and a community [Site Maps](https://full-selfbrowsing.com/sitemaps) hub, plus a live [stats](https://full-selfbrowsing.com/stats) page with an anonymized active-regions globe, a [legal](https://full-selfbrowsing.com/legal) posture page, and an interactive knowledge-graph viewer on [About](https://full-selfbrowsing.com/about).

Full history is in [`CHANGELOG.md`](./CHANGELOG.md); the MCP package keeps its own log in [`mcp/CHANGELOG.md`](./mcp/CHANGELOG.md).

---

## Repository Layout

| Path | Purpose |
|------|---------|
| [`extension/`](./extension/README.md) | Chrome extension package. Load this directory as an unpacked MV3 extension. |
| [`mcp/`](./mcp/README.md) | npm package `fsb-mcp-server`, the local MCP bridge for external AI clients. |
| [`skills/fsb/`](./skills/fsb/SKILL.md) | OpenClaw + Hermes skill: doctor + stdio/YAML printers + consent gated install for multiple hosts. |
| [`showcase/`](./showcase/README.md) | Marketing site for full-selfbrowsing.com. Angular 20 static prerender + Express server. |
| `showcase/server/` | Node/Express deploy backend that serves the site, telemetry ingest, public stats, and the hosted Jev gateway. |
| `server-py/` | Legacy Python/FastAPI-style backend prototype retained for reference. |
| `tests/` | Node tests for extension modules, MCP contracts, bridge behavior, and regression coverage. |
| `scripts/` | Repo maintenance and validation scripts. |

Top level deploy and validation files:

- `package.json` - root commands for validation, tests, packaging, and showcase helpers.
- `Dockerfile`, `fly.toml` - production deploy for the showcase server on fly.io.
- `.github/workflows/ci.yml` - validates extension, MCP smoke tests, and showcase build.
- `.github/workflows/deploy.yml` - deploys the production site on `main` pushes.

---

## Screenshots

<table>
<tr>
<td width="50%" align="center">
<img src="extension/assets/screenshots/demo-task-input.png" alt="FSB side panel on YouTube, user entering a task" width="100%" />
<br/><sub><b>Task Input</b></sub>
</td>
<td width="50%" align="center">
<img src="extension/assets/screenshots/demo-task-result.png" alt="FSB automating YouTube search, typing Sunflower" width="100%" />
<br/><sub><b>Task Execution</b></sub>
</td>
</tr>
</table>

<details>
<summary><strong>More screenshots</strong></summary>

#### Dashboard and Analytics
<img src="extension/assets/screenshots/dashboard-analytics.png" alt="Options dashboard showing token usage charts and cost breakdown by model" width="100%" />

#### API Configuration
<img src="extension/assets/screenshots/api-configuration.png" alt="API configuration panel with provider selection and key entry" width="100%" />

#### Memory and Site Explorer
<img src="extension/assets/screenshots/memory-site-explorer.png" alt="Memory viewer and site explorer showing crawled site structure" width="100%" />

#### Intelligence Knowledge Graph
<img src="extension/assets/screenshots/intelligence-graph.png" alt="3D knowledge graph visualizing site guide categories and supported domains" width="100%" />

</details>

---

## Quick Start

### Prerequisites

- Chromium 116+ in a supported stable desktop browser: Chrome, Edge, Brave, or Chromium.
- One AI provider setup:
  - xAI API key: https://x.ai/api
  - Gemini API key: https://aistudio.google.com/app/apikey
  - OpenAI API key: https://platform.openai.com/api-keys
  - Anthropic API key: https://console.anthropic.com/account/keys
  - OpenRouter API key: https://openrouter.ai/keys
  - LM Studio local server running at `http://localhost:1234`
  - A custom OpenAI-compatible chat completions endpoint

### Install The Extension

```bash
git clone https://github.com/fullselfbrowsing/FSB.git
cd FSB
```

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `extension/` directory.
5. Click the FSB toolbar icon, open settings, configure a provider, and test the API connection.

Start with simple tasks such as:

- `Scroll down`
- `Search for cats on Google`
- `Click the first search result`
- `Read this page and summarize it`

Reload the extension from `chrome://extensions/` after local code changes. Reload open tabs after the extension reloads so content scripts re-inject.

For an unpacked build, record the ID on `chrome://extensions/`. A different install path or profile can produce a different ID; if `doctor` reports `ORIGIN_PIN_MISMATCH`, run `npx -y fsb-mcp-server@latest pair --reset` and pair the new installation. One browser profile attaches to the local bridge at a time. `doctor` and `status` show the attached extension ID, version, install instance, connection time, and normal-window count. The MCP server and extension have independent versions. Branded Chrome 137 removed the `--load-extension` flag; use **Load unpacked** in Chrome, or use [Chrome for Testing or Chromium when a command-line flag is required](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY/m/S0ET5wPjCAAJ).

### First Run Checklist

1. Open the FSB control panel from the extension.
2. Select a provider and model.
3. Enter the matching API key or local endpoint.
4. Use **Test API** to confirm the model can answer.
5. Open a normal webpage, not a browser-internal page.
6. Try a read-only task first, then a simple click or type task.
7. Keep the visual overlay enabled while evaluating behavior.

If a site uses heavy client rendering, custom canvas controls, or unusual shadow DOM, start by asking FSB to read the page and identify available controls. That gives the model a better first snapshot and makes failures easier to debug.

### The FSB Vault (Optional)

FSB has a password vault built in, so it can sign in and fill checkouts for you without showing the model a secret. There is nothing to install: no other app, no account, and no local server. Set it up on the control panel's **Vault** page by choosing a 6- or 8-digit PIN and typing it twice; if you save a login on a page first, that save asks you to choose the PIN instead.

- **Saving.** Add logins and cards on the control panel's **Vault** page, import a `.kdbx` file there, or let FSB save a login you type when it asks on a page. The first login you save turns on **Enable Auto-Login**, and the first card turns on **Enable Saved Payment Methods**; the Vault page says so, and turning either off afterwards sticks. A login you save in FSB fills only on its exact host unless you tick **Allow this credential on subdomains**.
- **One PIN per browser session.** A new vault takes a 6- or 8-digit PIN, typed into one box per digit. FSB asks for it once, then keeps the vault unlocked until you close the browser, update or reload FSB, or press **Lock Vault**; locking after a period of no use is optional. After five wrong PINs, unlocking pauses for 30 seconds, doubling with each further miss up to 15 minutes. The vault is never wiped for wrong PINs, and FSB cannot recover a forgotten one: **Forgot PIN?** deletes the vault, after which you can import an export.
- **KeePass format.** The vault is a KeePass database (KDBX 4), encrypted with AES-256 under a random key that your PIN locks (Argon2id). It stays in the extension's own storage on this device; FSB never syncs it or sends it anywhere. **Export .kdbx** asks for the PIN again and writes a file that KeePassXC and other apps that read KDBX 4 can open, protected by its own password (a generated passphrase, or one of at least 14 characters) and, if you like, a `.keyx` key file. The export marks nothing as deleted, so merging it into a KeePassXC database adds and updates entries but never removes any. It is written as KDBX 4.0, which more apps open, so a KDBX 4.1 database you imported loses what only 4.1 keeps: where KeePassXC's Restore puts an entry back from the Recycle Bin, and the dates on custom-data items. **Import .kdbx** reads a KeePass database of up to 25 MB with its password or key file, keeps its groups, history, attachments, and one-time-code settings, and lets you choose which groups agents may use. The Recycle Bin and entries hidden from browser extensions in KeePassXC are never offered to agents.
- **What agents see.** For logins: title, site, username, group, and whether a one-time code is saved. For cards: title, brand, last 4 digits, cardholder name, and expiry. Passwords, one-time codes, card numbers, and security codes go from the vault straight into the page inside the extension; neither they nor the PIN ever reach the model or an MCP client. On the Vault page, **Show password** and **Show card number** ask for the PIN again and show the value for 10 seconds, with no copy to the clipboard.
- **Where FSB asks.** When an MCP client calls `fill_credential` and the vault is locked, FSB asks for the PIN in a frame on the page that the page's scripts cannot read. When nothing is saved for the site, it lets you type the login in that frame and saves it while **Save to FSB vault** stays on. Card fills over MCP are approved in the same frame, where you can also choose the card. Autopilot asks in the side panel instead, and needs it open for card fills.
- **Honest limits.** A PIN keeps out people who use your browser. Someone who copies your browser profile could try every 6-digit PIN on another computer in a day or two, so keep your computer account locked, and keep copies of the vault as exports with their own strong password. A 4-digit PIN kept from 0.9.95 falls much faster, and the old vault may have left copies on your device that give that PIN away, so choose a new 6- or 8-digit PIN after upgrading.
- **Upgrading from 0.9.95.** The first time you unlock with the PIN from FSB's old vault, its logins and cards move into the new vault, which keeps that PIN; the Vault page suggests choosing a new one. An old vault that used a passphrase asks for a new PIN instead. Old entries are erased only once the new vault is checked to hold them, and any that cannot be read stay where they were. 0.9.95 filled a login on any port and over plain `http://`; a converted login fills only on the default port, and over `https://` unless its site is an IP address or a local network name. A login you used on another port, such as a dev server or a NAS page, or on a plain-http site, needs its website edited on the Vault page to add the port or `http://`.

FSB is not affiliated with KeePassXC or KeePass. How the vault tools behave for MCP clients is in [The FSB vault for logins and cards](mcp/README.md#the-fsb-vault-for-logins-and-cards).

### Quick Troubleshooting

| Problem | Check |
|---------|-------|
| Extension does not appear | Confirm Chrome loaded `extension/`, not the repo root. |
| API test fails | Confirm the selected provider, key, endpoint, and model belong together. |
| Page reads fail | Move away from browser-internal pages such as `chrome://` or extension pages. |
| Clicks miss targets | Refresh the DOM snapshot, scroll the target into view, or use coordinate tools. |
| Typed text does not stick | Prefer `type_text` over JavaScript value assignment on controlled inputs. |
| MCP tools are missing | Restart the host client and run `npx -y fsb-mcp-server@latest doctor`. |
| MCP tools time out | Check `status --watch`, active tab readiness, and whether another task is queued. |
| Forgot the vault PIN | FSB cannot recover it. **Forgot PIN?** on the Vault page deletes the vault; then import a `.kdbx` export if you have one. |
| A saved login does not fill | Check its site on the Vault page. A login fills only on that site's host and port (subdomains only when allowed), one saved for `https://` never fills an `http://` page, and a group turned off under **Groups agents can use** is never used. |
| `fill_credential` fails with `vault_locked` and asks nothing | Usually the MCP server is older than 0.95.0 and does not wait for FSB to ask on the page: update it and restart the MCP host, or unlock the vault on the Vault page first. With reason `sheet_unavailable`, FSB could not show its frame on that page; unlock the vault on the Vault page and try again. |

Most failures are recoverable by inspecting the current page, refreshing selectors, or restarting the local MCP bridge. Reinstalling the MCP config should be the last step, not the first.

### Local Development Setup

You do not need a build step to load the extension in Chrome. You only need npm dependencies when running tests, building MCP, or building the showcase site.

```bash
npm install
npm --prefix mcp install
npm --prefix showcase/angular install
```

The extension reads bundled scripts directly from `extension/`. The MCP package is TypeScript and must be built before smoke tests or npm publishing. The showcase is a normal Angular app with static prerender output served by the production Express backend.

---

## MCP Server

FSB ships [`fsb-mcp-server`](https://www.npmjs.com/package/fsb-mcp-server), a local MCP server that lets external AI clients control the same browser extension. It exposes 71 registered tools across autopilot, trigger watchers, manual browser control, read-only page inspection, task outcome reporting, Developer/UAT capture, capability search/invoke, observability, vault, settings, and browser choice.

One server reaches every browser the extension is running in: each Chrome profile, other Chromium browsers, and Safari. `list_browsers` shows them by browser and profile name, and an optional `browser` argument on `open_tab`, `list_tabs`, and `run_task` picks one, so several agents can work in different profiles at once. See [Several Browsers And Profiles On One Server](./mcp/README.md#several-browsers-and-profiles-on-one-server).

The extension connects to the MCP bridge on:

```text
ws://localhost:7225
```

Optional Streamable HTTP mode exposes:

```text
http://127.0.0.1:7226/mcp
```

The HTTP endpoint binds to loopback only and rejects requests with an `Origin` header or a foreign `Host`. Use the printed local endpoint from an MCP client. If a tab stops responding, page reads return `PAGE_UNRESPONSIVE`; `navigate` and `close_tab` remain available. Inspect page state before repeating any action reported as `outcome: "unknown"` and `mayHaveExecuted: true`.

### One Command Install

```bash
npx -y fsb-mcp-server@latest install --claude-desktop
npx -y fsb-mcp-server@latest install --claude-code
npx -y fsb-mcp-server@latest install --cursor
npx -y fsb-mcp-server@latest install --vscode
npx -y fsb-mcp-server@latest install --antigravity
npx -y fsb-mcp-server@latest install --codex
npx -y fsb-mcp-server@latest install --cline
npx -y fsb-mcp-server@latest install --all
```

Preview without writing:

```bash
npx -y fsb-mcp-server@latest install --all --dry-run
npx -y fsb-mcp-server@latest install --list
```

### Manual Examples

Claude Code:

```bash
claude mcp add --scope user fsb -- npx -y fsb-mcp-server@latest
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.fsb]
command = "npx"
args = ["-y", "fsb-mcp-server@latest"]
```

VS Code (`mcp.json`):

```json
{
  "servers": {
    "fsb": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"]
    }
  }
}
```

Cline (`~/.cline/data/settings/cline_mcp_settings.json`, shared by the VS Code extension, JetBrains plugin, and CLI). `timeout` is in seconds; Cline's 60-second default would cut off long `run_task` calls:

```json
{
  "mcpServers": {
    "fsb": {
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"],
      "timeout": 1800
    }
  }
}
```

Diagnostics:

```bash
npx -y fsb-mcp-server@latest doctor
npx -y fsb-mcp-server@latest status --watch
npx -y fsb-mcp-server@latest wait-for-extension
```

See [mcp/README.md](mcp/README.md) for the full tool reference and client-specific setup notes.

OpenCode and OpenClaw are supported through manual or unsupported fallback setup paths; after editing host configuration, refresh or reload the client if FSB tools do not appear.

### MCP Usage Guidance

Manual tools are the default path for most external clients. They let the caller inspect the page, pick a selector, act, and verify. `run_task` is useful when the user explicitly wants FSB to run its own automation loop, but manual control is easier to audit and recover.

Use Trigger Watchers when a caller wants to watch one selector for a future value change instead of polling manually. They are local to the open browser session: Chrome and the FSB extension must remain running, results are reported back to the MCP caller, and FSB does not provide server-side monitoring or push delivery.

Recommended manual pattern:

1. Add `visual_reason` and `client` on action calls when you want the trusted overlay.
2. `read_page` or `get_dom_snapshot` to understand the current page.
3. Use `execute_js` for safe DOM reads and simple DOM-triggered clicks.
4. Use native tools such as `click`, `type_text`, `press_key`, and `drag` when real browser events matter.
5. Verify with `read_page`, `get_page_snapshot`, or `get_dom_snapshot`.
6. Set `is_final:true` on the last action to clear the overlay immediately.

Use `doctor` and `status --watch` before changing client configs. Most MCP failures are connection, extension wake, active-tab, or content-script readiness issues, not install problems.

---

## Architecture

```mermaid
graph TB
    UI["Popup / Side Panel / Options"] --> BG["MV3 Background Worker"]
    BG --> AI["Universal Provider"]
    BG --> CS["Content Scripts"]
    BG --> MEM["Memory + Analytics"]
    BG --> MCP["MCP Bridge"]
    AI --> APIs["xAI / Gemini / OpenAI / Anthropic / OpenRouter / Local"]
    CS --> PAGE["Web Page DOM"]
    MCP --> CLIENTS["Claude Code / Codex / Cursor / VS Code / Others"]
```

### Main Runtime Pieces

- **Background worker** (`extension/background.js`): owns sessions, model calls, tool execution, MCP routing, and storage orchestration.
- **Content scripts** (`extension/content/`): analyze the DOM, create element references, execute actions, wait for stable state, and render visual feedback.
- **AI layer** (`extension/ai/`): universal OpenAI-compatible request engine, provider settings, model discovery, tool definitions, transcripts, and action history.
- **Memory** (`extension/lib/memory/`): stores episodic, semantic, and procedural records, then retrieves relevant prior context for later tasks.
- **Visualization** (`extension/lib/visualization/`): D3/site graph views for guide and memory exploration.
- **Secrets** (`extension/config/secure-config.js`, `extension/vault/`): encrypts API keys in Chrome storage; logins and cards live in the FSB vault, a KeePass (KDBX 4) database the extension keeps on this device.
- **MCP package** (`mcp/`): TypeScript server that translates MCP calls into extension bridge messages.

### Automation Flow

1. User or MCP client submits a task.
2. FSB captures the active page structure.
3. Relevant site guides and memory are retrieved.
4. The selected model plans the next tool call.
5. Content scripts execute browser actions and wait for visible change.
6. FSB verifies the result, records analytics, and either continues or finishes.

### State And Data Flow

FSB stores configuration and runtime data in Chrome storage. API keys go through the secure configuration layer, and logins and cards live in the FSB vault, an encrypted KeePass database in the extension's own IndexedDB that only the background worker writes. Session logs, analytics, and memory records are kept locally.

During a task, the background worker owns the session state and talks to three main collaborators:

- content scripts for page reads and browser actions
- the selected provider for planning and response generation
- local storage for config, analytics, memory, and logs

The MCP server does not replace the extension runtime. It is a local bridge that translates MCP requests into the same background-worker routes used by FSB's own UI.

### Browser Action Surface

The extension's canonical tool registry covers navigation, search, clicking, typing, keyboard events, scrolling, waiting, tabs, spreadsheets, coordinate interactions, real file uploads, DOM mutation helpers, read-only inspection, site guide lookup, memory search, and task finalization signals.

The MCP server exposes a curated public surface around that registry plus direct server-registered companion tools:

| Surface | Count | Examples |
|---------|-------|----------|
| Autopilot | 3 | `run_task`, `stop_task`, `get_task_status` |
| Trigger watchers | 4 | `trigger`, `stop_trigger`, `get_trigger_status`, `list_triggers` |
| Manual control | 37 | `execute_js`, `navigate`, `click`, `type_text`, `drag`, `upload_file` |
| Read-only inspection | 8 | `read_page`, `get_dom_snapshot`, `get_site_guide`, `read_sheet` |
| Task outcome | 3 | `complete_task`, `partial_task`, `fail_task` |
| Developer / UAT | 1 | `capture_screenshot` |
| Capabilities | 2 | `search_capabilities`, `invoke_capability` |
| Observability and replay | 7 | `list_sessions`, `get_session_replay`, `replay_session` |
| Vault | 4 | `list_credentials`, `fill_credential`, `list_payment_methods`, `use_payment_method` |
| Settings | 1 | `settings` |
| Browsers and profiles | 1 | `list_browsers` |

Read-only tools bypass the mutation queue where safe. `capture_screenshot` is semantically read-only but remains serialized because it consumes Chromium's exclusive debugger resource. Mutation tools are serialized so two clients do not click, type, upload, invoke, or navigate at the same time. Capability tools remain outside the canonical extension registry by design; `search_capabilities` bypasses the queue, while `invoke_capability` serializes like other side-effecting tools. Search results include readiness labels so callers can distinguish `t1-ready` direct execution from `t1-guarded-fail-closed`, `learn-pending`, and `discovery-pending` catalog-tail hits.

`capture_screenshot` captures Chromium's actual composited page, not reconstructed HTML. MCP returns a native PNG image plus a private managed file in `~/.fsb/screenshots`; matching files expire after seven days. Autopilot does not create a file: screenshot bytes live only in service-worker memory until the next model request and are excluded from transcripts, history, logs, metrics, and persistence. A screenshot can contain sensitive visible page data, so share or upload the returned path only when the destination is trusted.

Recorded MCP tasks can span multiple tabs while remaining one logical history session. The task lifecycle (`complete_task`, `partial_task`, or `fail_task`) closes that history record; `is_final` only clears the visual overlay, with idle expiry as a recording fallback. `get_session_replay` exposes the verified, receipt-free replay structure; `replay_session` requests one exact-manifest approval in the FSB side panel, after which FSB opens and maps the recorded tabs automatically.

`settings` reads every FSB control-panel setting in one call or changes one setting by key; API keys and other secrets are masked on read and refused on write. Action tools such as `click`, `type_text` and `navigate` also take an optional `expect` check, and the same call returns an `expect_result` of `verified`, `unmet` or `uncertain`. `settings` and `expect` arrive in fsb-mcp-server 0.95.0 and need FSB extension 0.9.99; older extensions answer `SETTING_UNSUPPORTED` or an `uncertain` expect result. See [mcp/README.md](mcp/README.md) for both.

---

## AI Providers

FSB uses one universal provider path for hosted, routed, local, and custom OpenAI-compatible models.

| Provider | Default or fallback model | Notes |
|----------|---------------------------|-------|
| xAI | `grok-4-1-fast` | Default provider, fast automation profile. |
| Google Gemini | `gemini-2.5-flash` | Includes free/low cost model options depending on Google availability. |
| OpenAI | `gpt-4o` | Strong general automation and structured output. |
| Anthropic | `claude-sonnet-4-6` | Strong reasoning and form-heavy workflows. |
| OpenRouter | `openai/gpt-4o` | Single key for routed models; live discovery supported. |
| LM Studio | Live local model list | No API key; reads `/v1/models` from a local LM Studio server. |
| Custom | User supplied model | Any compatible chat completions endpoint. |

The extension includes 30 fallback model entries and live model discovery for supported hosted providers. Pricing and model availability change frequently, so use the provider dashboard as the source of truth for billing.

### Provider Configuration Notes

- xAI, Gemini, OpenAI, Anthropic, and OpenRouter use API keys saved in Chrome storage.
- LM Studio requires the local server to be enabled and reachable from Chrome.
- Custom endpoints should point to a chat completions-compatible URL.
- The saved model is preserved even when it is not in the bundled fallback list, so newly discovered models are not silently overwritten after a service worker restart.
- If discovery fails, the options page falls back to bundled models and shows the discovery status inline.

Provider-specific prompt formatting lives in the AI layer, but the execution loop is intentionally shared. That keeps action planning, tool validation, transcript storage, cost tracking, and error handling consistent across models.

### Model Discovery And Fallbacks

Model discovery queries provider model endpoints where available, filters non-text models, normalizes the list, and caches successful results. If a provider is offline, the key is missing, or discovery fails, FSB keeps the UI usable with bundled fallback models.

The fallback table currently includes:

- 6 xAI models
- 5 Gemini models
- 4 OpenAI models
- 9 Anthropic models
- 6 OpenRouter presets
- live-only LM Studio models

Custom providers are intentionally open-ended. The model name and endpoint come from user settings, and the universal provider handles OpenAI-compatible request/response behavior.

---

## Site Intelligence And Memory

FSB ships site guides for 17 categories, including ecommerce, finance, social, travel, coding, email, career, gaming, productivity, media, design, news, utilities, sports, reference, music, and games. Guides provide selectors, navigation patterns, workflow hints, and known site quirks.

Long term memory records:

- **Episodic**: what happened in a specific session.
- **Semantic**: facts learned about a domain or UI.
- **Procedural**: repeatable workflows and selectors that worked.

Memory operations are tracked separately from normal automation costs. The options dashboard exposes usage charts, memory detail panels, logs, and export controls.

### Guide Categories

| Category | Examples |
|----------|----------|
| Ecommerce | Amazon, eBay, Walmart, Best Buy, Target |
| Finance | Yahoo Finance, TradingView, Google Finance, Coinbase |
| Social | YouTube, Reddit, LinkedIn, Instagram, TikTok |
| Travel | Booking, Kayak, Google Travel, Airbnb, airlines |
| Coding | GitHub, Stack Overflow, LeetCode, Codeforces |
| Email and productivity | Gmail, Outlook, Google Workspace, Notion, Jira, Trello |
| Career | Workday, Greenhouse, Lever, major employer job portals |
| Media and design | Video players, voice recorders, Photopea, Miro, Excalidraw |
| Edge cases | CAPTCHA-like sliders, file upload, cookie opt-out, buried login links |

Site guides are helpers, not hard-coded scripts. FSB still reads the current DOM each turn and uses guides as context for better selectors and fewer repeated mistakes.

### Memory Lifecycle

After a task, FSB can extract memories from the session transcript and action history. Memories are scored, tagged, consolidated, and later retrieved by domain, task type, recency, and keyword relevance. This lets FSB reuse what it learned without stuffing every previous session into every prompt.

Memory and site maps are especially useful for:

- repeated workflows on the same domain
- pages with custom controls or unstable selectors
- identifying successful login, search, checkout, or form-fill patterns
- avoiding known bad selectors or repeated failed actions
- visualizing learned site structure from the options dashboard

---

## Security And Safety

- API keys are encrypted with AES-GCM and stored in Chrome storage.
- Logins and cards resolve from FSB's built-in vault inside the extension; its tools never return passwords, one-time codes, PINs, card numbers, or security codes to MCP clients or the model. FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself, until the tab closes or the vault is reset; a security code or short PIN is hidden where it stands alone (a whole value, in quotes, or a JSON value), not where a script writes it into longer text. Page recordings for video playback hide those values by the same rule where a field, an attribute or a piece of text holds one; a value a page shows spread over several elements, such as a card preview with one element per group of four digits, and a short code a snapshot holds as an element's text, are stored as the page shows them. While FSB asks the user something on a tab, tools that could click, type, or take a screenshot there are refused. The page and its scripts can still read what is typed into it, a value the user or an agent edits after the fill (deleting one character with `press_key`, say) is no longer found, a script could transform a value before returning it, and a page could draw a value where FSB does not look, such as an image or a canvas; screenshots dot a value only on pages of the origin it was filled on.
- Rendered chat output is sanitized with DOMPurify.
- Automation is scoped to the active session tab where possible.
- Logs can be reviewed or disabled for sensitive use cases.

Use separate API keys for development and production, rotate keys regularly, respect website terms of service, and supervise automation on anything account, finance, shopping, or data-entry related.

### Current Boundaries

- FSB does not bypass browser restrictions on internal pages.
- CAPTCHA solving support is a framework and optional service integration, not a guarantee.
- The extension can interact with the active page, tabs, and debugger-backed coordinate tools because those permissions are declared in the MV3 manifest.
- `upload_file` requires an absolute local path, blocks known sensitive path patterns, and records audit metadata without persisting the disk path.
- Capability invokes allow every non-denied origin under Auto and run through denylist, mutation, signature, and audit gates. Only verified T1/T1b capabilities execute directly; guarded or catalog-tail capabilities return typed pending/fallback responses. Sensitive origins are flagged for review; network-capture discovery on sensitive origins still requires extra confirmation.
- Logins and cards come only from the FSB vault on this device, unlocked with the user's PIN once per browser session. Every card fill waits for the user's approval in FSB's own prompt, on the page or in the side panel, and FSB never submits a payment.
- Automation should be treated like a fast assistant operating your browser, not like an unattended production worker.

### Data Handling

Provider calls receive the page/task context needed to complete the requested automation. That can include visible page text, form labels, selectors, and user-supplied task instructions. Avoid running automation on sensitive pages unless you are comfortable sending that task context to the selected model provider.

When autopilot lists saved cards, each card's title, brand, last 4 digits, cardholder name, and expiry go to the model provider too, so it can pick one; the card number and security code never do. Autopilot's own sign-in passes nothing from the vault to the model, though the page it reads afterwards can show the username that was filled.

FSB does not require a hosted FSB account for local extension use. The showcase backend is separate from normal local extension operation.

---

## Development

Install root dependencies when running validation or tests:

```bash
npm install
npm --prefix mcp install
npm --prefix showcase/angular install
```

Common checks:

```bash
npm run validate:extension
npm test
npm run test:mcp-smoke
npm --prefix showcase/angular run build
```

The CI workflow runs these checks in separate jobs:

- extension validation and Node tests
- MCP TypeScript build and smoke tests
- Angular showcase build

Other useful commands:

```bash
npm run showcase:serve
npm run showcase:smoke
npm --prefix mcp run build
npm --prefix mcp run dev
```

Debugging:

- Inspect the service worker from `chrome://extensions/`.
- Check the browser console on the active tab for content script logs.
- Use the options page log viewer for session and action history.
- For MCP issues, run `npm run test:mcp-smoke`, then `npx -y fsb-mcp-server@latest doctor`, then `npx -y fsb-mcp-server@latest status --watch`.

### Change Guidelines

- Keep behavior-specific docs close to the package that owns the behavior.
- Update the root README only for public setup, architecture, or feature changes.
- Update `mcp/README.md` when tool names, counts, transports, diagnostics, or installer platforms change.
- Update `extension/README.md` when manifest entry points, extension loading, packaging, or validation changes.
- Update `showcase/README.md` when Angular, deploy, crawler, or site build behavior changes.
- Prefer tests for any shared contract between the extension and MCP server; stale docs are usually symptoms of missing contract checks.

### Release Sanity Checks

Before changing a release version, author its release entry in the owning changelog, then run `npm run version:set:extension -- X.Y.Z` or `npm run version:set:mcp -- X.Y.Z`. Release notes remain human-authored and the setters do not rewrite changelog history. Before cutting either release, run `npm run version:check` and verify:

- extension-owned metadata matches `extension/manifest.json`, while MCP-owned metadata matches `mcp/package.json`
- `extension-vX.Y.Z` and `mcp-vX.Y.Z` tags match their independently versioned artifacts
- README version badges and "what's new" sections match package metadata
- screenshots and logos resolve from tracked paths
- MCP README tool counts match the registered runtime surface
- showcase README matches Angular major version and build output path
- no retired background-agent behavior is advertised as active functionality

### Documentation Ownership

The root README should describe what a new user needs to understand before installing, testing, or choosing an integration path. Detailed package behavior belongs in the package README that owns it. This split keeps the public overview useful while still giving maintainers a clear place to update tool surfaces, extension entry points, or showcase deploy instructions.

---

## Acknowledgements

- **OpenTabs** inspired FSB's Native Capability Catalog (first-party API execution: turning authenticated browser sessions into reusable, signed, audited API capabilities). Thanks for the direction on this approach.
- **Graphify Labs / Graphify** informed the local graph design through a conceptual-only review of [Graphify](https://github.com/Graphify-Labs/graphify) at commit `abff1b1ca4052fcf9d955c5f6a034088723f4536`. The reviewed project is MIT licensed, with upstream copyright `Copyright 2026 Safi Shamsi`. Reviewed files: `LICENSE`, `docs/how-it-works.md`, `ARCHITECTURE.md`, `graphify/ids.py`, `graphify/validate.py`, and `graphify/cache.py`. Conceptual influences: bounded extraction, validate-before-build, evidence-bearing records/relations, fingerprints, and traversal. Integration status: no copied code; no runtime dependency. Copied-code inventory: empty (`[]`).
- **kdbxweb**, **hash-wasm**, and **@xmldom/xmldom** read and write the FSB vault's KeePass files. They are vendored in `extension/lib/` with their licenses in `extension/lib/licenses/`; kdbxweb bundles **fflate**, whose license is there too. **KeePassXC** is the reference the vault's import, export, and one-time codes are checked against, and its site matching follows KeePassXC's rules.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).

## Support And Contributing

- Report bugs and feature requests in [GitHub Issues](https://github.com/fullselfbrowsing/FSB/issues).
- Include the task prompt, target site, provider/model, logs, and reproduction steps where possible.
- Pull requests should update tests and docs when behavior, setup, or public interfaces change.

<div align="center">

**Made by [Lakshman Turlapati](https://github.com/lakshmanturlapati)**

*FSB Full Self Browsing: AI powered automation, accessible to everyone.*

</div>
