# FSB MCP Server

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/fullselfbrowsing/FSB/main/extension/assets/fsb_logo_dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/fullselfbrowsing/FSB/main/extension/assets/fsb_logo_light.png" />
  <img src="https://raw.githubusercontent.com/fullselfbrowsing/FSB/main/extension/assets/fsb_logo_light.png" alt="FSB: Full Self Browsing" width="200" />
</picture>

![FSB](https://img.shields.io/badge/FSB-Full_Self_Browsing-000000?style=for-the-badge)
[![npm](https://img.shields.io/npm/v/fsb-mcp-server?style=for-the-badge&color=0078D4)](https://www.npmjs.com/package/fsb-mcp-server)
![MCP](https://img.shields.io/badge/MCP-Server-00B4D8?style=for-the-badge)
![License](https://img.shields.io/badge/license-MIT-F5C518?style=for-the-badge)

**Control your browser from any MCP client.**

*Manual browser tools, capabilities, trigger watchers, visual sessions, autopilot, vault, and observability for the FSB Chrome Extension.*

[Quick Start](#quick-start) · [Trigger Watchers](#trigger-watchers) · [Tools](#tools-71-total) · [Diagnostics](#diagnostics) · [Architecture](#architecture)

</div>

---

## What It Is

`fsb-mcp-server` connects MCP clients such as Claude Desktop, Claude Code, Codex, Cursor, VS Code, Antigravity, Zed, Cline, Gemini CLI, Continue, and others to the FSB Chrome extension.

The server supports two operating styles:

- **Manual mode**: the MCP client chooses each step with tools such as `navigate`, `read_page`, `get_dom_snapshot`, `click`, `type_text`, `execute_js`, and `scroll`.
- **Autopilot mode**: the MCP client calls `run_task`, and FSB's built-in AI loop decides the browser steps.

It also supports trigger watchers, visible client-owned visual sessions, capability search/invoke, vault autofill tools, session logs, memory search, and diagnostic commands.

Use this package when you want your AI client to drive the browser directly while still using FSB's DOM analysis, selector handling, visual overlay, action verification, session logging, memory, and vault boundaries.

### What's New In v0.95.0

- `install --<client>`, `install --all`, and a bare `install` now register FSB's native messaging host in each browser that has FSB installed, or in Chrome when none does, so a separate `install --native-host` is no longer needed. A helper problem is printed as a warning without failing the client install, and `--dry-run` previews the step.
- `--no-native-host` writes only the client config and pauses the automatic refresh until a later `install` without the flag.
- When an MCP client starts the server, a detached process refreshes an already registered helper that is older than the package. It never registers a helper from nothing, and `FSB_NATIVE_HOST_AUTO=0` turns it off.
- A refresh publishes the new helper beside the old one and swaps them only after the local agent service has stopped while idle. It holds the native host's wake lock throughout, so the browser cannot start the old copy in between.
- The long-lived local agent service owns hub port 7225. A stdio server joins it as a relay, or hands the port over once nothing is in flight.
- Uninstalling FSB from its last client removes a helper that `install` set up, unless the extension has run a delegated agent through it. After `uninstall --all` or `uninstall --native-host`, the helper stays off until the next `install`.
- One helper can serve several browsers, and `uninstall --native-host --browser <name>` removes only that browser's registration.
- `fill_credential` and `use_payment_method` send `vaultProtocol: 2` and wait up to 260 seconds, so FSB extension 0.9.99 can ask the user on the page for the vault PIN, a typed login, or a card approval. `payment_method_id` is now optional: without it the user chooses the card in FSB's prompt. The vault is built into the extension, and this server stores nothing. See [The FSB vault for logins and cards](#the-fsb-vault-for-logins-and-cards).
- A new `settings` tool reads and changes the FSB Control Panel's settings in one call each, with API keys and endpoints read-only and six safety switches that move one way only. See [Settings](#settings-1).
- One server reaches every browser the extension is running in: each Chrome profile, other Chromium browsers, and Safari. A new `list_browsers` tool lists them by browser and profile name, and `open_tab`, `list_tabs`, and `run_task` take an optional `browser` argument, so several agents can work in different profiles at once. See [Several Browsers And Profiles On One Server](#several-browsers-and-profiles-on-one-server).
- **Compatibility:** `fsb-mcp-server` 0.95.0 requires FSB extension 0.9.99 or newer for `mcp:task-status`. Upgrade the extension and restart the MCP host together.

### What's New In v0.11.5

- `install --cline` writes `~/.cline/data/settings/cline_mcp_settings.json`, the settings file Cline's VS Code extension, JetBrains plugin, and CLI share. Earlier versions wrote a VS Code extension-storage file that current Cline ignores after its one-time import, so rerun the install if FSB never appeared in Cline.
- Cline entries set `timeout: 1800` (seconds) so long `run_task` calls are not cut off by Cline's fixed 60-second request timeout.
- Reinstalling keeps the `timeout`, `disabled`, and `autoApprove` settings Cline stores on the `fsb` entry.
- `start_visual_session`, `end_visual_session`, and `back` are no longer registered. Use `go_back` in place of `back`.
- When `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR`, or `CLINE_DIR` points at a directory that does not exist yet, `install --cline` reports it instead of editing the legacy settings file. Reinstalling no longer rewrites a Cline or Continue config whose keys only changed order.
- `install --antigravity` replaces `install --windsurf` and writes `~/.gemini/config/mcp_config.json`, falling back to `~/.gemini/antigravity/mcp_config.json` on older Antigravity releases. An empty config file is treated as an empty config.
- Action tools accept `Muse`, `Grok Bot`, and `Dots` as `client` labels and no longer accept `Windsurf`.
- Grok Build is verified against the `grok-acp-v1` integration contract instead of one exact version (see [Grok Build as the extension's AI provider](#grok-build-as-the-extensions-ai-provider)). Rerun the native-host installation after updating so the staged runtime gets the new checks.

### What's New In v0.11.2

- The FSB dark logo ships with the MCP package and is advertised as an embedded PNG server icon. Update the package and restart the MCP host to make it available to clients that render MCP icons.
- The MCP Registry uses the matching hosted dark logo. Rendering remains client-controlled.
- **0.11.2 compatibility:** `fsb-mcp-server` 0.11.2 requires FSB extension 0.9.92 or newer for `mcp:task-status`. Upgrade the extension and restart the MCP host together.

### What's New In v0.11.1

This patch accompanies the bridge reliability and editing fixes in FSB extension 0.9.92. Full details live in `CHANGELOG.md`.

- Stale extension sockets are reaped so bridge connections can recover across service-worker restarts.
- The server shuts down when its MCP host closes the stdio pipe instead of leaving an orphaned bridge owner.
- Bounded lifecycle diagnostics explain attachment failures, pairing mismatches, revocations, and shutdown causes through `doctor`, `status`, and health responses.
- Action routing distinguishes undelivered requests from uncertain mutations and avoids repeating an action whose outcome is unknown.
- Local HTTP runtime references support both numeric IPv4 and IPv6 loopback endpoints while preserving loopback-only access.
- **0.11.1 compatibility:** `fsb-mcp-server` 0.11.1 requires FSB extension 0.9.92 or newer for `mcp:task-status`. Upgrade the extension and restart the MCP host together.

### What's New In v0.11.0

This is the terminal task-outcome handoff release. Full details live in `CHANGELOG.md`.

- `complete_task`, `partial_task`, and `fail_task` are now callable MCP tools rather than shared-registry schemas without a server bridge route.
- The new `mcp:task-status` bridge message preserves agent ownership context and optional `tab_id` while handing a client-authored terminal summary to the extension's local MCP task memory.
- Terminal outcome calls serialize behind pending browser mutations, so the summary cannot overtake the final action it describes.
- A confirmed `fail_task` response remains `success:false` as task data but is returned as a normal MCP tool acknowledgement rather than a transport error.
- **0.11.0 compatibility:** `fsb-mcp-server` 0.11.0 requires FSB extension 0.9.91 or newer for `mcp:task-status`.

### What's New In v0.10.0

This is the trigger watchers release. Full details live in `CHANGELOG.md`.

- New MCP tools: `trigger`, `stop_trigger`, `get_trigger_status`, and `list_triggers`.
- `trigger` watches one selector and condition in the caller's owned tab. It defaults to blocking mode with 30s progress heartbeats, a 120s timeout, and a 240s safety auto-detach ceiling.
- `detached:true` returns immediately with a `trigger_id`; callers can poll with `get_trigger_status`, list with `list_triggers`, or cancel with `stop_trigger`.
- Watch modes: `live-observe` uses in-page mutation observation without reload; `refresh-poll` reloads the owned tab in the background and coalesces same-tab due watches into one reload.
- `rearm_on_fire:true` keeps a watch armed after fire, with hysteresis for numeric conditions. Default behavior remains fire once.
- Trigger output is notify-only to the caller. FSB does not send desktop/browser/email/SMS/Slack push notifications and does not run auto-act workflows.

### What's New In v0.8.0

This is the FSB v0.9.60 milestone release. The headline change is the new multi-agent tab concurrency contract; full details live in `CHANGELOG.md`.

- Multi-agent tab concurrency: per-session/task `agent_id` is FSB-issued (`crypto.randomUUID()`); MCP callers do not supply it.
- Tab-ownership enforcement on every MCP tool dispatch. Cross-agent calls reject with `TAB_NOT_OWNED`. Incognito tabs reject with `TAB_INCOGNITO_NOT_SUPPORTED`. Cross-window tabs reject with `TAB_OUT_OF_SCOPE`.
- Configurable concurrency cap (default 8, range 1-64) persisted in `chrome.storage.local`. The (N+1)th claim rejects with `AGENT_CAP_REACHED { cap, active }`.
- Per-bindTab `ownership_token` (fresh `crypto.randomUUID()` per binding) prevents tab-ID-reuse exploitation when Chrome recycles a closed tab's ID.
- Forced-new-tab pooling via `chrome.tabs.onCreated + openerTabId`: opening a forced-new tab does not consume a cap slot.
- Lock release on task or session end, MCP client disconnect (after a 10s reconnect grace keyed by `connection_id`), or user closing the tab. There is no idle timeout.
- Service-worker eviction recovery: agent registry mirrors to `chrome.storage.session` write-through; on SW wake, `hydrate()` reconciles persisted records against `chrome.tabs.query()` and reaps ghost records.
- New `back` MCP tool: ownership-gated, single-step browser-history back. Returns one of five typed status codes: `ok`, `no_history`, `cross_origin`, `bf_cache`, `fragment_only`.
- `run_task` now returns when the underlying automation actually completes (Phase 236 reborn). The 300s ceiling has been raised to a 600s safety net at both the server and the bridge.
- 30s heartbeat ticks emitted via `notifications/progress` with rich fields under `params._meta` (`alive`, `step`, `elapsed_ms`, `current_url`, `ai_cycles`, `last_action`). MCP host clients no longer hit per-tool timeouts on long automations.
- Task lifecycle persisted in `chrome.storage.session` keyed by `task_id`. On SW eviction the server emits a `partial_outcome` with `disposition: 'sw_evicted'` if the bridge cannot recover.
- Background-tab execution: most tools no longer steal focus. Only tools that genuinely require focus opt in via the per-tool `_forceForeground` flag in `tool-definitions.js`. Today only `switch_tab` opts in.
- UI: page overlay badge appends a short `agent_id` suffix; sidepanel and popup show a read-only "owned by Agent X" chip on owned tabs.
- Dependencies: `@modelcontextprotocol/sdk` `^1.27.1` -> `^1.29.0`. Zod stays on `^3.x`.

### What's New In v0.7.4

- Bridge lifecycle reconnect across service worker wakes.
- Hub/relay coordination for multiple MCP server instances.
- Route-aware tool dispatch and centralized parameter mapping.
- Layered diagnostics through `doctor` and `status --watch`.
- Persistent visual session glow across content script reinjection.
- Secure vault tools that avoid sending raw secrets over the bridge.
- One-command installer coverage for 21 platforms.

Background-agent MCP tools were retired with the extension's background-agent sunset. The last tool left in that module, `back`, duplicated `go_back` and has been removed.

---

## Supported Clients

The installer knows about 21 platform targets. Some are file-based, some delegate to a native CLI, and some print manual instructions when the host does not expose a safe config file.

Common file or CLI targets:

| Flag | Client |
|------|--------|
| `--claude-desktop` | Claude Desktop |
| `--claude-code` | Claude Code |
| `--cursor` | Cursor |
| `--vscode` | VS Code |
| `--antigravity` | Antigravity |
| `--cline` | Cline (VS Code, JetBrains, CLI) |
| `--zed` | Zed |
| `--codex` | Codex CLI / Codex IDE |
| `--gemini` | Gemini CLI |
| `--continue` | Continue |
| `--roo-code` | Roo Code |
| `--kilo-code` | Kilo Code |
| `--goose` | Goose |
| `--amazon-q` | Amazon Q |
| `--amp` | Amp |
| `--boltai` | BoltAI |
| `--opencode` | OpenCode |

Instruction-only or UI-driven targets include JetBrains, ChatGPT, Claude.ai, and Warp. Run `install --list` to see the current registry, config paths, and detection status on your machine.

### OpenClaw

The canonical OpenClaw onboarding path is the FSB skill at `skills/FSB Skill/` in the repo root. Loading the skill into a fresh OpenClaw runs the doctor flow, prints the canonical OpenClaw stdio config block for the user to paste into OpenClaw's MCP config, and offers confirmation-based install for any other MCP hosts detected on the same machine. The bare `--openclaw` install flag in this CLI stays manual / unsupported because OpenClaw's MCP config schema is still unstable across builds; the skill prints and the user pastes, never auto-writes the OpenClaw config.

To build a reproducible publish artifact for ClawHub, run `npm run package:skill` from the repo root. It zips `skills/FSB Skill/` into `dist/skill/FSB-Skill-<version>.zip` (version stamped from `SKILL.md` frontmatter). Publishing is user-gated: `clawhub login` and then `clawhub publish "skills/FSB Skill"`. See `.planning/v0.9.61-CLAWHUB-PUBLISH-QA.md` for the pre-publish QA checklist.

### Installer Behavior

The installer writes the smallest config entry needed for the selected platform:

```text
command: npx
args: -y fsb-mcp-server@latest
```

For file-based targets, existing config files are parsed, updated, and serialized back in the platform's expected format: JSON, JSONC, TOML, or YAML. Cline entries also set `timeout: 1800`, and reinstalling keeps the `timeout`, `disabled`, and `autoApprove` settings Cline stores on the entry. For Claude Code, the installer delegates to the `claude mcp add --scope user` CLI command. For instruction-only targets, it prints steps instead of guessing at a private config path.

Use `--dry-run` before `--all` when you want to see planned writes without changing files.

---

## Prerequisites

- Node.js 18+
- Chromium 116+ in a supported stable desktop browser: Chrome, Edge, Brave, or Chromium
- FSB extension installed and active in that browser
- A normal webpage open in the selected browser for page-reading and interaction tools

Chrome internal pages such as `chrome://extensions` cannot be controlled by content scripts. Use `list_tabs`, `navigate`, or `open_tab` to move back to a normal page.

---

## Quick Start

FSB uses two local endpoints:

| Endpoint | Purpose |
|----------|---------|
| `ws://localhost:7225` | Extension bridge. The browser extension connects here. |
| `http://127.0.0.1:7226/mcp` | Optional Streamable HTTP MCP endpoint for clients that support it. |

The extension pairing contract did not change in `0.7.4`. Streamable HTTP is an additional client entrypoint; the extension still talks to the local WebSocket bridge.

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

Useful installer commands:

```bash
npx -y fsb-mcp-server@latest install --list
npx -y fsb-mcp-server@latest install --all --dry-run
npx -y fsb-mcp-server@latest uninstall --cursor
```

`install --list` shows all supported platform flags and whether the target config was detected.

Installing into a client also sets up FSB's local helper, described in [Native Messaging Host](#native-messaging-host) below. Add `--no-native-host` to write only the client config.

### Native Messaging Host

The native messaging host, `io.github.fullselfbrowsing.fsb_native_host`, is FSB's local helper. It lets the extension start the local agent service that delegated Claude Code and Grok Build runs use. The extension cannot install it. The helper's files live in `~/.fsb/native-host` on macOS and Linux and in `%LOCALAPPDATA%\FSB\NativeMessagingHost` on Windows.

**`install` sets it up.** `install --<client>`, `install --all`, and a bare `install` with no client flag set up the helper after the client configs are written. A bare `install` then prints the usage.

- The helper is registered in each supported browser (Chrome, Edge, Brave, Chromium) whose user profile has FSB installed, or in Chrome when FSB is found in none of them.
- Each registration names one permitted extension origin: the published Chrome Web Store ID unless you pass `--extension-id`.
- A helper that is already current is left alone, so running `install` again reports it as already installed.
- A helper problem never fails the client install. It is printed as a warning, and `doctor` reports it. A step that only had to wait, for example while a delegated run was active, is retried by the next server start or by running the same install command again; anything else is repaired with `install --native-host`.
- `--dry-run` previews the helper step together with the config writes.
- `--no-native-host` skips the helper and stops the automatic refresh described below. A later `install` without the flag turns both back on.

**FSB's server keeps it current.** When an MCP client starts a published `fsb-mcp-server`, for example through `npx -y fsb-mcp-server@latest`, the server checks the helper in a detached background process that writes nothing to the client's stdio.

- It refreshes a registered helper that is older than the running package, or whose pinned Node.js no longer exists, and keeps the extension ID that helper was registered with.
- The local agent service is stopped only while it is idle, and it starts from the refreshed copy the next time it is needed. A service from an earlier version cannot report that it is idle, so it is stopped only when it has no open MCP session, no running tool call and no child process, such as a delegated agent. On Windows that stop ends the process at once.
- It never registers a helper you have not installed. After `--no-native-host`, `uninstall --native-host`, or `uninstall --all`, it does nothing until you next run `install`.
- A helper it cannot verify as its own is never changed, and `doctor` reports it.
- A server started from a source checkout never touches the installed helper.
- Set `FSB_NATIVE_HOST_AUTO=0` in the client's MCP server environment to turn the check off.

**`uninstall` removes it when nothing needs it.** `uninstall --<client>` also removes the helper when all of these hold:

- the helper was set up by `install` rather than `install --native-host`;
- no other FSB client config can be found;
- the browser extension has never run a delegated agent, such as Claude Code or Grok Build, through it. The local agent service records every delegated run in `~/.fsb/agent-runtime/delegation-events.jsonl`; a connection test or sign-in is not a run.

Otherwise the helper stays, and the command prints why along with the `uninstall --native-host` command that removes it anyway. A client config that cannot be read counts as still using FSB, and clients that only print setup instructions cannot be checked. `uninstall --all` removes every client entry, stops the automatic refresh, and removes the helper when it was set up by `install` and the extension has not run a delegated agent through it. Removing FSB in a client's own settings, or by editing its config by hand, is invisible to FSB, so the helper stays until you remove it.

`uninstall --native-host` removes the helper however it was installed, including one installed by an earlier version, and stops the automatic refresh until you next run `install`.

**`install --native-host` installs and repairs it explicitly.** Without `--browser` it uses Chrome, so existing commands and Chrome registrations continue to work. Without `--browser`, `uninstall --native-host` removes every registration along with the helper's files:

```bash
npx -y fsb-mcp-server@latest install --native-host
npx -y fsb-mcp-server@latest uninstall --native-host
```

Select another supported browser with `--browser`:

```bash
npx -y fsb-mcp-server@latest install --native-host --browser chrome
npx -y fsb-mcp-server@latest install --native-host --browser edge --extension-id <extension-id>
npx -y fsb-mcp-server@latest install --native-host --browser brave --extension-id <extension-id>
npx -y fsb-mcp-server@latest install --native-host --browser chromium --extension-id <extension-id>
npx -y fsb-mcp-server@latest uninstall --native-host --browser edge
```

Extension IDs are browser-installation-specific. Omitted `--extension-id` uses the published Chrome Web Store ID, `badgafnfchcihdfnjneklogedcdkmjfk`. For Edge, Brave, Chromium, or an unpacked build, copy the 32-character lowercase ID shown on that browser's extensions page and pass it with `--extension-id`.

A helper serves one extension ID. When `install` set it up for the Web Store ID and no browser profile has the Web Store build, for example while only an unpacked build is installed, `install --native-host --extension-id <extension-id>` replaces it with one for that ID. A helper `install` set up for any other ID is kept, because an unpacked build cannot be detected and may still use it. That helper, one you installed with `install --native-host`, one an installed extension still uses, and one newer than the running package are refused instead; remove it with `uninstall --native-host` first. If a replacement stops after removing the old helper, or some of its registrations, it says the helper was only partly replaced; run the same command again to finish.

`--browser` selects one browser's user-scoped native-messaging registration. One helper can be registered in several browsers with the same extension ID. `uninstall --native-host --browser <name>` removes only that browser's registration, and the helper's files go with its last registration. To add a browser where you have since installed FSB, run `install` again.

### The FSB vault for logins and cards

`fill_credential`, `use_payment_method`, and their list tools use the FSB vault, the password vault built into the FSB extension: a KeePass (KDBX 4) database on the user's device, compatible with KeePassXC through `.kdbx` import and export. This server stores nothing, needs no setup, and adds no dependency for it. It relays each call to the extension, which resolves the login or card for the tab's own site and types the values into the page itself. Tool results carry metadata only.

- **Plug and play.** No vault has to exist first. With none, the list tools return empty lists, and `fill_credential` lets the user type a login on the page; saving it there creates the vault, with a PIN the user chooses in the same place. Users can also add logins and cards, or import a KeePassXC database, on the extension's **Vault** page.
- **The PIN, asked on the page.** The vault unlocks with a PIN once per browser session and stays unlocked until the browser closes, FSB is updated or reloaded, or the user presses **Lock**. When it is locked, `fill_credential` and `use_payment_method` ask for the PIN in FSB's credential sheet: an extension frame on the page that the page's scripts cannot read. `list_credentials` and `list_payment_methods` never ask; they fail with `vault_locked`, and the advice points the agent at the fill tools.
- **The sheet's steps.** Unlock asks for the PIN; on an install upgraded from FSB 0.9.95, the PIN from the old vault also brings its entries over. Type lets the user type a login when nothing is saved for the site; FSB fills it and saves it while **Save to FSB vault** stays on. Create asks for a new PIN when that save is the first. Card asks the user to approve a card fill. Each step waits up to 2 minutes and a whole ask ends within about 4 minutes, inside this server's 260-second wait. While the sheet is open on a tab, tools that could click, type, or take a screenshot there fail with `vault_sheet_open`, so an agent can neither answer the sheet nor see it.
- **FSB approves every card fill.** `use_payment_method` shows the merchant and the card (title, brand, last 4, expiry) in the sheet and fills nothing until the user presses Fill card, which accepts no click for its first 700 ms. Without `payment_method_id`, the user chooses the card there. Saved cards work only while **Enable Saved Payment Methods** is on (`payments_disabled` otherwise; it turns on with the first card saved), fill only `https` pages, and fill only while the tab stays on the site it was on. FSB never submits the payment.
- **Site rules.** The site always comes from the tab's URL, never from a parameter. A login fills on the host it was saved for, on the same port, and on that host's subdomains unless it is limited to the exact host, which is the default for logins saved in FSB; a login saved for `https://` never fills an `http://` page (`credential_needs_https`). Entries in a KeePassXC Recycle Bin, entries hidden from browser extensions in KeePassXC, and groups the user turned off for agents are never listed or filled. When several logins match, `fill_credential` fails with candidates (id, title, username, group); pass one as `credential_id`.
- **After a fill.** FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself, until the tab closes or the vault is reset; the page and its scripts can still read what is typed into it, and a script could transform a value before returning it. A password, one-time code, card number, or security code FSB filled reads as `[hidden]` in tool results (snapshots, `read_page`, `get_text`, `get_attribute`, `execute_js`, the `change_report` action tools return, `run_task` output, session replays, and `get_logs`), whichever field holds it by then, a field the page's Show password button swapped in or a copy the page made included. A value of 6 characters or more is also found inside longer text, card numbers written with spaces or hyphens included. A shorter one, such as a security code or a short PIN, is hidden where it stands alone (a whole value, in quotes, or a JSON value), not where a script writes it into longer text (`cvc: 737` in an `execute_js` result), so prices and quantities stay readable. Before each `capture_screenshot` of a page on the origin a value was filled on, fields and page text holding it (a card preview beside the fields, for example) are drawn as dots and put back exactly as they were right after; FSB sends a filled value only into pages of that origin, and a page FSB cannot reach to do that gets no screenshot. `set_attribute` will not change the `type`, `style`, or `value` attribute of a field holding one (`vault_field_protected`), and `select_text_range` returns `[hidden]` as its selection when the element it selected in shows one, whatever piece the offsets pick. FSB keeps these values only in memory, until the tab closes or the vault is reset, whether or not the page still shows them, so a value a page takes away and shows again (Back to a checkout, a step that redraws the card fields, a field that shows the last four until it is focused) stays hidden. Not covered: a filled value the user or an agent edited (an agent's own `press_key` or `type_text` that deletes or adds a character leaves the rest readable), a code split over one-digit boxes, a short value a script writes into longer text, a value a script changed before returning it, a value the page draws where FSB does not look, such as an image or a canvas, and, in screenshots, a value shown on a page of another origin than the one it was filled on.
- **What results carry.** Logins: `id`, `title`, `domain`, `domains`, `username`, `hasOneTimeCode`, and `group`. Cards: `id`, `title`, `cardBrand`, `last4`, `cardholderName`, `expiryMonth`, and `expiryYearLast2`. A fill reports which fields it filled and, when the user typed the login, `by: "you"` and whether it was `saved`. A one-time code is computed inside the extension at fill time; call `fill_credential` again on a two-factor code page. No result carries a password, one-time code, PIN, card number, or security code. Every vault error keeps its code and gets its own advice, which ends: "Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text."

**Protocol and older versions.** This server sends `vaultProtocol: 2` with `fill_credential` and `use_payment_method` to tell the extension it waits long enough for the sheet. `fsb-mcp-server` 0.11.5 sends no `vaultProtocol` and stops waiting for a fill after 15 seconds, so FSB extension 0.9.99 opens no sheet for such a request. A login answers at once: a locked vault fails with `vault_locked`, and a site with nothing saved fails with `credential_not_found`. A card fill needs `payment_method_id` and waits, up to two minutes, for the user to approve it in FSB's side panel, which must be open. FSB extension 0.9.95 answers this server from its own PIN vault, asks nothing on the page, and needs `payment_method_id`; its plain-text errors are mapped to the same codes and advice.

### Grok Build as the extension's AI provider

Choose **Settings → AI Provider → Harness Adapters → Grok Build**, then use **Connect SuperGrok** to sign in to FSB's private OAuth profile. This lets the extension delegate browser tasks to the local Grok CLI. Installing FSB into an MCP client is a separate setup direction.

FSB verifies the `grok-acp-v1` integration contract rather than requiring one exact Grok release. The checks cover ACP v1, HTTP MCP support, session cleanup, isolated configuration, and the required strict sandbox. New CLI versions, including new majors, can work automatically when those checks pass. A **Verified** badge means the installed CLI passed runtime checks; it does not claim that every future upstream behavior has been fixture-tested.

The private profile stays under `~/.fsb/agent-providers/grok/`. Upgrading the integration preserves its OAuth credentials and owned-session journal. Your normal Grok profile is separate. Connection/status checks do not send model prompts or initiate browser sign-in.

If the CLI refuses its strict sandbox, FSB reports `sandbox_unavailable` rather than a version error. For example, a Docker socket symlink can prevent Grok from constructing its sandbox. Resolve the reported environment problem before retrying; FSB does not switch to a weaker sandbox automatically.

The native helper stages its own copy of the package. Updating the extension or a source checkout does not update it. When an MCP client next starts a newer published `fsb-mcp-server`, the server refreshes that copy in the background, as described under [Native Messaging Host](#native-messaging-host). To refresh it by hand, rerun `install --native-host` with the same browser and extension ID, then retry the connection test. Before publication, `@latest` still installs the previously published runtime.

Maintainers can build the MCP package and run `node scripts/check-grok-compatibility.mjs --binary /absolute/path/to/grok` from the repository root. It uses a disposable unauthenticated profile, prints a bounded JSON verdict, and makes no inference requests. The weekly/manual **Grok CLI compatibility** workflow runs the same check against the official stable CLI on macOS and Linux.

### Manual Setup

Claude Code:

```bash
claude mcp add --scope user fsb -- npx -y fsb-mcp-server@latest
```

Codex CLI / Codex IDE (`~/.codex/config.toml`):

```toml
[mcp_servers.fsb]
command = "npx"
args = ["-y", "fsb-mcp-server@latest"]
```

Claude Desktop, Cursor (`~/.cursor/mcp.json`), and most JSON-based clients:

```json
{
  "mcpServers": {
    "fsb": {
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"]
    }
  }
}
```

VS Code uses the `servers` root key and requires `type: "stdio"`:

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

Cline (`~/.cline/data/settings/cline_mcp_settings.json`) is shared by the Cline VS Code extension, JetBrains plugin, and CLI. The installer honors `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR`, and `CLINE_DIR` the way Cline does, and falls back to the VS Code extension-storage file used by older Cline builds only when no override is set and no shared settings directory exists. `timeout` is in seconds: Cline applies one fixed timeout per request, 60 seconds by default, which would cut off a long `run_task`.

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

After editing config files, restart or reload the host client if tools do not appear. Claude Code is usually active immediately after `claude mcp add`; Cursor, Claude Desktop, VS Code, and Antigravity often need a restart, refresh, or trust/start action in their MCP UI.

### Local Streamable HTTP

```bash
npx -y fsb-mcp-server@latest serve
```

Default endpoint:

```text
http://127.0.0.1:7226/mcp
```

Health check:

```text
http://127.0.0.1:7226/health
```

`serve` accepts loopback binds only (`127.0.0.1`, `localhost`, or `::1`). Local MCP clients must send a matching loopback `Host` and no `Origin` header; browser-origin requests are rejected, including health and preflight requests. If an HTTP client fails after a server restart, reconnect it to the printed local endpoint and create a new MCP session. `/health` reports bridge topology and the attached extension identity without requiring a session.

---

## Diagnostics

Start with diagnostics before reinstalling:

```bash
npx -y fsb-mcp-server@latest doctor
npx -y fsb-mcp-server@latest status
npx -y fsb-mcp-server@latest status --watch
npx -y fsb-mcp-server@latest wait-for-extension
```

Recommended release or host smoke flow:

```bash
npm run test:mcp-smoke
npx -y fsb-mcp-server@latest doctor
npx -y fsb-mcp-server@latest status --watch
```

With several browsers or profiles attached, `doctor` and `status` list each one by name, and `--browser <name>` chooses which one the detailed lines describe.

`doctor` reports the primary failing layer: package, bridge, authorization, extension, active tab, content script, or configuration. Only restart or reinstall the client when the reported layer points there.

`doctor` and `status` show the extension ID, extension version, persistent install instance ID, connection time, and normal-window count. The tab count comes from the diagnostic route. `NO_BROWSER_WINDOW` means the attached profile has no normal browser window; open one there. `ORIGIN_PIN_MISMATCH` means the bridge is pinned to a different extension ID; run `npx -y fsb-mcp-server@latest pair --reset` and pair again. The bridge serves one attached extension profile at a time and does not switch profiles automatically. MCP server and extension versions are released independently; compare their reported versions with each component's requirements.

The bridge also keeps its own journal at `~/.fsb/agent-runtime/bridge-events.jsonl`. Everything else the bridge prints goes to the stderr of whichever server won the race for port 7225, which is often a session that has since exited, so this file is usually the only surviving record of why a socket was refused, revoked, replaced, or dropped. Repeated identical events are coalesced into one line per minute carrying a `suppressed` count, so a retry loop stays legible instead of filling the file.

### Common Failure Modes

| Symptom | First check |
|---------|-------------|
| No tools in client | Confirm the client config and restart/reload the host. |
| Tools exist but all calls fail | Run `doctor` and confirm the extension is connected. |
| The extension will not attach, and reinstalling it does not help | The bridge pairing is bound to one extension id, and reinstalling as an unpacked build mints a new one, which deepens the mismatch. Check `bridge-events.jsonl` for `upgrade_rejected_origin_pin`, then run `npx -y fsb-mcp-server@latest pair --reset`. |
| A tool reports `sw_evicted` but the browser is clearly fine | Read the `disconnect_reason` alongside it. `extension_auth_revoked` means the pairing was rejected, not that the worker was evicted. |
| Page reads fail | Make sure the active tab is a normal webpage, not `chrome://`, `edge://`, or the web store. |
| Page reads return `PAGE_UNRESPONSIVE` | Use `navigate` or `close_tab` to recover the hung tab. Inspect the page before repeating an action whose result says `outcome: "unknown"` and `mayHaveExecuted: true`. |
| Clicks do nothing | Refresh DOM refs with `get_dom_snapshot`, then try `click_at` or `execute_js` where appropriate. |
| A task is stuck | Use `get_task_status`, then `stop_task` if it is still running. |
| Visual overlay remains | Send the last action with `is_final:true`, wait for the 60s idle auto-clear, or reload the tab. |

For local development, run `npm --prefix mcp run build` after TypeScript changes. The root `npm run test:mcp-smoke` command builds the MCP package before exercising lifecycle and tool smoke tests.

### Restricted Tabs

Chrome blocks content script injection on browser-internal pages and some privileged surfaces. When that happens, page-reading and interaction tools will report a restricted-tab recovery message instead of pretending the page is empty.

Safe recovery tools usually include:

- `list_tabs`
- `open_tab`
- `switch_tab`
- `navigate`
- `go_back`
- `go_forward`
- `refresh`

Move to a normal `http` or `https` page before calling DOM tools such as `read_page`, `get_dom_snapshot`, or `click`.

---

## Visual Session Lifecycle

> **v0.9.0 breaking change** -- The explicit `start_visual_session` and `end_visual_session` tools were REMOVED in v0.9.0. Action tools now require `visual_reason` + `client` fields; the visual session is created implicitly on the first action call, refreshed on a sliding 60-second window, and cleared by `is_final: true` (immediate) or 60 seconds of silence (auto-clear). The two names are no longer registered at all, so they do not appear in `tools/list`. See [CHANGELOG.md](./CHANGELOG.md#v0.9.0) for the migration recipe with concrete before/after code.

Use the implicit visual session when your MCP client controls the browser and you still want FSB's visible trusted overlay. The session is per-tab and per-agent; the v0.9.60 ownership gate (`TAB_NOT_OWNED`) fires before any session state is touched.

1. Call any action tool (`click`, `type_text`, `navigate`, ...) with the required field bundle: `visual_reason` (short human-readable string for the overlay) and `client` (allowlisted badge label such as `Codex`, `Claude`, `ChatGPT`, `Gemini`, `Cursor`, `Antigravity`, `OpenCode`, `OpenClaw`, `Grok`, `Perplexity`, `Cline`, `Muse`, `Grok Bot`, or `Dots`).
2. Drive the page with subsequent action tools. Each call re-arms the 60-second sliding window so the overlay stays alive as long as actions keep arriving.
3. On the LAST action of the task, set `is_final: true`. The overlay clears immediately after the action's `change_report` resolves -- no 60-second wait.

Example:

```text
navigate(url="https://example.com/cart", visual_reason="Complete checkout", client="Codex")
click(selector="text=Checkout", visual_reason="Complete checkout", client="Codex")
type_text(selector="#email", text="user@example.com", visual_reason="Complete checkout", client="Codex", is_final=true)
```

If the task ends without an explicit `is_final: true` signal, the overlay auto-clears after 60 seconds of no further carrying action calls. Read-only tools (`read_page`, `get_dom_snapshot`, `get_text`, ...) do NOT carry the field bundle and do NOT re-arm the sliding window -- reads stay silent by design.

A client that still calls `start_visual_session` or `end_visual_session` gets its MCP host's unknown-tool error. See `mcp/CHANGELOG.md` v0.9.0 for the full migration recipe and the typed-error catalogue (`VISUAL_FIELDS_REQUIRED`, `BADGE_NOT_ALLOWED`).

Use `run_task` only when the user explicitly wants FSB autopilot to decide and execute the steps -- autopilot manages its own overlay lifecycle internally and is NOT affected by the v0.9.0 implicit-contract change.

### Manual Tool Selection

For most browser work, start read-only and then choose the smallest mutating tool:

- Use `read_page` when text is enough.
- Use `get_dom_snapshot` when selectors, inputs, forms, buttons, and refs matter.
- Use `get_page_snapshot` when an agent needs a compact planning view.
- Use `get_site_guide` when a site has known workflow quirks or selectors.
- Use `execute_js` for robust DOM reads and simple DOM-triggered actions.
- Use native tools such as `type_text`, `press_key`, `click`, and `drag` when frameworks need real events.
- Use coordinate tools for canvas, maps, overlays, and controls that do not expose useful DOM selectors.

Manual mode keeps the external AI client in control. Autopilot mode delegates control to FSB's internal loop and is better for user requests that explicitly say to let FSB run the task.

### Queueing Model

Mutation tools are serialized through a task queue. This prevents overlapping browser actions when multiple clients or repeated calls arrive close together. Read-only tools can bypass the queue where safe, allowing status or page inspection while a longer mutation is running.

Longer-running tools have timeout overrides. For example, spreadsheet operations can take more time than a normal click because they may type many cells. Autopilot also has a longer timeout because it runs multiple turns inside the extension.

---

## Trigger Watchers

Trigger Watchers let an MCP caller watch one DOM element and condition while keeping the browser as the source of truth. They are useful for prices, availability text, counters, queue states, and other page values that should fire when a visible or extracted value changes.

| Tool | Purpose |
|------|---------|
| `trigger` | Arm one selector plus condition on the caller's owned tab. |
| `stop_trigger` | Cancel a watch and clear its lifecycle work. |
| `get_trigger_status` | Read one watch snapshot, including current status and last event. |
| `list_triggers` | List visible watches, defaulting to active and attention states. |

Use `live-observe` when the page updates in place and you do not want a reload. It uses an in-page observer plus pulse feedback. Use `refresh-poll` when the value only changes after reload; FSB reloads the owned tab in the background by tab id, waits for readiness, reads the selector, and evaluates the condition. Same-tab due refresh-poll watches share one reload per batch, while watches on other tabs reload independently.

`trigger` defaults to blocking mode. The MCP server pre-generates a `trigger_id`, emits 30s progress heartbeats while waiting, uses a 120s default timeout, and auto-detaches at a 240s safety ceiling. Pass `detached:true` to return immediately and poll later with `get_trigger_status` or `list_triggers`. Outcomes include `fired`, `timed_out`, `detached`, and typed errors.

Default trigger behavior is fire-once. Pass `rearm_on_fire:true` to keep the watch armed after a fire; numeric threshold and percent-change conditions use hysteresis so a rearmed trigger does not repeatedly fire on the same satisfied edge. Snapshots also clean up on timeout, TTL expiry, tab close, explicit stop, and owner release after reconnect grace.

Trigger Watchers are local and session-bound. Chrome and the FSB extension must stay open and connected; this is not server-side monitoring and it does not resume across browser restart. Results are notify-only to the MCP caller: FSB reports the event, and the caller decides whether to act. There is no desktop/browser/email/SMS/Slack push delivery and no auto-act-on-fire workflow engine.

Restricted pages such as `chrome://` surfaces cannot be watched by content scripts. Those cases report structured blocked-page attention (`TRIGGER_PAGE_BLOCKED`) instead of staging page text. A tab cannot have active `live-observe` and `refresh-poll` watches at the same time; the opposite-mode request returns `TRIGGER_TAB_WATCH_CONFLICT`. Same-mode co-location is allowed.

The extension enforces trigger concurrency with `fsbTriggerCap`, configurable in the control panel. Default is `8`, range is `1..64`. Active usage includes armed watches plus attention states such as `needs_attention` and `blocked`; terminal states such as `fired`, `timed_out`, and `stopped` do not count as active cap usage.

---

## Several Browsers And Profiles On One Server

One bridge on port 7225 holds every browser the extension is running in at the same time: each Chrome profile, other Chromium browsers that run the same extension (Edge, Brave, Arc), and Safari. Each one is an install, one extension in one profile, and has its own name such as `chrome-4187c196`. Agents choose between them, and several agents can work in different ones at once.

Before this, the hub kept a single extension. Whichever profile connected first held it and the others were refused, so an agent could land in a profile it did not expect.

### Seeing what is connected

`list_browsers` returns one entry per attached browser:

```json
{
  "browsers": [
    {
      "browser": "chrome-4187c196",
      "kind": "chrome",
      "browserName": "Chrome",
      "profileName": "Work",
      "profileDirectory": "Default",
      "extensionId": "badgafnfchcihdfnjneklogedcdkmjfk",
      "extensionVersion": "0.9.95",
      "windows": 1,
      "tabs": 12,
      "activeTab": { "title": "Inbox - Gmail", "url": "https://mail.google.com/mail/u/0/" },
      "connectedAt": "2026-11-24T21:21:21.395Z",
      "lastFocusedAt": null,
      "paired": false,
      "current": false,
      "default": true
    }
  ],
  "current": null,
  "default": "chrome-4187c196",
  "choice": true,
  "otherProfiles": [
    {
      "browserName": "Chrome",
      "profileName": "Personal",
      "profileDirectory": "Profile 2",
      "extensionId": "badgafnfchcihdfnjneklogedcdkmjfk",
      "state": "not_connected",
      "reason": "FSB is installed here but not connected. The profile may be closed, or FSB is turned off in it."
    }
  ]
}
```

- `browser` is the value that names the entry. It comes from an ID the extension makes once per profile and keeps, so it is the same after a reconnect, a browser restart, or a new hub, and can be written into a client's config.
- `kind` is `chrome` for every Chromium browser and `safari` for Safari. `browserName` says which browser it is: Chrome, Edge, Brave or Chromium.
- `profileName` is the name the browser shows for the profile in its profile menu, and `profileDirectory` is the profile's folder (`Default`, `Profile 2`), which tells apart two profiles with the same name. The three fields are there when the server can read them from the browser's own files on this machine (see [How profiles are named](#how-profiles-are-named)). Otherwise `activeTab`, `tabs`, and `windows` tell profiles apart.
- `current` is the browser this session is in. `default` is where a call that names no browser would go.
- `notConnected` lists any browser that is trying to attach and is being turned away, with the reason. A browser that stops trying drops off the list after two minutes. One refused for the pairing stays listed while that pairing stands.
- `otherProfiles` lists profiles that have FSB installed but are not connected. `state` is `not_connected`, or `different_build` when the profile holds another build of the extension than the one connected, which cannot attach beside it. `reason` says it in words.

The call is read-only: it registers no agent anywhere and does not move the session. `status` and `doctor` print the same list, one `Browser <name>:` line each.

### How a call's browser is chosen

Each MCP session decides the browser for every call before it registers or sends anything. The first rule that applies decides:

1. The browser the call names. `open_tab`, `list_tabs`, and `run_task` take an optional `browser` argument: a `browser` value from `list_browsers`, or a kind (`"chrome"` or `"safari"`).
2. The browser the call's tab lives in, as far as the session has seen that tab.
3. The browser the session's last call used. Naming a browser once is therefore the switch.
4. `FSB_BROWSER` from the client's MCP config, which sets where a new session starts.
5. The default: a Chromium browser before Safari. Among those, the one focused most recently once each reports focus; until then, one with a window open before one without, then the one attached longest. Safari is the default only when no Chromium browser is attached, because the bridge cannot tell FSB in Safari from another Safari extension that claims focus. Name it (`"safari"`) or set `FSB_BROWSER` to work there. Reporting focus needs the extension release after 0.9.95.

A kind means the browser of that kind the session is already in, and otherwise the default among them. So `"chrome"` works as it did with one Chrome and never moves a session between profiles.

A decided browser that is not connected is an error. A call is never sent to a different browser than the one it belongs to.

An HTTP client, which shares one server with other sessions and has no environment of its own, can name its start browser in the endpoint URL instead: `http://127.0.0.1:7226/mcp?browser=chrome-4187c196`.

To keep one client in one profile without the agent choosing, set the variable in that client's config:

```json
{
  "mcpServers": {
    "fsb": {
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"],
      "env": { "FSB_BROWSER": "chrome-4187c196" }
    }
  }
}
```

### What an agent sees

- With one browser connected nothing changes.
- With more than one, every result carries `browser`, and `list_tabs` adds `browsers`: each connected browser, which one the listing came from, and which was focused last.
- A session keeps a separate agent identity, and separate tab ownership, in each browser it uses. Tab IDs are numbers that belong to one browser.
- `stop_task` and `get_task_status` go to the browser running the session's task, and `stop_trigger` and `get_trigger_status` to the browser the trigger was armed in, without moving the session there.
- A delegated agent run starts in the profile whose side panel started it, for every provider.

| Error | Meaning | What to do |
|-------|---------|------------|
| `BROWSER_NOT_CONNECTED` | The call belongs to a browser that is not attached. It was not sent anywhere else. | Retry when the browser is back, or call `list_browsers` and name a connected one on `open_tab` or `list_tabs`. |
| `AMBIGUOUS_TAB_BROWSER` | The tab ID was seen in more than one browser and the session is in neither. | Call `list_tabs` with `browser` set, then retry. |
| `BROWSER_CHOICE_UNAVAILABLE` | The bridge on this machine is run by an `fsb-mcp-server` from before this feature. It serves one Chromium browser. | Restart the MCP clients on the current version so a current server runs the bridge. |

### How a browser is told apart

- Two profiles of one extension connect with the same `Origin`, so the hub waits for each socket's first state frame, which carries the install ID. Every extension since 0.9.92 sends it as soon as it connects: 76 to 134 ms on a cold Chromium start, 327 ms with every CPU core busy.
- A socket that has not sent one after 4 seconds is attached as an older build, named after its extension ID (`chrome-legacy-badgafnf`). Such a build's profiles cannot be told apart, so only one of them attaches, as before. A current build that somehow misses the 4 seconds keeps that name until it reconnects.
- A second socket from an install that is already attached is refused unless it is paired, in which case it replaces the first. Another profile is another install and is never displaced.
- Every attached Chromium browser runs the same extension ID. A second ID (a development build beside the store build, or any other extension that opens the socket) is turned away while the first is attached, as it was when the hub held one extension. Without this, any extension in the browser could attach beside FSB and be handed the calls that name no browser. Safari's `Origin` is random, so one Safari install attaches at a time.
- A name stays with its install for the life of the server process and is never given to another.
- The hub holds at most 16 browsers.

### How profiles are named

No extension API gives a profile's name, so the server that answers `list_browsers` reads the browser's own files on this machine:

- the profile list in `<user data>/Local State`, where the browser keeps the names it shows in its profile menu. Only the names are read, never the account fields beside them;
- FSB's own storage folder in each profile, `Local Extension Settings/<extension ID>/`, to find the install ID the extension reported. The profile that holds it is the install's profile;
- for `otherProfiles`, whether a profile has an FSB storage or install folder (`Extensions/<extension ID>`), for the connected extension ID and the Web Store one.

Nothing is written and nothing is sent anywhere: the names go only to the agent that called `list_browsers`. Links are not followed and each storage file is read only if it is under 64 MB. A failure leaves the names out and never fails the call. A profile renamed in the browser shows its new name on the next call; an install that is not found is looked for again a minute later.

Chrome, Edge, Brave, and Chromium are covered, in their usual per-user folders on macOS, Windows, and Linux. Arc, Vivaldi, Safari, and snap or flatpak installs are listed without names. The server has to run on the same machine, as the same user, as the browser. Set `FSB_PROFILE_NAMES=0` in a client's MCP config to turn the lookup off.

### Pairing and versions

- With no pairing, every profile of the first extension ID to attach is admitted unpaired. With a pairing, only the paired extension attaches: every profile running it, and no other extension ID. Pairing closes any browser with another ID that was attached. `status`, `doctor`, and `list_browsers` show a browser that was turned away and why. Safari cannot be paired yet.
- Whichever server binds port 7225 first is the hub, and the hub decides what is possible. A client from before this feature that connects to a current hub is given one browser and keeps it. If that browser stays away for a minute, the client is given the one that is left.
- A current client behind an older hub sees one browser and `"choice": false`. `list_browsers` names that browser as a current hub would, so a session that was working in it carries on, and a session tied to a different profile is told so and is not moved.
- `status` and `doctor` list every attached browser. `--browser <name>` chooses which one their detailed lines describe.

## Multi-Agent Contract (v0.8.0)

Starting with `0.8.0`, FSB supports multiple concurrent MCP agents driving distinct tabs in the same Chrome profile. The contract is enforced inside the extension; MCP clients only need to know the rules.

### Agent identity

- `agent_id` is required but server-issued. The FSB extension mints it via `crypto.randomUUID()` and captures it through the `agent:register` bridge route on first tool dispatch. MCP clients do not pass `agent_id` themselves; if they try, the server ignores the supplied value and uses its own.
- `tab_id` is agent-scoped. Once an agent claims a tab, only that agent can address it. The mapping is per-bindTab and rebinding mints a fresh `ownership_token`, so a tab ID that Chrome later recycles cannot be hijacked by another agent.
- A `connection_id` is minted at every WebSocket `onopen` and reflected on `agent:register` responses. It is the correlation key for the 10s reconnect grace window.

### Concurrency cap

- The extension enforces a configurable cap on the number of concurrent agents. Default is `8`, range is `1-64`. The current value is persisted in `chrome.storage.local` under the key `fsbAgentCap` and exposed in `control_panel.html` (Advanced Settings) as the Agent Concurrency card.
- The (N+1)th agent claim rejects with the typed error `AGENT_CAP_REACHED { cap, active }`.
- Forced-new-tab pooling: a tab opened with `openerTabId` set to an existing agent's tab joins that agent's pool and does not consume an additional cap slot.

### Ownership enforcement

Every MCP tool dispatch passes through the gate in `extension/ws/mcp-tool-dispatcher.js`. Cross-boundary calls reject with typed errors:

| Error code | Condition |
|------------|-----------|
| `TAB_NOT_OWNED` | The calling agent does not own the target tab. |
| `TAB_INCOGNITO_NOT_SUPPORTED` | The target tab is in an incognito window. |
| `TAB_OUT_OF_SCOPE` | The target tab is in a window the calling agent has not bound. |

### Lock release

An agent's tab lock releases on any of:

- The driving task or visual session ends.
- The MCP client disconnects and does not reconnect within the 10s `RECONNECT_GRACE_MS` window keyed by `connection_id`.
- The user closes the tab (`chrome.tabs.onRemoved`).

There is no idle timeout. An idle agent keeps its tab indefinitely until one of the events above occurs.

### Resilience: heartbeat + persistence + sw_evicted recovery

- `run_task` emits a 30s heartbeat via `notifications/progress`. Each tick carries rich fields under `params._meta`: `alive`, `step`, `elapsed_ms`, `current_url`, `ai_cycles`, `last_action`. Long automations no longer trip per-tool timeouts in MCP host clients.
- Task lifecycle is persisted in `chrome.storage.session` keyed by `task_id`. On service-worker eviction during a long task, the bridge reconciles in-flight tasks on reconnect.
- If the bridge cannot recover after eviction, the server resolves `run_task` with a structured `partial_outcome` whose `disposition` is `'sw_evicted'`. The hint string is the literal `lifecycle event missing -- audit cleanup paths`.
- The agent registry mirrors to `chrome.storage.session` write-through; on SW wake, `hydrate()` reconciles persisted records against `chrome.tabs.query()` and reaps ghost records before servicing any request.

### Going back in history

Use `go_back` and `go_forward`. Both are ownership-gated, run on background tabs without stealing focus, and return the resulting URL. The separate `back` tool, which duplicated `go_back`, has been removed.

### Background-tab execution

Most tools execute on background tabs without stealing focus. Tools that genuinely require focus opt in via the per-tool `_forceForeground` flag in `extension/ai/tool-definitions.js`. As of `0.8.0`, only `switch_tab` opts in. The dispatcher gate lives in both `extension/ws/mcp-tool-dispatcher.js` (`handleSwitchTabRoute`) and `extension/ai/tool-executor.js` (`case 'switch_tab'`).

---

## Tools (71 Total)

### Autopilot (3)

| Tool | Purpose |
|------|---------|
| `run_task` | Let FSB's AI perform a natural language browser task end to end. |
| `stop_task` | Cancel the active automation task. |
| `get_task_status` | Check task progress, phase, and ETA. |

### Trigger Watchers (4)

| Tool | Purpose |
|------|---------|
| `trigger` | Arm a one-element watch with blocking or detached reporting. |
| `stop_trigger` | Stop an armed or attention-state trigger. |
| `get_trigger_status` | Read one trigger snapshot and latest event. |
| `list_triggers` | List visible triggers, defaulting to active and attention states. |

### Manual Browser Control (37)

| Group | Tools |
|-------|-------|
| Power | `execute_js` |
| Navigation | `navigate`, `search`, `go_back`, `go_forward`, `refresh` |
| Interaction | `click`, `type_text`, `press_enter`, `press_key`, `select_option`, `check_box`, `hover`, `right_click`, `double_click`, `select_text_range`, `drag_drop`, `drop_file`, `upload_file`, `focus`, `clear_input` |
| Scrolling | `scroll`, `scroll_to_top`, `scroll_to_bottom`, `scroll_to_element` |
| Tabs | `open_tab`, `switch_tab`, `close_tab` |
| Spreadsheets | `fill_sheet` |
| Coordinates and mutation | `click_at`, `click_and_hold`, `drag`, `drag_variable_speed`, `scroll_at`, `insert_text`, `double_click_at`, `set_attribute` |

Notes:

- `execute_js` is powerful but should still be verified with a read-only tool after it changes page state.
- `type_text` is preferred over setting `.value` manually for React, Angular, Vue, and similar controlled inputs.
- `select_option` only targets native `<select>` elements; use click patterns for custom dropdowns.
- `fill_sheet` can take longer than normal tools and uses a longer timeout.
- `upload_file(selector, file_path, tab_id?)` sets an absolute local disk path on a real `<input type="file">`, including inputs hidden behind styled dropzones. It uses a sensitive-path denylist and audit record; use `drop_file` for synthetic drag/drop cases or pure drag-only zones without a file input.

### Read Only (8)

| Tool | Purpose |
|------|---------|
| `read_page` | Read visible page text. |
| `get_text` | Read text from a selected element. |
| `get_attribute` | Read an attribute from a selected element. |
| `get_dom_snapshot` | Get structured DOM elements, refs, selectors, and forms. |
| `get_page_snapshot` | Get a compact page snapshot for agent planning. |
| `get_site_guide` | Retrieve site-specific automation guidance. |
| `list_tabs` | List open tabs. |
| `read_sheet` | Read spreadsheet ranges. |

### Task Outcome (3)

| Tool | Purpose |
|------|---------|
| `complete_task` | Report that the task is fully done, with a summary. |
| `partial_task` | Report useful work that an external blocker stopped short of the final step. |
| `fail_task` | Report that the task cannot be completed, and why. |

Each call closes the task's logical history recording through the `mcp:task-status` route, which needs FSB extension 0.9.92 or newer. Never put passwords, tokens, API keys or sensitive form values in a summary, blocker or reason.

### Developer / UAT (1)

| Tool | Purpose |
|------|---------|
| `capture_screenshot` | Capture Chromium's live composited viewport, full page, exact region, or selected element as a lossless PNG. |

The screenshot excludes browser chrome and the desktop. FSB overlays are hidden by default and restored after capture. The MCP result contains both a native image block and a uniquely named private file under `~/.fsb/screenshots` (directory `0700`, file `0600`); matching files older than seven days are removed automatically. The path can be passed directly to `upload_file`. Screenshot pixels can contain sensitive visible page data, so upload or share the file only with a trusted destination. Autopilot uses the same capture engine but keeps image bytes in memory only and creates no filesystem artifact.

### Capabilities (2)

| Tool | Purpose |
|------|---------|
| `search_capabilities` | Search the 128-app capability catalog by intent and return schema-on-hit results with readiness labels. |
| `invoke_capability` | Invoke a selected verified T1/T1b capability in the authenticated browser session with validated params, origin denylist checks, recipe signatures, mutation serialization, and no-secrets audit records. Guarded or catalog-tail hits return typed pending/fallback responses rather than pretending to execute. |

`search_capabilities` is broader than direct API execution. Results can be `t1-ready`, `t1-guarded-fail-closed`, `learn-pending`, or `discovery-pending`. Non-denied origins are allowed under Auto for ordinary invoke; sensitive origins are flagged and audited; network-capture discovery on sensitive origins still requires extra confirmation; denylisted origins remain blocked.

### Observability and Replay (7)

| Tool | Purpose |
|------|---------|
| `list_sessions` | List past automation sessions. |
| `get_session_detail` | Inspect a specific session. |
| `get_session_replay` | Inspect the verified, receipt-free replay manifest, logical tabs, and step risks. |
| `replay_session` | Request one exact-manifest approval in the FSB side panel; FSB opens the recorded tabs automatically after approval. |
| `get_logs` | Read recent or session-scoped logs. |
| `search_memory` | Search FSB memory for relevant past experience. |
| `get_memory_stats` | Inspect memory counts and storage usage. |

One MCP task is recorded as one history session even when it uses several tabs. `complete_task`, `partial_task`, or `fail_task` closes that logical recording; `is_final` only clears the visual overlay, and idle expiry is the fallback when a client omits a terminal task tool.

### Vault (4)

| Tool | Purpose |
|------|---------|
| `list_credentials` | List the logins saved in the user's FSB vault: id, title, site domains, username, group, and whether a one-time code is saved. |
| `fill_credential` | Fill username, password, and one-time code from the login saved for the tab's site. FSB asks the user on the page for the vault PIN when it is locked, and to type a login when none is saved. |
| `list_payment_methods` | List the cards saved in the user's FSB vault: id, title, brand, last 4, cardholder name, expiry. |
| `use_payment_method` | Fill a checkout form on an `https` page with a saved card, once the user approves it in FSB's prompt on the page. Omit `payment_method_id` to let the user choose the card there. |

These tools use the FSB vault built into the extension (see [The FSB vault for logins and cards](#the-fsb-vault-for-logins-and-cards)). Responses expose metadata only. Passwords, one-time codes, full card numbers, and CVV values go from the vault to the page inside the extension, never through this server, and are never returned to the MCP client.

### Settings (1)

| Tool | Purpose |
|------|---------|
| `settings` | Read or change the FSB Control Panel settings. No arguments lists every setting; `key` shows one with its type and allowed values; `key` and `value` change it. |

Writes use the same storage keys and rules as the Control Panel, so autopilot, `run_task` and an open Control Panel see the new value at once. API keys are shown only as set or empty, endpoints only as their origin, and neither can be changed over MCP. Six safety switches move only one way: auto sign-in and saved payments can be turned off but not on, session recording and page recording can be turned on but not off, the session retention can only be raised, and telemetry can only be opted out of. Delegated autopilot runs can read settings but not change them. Every change is written to the FSB logs with the client that made it.

### Browsers And Profiles (1)

| Tool | Purpose |
|------|---------|
| `list_browsers` | List every browser the extension is running in (each Chrome profile, other Chromium browsers, Safari) with the `browser` value that names it, the browser and profile name, its extension version, windows, tabs, and the tab in front, plus the profiles that have FSB installed but are not connected. |

`list_browsers` is answered by the MCP server and is not part of the extension's tool registry. To work in a browser, pass its `browser` value to `open_tab`, `list_tabs`, or `run_task`. See [Several Browsers And Profiles On One Server](#several-browsers-and-profiles-on-one-server).

### Same-call checks (`expect`)

28 action tools take an optional `expect` object: `execute_js`, `click`, `right_click`, `double_click`, `click_at`, `double_click_at`, `click_and_hold`, `type_text`, `insert_text`, `press_enter`, `press_key`, `clear_input`, `select_option`, `check_box`, `set_attribute`, `drag_drop`, `drag`, `drag_variable_speed`, `drop_file`, `upload_file`, `select_text_range`, `scroll_to_top`, `scroll_to_bottom`, `scroll_to_element`, `navigate`, `go_back`, `go_forward` and `refresh`. After the action, FSB watches the page for a bounded time and returns `expect_result` in the same response, so an observable effect needs no follow-up read.

| Check | Holds when |
|-------|------------|
| `url_includes` | The tab URL contains the text. |
| `title_includes` | The page title contains the text. |
| `text_visible` / `text_gone` | The text is shown on the page / is no longer shown. |
| `selector` with `state` | The element is `visible` (the default), `gone`, `checked` or `unchecked`. |
| `selector` with `value` | The field's value equals the text exactly; sensitive or non-matching values are redacted in the result. |
| `dialog_open` | A dialog is open (`true`) or not (`false`). |
| `timeout_ms` | How long to watch: default 2000, at most 5000. |

Give at least one check besides `timeout_ms`. `expect_result.status` is `verified` when every check holds, `unmet` when one does not, and `uncertain` when FSB could not tell; each check is listed with its own status. On `verified`, do not repeat the action. On `unmet` or `uncertain`, inspect the page before retrying. Without `expect`, every tool behaves and answers exactly as before.

`expect` arrives in fsb-mcp-server 0.95.0 and needs FSB extension 0.9.99. With an older extension the action still runs, and `expect_result` comes back `uncertain` with reason `extension_unsupported`.

### Tool Count Contract

The documented count is the length of the registered `tools/list`: every tool an MCP client can call, including the three task-outcome tools (`complete_task`, `partial_task`, `fail_task`) and `settings`. Internal helpers in the extension's canonical registry that are not registered MCP tools are not counted. `tests/mcp-version-parity.test.js` checks the count, the category headings and the contents link against the built `tools/list`, and fails when any other published count (onboarding, the showcase pages and their translations, the `llms` files) disagrees, so the documented count cannot drift from the server.

The documented count includes the tools added in fsb-mcp-server 0.95.0.

---

## Architecture

```mermaid
graph TD
    A["MCP Client"] -->|"stdio or Streamable HTTP"| B["fsb-mcp-server"]
    B -->|"WebSocket ws://localhost:7225"| C["FSB Chrome Extension"]
    C -->|"DOM analysis + action execution"| D["Active Web Page"]

    subgraph Surface["Tool Surface"]
      V["Visual sessions"]
      M["Manual tools"]
      R["Read-only tools"]
      O["Observability"]
      P["Vault"]
      C["Capabilities"]
      T["Autopilot"]
      W["Trigger watchers"]
      U["Developer / UAT"]
    end

    B --- Surface
```

Multiple MCP clients can connect at once. One server instance is the hub on port 7225 and the others are relay clients. If the hub exits, a relay promotes itself to hub.

When the local agent service (`fsb-mcp-server serve`, which the browser starts through the native messaging host) is running, it is the preferred hub, because it outlives the MCP clients that come and go:

- A stdio server checks `http://127.0.0.1:7226/health` before binding 7225. If the service reports ready, the stdio server joins as a relay.
- If a stdio server already holds 7225, the service joins as a relay and asks it to hand the port over. The request is signed with the bridge pairing secret in `~/.fsb/bridge-auth.json`, and the hub also checks that the service's own `/health` names the asking relay.
- The stdio hub hands over only while nothing is in flight. It closes its listening socket so the service can bind, finishes anything that arrived in the meantime, and then closes the extension and relay sockets. The extension reconnects to the service and the relays follow, so none of them competes with the service for the port.
- A hub from an earlier version ignores the request and keeps the port.

The server also exposes live resources:

| Resource | URI |
|----------|-----|
| Current Page DOM | `browser://dom/snapshot` |
| Open Tabs | `browser://tabs` |
| Site Guides | `fsb://site-guides` |
| FSB Memory | `fsb://memory` |
| Extension Config | `fsb://config` |

Resources are read-only views intended to help agents understand the browser state without issuing an action. They are complementary to tools; they do not replace the tool calls needed for navigation or interaction.

---

## Development

From the repo root:

```bash
npm --prefix mcp install
npm --prefix mcp run build
npm run test:mcp-smoke
```

Useful package commands:

```bash
npm --prefix mcp run dev
npm --prefix mcp run doctor
npm --prefix mcp run status
npm --prefix mcp run serve
```

Release checks should verify:

- `mcp/package.json`, `mcp/package-lock.json`, `mcp/server.json`, `mcp/src/version.ts`, and the tracked `mcp/build/version.*` artifacts agree.
- `mcp/CHANGELOG.md` and the current release instructions describe that same package version.
- `mcp/README.md` tool counts match the registered runtime surface.
- `mcp/src/tools/schema-bridge.ts` still loads the generated `ai/tool-definitions.cjs`.
- Root tests still cover route contracts and setup guidance.
- The npm package includes `build/`, `ai/`, `README.md`, and `server.json`.

### Package Contents

The npm package publishes built JavaScript from `build/`, the copied CommonJS tool definitions under `ai/`, package metadata, `server.json`, and this README. The TypeScript source remains in the repository.

The build command copies `extension/ai/tool-definitions.js` into `mcp/ai/tool-definitions.cjs`. That keeps the MCP server aligned with the extension action registry without duplicating schemas by hand.

### Versioning

The MCP package has its own version (`0.95.0`) because it is published independently from the extension release (`0.9.99`). Use `npm run version:set:mcp -- X.Y.Z` for MCP releases and `npm run version:set:extension -- X.Y.Z` for extension releases; `npm run version:check` verifies both domains without requiring them to match.

Compatibility for this release: MCP 0.95.0 requires extension 0.9.99 or newer for the `mcp:task-status` route used by `complete_task`, `partial_task`, and `fail_task`. Existing `0.10.0` tool routes remain additive and unchanged.

Contract-sensitive changes should be covered by tests before publishing:

- route names and bridge message types
- parameter transforms between MCP names and FSB internal action names
- installer platform config writers
- restricted-tab recovery messages
- visual-session token lifecycle
- vault redaction boundaries, the `vaultProtocol` handshake, and the vault error codes and advice
- multi-agent contract: `agent_id` capture, ownership gate, configurable cap, ownership tokens
- trigger contract: `trigger`, `stop_trigger`, `get_trigger_status`, `list_triggers`, blocking/detached reporting, and local browser-open limits
- terminal task-outcome contract: `mcp:task-status`, agent/ownership context, serialized lifecycle ordering, and `fail_task` acknowledgement semantics

### Releasing 0.95.0

This 0.95.0 build is release-prep ready. Merging a new MCP version into `main` automatically publishes the verified npm package to `latest` and creates its `mcp-vX.Y.Z` tag and GitHub release. Main pushes whose MCP version is already published skip publishing. Bump the MCP version with `npm run version:set:mcp -- X.Y.Z` before merging a new release.

To publish:

- Preferred: merge the versioned release into `main`; the npm workflow builds the Windows native-host artifacts, verifies the packed payload, publishes to npm, and creates the release automatically.
- Explicit tag alternative: for an unpublished version already on `main`, run `git tag mcp-v0.95.0 && git push origin mcp-v0.95.0`. Tag-triggered releases still require the tag to match the package version and reject an already-published version.
- Manual MCP fallback: from the release commit, run `cd mcp && npm publish --tag latest` only after confirming `npm whoami`, `npm --prefix mcp run build`, and the MCP smoke/parity/schema gates all pass.

Use the release workflow for normal releases so the native-host packaging and integrity checks run before publication.

---

## Links

- [FSB Chrome Extension](https://github.com/fullselfbrowsing/FSB)
- [npm package](https://www.npmjs.com/package/fsb-mcp-server)
- [Issues](https://github.com/fullselfbrowsing/FSB/issues)
- [License](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE)

<div align="center">

*Built by [Lakshman Turlapati](https://github.com/LakshmanTurlapati)*

</div>
