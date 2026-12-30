# Changelog

All notable changes to `fsb-mcp-server` are documented in this file. Each entry corresponds to a published npm release; FSB extension milestones map to MCP package versions in the entry header.

<a id="v1.2.0"></a>

## 1.2.0 (2026-12-30)

Minor release in which tab tools work on Windows again, and a failed call says what failed and what to do next. It is released alongside FSB extension 1.2.0. Nothing breaks for clients: every tool keeps its name and arguments, and the server still registers 72 tools.

### Fixed

- **Tab tools work on Windows again.** With a current Node, `list_browsers` answered but every tool that acts on a tab failed with `spawn EINVAL`. Before its first tab call the server checks which MCP clients are installed. Node on Windows refuses to start `claude.cmd` and the other `.cmd` files, and that refusal failed the call and every later one. A client that cannot be started now counts as not found, and the call goes on. On macOS and Linux the same check could fail with `spawn ENOTDIR` when `PATH` ends in a file. Thanks to loveSamantha for the fix in #252.

### Changed

- **A failed app call says why.** When `invoke_capability` fails because you are signed out, the app refuses or limits the request, the resource is not there, the app takes too long, or its answer is too large or not what FSB expects, the agent now reads that reason and a next step that fits it, with the HTTP status and the retry delay where the app gave one. It used to read a bare code and, mostly, the advice to go on with the DOM tools.
- **A failed tab or upload call says what failed.** An extension with these fixes answers `tab_unavailable` when a tab or its window is gone, `upload_not_allowed` when the browser's "Allow access to file URLs" setting is off for FSB, and `tool_failed` for any other error a tool met. They read as Tab unavailable, File access and Tool failure, with the browser's own message and the next step. Words in that message such as "not found" or "timeout" no longer decide what the failure is taken for. An older server shows the extension's message, and in most cases its next step.
- **`SCREENSHOT_PAGE_NOT_SCRIPTABLE` is returned as it is.** `capture_screenshot` in element mode on a page that runs no script answers with this code and the advice to take a viewport screenshot. It used to say that no element matched.
- **`execute_js` and `type_text` failures keep their own words.** The message of a script that threw, or of a field that refused the text, is passed on with the extension's next step. Words in it such as "model" or "no tab" no longer make it read as another problem, and neither do words on a disabled button that a script tried to click.
- **A page cannot write a Next action.** Line breaks in a failure's message are replaced by spaces, so text a page chose stays on the Why line.

### Compatibility and update

- Tool names and arguments, server identity, dependencies and the messages to a browser are unchanged.
- Most of the new failure codes come from FSB extension 1.2.0. With extension 1.1.0 the server runs as before, and fewer failures name their cause.
- Merging this release into `main` automatically publishes `fsb-mcp-server@1.2.0` and creates the `mcp-v1.2.0` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v1.1.0"></a>

## 1.1.0 (2026-12-24)

Minor release in which the server shuts down cleanly when its host closes the pipe, an agent is told when its phone was unpaired or stopped, and what to do about it, and a phone is listed by its own name. It is released alongside FSB extension 1.1.0, which brings the built-in autopilot back to Chrome. Nothing breaks for clients: every tool keeps its name and arguments, and the server still registers 72 tools.

### Added

- **A phone that was unpaired or stopped says so.** A call to it was refused with a bare "not connected", so an agent looked for a fault that was not there. FSB for Android now says why it leaves, and the server passes it on. `list_browsers` lists that phone under `otherDevices` with the reason `unpaired_on_phone`, or with `stopped_on_phone` and a `stoppedBy` that says what stopped it: Kill in the app (`owner_stopped`), a call while the phone was locked (`locked`), Android's Advanced Protection (`advanced_protection`), or text on the screen aimed at the agent (`screen_injection`). A call to the phone gets the same answer, with the next step: tell the user, and call `pair_phone` when they want the phone back. A call the phone had not answered yet says that it may have run.
- **An ended pairing leaves the list by itself**, at the next pairing or at the first change a day later.
- **A phone keeps its pairing when the computer's address changes.** A phone paired over Wi-Fi saved the computer's address, and needed a fresh code on another network or after the router handed out a new address. A phone on Wi-Fi may now ask the server what this computer is called on a local network (`device:lan-name`), and is told `<name>.local`, the name the operating system answers to there. FSB for Android asks the network for that name when its saved address stops answering, and still accepts only the certificate from its pairing code. The server opens no port and sends nothing to the network for this.
- **A phone is listed by its own name.** `list_browsers` gave a phone's model code as `deviceName`, and nothing but an id for a paired phone that was away. `deviceName` is now the name the phone has in Android's settings, such as "Zoe's Pixel", for a connected phone and for one under `otherDevices`. The model is in the new `model` field of a connected phone. The id is still what a call takes as `browser`.
- **A page outline.** `get_page_snapshot` with `format: "outline"` returns one line for each element that can be acted on, under the page's headings: `- button "Save" [e12]`, with its value and states and no page text. It lists what the user has in front of them: an open modal dialog alone, else the page without navigation, footer, sidebars and header links, and says what it left out; `scope: "all"` lists everything. Past `max_items` (80, at most 200) the elements on screen and the form controls are kept first. `find` lists the elements whose role, name, value or address holds some words, anywhere on the page; `within` lists one element's contents; `diff` lists what changed since the last outline, among the elements `find` or `within` names when one of them is given, and says how many other changes it left out; `links: true` adds where each link goes. A ref stays with its element from one outline to the next. On books.toscrape.com the markdown snapshot is 7,765 characters and stops at 50 of 114 elements; the outline is 1,879 characters with every element of the main area. The markdown snapshot is unchanged and stays the default. It needs an extension that has the outline; an older one answers with the markdown snapshot.
- **`wait_until` on `navigate` and `open_tab`.** `load` answers once the page has loaded and `settle` once its requests and DOM have also gone quiet, so an agent does not have to poll with `execute_js`. The answer carries `loaded: true`, or `pending: true` with `status: "loading"` for a page still loading at the limit, and for `settle` also `settled`, false when the page did not go quiet within a second. A page that opens a JavaScript dialog as it loads is answered at once, with `dialog` and a `note` on how to answer it. `commit` answers when the page starts to arrive. Without the argument the extension decides: `load` in one that knows it, `commit` in an older one.
- **`scope` on `read_page`.** `read_page` now returns the page's main content and says what it left out; `scope: "all"` adds navigation, header, footer and sidebars, which is what it returned before. The new default needs an extension that knows the argument; an older one ignores it and reads everything.
- **Compact tool mode, opt-in.** Start the server with `--tools compact`, set `FSB_MCP_TOOLS=compact`, or connect over HTTP to `/mcp?tools=compact`, and a client is sent four tools in place of the full list: `fsb_read`, `fsb_nav`, `fsb_act` and `fsb_sensitive`, about 6,500 characters where the full list has 106,000. Every tool of the full list is still there as an operation, with the same name and arguments: `fsb_act {"op": "click", "args": {"selector": "#buy"}}` does what `click` does, through the same checks. Each of the four runs the operations of its kind and of the kinds below it, in the order read, navigate, act on the page, sensitive. Sensitive covers running code, saved logins and cards, file uploads, capabilities, the autopilot, session replay, settings and phone pairing, and its hints say so. `fsb_read {"op": "help"}` lists every operation, and `{"op": "help", "args": {"op": "click"}}` returns its full description and arguments. The full list stays the default.
- **Batches in compact mode.** `{"steps": [...]}` runs up to 12 operations in order in one call. Every step is checked before the first runs, and a call cancelled by then runs nothing. The batch stops at the first step that fails, or at one whose outcome is unknown, and its answer labels each step and names the steps that did not run. Sensitive operations run alone, apart from `execute_js`.
- **Forgiving input in compact mode.** An operation may be named in camelCase or with a host's prefix, a step may be just an operation's name, `ref` is read as `selector`, and `"true"` and `"false"` as booleans; an unknown name is answered with the closest ones. `visual_reason` and `client` may be left out: the reason is written from the operation and its target, never from typed text, and the label is taken from the client's own name when it is on the allowed list. Arguments the operation does not take are named in the answer. A refused call says that nothing ran.
- **Compact results in compact mode.** A result leaves out `ownershipToken`, and `tool` when it names the operation. `change_report` lists only what changed: `url` as `{before, after}` when the page moved, and the other fields only when they are not empty, zero, null or false. `{}` means nothing changed.
- **`report` on `execute_js`.** A script answers as soon as it has run, without a `change_report`; `report: true` asks for one, for a script that changes the page. An older extension ignores the argument and always sends the report.
- **An app's full name works as `client`.** "Claude Code", "gemini-cli" and "GitHub Copilot" are read as `Claude`, `Gemini` and `Copilot`; they used to be refused, which cost a task its first call. It needs an extension that reads names the same way.
- **An answer that names another extension's frame.** While a password manager's list of logins is open on the page in front of the user, Chrome lets FSB take no screenshot and send no native input there. The refusal repeated Chrome's own words, "Cannot access a chrome-extension:// URL of different extension". It now carries the code `FOREIGN_EXTENSION_FRAME` and says how to close the list and which tools work meanwhile. It needs an extension that sends the code; in a background tab that extension takes the frame out of the page and there is no refusal.

### Fixed

- **A host that closes stdout no longer crashes the server.** A host that closed its end of the pipe while a response was being written crashed `fsb-mcp-server` with an unhandled `EPIPE`. `EPIPE`, `ERR_STREAM_DESTROYED` and `ECONNRESET` on stdout now run the same shutdown as a closed stdin: the client's agents are released first, so the tabs they opened can be closed by another agent, and the process exits with code 0. This covers a pipe that closes while the server is still starting. Any other stdout error is still raised. Thanks to Trace824 for the fix in #159.
- **A phone that is away no longer gets advice for a browser.** The refusal for a paired phone that is out of reach speaks of the phone, not of an extension to reload.

### Changed

- **`click` by text says which match it takes.** When the text appears in several places, `click` takes a button, link or other control before plain text, and a whole label before part of one; among equals the first in view, or the first on the page when none is. What an open dialog covers comes last. It used to take the last match on the page. The extension makes the choice, so this needs FSB extension 1.1.0; the tool's description now says so for every client.
- **`replay_session` describes the new approval.** Where the built-in autopilot is on, the user approves a replay in a card on the page, since the side panel is gone. A browser running MCP-only still starts the replay at once.
- **`install --phone` names the app's releases in the FSB repository** as the place to get the APK. It named the app's old repository.
- **Results without indentation.** Every success result was JSON indented by two spaces. It is now JSON without indentation, for every client and in both modes, with the same fields; recorded results come to about 17% fewer characters. Error texts are unchanged.
- **A smaller tool list.** A client is sent every tool's name, description and schema before its first call. That list is about 23% smaller, from 137,500 to 106,000 characters, with the same 72 tools and the new arguments above. The text many tools repeated (tab ownership, `tab_id`, `visual_reason`, `client`, `is_final` and `change_report`) is now a few words on each tool.
- **Server instructions.** The server now sends MCP `instructions` when a client connects: the rules for tabs, focus, the visual-session fields and `change_report`, each stated once.

### Compatibility and update

- `run_task` works in Chrome again from FSB extension 1.1.0, with the provider and model set in the extension. Extensions 0.9.99 and 1.0.0 run MCP-only and refuse it with `capability_unavailable`, as before. Safari refuses it in every version: FSB for Safari 1.1.0 has the autopilot, but only its own user starts it, from the bar on the page. The server answers a `run_task` for Safari itself, now with "run_task is not available in Safari" and the direct tools to use.
- Existing tool names and arguments, server identity, dependencies and the messages to a browser are unchanged. Five tools gain optional arguments. `list_browsers` answers with the new phone fields above.
- With extension 1.0.0 this server works as 1.0.0 did, except that the `click` description names the 1.1.0 choice while the 1.0.0 extension still takes the last match on the page.
- Every released version of FSB for Android sends the reason. A phone that was out of reach when it was unpaired cannot, and is listed as `not_connected`, as before.
- A server of version 1.0.0 may keep running beside this one. Why a pairing ended is kept in a new file, `~/.fsb/phone-endings.json`, which 1.0.0 never opens; `~/.fsb/phone-auth.json` keeps the format 1.0.0 reads, and to 1.0.0 the pairing has run out. The new file holds no secret, and is made the first time a phone ends its pairing.
- A phone says its name when it connects. An app from before its first release in this repository does not: it is listed by its model while it is connected, and with `deviceName: null` while it is away. The names are kept in `~/.fsb/phone-names.json`, which 1.0.0 never opens either, and each goes when its pairing is removed.
- Merging this release into `main` automatically publishes `fsb-mcp-server@1.1.0` and creates the `mcp-v1.1.0` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v1.0.0"></a>

## 1.0.0 (2026-12-11)

Major release in which refusals carry advice that fits them, a client can mark which tool calls belong to one task, the site guide tool is retired, a bare `install` sets up every agent it detects, `install` gives each agent the FSB skill, T3 Code joins the install targets, and a nearby Android phone can be driven like a browser, released alongside FSB extension 1.0.0. Nothing breaks for clients: every tool keeps its name and arguments, one tool is added, and two gain optional arguments. The jump from 0.95.0 is a numbering choice that matches the extension: versions still compare part by part, so every 0.x helper counts as older and is refreshed.

### Fixed

- **`close_tab` on the active tab says why.** The refusal was reported as "Detected: Page navigation", with advice to read the page again and retry, which fails the same way. It now reads "Detected: Active tab guard", and the next action says to pass `allow_active: true` only to close the active tab on purpose.
- **Capability refusals say what to do.** `invoke_capability` and `search_capabilities` refusals were reported as a bare `RECIPE_*` code under "Page navigation", with advice to read the page again. They now read "Detected: Capability", with the code and the extension's reason in Why, and the extension's advice as the next action: the site to open after `RECIPE_ORIGIN_MISMATCH`, where the user gives consent, or the DOM tools to continue with. Without advice from the extension, the next action is to continue with `read_page`, `click` and `type_text`.
- **Refusals the server has no case for pass on the extension's advice.** They kept "Refresh page state with read_page or get_dom_snapshot, then retry." even when the extension said what to do. The extension's hint now comes first, unless it is one of the generic hints its routes send when they have nothing specific to say; those keep the old advice.
- **`go_back` and `go_forward` with no page to go to.** `navigation_unavailable` is now read as a code, not by the words of its sentence, and the next action is to `navigate` to the page wanted.
- **The Cursor install link from `setup` follows the link format.** It sent the server config as plain JSON, wrapped in the server's name, where the format calls for the server config alone, base64-encoded, with the name in its own parameter. It now does that.
- **Antigravity is no longer taken for Gemini CLI.** Antigravity keeps its configs in `~/.gemini`, the folder that also holds Gemini CLI's `settings.json`, so `install --list`, `install --all` and the client list sent to the extension reported Gemini CLI as detected on any machine with Antigravity. Gemini CLI now counts as detected only when `~/.gemini/settings.json` exists.
- **`uninstall` names the Claude Code registrations it keeps.** It removes only the `fsb` registration `install` adds, `npx -y fsb-mcp-server@latest` in the user scope. Any other FSB registration (another command, another name, or one for a project) stayed without a word, and `uninstall --all` still counted Claude Code as a client FSB was removed from. Each kept registration is now named with the command that removes it, and Claude Code counts as removed only when FSB's own registration or files went and no other registration or marketplace plugin is left. With nothing of FSB's there, it reads "FSB not configured in Claude Code", as the file-based clients do.
- **Safari is given longer to say which install it is.** The hub gives a new browser socket 4 seconds to send its state frame, and attaches one that has not under a legacy name, which it keeps until the browser reconnects. FSB for Safari 1.0.0, just started by Safari, sent the frame later than that and was listed as `safari-legacy` instead of `safari-` and its install. A Safari socket now has 30 seconds, which runs past its first 25-second keepalive, where the frame is sent again. Chromium browsers keep 4 seconds. As before, a socket is not listed until it is attached.
- **A `pair --reset` is no longer undone by a write at the same moment.** A browser pairing for the first time just then could write back the session the reset had revoked. The FSB processes that write the browser pairing file (`~/.fsb/bridge-auth.json`) now take turns.

### Added

- **Android phones.** The server can drive a nearby phone that runs the [FSB for Android](https://github.com/fullselfbrowsing/FSB/tree/main/android) app, over the USB cable or the same Wi-Fi. A paired phone is an entry in `list_browsers` with `kind: "android"`, and most tools work on it under the names they have for a browser. A phone is never chosen by default: a call reaches it only when it, or its session, names it. The 16 tools that make sense only in a browser are refused there with `TOOL_NOT_ON_PHONE`, and nothing is sent. See [Android phones](docs/android.md).
- **`pair_phone`.** The new tool shows a single-use code that pairs a phone, so the server registers 72 tools, up from 71. In a terminal, `pair --phone` prints the same code, `pair --phone --forget <name>` removes a pairing, and `install --phone --apk <path>` installs the app over adb first. The `phone-automation-guide` prompt tells an agent how the tools read on a phone.
- **A field's ref for a phone's vault.** `fill_credential` takes optional `ref` and `username_ref`, and `use_payment_method` takes optional `ref` and `fields`, naming the fields to fill on a phone. A browser is never sent them.
- **`TAB_HIDDEN`.** When the extension finds an element unrendered because its whole tab is hidden, the refusal reads "Detected: Tab visibility" and says to bring the tab forward with `switch_tab` and `active: true`. Reading the page again does not change it.
- **`DIALOG_OPEN`.** A call refused while a JavaScript dialog is open on the tab reads "Detected: Page dialog", with how to answer the dialog: `press_key` Enter accepts it, `press_key` Escape dismisses it, and `insert_text` fills a prompt before Enter. The dialog's own text never decides the label.
- **Task accounting.** A client that tracks a whole task can send an ID of up to 128 characters in a tool call's `_meta["fsb/task-id"]`; the SDK's related-task ID is read the same way. After its final response, the client can send `notifications/fsb/task-completed` with that `task_id`, `all_tools_observed`, `non_fsb_tool_count` and, optionally, the task's token `usage`. Both are optional and live outside the tool arguments, so the model sends nothing new. The server keeps each call's task ID with that call alone, adds accounting fields to its bridge messages (`accountingAgent`, `accountingTool`, and, when they apply, `accountingTask`, `accountingDelegation` and `accountingCall`) and forwards a completion to the extension as `mcp:task-accounting`. The server sends nothing over the network itself. FSB extension 1.0.0 uses these to build task reports, which it sends only while usage reporting is on. [scripts/session-tokens/README.md](https://github.com/fullselfbrowsing/FSB/blob/main/scripts/session-tokens/README.md) describes the notification.

- **A bare `install` sets up every detected agent.** `npx -y fsb-mcp-server@latest install`, with no platform flag, finds the agents on the machine and installs to each of them. A file-based agent counts as detected when its config file, or the folder that holds it, exists; Gemini CLI counts only when `~/.gemini/settings.json` exists, because Antigravity keeps its configs in `~/.gemini` too; Claude Code counts when its `claude` command answers. The run lists what it found, writes each config, and ends with one summary and the names of the agents it did not find. With none detected it sets up the helper and prints the usage, as before. `--dry-run` previews the whole run. `install --<platform>` and `install --all` work as they did.
- **The FSB skill for every agent with a skills folder.** `install` wrote the skill for Claude Code only. It now also places the plain skill folder, `fsb/`, in the user-level skills folder each agent's documentation names: `~/.agents/skills` for Grok Build (formerly Cursor), Codex, Zed, Gemini CLI, Goose, OpenCode, Roo Code, Kilo Code and Amp, `~/.cline/skills` for Cline, `~/.copilot/skills` for VS Code, and `~/.gemini/config/skills` for Antigravity. One copy in `~/.agents/skills` serves every agent that reads it. The installer records what it wrote in `fsb/.fsb-install.json`: a reinstall replaces only those files, a file you edited stays, and a folder another tool linked in is left alone. `uninstall --<platform>` removes the skill once no other agent that reads the same folder still has FSB. Claude Desktop, Continue, Amazon Q, BoltAI and the instruction-only targets get the server alone. A skill that cannot be written is a warning and never fails the client install. `install --list` marks the agents that get the skill.
- **T3 Code.** `install --t3-code` adds FSB to the server list T3 Code gives every agent it runs: `mcpServers` in `~/.t3/userdata/settings.json`, or under `T3CODE_HOME` when that is set. A bare `install` finds T3 Code when its `userdata` folder exists. The entry is written in the shape T3 Code saves it in, so an install after T3 Code has rewritten the file finds nothing to change, and a server switched off with `"enabled": false` stays off. T3 Code's other settings are kept, and a settings file the installer cannot read is left as it is. The skill goes to `~/.agents/skills`, which Codex, Grok Build and OpenCode read; T3 Code has no skills folder of its own.

### Changed

- **`--no-skill` covers every agent.** It configured Claude Code with the standalone server. It now also keeps `install` from writing the skill folder for the other agents.
- **Cursor is listed as Grok Build (Cursor).** Cursor was renamed Grok Build, and the installer's messages, `install --list` and `setup` now use that name. The `--cursor` flag, `~/.cursor/mcp.json` and the skill folder are unchanged, because the renamed desktop app still reads them. The FSB skill's label table now tells the desktop app, which keeps the `Cursor` label, apart from Grok Build in the terminal, which uses `Grok`.
- **The catch-all reads "Page state".** A refusal without a label of its own read "Detected: Page navigation", which pointed at navigation after a stale selector or a blocked script. It now reads "Detected: Page state". "Page navigation" stays with a URL that did not load, a history step with no page to go to, and a missing active tab.
- **Site guides are reserved.** `get_site_guide` and the `fsb://site-guides` resource return a null guide for every domain, and their descriptions say so. `search_memory` no longer points to `get_site_guide`. The tool keeps its name and arguments.

### Compatibility and update

- Existing tool names and arguments, server identity and the versions of existing dependencies are unchanged. One dependency is new: `qrcode` 1.5.4, which draws the phone pairing code. The bridge gains one message type for the extension, `mcp:task-accounting`, and the accounting fields above on the messages the server already sends.
- FSB extension 0.9.99 already sends the `close_tab`, history and `RECIPE_*` codes, so its refusals get the new labels with this server's own advice. The advice that names a site, a consent setting or the history step comes from FSB extension 1.0.0, as do `TAB_HIDDEN` refusals.
- With no phone paired, the server opens no port it did not open before. The Wi-Fi listener on 7227 and the cable listener on 7228 open only while a phone is paired or a pairing code is waiting, and `--no-lan` keeps the Wi-Fi one closed. Phone pairings are kept in `~/.fsb/phone-auth.json`; the browser pairing file is unchanged.
- FSB extension 0.9.99 ignores the accounting fields and refuses `mcp:task-accounting` as an unknown message type. The server sends that message only when a client sends `notifications/fsb/task-completed`.
- A bare `install` used to set up the native helper and print the usage. A script that ran it for the helper alone now also configures the agents it detects; `install --native-host` sets up the helper alone.
- Merging this release into `main` automatically publishes `fsb-mcp-server@1.0.0` and creates the `mcp-v1.0.0` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v0.95.0"></a>

## 0.95.0 (2026-11-27)

Minor release in which `install` sets up FSB's local helper, the server keeps it current, uninstalling the last client removes it, the local agent service becomes the extension's hub, one server drives every browser and profile the extension is in, the vault tools wait for FSB to ask the user on the page, and a new `settings` tool reads and changes the extension's settings, released alongside FSB extension 0.9.99. The jump from 0.11.5 is a numbering choice only: versions still compare part by part, so every 0.11.x helper counts as older and is refreshed.

### Added

- **`install` sets up the native messaging host.** `install --<client>`, `install --all`, and a bare `install` with no client flag now register FSB's local helper, `io.github.fullselfbrowsing.fsb_native_host`, once the client configs are written. A separate `install --native-host` is no longer needed before the extension can start the local agent service. The helper is registered in each browser whose user profile has FSB installed, or in Chrome when FSB is found in none of them. `--extension-id` passes through, `--dry-run` previews the step, and a helper problem is printed as a warning without failing the client install. A bare `install` sets up the helper and then prints the usage.
- **`--no-native-host`** writes only the client config and stops the automatic refresh. A later `install` without the flag turns both back on.
- **FSB's server keeps the helper current.** When an MCP client starts the server from a published package, the server runs `install --native-host --ensure --quiet` in a detached process that writes nothing to the client's stdio. It refreshes a registered helper that is older than the running package or whose pinned Node.js is gone, and keeps the extension ID the helper was registered with. It never registers a helper that is not installed and does nothing after you removed the helper or passed `--no-native-host`. A server started from a source checkout never touches the installed helper, and `FSB_NATIVE_HOST_AUTO=0` in the client's MCP server environment turns the check off. Whether to republish is decided by inspecting the installed helper. Failed refreshes back off, and the backoff resets when the package version, the Node.js path or the set of browsers changes.
- **Refreshes swap the helper without a broken window.** The new copy is published beside the old one, the local agent service is asked to stop and does so only while idle, and the two directories are then swapped. The service says on its `/health` endpoint that it watches for that request, and the installer goes by that rather than by version numbers. A local agent service from an earlier version cannot see the request. It is stopped with SIGTERM only once the process listening on port 7226 is confirmed to be the installed helper's and shows no open MCP session, no running tool call and no child process, such as a delegated agent; until then the refresh waits and retries later. From before the stop request until the old directory has moved, the installer holds the native host's own wake lock inside it, which every native host version honors, so the browser cannot start the old copy again in between. A lock with a heartbeat lets only one install, refresh or uninstall run at a time. It is not taken from a holder that is still running just because its heartbeat looks old, as after a laptop sleep, and every step re-reads it before moving or deleting a directory. The next run cleans up whatever an interrupted one left behind.
- **The local agent service becomes the extension's hub.** A stdio server that finds the local agent service ready on port 7226 now joins it as a relay instead of binding port 7225. If a stdio server already holds the port, the service asks it to hand the port over, signing the request with the bridge pairing secret. The stdio server hands over only when nothing is in flight. It keeps the extension and the other relays connected until the service is listening, so a request in progress is never cut short and no other relay can take the port first. After that it finishes what it still carries for at most 30 seconds, or hands over at once if the extension disconnects, and answers a new delegated run that arrives meanwhile with a retryable error, since the run could not reach the browser yet. A refusal that may pass, such as a `/health` check that timed out while the service was starting, makes the service ask again later, backing off to five minutes. Requests the hub answers itself still never leave the hub. A hub from an earlier version ignores the request and keeps the port, and an earlier relay reconnects to the service on its own.
- **One helper can serve several browsers.** A current helper can gain a registration for another browser with the same extension ID. `uninstall --native-host --browser <name>` removes only that browser's registration, and the helper's files go with its last registration.
- **The vault tools wait for FSB to ask the user on the page.** `fill_credential` and `use_payment_method` send `vaultProtocol: 2` and wait up to 260 seconds, where they waited 15 and 125. That gives FSB extension 0.9.99 time to ask in its credential sheet on the page: for the vault PIN when the vault is locked, for a login the user types when nothing is saved for the site (and a new PIN when saving it creates the vault), and for the user's approval of a card fill. Logins and cards live in the FSB vault built into the extension, a KeePass (KDBX 4) database on the user's device; this server stores nothing and gains no dependency for it, and secret values never pass through it. `list_credentials` and `list_payment_methods` wait 15 seconds and never ask; on a locked vault they fail with `vault_locked`, and the advice sends the agent to the fill tools.
- **`fill_credential` reads the sign-in page first.** Its description says what an agent now meets: a login can fill a site PIN, a customer number, a memorable word, a security answer, a date of birth or a postcode as well as the user name, password and code; a two-step sign-in reports `step: "identifier"`; a page with no sign-in field fails at once with `fill_failed` and `reason: "no_login_fields"`; a step only the user can take fails with `reason: "needs_person"` and a `needsPerson` list; and `unfilled` names fields left empty. Each of these reasons, and `page_changed` with `reason: "fields_changed"`, gets its own advice, and the error's JSON tail carries `needsPerson`, `unfilled` and `step` (names only, never values). The tool's schema is unchanged.
- **`settings`, one tool for the extension's settings.** No arguments returns every setting as one compact JSON line; `key` returns one with its type, whether it is writable and its range or allowed values; `key` and `value` change it (`value` is a string, and JSON booleans and numbers are accepted). The extension owns the list, so a new setting needs no change here. Failures are typed `SETTING_*` codes with a hint: an unknown key, a read-only key (API keys and endpoints, and the unsafe direction of six one-way safety switches), an invalid value with what is allowed, a provider that is not ready, a write from a delegated autopilot run, or an extension that predates the tool (`SETTING_UNSUPPORTED`). A write sends its value only after the extension reports the key writable, so a refused API key never leaves this process. The tool skips the task queue and is not in the extension's autopilot tool list.
- **Every browser and profile on one server.** The bridge hub keeps one browser per install (one extension in one profile) instead of one extension socket. Each Chrome profile that has the extension, other Chromium browsers running it and Safari are attached at once. Before, whichever profile connected first held the bridge and every other was refused.
- **Browsers are named after their install.** Each is known by a key such as `chrome-4187c196`, taken from the install ID the extension has made once per profile since 0.9.92. The key is the same after a reconnect, a browser restart or a new hub. The installed extension needs no update.
- **`list_browsers`.** A new read-only tool lists every attached browser: the `browser` value that names it, its kind, extension ID and version, windows, tabs, the tab in front there, whether it is paired, which one the session is in, and where a call that names none would go. It registers no agent and does not move the session. A browser that was turned away is listed with the reason. The tool count is now 70.
- **Profiles by name.** `list_browsers` gives each Chromium browser its `browserName` (Chrome, Edge, Brave or Chromium), its `profileName` as the browser shows it in its profile menu, and its `profileDirectory`, which tells apart two profiles with the same name. It also lists under `otherProfiles` the profiles that have FSB installed but are not connected, with the reason, such as another build of the extension. The server reads these from the browser's own files on its machine: the profile names in `Local State`, never the account fields beside them, and FSB's own storage and install folders. Nothing is written or sent anywhere, and a failure only leaves the names out. Chrome, Edge, Brave and Chromium are covered on macOS, Windows and Linux, and `FSB_PROFILE_NAMES=0` turns the lookup off. The extension needs no update.
- **An agent chooses its browser.** `open_tab`, `list_tabs` and `run_task` take an optional `browser` argument: a value from `list_browsers`, or a kind (`"chrome"` or `"safari"`). Every other tool follows the tab it names, or the browser the session is in, so naming a browser once is the switch. A read-only tool such as `read_page` goes to its tab's browser without moving the session there. A kind means the browser of that kind the session is in, and otherwise the default among them. `FSB_BROWSER` in a client's MCP config sets where its sessions start, which keeps one client in one profile while another works elsewhere.
- **One agent identity per browser.** A session registers separately in each browser it uses and keeps separate tab ownership there. A retry after `AGENT_NOT_REGISTERED` stays in the browser the call was sent to.
- **Results say where they came from.** With more than one browser attached, every result carries `browser`, and `list_tabs` adds `browsers`. With one browser nothing changes.
- **`BROWSER_NOT_CONNECTED`, `AMBIGUOUS_TAB_BROWSER` and `BROWSER_CHOICE_UNAVAILABLE`.** A call that belongs to one browser is refused when that browser is away. It is never sent to another.
- **A delegated run starts in the profile that started it.** The reverse-channel handler is told which browser a request came from, and the run's agent session starts there. A hub that forwards the request to a relay sends the browser in a `relay:ext-route` frame first; `ext:request` itself is unchanged. A provider whose MCP entry carries no headers is given the browser in its endpoint URL.
- **An HTTP session can name its start browser in the endpoint URL** (`/mcp?browser=chrome-4187c196`), since one HTTP server answers many sessions and cannot give each an environment.
- **`status` and `doctor` list every attached browser**, one `Browser <name>:` line each, and any browser that was turned away, with the reason. `--browser <name>` chooses which one the detailed lines describe.
- **Safari's `Origin` is accepted.** `safari-web-extension://` joins the bridge's origin allowlist, and Safari's extension ID (a bundle ID, not 32 letters) is accepted in its state frame.
- **`install --claude-code` installs the skill as the Full Self Browsing plugin.** With a Claude Code that loads plugins from its skills folder, the installer writes the agent skill and a pinned `fsb` server to `~/.claude/skills/fsb` as one plugin, `full-self-browsing@skills-dir`, and records what it wrote so a later install upgrades it and `uninstall --claude-code` removes only its own files. When the marketplace plugin `full-self-browsing@full-self-browsing` (from `fullselfbrowsing/fsb-claude-plugin`) is installed, it uses that one and removes its own copy. `--no-skill` keeps the standalone server.

### Changed

- The server registers 71 tools, with `settings` and `list_browsers`.
- **A browser without the built-in autopilot answers `run_task` plainly.** FSB extension 0.9.99 runs MCP-only in Chrome, as the Safari build does, and refuses `run_task` with `capability_unavailable` and advice to use the direct tools. The server passes that answer through as the error text instead of the generic recovery advice. `replay_session`'s description no longer promises a side-panel approval card: while FSB runs MCP-only the replay starts at once, and `get_session_detail` follows it.
- **Every tool declares a title and behavior hints.** Each of the server's tools now advertises a human-readable `title` and the `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` annotations in `tools/list`. Hosts such as Claude Code may run read-only calls like `read_page` and `get_text` in parallel, since none of them moves the session to another browser (`list_tabs` is not read-only: a `browser` named on it does), and may ask for confirmation before destructive tools such as `click`, `type_text`, `execute_js`, or `use_payment_method`. The hints are set in one place, `src/tools/annotations.ts`, and `tests/mcp-tool-annotations.test.js` fails when a registered tool has no entry.
- **Manual-tool logs list parameter names, not values.** The stderr line each browser action writes now records the tool, the extension verb, and the parameter names (`paramKeys=selector,text`). It no longer copies parameter values, so typed text, URLs, and `execute_js` code stay out of MCP host logs.
- **Dependencies are updated for current advisories, and Node 18.20 stays supported.** `@modelcontextprotocol/sdk` moves from 1.29.0 to 1.32.2, `ws` from 8.19.0 to 8.23.0 and `smol-toml` from 1.6.1 to 1.9.1. Within their ranges, `cross-spawn` (7.1.2), express, body-parser, proxy-addr, hono, qs, path-to-regexp, fast-uri, ip-address, express-rate-limit and type-is are refreshed. Two overrides keep every bundled package at the top level and on Node 18: `@hono/node-server` stays on 1.19.19, because 2.x needs Node 20, and the SDK takes `content-type` 2.1.0, as express does. `npm audit --omit=dev` reports two remaining advisories that FSB does not reach: GHSA-mrhx-c7xc-m3w5 in zod 3, fixed only in zod 4, where the input comes from a local MCP client because both servers accept loopback connections only; and GHSA-rmxm-3fg6-px4f in `@hono/node-server`'s `serveStatic`, which FSB never calls.
- **Tool descriptions match what the tools do.** `drag_variable_speed` describes the straight drag with a random pause between steps that the extension performs, for range sliders, carousels and swipe gestures, without the earlier claims about an ease-in-out curve, human-like movement, CAPTCHAs and bot detection, and `drag` refers to it the same way. `complete_task`, `partial_task` and `fail_task` no longer mention the retired `start_visual_session`; their `session_token` stays in the schema for older clients. The `client` field on action tools names the label shown in the page's status pill instead of an internal version and source path.

- **`uninstall` removes a helper nothing needs.** After removing the client entries, `uninstall --<client>` also removes the helper when it was set up by `install`, no other FSB client config can be found, and the browser extension has never run a delegated agent through it, as recorded in the local agent service's delegation log under `~/.fsb/agent-runtime`. A connection test or sign-in does not count. Otherwise the helper stays, and the command says why and how to remove it anyway. A client config that cannot be read counts as still using FSB, and clients that only print setup instructions are listed as unchecked. `uninstall --all` removes the helper when it was set up by `install` and the extension has not run a delegated agent through it.
- `uninstall --native-host` and `uninstall --all` record that you removed the helper, so the automatic refresh stays off until the next `install`.
- `uninstall --native-host` refuses a registration of FSB's own whose helper files were deleted by hand, for any extension ID, instead of reporting that nothing is installed. A registration FSB does not own is still left alone.
- The helper records whether it came from `install` (`auto`) or `install --native-host` (`explicit`) in `provenance.json`, next to its install receipt. The receipt itself keeps the exact format earlier versions read, so an earlier package version can still repair or remove the helper. A helper installed by an earlier version has no record and counts as explicit, so uninstalling a client never removes a helper you installed yourself.
- An installed helper older than the running package is now refreshed instead of being refused as a version mismatch. A helper whose files fail their integrity check is refreshed only when its marker and receipt agree and only the launcher differs. Helpers FSB does not own, and split or invalid installs, are still never changed; `doctor` reports them.
- An `install --native-host` for a second browser adds that browser's registration instead of being refused as a cross-target request.
- An `install --native-host` for another extension ID replaces a helper that `install` set up on its own for the Web Store ID when no browser profile has the Web Store build, for example while only an unpacked build is installed. A helper set up for any other ID is kept, because an unpacked build cannot be detected and may still use it. A helper installed with `install --native-host`, one an installed extension still uses, and one newer than the running package are still refused as owned by another extension. A replacement that stops after removing the old helper, or some of its registrations, says it was only partly replaced, and running the same install again finishes it.
- `fill_credential` accepts an optional `credential_id` from `list_credentials`, at most 140 characters. When several logins match, the call fails with the candidates (id, title, username, and group) to choose from.
- `use_payment_method`'s `payment_method_id` is optional and capped at 140 characters. Without it, the user chooses the card in FSB's prompt on the page. FSB still approves every card fill itself, now in that prompt on the page instead of its side panel, and the tool asks the agent to say in the conversation which merchant it is filling a card for, and which card if it picked one.
- The four tool descriptions name the FSB vault and the fields it returns: for logins id, title, site domains, username, group, and whether a one-time code is saved; for cards id, title, brand, last 4, cardholder name, and expiry month and year.
- Each vault error keeps its own code (`vault_*`, `credential_*`, `payment_*` and `payments_*`, `card_*`, `multiple_credentials`, `page_changed`, `merchant_changed`, `invalid_request`, or `fill_failed`) and gets its own advice, which ends with "Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text." `vault_sheet_open` tells the agent to wait while FSB asks the user on that tab, and `vault_field_protected` (from `set_attribute` on a field holding a value FSB filled) to leave the field as it is. The plain-text errors of FSB extension 0.9.95's vault map to the same codes.
- An extension socket becomes a browser when its first state frame says which install it is, about a tenth of a second after it connects. A socket that has sent none after 4 seconds is attached as an older build, named after its extension ID (`chrome-legacy-badgafnf`).
- Only a second socket from the same install contests a slot, and it wins only when paired, as before. Another profile is never displaced.
- Every attached Chromium browser runs the same extension ID. A second ID is turned away while the first is attached, as it was when the hub held one extension, and is listed by `status`, `doctor` and `list_browsers` with the reason until it stops trying. One Safari install attaches at a time.
- A browser's name is never given to another install while the server process lives.
- A call that names no browser goes to a Chromium browser before Safari, whatever either reports. Among those, it goes to the one focused most recently once each reports focus, and until then to one with a window open before one without, then the one attached longest. Safari is used when a call names it, or when no Chromium browser is attached: a Safari Origin is random and its frames are self-reported, so another Safari extension that claims focus must not be handed these calls. A worker restart does not move the default.
- One browser disconnecting fails only the calls it was holding. Before, every pending call was rejected. The rejection message is unchanged, so `sw_evicted` recovery still arms.
- A reply is accepted only from the browser the request went to.
- Each browser has its own liveness timer. Registering or reaping one no longer touches another's.
- `stop_task` and `get_task_status` go to the browser running the session's task, and the `sw_evicted` snapshot is read from that browser. Trigger lookups go to the browser the trigger was armed in. Their reconnect waits end when that browser is back, not when any browser is.
- Pairing closes any attached browser whose extension ID is not the paired one, so the result is the same whichever connected first. Other profiles of the paired extension stay.
- The hub holds at most 16 browsers.

### Compatibility and update

- `install --native-host` and `uninstall --native-host` keep working as the explicit install, repair and removal commands. The extension's repair command, which passes `--extension-id` for unpacked builds, is unchanged.
- The first server start after updating refreshes a helper staged by an earlier package version. That version's local agent service cannot see the stop request. While it shows an open MCP session, a running tool call or a child process, the refresh leaves it alone and retries later. Once it shows none, the refresh stops it with SIGTERM: on macOS and Linux it runs its normal shutdown, which cancels any delegated run it still has, and on Windows the signal ends the process at once.
- Removing FSB in a client's own settings, or by editing its config by hand, is invisible to the installer, so the helper stays until `uninstall --native-host` removes it.
- FSB extension 0.9.99 opens no sheet for a vault request without `vaultProtocol: 2`, as an earlier server sends it. A login answers at once: a locked vault fails with `vault_locked`, and a site with nothing saved with `credential_not_found`. A card fill needs `payment_method_id` and waits for the user to approve it in FSB's side panel. FSB extension 0.9.95 answers this server from its own PIN vault and needs `payment_method_id`.
- Whichever server binds port 7225 first is the hub. Until every MCP client on a machine runs this version, an older hub means one browser. A current client behind it gets `"choice": false` from `list_browsers`, which names that browser as a current hub would. A session that was working in that browser carries on; one tied to another profile is refused with `BROWSER_CHOICE_UNAVAILABLE` and is not moved.
- A client from before this version that connects to a current hub names no browser. The hub gives it one on its first call and keeps it there, through a worker restart too. If that browser stays away for a minute, the client is told a browser is connected again and is given the one that is left.
- Extensions older than 0.9.92 send no install ID. All profiles of such a build share one slot, as they did.
- `relay:hello` is unchanged. `relay:welcome` and `relay:state` gain `browsers`, `refusedBrowsers` and `hubVersion`, which older clients ignore, and a hub may send `relay:ext-route`, which they also ignore.
- The shared tool registry changes only in tool descriptions, and its SHA-256 pin moves with them. `list_browsers` and the `browser` argument live in the MCP registration layer and are not forwarded to the extension.
- One extension ID is served at a time, paired or not, so a development build and the store build cannot be attached together. That was already so. Serving several IDs needs the native host to vouch for more than one, which it does not yet do. Safari attaches beside Chromium while nothing is paired, and cannot be paired yet, so delegated runs there are not available.
- Pair it with FSB extension 0.9.99, released alongside it.
- Merging this release into `main` automatically publishes `fsb-mcp-server@0.95.0` and creates the `mcp-v0.95.0` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v0.11.5"></a>

## 0.11.5 (2026-10-18)

Patch release making Cline and Antigravity officially supported install targets, checking Grok Build by capability instead of an exact version, and removing three tools that did nothing useful, released alongside FSB extension 0.9.95.

### Fixed

- **`install --cline` writes the file current Cline reads.** Cline's VS Code extension, JetBrains plugin, and CLI share `~/.cline/data/settings/cline_mcp_settings.json`, and Cline imports its older VS Code extension-storage file only once, on upgrade. The installer still wrote the old file, so on an upgraded Cline it reported success and FSB never appeared. It now targets the shared file, honors `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR`, and `CLINE_DIR` the way Cline does, and uses the old file only when no shared settings directory exists.
- **Long tool calls finish in Cline.** Cline applies one fixed timeout to every MCP request, 60 seconds unless configured, and does not extend it on progress notifications, so `run_task` was cut off. Cline entries now set `timeout: 1800` (seconds).
- **Installing into an empty config file works.** Antigravity creates its `mcp_config.json` empty, and the installer failed to parse it. An empty or whitespace-only config file is now treated as an empty config.
- **A Cline path override never falls back to the legacy settings file.** When `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR`, or `CLINE_DIR` pointed at a directory that did not exist yet, detection chose the legacy VS Code settings file, which stays on disk after Cline imports it, so `install --cline` reported success after editing a file the configured Cline never reads. An override now names the only candidate: the installer reports the missing directory, and `install --all` skips Cline as not detected.
- **Reordered config keys count as already installed.** Reinstalling compared serialized JSON, so it rewrote Continue and Cline configs whose only difference was property order.

### Changed

- Reinstalling into Cline keeps the `timeout`, `disabled`, and `autoApprove` settings Cline stores on the `fsb` entry, so `install --all` no longer resets a Cline user's auto-approved tools.
- `setup` prints a Cline section with the settings path and entry.
- **`install --antigravity` replaces `install --windsurf`.** It writes `~/.gemini/config/mcp_config.json`, the global file current Antigravity releases read, and falls back to `~/.gemini/antigravity/mcp_config.json` for older releases when `~/.gemini/config` does not exist. `setup` prints an Antigravity section in place of Windsurf's. `--windsurf` is no longer a flag, and `install --all` and `uninstall --all` no longer touch Windsurf configs; an `fsb` entry already in one keeps working until it is removed by hand.
- Action tools accept `Muse`, `Grok Bot`, and `Dots` as `client` labels and no longer accept `Windsurf`.
- Every published tool count (both READMEs, extension onboarding, showcase pages and their translations, and the `llms` files) is now checked against the tools the built server actually registers. `tests/mcp-version-parity.test.js` fails when any of them disagrees, so the count can no longer drift.
- **Grok Build is accepted by capability, not version.** The exact upstream-version pin is replaced by the stable `grok-acp-v1` integration contract: protocol capabilities, private configuration, strict sandbox startup, and executable identity are verified before a CLI is accepted, including future major versions.
- Discovery and task preflight share the same semantic isolation checks. Harmless metadata, description, and ordering additions no longer invalidate a compatible CLI; enabled external customizations and unexpected authority remain blocked.
- ACP probes wait for their responses before closing stdin, tolerate bounded additive protocol metadata, and keep explicit OAuth sign-in. Updating FSB-owned profile files preserves private credentials and session journals.
- Concrete capability, isolation, sandbox, protocol, and binary-change refusals survive through doctor, connection tests, and schema-2 compatibility snapshots.

### Removed

- **`start_visual_session`, `end_visual_session` and `back` are no longer registered.** The two visual-session tools have only returned a `TOOL_REMOVED` error since 0.9.0, and `back` duplicated `go_back`. The server now registers 69 tools. A client that still calls one of these names gets its MCP host's unknown-tool error; use `go_back` for history navigation.
- The `TOOL_REMOVED` typed error is gone along with the stubs that returned it.

### Compatibility and update

- Server identity, capabilities, bridge contracts, and dependency versions are unchanged, and so are the schemas of the 69 tools that remain. `start_visual_session`, `end_visual_session`, and `back` are no longer registered (see Removed); use `go_back` in place of `back`. The installer, its `setup` guidance, and the accepted `client` labels changed. Pair it with FSB extension 0.9.95, which adds Cline and Antigravity to onboarding, labels their sessions, and accepts the same client labels.
- Cline users who installed with an earlier version should rerun `npx -y fsb-mcp-server@latest install --cline` so FSB lands in the shared settings file.
- Grok Build's **Verified** status and refusal reason codes need the matching FSB extension 0.9.95. The native helper stages its own package runtime, so rerun `npx -y fsb-mcp-server@latest install --native-host` after publication to pick up the new Grok checks.
- Merging this release into `main` automatically publishes `fsb-mcp-server@0.11.5` and creates the `mcp-v0.11.5` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v0.11.2"></a>

## 0.11.2 (2026-10-14)

Patch release adding the FSB dark logo to MCP server metadata.

### Added

- The unchanged dark logo is included in the npm package and advertised as a PNG data URI in server initialization metadata. Clients that support MCP server icons can display it after updating and restarting their MCP host.
- MCP Registry metadata references the matching hosted PNG at its original 1000×1000 size.

### Compatibility and update

- Extension compatibility remains FSB 0.9.92 or newer. Server identity, capabilities, tool schemas, installer configuration, and dependency versions are unchanged.
- Icon rendering depends on the MCP client; clients that ignore icon metadata keep their existing display.
- Merging this release into `main` automatically publishes `fsb-mcp-server@0.11.2` and creates the `mcp-v0.11.2` GitHub release. Later main pushes skip publication when the MCP version is already on npm; explicit MCP release tags remain supported.

<a id="v0.11.1"></a>

## 0.11.1 (2026-10-08)

Patch release accompanying FSB extension 0.9.92, with bridge reliability, action-delivery, and local HTTP fixes.

### Fixed

- **Bridge reconnection.** Unresponsive extension sockets are reaped so a stale connection no longer blocks a replacement. Hub and relay connections recover across service-worker restarts without duplicating tool delivery.
- **Shutdown and attachment diagnostics.** Closing the MCP host's stdio pipe shuts down the server. Pairing refusals, stale connections, revocations, and shutdown causes are recorded in bounded lifecycle diagnostics and explained by `doctor`, `status`, and health responses.
- **Action delivery.** Closed-tab and undelivered requests are distinguished from uncertain outcomes. Uncertain mutations are not repeated, and tool routing preserves selector, parameter, and ownership context.
- **IPv6 loopback HTTP.** Owned runtime references accept numeric IPv4 and IPv6 loopback endpoints. Non-loopback clients, disallowed Host headers, and requests carrying an Origin header remain rejected.

### Compatibility and update

- Use `fsb-mcp-server` 0.11.1 with FSB extension 0.9.92 or newer to receive the companion editing, Google Docs confirmation, and hung-navigation recovery fixes. Restart the MCP client or native host after updating.
- Package identity, CLI binaries, and existing MCP tool schemas are preserved. This version bump does not change dependency versions.
- Release preparation only: publishing `fsb-mcp-server@0.11.1` uses the `mcp-v0.11.1` tag workflow after the release commit is merged into `main`.

<a id="v0.11.0"></a>

## 0.11.0 (2026-07-15)

Milestone: FSB v0.9.91 terminal task-outcome handoff. Minor release that makes the existing `complete_task`, `partial_task`, and `fail_task` schemas callable through a dedicated bridge contract and records their confirmed outcomes in local MCP task memory.

### Added

- **Terminal task-outcome bridge contract.** Added the `mcp:task-status` wire route for `complete_task`, `partial_task`, and `fail_task`. The MCP server preserves the caller's agent identity, ownership token, optional `tab_id`, and client-authored summary while the extension applies its normal ownership gate before recording an outcome.
- **Callable lifecycle tools.** The three lifecycle schemas that already existed in the shared registry are now registered with bridge message builders. A canonical `fail_task` response remains `success:false` to describe the task outcome but is returned to the MCP client as a successful tool acknowledgement rather than being remapped as a transport failure.
- **Ordered memory handoff.** Terminal lifecycle calls serialize behind pending browser mutations so a completion, partial, or failure summary cannot overtake the action it describes. Handler-confirmed terminal responses are the only MCP-to-memory handoff; validation and ownership failures are not recorded.

### Compatibility

- `fsb-mcp-server` 0.11.0 requires FSB extension 0.9.91 or newer for the new `mcp:task-status` route. Upgrade the extension and restart the MCP host together; an older extension does not recognize terminal lifecycle messages from this package.
- Existing manual actions, trigger watchers, observability tools, installer configuration, and npm package identity remain compatible. No dependency versions changed.

### Anti-scope (NOT in 0.11.0)

- No automatic task summaries are synthesized by the MCP server. Only explicit, client-authored `complete_task`, `partial_task`, or `fail_task` calls create the terminal memory handoff.
- No publish or tag action is performed by this release prep. Final `npm publish fsb-mcp-server@0.11.0` remains user-gated through the `mcp-v0.11.0` release tag.

<a id="v0.10.0"></a>

## 0.10.0 (2026-06-17)

Milestone: FSB v0.9.90 trigger watchers. Minor release that adds the public trigger tool family while keeping the shared tool registry, dependency set, and existing browser action schemas additive.

### Added

- **Trigger Watchers tool family.** Added `trigger`, `stop_trigger`, `get_trigger_status`, and `list_triggers` for one-element watch flows from MCP clients. `trigger` arms a selector plus condition, `stop_trigger` cancels a watch, `get_trigger_status` reads one persisted watch, and `list_triggers` lists active or terminal watches visible to the calling agent.
- **Blocking and detached reporting.** `trigger` defaults to blocking mode with 30s `notifications/progress` heartbeats, a 120s default timeout, and a 240s safety auto-detach ceiling. `detached:true` returns immediately with the generated `trigger_id` so callers can poll status later. Blocking calls settle as `fired`, `timed_out`, `detached`, or a mapped error.
- **Live-observe and refresh-poll watch modes.** `live-observe` uses an in-page observer and pulse feedback without reload. `refresh-poll` reloads the owned tab in the background, reads the selector after the page is ready, and coalesces same-tab due watches into one reload while evaluating each trigger independently.
- **Rearm, hysteresis, and cleanup.** `rearm_on_fire:true` keeps a watch armed after a fire, with numeric hysteresis to avoid repeated fires on the same satisfied edge. Trigger snapshots clean up on TTL expiry, tab close, explicit stop, timeout, and owner release after reconnect grace.
- **Trigger runtime composition.** Same-tab opposite watch modes reject with `TRIGGER_TAB_WATCH_CONFLICT`; restricted or blocked pages write structured attention state instead of staging page text. Trigger concurrency is configurable in the extension control panel through `fsbTriggerCap` (default 8, range 1-64).

### Changed

- **Reverse-DNS rebrand.** `mcpName` / `server.json` `name` updated from `io.github.lakshmanturlapati/fsb-mcp-server` to `io.github.fullselfbrowsing/fsb-mcp-server` to match the GitHub org transfer (repository moved to `fullselfbrowsing/FSB`). The npm package name `fsb-mcp-server` is **unchanged**, so `npx -y fsb-mcp-server` and the bundled `fsb-mcp-server` / `fsb-mcp` bins keep working without modification. MCP clients that pin the reverse-DNS name in their config (e.g., `mcpServers["io.github.lakshmanturlapati/fsb-mcp-server"]` blocks) MUST update the key to `io.github.fullselfbrowsing/fsb-mcp-server`.

### Anti-scope (NOT in 0.10.0)

- No dependency bumps; `@modelcontextprotocol/sdk`, `ws`, `zod`, `strip-json-comments`, `smol-toml`, and `yaml` are unchanged from 0.9.2.
- No desktop, browser, email, SMS, or Slack push delivery. Trigger output is notify-only to the MCP caller; the caller decides any follow-up.
- No server-side monitoring, cross-browser-restart auto-resume, screenshot diffing, multi-element compound watchers, or auto-act-on-fire workflow engine.
- No publish or tag action is performed by this release prep. Final `npm publish fsb-mcp-server@0.10.0` remains user-gated.

<a id="v0.9.3"></a>

## 0.9.3 (2026-06-04)

Milestone: org-rebrand. Repository transferred from LakshmanTurlapati/FSB to fullselfbrowsing/FSB; reverse-DNS mcpName updated accordingly.

### Breaking changes

- **`mcpName` rebrand.** The MCP reverse-DNS identifier rename from `io.github.lakshmanturlapati/fsb-mcp-server` → `io.github.fullselfbrowsing/fsb-mcp-server` reflects the GitHub org transfer. The npm package name `fsb-mcp-server` is **unchanged**, so any client invoking the server via `npx -y fsb-mcp-server` (or the bundled `fsb-mcp-server` / `fsb-mcp` bin) continues to work without modification. MCP clients that pin the reverse-DNS name in their config (e.g., `mcpServers["io.github.lakshmanturlapati/fsb-mcp-server"]` blocks in Claude Desktop / Claude Code config) MUST update the key to `io.github.fullselfbrowsing/fsb-mcp-server`. Re-run the installer or update the client config manually.

### Anti-scope (NOT in 0.9.3)

- No protocol changes; the implicit visual-session contract (v0.9.0) is byte-identical.
- No dependency bumps; `@modelcontextprotocol/sdk`, `ws`, `zod`, `strip-json-comments`, `smol-toml`, and `yaml` are unchanged from 0.9.2.
- No new tools or schema-source edits (`mcp/ai/tool-definitions.cjs` untouched).

<a id="v0.9.2"></a>

## 0.9.2 (2026-05-16)

Milestone: FSB v0.9.69 follow-up. Patch release that coerces string-encoded numeric tool params (`tabId`, `tab_id`, `count`, `limit`, `topN`, etc.) so MCP clients that serialize integers as JSON strings can call the tools without being rejected at the schema gate.

### Fixes

- **Coerce string-encoded numeric params.** Some MCP clients (observed: Claude Code) serialize integer tool params as JSON strings on the wire. The server's Zod input schemas previously declared bare `z.number()`, so `mcp__fsb__switch_tab({ tabId: "695936610" })` and any other tool with a numeric field rejected with `Expected number, received string`. The `jsonSchemaToZod` translator (`mcp/src/tools/schema-bridge.ts`) now emits `z.coerce.number().finite()` for `'number'` and `z.coerce.number().int().finite()` for `'integer'`, both wrapped in a `z.preprocess` that maps `""` to `NaN` so empty-string never silently coerces to `0`. Seven hand-rolled Zod sites that bypass the translator received the same swap: `agents.ts:35` (back), `vault.ts:60` + `vault.ts:110` (fill_credential, use_payment_method), `visual-session.ts:50` (start_visual_session), `observability.ts:27/68/91` (limit, count, topN). PR #63 (commit `fae2aa01`).

### Anti-scope (NOT in 0.9.2)

- No dependency bumps; `@modelcontextprotocol/sdk`, `ws`, `zod`, `strip-json-comments`, `smol-toml`, and `yaml` are unchanged from 0.9.1.
- No protocol changes; the implicit visual-session contract (v0.9.0) is byte-identical.
- No new typed errors; the existing schema-failure error shape is preserved.
- No JSON-Schema-source edits (`mcp/ai/tool-definitions.cjs` untouched; byte-identity parity test stays green).
- Final `npm publish fsb-mcp-server@0.9.2` remains user-gated post-merge per the v0.9.0 / v0.9.1 precedent.

<a id="v0.9.1"></a>

## 0.9.1 (2026-05-16)

Milestone: FSB v0.9.69 follow-up. Patch release adding `Hermes` to the v0.9.36 shared MCP client allowlist so the implicit visual-session contract (v0.9.0) accepts `client: "Hermes"` without raising `BADGE_NOT_ALLOWED`.

### Fixes

- **Add `Hermes` to the MCP client allowlist.** Action-tool calls that pass `client: "Hermes"` previously rejected at the schema layer with the typed `BADGE_NOT_ALLOWED` error (see the v0.9.0 entry for the contract). `Hermes` is now an approved client label alongside Claude, Codex, ChatGPT, Perplexity, Windsurf, Cursor, Antigravity, OpenCode, OpenClaw, Grok, and Gemini. Closes #47 via PR #49 (commit `1512cb48`).

### Anti-scope (NOT in 0.9.1)

- No dependency bumps; `@modelcontextprotocol/sdk`, `ws`, `zod`, `strip-json-comments`, `smol-toml`, and `yaml` are unchanged from 0.9.0.
- No protocol changes; the v0.9.0 implicit visual-session contract (`visual_reason` + `client` required, sliding 60s window, `is_final: true` early-clear) is byte-identical.
- No new typed errors; `VISUAL_FIELDS_REQUIRED`, `BADGE_NOT_ALLOWED`, and `TOOL_REMOVED` retain their v0.9.0 shape.
- Final `npm publish fsb-mcp-server@0.9.1` remains user-gated post-merge per the v0.9.0 precedent.

<a id="v0.9.0"></a>

## 0.9.0 (2026-05-11)

Milestone: FSB v0.9.62 -- Implicit Visual Session Contract. BREAKING CHANGE: the explicit `start_visual_session` and `end_visual_session` MCP tools were removed; the visual session is now implicit on every action tool call via a required field bundle (`visual_reason` + `client`, optional `is_final`).

### Breaking changes

- **`start_visual_session` and `end_visual_session` removed.** Both tool names remain registered in the MCP server's `tools/list` response, but their handlers now short-circuit and return the typed `TOOL_REMOVED` error before any browser work is dispatched. The tool descriptions begin with `[REMOVED in v0.9.0]` and point at this CHANGELOG entry for the migration recipe.
- **Every MCP action tool (~36 tools) now requires `visual_reason` and `client` in its input.** Action tools in scope: `click`, `type_text`, `navigate`, `scroll`, `drag`, `select_option`, `press_key`, `press_enter`, `drag_drop`, `hover`, `focus`, `clear_input`, `check_box`, `drop_file`, `click_and_hold`, `double_click`, `right_click`, `click_at`, `scroll_at`, `double_click_at`, `drag_variable_speed`, `set_attribute`, `insert_text`, `search`, `refresh`, `go_back`, `go_forward`, `open_tab`, `close_tab`, `switch_tab`, `execute_js`, `select_text_range`, `scroll_to_top`, `scroll_to_bottom`, `scroll_to_element`, `fill_sheet`. Read-only tools (`read_page`, `get_dom_snapshot`, `get_text`, `get_attribute`, `read_sheet`, `get_page_snapshot`, `list_tabs`, `get_site_guide`, `search_memory`, `report_progress`, `complete_task`, `partial_task`, `fail_task`, `wait_for_element`, `wait_for_stable`) are UNCHANGED -- they do not carry the new fields.
- **Visual session lifecycle is implicit and sliding.** The first action tool call on a tab brings up the overlay using the supplied `visual_reason` and `client` (allowlisted badge label). Each subsequent action call on the same tab re-arms a 60-second death timer (sliding window). After 60 seconds of silence the overlay auto-clears without an explicit end call. An action call with `is_final: true` clears the overlay immediately after the action's `change_report` resolves -- no 60-second wait.
- **MV3 service-worker eviction recovery.** The sliding-window state is persisted in `chrome.storage.session` and replayed on service-worker wake; the death-timer deadline survives eviction. This follows the v0.9.36 visual-session persistence pattern.

### Migration recipe

Before (v0.8.0 / v0.9.36 explicit contract):

```text
mcp> start_visual_session(client="Codex", task="Complete checkout", detail="Preparing cart")
-> { session_token: "visual_token_123" }

mcp> navigate(url="https://example.com/cart")
mcp> click(selector="text=Checkout")
mcp> type_text(selector="#email", text="user@example.com")

mcp> end_visual_session(session_token="visual_token_123", reason="ended")
-> { success: true }
```

After (v0.9.0 implicit contract):

```text
mcp> navigate(url="https://example.com/cart", visual_reason="Complete checkout", client="Codex")
mcp> click(selector="text=Checkout", visual_reason="Complete checkout", client="Codex")
mcp> type_text(selector="#email", text="user@example.com", visual_reason="Complete checkout", client="Codex", is_final=true)
```

The visual session is created implicitly on the first action call (`navigate`), refreshed on each subsequent action call (sliding 60-second death timer), and cleared by `is_final: true` on the last action of the task (`type_text`). No separate start or end call is required.

Callers may pass `visual_reason` and `client` on every action call (the same values repeated, as in the example above), or vary `visual_reason` per call to surface step-level overlay text to the user. The `client` value MUST stay on the v0.9.36 shared allowlist for the duration of the task (cross-client switching on the same tab still rejects with the existing `TAB_NOT_OWNED` ownership gate from v0.9.60).

### Typed errors

Three new typed-error codes accompany the new contract. Each error's body is structured (code + Detected/Why/Next action) and prints the migration recipe pointer where appropriate:

- `VISUAL_FIELDS_REQUIRED` -- raised when an action tool is called without `visual_reason` or without `client`. The body next-action line names the required fields and points at the v0.9.62 contract recipe. Surfaces at the schema layer BEFORE the underlying action runs (no DOM mutation, no change_report, no overlay change).
- `BADGE_NOT_ALLOWED` -- raised when `client` is not on the v0.9.36 shared allowlist. The body next-action line enumerates the approved client labels (Claude, Codex, ChatGPT, Perplexity, Windsurf, Cursor, Antigravity, OpenCode, OpenClaw, Grok, Gemini). Surfaces at the schema layer BEFORE the underlying action runs.
- `TOOL_REMOVED` -- raised when a caller invokes `start_visual_session` or `end_visual_session` by name. The body next-action line names the new contract (required `visual_reason` + `client` on action tools, sliding 60s window, `is_final: true` for early clear) and points at this CHANGELOG entry and the Visual Session Lifecycle section of `mcp/README.md`. Short-circuits BEFORE the WebSocket bridge -- a caller of a removed tool gets the migration recipe even if the extension is offline.

### What's New In v0.9.0

- **Implicit visual session.** First action call brings up the overlay; subsequent calls re-arm a 60-second sliding window; `is_final: true` clears immediately; 60 seconds of silence auto-clears. No explicit start/end calls needed.
- **Required field bundle on action tools.** `visual_reason` (short human-readable string), `client` (allowlisted badge label), and optional `is_final` (boolean) are required on every action tool. Schemas are enforced at the MCP server's `tools/list` discovery layer and re-validated at the dispatch chokepoint.
- **Per-tab lifecycle with SW-eviction replay.** Sliding-window state persists in `chrome.storage.session`; the deadline survives MV3 service-worker eviction via chrome.alarms-based replay.
- **Ownership integration.** The v0.9.60 `TAB_NOT_OWNED` / `AGENT_CAP_REACHED` ownership gates fire BEFORE the visual-session lifecycle; cross-agent action calls reject at the dispatch gate before any session state is touched.
- **Server-side typed errors.** `VISUAL_FIELDS_REQUIRED`, `BADGE_NOT_ALLOWED`, and `TOOL_REMOVED` carry the layered Detected/Why/Next-action body shape established by v0.9.60.

### Anti-scope (NOT in v0.9.0)

- Adding visual-session fields to read-only MCP tools (reads stay silent by design).
- Autopilot `run_task` overlay management (still uses its own internal lifecycle; PARITY-FUTURE-01 remains deferred).
- New badge labels in the allowlist (governed by the v0.9.36 badge policy).
- Cross-tab / cross-window visual-session coordination (deferred).
- Freeform `client` strings (allowlist policy from v0.9.36).
- Deriving `client` automatically from MCP connection metadata (IDENT-FUTURE-01 remains deferred).
- `expected_duration_ms` duration-hint field on the bundle (PARITY-FUTURE-02 remains deferred).
- Final `npm publish fsb-mcp-server@0.9.0` is user-gated post-merge per the v0.9.60 / v0.9.61 precedent.

## 0.8.0 (2026-05-06)

Milestone: FSB v0.9.60 -- multi-agent contract, run_task return-on-completion, back tool, heartbeat, persistence with sw_evicted recovery, post-action change_report (Phase 245), agent-scoped tab resolution + open_tab background-default (Phase 246).

### Multi-Agent Tab Concurrency

- New per-session/task `agent_id` minted by FSB via `crypto.randomUUID()`. MCP callers cannot supply IDs; the server captures the ID via the `agent:register` bridge route on first tool dispatch (Phases 237, 238).
- Configurable concurrency cap, default 8, range 1-64, persisted in `chrome.storage.local` under key `fsbAgentCap`. The (N+1)th agent claim rejects with typed error `AGENT_CAP_REACHED { cap, active }` (Phases 241 plan 01, 241 plan 03).
- Tab-ownership enforcement on every MCP tool dispatch via the gate in `extension/ws/mcp-tool-dispatcher.js`. Cross-agent calls reject with `TAB_NOT_OWNED`. Incognito tabs reject with `TAB_INCOGNITO_NOT_SUPPORTED`. Cross-window tabs reject with `TAB_OUT_OF_SCOPE` (Phase 240).
- Per-bindTab `ownership_token` (fresh `crypto.randomUUID()` per binding) prevents tab-ID-reuse exploitation when Chrome recycles a tab ID after close (Phase 240, validated Phase 244 plan 01 case 6).
- Forced-new-tab pooling via `chrome.tabs.onCreated + openerTabId`: opening a forced-new tab does NOT count as a new agent against the cap; the pool releases when its last tab closes (Phase 241 plan 02).
- Lock release on: task or session ends, MCP client disconnects after a 10s `RECONNECT_GRACE_MS` keyed by `connection_id`, user closes the tab. There is no idle timeout (Phase 241 plan 02 + 241 plan 03 LOCK-04 negative-invariant test).
- Service-worker eviction recovery: agent registry mirrors to `chrome.storage.session` write-through. On SW wake, `hydrate()` reconciles persisted records against `chrome.tabs.query()` and reaps ghost records before servicing any request (Phase 237 plan 03, validated Phase 244 plan 01 case 4).
- The full multi-agent contract is exercised end-to-end by `tests/multi-agent-regression.test.js` (6 cases, currently 6/6 green).

### `back` MCP Tool (BACK-01..05)

- New ownership-gated `back` tool: single-step browser-history back on the agent's owned tab (Phase 242).
- Structured result: `{ status, resultingUrl, historyDepth }` where `status` is one of `ok`, `no_history`, `cross_origin`, `bf_cache`, `fragment_only`.
- `pageshow`-based settle verification with a 2s timeout; cross-origin transitions reuse the v0.9.11 BF-cache resilience path to re-inject the content script.
- Background-tab compatible: does not steal focus.

### `run_task` Return-on-Completion (Phase 236 reborn -- MCP-03..06)

- `run_task` now returns when the underlying automation actually completes via `fsbAutomationLifecycleBus.dispatch('automationComplete')`, rather than at an arbitrary timer ceiling (Phase 239 plan 01).
- The 300s ceiling has been raised to a 600s safety net at both `mcp/src/tools/autopilot.ts` (`timeout: 600_000`) and `extension/ws/mcp-bridge-client.js` (`RUN_TASK_SAFETY_NET_MS = 600_000`). The safety net stays provisional until UAT proves zero dropped lifecycle events (Phase 239 plan 03).
- 30s heartbeat ticks emitted via `_sendProgress` and `notifications/progress`, carrying rich fields under `params._meta`: `alive`, `step`, `elapsed_ms`, `current_url`, `ai_cycles`, `last_action`. MCP host clients (Claude Code, Cursor, Codex, OpenClaw) no longer hit per-tool timeouts on long automations (Phase 239 plan 02).
- Task lifecycle persisted in `chrome.storage.session` keyed by `task_id`. On SW eviction during a long task, the bridge reconciles in-flight tasks on reconnect and the server emits a `partial_outcome` with `disposition: 'sw_evicted'` if the bridge cannot recover (Phase 239 plan 03 D-05/D-06).
- Bounded DoS mitigation on the post-eviction snapshot lookup: 30s reconnect grace at 250ms poll cadence + 5s `sendAndWait` timeout (Phase 239 plan 03, T-239-12).

### Tool Description Updates (MCP-07)

- Every manual tool description now documents that `agent_id` is FSB-issued and required, `tab_id` is agent-scoped, the cap is configurable, ownership is enforced, and the typed error codes the tool can return are enumerated (Phase 244 plan 02).
- `run_task`, `start_visual_session`, `end_visual_session`, `back`, `stop_task`, and `get_task_status` carry the full multi-agent contract block in their MCP-side description.

### UI / Observability

- Background-tab badge (the v0.9.36 trusted-client overlay) extended with a short `agent_id` suffix, e.g. `Claude / agent_a3f1`, on the page overlay and dashboard mirror (Phase 243 plan 03 UI-01).
- Sidepanel and popup show a read-only "owned by Agent X" chip on owned tabs. Visibility only -- no enforcement decision is made in the UI; the gate lives in `mcp-tool-dispatcher.js` (Phase 243 plan 03 UI-02).
- `control_panel.html` (Advanced Settings) exposes an Agent Concurrency card: numeric input 1-64, default 8, current-active counter, helper text, and a Reset to default button. Three-layer numeric clamping is in place: HTML min/max + JS input handler + SW `setCap` (Phase 241 plan 03 UI-03).

### Background-Tab Execution

- Audited 25+ MCP and autopilot tools for `chrome.tabs.update({active: true})` and `chrome.windows.update({focused: true})` side effects. Tools that genuinely require focus opt in via a per-tool `_forceForeground` flag in `tool-definitions.js`. Default is `false`; only `switch_tab` opts in. All other tools execute on background tabs without focus-stealing (Phase 243 plan 01 BG-01).
- The dispatcher gate lives in both `extension/ws/mcp-tool-dispatcher.js` `handleSwitchTabRoute` and `extension/ai/tool-executor.js` `case 'switch_tab'`, looked up via `_mcp_getToolByName` / `_te_getToolByName`.
- `webNavigation.onCommitted` detects user-initiated navigation on agent-owned tabs and emits a pause signal so that an in-flight automation does not race a manual user action (Phase 243 plan 02 BG-04).

### Post-Action Change Report (Phase 245)

- Every action tool (non-read) now returns a compact `change_report` field describing what the action mutated, so the agent does not have to follow up with `read_page` / `get_dom_snapshot` to learn the consequence (Phase 245 plan 01-02).
- Shape: `{ url: { before, after, changed }, title_changed, dialogs_opened, nodes_added, nodes_removed, attrs_changed, inputs_changed, focus_shift, mutation_count, settle_ms, truncated }`. Cross-origin navigations emit a URL-only report with `cross_origin: true`.
- Implementation: a MutationObserver starts immediately before the action handler runs and stops after `waitForDOMStable()` resolves (or a 500ms safety net). Diff scope is rooted at the nearest stable ancestor of the target element (form, dialog, main, or 3 levels up), or `document.documentElement` for document-level actions (`navigate`, `back`, `refresh`, `scroll_to_top`).
- Filters drop the noise: style-only mutations, animation/transition class toggles, scroll-position updates, mutations to elements that stay `aria-hidden=true`, and text-only changes shorter than 3 characters.
- Size-capped at 2400 bytes (~600 tokens): top-N truncation per array (3 dialogs, 5 added, 5 removed, 8 attr changes), `truncated: true` flag, and `change_report_hint: "truncated; call read_page for full state"` sibling field.
- Coverage list (INCLUDE): `click`, `click_at`, `right_click`, `double_click`, `double_click_at`, `click_and_hold`, `type_text`, `insert_text`, `clear_input`, `select_option`, `check_box`, `press_key`, `press_enter`, `hover`, `focus`, `scroll`, `scroll_at`, `scroll_to_bottom`, `scroll_to_top`, `scroll_to_element`, `drag`, `drag_drop`, `drag_variable_speed`, `drop_file`, `fill_credential`, `fill_sheet`, `set_attribute`, `select_text_range`, `navigate`, `go_back`, `go_forward`, `back`, `refresh`, `open_tab`, `switch_tab`, `execute_js`. Read-only/info/wait tools EXCLUDED (do not return `change_report`).
- Per-tool opt-out: `scroll`, `scroll_at`, `hover`, `focus` start with `_emitChangeReport: false` (passive movements, diff is reliably noise).
- Global opt-out: `options.html` -> Advanced Settings -> "Return action change reports" toggle (default ON; persists to `chrome.storage.local` under `fsbChangeReportsEnabled`). When OFF the dispatcher skips instrumentation entirely (zero overhead).
- Cross-origin / non-DOM-accessible navigations: `url.before`, `url.after`, `url.changed: true` are populated via `chrome.tabs` API; all other fields default to empty arrays / nulls; `cross_origin: true` is added so the agent knows DOM-level info is unavailable.
- Performance: <5ms observer overhead per action (measured against the v0.9.36 dom-stream perf fixture); <10ms serialization budget; <25ms p95 added latency target. If the 500ms safety net trips, `change_report.partial: true` is set so the agent knows the report is best-effort.

### Agent-Scoped Tab Resolution + open_tab Background-Default (Phase 246)

- New keystone helper `extension/utils/agent-tab-resolver.js` exports `resolveAgentTabOrError(agentId, params, client)` consumed by all 3 MCP tool families: read tools, visual session, and action tools (Phase 246 plan 01).
- Resolver branches: `legacy:popup`/`legacy:sidepanel`/`legacy:autopilot` agents fall through to the user's active tab via `_getActiveTab(client)` and return `skipGate: true` (preserves Phase 240's tab-arm-skip path for the legacy single-agent surfaces). Non-legacy MCP agents resolve via `registry.getAgentTabs(agentId)`: 1 owned tab -> use it; 0 owned -> typed error `NO_OWNED_TAB`; 2+ owned -> typed error `AMBIGUOUS_TAB` requiring explicit `tab_id` (Phase 246 plan 01-02).
- All 5 `_getActiveTab()` callers in `extension/ws/mcp-bridge-client.js` (`_handleGetDOM`, `_handleReadPage`, `_handleExecuteAction`, `_handleFillCredential`, `_handleUsePaymentMethod`) and the dispatcher's `handleGetPageSnapshotRoute` and `handleStartVisualSessionRoute` now route through the resolver. The resolved tabId is folded back into `routeParams` so Phase 240's `checkOwnershipGate` tab-arm fires for every non-creating MCP tool call -- closing the gap that previously let cross-agent action calls slip through (Phase 246 D-16).
- Optional `tab_id?: number` added to all 6 read tool MCP schemas (`read_page`, `get_dom_snapshot`, `get_text`, `get_attribute`, `read_sheet`, `get_page_snapshot`), `start_visual_session`, and 35 action-tool input schemas. Auto-resolves when omitted (single-tab agents pay no friction); enforces ownership when provided (Phase 246 plan 01-02).
- `mcp/src/tools/read-only.ts` overturns the Phase 238 D-06 "scope discipline -- read-only is signature-parity only" rule: agentId + optional tab_id are now threaded through every read-only tool's bridge payload (Phase 246 D-02).
- `mcp/src/tools/vault.ts` overturns the analogous `void agentScope` exemption: `fill_credential` and `use_payment_method` are now agent-scoped and route through the dispatch gate (Phase 246 D-13 vault overturn).
- 5 `PARAM_TRANSFORMS` entries in `mcp/src/tools/schema-bridge.ts` (`press_key`, `drag_drop`, `click_at`, `drag`, `fill_sheet`) explicitly forward `tab_id` so the schema rebuild does not silently drop it (Phase 246 RESEARCH Pitfall 1 closure).
- `extension/ws/mcp-tool-dispatcher.js` `handleOpenTabRoute` now defaults to background: `chrome.tabs.create({ active: params.active === true })`. Callers that legitimately need foreground must pass `active: true` explicitly. Phase 240 D-08 contract preserved -- `bindTab` still fires on success and the response carries `tabId` + `ownershipToken` (Phase 246 D-05).
- `back` tool schema parameter renamed from `tabId` (camelCase) to `tab_id` (snake_case) for consistency with the rest of the v0.9.60 multi-agent surface (Phase 246 follow-up). Internal extension dispatch still uses camelCase per the snake_case-MCP / camelCase-extension boundary rule.
- `end_visual_session` tool description corrected: it does NOT accept a `tab_id` parameter (the `session_token` identifies the tab); the description previously over-claimed the multi-agent contract block (Phase 246 follow-up).
- `mcp/src/tools/autopilot.ts` `run_task` description correction: removed misleading "tab_id is agent-scoped" sentence; `run_task` is task-level and does not accept a per-call `tab_id` (Phase 246 plan 03 task 4).
- `extension/ai/tool-definitions.js` and `mcp/ai/tool-definitions.cjs` remain byte-identical (~74,845 bytes); a permanent canary at `tests/tool-definitions-parity.test.js` (Buffer.compare === 0) prevents future drift (Phase 246 plan 03 closes RESEARCH Pitfall 2).

### Dependencies

- `@modelcontextprotocol/sdk` upgraded from `^1.27.1` to `^1.29.0`. Build is clean against the new SDK; no TypeScript breakage from the minor bump.
- `zod` stays on `^3.x`. `ws`, `strip-json-comments`, `smol-toml`, and `yaml` are unchanged.

### Migration Notes

- Existing single-agent surfaces (popup, sidepanel, autopilot) continue to work unchanged via synthesized `agent_id = 'legacy:<surface>'`. There is no v0.9.36 / v0.9.50 regression.
- MCP clients that currently send an `agent_id` field will have it ignored. The server captures the authoritative ID via `agent:register` and reflects it on the response so the client-side `AgentScope` can pin it for the lifetime of the connection.
- The default cap of 8 is sufficient for almost all multi-agent workflows. Raise it via the Agent Concurrency card in `control_panel.html` if needed (range 1-64).
- The `back` tool is additive. Clients that previously chained `execute_js("history.back()")` will keep working, but the typed `back` tool returns the structured status field and is the recommended path going forward.
- **Phase 245 -- `change_report` is additive.** Existing tool response fields (`success`, `message`, tool-specific fields) stay byte-identical. Clients that ignore the new `change_report` field continue to work unchanged. To opt out globally, set `fsbChangeReportsEnabled = false` in `chrome.storage.local` (or use the Advanced Settings toggle).
- **Phase 246 -- `open_tab` default flipped to background.** Callers that relied on the previous implicit-foreground behavior (no `active` field passed) will now open tabs in the background. Pass `active: true` explicitly to restore the prior UX. This affects MCP `open_tab` calls only; legacy popup/sidepanel/autopilot UI flows that drive `chrome.tabs.create` directly are unchanged.
- **Phase 246 -- multi-tab MCP agents must pass `tab_id`.** Single-tab agents auto-resolve via the registry (no caller change). Agents that own 2+ tabs and call read/visual/action tools without `tab_id` now receive a typed `AMBIGUOUS_TAB` error and must pass `tab_id` to disambiguate.
- **Phase 246 -- `back` tool parameter renamed.** `tabId` -> `tab_id` (snake_case) for consistency with the rest of the v0.9.60 multi-agent surface. v0.8.0 is the first published release with `back`, so there are no live callers to migrate.
- **Phase 246 -- read-only and vault tools now agent-scoped.** Tools previously exempted from agent identity injection (`mcp/src/tools/read-only.ts`, `mcp/src/tools/vault.ts`) now thread `agent_id`/`ownership_token`/`connection_id` through their bridge payloads. Callers driving these tools through a registered MCP client with an active `AgentScope` see no behavior change.

### Tests

- New: `tests/multi-agent-regression.test.js` (10 cases -- 6 from Phase 244 plan 01 + 4 added in Phase 246 plan 03 covering the resolver + gate composition, legacy:* skipGate after user tab switch, and ambiguous multi-tab routing).
- New (Phase 245): `tests/change-report-builder.test.js`, `tests/change-report-dispatcher.test.js`, `tests/change-report-toggle.test.js`, `tests/change-report-read-tools-excluded.test.js`.
- New (Phase 246): `tests/agent-tab-resolver.test.js`, `tests/read-tool-tab-resolution.test.js`, `tests/visual-session-agent-scoped.test.js`, `tests/action-tool-agent-scoped.test.js`, `tests/open-tab-background-default.test.js`, `tests/tool-definitions-parity.test.js` (Buffer.compare canary closing RESEARCH Pitfall 2).
- Extended (Phase 246): `tests/legacy-agent-synthesis.test.js`, `tests/visual-session-reentry.test.js`, `tests/ownership-error-codes.test.js`, `tests/agent-id-threading.test.js`.
- Updated: every Phase 237-244 test passes UNCHANGED against this 0.8.0 build (per Phase 244 VALIDATION.md SC#1 + Phase 246 verification).

## 0.7.4 (prior release)

See the README "What's New In v0.7.4" section for details. Headline items:

- Bridge lifecycle reconnect across service worker wakes.
- Hub/relay coordination for multiple MCP server instances.
- Route-aware tool dispatch and centralized parameter mapping.
- Layered diagnostics through `doctor` and `status --watch`.
- Persistent visual session glow across content script reinjection.
- Secure vault tools that avoid sending raw secrets over the bridge.
- One-command installer coverage for 21 platforms.
