# Quick Task 261216-j18: Protected agent sessions and a simulated Auto-Login - Research

**Researched:** 2026-12-16
**Domain:** Android AccessibilityService (keyguard, power, overlay windows), the FSB device bridge (Kotlin and the vendored Node hub)
**Confidence:** MEDIUM overall. The in-repo wiring is HIGH, because it was read and its tests were run. The platform behaviour is MEDIUM: it is cited from the docs and matches the emulator run, but Samsung Android 17 is untested.

**Line numbers** are from the j18 base (`1b2a18a`, which is the bilbao tip `7616e81` plus CONTEXT). Quick tasks hhy (Settings) and cvu (Vault) have not landed yet; hhy has only its CONTEXT and RESEARCH on its branch. The planner must rebase and re-anchor every citation by symbol before writing edits. cvu changes three lines in `PhoneAccessibilityService.kt` (`VaultActivity.visible` becomes `VaultSurface.visible` at :601 and :1182) and adds `shell/PinBoxes.kt`.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

Mode is YOLO: these are taken, not asked. The planner treats them as locked unless research proves one impossible. In that case, write the finding into RESEARCH.md and pick the nearest option that keeps the plan's intent.

### D-01 Settings
- Two switches, both off by default: **Allow agent to wake phone** and **Enable Auto-Login**.
- They go in hhy's Settings tab, in the "Agent and safety" group, as one "Protected sessions" block, stored in hhy's `PhoneSettings` (prefs `phone-settings`), or in a sibling prefs file if hhy's sanitising shape makes a boolean awkward.
- Debug builds only (`BuildConfig.DEBUG`). In a release build the block is not shown and both read as off. This is the plan's rollout line.
- Auto-Login's description follows Chrome FSB's wording ("When enabled, FSB will detect login pages and offer to sign in automatically using saved credentials"). Adapt it to say it fills the test lock screen only, with a test credential.
- A third control is needed to arm the simulated environment: a debug-only "Test lock screen" switch that, when on, shows FSB's own test lock screen as the last step of a wake. Without it, the "Auto-Login disabled, no automatic fill" test cannot be told apart from "no test lock screen".

### D-02 What wakes the phone
- Only when **Allow agent to wake phone** is on, the phone is asleep or locked, and the call is an eligible one:
  - an app launch (`open_tab`, `navigate`, `switch_tab` to an app);
  - or a fresh screen inspection (`get_page_snapshot`, `read_page`, `get_dom_snapshot`, `capture_screenshot`, `get_text`).
- These never wake: discovery (`list_browsers`, `list_tabs`), connection checks (ping, `mcp:get-diagnostics`), status, the vault listings, and actions on refs (`click`, `type_text` and so on).
  - An action on a ref while the phone is asleep or locked is refused with a new code: the refs are stale, take a snapshot. The refusal does not stop the agent and does not unpair.
- With the switch off, today's lock stop is unchanged: `stopAgent("The phone was locked.")`, revoke, `disableSelf()`. The "Settings disabled" test pins this.
- With the switch on, a locked or asleep phone never takes the lock-stop path, for any call. Pairing survives ordinary lock transitions.

### D-03 The ProtectedSessionController
- A pure state machine in its own file, with Android behind small interfaces so JUnit can drive it.
  - States: Idle, Waking, AwaitingAuthentication, Active, Relocking, Interrupted.
  - Android pieces: power, keyguard, the wake activity, the overlay, the global lock action, and a clock.
- **Before** it starts a wake, it persists `owed = true` with a synchronous write (`commit()`, not `apply()`). The record names:
  - the agent id;
  - the connection generation;
  - the recording run id;
  - the start time.
- **Waking:**
  - A transparent FSB activity with `setShowWhenLocked(true)` and `setTurnScreenOn(true)` turns the display on.
  - `KeyguardManager.requestDismissKeyguard` runs when a keyguard shows.
  - A chat on 2026-12-16 proved on an Android 15 emulator (`.context/tmp/unlock-research.*/Android-lock-test.txt` in the bilbao workspace):
    - a background accessibility service can wake the phone this way;
    - it dismisses a swipe-only keyguard;
    - it passes a secure keyguard that has not yet locked;
    - Android shows its own prompt for a secure keyguard that has locked.
- **AwaitingAuthentication:**
  - The wait is 20 s, and the phone holds the MCP call for that long. It stays under the server's 30 s default wait for a phone call (`vendor/fsb/mcp/src/tools/manual.ts`); check that, as hhy does.
  - On a timeout the phone stays locked and the call returns a non-interruption result: `status: "locked"`, `reason: "authentication_timeout"`, `device_locked: true`, `resume_required: false`.
  - The test lock screen (D-07) is the last step of this state when armed.
- **On wake:** clear the ref table (stale refs) before any snapshot.
- **Active:**
  - The touch-to-lock layer (D-04) is up.
  - The session is bound to the agent id, the connection generation and the recording run. A call that does not match all three is a takeover.
  - The idle timer is 60 s from the last agent call.
- **Relocking:**
  - Cancel in-flight work through the existing paths (`cancelInFlight`, the gesture sink).
  - Take the layer down and call `performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)`.
  - Verify within a bounded wait: `!PowerManager.isInteractive || KeyguardManager.isKeyguardLocked`, and `isDeviceLocked` when the device is secure.
  - Clear `owed` only after a verified lock.
  - Never report `device_locked: true` without that check. A lock that does not verify is reported as `device_locked: false` with `lock_error: "lock_not_confirmed"`, and `owed` stays set.
- **Interrupted:**
  - It is persisted.
  - Every agent call is refused with the retained interruption until the owner taps **Resume agent** in FSB's control panel. That is an in-app control, so the phone is unlocked when it is tapped.
  - The notification may open the panel but never resumes from the lock screen.
  - The existing Kill Switch, emergency stop (volume chord) and pairing revocation behave exactly as today and take precedence.
- **Restart:** on `onServiceConnected`, when `owed` is set:
  - request and verify a lock before anything else;
  - then enter Interrupted with `reason: "service_restart"`.
- **An awake, unlocked phone at the start** never enters a protected session. It keeps today's pause-on-touch behaviour.

### D-04 The touch-to-lock layer
- One full-screen, touchable `TYPE_ACCESSIBILITY_OVERLAY` window, up only in Active, showing "Agent working · Touch to lock".
  - Use the product or overlay tokens by surface, per decision 0003. The pill is an overlay surface: `#ff8c00` and never `#ff6b35`.
  - Any `ACTION_DOWN` it receives is an interruption, reason `unexpected_touch`. Never record, log or send coordinates.
- It coexists with the existing overlay. `indicator/OverlayBadge.kt` and the visual session are another chat's surface: add the layer in its own file and change the badge only if research shows it is unavoidable.
- The window is never in a snapshot (WindowFilter) and never in an agent screenshot. Follow the existing quiet-screenshot path, and do not open a gap that lets a touch through during a grab without saying so in RESEARCH.md.
- Agent actions in Active use accessibility node actions only.
  - A call that would need a raw gesture (`dispatchGesture`, such as `click_at`, `drag`, `scroll_at`, or a gesture fallback inside `scroll` or `click`) is an interruption, reason `gesture_required`, raised before the gesture is sent.
  - A call that would open FSB's approval gate is an interruption, reason `approval_required`, and the lock goes in before the gate is shown.
- These are interruptions too:
  - a socket drop: `connection_lost`;
  - a call from another agent: `another_agent`;
  - the layer failing to attach or being removed: `protection_unavailable`;
  - the screen turning off by the power key: `screen_off`.
  - `onInterrupt` of the service: `protection_unavailable`.
- These end the session cleanly, with a verified relock and no Resume needed:
  - `complete_task`, `partial_task` and `fail_task`, which already route to the phone (`vendor/fsb/mcp/src/phone/tool-surface.ts`), with reasons `task_complete` and `task_failed`;
  - the 60 s idle timer, reason `idle_timeout`.

### D-05 The interruption event (bridge)
- One new phone-to-server frame type for the interruption, with fixed keys only:
  - `status`: `"interrupted"` or `"locked"`;
  - `reason`, from the enums above;
  - `device_locked` and `resume_required`, both booleans;
  - an optional `lock_error`;
  - `at`.
- The server accepts it only from an authenticated device slot and validates every key. It is the only unsolicited frame a phone may send besides its ping. This narrows the Phase 10 rule that "a phone may send only answers and its own ping"; record it as a deliberate change.
- **Routing:**
  - With a call from the initiating agent in flight to that phone, that call ends with the interruption result.
  - Otherwise the server keeps the latest interruption per phone and agent and returns it as the result of that agent's next call to that phone, once.
  - The phone also persists the latest undelivered interruption and sends it again after it re-authenticates on a new socket. So the alert survives a server restart or a reconnect.
- The agent sees a tool result whose JSON body matches the plan's example. An unconfirmed lock is said plainly.
- New refusal codes get words in `act/ResultWords.kt` and the server's refusal-words map, as 2pi requires: every code has a reason and a next step.
- No credentials, touch coordinates, lock-screen text or test-lock digits ever go in a frame, a log line, a recording, the audit log or the usage meter.

### D-06 Recording and privacy
- The recorder takes no frames while Waking or AwaitingAuthentication, or while a keyguard or the test lock screen is in front. Lock-screen content never lands in a recording.
- The test lock screen is `FLAG_SECURE`.
- Logs name states and reasons only.

### D-07 The simulated lock screen and Auto-Login
- A debug-only FSB activity styled as a PIN lock screen and labelled plainly as a test lock screen, not the phone's lock. It is shown when "Test lock screen" is on, at the end of AwaitingAuthentication.
- Its credential is a synthetic six-digit test PIN.
  - It is generated on the phone when the switch is first turned on and kept in its own debug prefs.
  - It is shown on the Settings row so the owner can type it by hand.
  - It is never stored in, read from or written to the vault. It is not a secret, but it still never leaves the phone.
- **With Enable Auto-Login on,** FSB fills and submits it by itself through accessibility node actions on that activity's own field or keypad, the way Chrome FSB's Auto-Login signs in by itself.
  - The agent never sees or sends the digits.
  - A success moves the session to Active.
- **With Auto-Login off,** the owner types it within the same 20 s wait. If they do not, the result is the `authentication_timeout` above.
- The vault, its biometric rule and `fill_credential` are untouched.
  - If research finds the phone's own package is excluded from FSB's node actions, fill through the same in-process path the service uses for its own windows, and say so.

### D-08 Where things go and how they are tested
- **Kotlin:**
  - New files under `android/app/src/main/java/com/fullselfbrowsing/phone/`, plus the smallest possible edits to `PhoneAccessibilityService.kt` and `BridgeClient.kt`.
  - The controller goes in a `session/` package, or `safety/` if that reads better beside `SafetySupervisor`.
- **Server:**
  - Changes go under `vendor/fsb/mcp/src/phone/`, plus the fewest lines possible in `bridge.ts`, recorded as an upstream diff.
  - No new runtime dependency on either side.
- **Tests beside the code:**
  - JUnit for the controller (every row of the plan's test table that can run on the JVM), the words and the settings.
  - `node --test` for the frame validation, routing, retention and delivery once.
  - Source pins in the existing style for the service wiring.
- **Device rows** go to `android/DEVICE-GAP.md`, and only the owner runs them. They are the Samsung Android 17 checks, the real keyguard, the real touch and the power key. Never wake, unlock or record the owner's phone from adb.

### Claude's Discretion
- Exact file and class names, the prefs keys, the wake activity's theme, and how the 20 s and 60 s timers are scheduled.
- Whether the server keeps the retained interruption in memory only or in `phone-auth.json`. The phone's own copy already covers a server restart.

### Deferred Ideas (OUT OF SCOPE)

CONTEXT has no "Deferred Ideas" section. Its Task Boundary lists these as out of scope, quoted verbatim:

- Typing or submitting the phone's real PIN, password or pattern into the system lock screen.
- Reading a real device credential from the vault or anywhere else.
- Weakening the vault's one-biometric-per-operation rule.

The owner asked for real PIN entry in chat 26f13536 ("MCP phone locking capabilities"). That chat's plan limited the prototype to a simulated lock screen, and the owner sent this plan to build. Keep that line; do not quietly extend it.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| D-01 | Three debug-only switches in hhy's Settings, off by default | Findings 1 and 8. `BuildConfig` is not generated today; see Conflict C1. |
| D-02 | Which calls wake the phone, and how the switch branches the lock stop | Findings 1 and 2: the four stop inputs, the classification table, and the `phone_asleep` code. |
| D-03 | The controller states, owed, wake, auth wait, relock verify, Interrupted, restart | Findings 2, 4 and 10. Timing budget, threading and the verify predicate. |
| D-04 | The touch-to-lock layer, the gesture and approval interruptions, the other interruptions | Findings 5 and 6. The layer's window flags, the quiet path and the gaps. |
| D-05 | The interruption frame, routing, retention, persistence and words | Finding 7. The bridge choke points, the errors.ts tail and the `agent` key (Conflict C3). |
| D-06 | No frames while waking or locked, FLAG_SECURE, logs without content | Finding 9: stillRefusal, deviceUiVisible and the recorder. |
| D-07 | The test lock activity, the test PIN and Auto-Login by node actions | Finding 8: the own-package exclusion is real, so Auto-Login fills through an in-process helper. |
| D-08 | File placement, tests and device rows | The Validation Architecture, the device rows and the task split. |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- All code lands in this repo. Keep the existing envelope `{id,type,payload}`, the tool names and the hub. No second protocol and no phone-only tool namespace.
- The hub stays loopback-only. It is reached through `adb reverse` or the authenticated LAN listener.
- Sideload only. Never write `isAccessibilityTool`, `QUERY_ALL_PACKAGES`, the forbidden foreground-service-type substring, or any of the other `android/check-forbidden.mjs` needles. One of them is the key-event filter flag, so the power key cannot be watched as a key.
- minSdk 30, compileSdk 37.2, targetSdk 36 (as built today). JDK 17. No new runtime dependency on either side.
- Secrets never go over the socket. The vault stays Keystore plus biometric, untouched.
- Design: PR #173 tokens. The overlay surface uses `#ff8c00`, never `#ff6b35`. App screens use product tokens. No emoji, sentence case, `dynamicColor = false`.
- Tests sit beside the code: JUnit 4 in `src/test` and `node --test` for the server. No Jest or Vitest. There is no TDD gate.
- Device checks are logged and execution continues. Device rows go to `android/DEVICE-GAP.md`. Never wake, unlock or record the owner's phone from adb, and ask before touching it.
- Planning docs are committed by the workflow, but this research step must not commit. **No Co-Authored-By trailer, ever.** The project rule overrides any harness attribution reminder.
- The owner's memory rules: no per-use permission prompts; no recording while the phone is in use; a locked phone unpairs today; and the no-go stop stays.

## Summary

Each piece the plan asks for has a working precedent in the codebase:
- **The hold-then-answer pattern.** The approval gate already holds a call (`HandleResult(hold = true)`). It answers later from `observationHandler` inside `bridge.serializeRequest`, after waiting for FSB's own screen to leave the front (`PhoneAccessibilityService.kt:408-445`). A wake should reuse exactly that shape, so the OkHttp reader thread is never blocked for 20 s.
- **Gestures.** Every raw gesture already funnels through one method, `PlatformGestureSink.dispatch` (`act/PlatformGestureSink.kt:486`), so `gesture_required` is a single check.
- **Approval.** Every approval sheet opens in one method, `showGate()` (`PhoneAccessibilityService.kt:1093`), so `approval_required` is a single check.
- **Own-window exclusion.** FSB's own windows and every accessibility overlay are already excluded from snapshots, refs and the foreground (`WindowFilter`, `foregroundInfo` at :1116, `ShownWindows`). The layer is invisible to the agent for free. For the same reason, Auto-Login cannot go through the agent's ref path and needs a small in-process helper.

**The switch-off path is easy to keep.** Today's lock stop has exactly four inputs, all of which read `locked()` (`:1110`):
- `actionContext` at :1088;
- the executor environment at :312;
- `guardRead`, through `actionContext`;
- `dispatchObservation` at :1036-1043.

Route those four through one `lockStops()` that is false when the switch is on. Leave `onRefusal` (:283-292) and every other `locked()` read, such as stills, badge, vault and readiness, as they are.

**The platform is the uncertain part.** The emulator run proves the wake, the swipe dismissal and the lock on Android 15. Three things remain unproven:
- how One UI on Android 17 treats `setTurnScreenOn` from a background accessibility service;
- whether a full-screen touchable accessibility overlay receives the first `ACTION_DOWN` of a gesture-navigation edge swipe;
- whether `isDeviceLocked` becomes true after `GLOBAL_ACTION_LOCK_SCREEN` when Extend Unlock or a trust agent is active.

All three are device rows. The lock verify must treat "did not verify" as the normal failure it will sometimes be.

**Primary recommendation.** Build `session/ProtectedSessionController` as a pure state machine on its own `HandlerThread`. Hook it in at five choke points:
- `BridgeClient.handle` (before and after each call);
- `BridgeClient.sendResult`;
- `PlatformGestureSink.dispatch`;
- `showGate()`;
- `onServiceConnected`.

Answer interrupted calls from the phone with the verified result. Use the new `device:interruption` frame only when no call was in flight, and again after each re-auth.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Which call wakes, and the lock-stop branch | Phone (BridgeClient hook plus controller) | Server: none | Only the phone knows whether it is asleep or locked. The server forwards every call unchanged. |
| Wake, keyguard dismissal, relock and verify | Phone (controller plus wake activity) | None | These are platform APIs on the device. |
| Touch-to-lock layer | Phone (accessibility overlay window) | None | Only the service can add `TYPE_ACCESSIBILITY_OVERLAY`. |
| Persisting owed and the interruption | Phone (its own prefs, `commit()`) | None | It must survive the process. The phone is the source of truth. |
| Ending an in-flight call with the interruption | Phone (answers the held id) | Server routes the answer as today | The route already exists for every sent frame (`bridge.ts:3347-3390`). |
| Retain and deliver once | Server (`phone/interruption.ts` plus one check in `_preparePhoneSend`) | Phone resends after re-auth | This is the only path that reaches the agent while the phone is unreachable. |
| Words the agent reads | Phone (`ResultWords.kt`) | Server table pinned to it, and an `errors.ts` JSON tail | The server prints only Why and Next for a failure unless it is told otherwise. |
| Test lock screen and Auto-Login | Phone (debug activity plus an in-process node-action helper) | None | The agent path cannot act on FSB's own windows. |

## Standard Stack

No new dependency on either side. Everything is either a platform API or already in the tree.

| API / piece | Where verified | Use |
|---|---|---|
| `KeyguardManager.requestDismissKeyguard(Activity, KeyguardDismissCallback)`, `isKeyguardLocked`, `isDeviceLocked`, `isDeviceSecure` | [VERIFIED: javap on android-36.jar] and [CITED: developer.android.com/reference/android/app/KeyguardManager] | Dismiss, plus the predicates for "awake and unlocked" and "relock verified" |
| `Activity.setShowWhenLocked`, `setTurnScreenOn` (or the manifest attributes) | [VERIFIED: javap] | The transparent wake activity |
| `PowerManager.isInteractive` | [VERIFIED: javap] | Asleep test and relock verify |
| `AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN` (8) | [VERIFIED: javap] | Relock. The emulator run accepted it, and the next check, about 3 s later, read the phone as locked |
| `WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY`, `FLAG_NOT_FOCUSABLE`, `FLAG_KEEP_SCREEN_ON`, `FLAG_SECURE` | [VERIFIED: in use in `OverlayBadge.kt:396-405`] | The layer, and the test lock activity |
| `Intent.ACTION_SCREEN_OFF` via `ContextCompat.registerReceiver(..., RECEIVER_NOT_EXPORTED)` | [VERIFIED: same pattern at `PhoneAccessibilityService.kt:351-359`] | `screen_off` |
| AGP `buildFeatures { buildConfig = true }` | [VERIFIED: javap on gradle-api-9.5.3.jar: `BuildFeatures.setBuildConfig(Boolean)`] | Generates `BuildConfig.DEBUG` (Conflict C1) |
| `addKeyguardLockedStateListener` | [VERIFIED: javap; needs `SUBSCRIBE_TO_KEYGUARD_LOCKED_STATE`, a signature permission] | **Do not use.** Poll instead |
| `TURN_SCREEN_ON` permission | [CITED: Manifest.permission: "Allows an app to turn on the screen on, e.g. with PowerManager.ACQUIRE_CAUSES_WAKEUP. Intended to only be used by home automation apps."] | **Do not declare it, and do not use wake locks.** The activity's turnScreenOn is the documented route for activities |

**No Package Legitimacy Audit is needed:** nothing is installed.

## Findings

### 1. Lock handling today, and exactly where the switch branches

**Today's behaviour.** A keyguard-locked phone stops the agent through four inputs, all of which read `locked() = isKeyguardLocked` (`:1110-1113`):
- **The action path.** `actionContext` sets `locked = locked()` (`:1088`). `SafetySupervisor.decide` then sets `selfDisabled = true` and refuses `"locked"` on both the normal path (:81-84) and the approved-gate path (:38-42). `BridgeClient.refused` hands that to `onRefusal`, which calls `stopAgent("The phone was locked.")` (`:283-292`). `stopAgent` revokes and calls `disableSelf` (`:1159-1180`). [VERIFIED: read]
- **The read path.** `guardRead` (`BridgeClient.kt:189-204`) makes the same `decide` call with `context.locked`. Same latch, same stop.
- **The executor environment.** `locked = locked()` at :312 goes into `decide` again (`ActionExecutor.kt:95-116`).
- **Observation calls** (triggers, memory, site guides). `dispatchObservation` calls `stopAgent` directly (`:1036-1043`).

**The change.** Add `private fun lockStops() = locked() && !protectedSessionsOn()` and use it at :312, :1088 and :1036.

**The pitfall is the latch, not the stop.** `decide` sets `supervisor.selfDisabled = true` before `onRefusal` ever runs. So with the switch on, `context.locked` must be false before `decide` is called. A post-hoc filter on `onRefusal` is too late.

**What keeps the real `locked()`:**
- `stillRefusal` (:863-874), `recordingBlocked` (:882) and `canObserveScreen` (:1194);
- `confirmationClosed` (:1124);
- the approved-action readiness at :430;
- vault and capabilities (`::locked` at :181-197).

**What to leave as it is:**
- `onRefusal`. With the switch on it never receives `"locked"`.
- The no-go stop (:611-615), the Advanced Protection stop (:463-471), the `pairing_lost` stop, Kill (:522-540) and the volume chord.

**A safety net.** Add `|| (protectedSessionsOn() && (locked() || !isInteractive))` to `platformSink.surfaceProtected` (:369-371). A node action or gesture that races past the hook then does nothing on a locked screen.

**Refusals with the switch on:**
- `dispatchObservation` must return a new non-stopping code rather than `observation_unavailable`. The words for `observation_unavailable` (`ResultWords.kt:134-137`) and `locked` (:152-155) say "a call on a locked phone stops the agent", which would be false.
- `listAppWindows` (list_tabs) refuses on lock without stopping. With the switch on it should answer the same new code.

### 2. Request classification and the hold

**The hook.** Add one `callFilter` in `BridgeClient.handle()` after the `mcp:ping` early return (:110) and before `privateSurfaceVisible` (:116). It returns null, a `HandleResult`, or `HandleResult(hold = true)`. It must run before `privateSurfaceVisible`: while the wake activity or the test lock screen is up, FSB's own package is in front, and later calls would otherwise read `confirmation_pending` with OWN_SCREEN words.

**Classify by `(type, payload.tool)`.** These are the wire names in `read-only.ts` and `manual.ts` [VERIFIED: read]. "Asleep or locked" means `!isInteractive || isKeyguardLocked`.

| Frame | Class | Asleep or locked, switch on |
|---|---|---|
| `mcp:execute-action` with tool `navigate`, `open_tab`, `switch_tab` | WAKE | Hold, then wake, then replay |
| `mcp:get-page-snapshot`, `mcp:read-page`, `mcp:get-dom`, `mcp:capture-screenshot` | WAKE | Hold, then wake, then replay |
| `mcp:execute-action` tool `getText` (`get_text`) | WAKE, see Conflict C2 | Hold, then wake, then replay. The replay answers `refStale` |
| Any other `mcp:execute-action`, plus `mcp:go-back` | REF_ACTION | Refuse `phone_asleep` (new code, no stop) |
| `mcp:ping`, `mcp:get-diagnostics` | PASS | Always pass, in every state. They read no screen |
| `mcp:get-tabs`, triggers, memory, site guides, vault, capabilities, recording, visual session, sessions and logs | NEVER | Today's path, but without the lock stop (Finding 1) |
| `mcp:task-status` | NEVER (it ends a session) | Today's path |

**Calls that arrive during Waking or AwaitingAuthentication:**
- from the binding agent: refuse with `phone_waking` (new code, no stop);
- from another agent: refuse with `phone_waking` too. It is not yet a takeover, because nothing is Active.

**The hold mechanics.** Return `HandleResult(false, null, hold = true)` from the filter. `accept` (:327) already skips sending held results.

When authentication succeeds, the controller replays the frame. Add `BridgeClient.replay(raw, generation)`, modelled on the approved-gate path at :421-443:
1. Post to `observationHandler`.
2. Inside `serializeRequest`, wait up to 1500 ms for `foregroundInfo().packageName != packageName`. This is the same loop as :425-427.
3. Clear the refs.
4. Run the same `when (type)` as `accept` (:322-325).
5. Answer through `sendResult` (:206-212), which also feeds the usage meter.

`refusalsAfterReply` must be set around the replay just as `accept` does, so a refusal still fires after the reply.

**The timing budget.** [VERIFIED: manual.ts:184-185, read-only.ts TIMEOUT_OVERRIDES, screenshots.ts:95]
- Manual tools (`navigate`, `open_tab`, `switch_tab`, `get_text`) wait 30 s. The read tools wait 45 s.
- The deadline runs from receipt: 20 s for authentication, then up to 1.5 s for FSB's screen to leave, then `SettledWait.MAX_MS = 3_000` (`act/SettledWait.kt:66`), then the read or launch itself.
- That is about 25 s against 30 s.

Pin it with a JUnit test in hhy's style. It parses `manual.ts` for the 30 s constant and asserts `AUTH_WAIT_MS + POST_AUTH_MS <= 30_000 - 1_000` with `POST_AUTH_MS = 5_000`.

**Threading.**
- The controller owns a `HandlerThread("fsb-protected-session")` with an injected scheduler and clock, as `SessionGrace` does.
- It never waits on the main thread, and never inside a `@Synchronized` BridgeClient method (`sendResult`, `connect`, `withSession` at :393, `shutDown` at :404).
- Android calls (`startActivity`, `addView`, `performGlobalAction`) are posted to the main executor. Polls (`isInteractive`, `isKeyguardLocked`) are cheap binder calls and can run on the controller thread.

### 3. Agent identity

**What the payload carries.** The server stamps `agentId`, `recordingRunId`, `recordingCallId`, `ownershipToken` and `connectionId` into each agent payload (`agent-bridge.ts` buildAgentPayload). [VERIFIED: read]
- The `agentId` is minted by the hub at `agent:register`: `randomBytes(16).toString('hex')` at `bridge.ts:2666`, 32 hex characters.
- It is stable while the place is held. The hub releases an idle place after 10 min (`ownership-cap.ts` AGENT_IDLE_RELEASE_MS).
- It is forgotten when the phone's socket is replaced. Such an id is answered AGENT_NOT_REGISTERED and the client registers again (`bridge.ts:2638-2641, 2697-2701`).

**Calls with no `agentId`** come through `sendBrowserMessage`: `list_sessions`, `get_session`, `get_logs`, `search_memory`, `get_memory`, `list_credentials`, `list_payment_methods`. [VERIFIED: read] Such a call never wakes the phone, is never a takeover, and does not reset the idle timer.

**The binding** is `(payload.agentId, bridge.connectionGeneration, payload.recordingRunId)`, recorded in `owed`.

**The run-rotation race.** The server rotates `recordingRunId` after `RECORDING_RUN_IDLE_MS = 60_000` (`agent-scope.ts`), and again after a confirmed task end. The phone's idle timer is also 60 s. A call from the same agent that lands as both timers fire carries a new run id. That should not read as `another_agent`.
- Check idleness at receipt: if 60 s or more have passed since the last call, end the session first with `idle_timeout`.
- Treat a run-id change from the same agent and generation as a clean idle end, not a takeover (Conflict C7).

**Generation changes** only after a drop, which is already `connection_lost`.

### 4. Wake and keyguard mechanics

**The emulator run.** Android 15, a test app at SDK 36. [VERIFIED: Android-lock-test.txt]
- A background accessibility service started a visible activity, and the screen was on (interactive=true) 40 to 170 ms later.
- A swipe keyguard was dismissed 11 ms after `requestDismissKeyguard`.
- With a PIN inside the auto-lock delay, `showing` was false and no dismissal was needed.
- With a PIN already locked, Android showed its bouncer and no success came. Cancelling left the phone locked.
- After `GLOBAL_ACTION_LOCK_SCREEN` (accepted=true), a check 3 s later read `interactive=false showing=true locked=true`.

The test app's manifest is not recorded, so whether it declared `TURN_SCREEN_ON` is unknown [ASSUMED: not declared].

**What the docs say.** [CITED: KeyguardManager reference]
- The activity "must either be visible by using R.attr.showWhenLocked or Activity.setShowWhenLocked(boolean) ... If that's not the case, the request will fail immediately and KeyguardDismissCallback.onDismissError will be invoked."
- "The callback will not be invoked if the activity was destroyed before the callback was received." So the activity must stay alive until the callback arrives or the deadline passes.
- A non-secure or trusted device is dismissed "immediately ... without any user interaction". A secure, untrusted one brings up the UI.

**The wake activity** (for example `session/WakeActivity.kt`):
- Translucent theme (`@android:style/Theme.Translucent.NoTitleBar`, like ConfirmationActivity), `showWhenLocked` and `turnScreenOn` as manifest attributes or setters before `super.onCreate`, `excludeFromRecents`, its own `taskAffinity`, `exported="false"`, and no `screenOrientation`.
- It calls `requestDismissKeyguard` from `onResume` only if `isKeyguardLocked`, and reports its callbacks to the controller through a static reference, as ConfirmationActivity does.
- Start it from the service with `FLAG_ACTIVITY_NEW_TASK`, as `showGate` does (:1097-1101). An accessibility service may start activities from the background [ASSUMED from platform docs; corroborated by the emulator run and by `showGate` working today].

**The source of truth is a poll, not the callback.**
- Every 100 ms, the controller polls `ready = isInteractive && !isKeyguardLocked && (!isDeviceSecure || !isDeviceLocked)`.
- `onDismissCancelled` does not end the wait. The owner may still unlock by hand before the deadline.
- `onDismissError` means the activity was not visible: retry once, then let the deadline run.

**On `authentication_timeout`:**
- `owed` is set, so FSB relocks: `GLOBAL_ACTION_LOCK_SCREEN`, then verify.
- This matters most when the test lock screen timed out after the real keyguard was passed. The phone is actually unlocked then, and `device_locked: true` is true only after the relock verifies.
- If the verify fails, the result carries `device_locked: false` and `lock_error: "lock_not_confirmed"`, and the state is Interrupted (Conflict C6).

**The relock verify.** Poll every 100 ms for up to 5 s (`VERIFY_MS`, [ASSUMED] bound; the emulator only shows that it holds by 3 s). The predicate is D-03's: `(!isInteractive || isKeyguardLocked) && (!isDeviceSecure || isDeviceLocked)`.
- The docs say a trusted Bluetooth device or place counts as unlocked for `isDeviceLocked` [CITED]. Under Extend Unlock or Smart Lock the verify can therefore fail by design. `lock_not_confirmed` is the honest answer, and this is a device row.
- During Relocking, ignore `ACTION_SCREEN_OFF`. It is the expected result, not `screen_off`.

### 5. The touch-to-lock layer

**Where it lives.** Its own file, for example `session/TouchToLockLayer.kt`. No change to `OverlayBadge.kt`.

**Window parameters.** These mirror `OverlayBadge.overlay()` (:396-405) except for touchability:
- `TYPE_ACCESSIBILITY_OVERLAY`, MATCH_PARENT by MATCH_PARENT;
- `FLAG_NOT_FOCUSABLE | FLAG_LAYOUT_IN_SCREEN | FLAG_LAYOUT_NO_LIMITS | FLAG_KEEP_SCREEN_ON`;
- `fitInsetsTypes = 0` and cutout ALWAYS;
- **not** `FLAG_NOT_TOUCHABLE`.

`FLAG_NOT_FOCUSABLE` keeps input focus, and so the agent's `ACTION_SET_TEXT` target, in the app underneath.

**Keeping the screen on.** `FLAG_KEEP_SCREEN_ON` keeps the screen on through Active without `WAKE_LOCK` [ASSUMED: honoured for an accessibility overlay window; device row]. Without it, a 30 s screen timeout ends every protected session as `screen_off`. Accessibility node actions are not user activity [ASSUMED].

**Touch handling.** `onTouchEvent`: on `ACTION_DOWN`, post `controller.interrupt(UNEXPECTED_TOUCH)` and return true. Never read `event.x` or `event.y`. A source pin should assert that the file contains no `getX`, `.x`, `rawX` or `MotionEvent` coordinate reads.

**The quiet path for screenshots.**
- `takeScreenshot` captures accessibility overlays, which is why the badge has `quietly` (`OverlayBadge.kt:153-204`).
- The layer quiets by setting its content view's alpha to 0 and waiting one frame, but its window stays touchable. A touch during a grab is still caught, and there is no touch gap.
- The service composes `layerQuiet(badgeQuiet(request))` in both the grab (:395-396) and the still (:130). Both call sites are pinned verbatim by `ShownWindowsTest.kt:99-100`, so those pins change.
- D-04 says the layer is never in a screenshot. So the grab must quiet the layer even when `overlays` is requested: `if (overlays) layerQuiet else bothQuiet`.

**It is already invisible to the agent.** [VERIFIED: read]
- `WindowFilter` drops TYPE_ACCESSIBILITY_OVERLAY and FSB's own package, and `WindowMapper:120`, `InjectionHook:61` and `LiveTree.withRoots` (:369-387) use it.
- `foregroundInfo` filters overlays (:1119).
- `ShownWindows.at()` skips overlays.

AOSP excludes accessibility overlays when it computes which windows are covered. So the app below stays in `getWindows()` [ASSUMED from AOSP AccessibilityController; emulator check].

**Ordering against the badge.**
- The badge has a touchable drag-handle window over its pill (`OverlayBadge.kt:236-238, 345-375`).
- Windows of the same type stack in the order they were added. If `badge.show()` runs after the layer, a touch on the pill drags the pill and does not interrupt.
- Fix this without touching the badge. On entering Active, make sure the badge is already shown, then add the layer. If the badge is shown again during Active, raise the layer by adding a new layer window first and then removing the old one. That leaves no gap.

**Interruptions:**
- `addView` throws, or the view detaches while Active (`onViewDetachedFromWindow`): `protection_unavailable`.
- `onInterrupt()` (:644, today `= Unit`): `protection_unavailable`.
- A receiver for `ACTION_SCREEN_OFF` while Active: `screen_off`.

**Limits.** These go to DEVICE-GAP.md.
- **Gesture-navigation edge swipes.** SystemUI's input monitor sees them too and may pilfer the pointer. The layer should still get the first `ACTION_DOWN` [ASSUMED].
- **Hardware keys.** They are not touches. Power is caught as `screen_off`, and volume goes to the existing chord.
- **Under-display fingerprint** applies only while the phone is locked.

**Pause-on-touch.**
- The existing pause-on-touch (`TYPE_TOUCH_INTERACTION_START`, :598-604, :1253-1260) needs touch exploration, and the service config has no touch-exploration flag. It may never fire on a device [ASSUMED; DEVICE-GAP.md:187 already treats delivery as unverified].
- "Preserved" for the awake-and-unlocked row means: leave that code unchanged.
- In Active, exclude it (`!controller.active` in the :601-603 condition), so one touch does not need two resumes.

### 6. Gestures and the approval gate

**Gestures.** Add `var beforeGesture: () -> Boolean = { true }` at the top of `PlatformGestureSink.dispatch` (:486), before `surfaceProtected()`.
- In Active it calls `controller.interrupt(GESTURE_REQUIRED)` and returns false.
- Every gesture path reaches `dispatch`: `dispatchTap` (:592), `dispatchDoubleTap` (:602), `stroke`, `drag`, `scrollAt`, `dragRefs`, the fallback in `click` (`hit || tap(node)` at :96-105), and the swipe in `scrollBy` and `scrollToEdge`.
- Node actions (`performOn`, `scrollWith`), global actions, launch, `openUrl` and the IME are not gestures and stay allowed.
- An injected `dispatchGesture` would also land on the full-screen layer, which is the topmost touchable window. That is another reason to refuse rather than lift the layer.

**Approval.** At the top of `showGate()` (:1093), while Active:
1. Take `pendingAction` and set it to null **before** `supervisor.gate.cancel()`. Otherwise `gate.onResolved` (:408-420) sends `confirmation_denied` for it.
2. Cancel the gate without showing it.
3. Interrupt with `approval_required`.
4. The controller answers the held id after the verify.

Vault and capability gates also pass through `showGate`. Their own `resolve*(false)` paths send their own declines. The `sendResult` filter (Finding 7) replaces those with the interruption for the bound agent's in-flight ids.

### 7. The bridge and the server

**Answering in-flight calls (phone).**
- The controller tracks the in-flight ids of the binding agent (recorded in the before-filter, removed once answered).
- On an interruption, an after-filter in `accept` (before :328) and in `sendResult` (:208) swallows any result for those ids by returning hold.
- After the verify, the controller sends the interruption result for each id through `sendResult`, with a bypass flag.
- Result shape: `HandleResult(false, code, mapOf("status" to ..., "reason" to ..., "device_locked" to ..., "resume_required" to ..., "lock_error" to ...?))`. `resultJson` (:457-473) puts payload keys at the top level and adds `error` and `recoveryHint` from ResultWords.
- `errorCode` is the reason when the lock verified, and `lock_not_confirmed` otherwise.

**Calls during Interrupted.** Every call except `mcp:ping` and `mcp:get-diagnostics` is answered with the same retained result until Resume.

**The unsolicited frame (phone).**
- Send `{"type":"device:interruption","id":"<uuid>","payload":{fixed keys plus "agent"}}` only when no in-flight id was answered.
- Send it again in `onAuthSocketOpened` (:245-252) after every re-auth until Resume.
- This is safe because the server attaches synchronously: `_authenticateDevice` (`bridge.ts:2315-2337`), `_attachDevice` (:2472-2550) and `lan-listener.ts _handleFirst` all register `_handlePhoneMessage` before the phone can send.

**Server-side.**

*`vendor/fsb/mcp/src/phone/interruption.ts` (new):*
- `parseInterruption(payload)` allows exactly these keys and types and rejects anything else:
  - `status` in {interrupted, locked};
  - `reason` in the enum;
  - `device_locked` and `resume_required` as booleans;
  - `lock_error` absent or `"lock_not_confirmed"`;
  - `at` as a finite number;
  - `agent` matching `/^[0-9a-f]{32}$/`, the minted format.
- A bounded in-memory store of the latest entry per (deviceId, agent), with the delivered `at` values remembered for dedupe.
- `takeInterruption(deviceId, agentId)` returns the entry once.
- `interruptionResult(entry)` builds the result body, using a reason-to-words table pinned equal to ResultWords by a test.

*`bridge.ts`, about 8 lines:*
- In `_handlePhoneMessage` (:2571), before the `mcp:result` check at :2604: if `type === 'device:interruption'`, take the slot from `_slotOf(ws)`, which must be the current socket's slot. Record the frame and return.
- In `_preparePhoneSend` (:2649), after `phoneFrameRefusal` (:2694-2695) and **before** the `slot.agentIds.get(carried)` unregistered check (:2699-2701): if `carried` has a retained entry, return `{ outcome: 'refused', refusal: interruptionResult(entry) }`.
  - The order matters. After a reconnect the old id is unregistered, and its first call should get the alert, not AGENT_NOT_REGISTERED.
  - `_prepareLocalPhoneSend` (:2777) and the relay path (:2951) already map `refused` to an answer.

**Retain only `status: "interrupted"`.**
- A clean end whose lock verified sends no frame. Retaining `idle_timeout` would swallow the agent's next real call.
- Task ends (`complete_task`, `partial_task`, `fail_task`) answer in-band with a nested `protected_session` object. A top-level `status` would collide with `isConfirmedTerminalLifecycle` (`agent-bridge.ts`), which needs `completed`, `partial` or `failed` to rotate the run.
- Hold the task-status answer until the verify, which is at most `VERIFY_MS`.

**The agent sees the JSON only with an `errors.ts` change.**
- `mapFSBError` (`errors.ts:821-881`) prints the whole JSON for a success. For a failure it prints only "Detected / Why / Next action", plus a JSON tail for vault codes (:879-881) and for BROWSER_NOT_CONNECTED (:847). I checked this with a scratch probe outside the worktree.
- Add 3 lines after `appendRawError` (:878): `const tail = protectedSessionTail(fsbResult); if (tail) text += '\n\n' + JSON.stringify(tail);`.
- This is an upstream diff. Record it in `vendor/fsb/UPSTREAM.md` beside the `bridge.ts` paragraph, together with the narrowed rule that a phone may send only answers and its ping (D-05).

**Server retention is best effort.**
- Suppose the agent retries before the phone has reconnected and resent the frame. The agent gets AGENT_NOT_REGISTERED, registers a new id, and the frame retained under the old id is never matched.
- The phone in Interrupted still refuses the new id with the same result. The phone, not the server, enforces "Refuse until local Resume".
- Keep the store in memory (Claude's discretion). The phone's resend covers a hub restart.

### 8. The simulated lock screen and Auto-Login

**Auto-Login cannot use the agent path.** The agent path excludes FSB's own package by design: `WindowFilter` OWN_PACKAGE, `AppAccess.refusal` returns null for the own package (`AppAccess:89`), and `LiveTree.withRoots` skips it. [VERIFIED: read]
- D-07's fallback applies: an in-process helper, for example `session/AutoLogin.kt`.
- It runs on the controller thread, takes `getWindows()`, finds the `TYPE_APPLICATION` window whose root package is FSB's and whose class is the test lock activity, and performs `ACTION_CLICK` on each digit key node, then on Unlock.
- `canRetrieveWindowContent` is true (`accessibility_service_config.xml`). `FLAG_SECURE` blocks capture, not node access [ASSUMED].

**The test lock activity** (for example `session/TestLockActivity.kt`, a Compose screen):
- `FLAG_SECURE`; `screenOrientation="portrait"`, which keeps ScreenOrientationTest green; `excludeFromRecents`; `exported="false"`.
- Its own keypad: ten digit keys plus Unlock, each with a stable `contentDescription` such as "Digit 4" or "Unlock", for the helper to find.
- cvu's `PinBoxes` (a hidden field with digit boxes) suits typing by hand. A keypad avoids depending on `ACTION_SET_TEXT` reaching a hidden Compose field [ASSUMED].
- Label it plainly, for example "Test lock screen. This is not your phone's lock."
- Use product tokens. It is an app screen.

**The test PIN:**
- Six digits from `SecureRandom`, generated when the switch is first turned on.
- It lives in its own prefs file, for example `test-lock`, excluded from backup in both rules files, and is shown on the Settings row.
- Source pins: nothing under `vault/` references it, and the test-lock files reference nothing in `vault/`.
- Never log the digits or put them in `HandsetState`. Skip Auto-Login if `selfDisabled`.

**The Settings block.** Append three booleans with false defaults to hhy's `PhoneSettings`: `wakeForAgent`, `autoLogin` and `testLock`. hhy already has the booleans `reconnect` and `volumeKill`, so its sanitising handles booleans, and appending keeps its positional pins.
- `read()` returns false for all three when not a debug build.
- Copy for Auto-Login, adapted from Chrome: "When enabled, FSB fills its own test lock screen with the test PIN by itself. It never fills your phone's real lock screen."
- Add **Resume agent** to the Overview, shown while `HandsetState.interrupted` is true, as `ControlPanel.kt:201` does for paused. The agent cannot tap it: Interrupted refuses every call, and `privateSurfaceVisible` covers FSB's own screens.

### 9. Recording and privacy

**Stills.**
- Add Waking, AwaitingAuthentication and Relocking to `stillRefusal` (:863), mapped to `RecordingTimeline.LOCKED`.
- The wake activity and the test lock screen are FSB's own package, so they already map to `RecordingTimeline.FSB` (:869-870). The keyguard itself maps to LOCKED through `locked()`.

**Surfaces.**
- Add `TestLockActivity.showing || WakeActivity.showing` to `deviceUiVisible` (:1184-1187). The badge then stands down, and `privateSurfaceVisible` covers them.
- The controller's call filter already refuses calls in those states.

**Logs and the audit log** name the state and the reason only, never a coordinate or digit. UsageMeter counts characters only (:279-282), and an interruption frame carries no content.

**Words** for every new code, scanned by `ResultWordsTest`:
- `phone_asleep`, `phone_waking`;
- `unexpected_touch`, `gesture_required`, `approval_required`, `connection_lost`, `another_agent`, `protection_unavailable`, `screen_off`, `service_restart`;
- `idle_timeout`, `authentication_timeout`, `lock_not_confirmed`;
- `task_complete` and `task_failed`, if they ever appear as an errorCode.

None of these codes exists today [VERIFIED: grep]. The sentences must avoid the REMAPPED phrases (`ResultWordsTest.kt:268-274`): "timeout", "timed out", "not found", "no tab", "relay", "disconnected mode", "port 7225" and the others.
- For example, `authentication_timeout` could say: "Nobody unlocked the phone within 20 seconds, so FSB locked it again."
- The code name itself may contain "timeout". `resolveErrorKey` (`errors.ts:249-267`) reads the sentence, not the code.

### 10. Restart recovery

**Where.** In `onServiceConnected`, immediately after `HandsetState.restore` (:343) and the observation thread start (:345-346), and before the AP probe (:463) and the bridge connect (:474-494).

**What.** Read `owed` (written with `commit()`). If it is set:
1. Enter Relocking(service_restart). The call filter refuses everything except ping and diagnostics.
2. Post `GLOBAL_ACTION_LOCK_SCREEN`.
3. Verify on the controller thread.
4. Clear `owed` once verified.
5. Enter Interrupted(service_restart), with a pending interruption for the agent named in `owed`.

The bridge may connect meanwhile. Its first frames are refused, and `onAuthSocketOpened` resends the interruption.

**Kill precedence.**
- `stopAgent` (:1159) keeps its order. If a session is in Waking, AwaitingAuthentication or Active, insert "layer down, then `performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)`" before `KillSwitch.revoke(filesDir) { disableSelf() }`. The phone was asleep or locked before the agent woke it, so leaving it unlocked after Kill would be a regression.
- `owed` stays set until a verify. On the next start the restart path verifies. If there is no pairing secret any more (Kill revoked it), clear `owed` without entering Interrupted.

### 11. Tests: the baseline was run, read-only

- `./gradlew :app:testDebugUnitTest -q` with JDK 17 exits 0: "forbidden scan clean (12 needles)", 78 suites, 727 tests, 1 skipped, 0 failures. This is the j18 base, before hhy.
- `node --import tsx --test test/phone-refusal-words.test.ts test/phone-adapt.test.ts`: 51 of 51 pass.

## Architecture

```
MCP call --> hub (bridge.ts) --[_preparePhoneSend: retained interruption? answer once]--> phone socket
                                                                                     |
     OkHttp reader: BridgeClient.accept -> serializeRequest -> handle()               v
        ping -> answer          callFilter.before(raw): controller.classify(type, tool, agent, run, gen)
                                  |-- Idle + awake/unlocked ......... pass (today's path, unchanged)
                                  |-- switch off + locked ........... pass (today's lock stop)
                                  |-- WAKE + asleep/locked + on ..... hold; controller: owed.commit()
                                  |       -> Waking (WakeActivity, poll isInteractive)
                                  |       -> AwaitingAuthentication (requestDismissKeyguard, test lock,
                                  |          AutoLogin helper; 20 s from receipt)
                                  |            ok -> clear refs -> Active (layer up) -> replay(raw) -> sendResult
                                  |            deadline -> relock+verify -> sendResult(authentication_timeout)
                                  |-- REF_ACTION + asleep/locked .... refuse phone_asleep (no stop)
                                  |-- Waking/Auth ................... refuse phone_waking
                                  |-- Active, other agent ........... interrupt(another_agent)
                                  '-- Relocking/Interrupted ......... answer retained interruption
     interrupt(reason) [layer ACTION_DOWN | beforeGesture | showGate | onDisconnected | SCREEN_OFF |
                        onInterrupt | layer detached]
        -> cancelInFlight, layer down, GLOBAL_ACTION_LOCK_SCREEN, verify (<= 5 s)
        -> persist Interrupted; answer swallowed in-flight ids via sendResult, else send device:interruption
     task-status | idle 60 s -> relock+verify -> Idle (clear owed) | unverified -> Interrupted(lock_not_confirmed)
```

**New files:**
```
android/app/src/main/java/com/fullselfbrowsing/phone/session/
  ProtectedSessionController.kt   # pure state machine; Power, Keyguard, Waker, Layer, Locker, Clock, Store interfaces
  CallClass.kt                    # (type, tool) -> WAKE | REF_ACTION | PASS | NEVER
  ProtectedSessionStore.kt        # prefs "protected-session", commit(): owed record, interrupted record
  WakeActivity.kt                 # translucent, showWhenLocked, turnScreenOn, requestDismissKeyguard
  TouchToLockLayer.kt             # the overlay window
  TestLockActivity.kt, TestLockPin.kt, AutoLogin.kt   # debug environment
vendor/fsb/mcp/src/phone/interruption.ts
vendor/fsb/mcp/test/phone-interruption.test.ts
```

## Don't Hand-Roll

| Problem | Don't Build | Use Instead |
|---|---|---|
| Holding a call 20 s | Blocking the OkHttp reader, or a second socket | `HandleResult(hold = true)` plus a replay through `serializeRequest`/`sendResult`, as at :421-443 |
| Keyguard state events | `addKeyguardLockedStateListener` (signature permission) or a guessed broadcast | A 100 ms poll on the controller thread |
| Screen on | `WAKE_LOCK` with `ACQUIRE_CAUSES_WAKEUP`, or `TURN_SCREEN_ON` | The activity's `turnScreenOn`, plus `FLAG_KEEP_SCREEN_ON` on the layer |
| Power key detection | A key filter (a forbidden needle) | `ACTION_SCREEN_OFF` |
| Hiding the layer from screenshots | Removing and re-adding the window during a grab (opens a touch gap) | Content alpha 0 through a quiet wrapper, with the window kept touchable |
| Debug-only switch | A custom gradle property | `buildFeatures { buildConfig = true }`, then `BuildConfig.DEBUG` |
| Timers | `Thread.sleep` loops on the main thread | An injected scheduler on a `HandlerThread`, as `SessionGrace` does |

## Common Pitfalls

1. **The `selfDisabled` latch.** `SafetySupervisor.decide` latches `selfDisabled = true` on `locked` before any refusal hook runs. With the switch on, `context.locked` must already be false.
2. **The main thread and `@Synchronized` methods.** No wait may run on the main executor, or inside `sendResult`, `withSession` or `shutDown`. `showGate` runs inside `withSession` (:269-276 via `onConfirmation`), so its Active branch must post and return.
3. **`ACTION_SCREEN_OFF` from FSB's own relock.** It arrives during Relocking and must be ignored there. Only in Active is it `screen_off`.
4. **The no-go stop stays.** `:611-615` still calls `stopAgent`. With a session live, `stopAgent` now also requests the lock (Finding 10).
5. **Kill, the volume chord and unpairing win.** The controller never blocks `stopAgent`, and `owed` survives it.
6. **Forbidden needles.** Nothing in main may contain the key-event filter flag (also scanned by `IndicatorTest.kt:259-268`), the forbidden foreground-service-type substring, `android:process`, MediaProjection or the others. Run `node android/check-forbidden.mjs`.
7. **ResultWords phrase bans and the REFUSAL_CHOICE scan.** `-> "gesture_required"` or `-> "connection_lost"` in a `when` is collected as a code (`ResultWordsTest.kt:260-262`) and needs a table entry. Sentences must avoid the REMAPPED list.
8. **Refs.** `RefTable` (`project/RefTable.kt:15-22`) has no `clear()`. Add one that empties `keyToRef`, `refToKey`, `published` and `places` but **keeps `next`**, so an old `eN` never names a new node. Clear it inside the replay's `serializeRequest`, not from the controller thread.
9. **ScreenOrientationTest.** It requires portrait for every activity except `APPROVAL_SHEET`. WakeActivity must declare no orientation, because it sits over the agent's app, so it needs a second named exception and a test like `theApprovalSheetKeepsTheOrientationOfTheAppBehindIt`. TestLockActivity can be portrait.
10. **BackupRulesTest.** New prefs files (`protected-session`, `test-lock`) go in `backup_rules.xml` and in both sections of `data_extraction_rules.xml`. cvu also edits those files, so rebase first.
11. **Pins that must stay green.** `IndicatorTest.kt:154` counts exactly two `overlay(-1, -1, ... FLAG_NOT_TOUCHABLE)` in the badge, and the layer in its own file does not affect it. `ShownWindowsTest.kt:99-100` pins the grab and still expressions, which **do** change with the layer quiet. hhy rewrites the same :99 line, so update it after rebasing.
12. **The `status` key collision** on task-status results. Nest the session result.
13. **No emoji** anywhere, including the "·" in the layer text. U+00B7 is a middle dot, not an emoji, and is allowed. **No Co-Authored-By** on any commit.

## Conflicts with CONTEXT

| # | Decision | What the code or platform allows | Nearest option |
|---|---|---|---|
| C1 | D-01 "`BuildConfig.DEBUG`" | `app/build.gradle.kts` does not enable `buildConfig`. AGP 8 and later default it off, so `BuildConfig` does not exist [VERIFIED: build file; AGP 9.5.3 DSL has `setBuildConfig`] | Add `buildConfig = true` to `buildFeatures` (one line). The alternative, `ApplicationInfo.FLAG_DEBUGGABLE` at runtime, needs no build change |
| C2 | D-02 lists `get_text` as a wake trigger | `get_text` is `execute-action` `getText` with a ref. After the mandatory ref clear, any ref is stale, so a wake always answers `refStale` | Wake on it anyway, which still returns the useful "phone is awake, take a snapshot". Or move it to REF_ACTION. Recommend: wake, then answer refStale |
| C3 | D-05 "fixed keys only" | Six keys cannot name the agent. The server sees a device socket, not an agent, so it cannot retain "per phone and agent" | Add one more fixed key, `agent` (32 hex), validated. Record it in UPSTREAM.md |
| C4 | D-05 "the agent sees a tool result whose JSON body matches the plan's example" | `mapFSBError` shows only Why and Next for failures | A 3-line JSON-tail hook in `errors.ts` (upstream diff), or make interruption results `success: true`, which misleads agents. Recommend the hook |
| C5 | D-04/D-05 task ends report `status: "locked"` | A top-level `status` on a complete/partial/fail result breaks the server's run rotation (`isConfirmedTerminalLifecycle`) | Nest it: `protected_session: {status, reason, device_locked, resume_required}` |
| C6 | D-03 an unverified lock: `device_locked: false`, `owed` stays, state unspecified | The session cannot go back to Idle while `owed` is set without risking a second wake on top | Enter Interrupted with `resume_required: true`. This favours safety |
| C7 | D-03 "a call that does not match all three is a takeover" | The server rotates `recordingRunId` after 60 s of idle, the same as the phone's idle timer. Same-agent calls would race into `another_agent` | A takeover is a different agentId or generation. A run change from the same agent is a clean `idle_timeout` end |
| C8 | D-03 "keeps today's pause-on-touch behaviour" | `TYPE_TOUCH_INTERACTION_START` needs touch exploration, which the config lacks. It may never fire | Leave that code unchanged and say so in DEVICE-GAP |
| C9 | D-03 Kill "behaves exactly as today" | Exactly as today leaves a phone FSB unlocked awake and unlocked | Add one lock request inside `stopAgent` when a session is live. Everything else is unchanged |
| C10 | D-05 retain "the latest interruption" incl. `status: "locked"` | Retaining a clean `idle_timeout` would consume the agent's next real call | Retain only `status: "interrupted"` |
| C11 | D-03 relock predicate `!isInteractive \|\| isKeyguardLocked` | On a phone with no lock screen at all, "locked" can only mean "screen off". With Extend Unlock, `isDeviceLocked` may stay false | Keep the predicate. Report a no-lock phone as `device_locked` when the screen is off, and note it. An Extend Unlock failure reads `lock_not_confirmed` (device row) |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|---|---|---|
| A1 | A bound accessibility service may start the wake activity from the background on Samsung Android 17 | 4 | No wake at all; every eligible call ends in `authentication_timeout` |
| A2 | The activity's `turnScreenOn` works without the `TURN_SCREEN_ON` permission | 4 | The screen stays dark. The fallback is declaring the permission |
| A3 | `FLAG_KEEP_SCREEN_ON` on an accessibility overlay keeps the screen on, and node actions are not user activity | 5 | Sessions end as `screen_off` at the screen timeout |
| A4 | A full-screen touchable accessibility overlay does not hide the app's windows from `getWindows()` | 5 | Snapshots in Active come back empty |
| A5 | The layer receives the first `ACTION_DOWN` of a gesture-navigation edge swipe | 5 | Home or back swipes bypass `unexpected_touch` (they still leave the app, and the next call sees it) |
| A6 | `FLAG_SECURE` does not block node access to FSB's own window | 8 | Auto-Login cannot find the keypad. The fallback is a direct in-process call |
| A7 | `VERIFY_MS = 5_000` with a 100 ms poll is enough for the lock to show | 4 | Spurious `lock_not_confirmed` |
| A8 | `TYPE_TOUCH_INTERACTION_START` does not fire without touch exploration | 5 | Pause-on-touch fires on top of the layer. Mitigated by excluding it in Active |
| A9 | Views with alpha 0 still receive touches, so the quiet layer stays protective | 5 | A touch gap during grabs |

## Open Questions (RESOLVED: see CONTEXT.md "Decisions after research", open questions 1 to 3)

1. **Should an interrupted session also trip the pause latch?** Recommend no. Resume agent clears both, and only one control is shown.
2. **After a Kill with a live session, should the restart path still lock a phone the owner is now holding unlocked?** D-03 says lock first. Recommend following it, and clearing `owed` without Interrupted when no pairing remains.
3. **Does `get_text` stay a wake trigger?** See C2.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| JDK 17 | Gradle | Yes | 17.0.15 (`/usr/libexec/java_home -v 17`) | None |
| Android SDK platforms | Build | Yes | 34, 35, 36, 37.2; build-tools to 36.0.0 | None |
| Node and tsx | Server tests | Yes | Node v25.9.0 locally; the project targets 24; `node_modules` present | None |
| `timeout` | none | No (macOS) | n/a | Run without it |
| Emulator or phone | Device rows | Owner only | n/a | Log them in DEVICE-GAP.md and continue |

## Validation Architecture

**Framework:** JUnit 4.13.2, with `unitTests.isReturnDefaultValues = true`, plus `node:test` through tsx.
- Quick, Android: `cd /private/tmp/fsb-261216-j18/android && JAVA_HOME=$(/usr/libexec/java_home -v 17) ./gradlew :app:testDebugUnitTest --tests '*ProtectedSession*' --tests '*ResultWords*'`
- Quick, server: `cd /private/tmp/fsb-261216-j18/vendor/fsb/mcp && node --import tsx --test test/phone-interruption.test.ts test/phone-refusal-words.test.ts`
- Full suite: `./gradlew :app:testDebugUnitTest :app:assembleDebug`, plus `node --import tsx --test test/phone-*.test.ts`

| Plan row / req | Test | Type |
|---|---|---|
| Settings disabled | A source pin that `lockStops()` feeds :312, :1088 and :1036, and that `onRefusal` still stops on `"locked"`. The controller with the switch off never leaves Idle | unit plus source pin |
| Asleep, auth still valid | Controller with fake power (interactive after the start) and a fake keyguard that is not showing: reaches Active and replays | unit |
| Secure lock active | Fake keyguard stays locked: at 20 s, relock, verify, `authentication_timeout` with `device_locked` true | unit |
| Auto-Login on / off | Fake test-lock port: on means the helper is called and Active follows; off means no call and the deadline result | unit |
| Physical touch | `layer.touch()` leads to Relocking, verified, Interrupted(`unexpected_touch`), the held id answered and the frame not sent | unit |
| Approval required | Source pin on the `showGate` Active branch, which sets `pendingAction` to null before cancel. Controller orders the lock before any gate | unit plus pin |
| Agent disconnects | `onDisconnected` gives `connection_lost`, the record is persisted and the resend happens on `onAuthSocketOpened` | unit |
| Retry after interrupt | Every call except ping and diagnostics gets the same result until `resume()` | unit |
| Service restart | A store with `owed` gives lock, verify, Interrupted(`service_restart`). Source pin that the check comes before the bridge connect in `onServiceConnected` | unit plus pin |
| Awake and unlocked | No session. The filter passes | unit |
| Task finishes | task-status gives a verified relock, a nested `protected_session`, then Idle | unit |
| Gesture required | `beforeGesture` pin at the top of `dispatch`. Controller gives `gesture_required` | unit plus pin |
| Unverified lock | The verify poll stays false: `lock_not_confirmed`, `owed` stays set, Interrupted | unit |
| Run rotation | Same agent with a new run after 60 s gives `idle_timeout`, not `another_agent` | unit |
| Server frame | Unknown, extra or mistyped keys are dropped. Unauthenticated or replaced sockets are ignored. Retained per (device, agent), delivered once, deduped on `at`, and the old id beats AGENT_NOT_REGISTERED | node, using the `test/phone-slot.test.ts` harness at :1344 |
| Words | `ResultWordsTest` auto-scan. Server words table equal to ResultWords. `mapFSBError` shows the JSON tail | unit plus node |
| Timing | `AUTH_WAIT_MS + POST_AUTH_MS <= 29_000`, parsed against `manual.ts` | unit |

**Gaps to fill first:**
- new test files `session/ProtectedSessionControllerTest.kt`, `session/CallClassTest.kt`, `session/ProtectedSessionWiringTest.kt` (pins), `test/phone-interruption.test.ts`;
- updates to `ScreenOrientationTest`, `BackupRulesTest` and the `ShownWindowsTest:99-100` pins.

## Security Domain

| ASVS | Applies | Control |
|---|---|---|
| V2 Authentication | Yes, the device's own | The owner authenticates through Android's bouncer. FSB never types a real credential (out of scope). The test PIN is synthetic and never leaves the phone |
| V4 Access Control | Yes | The frame is accepted only on an authenticated device socket (`_handlePhoneMessage` runs only after attach). Delivery is only to the matching agentId. Resume is only from an in-app control the agent cannot reach |
| V5 Input Validation | Yes | Strict key and enum validation of `device:interruption` on the server. `(type, tool)` classification on the phone |
| V7 Logging | Yes | States and reasons only. No coordinates, digits or lock-screen text in logs, the audit log, the usage meter or recordings |
| V6 Cryptography | No new | `SecureRandom` for the test PIN only |

| Threat | STRIDE | Mitigation |
|---|---|---|
| An agent wakes and drives an unlocked phone while the owner is away | Elevation | Off by default, debug only. The layer interrupts on touch, the relock is verified, and the session is bound to one agent |
| A forged interruption from a non-device socket | Spoofing | Only an authenticated slot's current socket, with a fixed schema |
| The agent replays its way past Interrupted | Tampering | Phone-side refusal until local Resume, persisted |
| Lock-screen content in a recording | Info disclosure | `stillRefusal` LOCKED or FSB, `FLAG_SECURE`, `deviceUiVisible` |
| A crash leaves the phone unlocked | DoS / Elevation | `owed` written with `commit()` before the wake, and the restart relocks first |

## Device-gap rows for android/DEVICE-GAP.md (owner only)

1. Samsung Android 17: the wake activity turns the screen on from the background, and the swipe and PIN keyguard behave like the emulator. Covers A1 and A2.
2. Real touch on the layer, including gesture-navigation edge swipes and a touch on the badge pill: each gives `unexpected_touch`. Covers A5 and the badge order.
3. Power key during Active gives `screen_off`. The screen stays on through Active past the screen timeout. Covers A3.
4. `GLOBAL_ACTION_LOCK_SCREEN` then the verify, with Extend Unlock or a trusted watch on and off. Covers A7 and C11.
5. A snapshot during Active lists the app beneath the layer, and the screenshot shows no layer. Covers A4.
6. Auto-Login fills the `FLAG_SECURE` test lock through node actions. Covers A6.
7. Service killed mid-session (`am force-stop` is not allowed on the owner's phone; the owner toggles accessibility instead): the next start locks, then Interrupted.

## Suggested task split (3 tasks)

1. **Controller, wake, relock and layer (phone core).**
   - `session/` controller, CallClass, store, WakeActivity and TouchToLockLayer.
   - `RefTable.clear()` (keeping `next`).
   - The BridgeClient call filter, the result filter and `replay()`.
   - `beforeGesture` in `PlatformGestureSink`.
   - The service wiring: `lockStops`, `surfaceProtected`, `showGate`, the stills quiet wrapper, `stillRefusal`, `deviceUiVisible`, the screen-off receiver, `onInterrupt`, restart, and `stopAgent`'s lock request.
   - The manifest entry and the orientation-test exception.
   - Words for the phone codes.
   - JUnit for every JVM row, plus pins.
2. **Interruption frame and server.**
   - The phone's `device:interruption` send and resend, and the persisted interruption.
   - `phone/interruption.ts`.
   - The two `bridge.ts` hooks and the `errors.ts` tail.
   - UPSTREAM.md.
   - `test/phone-interruption.test.ts` plus the words-equality test.
3. **Settings, test lock screen, Auto-Login and docs.**
   - `buildConfig = true`.
   - Three `PhoneSettings` booleans and the Protected sessions block, with the PIN row.
   - TestLockActivity, TestLockPin and the AutoLogin helper.
   - Resume agent on the Overview and `HandsetState.interrupted`.
   - Backup rules.
   - DEVICE-GAP rows, and the README or panel copy.

Run tasks 1 and 2 in that order; task 3 depends on task 1's controller ports.

## Sources

**Primary (HIGH):**
- Worktree code at `1b2a18a`, cited inline. The Gradle and node baselines were run.
- `javap` on `android-36.jar` (KeyguardManager, Activity, PowerManager, AccessibilityService constants) and on `gradle-api-9.5.3.jar` (`BuildFeatures.setBuildConfig`).
- https://developer.android.com/reference/android/app/KeyguardManager: requestDismissKeyguard, isKeyguardLocked, isDeviceLocked.
- https://developer.android.com/reference/android/Manifest.permission#TURN_SCREEN_ON

**Secondary (MEDIUM):**
- The emulator experiment, `bilbao/.context/tmp/unlock-research.MrJgdbcf/Android-lock-test.txt` (Android 15, not Samsung).
- The hhy PLAN at `/private/tmp/fsb-261216-hhy` (its PhoneSettings shape and pins), and the cvu branch diff.

**Tertiary (LOW, for context only):**
- AOSP mirror commits on the TURN_SCREEN_ON behaviour: https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/5adcf3bcb42229247d153342ab81835cbfa21f16, https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/d92935f0f30bf6405b39141f324ff6797d63bfae, https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/1c82568b6c14b91ae8cadd40cb71a328583da4b6

## Metadata

- **Confidence:** in-repo wiring HIGH (read and tested); platform behaviour MEDIUM (docs plus emulator); Samsung, touch and Extend Unlock LOW until the device rows are run.
- **Valid until:** hhy and cvu land. Re-anchor line numbers after the rebase. The platform findings hold for about 30 days.
