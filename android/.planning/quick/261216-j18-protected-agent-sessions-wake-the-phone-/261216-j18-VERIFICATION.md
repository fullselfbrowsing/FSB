---
phase: quick-261216-j18
verified: 2026-12-17T01:35:47Z
status: human_needed
score: 12/12 must-haves verified in code and on the JVM/node; their on-phone halves are owner-only device checks
overrides_applied: 0
head: a7b8135
base: da2dfd0
human_verification:
  - test: "DEVICE-GAP row 1: Samsung wake over a swipe keyguard"
    expected: "get_page_snapshot with the screen off turns it on from the background, the swipe lock goes, the snapshot returns"
    why_human: "Real keyguard, real display, background activity start on Samsung Android 17"
  - test: "DEVICE-GAP row 2: secure bouncer, unlock within 20 s, then let 20 s pass"
    expected: "Call runs after the unlock; on timeout the phone locks and the agent reads status locked, authentication_timeout, device_locked true, resume_required false"
    why_human: "Android's own bouncer and isDeviceLocked on hardware"
  - test: "DEVICE-GAP row 3: call within the lock-after delay"
    expected: "Wakes with no prompt, runs, locks again at the end"
    why_human: "Platform lock-after timing"
  - test: "DEVICE-GAP row 4: real touch (incl. edge swipe and badge pill) during a session"
    expected: "Locks within about 5 s; agent reads unexpected_touch, device_locked true, resume_required true"
    why_human: "Real touch delivery to a TYPE_ACCESSIBILITY_OVERLAY window"
  - test: "DEVICE-GAP row 5: power key during a session; screen stays on past timeout with no touch"
    expected: "screen_off; FLAG_KEEP_SCREEN_ON holds the screen while the agent works"
    why_human: "Power key and screen timeout"
  - test: "DEVICE-GAP row 6: Extend Unlock / trusted watch, and a no-lock phone"
    expected: "lock_not_confirmed with device_locked false until Resume; without them device_locked true; no-lock phone reads screen-off as locked (C11)"
    why_human: "Smart Lock state is device-only"
  - test: "DEVICE-GAP row 7: snapshot and screenshots during a session"
    expected: "Snapshot lists the app under the layer, never the layer; screenshots with and without include_fsb_overlays and recording stills show no layer, no wake screen, no lock content"
    why_human: "Real window stacking and frame-commit timing of the quiet path"
  - test: "DEVICE-GAP row 8: Auto-Login on and off against the FLAG_SECURE test lock"
    expected: "On: fills by itself and the call runs, including the first wake after first save. Off: hand entry within 20 s runs; no entry ends authentication_timeout. Captures of the test lock and of Show test PIN are blank"
    why_human: "Compose accessibility nodes and FLAG_SECURE on hardware"
  - test: "DEVICE-GAP row 9: restart during a session (Accessibility off and on)"
    expected: "Phone locks before any call; agent's calls read service_restart until Resume agent"
    why_human: "Service lifecycle"
  - test: "DEVICE-GAP row 10: Kill Switch, notification Kill, volume down x3 during a session"
    expected: "Agent stops, pairing goes, FSB off in Accessibility, phone locks once"
    why_human: "Hardware keys and the kill paths"
  - test: "DEVICE-GAP row 11: approval needed during a session"
    expected: "Phone locks before any approval sheet; agent reads approval_required"
    why_human: "Activity ordering on device"
  - test: "DEVICE-GAP row 12: pause-on-touch outside a session"
    expected: "Unchanged from before this task on an awake, unlocked phone"
    why_human: "Real touch"
  - test: "DEVICE-GAP row 13: switch off, call on a locked phone"
    expected: "Agent stops, pairing removed, FSB off in Accessibility"
    why_human: "Real keyguard; the JVM pins the code path only"
  - test: "DEVICE-GAP row 14: disconnect during a session (cable pull or server stop)"
    expected: "Phone locks and keeps the interruption; every call reads connection_lost until Resume agent"
    why_human: "Real socket drop and reconnect"
  - test: "DEVICE-GAP row 15: task finishes normally"
    expected: "complete_task relocks, lock verified, result carries protected_session with device_locked true"
    why_human: "Real relock and verify"
  - test: "DEVICE-GAP row 16: agent retries after an interruption"
    expected: "Every call but ping and diagnostics gets the same interruption until Resume agent on the phone"
    why_human: "End to end with a real agent"
  - test: "DEVICE-GAP row 17: release build"
    expected: "No Protected sessions block; a call on a locked phone stops the agent as before"
    why_human: "Release build on a phone"
  - test: "DEVICE-GAP row 18: power key or 15 s screen timeout during the unlock wait"
    expected: "Wait ends, phone stays locked, authentication_timeout with resume_required false, no Resume agent shown"
    why_human: "Power key and timeout during the bouncer"
  - test: "DEVICE-GAP row 19: wake that brings back a no-go app set to Off"
    expected: "Record what happens (today FSB stops the agent and unpairs); answering no_go instead is the owner's policy call"
    why_human: "Owner policy decision plus device behaviour"
  - test: "DEVICE-GAP row 20: accessibility shortcut turns FSB off mid-session"
    expected: "Record whether the phone locks; if not, the owed lock runs on the next start and the agent reads service_restart"
    why_human: "Platform teardown order"
  - test: "DEVICE-GAP row 21: test lock armed, Auto-Login off, swipe-lock wake, no PIN typed"
    expected: "Phone unlocked with no layer for up to 20 s behind the test lock; then authentication_timeout. Record the duration"
    why_human: "Simulation boundary on hardware"
---

# Quick task 261216-j18: Protected agent sessions Verification Report

**Goal:** Protected agent sessions: wake the phone, relock on touch or finish, alert the agent, and a simulated Auto-Login, as the owner's plan (verbatim in CONTEXT.md) and the locked decisions D-01 to D-08, C1 to C11 and OQ1 to OQ3 specify.
**Verified:** 2026-12-17T01:35:47Z, worktree /private/tmp/fsb-261216-j18, branch quick-261216-j18, HEAD a7b8135, base da2dfd0 (39 commits: 8 plan/feat/docs, 31 review-fix).
**Status:** human_needed. Every must-have is in the code at HEAD, every key link is wired, and the whole build and test gate passes. All that remains is the owner-only device rows.
**Re-verification:** No. This is the first verification.

## Gate runs (all done by this verifier at HEAD)

| Check | Command | Result |
|---|---|---|
| Android unit tests and debug APK | `cd android && JAVA_HOME=$(/usr/libexec/java_home -v 17) ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` | BUILD SUCCESSFUL, exit 0. 106 suites and 1113 tests: 0 failures, 0 errors, 1 skip (the pre-existing `LanInteropTest` skip). `app-debug.apk` built at 19:26 local. |
| Server phone tests | `node --import tsx --test test/phone-*.test.ts`, each file run by itself | 13 files, 285 tests, 0 failures. interruption 20/20, slot 65/65, adapt 46/46, refusal-words 6/6, and every other file passes. Run on Node v25.9.0 locally. |
| TypeScript | `(cd vendor/fsb/mcp && npx tsc --noEmit -p .)` | exit 0 |
| Forbidden substrings | `node android/check-forbidden.mjs` | "forbidden scan clean (12 needles)" |
| Native-host boundary | `node ../scripts/verify-native-host-boundary.mjs --source` | PASS (source) |
| Repo boundary | `node scripts/check-repo-boundary.mjs` | exit 0 |
| Plan Task 2 automated verify (PLAN line 994) | run in full except the Gradle step (run above) and the stage file allowlist | exit 0 |
| Plan Task 3 automated verify (PLAN line 1214, the whole-plan gate) | same | exit 0 |
| Plan Task 1 pins (PLAN line 634) | same, also without the two Task 1-stage "untouched" clauses | exit 0 |
| gsd-sdk verify.artifacts | 12 artifacts | 12/12 pass |
| Key links | 12 patterns grepped by hand, with the YAML escapes undone (gsd-sdk double-escapes them) | 12/12 WIRED |

## Goal Achievement

### Observable Truths

| # | Truth (PLAN must_haves) | Status | Evidence |
|---|---|---|---|
| 1 | With the switch off (the default, and always in a release build), a call on a locked phone stops the agent, revokes the pairing and turns FSB off, as before | VERIFIED (code) | `lockStops() = locked() && !protectedSession.enabled` is used in both executor `locked =` lines, in `dispatchObservation` and in `stopAgent(reason)`. Against da2dfd0, the `onRefusal` lock branch is byte-identical. `stopAgent` gains only `protectedSession.stop()`, which in IDLE makes no port or ledger call. `beforeIdle` returns null before it reads anything when `enabledSetting()` is false. `PhoneSettings.read(debug = BuildConfig.DEBUG)` reads all three switches as false in a release build. Tests: `withTheSwitchOffNothingChangesAndNoCallWakes`, `withTheSwitchOffALockStillStopsTheAgentAsBefore`, `aReleaseBuildReadsEverySwitchAsOff`, `theThreeProtectedSessionSwitchesAreOffByDefault`. |
| 2 | Switch on: open_tab, navigate, switch_tab, get_page_snapshot, read_page, get_dom_snapshot, capture_screenshot or get_text on an asleep or locked phone wakes it, waits up to 20 s, clears the refs and runs the held call; a ref action answers phone_asleep and nothing stops | VERIFIED (code) | `CallClass.WAKE` covers `mcp:get-page-snapshot`, `read-page`, `get-dom` and `capture-screenshot`, plus `execute-action` with `navigate`, `open_tab`, `switch_tab`, `getText` and `capture_screenshot`. Checked against the vendored server's `read-only.ts`, `manual.ts` and `screenshots.ts` wire types. `beforeIdle` writes `owe` with commit and then `startWake`. `activate` runs finishWake, clearRefs, showLayer, then replay. REF_ACTION and OWNER answer `phone_asleep`. Tests: `anAsleepPhoneWithNoSecureLockWakesAndRunsTheHeldCall` (asserts that order), `getTextWakesAndRunsAgainstClearedRefs`, `refsAreClearedBeforeTheHeldCallRuns`, `aRefActionOnAnAsleepPhoneAnswersPhoneAsleepWithoutAStop`, `theWaitsFitInsideTheServersWait`. |
| 3 | No unlock within 20 s: lock again, verify, and answer locked / authentication_timeout / device_locked true / resume_required false | VERIFIED (code) | `step()`: `now >= arrivedAt + AUTH_WAIT_MS` calls `end(AUTHENTICATION_TIMEOUT)`, then the relock and the verify. `SessionEnd.status` is "locked" for an AUTH-kind end once the lock is verified. `aSecureLockWaitsTwentySecondsThenLocksAndSaysAuthenticationTimeout` asserts the exact payload, and that `owed` is cleared only after the verify. |
| 4 | During a session a full-screen "Agent working · Touch to lock" layer is up. A touch, a gesture, an approval, a dropped connection, another agent, a lost layer, the screen turning off or a restart locks first, then answers or alerts with interrupted and resume_required true | VERIFIED (code) | Each trigger and where it is wired: <br>- The layer: `TouchToLockLayer` is a `TYPE_ACCESSIBILITY_OVERLAY`, MATCH_PARENT, touchable, `FLAG_KEEP_SCREEN_ON`. Its pill uses `overlayAccent` #ff8c00, and `ACTION_DOWN` calls `touched`. <br>- Gesture: `dispatch` calls `if (!beforeGesture()) return false`, and the sink's only `dispatchGesture` site is behind it. <br>- Approval: `showGate` calls `approvalRequired()` before `gateVisible`. <br>- Connection: `onDisconnected` calls `connectionLost()`. <br>- Another agent: `beforeActive` compares agent and generation; no agent on a NAMED class also ends it (B-CR-01). <br>- A lost layer: the detach callback reads `protection_unavailable`, and so does `onInterrupt`. <br>- Screen off: `screenOff()` acts in ACTIVE. <br>- Restart: `recover(paired)`. <br>`startEnd` runs cancelInFlight, then hide, finish, requestLock and verify. Answers go out only in `finish()`, after the verify. Tests: `aTouchOnTheLayerLocksVerifiesAndAnswersTheHeldCall`, `aTouchWithNoCallInFlightSendsTheInterruptionFrame`, `aGestureDuringASessionLocksAsGestureRequired`, `aCallThatNeedsApprovalLocksBeforeAnyGate`, `approvalLocksBeforeAnyGate`, `aDroppedConnectionLocksKeepsTheInterruptionAndSendsItAfterReauth`, `anotherAgentEndsTheSessionAsAnotherAgent`, `aLayerThatCannotBeShownLocksAsProtectionUnavailable`, `theScreenTurningOffEndsTheSessionAsScreenOff`, `aRestartWithLockOwedLocksFirstThenWaitsForResume`. |
| 5 | While interrupted, every call but ping and diagnostics gets the same interruption until Resume agent | VERIFIED (code) | `before()` in INTERRUPTED returns `kept?.result()` for every class except PASS (`mcp:ping`, `mcp:get-diagnostics`), from any agent. `handle()` sends every agent frame through `callFilter` after the ping. Resume is called only from ControlPanel's Overview (`HandsetState.interrupted`); the notification has no resume. Tests: `everyCallButPingAndDiagnosticsGetsTheSameInterruptionUntilResume`, `theOverviewOffersResumeOnlyWhileInterrupted`. |
| 6 | complete_task, partial_task, fail_task and 60 s idle end cleanly: lock, verify, and protected_session on the task result | VERIFIED (code) | `mcp:task-status` is TASK_END. `after()` begins the end with the call's own result, and `nested()` adds `protected_session`. An unverified lock is never a success (`lock_not_confirmed`). `idleFired` ends the session as IDLE_TIMEOUT. Server: `protectedSessionTail` reads the nested form. Tests: `aTaskEndLocksVerifiesAndNestsTheSessionInTheResult`, `failTaskEndsAsTaskFailed`, `aTaskEndWhoseLockIsNotConfirmedIsNotASuccess`, `sixtySecondsWithoutACallLocksAsIdleTimeout`, `aTaskEndAnswersTheOtherCallsItEndsWithWords`, and the node test "a task end keeps its own status and nests the session". |
| 7 | An unconfirmed lock reads lock_not_confirmed, keeps owed, and holds every call until Resume | VERIFIED (code) | `SessionEnd`: `!lockVerified` gives status interrupted, `lock_error: lock_not_confirmed` and `device_locked: false`. `finish()` keeps the end but does not settle `owed` (C6). Tests: `aLockThatCannotBeConfirmedHoldsEveryCallAsLockNotConfirmed`, `aRestartWhoseLockIsNotConfirmedSaysLockNotConfirmed`. |
| 8 | An awake, unlocked phone never starts a session; pause-on-touch outside a session is unchanged | VERIFIED (code) | `beforeIdle` returns null when `!asleepOrLocked()`. The touch latch is `TYPE_TOUCH_INTERACTION_START && !protectedSession.active`. Tests: `anAwakeUnlockedPhoneNeverStartsASession`, `pauseOnTouchIsUnchangedOutsideASession`. |
| 9 | The server returns a phone's interruption on that agent's next call once, keeps only interrupted, and takes the frame only from an authenticated phone slot | VERIFIED (code) | In bridge.ts, `_handlePhoneMessage` passes the frame to `noteInterruption` only when `_slotOf(ws)` is an android slot. `_preparePhoneSend` calls `takeInterruption(deviceId, carried, frame.type)` before the unregistered check. `interruption.ts` parses strictly, keeps `interrupted` only, and gives it back once per device and agent, never on diagnostics. Node tests: phone-interruption 20/20. The phone-slot "a phone interruption" tests cover once, then pass-through; other agents and diagnostics; the old-socket agent id (B-WR-01); locked or malformed frames; and a replaced but still open socket (B-IN-03). |
| 10 | Debug build shows the Protected sessions block. With Test lock screen on, FSB's own FLAG_SECURE lock follows each wake; Auto-Login fills it by itself; with Auto-Login off nothing fills it | VERIFIED (code) | SettingsTab has `if (BuildConfig.DEBUG) ProtectedSessions(...)`, with three toggles and TestPinRow. `step()` shows the test lock after a real unlock when `armed`, and calls `autoFill()` only when `testLock.autoLogin`, retried every FILL_RETRY_MS. TestLockActivity adds FLAG_SECURE in onCreate before any content and finishes in a release build. AutoLogin uses only `ACTION_CLICK` on a TYPE_APPLICATION window of FSB's own package that holds the whole keypad. Tests: `withAutoLoginOnTheTestLockIsFilledByItselfAndTheCallRuns`, `autoLoginRetriesUntilTheKeypadIsThere`, `autoLoginFillsAgainWhenUnlockWasPressedButTheEntryDidNotPass`, `aPassFromAnEarlierSessionDoesNotSkipTheTestLock`, `withAutoLoginOffNothingFillsTheTestLock`, TestLockTest 5/5, `theProtectedSessionsBlockShowsOnlyInDebugBuilds`, `aSaveWithTheTestLockOnMakesThePinOnceAndKeepsIt`. |
| 11 | No coordinates, lock-screen content, PIN digits or secrets reach the bridge, logs, recordings, the audit log or the usage meter; nothing is recorded while waking, authenticating or relocking | VERIFIED (code) | The layer reads only `actionMasked`; the plan's verify finds no rawX, rawY, getX or getY. The only `Log` call is `onState`, which writes a state name and a reason wire name. TestLockPin is read only by TestLockActivity, TestLockScreen/AutoLogin and TestPinRow. The frame has fixed keys. `recordingBlocked` covers WAKING, AWAITING, RELOCKING, INTERRUPTED and test lock showing, and `stillRefusal` checks it after `locked()`. Tests: `nothingButStatesReachTheLog`, `theTestPinIsReadOnlyByTheLockItsFillerAndSettings`, `nothingIsRecordedWhileWakingAuthenticatingOrRelocking`. |
| 12 | The layer never appears in an agent screenshot or recording still, even with FSB's overlays asked for | VERIFIED (code) | captureSink: with overlays on and the switch on, or the layer up, it uses `layerQuietly`; otherwise `protectedSession.quietly(asked)`, which clears the layer and then the badge. The recording still also goes through `protectedSession.quietly`. Tests: `theLayerIsInNoScreenshotEvenWithOverlays`, `theSnapshotNeverListsTheLayer`, `ownScreensRefuseCapturesGesturesAndRecording`. Whether the frame-commit timing really works is device row 7. |

**Score:** 12/12 verified at the code, JVM and node level. Each truth also has an on-phone half that only the owner can run (see Human Verification).

### The owner's 12-row test table

| Row | JVM / node tests (all passing at HEAD) | Owner-only DEVICE-GAP rows |
|---|---|---|
| Settings disabled | `withTheSwitchOffNothingChangesAndNoCallWakes`, `withTheSwitchOffALockStillStopsTheAgentAsBefore`, `aReleaseBuildReadsEverySwitchAsOff`, `theProtectedSessionsBlockShowsOnlyInDebugBuilds` | 13, 17 |
| Screen asleep, auth still valid | `anAsleepPhoneWithNoSecureLockWakesAndRunsTheHeldCall`, `getTextWakesAndRunsAgainstClearedRefs`, `refsAreClearedBeforeTheHeldCallRuns` | 1, 3 |
| Secure lock active | `aSecureLockWaitsTwentySecondsThenLocksAndSaysAuthenticationTimeout`, `theOwnerUnlockingWithinTheWaitRunsTheHeldCall`, `theScreenTurningOffDuringTheUnlockWaitEndsItAsAuthenticationTimeout` | 2, 18 |
| Simulated Auto-Login enabled | `withAutoLoginOnTheTestLockIsFilledByItselfAndTheCallRuns`, `autoLoginRetriesUntilTheKeypadIsThere`, `autoLoginFillsAgainWhenUnlockWasPressedButTheEntryDidNotPass`, `aPassFromAnEarlierSessionDoesNotSkipTheTestLock`, `TestLockTest.autoLoginFillsOnlyFsbsOwnTestLockByNodeActions` | 8 |
| Simulated Auto-Login disabled | `withAutoLoginOffNothingFillsTheTestLock` | 8, 21 |
| Physical touch during automation | `aTouchOnTheLayerLocksVerifiesAndAnswersTheHeldCall`, `aTouchWithNoCallInFlightSendsTheInterruptionFrame`, `theLayerIsTouchableFullScreenAndInOverlayTokens` | 4 |
| Action requires approval | `aCallThatNeedsApprovalLocksBeforeAnyGate`, `approvalRequiredDuringASessionLocksAndReportsTrue`, `approvalLocksBeforeAnyGate` | 11 |
| Agent disconnects | `aDroppedConnectionLocksKeepsTheInterruptionAndSendsItAfterReauth`; node: phone-interruption "kept and given back" group and phone-slot "a phone interruption" group | 14 |
| Agent retries after interruption | `everyCallButPingAndDiagnosticsGetsTheSameInterruptionUntilResume`, `theOverviewOffersResumeOnlyWhileInterrupted`; node "it is given back once, then not again" | 16 |
| Service restarts mid-session | `aRestartWithLockOwedLocksFirstThenWaitsForResume`, `aRestartWithNoPairingLeftLocksAndForgetsTheSession`, `aRestartWhoseLockIsNotConfirmedSaysLockNotConfirmed`, `recoveryRunsBeforeTheFirstDial`, `onInterruptAndDestroyReachTheSession` | 9, 20 |
| Phone originally awake and unlocked | `anAwakeUnlockedPhoneNeverStartsASession`, `pauseOnTouchIsUnchangedOutsideASession` | 12 |
| Task finishes normally | `aTaskEndLocksVerifiesAndNestsTheSessionInTheResult`, `failTaskEndsAsTaskFailed`, `aTaskEndWhoseLockIsNotConfirmedIsNotASuccess`, `sixtySecondsWithoutACallLocksAsIdleTimeout`; node "a task end keeps its own status and nests the session" | 15 |

Every row maps to at least one passing test and at least one owner-only device row. ProtectedSessionControllerTest has 50 tests and 0 failures. The plan's 21 named table cases and its extras are all present.

### Required Artifacts

| Artifact | Status | Details |
|---|---|---|
| `session/ProtectedSessionController.kt` | VERIFIED | 799 lines, pure (no `android.` import, no sleep), `AUTH_WAIT_MS = 20_000L`. Used by AndroidProtectedSession. |
| `session/SessionEnd.kt` | VERIFIED | `FRAME = "device:interruption"`; fixed keys; never a success |
| `session/CallClass.kt` | VERIFIED | `enum class CallClass`; the mapping was checked against the server wire types |
| `session/ProtectedSessionStore.kt` | VERIFIED | `PREFS = "protected-session"`; commit only, no apply; excluded from backup and transfer |
| `session/AndroidProtectedSession.kt` | VERIFIED | `GLOBAL_ACTION_LOCK_SCREEN` (synchronous); SCREEN_OFF receiver; replay thread with the `wanted` guard |
| `session/TouchToLockLayer.kt` | VERIFIED | `TYPE_ACCESSIBILITY_OVERLAY`; touchable; overlay tokens (#ff8c00 accent, #000000 pill) |
| `session/WakeActivity.kt` | VERIFIED | `setShowWhenLocked`, `setTurnScreenOn`, `requestDismissKeyguard`; translucent; not exported; no wake lock |
| `session/TestLockActivity.kt` | VERIFIED | `window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)` before content; finishes in release |
| `session/AutoLogin.kt` | VERIFIED | `ACTION_CLICK` on FSB's own keypad only; no Log |
| `vendor/fsb/mcp/src/phone/interruption.ts` | VERIFIED | `export function takeInterruption`; strict parse; once-only; bounded |
| `vendor/fsb/mcp/test/phone-interruption.test.ts` | VERIFIED | 20/20 pass |
| `android/DEVICE-GAP.md` | VERIFIED | dated 261216-j18 paragraph, "Not checked:", 21 rows |

### Key Link Verification

| From | To | Status | Line at HEAD |
|---|---|---|---|
| BridgeClient.handle | callFilter | WIRED | BridgeClient.kt:154, after ping, before the own-screen check |
| BridgeClient.accept/sendResult | resultFilter | WIRED | BridgeClient.kt:255 (sendResult) and accept |
| Service bridge lazy | before/after | WIRED | PhoneAccessibilityService.kt:252-253 |
| Service | lockStops() | WIRED | PhoneAccessibilityService.kt:1293; used 2x as `locked = lockStops(),` and in dispatchObservation |
| PlatformGestureSink.dispatch | gesture_required | WIRED | PlatformGestureSink.kt:490 |
| Service.showGate | approval_required | WIRED | PhoneAccessibilityService.kt:1270, before `gateVisible = true` |
| TouchToLockLayer | unexpected_touch | WIRED | TouchToLockLayer.kt:59 to AndroidProtectedSession `touched = { interrupt(UNEXPECTED_TOUCH) }` |
| SessionEnd frame | bridge.ts noteInterruption | WIRED | bridge.ts:2608 |
| bridge.ts _preparePhoneSend | takeInterruption | WIRED | bridge.ts:2706 |
| errors.ts mapFSBError | protectedSessionTail | WIRED | errors.ts:880 |
| SettingsTab | PhoneSettings.wakeForAgent | WIRED | SettingsTab.kt:229 |
| TestLockScreen | AutoLogin.fill | WIRED | TestLockScreen.kt:37; service lazy is `AndroidProtectedSession(this, TestLockScreen(this))` |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| Overview status and Resume agent | `HandsetState.interrupted` | `onState` writes `controller.state == INTERRUPTED` under `flagLock` | Yes | FLOWING |
| TestPinRow | stored PIN | `TestLockPin.read` on IO, keyed on `(testLock, written)` | Yes | FLOWING |
| TestLockActivity keypad | PIN to compare | `TestLockPin.read`, re-read on `written` (B-IN-05) | Yes | FLOWING |
| Protected sessions toggles | `draft.phone` | `PhoneSettings.read`, saved through `withContext(Dispatchers.IO) { saving.save(context) }` | Yes | FLOWING |
| Agent result tail | fixed keys | `SessionEnd.fields()` to `protectedSessionTail` | Yes | FLOWING |

### Switch-off path (explicit check)

- `client.onRefusal` lock branch: byte-identical to da2dfd0.
- `stopAgent`: identical apart from one added line, `if (protectedSessionLazy.isInitialized()) protectedSession.stop()`. In IDLE that line moves the session to STOPPED and makes no port or ledger call. `KillSwitch.revoke(filesDir) { disableSelf() }` is unchanged.
- `lockStops()` equals `locked()` whenever the switch is off. Both executor `locked =` lines, `dispatchObservation` (`"The phone was locked."`) and `listAppWindows` therefore behave as before.
- Every other added guard reads false in IDLE: `screenUnsafe()`, `ownScreenShowing`, `recordingBlocked`, `gestureRequired()`, `approvalRequired()` and `active`. With the switch off and no layer up, the overlays-kept screenshot takes today's `null` path (A-IN-08 fix).
- One documented carry-over: a persisted INTERRUPTED state survives the switch being turned off. This can only happen after the switch was on, and it is documented in docs/phone-capabilities.md (A-IN-08).

### Project rules

| Rule | Result |
|---|---|
| No Co-Authored-By or Signed-off-by, and no git trailers, in da2dfd0..HEAD | None (`%(trailers)` empty on all 39 commits) |
| Commit subjects `(feat\|fix\|test\|docs)(quick-261216-j18):` | All 39 match |
| No emoji (diff, commit messages, task-dir .md files) | None |
| Forbidden substrings (FGS type, `QUERY_ALL_PACKAGES`, `isAccessibilityTool`) | 0 in diff; check-forbidden clean |
| bridge.ts changed lines vs da2dfd0 (`^[-+][^-+]`) | 14 (12 added, 2 removed): at the cap of 14 |
| errors.ts changed lines vs da2dfd0 | 3 (cap 4) |
| `indicator/OverlayBadge.kt`, `indicator/IndicatorTest.kt` | Unchanged (`git diff --quiet da2dfd0`) |
| No new runtime dependency | None added (build.gradle.kts adds only `buildConfig = true`) |
| No wake lock or `TURN_SCREEN_ON` in main source or manifest diff | Confirmed by the Task 2 verify clause |
| No phone, emulator or adb used by this verification | Confirmed |

### Review fixes against the plan pins

All plan pins in the Task 1, 2 and 3 automated verifies still hold at HEAD: `lockStops`, the 2x `locked = lockStops(),`, the `onRefusal` lock line, `ScreenshotGrab.grab(this, if (overlays) layerOnly else quiet, ...)`, the touch-latch guard, `beforeGesture`, `TestLockScreen(this)`, the release-build gate, the backup excludes and the README/docs/DEVICE-GAP greps. One stage check no longer holds: the cumulative file allowlist. The review fixes changed three files outside it:

- `android/.../act/HeldStart.kt` (A-IN-03, A-IN-04). This is additive: `LONG_SERVER_WAIT_MS`, `serverWaitMs` and `lateToRun`. `late`, `cutoffMs` and `budgetMs` are unchanged.
- `vendor/fsb/mcp/src/phone/adapt.ts` (B-CR-01). It is FSB's own file under `src/phone/`, which D-08 allows. It is recorded in UPSTREAM.md.
- `vendor/fsb/mcp/test/phone-adapt.test.ts`, the test for that change.

This is an INFO item, not a gap. All three changes are inside D-08's boundary, and none of them weakens a pin.

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|---|---|---|---|
| (all added lines da2dfd0..HEAD) | TBD / FIXME / XXX / TODO / HACK / placeholder | none found | No debt markers |
| `session/ProtectedSessionController.kt` `TestLockPort.OFF` | no-op object | Info | A null-object default; production uses `TestLockScreen(this)` |

### Warnings (non-blocking, need an owner decision or note)

1. **A-IN-09 was left unfixed, on purpose.** With the switch on, `VaultController.begin` and `CapabilityController.action` still pass the raw `locked()` to `SafetySupervisor.decide`. A lock that lands between the vault's own `live()` check (`!locked()`) and `decide`, on the same main-thread pass, would self-disable FSB and stop the agent. That is narrower than D-02's "never takes the lock-stop path, for any call". In practice the gap is microseconds wide: at call entry, a locked phone is answered `phone_asleep`, and inside a session these calls are OWNER-class, so they end the session as `approval_required` before they reach the controllers. The fixer recorded the reason in REVIEW-FIX-A.
2. **A-IN-10 is policy, documented only.** A wake that brings back a no-go app set to Off stops the agent and unpairs. This is existing no-go policy, and DEVICE-GAP row 19 asks the owner to decide.

### Info

- SUMMARY.md is stale against the review fixes. It says 17 device rows (there are now 21), it gives the pre-fix test counts (the controller suite now has 50 tests, the gate 1113), and Task 2 deviation 6 still says `close()` "locks once". REVIEW-FIX-A IN-13 asked the orchestrator to reword that as "locks once while the service connection lives; otherwise the next start locks it". The code and DEVICE-GAP row 20 are right; only the SUMMARY prose is out of date.
- bridge.ts sits exactly at its 14-line cap. The three stale doc comments are listed in UPSTREAM.md (B-IN-02).
- The server can still hand the agent its kept copy once after Resume agent. With the test lock armed and Auto-Login off, the phone can be unlocked with no layer for up to 20 s. Both are documented, in docs/phone-capabilities.md and DEVICE-GAP rows 14 and 21.
- The server tests ran on Node v25.9.0 locally. The project targets Node 24.

## Human Verification Required

These are the DEVICE-GAP.md rows 1 to 21 under quick task 261216-j18, which only the owner runs, on a phone the owner chooses, after installing a debug APK built from this source. They are listed in the frontmatter, and the main ones are:

1. **Samsung Android 17 wake (rows 1, 3).** Test: `get_page_snapshot` with the screen off, first over a swipe keyguard, then within the lock-after delay. Expected: the screen turns on from the background service, the lock goes, and the snapshot returns. Why human: this needs a real keyguard and the platform's background-start rules.
2. **Secure bouncer and the 20 s timeout (rows 2, 18).** Expected: unlocking within 20 s runs the call. Otherwise the phone locks and the agent reads `locked` / `authentication_timeout` with `resume_required: false`.
3. **Real touch, power key, gesture-nav edge swipe (rows 4, 5).** Expected: `unexpected_touch` or `screen_off`, a lock within about 5 s, and Resume agent shown on the Overview.
4. **The layer is absent from snapshots, screenshots with and without overlays, and recording stills (row 7).**
5. **Auto-Login on and off on the FLAG_SECURE test lock, and blank captures (rows 8, 21).**
6. **Restart, Kill, disconnect, approval, task end and retry, end to end (rows 9, 10, 11, 14, 15, 16, 20).**
7. **Extend Unlock or a trusted watch reads `lock_not_confirmed` (row 6).**
8. **Switch off and release build: a locked phone still stops the agent and unpairs (rows 13, 17).** Pause-on-touch outside a session is unchanged (row 12).
9. **The no-go app wake policy (row 19).** The owner decides.

## Gaps Summary

None. All 12 must-haves, 12 artifacts and 12 key links check out in the code at HEAD. Each row of the owner's 12-row table maps to passing JVM or node tests and to owner-only DEVICE-GAP rows. The full Gradle gate (1113 tests), the 285 server tests, tsc, the forbidden scan and both boundary checks pass. No review fix broke a plan pin. The switch-off path is unchanged apart from a documented carry-over that only follows use of the switch. The project rules hold, with bridge.ts at 14 of 14 lines and errors.ts at 3 of 4, and OverlayBadge.kt and IndicatorTest.kt untouched. The status is `human_needed` only because the device-level halves (a real keyguard, touch, power key, Samsung Android 17, Auto-Login on hardware) are owner-only by D-08 and the project's device-check rule.

---

_Verified: 2026-12-17T01:35:47Z_
_Verifier: Claude (gsd-verifier)_
