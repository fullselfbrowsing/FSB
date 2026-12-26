---
phase: 03-nearby-phone
verified: 2026-12-02T05:29:50Z
status: passed
score: 12/12 must-haves verified
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 6/12
  gaps_closed:
    - "A scanned QR opens the loopback socket and inbound frames are handled."
    - "An allowed mcp:execute-action is performed by ActionExecutor on the installed PlatformGestureSink."
    - "Password nodes are masked in recorder writes, and a ref miss returns refStale with no gesture."
    - "The phone sends mcp:ping every 25 seconds and reconnects from 2 seconds to 30 seconds without replaying the last gesture."
    - "A user touch cancels the in-flight gesture on the latch the supervisor reads, and that latch does not auto-resume."
    - "A human Allow approves the pending action once. A confirmed argument still cannot approve."
  gaps_remaining: []
  regressions: []
---

# Phase 3: Nearby phone Verification Report

**Phase Goal:** A coding agent completes a cross-app task on a nearby phone over stdio, the consent screen and on-device rails ship with that release, and run_task, stop_task, and get_task_status stay hidden.
**Verified:** 2026-12-02T05:29:50Z
**Status:** passed
**Re-verification:** Yes — after the wiring fix. Previous status was gaps_found, 6/12.

ROADMAP marks this phase `mode: mvp`, but the roadmap goal is not a user story. The plans restate it as: "As a coding-agent user, I want to complete a cross-app task on a nearby phone over stdio, so that the consent screen and on-device rails ship with that release and run_task, stop_task, and get_task_status stay hidden." Verification used that outcome. It did not stop for a `/gsd mvp-phase` rewrite, because the spawn contract was to re-verify this goal against the current code.

`android/DEVICE-GAP.md` says `status: not-run` and "The demo was not run." That logged gap is not a failure. The installed path that the previous report found missing now dials, reads frames, and gestures.

## User Flow Coverage

User story: As a coding-agent user, I want to complete a cross-app task on a nearby phone over stdio, so that the consent screen and on-device rails ship with that release and run_task, stop_task, and get_task_status stay hidden.

| Step | Expected | Evidence | Status |
|------|----------|----------|--------|
| Open the phone app | Launcher shows a consent screen naming what will run, the task, allowed packages, duration, and the restricted-settings tap | `ConsentActivity` is the MAIN/LAUNCHER activity. `ConsentCopy` has those five strings and does not say ADB skips Restricted Settings. | ✓ |
| Pair a nearby phone | `install --phone` prints a 60-second single-use QR; the phone dials `ws://127.0.0.1:7225` and reads frames | `PairScanActivity.accept` calls `beginPair` or `PendingPair.save`. `beginPair` calls `bridge.openPair`. `OkHttpDeviceSocket.onMessage` calls `accept`. | ✓ |
| Drive launcher, then a messaging app, then calendar | Agent tool calls become gestures on the phone | Allowed `mcp:execute-action` calls `actionHandler`, which is `executor.execute` on `PlatformGestureSink`. The device sequence itself was not run. | ✓ |
| Outcome | Rails ship with that release, and `run_task`, `stop_task`, and `get_task_status` stay hidden | Hidden-tool filter is real. Confirmation, pause, mask, and ref-miss sit on the path a gesture takes. | ✓ |

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Manifest and service XML do not contain `isAccessibilityTool`, and the build scan fails if that string, `QUERY_ALL_PACKAGES`, SMS permissions, notification-listener, device-admin, `dataSync`, `android:process`, or `FLAG_REQUEST_FILTER_KEY_EVENTS` appears. | ✓ VERIFIED | Neither XML contains the tool attribute. `android/check-forbidden.mjs` builds those nine needles by concatenation and scans `android/app/src/main`. `testDebugUnitTest` depends on `checkForbidden`. Rerun printed `forbidden scan clean (9 needles)`. |
| 2 | Password nodes are masked in the first snapshot, in DOM JSON, and in anything the recorder writes, and a ref miss returns `refStale` and performs no gesture. | ✓ VERIFIED | `Projector.project` and `DomProjector.project` call `PasswordMask.maskNode`. `ProjectorTest` passed: the snapshot does not contain `s3cret-views` or `482913`. `SessionRecorder.record` redacts through `PasswordMask` and does not append `messageBody`. `ActionExecutor.execute` returns `refStale` before `sink.arm` for ref-keyed verbs. The service routes allowed frames to that executor. |
| 3 | There is no confirmed parameter; while a gate is open, click, click_at, press_enter, press_key, navigate, global actions, and IME commits perform nothing, and confirmation UI is absent from the snapshot. | ✓ VERIFIED | `SafetySupervisor.decide` reads `params["confirmed"]` and does not use it. `exposesConfirmedParameter()` is false. An open gate returns `confirmation_pending` before `sink()`. `WindowFilter` drops `com.fullselfbrowsing.phone` and `TYPE_ACCESSIBILITY_OVERLAY`. `SafetySupervisorTest.openGateFreezesMutationsAndIgnoresConfirmed` passed with sink count 0. |
| 4 | `install --phone` uses ADB and an explicit serial, prints a single-use QR that expires in 60 seconds, does not log the payload, and does not claim ADB skips Restricted Settings. Product accent is `#ff6b35` and overlay accent is `#ff8c00`, and they are not swapped. | ✓ VERIFIED | `install-phone.test.ts` passed, including token redaction and the Restricted Settings sentence. `FsbTokens.productAccent` is `ff6b35`. `OverlayBadge` uses `overlayAccent` `ff8c00` and acting `ff6600`. No `ff6b35` under `indicator/`. |
| 5 | JVM tests for grammar, hash, envelope, tool classification, and the safety rules pass without a device; a missing device is logged; `run_task`, `stop_task`, and `get_task_status` are not advertised and not faked. | ✓ VERIFIED | `JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew :app:testDebugUnitTest --rerun-tasks --offline`: BUILD SUCCESSFUL, 37 tests, 0 failures. `android/DEVICE-GAP.md` says `status: not-run`. `phone-surface.test.ts` passed: those three names are in `LATER_PHONE_TOOLS` and are not registered when `createRuntime({ phone: true })`. |
| 6 | A coding agent can complete launcher, then a messaging app, then calendar over stdio when a device is present. A missing device is excused only by `android/DEVICE-GAP.md` saying the sequence was not run. | ✓ VERIFIED | The file says the demo was not run. That is not the failure it was last time. The installed path now stores a scanned token, opens `ws://127.0.0.1:7225`, reads inbound frames, and dispatches an allowed hub verb to the service sink. The hub `sendAndWait` targets the sole authenticated device when no extension is connected. |
| 7 | A scanned QR opens the loopback envelope socket, and inbound frames are handled. | ✓ VERIFIED | `PairScanActivity.accept` calls `PhoneAccessibilityService.beginPair` or `PendingPair.save`. `beginPair` consumes the token and calls `bridge.openPair`. `OkHttpDeviceSocket.onMessage` forwards to `BridgeClient.accept`, which handles `device:paired` and otherwise calls `handle`. |
| 8 | An allowed `mcp:execute-action` is performed by `ActionExecutor` on the installed `PlatformGestureSink`. | ✓ VERIFIED | The service sets `actionHandler` to `dispatchAction`, which calls `executor.execute`. The executor is constructed with `gestureSink`, which is `platformSink`. `onServiceConnected` sets `platformSink.performOn` to `liveTree.perform`. `click` calls `ACTION_CLICK`. `setText` calls `ACTION_SET_TEXT`. `launch` calls `getLaunchIntentForPackage`. `key` returns false instead of a success with no key. |
| 9 | The phone sends `mcp:ping` every 25 seconds and reconnects from 2 seconds to 30 seconds without replaying the last gesture. | ✓ VERIFIED | `startPing` sends `{type: mcp:ping}` on `PING_MS` (25000). `scheduleReconnect` uses `backoffMs` 2000 through 30000, calls `reconnectPlan()` which clears `lastActionId`, then `openAuth` only. It does not resend an action frame. |
| 10 | A user touch cancels the in-flight gesture on the latch the supervisor reads, and that latch does not auto-resume. | ✓ VERIFIED | The service passes its `pauseLatch` into `SafetySupervisor` and into `PhoneEventWiring`. A touch calls `sink.cancelInFlight()` and `latch.trip()`. `cancelInFlight` bumps `generation` and clears the handler. `decide` refuses mutating tools while `latch.paused`. `clearFromResumeControl` has no caller. |
| 11 | A human can open the launcher and read consent that names what will run, the task, allowed packages, duration, and the restricted-settings tap. | ✓ VERIFIED | `AndroidManifest.xml` exports `ConsentActivity` as MAIN/LAUNCHER. `ConsentCopy` contains those sentences. Copy does not say ADB skips Restricted Settings. |
| 12 | The overlay badge uses overlay accent `#ff8c00`, acting `#ff6600`, and is a `View` in `TYPE_ACCESSIBILITY_OVERLAY`, not Compose-in-a-window and not `#ff6b35`. | ✓ VERIFIED | `OverlayBadge` is a `TextView` added with `TYPE_ACCESSIBILITY_OVERLAY`. `accentHex()` returns `FsbTokens.overlayAccent`. `currentHex()` returns `ff6600` while acting. `AgentNotifier.startBound()` is called from `onServiceConnected`. |

**Score:** 12/12 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | ----------- | ------ | ------- |
| `android/app/src/main/AndroidManifest.xml` | App id, service, MAIN/LAUNCHER queries, `connectedDevice` | ✓ VERIFIED | `com.fullselfbrowsing.phone`, queries for MAIN/LAUNCHER, foreground type `connectedDevice`. No tool attribute. |
| `android/app/src/main/res/xml/accessibility_service_config.xml` | Window content, gestures, screenshot, interactive windows, view ids | ✓ VERIFIED | Those flags are set. `flagRequestFilterKeyEvents` is absent. IME flag is set in code only when `SDK_INT >= 33`. |
| `android/check-forbidden.mjs` | Scan that fails the build | ✓ VERIFIED | Wired from `app/build.gradle.kts` into `check` and `testDebugUnitTest`. Clean on rerun. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt` | Consent screen | ✓ VERIFIED | Launcher activity, reads `FsbTokens`, `dynamicColor` is false. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/shell/FsbTokens.kt` | Product and overlay palettes | ✓ VERIFIED | `ff6b35` and `ff8c00` are different constants. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt` | Gate in front of mutations; no confirmed approval | ✓ VERIFIED | `consumeApproval` runs before a new gate open. `confirmed` is ignored. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt` | One-shot human approval | ✓ VERIFIED | `resolve(true)` stores `approvedTool`. `resolve(false)`, `back()`, and the 60-second timeout do not. `ConfirmationActivity` calls `ConfirmationGate.process`. The service uses that same instance. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt` | Loopback envelope client that hands actions to the executor | ✓ VERIFIED | `onMessage` is implemented. Allow calls `actionHandler`. The service sets that handler. `not-ready` remains only when the handler is absent. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt` | Hub-verb dispatch after Allow | ✓ VERIFIED | Constructed by the service, not only by tests. Ref check, decide, settled wait, and sink dispatch are on `execute`. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt` | Installed performAction / dispatchGesture sink | ✓ VERIFIED | Service constructs it and sets `performOn` / `boundsOf`. Click, text, scroll, launch, home, and key send platform actions. Caps stay 20 strokes and 60 seconds. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt` | Reads, DOM, screenshot, recorder close | ✓ VERIFIED | Service constructs it. `captureSink` is `ScreenshotGrab.grab`. `mcp:task-status` calls `recorder.close`. |
| `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt` | Grammar, mask, datamark | ✓ VERIFIED | Service snapshot helper calls `projector.project` with the foreground package, not the service package. |
| `vendor/fsb/mcp/src/phone/install-phone.ts` | adb install, reverse, terminal QR | ✓ VERIFIED | Fake-adb test passed. |
| `vendor/fsb/mcp/src/phone/tool-surface.ts` | Hide `run_task` and the ten absent tools | ✓ VERIFIED | `isPhoneAdvertised` is what `runtime.ts` uses. Node test confirmed `run_task` is unregistered. |
| `android/DEVICE-GAP.md` | Logged not-run cross-app sequence | ✓ VERIFIED | Says the demo was not run. Does not claim the task ran. |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `ConsentActivity.kt` | `FsbTokens.kt` | Compose theme, `dynamicColor` false | WIRED | `FsbProductTheme` checks `!FsbTokens.dynamicColor` and uses `productAccent`. |
| `AndroidManifest.xml` | `accessibility_service_config.xml` | service meta-data | WIRED | `android:resource="@xml/accessibility_service_config"`. |
| `check-forbidden.mjs` | `android/app/src/main` | Gradle `checkForbidden` | WIRED | Rerun executed the scan before unit tests. |
| `PairScanActivity.kt` | `BridgeClient.openPair` | accepted QR | WIRED | Active service calls `beginPair`. Otherwise `PendingPair.save`, and `onServiceConnected` takes it. |
| `OkHttpDeviceSocket` | `BridgeClient.handle` | `onMessage` | WIRED | `events.onMessage` is `accept`. `device:paired` stores the secret and opens auth. Other frames call `handle`. |
| `PhoneAccessibilityService.kt` | `ActionExecutor.kt` | `actionHandler` | WIRED | Lazy bridge init sets `actionHandler` to `dispatchAction`, which calls `executor.execute`. |
| `PhoneAccessibilityService.kt` | `PlatformGestureSink.kt` | field plus `performOn` | WIRED | `onServiceConnected` points `performOn` at `liveTree.perform` before `beginPair`. |
| `PhoneAccessibilityService.kt` | `PauseLatch` | `TYPE_TOUCH_INTERACTION_START` | WIRED | Event, supervisor, and sink share the service latch. |
| `ConfirmationActivity.kt` | `ActionExecutor.execute` | `ConfirmationGate.process.resolve(true)` | WIRED | Service `onResolved` runs the pending frame only when approved. `consumeApproval` is one-shot. |
| `ActionExecutor.kt` | `SafetySupervisor.kt` | `decide` before sink | WIRED | Refuse returns before `dispatch`. Allow is the gesture path. |
| `index.ts` | `install-phone.ts` | `install --phone` returns before the Chrome host installer | WIRED | Regression: fake-adb test passed. |
| `runtime.ts` | `tool-surface.ts` | `server.tool` wrapper when `phone: true` | WIRED | `stdio --phone` passes `flags.phone`. Node test confirmed `run_task` is unregistered. |
| `ScreenshotPolicy.kt` | `Perception.capture` | `decide` then `captureSink` | WIRED | Service sets `captureSink` to `ScreenshotGrab.grab`. Secure, password, and no-go windows return `capture_refused`. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `Projector` | snapshot markdown | `PasswordMask` then `DataMark.wrap` | Yes, when `project()` is called | ✓ FLOWING |
| Service `projectSnapshot` | `url`, `packageName` | `foregroundInfo()` from the active window root | Yes — package, label, and activity come from the foreground window, with the service package only as an empty-window fallback | ✓ FLOWING |
| `SessionRecorder` | `logSink` | `PasswordMask.redactForLog` and messaging-package drop | Yes — fixture literals are not the filter. Message bodies are not appended. | ✓ FLOWING |
| `BridgeClient.handle` | action result | `actionHandler` after `SafetySupervisor.Allow` | Yes — the service handler returns the executor result. `not-ready` is the unset-handler fallback. | ✓ FLOWING |
| `install --phone` | QR payload | `issuePairingToken` | Yes — 32-byte token, 60-second `exp`, dial `ws://127.0.0.1:7225` | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Forbidden-flag scan | `node android/check-forbidden.mjs` | `forbidden scan clean (9 needles)` | ✓ PASS |
| Phone tool advertisement | `node --import tsx --test vendor/fsb/mcp/test/phone-surface.test.ts` | 3 passing, including `run_task` absent | ✓ PASS |
| `install --phone` fake adb | `node --import tsx --test vendor/fsb/mcp/test/install-phone.test.ts` | 4 passing, including token redaction | ✓ PASS |
| JPEG store | `node --import tsx --test vendor/fsb/mcp/test/screenshot-jpeg.test.ts` | 1 passing | ✓ PASS |
| Phone `back` tool | `node --import tsx --test vendor/fsb/mcp/test/back-tool.test.ts` | 2 passing | ✓ PASS |
| JVM unit tests | `JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew :app:testDebugUnitTest --rerun-tasks --offline` | BUILD SUCCESSFUL, 37 tests, 0 failures, 0 errors | ✓ PASS |

The green JVM tests still inject spies for gestures. They are evidence for grammar, mask, gate, ref miss, and handler routing. They are not evidence that a Pixel completed launcher, messaging, and calendar. That absence is the logged device gap, not a code failure.

### Probe Execution

No phase plan or summary declares a `probe-*.sh`. Step 7c skipped.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ---------- | ----------- | ------ | -------- |
| TS-NOT-TOOL | 03-01, 03-09 | Manifest and service XML do not declare `isAccessibilityTool`. CI fails if it appears. | ✓ SATISFIED | Absent from both XML files. Scan is on the unit-test task. |
| TS-VISIBILITY | 03-01 | Launchable apps from `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>`. No `QUERY_ALL_PACKAGES`. | ✓ SATISFIED | `<queries>` is present. `onServiceConnected` calls `catalog.refresh`, which queries MAIN/LAUNCHER. `list_tabs` reads that catalog. |
| TS-CONSENT | 03-01 | Consent names what will run, the task, allowed packages, and duration. | ✓ SATISFIED | `ConsentCopy` has those fields. Remote-agent naming stays in Phase 4. |
| RD-DESIGN | 03-01 | Product `#ff6b35`, overlay `#ff8c00`, not swapped, no Material You. | ✓ SATISFIED | Token object and the Phase 3 surfaces use the matching accent. `dynamicColor` is false. |
| TS-INDICATOR | 03-02 | Persistent notification, overlay badge while bound, distinct acting state, overlay palette. | ✓ SATISFIED | `onServiceConnected` calls `AgentNotifier.startBound()`. Acting color is `ff6600`. |
| TS-KILL | 03-02 | Volume chord and notification action unbind and revoke the session token. | ✓ SATISFIED | Both call `stopAgent()` → `KillSwitch.revoke`, then `disableSelf()`. |
| TS-GATES | 03-03 | On-phone prompt for sends and the other gated effects. No model `confirmed` argument. Open gate performs nothing. Human Allow approves once. | ✓ SATISFIED | `confirmed` is ignored. `resolve(true)` stores one approval. `SafetySupervisorTest.humanAllowApprovesThePendingToolOnce` passed. The service runs that pending frame after the button. |
| TS-OTP | 03-03 | Agent never reads or fills an OTP. No SMS, notification listener, or clipboard tool. | ✓ SATISFIED | Those permissions are absent. `PasswordMask` masks otp / one-time / verification-code text. Fill returns `otp_refused` when the node is passed. The live context provider passes the node. |
| TS-NOGO | 03-03 | Banking, payments, authenticators, SMS, email, password managers, health, children's apps, Settings grant pages, and the package installer are refused at execution time. | ✓ SATISFIED | `NoGoList` has the packages. Live `contextProvider` and `environment` pass `packageName`. A no-go foreground calls `stopAgent()`. |
| TS-SELF-DISABLE | 03-03 | Unbind on Advanced Protection, lock, no-go foreground, lost pairing, or the classifier hook. API 36+ fails closed. | ✓ SATISFIED | Connect-time Advanced Protection probe is fail-closed. Lock and pairing loss are read from `KeyguardManager` and `bridge.dropped` on the live frame. |
| TS-PAUSE | 03-03, 03-06 | User touch cancels the in-flight gesture and does not auto-resume. | ✓ SATISFIED | Same latch. `cancelInFlight` invalidates the dispatched generation. Nothing calls `clearFromResumeControl`. |
| TS-DATAMARK | 03-03, 03-05 | Tree-derived strings use `<<untrusted-content>>`, not HTML entities. | ✓ SATISFIED | `DataMark` uses those characters. `Projector.project` wraps the snapshot. |
| TS-PASSWORD-MASK | 03-03, 03-05, 03-08 | Masked in the first snapshot, DOM JSON, logs, and recorder writes. | ✓ SATISFIED | Snapshot and DOM projectors mask password and OTP nodes. Recorder writes go through `PasswordMask`. Executor log appends the tool name, not node text. |
| TS-REFS | 03-05, 03-06 | Per-session hash, `uniqueId` wins, miss is `refStale` and no gesture. | ✓ SATISFIED | `RefTable.resolve` returns `refStale`. The installed executor returns before `dispatch` for ref-keyed verbs. |
| TS-GRAMMAR | 03-05 | App header, region order, one Keyboard line, `eN` refs, 12000 / 80 defaults. | ✓ SATISFIED | `Projector` and `ProjectorTest` cover this. |
| TS-DISPATCH-FIELDS | 03-05 | `{success, tool, snapshot, elementCount, url, tabId}` with `app://package/activity`. | ✓ SATISFIED | `projectSnapshot` returns those fields from `foregroundInfo()`, not the service package. |
| TS-ENVELOPE | 03-04 | `{id, type, payload}`, pair, auth, snapshot, read, result, and `mcp:ping`. Not MCP. | ✓ SATISFIED | The live socket sends pair, auth, ping, and `mcp:result`, and reads inbound frames. |
| TS-QR | 03-04, 03-09 | Single-use 60-second QR. Binding lasts 60 days, or until revoke, wipe, or cache clear. | ✓ SATISFIED | Server token TTL is 60 seconds. `consumePairingToken` mints a 60-day secret. The phone stores `expiresAt` and `reconnectAuth` rejects an expired secret. |
| TS-PING | 03-04 | `mcp:ping` every 25 seconds. Reconnect 2s to 30s. No replay. | ✓ SATISFIED | Envelope ping and backoff are on the socket listener, not unused helpers. |
| TS-SERVICE | 03-01, 03-06 | Kotlin AccessibilityService, min SDK 30, named flags, never the tool attribute. `type` tries `ACTION_SET_TEXT`, then InputConnection on API 33+. API 30–32 failure is `ime_unavailable`. | ✓ SATISFIED | Installed sink implements `ACTION_SET_TEXT`. Executor returns `ime_unavailable` below API 33 when that fails. |
| TS-VERIFY | 03-06 | `hadEffect` and `change_report` from a pre/post diff. Settled is 500 ms max and 100 ms quiet. | ✓ SATISFIED | Service passes `RealSettle`. `SettledWait` uses 500 and 100. |
| TS-STUCK | 03-06 | Same hash three times stops. Five force-stops. No reflective retry. | ✓ SATISFIED | `StuckWatch.note` is called from the installed executor before dispatch. |
| TS-SCREENSHOT | 03-08 | Fallback only for the four named cases. JPEG, about 720 px. Secure window is a typed error. No-go packages are not screenshotted. | ✓ SATISFIED | `ScreenshotGrab` scales to 720 and compresses JPEG. Secure, password, and no-go checks return `capture_refused` before `takeScreenshot`. |
| TS-RECORDER | 03-08 | `complete_task`, `partial_task`, and `fail_task` close a session. Messaging bodies are not retained. | ✓ SATISFIED | `mcp:task-status` reaches `SessionRecorder.close`. Messaging packages write only the package line. |
| TS-NORETAIN | 03-08 | Recorder and logs do not retain messaging-app message bodies. | ✓ SATISFIED | `messageBody` is never appended. A messaging package returns before the summary is written. |
| TS-NEARBY | 03-09 | `adb install`, `adb reverse`, QR pairing, and the cross-app task over stdio, or a logged gap. | ✓ SATISFIED | Install and reverse are implemented. Pairing finishes in code. The logged gap excuses the missing device. |
| TOOL-D01 through TOOL-D17, TOOL-D19 through TOOL-D21, TOOL-D23 through TOOL-D25 | 03-06, 03-07, 03-08 | Direct, read, and recorder tools. | ✓ SATISFIED | Hub verbs are in `ActionExecutor` and `Perception`. The service calls both. The installed sink performs the platform actions. |
| TOOL-D33, TOOL-D34 | 03-08 | Visual-session tools remain `TOOL_REMOVED`, not a new success. | ✓ SATISFIED | `Perception` returns `TOOL_REMOVED` for those frame types. |
| TOOL-A01 through TOOL-A15 | 03-07, 03-08 | Coordinate, scroll, app-switch, DOM, and screenshot tools. | ✓ SATISFIED | `stroke`, `drag`, `launch`, and `home` are implemented on the installed sink. Screenshot grab is wired. |
| TOOL-H01 through TOOL-H10 | 03-08 | hover through refresh are absent, not fake successes. | ✓ SATISFIED | Listed in `HIDDEN_PHONE_TOOLS`. `runtime.ts` does not register them when `phone: true`. Node test passed. |
| TOOL-A16, TOOL-A17, TOOL-A18 | not a Phase 3 close | `run_task`, `stop_task`, `get_task_status` stay hidden until Phase 4. | ✓ SATISFIED | In `LATER_PHONE_TOOLS` and `SafetySupervisor.ABSENT_TOOLS`. Not registered on the phone runtime. A phone frame for them returns `TOOL_ABSENT`. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt` | 48 | `DomProjector.project` is called without the service `TypedSecrets` | ℹ️ Info | Password-flagged and OTP-regex nodes are still masked. A typed secret in a non-password node can reappear in DOM JSON. It does not put `s3cret-views` or `482913` into a password or OTP snapshot. |
| `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt` | 60 | `confirmed:true` click is asserted unsuccessful while `actionHandler` is unset | ℹ️ Info | That assertion passes because the handler is null, not because of the confirmed field. `SafetySupervisorTest` is the test that actually ignores `confirmed`. |
| `android/app/build.gradle.kts` | 10 | `compileSdk = 37` while plan 01 said 36 | ℹ️ Info | `targetSdk` is still 36. Not a roadmap success criterion. |

No `TBD`, `FIXME`, or `XXX` in `android/app/src/main`.

### Disconfirmation

These were checked after the passing pass. They do not reopen the phase.

1. Partial requirement: `get_dom_snapshot` does not receive the typed-secret set. Password nodes and OTP-labeled nodes are still masked. The fixture strings are not returned.
2. Misleading test: `BridgeClientTest` does not prove that `confirmed` cannot approve. `SafetySupervisor.decide` does, and its test passed with a sink count of 0.
3. Untested error path: `scheduleReconnect` is not invoked by a unit test. The source calls `reconnectPlan()`, clears `lastActionId`, and sends `device:auth` only.

### Human Verification Required

None for this status. The cross-app sequence was not run. `android/DEVICE-GAP.md` already records that, and the spawn contract says that logged gap is not a failure.

### Gaps Summary

No gaps remain from the previous report.

The previous failure was the installed path. A scanned QR logged acceptance and returned. The socket had no `onMessage`. An allowed action returned `not-ready`. `ActionExecutor` existed only in tests. The sink methods were empty. The recorder dropped two fixture strings. Touch-pause tripped a different latch. Human Allow cleared the gate and did not approve. `mcp:ping` was only an OkHttp protocol ping.

Those are closed in the current source. `PairScanActivity` calls `beginPair`. The socket reads frames. Allow calls the executor. The service sink clicks, types, scrolls, and launches. `PasswordMask` covers snapshot, DOM, and recorder writes. The supervisor and the touch event share one latch. `resolve(true)` is a one-shot approval, and a `confirmed` argument does not set it. The phone sends an `mcp:ping` envelope and reconnects without resending the last action.

The hard checks hold. `isAccessibilityTool` is not declared. A `confirmed` argument cannot approve a gate. The password and OTP fixtures are not returned by the projector. `run_task` is not advertised.

The missing-device log is not a gap. Phase 4 moves this nearby path to Fly. It does not have to wire the executor again.

---

_Verified: 2026-12-02T05:29:50Z_
_Verifier: the agent (gsd-verifier)_
