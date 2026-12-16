---
phase: 261216-2pi-give-every-phone-refusal-code-a-reason-a
reviewed: 2026-12-16T08:20:17Z
depth: deep
files_reviewed: 5
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ActionReviewTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ResultWordsTest.kt
  - vendor/fsb/mcp/test/phone-refusal-words.test.ts
findings:
  critical: 4
  warning: 8
  info: 10
  total: 22
status: resolved
---

# Quick 261216-2pi: Code Review Report

**Reviewed:** 2026-12-16T08:20:17Z
**Depth:** deep
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Reviewed diff `b02506d..HEAD`: f5d9ab2 (fix) and 019ce9a (test). The plumbing is sound:
- `resultJson` is the only path that writes a result frame (`sendResult` and `accept`).
- The merge keeps the payload's own non-null words.
- `vendor/fsb/mcp/src/**` is byte-equal to b02506d.
- No word contains a substring that `resolveErrorKey` remaps.
- `phone-refusal-words.test.ts` passes against the real `mapFSBError`.
- Every code literal the app emits has an entry. The only code reachable through a variable without one is the latent `"allow"` noted in WR-08.

The defects are in what the sentences say. I traced each code back to the places that emit it.

- Four next steps tell the agent to do something that fails or does harm:
  - `trigger_id_in_use` and `stuck`: the step they give is guaranteed to be refused.
  - `key_unavailable`: it lists keys that cannot be pressed in the state that produced the refusal.
  - `confirmation_target_changed`: it says the phone may have locked, then tells the agent to make the call that unpairs a locked phone.
- Several codes put more than one cause under one sentence.
  - `confirmation_pending` is the worst case, and it is the very case that motivated this task.
  - `confirmation_denied` and `approval_expired` are attached to each other's situations.
- The stop-code words (`locked`, `pairing_lost`, `advanced_protection`, supervisor `no_go`) never reach the agent. The socket is shut down before the reply is written. The test that holds those words gives false confidence.

## Critical Issues

### CR-01: `trigger_id_in_use` tells the agent to free the id with stop_trigger, which does not free it

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:200-203`
**Issue:**
- The next step says "Use a new id, or call stop_trigger on the old one first."
- `LiveTriggers.stop` (`trigger/LiveTriggers.kt:108-113`) only sets `status = "stopped"`. The watch stays in `watches`.
- `arm` refuses on `id in watches` (`LiveTriggers.kt:30`), not on active watches.
- A stopped id is evicted only when `watches.size >= HISTORY_LIMIT` (64) or the socket drops (`clear()`).

Scenario:
1. The agent arms `price-watch`. It fires, or the agent stops it.
2. The agent re-arms `price-watch` and gets `trigger_id_in_use`.
3. It follows the hint and calls `stop_trigger price-watch`, which succeeds.
4. It re-arms and gets `trigger_id_in_use` again, indefinitely.

**Fix:** Either drop the second half of the sentence, or make stop free the id.
```kotlin
"trigger_id_in_use" to Words(
    "A trigger with that id is already armed or kept on the phone, and the phone keeps a stopped or fired trigger's id.",
    "Arm it again with a new trigger_id, or leave trigger_id out and the phone makes one.",
),
```

### CR-02: `stuck` says "try a different element", which the phone is guaranteed to refuse; both stop codes overstate what ran

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:35-42`
**Issue:**
- `ActionExecutor` keys the `StuckWatch` on `tool + "|" + url`, not on the ref (`act/ActionExecutor.kt:107-111`).
- It calls `watch.note(tree())` before it dispatches (`:112-115`).
- So a different element with the same tool on an unchanged screen is counted as a repeat and is never sent.

Sequence on a static screen:

| Call | Count | Result |
|------|-------|--------|
| `click e5` | 1 | runs |
| `click e5` | 2 | runs |
| `click e5` | 3 | `stuck`, not run |
| `get_page_snapshot` | | leaves the watch alone |
| `click e9`, as the words advise | 4 | `stuck`, not run |
| `click e12` | 5 | `force-stop` |

The why lines are also wrong:
- "has run three times" is wrong: the action ran twice, and the third call was refused.
- "has run five times" is wrong: it ran twice and was refused three times.
- An agent that reads "has run three times" may believe a third tap (on "Send", say) went through.

**Fix:**
```kotlin
"stuck" to Words(
    "The same tool was asked for three times in a row on a screen that has not changed, so this call did not run.",
    "Do not repeat the tool on this screen, even on another element: the phone counts any repeat of it. Use a different tool (scroll, press_key back, open_tab) or wait for the screen to change, then call get_page_snapshot.",
),
"force-stop" to Words(
    "The same tool was asked for five times in a row on a screen that has not changed, so this call did not run.",
    "Change the approach with a different tool, or tell the user what blocks the task.",
),
```

### CR-03: `key_unavailable` says the key does not exist and recommends keys that fail in the same state

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:51-54`
**Issue:**
- `key_unavailable` is emitted whenever `sink.key(name)` returns false (`act/ActionExecutor.kt:203-205`).
- `PlatformGestureSink.key` returns `didPerform`, so a known key that did nothing also yields `key_unavailable`:
  - `enter`: `editorAction()` needs an armed ref or an input connection (`act/PlatformGestureSink.kt:151-156`).
  - `back`, `home` and `recents` fail when the surface is protected.
  - `dpad_*` fail when no list can scroll.
  - `backspace`, `tab`, `space` and `escape` go through `sendKey`. That returns false on SDK < 33 and when there is no `currentInputConnection` (`:635-641`). On Android 11 to 12L, which minSdk 30 includes, those four can never succeed.
- "a dpad arrow" does not give the literal names `dpad_up`, `dpad_down`, `dpad_left` and `dpad_right`. Upstream's `press_key` schema suggests `'ArrowDown'`, which `keyCode()` rejects (`:643-652`). No server adapter maps it.

Scenario:
1. On Android 12, the agent calls `press_key enter` with no focused field.
2. It reads "The phone has no such key to press. Use press_key with enter, ...".
3. It retries `enter` until StuckWatch stops it.

**Fix:** Word the refusal as the condition the code actually covers. Splitting it into two codes, `key_unknown` and `key_not_taken`, would be better still.
```kotlin
"key_unavailable" to Words(
    "The phone did not press that key: it does not know the name, or nothing on the screen took it (Enter, Backspace, Tab, Space and Escape need a focused text field, and on Android 12 and earlier only Enter, back, home and recents work).",
    "Use one of the names enter, back, home, recents, dpad_up, dpad_down, dpad_left or dpad_right. For a text key, click the field first, or use type_text.",
),
```

### CR-04: `confirmation_target_changed` names a locked phone as a cause, then tells the agent to call get_page_snapshot, which unpairs a locked phone

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:96-99` (also `:20-23`)
**Issue:**
- `PhoneAccessibilityService.kt:362-365` sends `confirmation_target_changed` when `locked()` is true, among other cases. The socket is still up.
- The next step is "Call get_page_snapshot, return to the screen you meant, and send the action again."
- On a locked phone, `get_page_snapshot` follows this path:
  1. `BridgeClient.guardRead` calls `supervisor.decide` with `locked = true` (`bridge/BridgeClient.kt:170-182`).
  2. `decide` returns `refuse("locked")`.
  3. `onRefusal("locked")` calls `stopAgent` (`PhoneAccessibilityService.kt:239-247`).
  4. `stopAgent` revokes the pairing secret and calls `disableSelf()` (`:904-923`, `KillSwitch.revoke`).
- The project already records this hazard: "Locked phone unpairs".

Scenario: the owner taps Approve, then presses the power button within 1.5 s. The agent follows the words, and the phone is unpaired with accessibility off.

`GENERAL` (`:22`) also puts `get_page_snapshot` before `list_browsers`, so an unknown code on a locked phone leads the agent into the same unpairing call.

**Fix:**
```kotlin
"confirmation_target_changed" to Words(
    "The owner approved the action, but the app in front changed, the phone locked or the connection dropped before it could run, so it did not run.",
    "If the phone may be locked, ask the user to unlock it before any other call: a call on a locked phone switches the agent off. Then call get_page_snapshot, return to the screen you meant, and send the action again. The owner will be asked again.",
),
```
In `GENERAL`, put `list_browsers` first and add the same unlock caution.

## Warnings

### WR-01: `confirmation_pending` puts three causes under one sentence, and its words fit none of the two common ones

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:92-95`
**Issue:** The agent gets `confirmation_pending` in three situations.

1. **A held action that the owner declined, or that expired after 60 s.** The phone sends `HandleResult(false, "confirmation_pending")` (`PhoneAccessibilityService.kt:350-352`, `ConfirmationGate.refresh`). The original call is held, so for that call this code means the owner said no or did not answer.
   - "Do not send it again now. Wait for the owner" sends the agent waiting for an answer that has already been given.
2. **Any FSB device screen in front.** `BridgeClient.handle:104` (`privateSurfaceVisible()` = `deviceUiVisible() || capabilities.busy || approvedAction != null`) returns it for every call except ping. `deviceUiVisible()` includes `ConsentActivity.showing`, and ConsentActivity is the launcher activity. This is the post-pairing case that motivated the task.
   - The leading clause "The phone's owner has not approved this" is false: nothing was ever asked.
   - The next step never says "ask the owner to leave the FSB app".
   - The agent tells the user to approve a request that does not exist.
3. **A sheet that is still open.** Only here do the words fit.

**Fix:**
- At `PhoneAccessibilityService.kt:351`, send `confirmation_denied`, whose words fit. Or pass an `error` payload there, which `resultJson` keeps.
- Give `BridgeClient.handle:104` its own wording through the payload, for example `HandleResult(false, "confirmation_pending", mapOf("error" to ..., "recoveryHint" to "Ask the owner to leave the FSB app on the phone, then retry."))`.
- Otherwise, lead the sentence with the FSB-screen case and tell the agent to ask the owner to leave the FSB app.

### WR-02: `confirmation_denied` and `approval_expired` describe each other's emitters

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:104-111`
**Issue:**
- **Owner never answers.** After `APPROVAL_MS` (35 s), `CapabilityController.kt:129-131` calls `gate.resolve(false)`. `resolveApproval(false)` then sends `confirmation_denied` (`:134-139`). The agent reads "The phone's owner declined this request" and tells the user they declined something they never saw. A `showGate` failure (`:125-127`) also ends here.
- **Owner approves, then the request fails.** `approval_expired` is sent only from `resumeAfterDismissal` (`:147-152`). That runs after the owner approved, when the approval is past its deadline or the phone is now locked, paused, disconnected or self-disabled. The words say "The owner did not answer the approval request on the phone in time", which is false when the owner approved and then the phone was paused or locked.

**Fix:**
- Word `confirmation_denied` as "The owner declined the request on the phone, or did not answer it within 35 seconds, so nothing ran."
- Word `approval_expired` as "The owner's approval could not be used: it came too late, or the phone was locked, paused or disconnected afterwards, so nothing ran."
- Better, send a distinct code from the 35 s timer.

### WR-03: The stop-code words never reach the agent; where `locked` or `self_disabled` do arrive, the agent was not switched off

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:132-148`, `bridge/BridgeClient.kt:130-188, 298-307`; test `act/ResultWordsTest.kt:61-68`
**Issue:**
- **The reply is never written.** `handleAction` and `guardRead` call `onRefusal(decision.code)`. For `locked`, `pairing_lost`, `no_go` and `advanced_protection`, that runs `stopAgent`, which calls `bridge.shutDown()` synchronously (`PhoneAccessibilityService.kt:239-247, 912`). Back in `accept`, `webSocket !== socket || dropped` is now true, so the reply is dropped.
- **What the agent reads instead.** The server rejects with `Extension disconnected`. That becomes `action_rejected`, which prints "Refresh page state with read_page or get_dom_snapshot, then retry." The real lock experience is the generic retry-inviting text that this task set out to remove.
- **Where the codes do arrive, the words are false.**
  - `VaultController.begin` sends `finish(fill, decision.code)` (`vault/VaultController.kt:87`) and `CapabilityController.execute` sends `failure(decision.code)` (`:183-186`). Both can send `locked`, `pairing_lost` or `no_go` with only `selfDisabled = true`: no `stopAgent`, pairing intact, service still on. The words "its pairing removed" are then false.
  - `dispatchAction:644` turns an executor-side `locked`, `pairing_lost` or `no_go` into `self_disabled`, also without `stopAgent`. "The owner turns FSB on again in the phone's Accessibility settings" is false there, because the service was never turned off.
- **The test checks wording only.** `theStopCodesSayTheAgentIsOffAndHowItComesBack` never checks that the words are ever delivered.

**Fix:** Write the refusal before shutting down. One way:
1. In `handleAction` and `guardRead`, record the stop reason instead of calling `onRefusal` immediately.
2. In `accept`, after `webSocket.send(resultJson(id, result))`, invoke the stop.

Alternatively, post `stopAgent` to `mainExecutor` as `dispatchObservation` already does (`PhoneAccessibilityService.kt:807`), and make sure the send happens first.

Either way, word `locked`, `pairing_lost`, `no_go` and `self_disabled` for both outcomes. Add a `BridgeClient` test that a `locked` refusal frame is written before `shutDown`.

### WR-04: No lock guidance where the agent is most likely to call next on a locked phone

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:120-127, 162-165`
**Issue:**
- `list_tabs` on a locked phone reaches `listAppWindows`. `recordingBlocked()` then returns `observation_unavailable` without stopping the agent (`PhoneAccessibilityService.kt:719-720`).
- The next step starts with "Ask the owner to leave the FSB app, then call list_browsers. If the phone is no longer listed...". The phone is still listed, and the words stop there. The agent's natural next call is `get_page_snapshot`, which unpairs the phone (see CR-04).
- The FSB-screen cause in this sentence cannot happen. `privateSurfaceVisible()` (`BridgeClient.kt:104`) covers `deviceUiVisible()` and runs before both the diagnostics and the `get-tabs` paths. So the first instruction targets the one cause that never produces this code.
- `capability_unavailable` and `recording_unavailable` also list "the phone is locked" without saying "ask the user to unlock it before any other call".

**Fix:** Lead `observation_unavailable` with the causes that can actually happen: the phone is locked, or a blocked app is in front. Make its first step "Ask the user to unlock the phone and leave any blocked app before any other call; a call on a locked phone switches the agent off."

### WR-05: Every vault code's `next` is dropped by the server, and the agent reads browser advice instead

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:228-256`; `vendor/fsb/mcp/test/phone-refusal-words.test.ts:58-62`
**Issue:**
- `errors.ts` ignores `recoveryHint` for every vault code:
  - The `vault_unavailable` arm (`errors.ts:627-634`) prints a fixed next step: "Tell the user; FSB's Vault page shows what is wrong." That refers to the browser extension's page, not the phone.
  - The default arm for `VAULT_ERROR_CODE` (`:782-789`) prints "Tell the user what happened and ask how to continue".
- So the eight phone `next` strings are dead. Guidance that matters is lost, for example `vault_entry_unavailable`'s "Call list_credentials or list_payment_methods for the current ids".
- The comment at `:228` says the server "adds" its own next step. It replaces it.
- The TS test only asserts that `Next action: ` is present, so this loss is accepted silently.

**Fix:**
- Fold the phone-specific step into `why` for `vault_*` codes. `why` is printed verbatim, and the server appends `NEVER_IN_CHAT` to the next step.
- Correct the comment.
- In the TS test, assert that the phone-specific instruction appears somewhere in the text for every vault code.

### WR-06: A codeless refusal still reaches the agent as the generic "page state, retry" text (fail_task)

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:420-423`; `act/ResultWords.kt:269-273`
**Issue:**
- On the phone, `fail_task` is routed to `Perception.handle`. That returns `success = false`, `errorCode = null`, `status = "failed"` (`act/Perception.kt:47-55`, `record/SessionRecorder.kt:34-48`).
- `PerceptionResult.toHandle` (`PhoneAccessibilityService.kt:1014-1024`) does not carry `tool`.
- The server's lifecycle branch in `tools/read-only.ts:169-178` needs `result.tool === 'fail_task'`, so it misses. The call falls to `mapFSBError`, which prints "The current page state did not allow the requested tool call to complete. ... then retry."
- `fields(null) -> emptyMap()` means this change deliberately leaves it unworded. The agent is invited to retry `fail_task`.

**Fix:** For `mcp:task-status`, add `"tool" to tool` to the `PerceptionResult` payload. Also consider giving a `success == false` result with no code the `GENERAL` words in `resultJson`.

### WR-07: `locator_unavailable` and `capability_unavailable` leave out causes whose next step then loops

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:162-165, 208-211`
**Issue:**
- **`locator_unavailable`.** It is also returned when the baseline value is masked: a password, a code in an OTP window, or a vault value (`trigger/LiveTriggers.kt:51`, `extract` returning null at `:150-158`). The words say the ref "matches nothing, or more than one element", and the next step is to re-arm with a current ref. That fails the same way every time.
- **`capability_unavailable`.** It is also sent when the agent is paused (`capability/CapabilityController.kt:77, 148, 190`) and when the FSB app itself or a window-less screen is in front (`:86`). Neither cause is named. The next step, "search_capabilities ... use one of those", cannot help while the agent is paused.

**Fix:**
- Add "or its value is hidden (a password or a code), which the phone never watches" to `locator_unavailable`, with the step "pick another element".
- Add "the agent is paused" and "the FSB app is in front" to `capability_unavailable`, with the step "wait for the owner to resume or leave the FSB app".

### WR-08: The source scan can miss future refusals in several ways, and one test is mislabelled

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/act/ResultWordsTest.kt:28-36, 126-137`; `vendor/fsb/mcp/test/phone-refusal-words.test.ts:66-74`
**Issue:** The scan's gaps:
- `HandleResult\((?:success\s*=\s*)?false` needs `false` immediately after `(`. `HandleResult(\n    false,\n    "x",\n)` or `HandleResult( false, "x")` is skipped, and the test still passes.
- `CODE` excludes digits, so a code like `vault_v2_locked` is skipped.
- `CAPABILITY_CHOICE` scans only `capability/`, so a `when`-picked code anywhere else is skipped.
- The variable-sourced list is hand-maintained. It already misses one latent path: `CapabilityController.kt:120-121` sends `failure(decision.code)` when `decision.success`. That code is `"allow"`, which gets the `GENERAL` refusal. It is unreachable today only because every capability effect is Unsure or Send.

Separately, the TS test titled "the words the agent saw after pairing replace the generic refusal" checks `observation_unavailable`. After pairing, with ConsentActivity in front, the phone actually returns `confirmation_pending` (WR-01). The test documents a scenario that does not happen.

**Fix:**
- Allow `\s*` after `(` and `[A-Za-z0-9_-]` in `CODE`.
- Scan `->\s*"..."` arms everywhere they feed `failure` or `fail`.
- In `CapabilityController.prepare`, guard `decision.success` explicitly.
- Retarget the TS scenario to `confirmation_pending`.

## Info

### IN-01: GENERAL hides the code

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:20-23`
**Issue:** For a non-vault code, the server prints neither the code nor a JSON tail. An unknown code becomes an anonymous "The phone refused this call."
**Fix:** Include the code in `why`, after a check that it contains no remapped substring such as `timeout`.

### IN-02: The TOOL_ABSENT words fit only the task-runner tools

**File:** `ResultWords.kt:75-82`
**Issue:** `ABSENT_TOOLS` also includes `hover`, `execute_js`, `set_attribute`, `search`, `refresh` and others. For those, "There is no task runner on the phone" is irrelevant.
**Fix:** Say only "The phone does not offer this tool."

### IN-03: `paused` says "Reads still work", but some reads are refused

**File:** `ResultWords.kt:116-119`
**Issue:** `capture_screenshot` is not in `SafetySupervisor.READS`, so it is refused while paused. Trigger arming is refused too (`PhoneAccessibilityService.kt:815`).
**Fix:** Say "get_page_snapshot, read_page and get_text still work."

### IN-04: The `no_go` and `observation_unavailable` recovery steps omit turning the service back on

**File:** `ResultWords.kt:122, 155`
**Issue:** These steps tell the owner to pair again but leave out "turn FSB on again in Accessibility settings". `stopAgent` calls `disableSelf()`, and the other stop codes say so.
**Fix:** Use the same wording as the other stop codes.

### IN-05: Several entries are dead on the wire but are asserted as if delivered

**File:** `ResultWords.kt`
**Issue:**
- `guide_not_found`: the server marks `get_site_guides` as `UNOFFERED_PHONE_TOOLS`, so the phone never sees the call.
- `device_disconnected`: every phone emitter fires on a dropped socket, and that reply is never sent.
- `advanced_protection`: nothing sets `params["advancedProtection"]`.
**Fix:** Harmless, but the tests should not imply these are delivered.

### IN-06: Words now appear in diagnostics probe notes (benign)

**File:** `vendor/fsb/mcp/src/diagnostics.ts:779-787` (read only)
**Issue:** `extractProbeFailure` uses `response.error` as the note message.
- A phone `mcp:get-diagnostics` refusal now shows the phone's sentence in doctor and status output instead of "diagnostics probe failed".
- With the FSB app in front, that sentence is the `confirmation_pending` one (WR-01).
- `list_browsers` (`phone/browser-entry.ts:145-162`) ignores failed replies and is unaffected.
- No other server reader of `result.error` sees phone frames:
  - `settings.ts` is not offered on a phone.
  - `agent-scope.ts` handles `agent:register`, which the bridge answers on the phone's behalf.
  - `mayHaveExecuted` and `feature` are never sent by the phone.
**Fix:** None required. Fixing WR-01 fixes the note text.

### IN-07: The vendor test reads Android source through a relative path

**File:** `vendor/fsb/mcp/test/phone-refusal-words.test.ts:13-16, 24-26`
**Issue:**
- The test reads `../../../../android/...`. It breaks when the owner migrates the server tree upstream.
- `kotlinString` decodes `\n` as `n` and ignores `$` templates.
- `VAULT_CODE` is a hand copy of `errors.ts`'s regex and can drift from it.
**Fix:** Acceptable for now. Note it in `UPSTREAM.md`.

### IN-08: `tab_unavailable` also covers two windows of the same app

**File:** `ResultWords.kt:47-50`
**Issue:** `packageForWindow` returns null when two windows share a package (`PhoneAccessibilityService.kt:773-777`). `list_tabs` shows both ids, and both fail again.
**Fix:** Mention that case in the words.

### IN-09: `manual_entry_required` sends the owner to type a value when the agent gave the wrong ref

**File:** `ResultWords.kt:257-260`
**Issue:** `begin()` fails `checkFields` before any approval when the agent passed the wrong ref (`vault/VaultController.kt:88`). The step "Ask the owner to enter the value" is then premature.
**Fix:** Consider "If the ref may be wrong, call get_page_snapshot and retry once with the password field's ref."

### IN-10: Pre-existing, outside this diff: an approved open_tab or navigate re-opens its own gate

**File:** `act/ActionExecutor.kt:271-274`
**Issue:**
1. `launch()` calls `gate.open` again after `decide()` has consumed the approval.
2. The approved re-run at `PhoneAccessibilityService.kt:364-366` therefore returns `confirmation_pending`.
3. The agent is then told "The phone's owner has not approved this" right after the owner approved.

This affects URLs containing send, pay, checkout, and similar words.
**Fix:** Skip the URL classification in `launch()` when `decide()` consumed a matching approval.


## Resolution

Fixed in commits ea4c324, 3dc585d and a6a4502. Regression tests are in b8ae8ea.

| Finding | Outcome |
|---------|---------|
| CR-01 | Fixed. The words keep the id taken and ask for a new one or none. |
| CR-02 | Fixed. The words say the tool was asked for, and that the call did not run. They say any repeat of the tool counts, and they name other tools. StuckWatch itself is unchanged. |
| CR-03 | Fixed. The words cover an unknown name and a key the screen did not take, and they list the literal names. The code is not split. |
| CR-04 | Fixed. Every sentence that names a lock asks for the unlock before any other call (tested). GENERAL leads with list_browsers. |
| WR-01 | Fixed. The FSB app's screen in front answers `confirmation_pending` with OWN_SCREEN words from `BridgeClient.handle`. A declined or unanswered held action answers `confirmation_denied`. The table's words now fit an open sheet only. |
| WR-02 | Fixed. The words for `confirmation_denied` and `approval_expired` now fit the paths that send them. There is no separate code for the 35-second timer. |
| WR-03 | Fixed. A frame's refusals run after its reply is written, and they still run when there is no reply. A socket-level test fails without the fix. The stop words now cover a stop both with and without the pairing removed. |
| WR-04 | Fixed. `observation_unavailable` and `recording_unavailable` lead with a lock or a blocked app, and drop the FSB-screen cause. `capability_unavailable` asks for the unlock first. |
| WR-05 | Fixed. Each `vault_*` reason carries the phone's step. The comment is corrected, and the server test checks one case. |
| WR-06 | Fixed. A `fail_task` result names its tool. A codeless refusal still gets no words: it is no longer sent by any path the server shows as a refusal. |
| WR-07 | Fixed. The words now name a hidden value, and a paused or FSB-screen state. |
| WR-08 | Fixed. The scan allows whitespace after `(`, digits in codes, and refusal-shaped `when` arms in any file. `CapabilityController` refuses an unasked pass as `confirmation_required`. The server scenario now tests `confirmation_pending` with OWN_SCREEN. |
| IN-01 | Not changed. The scan fails the build on any code literal without an entry, so GENERAL is a last resort. |
| IN-02, IN-03, IN-04, IN-08, IN-09 | Fixed in the words. |
| IN-05 | Not changed. The unused entries are harmless. |
| IN-06 | No change needed. The WR-01 fix gives the diagnostics note the FSB-screen words. |
| IN-07 | Not changed. The test stays with the phone if the server tree moves upstream. |
| IN-10 | Not changed. This is a pre-existing behavior bug outside this task, reported to the owner as a follow-up. |

---

_Reviewed: 2026-12-16T08:20:17Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
