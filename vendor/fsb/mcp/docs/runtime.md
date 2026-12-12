# Connection, diagnostics, and the local service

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

`doctor` and `status` show the extension ID, extension version, persistent install instance ID, connection time, and normal-window count. The tab count comes from the diagnostic route. `NO_BROWSER_WINDOW` means the attached profile has no normal browser window; open one there. `ORIGIN_PIN_MISMATCH` means the bridge is pinned to a different extension ID; run `npx -y fsb-mcp-server@latest pair --reset` and pair again. On the public single-profile release, use the profile shown by `doctor`. The [multi-browser release](releases.md) can attach several profiles and route tools with the `browser` argument. MCP server and extension versions are released independently; compare their reported versions with each component's requirements.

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

### Native Messaging Host

The native messaging host, `io.github.fullselfbrowsing.fsb_native_host`, is FSB's local helper. It lets the extension start the local agent service that delegated Claude Code and Grok Build runs use. The extension cannot install it. The helper's files live in `~/.fsb/native-host` on macOS and Linux and in `%LOCALAPPDATA%\FSB\NativeMessagingHost` on Windows.

**Automatic helper installation is part of the [newer release](releases.md).** `install --<client>`, `install --all`, and a bare `install` with no client flag set up the helper after the client configs are written. A bare `install` then prints the usage.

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

### Grok Build as the extension's AI provider

Choose **Settings → AI Provider → Harness Adapters → Grok Build**, then use **Connect SuperGrok** to sign in to FSB's private OAuth profile. This lets the extension delegate browser tasks to the local Grok CLI. Installing FSB into an MCP client is a separate setup direction.

FSB verifies the `grok-acp-v1` integration contract rather than requiring one exact Grok release. The checks cover ACP v1, HTTP MCP support, session cleanup, isolated configuration, and the required strict sandbox. New CLI versions, including new majors, can work automatically when those checks pass. A **Verified** badge means the installed CLI passed runtime checks; it does not claim that every future upstream behavior has been fixture-tested.

The private profile stays under `~/.fsb/agent-providers/grok/`. Upgrading the integration preserves its OAuth credentials and owned-session journal. Your normal Grok profile is separate. Connection/status checks do not send model prompts or initiate browser sign-in.

If the CLI refuses its strict sandbox, FSB reports `sandbox_unavailable` rather than a version error. For example, a Docker socket symlink can prevent Grok from constructing its sandbox. Resolve the reported environment problem before retrying; FSB does not switch to a weaker sandbox automatically.

The native helper stages its own copy of the package. Updating the extension or a source checkout does not update it. When an MCP client next starts a newer published `fsb-mcp-server`, the server refreshes that copy in the background, as described under [Native Messaging Host](#native-messaging-host). To refresh it by hand, rerun `install --native-host` with the same browser and extension ID, then retry the connection test. Before publication, `@latest` still installs the previously published runtime.

Maintainers can build the MCP package and run `node scripts/check-grok-compatibility.mjs --binary /absolute/path/to/grok` from the repository root. It uses a disposable unauthenticated profile, prints a bounded JSON verdict, and makes no inference requests. The weekly/manual **Grok CLI compatibility** workflow runs the same check against the official stable CLI on macOS and Linux.

## Bridge architecture

```mermaid
flowchart TD
    accTitle: FSB MCP server and browser tools
    accDescr: Clients reach the server over stdio or Streamable HTTP. The WebSocket bridge reaches the extension and its task tab. The server exposes page reads, capabilities, actions, vault fills, watchers and session tools.
    Client["MCP client"] <-->|"stdio or Streamable HTTP"| Server["fsb-mcp-server"]
    Server <-->|"WebSocket · localhost:7225"| Extension["FSB extension"]
    Extension <-->|"DOM reads and actions"| Tab["Task tab"]
    Server --- Surface["Tool surface"]
    Surface --- Read["Page reads<br/>Capabilities"]
    Surface --- Act["Manual tools / Autopilot<br/>Vault"]
    Surface --- Observe["Visual sessions / Replay<br/>Trigger watchers / UAT"]
    classDef server fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server server
```

Multiple MCP clients can connect at once. One server instance is the hub on port 7225 and the others are relay clients. If the hub exits, a relay promotes itself to hub.

When the local agent service (`fsb-mcp-server serve`, which the browser starts through the native messaging host) is running, it is the preferred hub, because it outlives the MCP clients that come and go:

- A stdio server checks `http://127.0.0.1:7226/health` before binding 7225. If the service reports ready, the stdio server joins as a relay.
- If a stdio server already holds 7225, the service joins as a relay and asks it to hand the port over. The request is signed with the bridge pairing secret in `~/.fsb/bridge-auth.json`, and the hub also checks that the service's own `/health` names the asking relay.
- The stdio hub hands over only while nothing is in flight. It closes its listening socket so the service can bind, finishes anything that arrived in the meantime, and then closes the extension and relay sockets. The extension reconnects to the service and the relays follow, so none of them competes with the service for the port.
- A hub from an earlier version ignores the request and keeps the port.

[Package quick start](../README.md) · [Tools and browser profiles](browser-tools.md)
