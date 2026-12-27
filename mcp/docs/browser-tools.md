# Browser tools and workflows

Start by opening a task tab. Pass its ID to the read and action tools. When a user names a browser profile, use `list_browsers` if the connected release offers it, then pass the returned `browser` to `open_tab`.

[Tool families](#tools) · [Trigger watchers](#trigger-watchers) · [Browser and profile selection](#several-browsers-and-profiles-on-one-server) · [Tab ownership](#multi-agent-contract) · [Resources and prompts](#resources-and-prompts)

## Visual Session Lifecycle

Action tools show the client and a short reason in the task tab. FSB starts the overlay on the first action and refreshes it when the next action arrives. Read-only tools can inspect the tab without extending the overlay.

1. Call `open_tab` with `url`, `client`, and `visual_reason`. Keep the returned tab ID.
2. Read the page. For another action in that tab, pass its `tab_id` along with a fresh `visual_reason` and the same client label.
3. If an action finishes the task, set `is_final: true` on that action. Otherwise the overlay clears after 60 seconds of inactivity.

The [package quick start](../README.md#try-your-first-task) shows the JSON for opening a tab and reading from it. Call `run_task` when the user delegates the whole task to the extension. It manages its own overlay. For clients updating from the explicit visual-session tools, see [the migration guide](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/CHANGELOG.md#090-2026-05-11).

### Manual Tool Selection

For most browser work, start read-only and then choose the smallest mutating tool:

- Use `read_page` when text is enough.
- Use `get_dom_snapshot` when selectors, inputs, forms, buttons, and refs matter.
- Use `get_page_snapshot` when an agent needs a compact planning view. With `format: "outline"` it is one line per element that can be acted on.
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

One local bridge can connect several browser profiles at once. Each installation of the extension has a name, such as `chrome-4187c196`. An agent can choose its work profile in Chrome, Edge, or another connected browser. Other agents can use another profile at the same time.

This routing is available with the [multi-browser release pair](releases.md). The published quick start can use one connected profile.

### Seeing what is connected

`list_browsers` returns one entry per attached browser. This example shows the fields used to select a profile.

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
3. The browser the session is in: where its last call that is not read-only went. Naming a browser once is therefore the switch. A read-only tool, such as `read_page`, `get_text` or `capture_screenshot`, still goes to its tab's browser by rule 2 but leaves the session where it was. It only places a session that is in no browser yet.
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
- Reading a tab in another browser does not move the session either. After `read_page` with a tab from another profile, a call that names no tab stays in the browser the session was in. `list_tabs` with `browser` set does move it, so MCP clients see `list_tabs` as a tool that is not read-only.
- A delegated agent run starts in the profile whose user started it, for every provider.

| Error | Meaning | What to do |
|-------|---------|------------|
| `BROWSER_NOT_CONNECTED` | The call belongs to a browser that is not attached. It was not sent anywhere else. | Retry when the browser is back, or call `list_browsers` and name a connected one on `open_tab` or `list_tabs`. |
| `AMBIGUOUS_TAB_BROWSER` | The tab ID was seen in more than one browser and the session is in neither. | Call `list_tabs` with `browser` set, then retry. |
| `BROWSER_CHOICE_UNAVAILABLE` | The bridge on this machine is run by an `fsb-mcp-server` from before this feature. It serves one Chromium browser. | Restart the MCP clients on the current version so a current server runs the bridge. |

### How a browser is told apart

- Two profiles of one extension connect with the same `Origin`, so the hub waits for each socket's first state frame, which carries the install ID. Every extension since 0.9.92 sends it as soon as it connects: 76 to 134 ms on a cold Chromium start, 327 ms with every CPU core busy.
- A socket that has not sent one after 4 seconds is attached as an older build, named after its extension ID (`chrome-legacy-badgafnf`). Such a build's profiles cannot be told apart, so only one of them attaches, as before. A current build that somehow misses the 4 seconds keeps that name until it reconnects.
- Safari is given 30 seconds, because a Safari extension that Safari has just started can send its first state frame later than 4 seconds after it connects. The frame goes out again with every 25-second keepalive, so 30 seconds covers a first one that was lost too. A Safari socket that sends none in that time is attached as `safari-legacy`.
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

## Multi-agent contract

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

### JavaScript dialogs

An `alert()`, `confirm()`, `prompt()` or "Leave site?" dialog holds its page: nothing runs there, FSB's reads included, until it is answered, and Chrome waits for the answer even in a background tab. An action that opens one returns as soon as it opens, with the dialog's type and text under `dialog` and in `change_report.dialogs_opened`. A `navigate`, `refresh`, `go_back` or `go_forward` held by "Leave site?" fails with `DIALOG_OPEN`: the navigation has not happened yet.

While a dialog is open, the next call answers it. `press_key` with Enter accepts it (OK, or Leave) and with Escape dismisses it (Cancel, or Stay); `press_enter` accepts it; `insert_text` gives a prompt its reply, which Enter then submits. `close_tab` closes the tab, even one whose page asks "Leave site?". Any other call that reaches the page fails at once with `DIALOG_OPEN`, and its recovery hint names these answers. FSB never answers a dialog on its own.

---

## Tools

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
| Android phones | 1 | `pair_phone` |

`fsb-mcp-server` registers 72 tools.

### Autopilot (3)

| Tool | Purpose |
|------|---------|
| `run_task` | Let FSB's AI perform a natural language browser task end to end. |
| `stop_task` | Cancel the active automation task. |
| `get_task_status` | Check task progress, phase, and ETA. |

A browser running FSB MCP-only (Chrome with extension 0.9.99 or 1.0.0) refuses `run_task` with `capability_unavailable` and the advice to use the direct tools. So does Safari in every version: only its own user starts the autopilot there. `stop_task` and `get_task_status` then report no running task.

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
- `close_tab` refuses the active tab unless the call passes `allow_active: true`.
- `upload_file(selector, file_path, tab_id?)` sets an absolute local disk path on a real `<input type="file">`, including inputs hidden behind styled dropzones. It uses a sensitive-path denylist and audit record; use `drop_file` for synthetic drag/drop cases or pure drag-only zones without a file input.

### Read Only (8)

| Tool | Purpose |
|------|---------|
| `read_page` | Read the main content on screen as text. `full: true` reads the whole page; `scope: "all"` adds navigation, header, footer and sidebars. |
| `get_text` | Read text from a selected element. |
| `get_attribute` | Read an attribute from a selected element. |
| `get_dom_snapshot` | Get structured DOM elements, refs, selectors, and forms. |
| `get_page_snapshot` | Get a compact page snapshot for agent planning. `format: "outline"` lists one line per element that can be acted on, with `find`, `within`, `diff`, `max_items`, `links` and `scope`. |
| `get_site_guide` | Reserved lookup. Returns a null guide for every domain. |
| `list_tabs` | List open tabs. With `browser` set, also makes that browser the session's own. |
| `read_sheet` | Read spreadsheet ranges. |

### Task Outcome (3)

| Tool | Purpose |
|------|---------|
| `complete_task` | Report that the task is fully done, with a summary. |
| `partial_task` | Report useful work that an external blocker stopped short of the final step. |
| `fail_task` | Report that the task cannot be completed, and why. |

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
| `replay_session` | Request one exact-manifest approval in a card FSB shows on the page; FSB opens the recorded tabs automatically after approval. |
| `get_logs` | Read recent or session-scoped logs. |
| `search_memory` | Search FSB memory for relevant past experience. |
| `get_memory_stats` | Inspect memory counts and storage usage. |

One MCP task is recorded as one history session even when it uses several tabs. `complete_task`, `partial_task`, or `fail_task` closes that logical recording; `is_final` only clears the visual overlay, and idle expiry is the fallback when a client omits a terminal task tool.

### Vault (4)

| Tool | Purpose |
|------|---------|
| `list_credentials` | List the logins saved in the user's FSB vault: id, title, site domains, username, group, and whether a one-time code is saved. |
| `fill_credential` | Read the sign-in page, then fill what it asks for from the login saved for the tab's site: username, password, one-time code, and a site PIN, customer number, memorable word, security answer, date of birth or postcode. FSB asks the user on the page for the vault PIN when it is locked, and for the fields nothing saved holds. |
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

### Android Phones (1)

| Tool | Purpose |
|------|---------|
| `pair_phone` | Show a single-use code that pairs an Android phone over the same Wi-Fi or the USB cable. |

`pair_phone` is answered by the MCP server and needs no browser. A paired phone is then an entry in `list_browsers`, and most of the tools above work on it. See [Android phones](android.md) for the app, pairing, and what each tool does there.

### Tool Count Contract

The public count is intentionally based on registered MCP handlers, not every internal helper in the extension. The extension's canonical registry also contains task-lifecycle signals and internal context tools used by the browser runtime. This reference covers the tool surface an MCP client can call. `tests/mcp-version-parity.test.js` counts the tools the built server registers and fails when any published count disagrees.

### The FSB vault for logins and cards

`fill_credential`, `use_payment_method`, and their list tools use the FSB vault, the password vault built into the FSB extension: a KeePass (KDBX 4) database on the user's device, compatible with KeePassXC through `.kdbx` import and export. This server stores nothing, needs no setup, and adds no dependency for it. It relays each call to the extension, which resolves the login or card for the tab's own site and types the values into the page itself. Tool results carry metadata only.

- **Plug and play.** No vault has to exist first. With none, the list tools return empty lists, and `fill_credential` lets the user type a login on the page; saving it there creates the vault, with a PIN the user chooses in the same place. Users can also add logins and cards, or import a KeePassXC database, on the extension's **Vault** page.
- **The PIN, asked on the page.** The vault unlocks with a PIN once per browser session and stays unlocked until the browser closes, FSB is updated or reloaded, or the user presses **Lock**. When it is locked, `fill_credential` and `use_payment_method` ask for the PIN in FSB's credential sheet: an extension frame on the page that the page's scripts cannot read. `list_credentials` and `list_payment_methods` never ask; they fail with `vault_locked`, and the advice points the agent at the fill tools.
- **The sheet's steps.** Unlock asks for the PIN; on an install upgraded from FSB 0.9.95, the PIN from the old vault also brings its entries over. Type lets the user type a login when nothing is saved for the site; FSB fills it and saves it while **Save to FSB vault** stays on. Create asks for a new PIN when that save is the first. Card asks the user to approve a card fill. Each step waits up to 2 minutes and a whole ask ends within about 4 minutes, inside this server's 260-second wait. While the sheet is open on a tab, tools that could click, type, or take a screenshot there fail with `vault_sheet_open`, so an agent can neither answer the sheet nor see it.
- **FSB approves every card fill.** `use_payment_method` shows the merchant and the card (title, brand, last 4, expiry) in the sheet and fills nothing until the user presses Fill card, which accepts no click for its first 700 ms. Without `payment_method_id`, the user chooses the card there. Saved cards work only while **Enable Saved Payment Methods** is on (`payments_disabled` otherwise; it turns on with the first card saved), fill only `https` pages, and fill only while the tab stays on the site it was on. FSB never submits the payment.
- **The page first.** `fill_credential` reads the sign-in page before the vault: which fields it shows, never their values. A page with no sign-in field fails at once with `fill_failed` and `reason: "no_login_fields"`, without asking for the PIN. A step only the user can take fails with `reason: "needs_person"` and a `needsPerson` list (characters picked from a password, an on-screen keypad, a CAPTCHA, a QR code, an app approval, a card reader, a passkey, a backup code, a coordinate card, or a form inside a frame or shadow root). A login fills the boxes the page shows; when it lacks one, the sheet asks the user for just that field and can add it to the login. Two-step sign-ins take one call per page, and the first result says `step: "identifier"`. `unfilled` lists fields left empty, such as a code sent by SMS. [Sign-in types around the world](../../docs/vault-login-types.md) lists the sign-ins FSB fills and the ones it leaves to the user.
- **Site rules.** The site always comes from the tab's URL, never from a parameter. A login fills on the host it was saved for, on the same port, and on that host's subdomains unless it is limited to the exact host, which is the default for logins saved in FSB; a login saved for `https://` never fills an `http://` page (`credential_needs_https`). Entries in a KeePassXC Recycle Bin, entries hidden from browser extensions in KeePassXC, and groups the user turned off for agents are never listed or filled. When several logins match, `fill_credential` fails with candidates (id, title, username, group); pass one as `credential_id`.
- **After a fill.** FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself, until the tab closes or the vault is reset; the page and its scripts can still read what is typed into it, and a script could transform a value before returning it. A password, one-time code, card number, or security code FSB filled reads as `[hidden]` in tool results (snapshots, `read_page`, `get_text`, `get_attribute`, `execute_js`, the `change_report` action tools return, `run_task` output, session replays, and `get_logs`), whichever field holds it by then, a field the page's Show password button swapped in or a copy the page made included. A value of 6 characters or more is also found inside longer text, card numbers written with spaces or hyphens included. A shorter one, such as a security code or a short PIN, is hidden where it stands alone (a whole value, in quotes, or a JSON value), not where a script writes it into longer text (`cvc: 737` in an `execute_js` result), so prices and quantities stay readable. Before each `capture_screenshot` of a page on the origin a value was filled on, fields and page text holding it (a card preview beside the fields, for example) are drawn as dots and put back exactly as they were right after; FSB sends a filled value only into pages of that origin, and a page FSB cannot reach to do that gets no screenshot. `set_attribute` will not change the `type`, `style`, or `value` attribute of a field holding one (`vault_field_protected`), and `select_text_range` returns `[hidden]` as its selection when the element it selected in shows one, whatever piece the offsets pick. FSB keeps these values only in memory, until the tab closes or the vault is reset, whether or not the page still shows them, so a value a page takes away and shows again (Back to a checkout, a step that redraws the card fields, a field that shows the last four until it is focused) stays hidden. Not covered: a filled value the user or an agent edited (an agent's own `press_key` or `type_text` that deletes or adds a character leaves the rest readable), a code split over one-digit boxes, a short value a script writes into longer text, a value a script changed before returning it, a value the page draws where FSB does not look, such as an image or a canvas, and, in screenshots, a value shown on a page of another origin than the one it was filled on.
- **What results carry.** Logins: `id`, `title`, `domain`, `domains`, `username`, `hasOneTimeCode`, and `group`. Cards: `id`, `title`, `cardBrand`, `last4`, `cardholderName`, `expiryMonth`, and `expiryYearLast2`. A fill reports which fields it filled (`username`, `password`, `one-time-code`, `pin`, `identifier`, `memorable`, `answer`, `birthdate`, `postcode`, `field`), the sign-in `step`, any `unfilled` fields and `needsPerson` steps, and, when the user typed part of it, `by: "you"`, `typed`, and whether it was `saved`. A one-time code is computed inside the extension at fill time; call `fill_credential` again on a two-factor code page. No result carries a password, one-time code, PIN, card number, or security code. Every vault error keeps its code and gets its own advice, which ends: "Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text."

**Protocol and older versions.** This server sends `vaultProtocol: 2` with `fill_credential` and `use_payment_method` to tell the extension it waits long enough for the sheet. `fsb-mcp-server` 0.11.5 sends no `vaultProtocol` and stops waiting for a fill after 15 seconds, so FSB extension 0.9.99 opens no sheet for such a request. A login answers at once: a locked vault fails with `vault_locked`, and a site with nothing saved fails with `credential_not_found`. A card fill needs `payment_method_id` and waits, up to two minutes, for the user to approve it in FSB's side panel, which must be open, or in the control panel, which newer extensions open for it. FSB extension 0.9.95 answers this server from its own PIN vault, asks nothing on the page, and needs `payment_method_id`; its plain-text errors are mapped to the same codes and advice.

## Resources and prompts

The server also exposes live resources:

| Resource | URI |
|----------|-----|
| Current Page DOM | `browser://dom/snapshot` |
| Open Tabs | `browser://tabs` |
| Site Guides | `fsb://site-guides` |
| FSB Memory | `fsb://memory` |
| Extension Config | `fsb://config` |

Resources are read-only views intended to help agents understand the browser state without issuing an action. They are complementary to tools; they do not replace the tool calls needed for navigation or interaction.

Clients can list prompts with `prompts/list`. Use `browser-automation-guide` for the browser workflow, `tool-reference` for common calls, or one of the task templates: `navigate-and-read`, `search-and-extract`, `fill-form`, and `monitor-page`.

[Package quick start](../README.md) · [Runtime and diagnostics](runtime.md)
