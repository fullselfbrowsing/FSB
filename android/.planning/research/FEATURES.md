# Feature Research

**Domain:** FSB for Android — the phone twin of Full Self Browsing (AccessibilityService app + device backend on the existing `fsb-mcp-server`)
**Researched:** 2026-12-01
**Confidence:** HIGH for categorization against the locked architecture and PROJECT.md. HIGH for the Play Accessibility policy wording and for PR #173 design tokens (fetched this session). MEDIUM for a handful of phase placements called out under Classification judgments, where the architecture names the capability but splits it across a phase sentence and a later paragraph.

This file categorizes the locked set for requirements definition. It does not invent a smaller MVP, a second product, or a v1.x backlog.

## How to read this file

**This milestone is v1, and v1 is the whole architecture.** Phases 0–4 are sequence, not optionality. A row tagged Phase 2, 3, or 4 is still a launch requirement. Do not move it to "after validation" or "v2".

| Label in this file | Means | Priority |
|---|---|---|
| Table stakes | Without it, the phone twin is not FSB. Same contract, same grammar, nearby phone actually driven, safety on the device. | P1, this milestone |
| Required differentiator | The architecture already requires it. It is what makes this FSB-on-a-phone rather than a generic accessibility clicker. Still this milestone. The word "differentiator" does **not** mean optional, polish, or later. | P1, this milestone |
| Anti-feature | Deliberately not built. Not a deferred product. Write a negative requirement. | Do not build |

Suggested requirement IDs are the slugs below (`TS-*`, `RD-*`, `AF-*`, `TOOL-D*`, `TOOL-A*`, `TOOL-H*`). A requirements writer can mint `REQ-` + slug without re-bucketing.

There is no aesthetics phase and no "polish" phase. Each user-visible surface ships in the phase that builds it, already in the PR #173 language.

### Milestone boundary

| Architecture phase | In v1? | What it is |
|---|---|---|
| 0 Mirror-page spike | Yes | Measurement harness. Not the product. |
| 1 Nearby phone (topology C) | Yes | The slice that serves FSB's existing terminal audience. |
| 2 Remote phone (topology B) on existing `fsb-server` | Yes | Required so hosted clients can drive the phone. Not a follow-up product. |
| 3 Parity and rails | Yes | Vault, triggers, memory, catalog, replay, classifier, datamark coverage. |
| 4 Distribution | Yes | Signed GitHub release, ADB as the documented default, pilot-country note, Play-SKU decision recorded and not built. |

## Classification judgments

These are interpretations that keep a locked capability inside the milestone. They are not new product.

1. **Gesture and form adaptations land in Phase 1.** The Phase 1 sentence names the 34 direct tools plus perception, navigation, scrolling, and tab adaptations. `drag_variable_speed`, `drag_drop`, `press_key`, `select_option`, and `right_click` are Adapted, have phone meaning, and are not assigned to Phase 2 or 3. Leaving them out would drop them. They are Phase 1.
2. **`stop_task` ships with the Phase 2 long-action trio.** Phase 2 text names `run_task` and `get_task_status`. The tool table also classifies `stop_task` as Adapted and hidden until the on-phone loop exists. All three are hidden in Phase 1 and delivered in Phase 2. Do not fake them in Phase 1. Do not drop `stop_task`.
3. **The authenticated LAN listener is Phase 1, not the Fly relay.** Topology C and the hub constraint require a separate authenticated listener that injects device sockets, because the hub stays loopback-only. `adb reverse` is the default nearby path. The LAN listener is the cable-free nearby path. It is not a new Fly app and not topology B.
4. **Datamarked tree text is Phase 1 safety, then extended in Phase 3.** PROJECT.md locks untrusted tree text to the first release. The Phase 3 line repeats the datamarked result format. Phase 1 wraps tree text in tool results. Phase 3 extends that marking to logs, replay, and any later echo of screen text, and must not regress Phase 1.
5. **SDK 2.0 / stdio 2026-07-28 negotiation lands when the server is cloned (Phase 1).** HTTP dual-shape serving is Phase 2. Claude Code's v2 runtime already asks stdio servers. Upgrading only at the relay would leave the nearby server on the old SDK for the whole first slice.
6. **PR #173 is the visual source of truth, not a second functional spec.** Do not import that PR's product behavior (1Password, KeePass PIN vault, `settings` tool, native-messaging helper, dashboard sunset, PhantomStream remote control). Do apply its design system. Where `DESIGN.md` still has unfinished application of decisions 0014–0018, the phone follows the decisions. The owner said the designs are final and the PR is not.
7. **The official MCP Tasks extension is not this milestone.** The architecture says layer it on later. This milestone's long-action pattern is `run_task` / `stop_task` / `get_task_status`.

## Feature Landscape

### Table Stakes (the phone twin is not FSB without these)

Missing any row means the agent is not speaking FSB, or the phone is not actually the last hop. These are not generic Android-automation expectations.

| ID | Feature | Why the phone twin is not FSB without it | Complexity | Phase | Notes |
|---|---|---|---|---|---|
| TS-ENVELOPE | Existing bridge envelope | FSB's path is `{id, type, payload}` into the hub and `mcp:result` back. A second agent protocol is a different product. | MEDIUM | 1 | Phone speaks `agent:register`, `mcp:execute-action`, `mcp:get-page-snapshot`, `mcp:read-page`, `mcp:get-dom`, `mcp:get-tabs`, `mcp:capture-screenshot`, `mcp:result`, and a 25 s `mcp:ping`. Server adds `device` from the agent's scope at register. Do not make the phone a new MCP dialect. |
| TS-TOOL-SURFACE | Same tool names, phone subset | The model-facing vocabulary is FSB's registry. The phone hides the ten tools with no meaning. It does not rename or invent tools. | MEDIUM | 1 | `--phone` advertises direct tools, Phase 1 adaptations, and the two `TOOL_REMOVED` stubs. It does not advertise the ten hidden tools or the Phase 2/3 tools until those phases land. Hidden means absent, not a fake success. |
| TS-QUEUE-OWNERSHIP | Queue, ownership, visual reason | FIFO mutation queue, read-only bypass, per-agent ownership (`TAB_NOT_OWNED`, cap default 8), and mandatory `visual_reason` plus allowlisted `client` are the contract over "a device that can snapshot and act". | MEDIUM | 1 | Reuse the TypeScript side. Phone mints window handles in the same `{id, title, isActive, domain, windowId}` shape. `visual_reason` renders as the on-screen "agent acting" state, not as a log line only. |
| TS-GRAMMAR | Exact markdown snapshot grammar | Reuse of the TypeScript side, prompts, and skill. Not because a different syntax would score better. MobiBench's HTML and flat list landed within a point of each other. | HIGH | 1 | Header replaces URL with app identity. Region order kept, plus one `## Keyboard` bucket summarized to a single line. Inline refs stay `` `eN: role "name" [flags] = "value"` ``. Budgets stay 12,000 characters default (32,000 max) and 80 elements default (250 max). Grammar changes only if Phase 0 records a measured reason before the Kotlin projector is committed. |
| TS-DISPATCH-FIELDS | Dispatcher field names unchanged | `generationUrl`, the restricted-URL check, and the recorder's tab tracks must keep working. | LOW | 1 | `get_page_snapshot` returns `{success, tool, snapshot, elementCount, url, tabId}`. `url` is a pseudo-URL such as `app://com.whatsapp/.Conversation`. `tabId` is a window handle. |
| TS-REFS | Hash-stable `eN` refs and `refStale` | Android hides the platform node id. FSB's ref shape is `e\d+`. A dead ref must be the same error the model already handles. | HIGH | 1 | Locator hash: window id, resource id, class, normalized text or content description. Ancestor path and bounds bucket are tie-breakers only. Chromium or app-supplied `uniqueId` wins when present. First-seen numbers persist for the session. Resolve by generation map, `refresh()` before acting, then re-walk, then `refStale:true`. Stability is measured in Phase 0, not assumed. |
| TS-VERIFY | Structural verification | Action tools return `hadEffect` and a `change_report`. Pixels are not the verifier. | HIGH | 1 | Diff keyed by the same hashes: `dialogs_opened` from `TYPE_WINDOWS_CHANGED`, `nodes_added`, `nodes_removed`, `attrs_changed` (text, checked, enabled), `inputs_changed`, `focus_shift`, `url`, and `cross_origin:true` when the foreground package changes. Settled means a bounded idle wait on `TYPE_WINDOW_CONTENT_CHANGED` with a quiet window, not a fixed sleep. Cited prior art is 500 ms max and 100 ms quiet; treat that as the starting budget, not a second research project. |
| TS-STUCK | Mechanical stuck detection | FSB's `detectStuck()` is identical-hash three times, force stop at five. Self-reflection hurt every model in MobiBench. | LOW | 1 | Do not add a reflective retry loop. |
| TS-PASSWORD-MASK | Password nodes masked from the first snapshot | The browser projector can echo `input.value` after a fill. The phone must not copy that defect. Login fields are also increasingly tree-invisible; masking is still required when a node is marked password. | LOW | 1 | `isPassword` never appears as a value in snapshot, DOM JSON, logs, or screenshots the agent receives. |
| TS-DEFECTS | Do not copy four browser defects | The port must not inherit known dispatcher bugs. | LOW | 1 | `selector:"e5"` must not be required instead of `params.ref`. `get_dom_snapshot` must honor its advertised element cap, not the buggy effective default of 50. Do not stamp a marker that later snapshots then skip. Password echo is TS-PASSWORD-MASK. |
| TS-SCREENSHOT | Mandatory mechanical screenshot fallback | About a third of real-app steps have no usable tree. Text stays primary. `capture_screenshot` is the only pixel tool, adapted. | MEDIUM | 1 | Fire on zero interactive nodes, target text visible but absent from the tree, unchanged tree after an action that should have changed the screen, or an explicit model request. The one-third figure is an expectation, not an SLO to hit. JPEG, about 720 px wide, on demand. Respect the platform 333 ms `takeScreenshot` interval. `FLAG_SECURE` returns the platform error, not a synthetic image. Drop `full_page`, `element`, and `device_mode` from the phone schema. Desktop store stays 0600 and 7-day `~/.fsb/screenshots`. |
| TS-BRIDGE | Multi-device bridge seam | The hub today assumes one `chrome-extension:` client. A phone cannot connect without the seam, and the browser path must keep working. | HIGH | 1 | Accept `fsb-device://<deviceId>`. `~/.fsb/bridge-auth.json` holds a list of bound identities with per-identity secrets. `deviceClients` map replaces the single `extensionClient` slot for devices. `relay:hello` gains a `device` kind and capabilities (`screenshot`, `ime`, `notifications`). `relay:state` carries the device list. Device sockets authenticate before any forward `mcp:*` traffic. Typed error codes stay; wording tables become per-backend. Hub bind stays loopback-only. |
| TS-NEARBY | Topology C, stdio, `adb reverse` | This is how FSB's audience drives a device today: a local MCP client, no OAuth. | HIGH | 1 | `fsb-mcp-server --phone` and `install --phone` perform `adb install`, `adb reverse tcp:7225 tcp:7225`, and QR pairing. The phone dials `ws://127.0.0.1:7225` through the reverse tunnel. USB or wireless debugging. No OAuth on stdio. Exit: a coding agent completes launcher → messaging app → calendar over stdio, with per-step wall time dominated by the model round trip. |
| TS-QR | QR pairing, 60-second code, 60-day binding | Replaces Chrome native-messaging pairing. The owner locked the timings. This is not a nice-to-have. | MEDIUM | 1 | Print a QR in the terminal and on any surface that already exists. Do not invent a surface only to show a QR. The phone app scans it. The QR expires in 60 seconds and is single-use. The binding lasts 60 days, or until the owner revokes it, the pairing secret is wiped, or the local credential cache is cleared, whichever comes first. Do not conflate this QR with ADB's wireless-debugging pairing QR. |
| TS-LAN | Authenticated LAN listener for a cable-free nearby phone | The hub cannot bind non-loopback. A cable-free phone still has to enter the hub as a device socket. | HIGH | 1 | Separate listener, TLS-pinned or token-gated, QR-paired, injects sockets into the loopback hub. Recommended shape: the same 60-second QR exchange as TS-QR, token-gated, TLS on the LAN listener. Do not relax `BRIDGE_NON_LOOPBACK_BIND`. This is not topology B and not a new Fly app. |
| TS-SERVICE | Kotlin AccessibilityService projector and executor | The phone replaces only `extension/content/*`. Everything else is the wrong layer to rewrite. | HIGH | 1 | Declare `canRetrieveWindowContent`, `canPerformGestures`, `canTakeScreenshot`, `FLAG_RETRIEVE_INTERACTIVE_WINDOWS`, `FLAG_REPORT_VIEW_IDS`, and on API 33+ `FLAG_INPUT_METHOD_EDITOR`. Never `isAccessibilityTool`. Min SDK 30 so `takeScreenshot` exists. Enumerate apps with `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>`, never `QUERY_ALL_PACKAGES`. Agent IME fallback when `ACTION_SET_TEXT` is refused (WebView, Compose). Role map as specified (EditText→textbox, Button→button, CheckBox→checkbox, Switch→switch, and the rest of the architecture's className map). `rid=` when a resource id is reported. |
| TS-RECORDER | Recorder write path and task close | FSB sessions are closed by `complete_task` / `partial_task` / `fail_task` and feed history, replay, and memory. | MEDIUM | 1 | Same envelopes and close semantics. Agent-scoped fields (`agentId`, `ownershipToken`, `connectionId`, `recordingRunId`, `recordingCallId`, `recordingLeaseMs`) stay. Read/replay tools are Phase 3 (TOOL-D26–D30) and depend on this writer. Message bodies from messaging apps are not retained. |
| TS-NOGO | Default no-go packages | A phone collapses the separations a browser agent relies on. Banking and payments are both a safety category and a platform fact (several bank apps already refuse to run while any third-party accessibility service is on). | MEDIUM | 1 | Default deny: banking, payments, authenticators, SMS, email, password managers, health, and children's apps. Enforced on the phone, not in the prompt. |
| TS-SELF-DISABLE | On-phone self-disable | Rails that live in the prompt are not rails. | MEDIUM | 1 | Unbind and refuse to act when Advanced Protection is on, the device is locked, a no-go package is foreground, pairing is lost, or the injection classifier flags the screen. User-facing explanation. The classifier implementation is RD-CLASSIFIER in Phase 3; Phase 1 must already have the hook and the four non-classifier triggers. A hook that can never flag does not satisfy Phase 3. On SDK 30 devices without `AdvancedProtectionManager`, that one check is a no-op; do not raise min SDK for it. |
| TS-PAUSE | Pause on user touch | `dispatchGesture` cancels in-progress gestures. The agent and a human cannot share the screen. | LOW | 1 | Yield on `TYPE_TOUCH_INTERACTION_START`. |
| TS-GATES | On-phone confirmation gates | Operator-style confirmations cut mistake risk sharply, and a hijacked model must not be able to approve them. | MEDIUM | 1 | Gates for sends, purchases, deletions, account and security changes, installs, and permission grants. On-phone prompts. Surface `_meta["anthropic/requiresUserInteraction"]` where the client supports it. |
| TS-OTP | Human-entered OTPs | An agent that can read SMS or notification OTPs is the Comet-style exfiltration path. Android is also hiding those codes from non-recipient apps. | LOW | 1 | The agent never reads or fills an OTP. The human types it. |
| TS-INDICATOR | Visible indicator at all times | Play's monitoring-app pattern, and the malware policy's bar on hidden remote access, are the right bar even though this app is not on Play. | MEDIUM | 1 | Persistent foreground notification while the service is on. Overlay badge while bound. Distinct "agent acting" state while executing. Not covert. Styled by RD-DESIGN, not a later pass. |
| TS-KILL | Kill switch without the screen | The human controller must be able to stop the agent when the agent owns the UI. | LOW | 1 | Ship both a volume chord and a notification action. Either alone can be the surface the agent is driving. Both unbind the service and revoke the session token. |
| TS-CONSENT | Consent screen | The service is not a silent remote-access tool. | MEDIUM | 1 | Names what will run, the task, allowed packages, and duration. Phase 2 must name the remote agent on the same screen. Prominent, in the app, affirmative. Not buried in a privacy policy. |
| TS-DATAMARK | Tree text returned as datamarked untrusted content | Indirect prompt injection is the measured failure mode. Spotlighting is the control-channel half of the rails. | LOW | 1 | Snapshot, `read_page`, `get_text`, and `get_attribute` values are marked untrusted, not bare prose the model should obey. Phase 3 extends coverage (RD-DATAMARK). |
| TS-NORETAIN | Messaging message bodies not retained | About 11 US states have all-party consent rules that can cover electronic conversations. Replay and memory must not become a recorder of other people's messages. | LOW | 1 | Default is do not retain. Applies to recorder, logs, and later replay. |
| TS-PING | Ping and reconnect | The extension answers with `mcp:ping` every 25 s. The phone is that peer now. | LOW | 1 | 25 s ping. Reconnect backoff from 2 s to 30 s. |
| TS-REPO | Repo boundary | This run builds in this repository. The owner migrates or opens the MCP-server PR later. | LOW | 0–4 | Clone `fsb-mcp-server` here and change it here. No commit, push, or PR against `github.com/fullselfbrowsing/FSB`. See AF-UPSTREAM-PR. |
| TS-NOT-TOOL | Service is not declared an accessibility tool | `isAccessibilityTool` is a named enforcement trigger, and this app is not an accessibility tool. | LOW | 1 | Metadata must not set the flag. Positive test, not only an anti-feature. |
| TS-VISIBILITY | Package visibility without `QUERY_ALL_PACKAGES` | Automation is not a permitted use of the broad package-visibility permission. | LOW | 1 | `<queries>` plus `queryIntentActivities(MAIN/LAUNCHER)`. |

### Differentiators (required by the architecture — still this milestone)

These are not "add if time". They are in v1 because the owner said the milestone includes the whole architecture. They are listed apart from table stakes only so a requirements writer can see what makes the phone twin FSB-shaped beyond "tap what the tree shows".

| ID | Feature | Why the architecture requires it | Complexity | Phase | Notes |
|---|---|---|---|---|---|
| RD-SPIKE | Mirror-page measurement spike | Answers token cost, fidelity, latency, and ref stability before the Kotlin projector is treated as done. Also the live-view harness, in the role PhantomStream plays for the browser. | MEDIUM to build, HIGH to measure | 0 | Throwaway serializer emits A11YNode-style JSON over `adb forward`. A local page renders positioned ARIA DOM with click forwarding. Unmodified FSB drives it. Table: tokens per screen, ref stability under scroll, fidelity for Views, Compose with and without `testTagsAsResourceId`, Flutter, WebView, and one game, plus read latency on a Pixel and one Samsung. Exit: filtered snapshots under about 1,000 tokens on mainstream apps, and hashed refs that survive a scroll-and-return on a RecyclerView, or a documented reason the grammar must change before any Kotlin projector is committed. Not the product. Not a design-system surface. If the devices are unavailable, log that and continue per PROJECT.md; do not delete the spike from the milestone. |
| RD-DESIGN | PR #173 visual language on every user-visible surface | The owner locked aesthetics as a requirement. A generic Material skin fails the milestone even if every tool works. | MEDIUM | 1–4, with the surface | Source of truth: [FSB#173](https://github.com/fullselfbrowsing/FSB/pull/173), branch `while-we-were-here`, `DESIGN.md` and `design-system/` (decisions 0000–0018 and the colour picks in 0014–0018). Fetched 2026-12-01. Product palette for in-app pages (warm light `#fffdfb` default; near-black dark `#050505` / `#0d0d0d`). Overlay palette for the on-screen badge and acting state (acting `#ff6600`, done `#34d399`, guarded `#f5a524`, thinking `#ff8c00`). Brand `#ff6b35` on app chrome only, never inside the on-screen overlay. One product red `#dc2626`, green `#10b981`, amber `#d97706`; softer in dark. Orange washes only at 8, 12, 24, and 40%. Poppins only for the wordmark. System stack for body. Platform monospace for tool names and technical text. No Space Mono. No emoji. Sentence case. Hairline borders, flat cards at rest. 44 px targets. `prefers-reduced-motion`. Status-pill vocabulary, not a Material snackbar. Do not port showcase 3D depth planes, Font Awesome, or the extension's older UI where it conflicts. Do not import #173 product behavior (see AF-PR173-PRODUCT). |
| RD-SDK | MCP TypeScript SDK 2.0 and stdio 2026-07-28 negotiation | Artifact one of the architecture. Claude Code v2 asks stdio servers whether they speak 2026-07-28 and falls back if not. The phone bridge must be able to say yes. | MEDIUM | 1 | Do this when `fsb-mcp-server` is cloned. HTTP dual-shape serving is RD-WIRES in Phase 2. Fallback for older clients must keep working. |
| RD-REMOTE | Topology B on the existing `fsb-server` | Hosted Claude's connections come from Anthropic's cloud, not the laptop. Topology C cannot serve it. The relay is the existing Fly app `fsb-server` (`fsb-server.fly.dev`, also `full-selfbrowsing.com`). | HIGH | 2 | `relay` run mode. Authenticated WSS device hub replaces the loopback bridge for this path. Runtime, tools, queue, and ownership stay. Terminated relay: the operator can see trees and screenshots, so no persisted screen content, short retention, stated in tool descriptions. Exit: the same cross-app task runs from claude.ai and Claude Code against a phone on cellular, and the relay holds no persisted screen content. No new Fly app. |
| RD-OAUTH | OAuth 2.1 resource server | Hosted clients require PKCE, protected-resource metadata, audience binding, and user consent. Stdio must not grow a fake OAuth. | HIGH | 2 | RFC 9728 metadata on the 401 `WWW-Authenticate` header. PKCE S256. RFC 8707 audience binding. CIMD first when the authorization server advertises `client_id_metadata_document_supported: true` and `"none"`; DCR otherwise; pre-registered client as the third path. `iss` validation. No `client_credentials`. Every connection requires user consent. Per-device scope in the token claim, checked against the `device` handle on every call. Tokens not issued for this server are rejected. Sessions are not authentication. |
| RD-WIRES | Both MCP wire shapes on one endpoint | As of the architecture's probe, clients still speak several revisions. A phone bridge that speaks only one shape drops either Claude Code v2 or older hosted clients. | HIGH | 2 | Legacy Streamable HTTP with sessions and the GET stream for 2025-03-26 through 2025-11-25. Stateless POST-only for 2026-07-28: `_meta` version fields, `server/discover`, `subscriptions/listen`, Multi Round-Trip Requests. One endpoint, modern-first fallback. Under the stateless shape, device identity rides in the OAuth token or an explicit server-minted handle. |
| RD-DISCONNECT | Typed `device_disconnected` | The 2026-07-28 transport has no redelivery. A dropped phone socket must complete or fail the in-flight call inside the client's timeout. | MEDIUM | 2 | Typed error `device_disconnected`. Do not hang until the client gives up. Do not silently retry the gesture. |
| RD-IDEMPOTENT | Idempotent retry | A client retry after a lost response must not tap twice. | MEDIUM | 2 | Keep the phone's reply keyed by an idempotency handle. Same handle returns the stored result and does not re-execute. The architecture does not name the header; key at least by the MCP request id so a re-issued call cannot double-fire. Exact header shape can be settled in Phase 2 planning without dropping the requirement. |
| RD-LONGACTION | `run_task` / `stop_task` / `get_task_status` | Hosted Claude caps calls near 300 s, Claude Code backgrounds a call still running after 2 minutes, Codex defaults to 60 s. Holding a long phone task open fails those clients. | HIGH | 2 | Hidden in Phase 1 (not advertised, not faked). Delivered in Phase 2 as the portable long-action pattern. Progress notifications ride the originating request's SSE stream, the only place 2026-07-28 allows them. Screenshots on this path stay JPEG, about 720 px wide and under about 90 KB, because the relay's 1 MiB per-message limit and client image caps both bite at full resolution. Official MCP Tasks extension is AF-TASKS-EXT, not this row. |
| RD-FGS | Foreground service and in-process socket | Android 15 caps `dataSync` at 6 hours in 24 and bans launching it from `BOOT_COMPLETED`. OEMs kill background work. The accessibility service process is the process the system already keeps. | HIGH | 2 | Type `connectedDevice` or `specialUse`, never `dataSync`. Outbound WebSocket lives inside the accessibility-service process. Phase 1's foreground notification is the indicator; Phase 2 adds the remote socket service. Do not pick `dataSync` in Phase 1 "for now". |
| RD-FCM | FCM wake with an honest fallback | High-priority FCM may start a foreground service from the background, and the system may downgrade that priority. | MEDIUM | 2 | Check `RemoteMessage.getPriority()`. If downgraded, fall back to a user-visible notification. Do not claim the phone stays reachable on Samsung, Xiaomi, OnePlus, or Huawei without that path. |
| RD-DASHBOARD | Connected-agents dashboard and revocation | Remote pairing needs a place the human can see who is connected and cut them off. | MEDIUM | 2 | List connected agents. Revoke a binding (same end states as TS-QR). When this surface exists, it also prints the pairing QR. This is not the browser live dashboard PR #173 retires, and not PhantomStream remote control. Style it with RD-DESIGN. |
| RD-DIRECTORY | Directory-submission readiness | Phase 2 includes a `remotes[]` entry in `server.json` ahead of an Anthropic directory submission. Submission itself requires a remote HTTPS server, OAuth, a privacy policy, and `title` plus `readOnlyHint` or `destructiveHint` on every tool. | MEDIUM | 2 | Build the readiness artifacts. Acceptance by Anthropic is external and is not an exit criterion. Privacy policy must state the terminated relay sees trees and screenshots, does not persist screen content, and keeps short retention. |
| RD-VAULT | Keystore vault and on-phone fill | Raw secrets never traverse the WebSocket. The browser's PIN/PBKDF2 derivation does not port. Login and payment fields are often hidden from non-tool services, so the vault and a human takeover are the only honest fill path. | HIGH | 3 | `list_credentials`, `fill_credential`, `list_payment_methods`, `use_payment_method`. Android Keystore, biometric unlock, fill into editable nodes on the phone. Model sees ids and masked metadata only. Bridge message types `mcp:fill-credential` and `mcp:use-payment-method` kept verbatim. Not 1Password. Not a KeePass PIN vault. Not decision 0020's "show secret for 10 seconds". |
| RD-TRIGGERS | Live-observe triggers | FSB's trigger engine is a platform-neutral condition contract. On the phone the event source is the accessibility stream, not a page MutationObserver or a reload. | HIGH | 3 | `trigger`, `stop_trigger`, `get_trigger_status`, `list_triggers`. `live-observe` via `TYPE_WINDOW_CONTENT_CHANGED` filtered to a locator. Port the condition engine as-is, including text caps and the regex backtracking guard. `refresh-poll` has no phone meaning (AF-REFRESH-POLL). |
| RD-MEMORY | Package-keyed memory and a dozen app guides | Memory and `get_site_guide` are why FSB is not a stateless clicker. `domain` becomes package. | MEDIUM for the store, HIGH for guide quality | 3 | Same contracts for `search_memory`, `get_memory_stats`, and `get_site_guide`. Reuse 500 entries, 8 MB, keyword plus recency. Guides for the dozen apps users actually ask for. The architecture does not name the twelve; picking the list is a Phase 3 requirements question, not a reason to drop the feature. Do not pretend the browser's 2,320 web descriptors are the phone guide set. |
| RD-CATALOG | Intent / deep-link / `RemoteInput` catalog | The descriptor format is the capability contract. Android has no page-world `fetch` and no cookie-carrying T1 tier. Intents, deep links, app shortcuts, and notification `RemoteInput` are the phone backing. | HIGH | 3 | `search_capabilities` and `invoke_capability`. Keep slug, intent synonyms, side-effect class, params schema, and readiness. `service` becomes package. Shape executors so an AppFunctions backing can replace them later. Do not build the `EXECUTE_APP_FUNCTIONS` grant (AF-APPFUNCTIONS). |
| RD-REPLAY | Session read, replay manifest, one approval card | Recorder, history, and replay are FSB's memory of what the agent did. Replay of a phone session is a state-changing action and needs one human approval. | HIGH | 3 | `list_sessions`, `get_session_detail`, `get_session_replay`, `replay_session`, `get_logs`. Signed `fsb-lattice-replay/v1` semantics. One approval card, styled as an approval surface under RD-DESIGN, not a new visual language. Depends on TS-RECORDER. Honors TS-NORETAIN. |
| RD-CLASSIFIER | Injection classifier wired to self-disable | The safety section requires self-disable when a classifier flags the screen. Phase 1's hook without a classifier is not this requirement. | HIGH | 3 | Classify tree text. On a flag, unbind and explain, through TS-SELF-DISABLE. The architecture does not specify the model, threshold, or dataset. That gap does not move the feature out of the milestone. |
| RD-DATAMARK | Datamark coverage on later echoes | Phase 1 marks tree text in the live tools. Logs, replay, and capability results can re-inject the same text if they are bare prose. | LOW | 3 | Same marking as TS-DATAMARK. Must not regress Phase 1. |
| RD-RELEASE | Signed GitHub Release under a verified developer account | The autonomous agent cannot ship on Play. A verified-developer APK is the distribution shape that clears the store-side verification deadline for people who sideload. | MEDIUM engineering, HIGH external | 4 | Signed APK on GitHub Releases. Verification deadline in the architecture: 30 September 2026 for participating stores in Brazil, Indonesia, Singapore, and Thailand, global expansion in 2027. ADB installs are exempt; this release is still required for the non-ADB path. If the account cannot be created in this run, log it and continue; do not delete the requirement. |
| RD-ADB-DEFAULT | ADB installer as the documented default | The audience is a person with a terminal open. `install --phone` is how that person should be told to install. | LOW | 4 | The command itself is TS-NEARBY in Phase 1. Phase 4 makes it the documented default, including the optional shell enable of the accessibility service. Restricted Settings and Play Protect warnings are documented, not papered over. |
| RD-LIMITED | Limited distribution account for the first 20 testers | The verification FAQ, as cited by the architecture, allows up to 20 devices for testing and personal use without ID verification. | LOW | 4 | Document and use that path for the first testers. It is not a Play listing. |
| RD-PILOT-NOTE | Pilot-country note | Internet sideload of an accessibility app is auto-blocked in ten markets. Users there need the "More details" / "Install anyway" path, or ADB. | LOW | 4 | Name the markets the architecture names: Singapore, Brazil, Hong Kong, India, Kenya, Nigeria, the Philippines, South Africa, Thailand, and Vietnam. Do not conflate that list with the developer-verification countries (Brazil, Indonesia, Singapore, Thailand, then global in 2027). Also note that ADB installs are not subject to developer verification. |
| RD-PLAY-DECISION | Play-SKU decision recorded, not built | The architecture's honest shape is signed APK plus ADB. The static-script SKU is a later option whose value is store presence, not capability. | LOW | 4 | Write the decision down: not this build; autonomous product stays off Play; scripted SKU is not started. See AF-PLAY-SKU. |
| RD-DUMBPIPE-DOC | Dumb-pipe option documented, not built | The architecture says start with the terminated relay and keep the dumb-pipe as a documented hardening step. | LOW | 2 | A short note in-repo: phone-as-MCP-server, keys only on the phone, why it was not built. Also note the stdio-shim E2E variant as the same family of hardening. No implementation. |

### Anti-Features (deliberately not built)

These are exclusions, not a backlog. "What to do instead" is the in-milestone alternative, or "nothing — do not build".

| ID | Feature | Why it gets requested | Why it is not built | What to do instead |
|---|---|---|---|---|
| AF-IOS | iOS, in any form | A phone twin sounds cross-platform. XCTest and a tethered lab phone look like a path. | No public API lets one app read or drive another. WDA, iPhone Mirroring, HID hardware, jailbreaks, and enterprise certificates are tethered, pixel-only, or not routes. A lab phone is not this release. | Nothing. Do not build a Mac companion, a WDA runner, or an OCR "poor man's DOM". Superseded on 2026-12-28: an on-phone XCUITest runner is planned in `ios/` (`ios/.planning/sources/architecture.md`). |
| AF-PLAY-LISTING | Google Play listing of the autonomous agent | Store presence, auto-update, no Restricted Settings. | Play policy, confirmed 2026-12-01: any Accessibility API use that lets an app autonomously initiate, plan, and execute actions or decisions is strictly prohibited for non-tools. Automation tools and assistants are named non-tools. | Sideload and ADB. RD-RELEASE, RD-ADB-DEFAULT, RD-PILOT-NOTE. |
| AF-A11Y-TOOL | Declaring `isAccessibilityTool` | The flag exempts an app from the autonomous-use prohibition and can reveal `accessibilityDataSensitive` fields. | It is a named enforcement trigger. This app is not an accessibility tool. Declaring it to dodge the rule is the thing Play and Play Protect are aimed at. | Leave the flag unset (TS-NOT-TOOL). Design around hidden login and payment fields with the vault and human takeover. |
| AF-NEW-FLY | A new Fly app | A clean relay hostname feels simpler than reusing a live app. | The owner locked the relay to the existing `fsb-server`. A second app splits pairing, trust, and operations. | Topology B on `fsb-server` / `full-selfbrowsing.com` only. |
| AF-UPSTREAM-PR | Writing to or opening a PR against `github.com/fullselfbrowsing/FSB` | The MCP server changes "belong" upstream. | The owner migrates and opens that PR after testing. This run must not touch that repo. | Clone the server into this repository and change it here (TS-REPO). |
| AF-DUMB-PIPE | Dumb-pipe end-to-end relay, and the stdio-shim E2E variant | The terminated relay operator can read trees and screenshots. | The architecture starts with the terminated relay and keeps the dumb pipe as documented hardening. Building it pushes OAuth, PRM, and the stateless wire format onto the phone. | RD-DUMBPIPE-DOC only. Mitigate with no persisted screen content, short retention, and tool-description disclosure. |
| AF-APPFUNCTIONS | AppFunctions / `EXECUTE_APP_FUNCTIONS` execution | It is the sanctioned "tools" shape on Android and would beat intent-scraping. | The permission is `internal\|role`, granted to preinstalled assistant apps. It is not available to this sideload. | Keep the catalog descriptor format so the backing can swap later (RD-CATALOG). Do not build the grant or a private-preview integration. |
| AF-PLAY-SKU | Play-compliant scripted SKU | The policy allows deterministic, human-defined scripts, which is how Tasker-style apps stay on Play. | It is not the product. No runtime planning. The architecture says record the decision once the autonomous product has users, not build it. | RD-PLAY-DECISION only. |
| AF-FAKE-TOOLS | Implementing or faking the ten tools with no phone meaning | A complete-looking tool list is tempting, and some clients may call them. | No phone meaning. Mobile action sets converge on tap, long press, swipe, type, key, open app, wait, and status. A fake success is worse than absence. | Hide them (TOOL-H01–H10). Drive the system file picker as ordinary UI if a flow needs a file. In-app search boxes are ordinary refs. |
| AF-WEBRTC | WebRTC as the control channel | Device-streaming products use it, and a live video phone looks like the product. | No coding-agent client embeds a WebRTC MCP transport. The architecture skips it on latency and ICE failure, not taste. | WebSocket bridge. Text-first snapshots. Screenshots on demand. |
| AF-MIRROR-PRODUCT | Shipping the mirror page as the product | Unmodified FSB driving a DOM mirror avoids writing a Kotlin projector. | Extra hop, requires desktop Chrome, inherits frame and shadow assumptions the phone tree does not have, and changes nothing about policy. | Phase 0 spike only (RD-SPIKE). Kotlin projector emits the grammar directly. |
| AF-HTML-GRAMMAR | Replacing the snapshot grammar with HTML "because models prefer HTML" | Web studies sometimes show HTML beating accessibility trees. | Those wins come from layout and attributes mobile trees do not carry, at several times the tokens. Syntax itself did not move MobiBench accuracy. The grammar is kept for reuse. | TS-GRAMMAR. Change it only if RD-SPIKE documents a measured reason before Kotlin is committed. |
| AF-QUERY-ALL | `QUERY_ALL_PACKAGES` | Listing every installed app is the obvious way to implement `list_tabs`. | Not a permitted automation use. | `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>` (TS-VISIBILITY). |
| AF-DATASYNC | `dataSync` foreground service | It is the default type people pick for a socket. | Android 15 limits it to 6 hours in 24 and bans `BOOT_COMPLETED` launch. `specialUse` review matters only for a Play SKU this project is not submitting. | `connectedDevice` or `specialUse` (RD-FGS). |
| AF-REFRESH-POLL | Faking `refresh-poll` trigger mode | The browser tool advertises it. | A phone window does not refresh like a tab. Polling by reload has no meaning and would burn the no-go and confirmation rules. | Reject that mode. Implement `live-observe` only (RD-TRIGGERS). |
| AF-TASKS-EXT | Official MCP Tasks extension | 2026-07-28 moved tasks into an extension, and new clients will want it. | The architecture says layer it on later. This milestone's portable pattern is the existing task tools. | RD-LONGACTION. Do not block Phase 2 on the extension. |
| AF-CLOUD-DEVICE | Dedicated or cloud device as the product | Genymotion or a Mobilerun-style cloud phone avoids Play, OEMs, and logged-in-app friction. | Not the user's phone: no SIM, no 2FA, no account binding. The core value is the user's own phone. | User's device over ADB or the existing relay. An emulator is fine for a check this run cannot otherwise execute; it is not the product. |
| AF-PHONE-OAUTH | Phone-hosted MCP server using OAuth on the LAN | Putting the MCP server on the phone avoids the laptop hub. | Claude Code sends OAuth credentials only to HTTPS or localhost. A LAN phone server cannot use that OAuth. | Stdio hub on the laptop, or the public `fsb-server` resource server. Header or token auth for the LAN device socket (TS-LAN). |
| AF-SELF-REFLECT | Reflective stuck detection or a second agent loop on the phone | Agents "should notice" when they are stuck. | MobiBench found self-reflection hurt every model. FSB already has a mechanical detector. | TS-STUCK. |
| AF-SECRETS-ON-WIRE | Raw secrets on the WebSocket, or a PIN/PBKDF2 port of the browser vault | Porting `secure-config.js` is the obvious reuse. PR #173 also shows a KeePass PIN vault and a 10-second reveal. | The architecture replaces key derivation with Keystore and biometric unlock. The model sees ids and masked metadata only. | RD-VAULT. |
| AF-PR173-PRODUCT | Importing PR #173's product changes as Android features | The same PR is the design source, so it is easy to treat the whole branch as scope. | That branch also retires the live dashboard, adds a `settings` tool, swaps vault implementations, and installs a native-messaging helper. Those are browser-product changes. The locked tool count for this milestone is the architecture's 72, not that branch's 70. | RD-DESIGN only. Keystore vault, not PIN/KDBX and not 1Password. No `settings` tool. No native host. No PhantomStream control channel. |
| AF-PERSIST-SCREEN | Persisting trees or screenshots on the relay | Logs make debugging easier. | The Phase 2 exit criterion is that the relay holds no persisted screen content. The operator already sees plaintext in flight. | No persistence. State the retention policy in tool descriptions (RD-REMOTE, RD-DIRECTORY). |
| AF-AGENT-OTP | Agent reads or fills OTPs from SMS, notifications, or the tree | End-to-end tasks stall on 2FA if the human must type. | That channel is the exfiltration path, and the platform is closing it. | TS-OTP. Human types the code on the phone. |
| AF-PROMPT-SAFETY | Safety as prompt text only | Faster than on-device gates. | A hijacked model does not have to follow the prompt. Measured browser-agent attack rates are why the rails are on-device. | TS-NOGO through TS-KILL, plus RD-CLASSIFIER. |
| AF-SECURE-BYPASS | Bypassing `FLAG_SECURE` with another capture path | Login and payment screens are exactly where a screenshot would help, and they are the screens that fail `takeScreenshot`. | The platform error is the contract. A second capture path is covert and fights the sensitive-data flag. | Return the error. Human takeover. Vault fill where the node is editable (RD-VAULT). |
| AF-SHIZUKU | Shizuku or shell-persistence as the install product | ADB enable does not survive reboot, and Shizuku is the usual fix. | The architecture cites that redo-after-reboot cost as a reason the ADB path needs a laptop, not as a component to build. | `install --phone` over ADB. Document the reboot limitation (RD-ADB-DEFAULT). |
| AF-FORCE-STOP | `close_tab` force-stopping another app | Browser `close_tab` closes a tab. Users will expect the phone equivalent to kill the app. | There is no public API for one app to force-stop another. Pretending otherwise breaks trust in `hadEffect`. | `GLOBAL_ACTION_HOME`, and say so. TOOL-A13 is adapted and weak on purpose. |
| AF-HOLD-OPEN | Holding long remote calls open until the phone finishes | Simplest implementation of `run_task` is to not return. | Client timeouts will cut the call, and the 2026-07-28 transport will not redeliver. The retry then double-taps unless idempotency exists. | RD-LONGACTION and RD-IDEMPOTENT. |
| AF-COVERT | Hidden remote access, a silent icon, or no acting state | A quieter agent is less annoying. | The human must be able to see that a remote agent is bound and acting, and stop it without the screen. | TS-INDICATOR, TS-KILL, TS-CONSENT. |
| AF-SECOND-PROTOCOL | A phone-specific tool list or envelope | `tap`, `swipe`, and `open_app` match other mobile agents better than `click` and `open_tab`. | The port's value is the TypeScript side, the prompts, and the skill staying untouched. | TS-ENVELOPE, TS-TOOL-SURFACE, the tool tables below. |

## Tool classification (REQ-ready)

72 tools. 34 direct, 28 adapted, 10 hidden. Counts match the architecture's table. Every direct and adapted row is in this milestone. Every hidden row is an anti-feature, not a Phase 5 tool.

Contract reminders that apply to every implemented tool:

- Same tool name and, for direct tools, same parameters.
- Actions still require `visual_reason` and an allowlisted `client`.
- Mutations go through the queue. Read-only tools bypass it.
- A miss on a ref returns `refStale:true`, not a guessed coordinate.
- Password values never come back.
- Tree text is datamarked from Phase 1.
- Phase 1 `--phone` must not advertise Phase 2 or Phase 3 tools, and must not advertise hidden tools.

### Direct — 34 tools, contract unchanged

| ID | Tool | Phone behavior | Complexity | Phase | Depends on |
|---|---|---|---|---|---|
| TOOL-D01 | `click` | `ACTION_CLICK` on the resolved node; `dispatchGesture` tap at bounds centre if the action fails | LOW | 1 | TS-REFS, TS-VERIFY |
| TOOL-D02 | `double_click` | Two taps via `dispatchGesture` | MEDIUM | 1 | TS-REFS |
| TOOL-D03 | `double_click_at` | Two taps via `dispatchGesture` at coordinates | MEDIUM | 1 | TS-SERVICE |
| TOOL-D04 | `click_and_hold` | `ACTION_LONG_CLICK`, gesture fallback | LOW | 1 | TS-REFS |
| TOOL-D05 | `click_at` | `dispatchGesture` tap at coordinates | MEDIUM | 1 | TS-SERVICE |
| TOOL-D06 | `drag` | `dispatchGesture` stroke (20 strokes, 60 s cap) | MEDIUM | 1 | TS-SERVICE |
| TOOL-D07 | `scroll_at` | `dispatchGesture` stroke at coordinates | MEDIUM | 1 | TS-SERVICE |
| TOOL-D08 | `type_text` | `ACTION_SET_TEXT`; else service `InputConnection`; else agent IME | MEDIUM | 1 | TS-SERVICE, TS-PASSWORD-MASK |
| TOOL-D09 | `clear_input` | `ACTION_SET_TEXT` empty, same fallbacks as type | LOW | 1 | TOOL-D08 |
| TOOL-D10 | `insert_text` | IME `commitText` at the cursor | MEDIUM | 1 | TS-SERVICE |
| TOOL-D11 | `press_enter` | IME editor action, else `KEYCODE_ENTER` through the InputConnection | LOW | 1 | TS-SERVICE |
| TOOL-D12 | `check_box` | `ACTION_CLICK` on a checkable node, verified by `isChecked` | LOW | 1 | TS-REFS, TS-VERIFY |
| TOOL-D13 | `focus` | `ACTION_FOCUS` / `ACTION_ACCESSIBILITY_FOCUS` | LOW | 1 | TS-REFS |
| TOOL-D14 | `select_text_range` | `ACTION_SET_SELECTION` | MEDIUM | 1 | TS-REFS |
| TOOL-D15 | `scroll` | `ACTION_SCROLL_FORWARD` / `BACKWARD` on the container, swipe fallback | MEDIUM | 1 | TS-REFS |
| TOOL-D16 | `go_back` | `GLOBAL_ACTION_BACK` | LOW | 1 | TS-SERVICE |
| TOOL-D17 | `back` | `GLOBAL_ACTION_BACK` with `back`'s status envelope, distinct from `go_back` | LOW | 1 | TOOL-D16 |
| TOOL-D18 | `get_page_snapshot` | Markdown projection of `getWindows()`. Core of the port. | HIGH | 1 | TS-GRAMMAR, TS-REFS, TS-DATAMARK |
| TOOL-D19 | `read_page` | Text walk of the active window with the same stability wait | MEDIUM | 1 | TS-GRAMMAR, TS-DATAMARK |
| TOOL-D20 | `get_text` | Node text and content description | LOW | 1 | TS-REFS, TS-DATAMARK |
| TOOL-D21 | `get_attribute` | Node properties | LOW | 1 | TS-REFS, TS-PASSWORD-MASK |
| TOOL-D22 | `get_site_guide` | Same contract, keyed by package instead of domain | MEDIUM | 3 | RD-MEMORY |
| TOOL-D23 | `complete_task` | Same envelope, closes the recorder session | LOW | 1 | TS-RECORDER |
| TOOL-D24 | `partial_task` | Same envelope, closes the recorder session | LOW | 1 | TS-RECORDER |
| TOOL-D25 | `fail_task` | Same envelope, closes the recorder session | LOW | 1 | TS-RECORDER |
| TOOL-D26 | `list_sessions` | Same contract over the Kotlin recorder | MEDIUM | 3 | TS-RECORDER, RD-REPLAY |
| TOOL-D27 | `get_session_detail` | Same contract | MEDIUM | 3 | TS-RECORDER, RD-REPLAY |
| TOOL-D28 | `get_session_replay` | Same contract, replay manifest | MEDIUM | 3 | RD-REPLAY |
| TOOL-D29 | `replay_session` | Same contract, one on-phone approval card before replay runs | HIGH | 3 | RD-REPLAY, TS-GATES |
| TOOL-D30 | `get_logs` | Same contract; messaging bodies not retained | MEDIUM | 3 | TS-RECORDER, TS-NORETAIN |
| TOOL-D31 | `search_memory` | Same contract; `domain` filter is package | MEDIUM | 3 | RD-MEMORY |
| TOOL-D32 | `get_memory_stats` | Same contract | LOW | 3 | RD-MEMORY |
| TOOL-D33 | `start_visual_session` | Remains the `TOOL_REMOVED` stub it is today. Do not revive a visual-session product. | LOW | 1 | TS-TOOL-SURFACE |
| TOOL-D34 | `end_visual_session` | Remains the `TOOL_REMOVED` stub it is today | LOW | 1 | TS-TOOL-SURFACE |

Direct phase split: 26 in Phase 1 (TOOL-D01–D21 and D23–D25, D33–D34), 8 in Phase 3 (TOOL-D22, D26–D32). All 34 are v1.

### Adapted — 28 tools, contract survives with renamed semantics

| ID | Tool | Phone behavior | Complexity | Phase | Depends on |
|---|---|---|---|---|---|
| TOOL-A01 | `drag_variable_speed` | Gesture chain with `continueStroke` | MEDIUM | 1 | TS-SERVICE |
| TOOL-A02 | `drag_drop` | Gesture from source bounds centre to target bounds centre | MEDIUM | 1 | TS-REFS |
| TOOL-A03 | `press_key` | Back, home, dpad, enter, and keycodes via global actions and the IME. `ctrl` / `shift` / `alt` dropped, not faked. | MEDIUM | 1 | TS-SERVICE |
| TOOL-A04 | `select_option` | Click the spinner, then choose the option text in the new window | MEDIUM | 1 | TS-REFS, TS-VERIFY |
| TOOL-A05 | `right_click` | Long press (context menu). Not a desktop right click. | LOW | 1 | TS-REFS |
| TOOL-A06 | `scroll_to_top` | Repeat scroll until the snapshot hash stops changing | MEDIUM | 1 | TOOL-D15, TS-STUCK |
| TOOL-A07 | `scroll_to_bottom` | Repeat scroll until the snapshot hash stops changing | MEDIUM | 1 | TOOL-D15, TS-STUCK |
| TOOL-A08 | `scroll_to_element` | `ACTION_SHOW_ON_SCREEN`, else scroll until the locator resolves | MEDIUM | 1 | TS-REFS |
| TOOL-A09 | `navigate` | `ACTION_VIEW` intent, deep link, or app shortcut. Android resolves the handler. `url` is not a browser navigation. | MEDIUM | 1 | TS-SERVICE |
| TOOL-A10 | `list_tabs` | `getWindows()` plus launchable apps from `queryIntentActivities(MAIN/LAUNCHER)` | MEDIUM | 1 | TS-VISIBILITY |
| TOOL-A11 | `open_tab` | Launch an app by package or deep link | MEDIUM | 1 | TS-SERVICE, TS-NOGO |
| TOOL-A12 | `switch_tab` | Bring an app forward (launch intent, recents) | MEDIUM | 1 | TS-SERVICE |
| TOOL-A13 | `close_tab` | `GLOBAL_ACTION_HOME`. Weak on purpose. Must not claim a force-stop. | LOW | 1 | TS-SERVICE, AF-FORCE-STOP |
| TOOL-A14 | `get_dom_snapshot` | JSON projection: `elementId`, `type` (class), `text`, `position`, `interactionState`, `accessibilityName`, `implicitRole`, `selectors` holding a device locator. Omit `class`, `htmlContext`, `visibility.zIndex`. Delta encoding kept. Honor the advertised element cap. | HIGH | 1 | TS-REFS, TS-DEFECTS |
| TOOL-A15 | `capture_screenshot` | `takeScreenshot`, viewport only, JPEG not PNG, about 720 px wide, 333 ms minimum interval, fails on secure windows. `full_page`, `element`, `device_mode` dropped from the schema. | MEDIUM | 1 | TS-SCREENSHOT |
| TOOL-A16 | `run_task` | On-phone loop and a handle the client polls. Hidden in Phase 1. | HIGH | 2 | RD-LONGACTION, RD-FGS |
| TOOL-A17 | `stop_task` | Stops that on-phone loop. Hidden in Phase 1. Included because the classification lists it with the trio. | MEDIUM | 2 | TOOL-A16 |
| TOOL-A18 | `get_task_status` | Status for the handle. Hidden in Phase 1. | MEDIUM | 2 | TOOL-A16 |
| TOOL-A19 | `trigger` | `live-observe` on `TYPE_WINDOW_CONTENT_CHANGED`, filtered to a locator. Condition engine ported as-is. | HIGH | 3 | RD-TRIGGERS |
| TOOL-A20 | `stop_trigger` | Same contract | LOW | 3 | TOOL-A19 |
| TOOL-A21 | `get_trigger_status` | Same contract | LOW | 3 | TOOL-A19 |
| TOOL-A22 | `list_triggers` | Same contract | LOW | 3 | TOOL-A19 |
| TOOL-A23 | `list_credentials` | Ids and masked metadata only | MEDIUM | 3 | RD-VAULT |
| TOOL-A24 | `fill_credential` | Keystore unlock with biometric, fill on the phone, secret never on the wire | HIGH | 3 | RD-VAULT, TS-GATES |
| TOOL-A25 | `list_payment_methods` | Ids and masked metadata only | MEDIUM | 3 | RD-VAULT |
| TOOL-A26 | `use_payment_method` | On-phone confirmation, fill on the phone, secret never on the wire | HIGH | 3 | RD-VAULT, TS-GATES |
| TOOL-A27 | `search_capabilities` | Same descriptor search. `service` is a package. | MEDIUM | 3 | RD-CATALOG |
| TOOL-A28 | `invoke_capability` | Execute an intent, deep link, app shortcut, or notification `RemoteInput`. No page-world fetch. | HIGH | 3 | RD-CATALOG, TS-GATES |

Adapted phase split: 15 in Phase 1 (TOOL-A01–A15), 3 in Phase 2 (TOOL-A16–A18), 10 in Phase 3 (TOOL-A19–A28). All 28 are v1.

### Hidden — 10 tools, not implemented and not faked

Negative requirements. The Phase 1 phone tool list must not include them. A call that still arrives must not return a fake success.

| ID | Tool | Why it has no phone meaning | Complexity of hiding | Phase | Instead |
|---|---|---|---|---|---|
| TOOL-H01 | `hover` | No hover on a touch screen | LOW | not built | Do not advertise |
| TOOL-H02 | `drop_file` | No desktop drop target | LOW | not built | Drive the system file picker as ordinary UI if a task needs a file |
| TOOL-H03 | `upload_file` | No page-world file input | LOW | not built | Same as TOOL-H02 |
| TOOL-H04 | `execute_js` | No page world | LOW | not built | Do not advertise |
| TOOL-H05 | `set_attribute` | No DOM attributes to set | LOW | not built | Do not advertise |
| TOOL-H06 | `fill_sheet` | Spreadsheet document model, not a phone surface | LOW | not built | Do not advertise |
| TOOL-H07 | `read_sheet` | Same | LOW | not built | Do not advertise |
| TOOL-H08 | `search` | No browser find-in-page. In-app search fields are ordinary refs. | LOW | not built | `type_text` on the search field the snapshot already shows |
| TOOL-H09 | `go_forward` | No history stack | LOW | not built | Do not advertise |
| TOOL-H10 | `refresh` | No page reload | LOW | not built | Do not advertise |

## Feature Dependencies

```
RD-SPIKE (measurement table)
    └──gates──> TS-GRAMMAR (keep FSB grammar, or change it only with a written reason)
                    └──requires──> TS-REFS
                                       └──requires──> TOOL-D01..D21, TOOL-A01..A15

TS-REPO (clone server into this repo)
    └──requires──> TS-BRIDGE
                       ├──requires──> TS-NEARBY (adb reverse + install --phone)
                       │                  └──requires──> TS-QR (60s QR, 60-day binding)
                       ├──requires──> TS-LAN (cable-free nearby; hub stays loopback)
                       └──requires──> RD-SDK (stdio 2026-07-28 when the server is cloned)

TS-SERVICE + TS-GRAMMAR + TS-REFS
    └──requires──> TS-VERIFY, TS-SCREENSHOT, TS-STUCK, TS-PASSWORD-MASK
                       └──requires──> Phase 1 exit task (launcher → messaging → calendar)

TS-BRIDGE
    └──requires──> TS-NOGO, TS-SELF-DISABLE, TS-PAUSE, TS-GATES, TS-OTP,
                   TS-INDICATOR, TS-KILL, TS-CONSENT, TS-DATAMARK
                       └──styled by──> RD-DESIGN (ships with the surface, not after)

TS-RECORDER + TOOL-D23..D25
    └──requires──> RD-REPLAY (TOOL-D26..D30) in Phase 3
                       └──requires──> TS-NORETAIN, TS-GATES

TS-NEARBY phone client speaking the envelope
    └──requires──> RD-REMOTE (existing fsb-server, terminated relay)
                       ├──requires──> RD-OAUTH
                       ├──requires──> RD-WIRES
                       ├──requires──> RD-DISCONNECT
                       ├──requires──> RD-IDEMPOTENT
                       ├──requires──> RD-LONGACTION (TOOL-A16..A18)
                       │                  └──requires──> RD-FGS ──requires──> RD-FCM
                       ├──requires──> RD-DASHBOARD (revocation uses TS-QR end states)
                       └──requires──> RD-DIRECTORY
                                          └──documents──> RD-DUMBPIPE-DOC (does not implement AF-DUMB-PIPE)

TS-SELF-DISABLE hook (Phase 1)
    └──requires──> RD-CLASSIFIER (Phase 3) to be a real flag, not a permanent no-op

TS-DATAMARK (Phase 1 tree text)
    └──extended by──> RD-DATAMARK (Phase 3 logs, replay, capability echoes)

TS-PASSWORD-MASK + TS-GATES
    └──requires──> RD-VAULT (TOOL-A23..A26)

TS-SERVICE events
    └──requires──> RD-TRIGGERS (TOOL-A19..A22)
                       └──conflicts──> AF-REFRESH-POLL

RD-CATALOG (TOOL-A27..A28)
    └──shaped for later swap──> AF-APPFUNCTIONS (grant not built)

RD-MEMORY
    └──requires──> TOOL-D22, TOOL-D31, TOOL-D32

Phase 1–3 shippable APK
    └──requires──> RD-RELEASE, RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION

AF-PLAY-LISTING ──conflicts──> the autonomous agent
AF-A11Y-TOOL ──conflicts──> TS-NOT-TOOL
AF-NEW-FLY ──conflicts──> RD-REMOTE
AF-MIRROR-PRODUCT ──conflicts──> TS-GRAMMAR as the product path
AF-WEBRTC ──conflicts──> TS-ENVELOPE
AF-UPSTREAM-PR ──conflicts──> TS-REPO
AF-PR173-PRODUCT ──conflicts──> RD-VAULT and the 72-tool classification
AF-IOS ──conflicts──> the entire milestone
```

### Dependency Notes

- **RD-SPIKE gates TS-GRAMMAR:** The spike is not a product phase sitting in front of the user. It is the measurement that either confirms the grammar or writes down why it must change. Do not commit the Kotlin projector against an unmeasured grammar, and do not ship the mirror as the driver.
- **TS-BRIDGE requires the loopback hub to stay loopback:** Nearby USB uses `adb reverse`. Cable-free nearby uses TS-LAN. Remote uses RD-REMOTE. None of the three is a non-loopback bind of the hub.
- **TS-QR is shared:** Phase 1 prints it in the terminal. Phase 2's dashboard is a surface that already exists once built, so it prints the same 60-second QR. Revocation on the dashboard and the 60-day / wipe / cache-clear ends are one binding lifecycle, not two pairing systems.
- **Phase 1 safety hook requires Phase 3 classifier:** Build the self-disable input in Phase 1, including "classifier flagged". Implement the classifier in Phase 3. A stub that never flags does not close RD-CLASSIFIER.
- **TS-RECORDER requires Phase 3 replay, not the other way around:** `complete_task` / `partial_task` / `fail_task` close sessions in Phase 1. Listing and replaying those sessions is Phase 3 and cannot be dropped because the writer already exists.
- **RD-LONGACTION requires RD-FGS and RD-IDEMPOTENT:** A handle that resumes a dead process, or a retry that taps again, fails the remote exit criterion.
- **RD-DESIGN enhances every user-visible surface and conflicts with a polish phase:** Consent, gates, badge, acting state, notification, kill switch, scanner, dashboard, vault approval, and replay card take their palette from PR #173 when they are built.
- **RD-CATALOG conflicts with building AppFunctions now:** The descriptor shape is the extension point. The grant is the anti-feature.
- **AF-PLAY-LISTING conflicts with the product:** The scripted SKU is the only Play-shaped idea in the architecture, and it is a recorded decision, not a build.
- **Phase order is the dependency order:** 0 measurement, 1 nearby contract and rails, 2 remote on the existing relay, 3 parity that sits on the recorder and the service, 4 distribution of the thing those phases built. Do not reorder Phase 4 ahead of a shippable APK. Do not reorder Phase 2 ahead of a phone that already speaks the envelope.

## MVP Definition

### Launch With (v1)

v1 is this milestone. It is the whole architecture. The list is grouped by phase so it can be sequenced. Nothing in the list is optional.

**Phase 0**

- [ ] RD-SPIKE — measurement table (tokens, fidelity, latency, RecyclerView ref stability). Not the product.

**Phase 1 — nearby phone**

- [ ] TS-REPO, TS-BRIDGE, RD-SDK, TS-NEARBY, TS-QR, TS-LAN
- [ ] TS-ENVELOPE, TS-TOOL-SURFACE, TS-QUEUE-OWNERSHIP, TS-PING
- [ ] TS-GRAMMAR, TS-DISPATCH-FIELDS, TS-REFS, TS-VERIFY, TS-STUCK, TS-PASSWORD-MASK, TS-DEFECTS
- [ ] TS-SERVICE, TS-SCREENSHOT, TS-VISIBILITY, TS-NOT-TOOL
- [ ] TOOL-D01–D21, TOOL-D23–D25, TOOL-D33–D34
- [ ] TOOL-A01–A15
- [ ] TOOL-H01–H10 absent, not faked
- [ ] TOOL-A16–A18 and Phase 3 tools absent, not faked
- [ ] TS-RECORDER and the three task-close tools
- [ ] TS-NOGO, TS-SELF-DISABLE (hook plus four non-classifier triggers), TS-PAUSE, TS-GATES, TS-OTP, TS-INDICATOR, TS-KILL, TS-CONSENT, TS-DATAMARK, TS-NORETAIN
- [ ] RD-DESIGN on every Phase 1 surface
- [ ] Exit: launcher → messaging app → calendar over stdio, model round trip dominates wall time

**Phase 2 — remote phone on existing `fsb-server`**

- [ ] RD-REMOTE, RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT
- [ ] RD-LONGACTION, TOOL-A16, TOOL-A17, TOOL-A18
- [ ] RD-FGS, RD-FCM
- [ ] RD-DASHBOARD, RD-DIRECTORY, RD-DUMBPIPE-DOC
- [ ] TS-CONSENT names the remote agent
- [ ] RD-DESIGN on the dashboard and remote consent
- [ ] Exit: same task from claude.ai and Claude Code against a phone on cellular; no persisted screen content

**Phase 3 — parity**

- [ ] RD-VAULT, TOOL-A23–A26
- [ ] RD-TRIGGERS, TOOL-A19–A22, AF-REFRESH-POLL enforced
- [ ] RD-MEMORY, TOOL-D22, TOOL-D31, TOOL-D32
- [ ] RD-CATALOG, TOOL-A27, TOOL-A28, catalog shaped for a later AppFunctions swap
- [ ] RD-REPLAY, TOOL-D26–D30, one approval card
- [ ] RD-CLASSIFIER wired into TS-SELF-DISABLE
- [ ] RD-DATAMARK extended to logs, replay, and capability echoes
- [ ] RD-DESIGN on vault and replay surfaces

**Phase 4 — distribution**

- [ ] RD-RELEASE, RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION

### Add After Validation (v1.x)

None. Do not invent a v1.x cut. The owner locked one milestone over phases 0–4.

Documented hardening that must not be scheduled here either:

- Dumb-pipe implementation (AF-DUMB-PIPE). The document is RD-DUMBPIPE-DOC, already in v1.
- AppFunctions grant (AF-APPFUNCTIONS). The catalog shape is RD-CATALOG, already in v1.
- Play scripted SKU (AF-PLAY-SKU). The decision record is RD-PLAY-DECISION, already in v1.
- Official MCP Tasks extension (AF-TASKS-EXT).

### Future Consideration (v2+)

None in this requirements set. Items that sound like a future version are anti-features for this project, not a backlog:

- iOS, including a tethered lab phone
- Play listing of the autonomous agent
- A new Fly app
- A PR from this run onto `fullselfbrowsing/FSB`

If a later milestone reopens any of those, it needs a new owner decision. This file must not smuggle them in as "deferred".

## Feature Prioritization Matrix

Every in-milestone row is P1. Phase is sequence. P2 and P3 are unused on purpose so a later pass cannot demote Phase 2–4 to "should have".

| Feature group | User value | Implementation cost | Priority | Phase |
|---|---|---|---|---|
| Mirror-page spike (RD-SPIKE) | HIGH as a gate, none as a product | MEDIUM | P1 | 0 |
| Bridge seam, envelope, queue, ownership | HIGH | HIGH | P1 | 1 |
| Snapshot grammar, refs, verification, screenshot fallback | HIGH | HIGH | P1 | 1 |
| 26 direct action/perception tools + 15 Phase 1 adaptations | HIGH | HIGH | P1 | 1 |
| Hide 10 tools; do not advertise Phase 2/3 tools yet | HIGH | LOW | P1 | 1 |
| Nearby install, adb reverse, QR 60s/60-day, LAN listener | HIGH | HIGH | P1 | 1 |
| On-device safety rails and PR #173 surfaces | HIGH | HIGH | P1 | 1 |
| SDK 2.0 stdio negotiation | MEDIUM | MEDIUM | P1 | 1 |
| Remote relay on existing fsb-server, OAuth, both wire shapes | HIGH | HIGH | P1 | 2 |
| device_disconnected, idempotent retry, run_task trio | HIGH | HIGH | P1 | 2 |
| Foreground service, FCM, dashboard, directory readiness | HIGH | HIGH | P1 | 2 |
| Keystore vault | HIGH | HIGH | P1 | 3 |
| Live-observe triggers, package memory, dozen guides | HIGH | HIGH | P1 | 3 |
| Intent catalog, replay, classifier, datamark extension | HIGH | HIGH | P1 | 3 |
| Signed release, ADB-as-default docs, pilot note, Play decision | HIGH | MEDIUM | P1 | 4 |
| iOS, Play autonomous listing, new Fly app, upstream PR | — | — | Do not build | — |
| Dumb-pipe build, AppFunctions grant, Play SKU, WebRTC, fake tools | — | — | Do not build | — |

## Competitor Feature Analysis

Grounded in the architecture's citations, not a new market survey. Use this to resist copying the wrong product. Confidence MEDIUM except where a primary page was fetched this session.

| Capability | What others do | What this milestone does |
|---|---|---|
| Perception | Mobilerun/DroidRun and Minitap are tree-first, screenshots selective. Gemini's agent runs in a platform virtual phone. STF and ws-scrcpy stream pixels. | FSB markdown grammar from `getWindows()`, mechanical screenshot fallback, no WebRTC control channel. |
| Control channel | Portal-style products expose a device stream and their own API. | Existing `{id, type, payload}` hub. Phone replaces only the last hop. |
| Distribution | Mobilerun Portal is the cited precedent for a signed GitHub APK. Tasker-style apps stay on Play by being static scripts. | Signed GitHub Release plus `install --phone`. Play autonomous listing is AF-PLAY-LISTING. Scripted SKU is recorded, not built. |
| Secrets | Browser FSB on the #173 branch moved through 1Password and then a KeePass PIN vault. | Keystore and biometric unlock. Those browser vaults are not the phone design. |
| Live view | PhantomStream and the retired FSB dashboard mirror a browser. The spike's prior art (STF, ws-scrcpy, Appium Inspector) never joined a tree to a DOM the way Phase 0 does. | Phase 0 harness only. Phase 2 dashboard lists agents and revokes them. It does not resurrect remote pixel control. |
| Safety | Claude for Chrome and Operator use blocked categories and confirmations. Banks in several countries already break while any third-party accessibility service is on. | On-device no-go list, self-disable, pause on touch, confirmation gates, human OTPs, visible indicator, kill switch. Not prompt text. |
| Policy | Play's Accessibility policy (fetched 2026-12-01) prohibits autonomous plan-and-execute use by non-tools, and names automation tools and assistants as non-tools. `isAccessibilityTool` is the exemption and is unavailable to this app. | Sideload and ADB. Flag unset. |

## Gaps

These do not remove a feature. They are unspecified details a later phase can settle without reopening the category.

- **Which twelve packages get guides.** RD-MEMORY requires them. The architecture does not name them. Phase 3 planning should pick the list from what the owner actually asks for. Do not substitute the browser catalog, and do not drop the row.
- **Injection classifier implementation.** RD-CLASSIFIER requires a flag that self-disables the service. Model, threshold, and dataset are unspecified. High complexity, still in Phase 3.
- **Idempotency handle shape.** RD-IDEMPOTENT requires that a retry not double-tap. The header name is not specified. Minimum bar: same MCP request id must not re-execute.
- **Relay "short retention" duration.** The hard exit criterion is no persisted screen content. How long non-screen operational logs live is not specified. Do not invent a retention window that stores trees or screenshots.
- **Idle-wait constants.** 500 ms maximum and 100 ms quiet are cited prior art, not a locked constant. Use them as the Phase 1 starting budget.
- **QR "about 60 seconds".** Treat 60 seconds as the expiry to test. Do not ship a multi-minute code.
- **Screenshot size.** "About 720 px" and "under roughly 90 KB" are the remote-path budgets. Phase 1 still captures JPEG at about 720 px on demand.
- **LAN listener crypto choice.** TLS-pinned or token-gated are both allowed. Recommendation above is token-gated QR plus TLS on the listener. The requirement that must not be dropped is "authenticated, and the hub stays loopback-only".
- **Tool-count drift against PR #173.** That branch reports 70 MCP tools after adding `settings`. This milestone's classification is the architecture's 72. Do not add `settings` to the phone surface to match the branch.
- **Hardware for the spike.** Exit criterion names a Pixel and one Samsung. PROJECT.md says log and continue when those devices are not available. The spike stays in the milestone either way.
- **Directory submission acceptance** is external. RD-DIRECTORY is the readiness artifacts only.

## Sources

- `.planning/PROJECT.md` — locked scope, safety, pairing timings, design requirement, repo boundary. HIGH.
- `.planning/sources/architecture.md` — tool classification (34/28/10), phases 0–4, topologies, bridge seam, distribution table. HIGH for what this project must build.
- [Play AccessibilityService policy](https://support.google.com/googleplay/android-developer/answer/10964491) — fetched 2026-12-01. Autonomous plan-and-execute use is prohibited for non-tools; automation tools and assistants are named non-tools; `isAccessibilityTool` is the exemption. HIGH.
- [FSB PR #173](https://github.com/fullselfbrowsing/FSB/pull/173) — "v0.9.99 — While We Were Here", branch `while-we-were-here`, open as of this session. HIGH that this is the design source the owner named. The PR body also contains browser-product changes that are anti-features here (AF-PR173-PRODUCT).
- [DESIGN.md on `while-we-were-here`](https://github.com/fullselfbrowsing/FSB/blob/while-we-were-here/DESIGN.md) — fetched 2026-12-01. Tokens, three palettes, motion, voice, overlay status colours. HIGH for the visual requirement. MEDIUM for which extension components have a 1:1 phone widget; the surface list in this file is mapped from the architecture's phone UI, not from a phone mock in the PR.
- Architecture citations for competitor and policy context (Mobilerun, MobiBench, DailyDroid, Play verification FAQ, dontkillmyapp, Claude connector docs) were not re-fetched in this pass. MEDIUM. They are used only to explain anti-features the owner already locked, not to add scope.

---
*Feature research for: FSB for Android*
*Researched: 2026-12-01*
