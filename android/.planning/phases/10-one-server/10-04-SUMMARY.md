---
phase: 10-one-server
plan: 04
subsystem: infra
tags: [fsb-mcp-server, android, adapter, agent-bridge, vault, mcp-tools, node-test]
one_liner: A tool call routed to a phone now arrives in the phone's shape or is refused before anything is sent. One hook in the two routed senders converts upstream's argument names, refuses browser-only tools with TOOL_NOT_ON_PHONE and a hint, and keeps the phone-only vault ref away from every browser. The whole vendored suite is green.

requires:
  - phase: 10-one-server
    provides: plan 10-03, the android slot reachable by key, the bridge's own answer to agent:register for a phone, the device stamp, and phoneWirePayload in phone/adapt.ts
  - phase: 10-one-server
    provides: plan 10-02, browser "android" resolved by kind, a phone never the default, the phone-only refusal with its hint
provides:
  - adaptForPhone and phoneHook in phone/adapt.ts, beside the existing isPhoneBrowser and phoneWirePayload
  - the hook call in sendBrowserMessage and in sendAgentScopedBridgeMessage, before the session registers
  - TOOL_NOT_ON_PHONE in errors.ts, rendered with the tool's name and the refusal's hint
  - optional phone-only arguments on fill_credential (ref, username_ref) and use_payment_method (ref)
  - the phone-automation-guide prompt registered beside upstream's prompts
  - test/phone-adapt.test.ts (35 tests) and test/phone-browser.test.ts (12 tests)
  - a vendored suite with no failing, cancelled, or skipped test
  - scripts/check-lan-interop.mjs reading the roster and naming the phone's key
affects: [10-05, 10-06]

tech-stack:
  added: []
  patterns:
    - "The hook reads only the browser key routeBrowserCall returned. For a phone it returns the message to send or a refusal; for anything else it returns null, except that a vault fill loses the phone-only keys"
    - "A message type one of the phone's listed tools serves is built by that list entry, so the adapter names no tool it maps and needs no edit when an entry is removed"
    - "A refusal is a tool result with success false, an errorCode, the tool's name, and a hint; it is returned before the agent scope registers, so nothing is written to any socket"
    - "End-to-end tests call the registered tools through an in-memory MCP client against one hub with a fake extension and a fake phone, and assert on what each socket was sent"
    - "Each guard is shown by breaking it for one run and reading which tests fail"

key-files:
  created:
    - vendor/fsb/mcp/test/phone-adapt.test.ts
    - vendor/fsb/mcp/test/phone-browser.test.ts
  modified:
    - vendor/fsb/mcp/src/phone/adapt.ts
    - vendor/fsb/mcp/src/agent-bridge.ts
    - vendor/fsb/mcp/src/errors.ts
    - vendor/fsb/mcp/src/phone/tool-surface.ts
    - vendor/fsb/mcp/src/tools/vault.ts
    - vendor/fsb/mcp/src/runtime.ts
    - vendor/fsb/mcp/test/device-socket.test.ts
    - vendor/fsb/mcp/test/pair-qr.test.ts
    - vendor/fsb/mcp/test/queue-ownership.test.ts
    - vendor/fsb/mcp/test/phone-surface.test.ts
    - vendor/fsb/mcp/test/defects.test.ts
    - scripts/check-lan-interop.mjs

key-decisions:
  - "The hook runs before scope.ensure in the agent-scoped sender, so a refused call sends no agent:register and does not move the session to the phone"
  - "Phone-only vault arguments enter the payload through a rest element and a spread in tools/vault.ts and are removed by phoneHook for every route that is not a phone, including a route with no browser key"
  - "A refusal for arguments that do not fit a phone tool carries an error sentence that begins with invalid_arguments and lists the required arguments, because mapFSBError would otherwise print it as a page-state message"
  - "A message type or action verb that nothing knows is refused under its own name, cut to 64 characters, with the general hint"
  - "The trigger conversion also renames attrName to attribute, which the plan's list did not include; the phone's tool declares attribute only, so the alias would otherwise be dropped"
  - "OS-SLOT, OS-REFUSE, and OS-ADAPT are marked complete; OS-DIFF stays unchecked because plans 10-05 and 10-06 still carry it"
  - "scripts/check-lan-interop.mjs was updated and syntax-checked and was not run, as the plan directs; plan 10-06 runs it"

patterns-established:
  - "A fake peer answers each request from a script and keeps every frame; a WebSocket ping round trip shows that nothing more was on its way"
  - "The text a refused tool call returns is compared with what mapFSBError renders for the same code, so a test names upstream's error code without the code appearing in the text"

requirements-completed: [OS-SLOT, OS-REFUSE, OS-ADAPT]

duration: 33min
completed: 2026-12-12
---

# Phase 10 Plan 04: The phone adapter, its hook, and a phone as a browser end to end Summary

**A tool call routed to a phone now arrives in the phone's shape or is refused before anything is sent. One hook in the two routed senders converts upstream's argument names, refuses browser-only tools with `TOOL_NOT_ON_PHONE` and a hint, and keeps the phone-only vault `ref` away from every browser. The whole vendored suite is green: 207 tests, 207 pass, 0 fail, 0 cancelled, 0 skipped.**

## Performance

- **Duration:** about 33 minutes
- **Started:** 2026-12-11T23:58:23Z
- **Completed:** 2026-12-12T00:32:00Z, to the nearest minute
- **Tasks:** 3 of 3, one commit each
- **Files changed:** 14 (2,025 insertions, 94 deletions). 1,538 of the insertions are the two new test files. `phone/adapt.ts` grew from 33 lines to 251.

## Accomplishments

- An agent on the unified server passes `browser: "android"` to `open_tab` or `list_tabs` and the call reaches the phone. Later calls that name no browser stay on the phone. Naming a browser moves the session back.
- The ten browser-only tools, the task runner (`run_task`, `stop_task`, `get_task_status`), `settings`, and any message type the phone does not serve are refused with `TOOL_NOT_ON_PHONE`, the tool's name, and a hint. The phone's socket receives nothing, and neither does any other socket. No `agent:register` is made for a refused call.
- The vault, trigger, memory, session, and capability tools take upstream's argument names on a phone. The conversion is in `phone/adapt.ts`. `ai/tool-definitions.cjs`, `extension/ai/tool-definitions.js`, and the phone app are untouched.
- `fill_credential` with `ref` sends a phone exactly `{ credential_id, ref }`. The same call on a browser session sends the browser the keys upstream sends and no `ref`.
- `tools/manual.ts` and `tools/read-only.ts` are byte-equal to the upstream snapshot. `runtime.ts` differs by two lines. `agent-bridge.ts` differs by twelve added lines and no changed line.
- Every vendored test that was red at the end of 10-03 is green, and `scripts/check-lan-interop.mjs` no longer calls members the bridge does not have.

## Task Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | `19dc046` | feat(10-04): shape or refuse every tool call routed to a phone |
| 2 | `3f81bd4` | feat(10-04): offer the phone guide and prove a phone as a browser end to end |
| 3 | `142ee82` | test(10-04): close the remaining red vendored tests for a phone as a browser |

No commit carries a Co-Authored-By trailer. Nothing was pushed.

## Finding 2: the vault arguments

**The finding.** Upstream's `fill_credential` takes `credential_id`, `domain`, and `tab_id`. Upstream's `use_payment_method` takes `payment_method_id` and `tab_id`. Neither takes a ref. The phone app fills one field named by its ref in the phone's snapshot, and refuses a vault frame that has no `ref` or that carries any key it does not declare.

**Closed on the phone's side.** `tools/vault.ts` declares `ref` and `username_ref` on `fill_credential` and `ref` on `use_payment_method`, all optional and each described as "Phone only, ignored for a browser." The handler puts them in the payload only when the caller gave them. For a call routed to a phone, `adaptForPhone` renames `credentialId` to `credential_id` (and `paymentMethodId` to `payment_method_id`), and the phone tool's own schema keeps `ref` and `username_ref` and drops `domain`, `vaultProtocol`, and `tab_id`. The phone is sent exactly `{ credential_id, ref }`, with `username_ref` when given, under the phone tool's 42 second timeout. A call with no `ref`, no login id, an id that is not a vault id, or a ref that is not `eN` is refused as `invalid_arguments` and nothing is sent.

**Closed on the browser's side.** `phoneHook` is called with the browser key the call was routed to. When that key is not a phone's (a Chrome key, a Safari key, or no key at all) and the message is `mcp:fill-credential` or `mcp:use-payment-method` and its payload has a `ref` or `username_ref` key, the hook returns the same message without those two keys. Every other message for a browser gets `null`, which leaves it as upstream built it. So a browser never receives a ref.

**Shown by.** `phone-adapt.test.ts`: the hook on a Chrome key, a Safari key, and on `null`, with each key alone and with a key present but undefined; key order equal to upstream's. `phone-browser.test.ts`: the sorted payload keys a fake extension receives for `fill_credential` with `ref` and `username_ref` equal the sorted keys for the same call without them, the frame contains neither ref value anywhere, and the same for a card. A fake phone receives `{ credential_id, ref }` and nothing else.

### Lines added to tools/vault.ts

Ten lines added. Four upstream lines changed, each by gaining a rest element or a spread of the new keys.

```
24a25,27
> // A paired phone fills one field, named by its ref in the phone's snapshot.
> // A browser finds its own fields and never receives a ref (phone/adapt.ts).
> const phoneRef = () => z.string().regex(/^e[1-9][0-9]{0,8}$/).optional();
117a121,122
>       ref: phoneRef().describe('The ref of the password field in the phone\'s current snapshot, such as e12. Phone only, ignored for a browser.'),
>       username_ref: phoneRef().describe('The ref of the username field in the same snapshot, when the screen has one. Phone only, ignored for a browser.'),
119c124
<     async ({ credential_id, domain, tab_id }) => {
---
>     async ({ credential_id, domain, tab_id, ...phoneOnly }) => {
125c130
<         const payload: Record<string, unknown> = { domain, vaultProtocol: VAULT_PROTOCOL };
---
>         const payload: Record<string, unknown> = { domain, vaultProtocol: VAULT_PROTOCOL, ...phoneOnly };
167a173
>       ref: phoneRef().describe('The ref of the card number field in the phone\'s current snapshot, such as e12. Phone only, ignored for a browser.'),
169c175
<     async ({ payment_method_id, tab_id }) => {
---
>     async ({ payment_method_id, tab_id, ...phoneOnly }) => {
175c181
<         const payload: Record<string, unknown> = { vaultProtocol: VAULT_PROTOCOL };
---
>         const payload: Record<string, unknown> = { vaultProtocol: VAULT_PROTOCOL, ...phoneOnly };
```

No tool description upstream wrote was changed.

## The argument rename table

What `adaptForPhone` does to the payload upstream's handler builds, for each message type the phone's tool list serves. "Dropped" means the phone tool's schema does not declare the key, so the parse leaves it out.

| Message type | Upstream sends | The phone is sent | How |
|--------------|----------------|-------------------|-----|
| `mcp:fill-credential` | `domain`, `vaultProtocol`, `credentialId`, `tab_id`, and `ref`, `username_ref` when given | `credential_id`, `ref`, `username_ref` | `credentialId` renamed to `credential_id`; `domain`, `vaultProtocol`, `tab_id` dropped |
| `mcp:use-payment-method` | `vaultProtocol`, `paymentMethodId`, `tab_id`, and `ref` when given | `payment_method_id`, `ref` | `paymentMethodId` renamed to `payment_method_id`; `vaultProtocol`, `tab_id` dropped |
| `mcp:list-credentials`, `mcp:list-payments` | `{}` | `{}` | same |
| `mcp:search-memory` | `query`, `filters: { domain, type }`, `options: { topN }` | `query`, `domain`, `type`, `topN` | the nested filters and the limit are laid flat beside the query |
| `mcp:get-memory` | `statsOnly: true` | `{}` | `statsOnly` dropped |
| `mcp:get-site-guides` | `domain`, `url` (a copy of the domain) | `domain` | `url` dropped |
| `mcp:trigger` | `selector`, `condition`, `trigger_id`, and optionally `detached`, `timeout_ms`, `safety_ceiling_ms`, `rearm_on_fire`, `watch`, `tab_id`, `target_tab_id`, `extract`, `attrName`, `poll_interval_ms`, `locale`, `decimal_separator` | `selector`, `condition`, `trigger_id`, `detached: true`, `timeout_ms`, `rearm_on_fire`, `watch`, `extract`, `attribute` | `detached` is always set true; `attrName` renamed to `attribute` unless `attribute` is already given; the browser-only keys dropped |
| `mcp:stop-trigger`, `mcp:get-trigger-status` | `trigger_id`, `tab_id` | `trigger_id` | `tab_id` dropped |
| `mcp:list-triggers` | `status`, `include_terminal`, `tab_id` | `status`, `include_terminal` | `tab_id` dropped |
| `mcp:capabilities-search` | `query`, `origin`, `topN`, `tab_id` | `query`, `origin`, `topN` | `tab_id` dropped |
| `mcp:capabilities-invoke` | `slug`, `params`, `tab_id` | `slug`, `params` | `tab_id` dropped; the phone tool's 40 second timeout |
| `mcp:list-sessions` | `limit` | `limit` | same names |
| `mcp:get-session` | `sessionId`, `format` | `sessionId`, `format` | same names |
| `mcp:get-logs` | `sessionId`, `count` | `sessionId`, `count` | same names |

A key present with the value `undefined` is removed before and after the parse, so the payload has only keys the caller gave.

Messages the tool list does not serve, and the phone offers:

| Message type | What changes |
|--------------|--------------|
| `mcp:execute-action` | a `selector` of the form `eN` in `params` becomes `ref` (`normalizeRefSelector`); `tool` and `visualSession` are kept; a CSS selector or a resource id is left alone |
| `mcp:get-dom` | `buildGetDomPayload`: `maxElements` defaults to 2000 and is repeated under `options` |
| `mcp:get-tabs`, `mcp:read-page`, `mcp:get-page-snapshot`, `mcp:capture-screenshot`, `mcp:task-status` | nothing |
| `mcp:get-diagnostics` | nothing; it passes whatever tool list is in use |

### What a phone refuses for its arguments

These fit upstream's tool and not the phone's. Each is refused as `invalid_arguments` with the tool's name and its required arguments, and nothing is sent:

- `trigger` with `watch: "refresh-poll"` (the phone has `live-observe` only), or with a condition that is not an object.
- `list_triggers` with status `needs_attention` or `blocked` (the phone has `armed`, `fired`, `timed_out`, `stopped`).
- `fill_credential` without `credential_id` or without `ref`. Upstream lets the user choose on the page; a phone needs both.
- `use_payment_method` without `payment_method_id` or without `ref`.
- `get_site_guide` with no domain, which is what the `fsb://site-guides` resource asks for.

## The refusals

`TOOL_NOT_ON_PHONE` is in `CODE_ONLY_ERROR_KEYS` and has its own case in `buildLayeredDetail`: "Detected: Browser choice", "Why: `<tool>` does not work on a phone, and this call belongs to one. It was not sent.", and the refusal's hint as the next action. A refusal object has exactly `success`, `errorCode`, `code`, `tool`, and `hint`.

| Tool | The hint names |
|------|----------------|
| `hover` | `click`, `click_and_hold` |
| `execute_js` | `read_page`, `get_dom_snapshot`, `click`, `type_text`, `search_capabilities` |
| `upload_file` | `search_capabilities` |
| `drop_file` | `search_capabilities`, `drag_drop` |
| `set_attribute` | `type_text`, `check_box`, `select_option` |
| `fill_sheet` | `click`, `type_text` |
| `read_sheet` | `read_page`, `get_page_snapshot` |
| `search` | `open_tab`, `navigate`, `type_text`, `search_capabilities` |
| `go_forward` | `go_back`, `open_tab` |
| `refresh` | `read_page`, `get_page_snapshot` |
| anything else the phone does not offer | `list_browsers`, and passing a browser's name to `open_tab` or `list_tabs` |

A test checks that every tool name with an underscore that a hint contains is one the phone offers, so no hint leads to another refusal. One-word names (`click`, `navigate`) are not picked out by that check; both are on the phone's allowlist.

The tool's name comes from a verb table built from `TOOL_REGISTRY` (`_contentVerb`, then `_cdpVerb`, then the name) plus the three verbs `tools/read-only.ts` writes itself, from `payload.tool` for `mcp:task-status`, and from a message-type table otherwise. Both tables are Maps, so a type or verb such as `constructor` cannot match a prototype key.

`back` is no longer in `PHONE_ALLOWLIST`. `go_back` is the tool.

## agent-bridge.ts against upstream

`diff .context/one-server/upstream-fsb-1a9abc52/mcp/src/agent-bridge.ts vendor/fsb/mcp/src/agent-bridge.ts`: **12 added lines, 0 changed, 0 removed.** The plan's limit is 16. The `delete payload.device` line an earlier plan had left in `buildAgentPayload` is gone.

```
11a12
> import { phoneHook } from './phone/adapt.js';
215a217,220
>   // A phone is sent the call in its own shape, or the call is refused here and nothing is sent.
>   const hooked = phoneHook(routed.browser, { ...message, timeout: options.timeout });
>   if (hooked?.send === false) return hooked.refusal;
>   if (hooked) [message, options] = [{ type: hooked.type, payload: hooked.payload }, { ...options, timeout: hooked.timeout }];
375a381,387
>   // Before the session registers there: a call a phone cannot serve sends nothing at all.
>   const hooked = phoneHook(routed.browser, { type, payload: basePayload, timeout: options.timeout });
>   if (hooked?.send === false) return hooked.refusal;
>   if (hooked) {
>     [type, basePayload, options] = [hooked.type, hooked.payload, { ...options, timeout: hooked.timeout }];
>     sendOptions.timeout = hooked.timeout;
>   }
```

The first block is in `sendBrowserMessage` and the second in `sendAgentScopedBridgeMessage`, each straight after `if (!routed.ok) return routed.failure;`. In the second, the hook runs before `scope.ensure`, `options.onBrowser`, and `settleBrowserPlace`, so a refused call registers no agent, reports no task browser, and does not move the session.

## runtime.ts against upstream

**2 added lines, 0 changed, 0 removed.** The plan's limit is 4.

```
18a19
> import { registerPhonePrompts } from './phone/phone-prompts.js';
59a61
>   registerPhonePrompts(server);
```

`phone/phone-prompts.ts` was not edited. Its text names neither the `back` tool nor a server started with `--phone`, and names none of `run_task`, `stop_task`, `get_task_status`.

## The whole vendored run

`node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`, at HEAD, with the output in a scratch file outside the repository:

| tests | pass | fail | cancelled | skipped | todo |
|-------|------|------|-----------|---------|------|
| 207 | 207 | 0 | 0 | 0 | 0 |

22 suites. The run returns by itself without `--test-force-exit`. It was run four times after the last edit (once inside the Task 3 verify chain and three more times) with the same totals each time.

How the count moved in this plan: 156 entries at the start (150 pass, 6 fail). Plus 35 in `phone-adapt.test.ts` and 12 in `phone-browser.test.ts`. `queue-ownership.test.ts`, which did not load and counted as one failing entry, now loads and contributes its five tests.

### What was red and is green

| File | Test | What changed |
|------|------|--------------|
| `device-socket.test.ts` | authenticated device holds an android slot and receives a server-stamped snapshot (renamed, see Deviations 6) | asserts one roster entry of kind android with the device id, no frame sent on attach, and a frame stamped with the server's device id when the call names the key |
| `device-socket.test.ts` | device socket does not replace the chrome slot | the `requirePhoneDevice` call is gone; an unnamed call goes to the extension and a call that names the phone's key goes to the phone |
| `pair-qr.test.ts` | a fake socket completes device:pair once and the secret authenticates a second socket | the second socket is found under its android key in the roster and is sent a stamped frame; no wait for a registration |
| `phone-surface.test.ts` | --phone hides the ten tools and the later tools | `registeredNames` lost its argument; the two assertions on the filtered runtime's registered set, and the variable they read, are deleted |
| `phone-surface.test.ts` | nearby phone tools enforce their argument shapes and preserve device refusals | the server is a bare `McpServer` with `registerPhoneTools`; the unified runtime's `fill_credential` keys are `credential_id`, `domain`, `tab_id`, `ref`, `username_ref` |
| `queue-ownership.test.ts` | a missing visual_reason or a bad client does not send | calls the registered `click` tool through an MCP client; asserts upstream's `VISUAL_FIELDS_REQUIRED` and `BADGE_NOT_ALLOWED` renderings and that no frame was sent |
| `queue-ownership.test.ts` | the ninth device register is not sent on the socket | registers through `forBrowser(<the phone's key>)`; the ninth rejects with `AGENT_CAP_REACHED`, cap 8, active 8; the phone's socket received no frame at all |

`defects.test.ts` was already green. Its get_dom test now also asserts the default through `adaptForPhone` (Deviations 7).

### Still red in the repository

One test, outside the vendored suite, as the plan expects. `node --import tsx --test --test-force-exit --test-reporter=tap deploy/fsb-server/test/*.test.ts` at HEAD: **34 tests, 33 pass, 1 fail**, the same as at the end of 10-03.

| File | Test | Closed by |
|------|------|-----------|
| `deploy/fsb-server/test/long-action.test.ts` | nearby stdio hides the three tools and the remote list advertises them | 10-06 |

### Not run

**`scripts/check-lan-interop.mjs` was not run.** The plan says not to run it in this plan and that plan 10-06 runs it. It needs Gradle to start the Kotlin client on the JVM and opens a listener on the local network. It was edited as the plan states and checked with `node --check` (exit 0), which checks syntax only. It is not marked as passed.

## Tests written

**`vendor/fsb/mcp/test/phone-adapt.test.ts`, 35 tests in four groups.** Pure tests on `adaptForPhone`, `phoneHook`, and `phoneWirePayload`.

- Refusals (7): each of the ten hidden tools on the frame its upstream handler builds, with its name and a hint of its own; the task tools and `settings`; unknown types and verbs, names from `Object.prototype`, and a 500-character type cut to 64; a later tool; `back` refused and `go_back` sent; the text `mapFSBError` renders.
- Tools under upstream's names (13): every row of the rename table, the argument refusals, the two vault lists, a loop over the whole tool list that checks each entry is reached by its type and that its refusal survives `mapFSBError`, and the mapping following a one-entry list passed as the second argument.
- Actions and reads (9): `eN` to ref, CSS and resource ids left alone, the two reads sent as actions, params that are not an object, every registry tool the phone offers, the DOM cap, the reads that pass, `mcp:get-diagnostics`, and the adapter's vault payload surviving the bridge's narrowing.
- The hook (6): a browser key, no key, every other message left to upstream, a phone key answering what the adapter answers, and a payload that claims a phone or a browser changing nothing.

**`vendor/fsb/mcp/test/phone-browser.test.ts`, 12 tests.** One hub on port 0, a fake extension that answers `agent:register` with a string agent id, a fake phone that records every frame, a runtime from `createRuntime` with that bridge and an `AgentScope` with an empty environment, and an in-memory MCP client. The ten the plan names, and two more:

- a call that carries no agent identity is shaped for the phone, or refused, the same way (`search_memory`, `get_memory_stats`, and the `fsb://config`, `fsb://site-guides`, and `browser://tabs` resources, which go through `sendBrowserMessage`)
- the phone guide is offered beside upstream's prompts

The fake phone's answer to `mcp:get-tabs` has the keys the app builds in `listAppWindows`: `tabs` with `id`, `tabId`, `package`, `title`, `url`, `active`, and `launchableApps`. With a browser attached as well, `list_tabs` returns that shape plus upstream's own `browser` and `browsers` keys. With the phone alone the result deep-equals the phone's answer.

### Checks made by breaking the code

Each was one temporary edit, one run of `phone-browser.test.ts`, and `git checkout -- <that file>` to restore it. After each, `git status` showed the edited file back at its committed state.

| Broken | Result |
|--------|--------|
| the agent-scoped sender ignores a refusal from the hook | 2 fail: the hidden-tool test and the `fill_credential` phone test |
| `phoneHook` returns null for every browser route | 1 fails: the browser-session `fill_credential` test |
| `sendBrowserMessage` passes `null` to the hook instead of the routed browser | 0 failed at first: none of the ten planned tests sends a message through that sender that the hook changes. The identity-less sender test was added for this; with it, 1 fails |

## Verify commands and acceptance criteria

Every command was run. Results are what the command printed.

| Task | Check | Result |
|------|-------|--------|
| 1 | verify chain: four test files, `npm run build`, `cmp` of `tools/manual.ts` and `tools/read-only.ts`, `agent-bridge.ts` diff at most 16 lines | exit 0. 95 tests, 95 pass. Diff is 12 lines |
| 1 | replay tool names in `adapt.ts` and `phone-adapt.test.ts`, comment lines excluded | 0 |
| 1 | `phoneHook(` in `agent-bridge.ts` | 2 |
| 1 | `payload.device` in `agent-bridge.ts` | 0 |
| 1 | `errors.ts` contains `TOOL_NOT_ON_PHONE` | yes, 2 lines |
| 1 | `'back'` in `tool-surface.ts` | 0 |
| 1 | `tools/vault.ts` diff: no removed upstream line other than lines that gained the new keys, at most 12 added | 4 changed lines, each gaining a rest element or a spread; 10 added |
| 1 | "ignored for a browser" in `tools/vault.ts` | 3 |
| 1 | `cmp` of `extension/ai/tool-definitions.js` against the snapshot | exit 0 |
| 1 | `git diff --quiet 9ede202 -- vendor/fsb/mcp/src/phone/recording-tools.ts` | exit 0 |
| 2 | verify chain: three test files, `npm run build`, `runtime.ts` diff at most 4 lines | exit 0. 53 tests, 53 pass. Diff is 2 lines |
| 2 | the ten test names are present | each found once in the file and once as passing in the run |
| 2 | every added line of `runtime.ts` contains `registerPhonePrompts` | yes, 0 without it, 0 removed |
| 2 | `browserRoster()` in `phone-browser.test.ts` | 0 |
| 2 | replay tool names in `phone-browser.test.ts` | 0 |
| 3 | verify chain: build, whole suite with TAP reporter and the three `grep -qx` gates, `check-repo-boundary.mjs`, `cmp` of the two tool files, `runtime.ts` diff at most 4 | exit 0 |
| 3 | tests, pass, fail, skipped recorded | 207, 207, 0, 0 |
| 3 | `git diff 9ede202 -- phone-surface.test.ts` changes no line containing replay or sessionId; four test names in order | 0 such lines; the four names are in the same order |
| 3 | removed member names in the test files and the interop script, comment lines excluded | 0 |
| 3 | `bridge.ts` unchanged since 10-03 | `git diff --quiet 214543f` exits 0 |
| 3 | `hub-stock.test.ts` byte-identical | sha1 `08e2b8c4272bfd594e204f1d6b8e54e11bd86a9a`, last commit `c226be1` |
| 3 | `git log --format=%B 9ede202..HEAD \| grep -c -i "co-authored-by"` | 0 |
| Rules | digest of `.context/one-server/` | `781b4314766beb8a6d65a9af98f02ce476fefe39`, 171 files |
| Rules | `vendor/fsb/mcp/ai/tool-definitions.cjs` and `vendor/fsb/extension/ai/tool-definitions.js` since `10414ae` | no change |
| Rules | replay tool names in any line this plan added under `vendor/fsb/mcp` or `scripts` | 0 |
| Rules | emoji in any line this plan added | none found |

## Files Created/Modified

- `vendor/fsb/mcp/src/phone/adapt.ts` - `adaptForPhone`, `phoneHook`, the hint table, the name tables, the argument conversions. `isPhoneBrowser` and `phoneWirePayload` are as 10-03 left them.
- `vendor/fsb/mcp/src/agent-bridge.ts` - the import and the hook call in each routed sender.
- `vendor/fsb/mcp/src/errors.ts` - `TOOL_NOT_ON_PHONE` in the code set and its rendering.
- `vendor/fsb/mcp/src/phone/tool-surface.ts` - `back` removed from the allowlist.
- `vendor/fsb/mcp/src/tools/vault.ts` - the optional phone-only arguments.
- `vendor/fsb/mcp/src/runtime.ts` - the phone prompt registration.
- `vendor/fsb/mcp/test/phone-adapt.test.ts` - new.
- `vendor/fsb/mcp/test/phone-browser.test.ts` - new.
- `vendor/fsb/mcp/test/device-socket.test.ts`, `pair-qr.test.ts`, `queue-ownership.test.ts`, `phone-surface.test.ts`, `defects.test.ts` - rewritten where their subject was gone.
- `scripts/check-lan-interop.mjs` - reads the roster and names the phone's key.

## Decisions Made

- **The hook runs before the session registers.** A refusal returns before `scope.ensure`, so no `agent:register` is made, no agent place is claimed on the phone, and the session's current browser does not change.
- **Only the routed browser key decides.** The hook takes the key `routeBrowserCall` returned and never reads a payload field to choose a path. A payload that claims a phone on a browser route, or a browser on a phone route, changes nothing.
- **The adapter names no tool it maps.** A served type is found by iterating the tool list it is given, and conversions are keyed by message type. Removing an entry from the list makes that type fall under the general refusal with no edit to the adapter.
- **A refused set of arguments says so in words.** The `invalid_arguments` refusal has an `error` sentence. Without it, `mapFSBError` falls through to its default arm and prints a page-state message that would mislead the agent. Only required argument names are listed, so the sentence cannot match the mapper's substring rules for other errors.
- **Requirements.** OS-SLOT, OS-REFUSE, and OS-ADAPT are marked complete. This is the last plan that carries OS-SLOT and the only one that carries the other two, and each is shown by a passing automated check. OS-DIFF is left unchecked because plans 10-05 and 10-06 still list it. OS-RELAY is left as 10-03 left it: a tool call now reaches a phone, and listing it through `list_browsers` is plan 10-05.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] An `invalid_arguments` refusal would have been printed as a page-state message**
- **Found during:** Task 1
- **Issue:** A refusal with `errorCode: 'invalid_arguments'` and no `error` text is not a code `mapFSBError` knows. It falls to the default arm, which prints a generic message about the page. The agent would not learn that its arguments were the problem.
- **Fix:** The refusal carries `error: "invalid_arguments: these arguments do not fit <tool> on a phone. It needs <required arguments>."` The default arm prints that as the reason.
- **Files modified:** `vendor/fsb/mcp/src/phone/adapt.ts`
- **Commit:** `19dc046`

**2. [Rule 2 - Missing critical] `attrName` would have been lost on the way to a phone**
- **Found during:** Task 1
- **Issue:** Upstream's trigger tool sends the attribute to watch as `attrName`. The phone's tool declares `attribute` only, so the schema would drop `attrName` and an `extract: "attribute"` watch would arm with no attribute. The plan's conversion list for `mcp:trigger` names `detached` only.
- **Fix:** `attrName` is renamed to `attribute` unless `attribute` is already given.
- **Files modified:** `vendor/fsb/mcp/src/phone/adapt.ts`
- **Commit:** `19dc046`

### Other departures

**3. `tools/vault.ts` uses a rest element as well as a spread.** The acceptance criterion says no upstream line is removed "other than lines that gained a spread of the new optional keys". Two of the four changed lines are handler signatures that gained `...phoneOnly` as a rest element; the other two are payload literals that gained it as a spread. This keeps the keys out of the payload when the caller did not give them and needs no added statement. Ten lines were added against a limit of twelve.

**4. An unknown message is refused under its own type.** The plan gives a message-type table for the tool name. For a type that is in no table, and for an action whose verb is in no registry entry, the refusal's `tool` is the type or the verb, cut to 64 characters, with the general hint.

**5. `scripts/check-lan-interop.mjs` was not run.** The plan forbids it in this plan. The launch notes allow a run if Gradle is needed. I followed the plan. See "Not run" above.

**6. One test in `device-socket.test.ts` was renamed and one assertion replaced.** "authenticated device receives a server-stamped register and a snapshot" is now "authenticated device holds an android slot and receives a server-stamped snapshot", because the test now asserts that no registration is sent. The old test also asserted `bridge.topology.extensionConnected` is false after the device attaches. On a hub that flag is upstream's `connected`, which any slot sets, a phone included. The 10-02 and 10-03 summaries record this. The test now asserts `topology.extensionAttachment` and `topology.lastExtensionHeartbeatAt` are null, which is what the design guarantees. `bridge.ts` was not changed.

**7. `defects.test.ts`: the plan's condition did not apply as written.** The plan says "where a test read tools/read-only.ts for the get_dom default, it asserts through adaptForPhone". No test in that file read `tools/read-only.ts`; the get_dom test calls `buildGetDomPayload` directly and was passing. I added assertions to that test that the default, and an explicit value, reach a phone through `adaptForPhone`. Nothing was removed.

**8. `phone/phone-prompts.ts` is in the plan's file list and was not edited.** The rewording was conditional on the text naming the `back` tool or `--phone`. It names neither.

**9. In `queue-ownership.test.ts`, a missing `visual_reason` is stopped by the tool's schema, not by upstream's validator.** Through the registered tool, the MCP SDK rejects a call with no `visual_reason` as an input validation error before the handler runs. The test asserts that and that nothing was sent. `VISUAL_FIELDS_REQUIRED` is reached, and asserted, with a blank `visual_reason` and with an empty `client`. `BADGE_NOT_ALLOWED` is asserted with a client that is not on the list. The tool result's text does not contain the code, so each is compared with what `mapFSBError` renders for that code.

**10. Tests beyond the plan's lists.** Two in `phone-browser.test.ts` (named under Tests written). In `phone-adapt.test.ts`, checks the plan does not list: every hint names only tools the phone offers; names from `Object.prototype`; the bounded name length; a loop over the whole tool list through `mapFSBError`; the hook ignoring payload fields that claim a route.

**11. The relay harness was run.** `deploy/fsb-server/test/*.test.ts` is not in this plan's verify list. I ran it because `tool-surface.ts` serves that surface and its allowlist changed. Result above: unchanged from 10-03.

**12. Three requirements were marked complete.** Plans 10-01 to 10-03 marked none. See Decisions Made.

**13. STATE.md and ROADMAP.md were updated by this executor.** The orchestrator ran this plan as a sequential executor and asked for the updates. `requirements.mark-complete` was run for the three requirements above. After the handlers ran, two things they changed were put back by hand: the spacing of the Phase 10 row in the roadmap's progress table, and the "Completed 10-04-PLAN.md" note on the last-activity lines of STATE.md. `state.add-decision` refused a text file outside the project directory, so the four decisions were passed inline.

## Known Stubs

None. No placeholder value, empty default, or unwired path was added.

## Notes for plans 10-05 and 10-06

- `mcp:get-diagnostics` passes `adaptForPhone` unchanged with any tool list. `list_browsers` sends it with `bridge.sendAndWait` directly, which does not go through the hook at all.
- A session is moved to the phone by `open_tab` with `browser: "android"`. `list_tabs` with `browser: "android"` places a session that is in no browser yet and does not move one that is, which is upstream's rule for a read.
- Window ids the phone lists become tab ids the session has seen in the phone, so `switch_tab` with one of them is routed to the phone wherever the session is. `phone-browser.test.ts` shows this.
- `topology.extensionConnected` is true on a hub whose only slot is a phone that attached while it was the hub (Deviations 6). `doctor` and the status line read that flag. Plan 10-05 touches `list_browsers` and may want to check what those print with only a phone attached.
- `scripts/check-lan-interop.mjs` has not been run since the roster change. Plan 10-06 runs it.
- OS-DIFF and OS-RELAY are still unchecked in REQUIREMENTS.md.

## Issues Encountered

None that stopped work. The first run of each new test file passed, so each guard was then broken on purpose to confirm the tests fail when it is missing. One guard had no test that failed, and a test was added for it.

## User Setup Required

None.

## Threat Flags

None. The plan's four threats are mitigated as planned and no new endpoint, auth path, file access, or schema at a trust boundary was added.

| Threat | Where it is closed | Shown by |
|--------|--------------------|----------|
| T-10-14, a browser-only tool reaching the phone | `phoneHook` before any send and before the registration | `phone-adapt.test.ts` refusals; `phone-browser.test.ts` frame counts equal before and after |
| T-10-19, phone-only vault arguments changing what a browser receives | the keys enter the payload only when given; `phoneHook` removes them for every route that is not a phone | the hook tests on a browser key and on null; the fake extension's payload keys with and without them |
| T-10-11, a caller steering the hook with a payload field | the hook reads the routed browser key only | "only the routed browser decides" |
| T-10-20, the hub bound off loopback | the bridge constructor is untouched | "non-loopback hub bind throws" in the whole-suite run |

## Next Phase Readiness

- Plan 10-05 can add the phone's `list_browsers` entry, `pair_phone`, and the listener start on top of a server where every tool call to a phone is already shaped or refused.
- The vendored suite is a clean gate from here: any failure is new.
- Still open for the phase: the `list_browsers` entry and usage note (10-05), the relay harness test and the interop script run (10-06), and the on-device checks.

## Self-Check: PASSED

- `vendor/fsb/mcp/test/phone-adapt.test.ts`: FOUND
- `vendor/fsb/mcp/test/phone-browser.test.ts`: FOUND
- `vendor/fsb/mcp/src/phone/adapt.ts`: FOUND
- `.planning/phases/10-one-server/10-04-SUMMARY.md`: FOUND
- Commit `19dc046`: FOUND
- Commit `3f81bd4`: FOUND
- Commit `142ee82`: FOUND
