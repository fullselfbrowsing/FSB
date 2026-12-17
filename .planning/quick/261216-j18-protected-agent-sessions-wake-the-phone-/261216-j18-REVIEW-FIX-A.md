---
phase: quick-261216-j18
slice: A
pass: 1 of 2
fixed_at: 2026-12-17T01:09:27Z
review_path: .planning/quick/261216-j18-protected-agent-sessions-wake-the-phone-/261216-j18-REVIEW-A.md
cross_slice: 261216-j18-REVIEW-B.md CR-01 only
iteration: 1
base: a50549f
head: aae7245
findings_in_scope: 19
fixed: 18
skipped: 1
status: partial
---

# Quick 261216-j18: Code Review Fix Report, pass 1 (REVIEW-A plus REVIEW-B CR-01)

**Fixed at:** 2026-12-17T01:09:27Z
**Source review:** 261216-j18-REVIEW-A.md (all findings) and 261216-j18-REVIEW-B.md (CR-01 only)
**Iteration:** 1
**Worktree:** /private/tmp/fsb-261216-j18, branch quick-261216-j18, a50549f..aae7245 (17 commits)

**Summary:**
- Findings in scope: 19. That is B-CR-01, A-WR-01 to A-WR-05, and A-IN-01 to A-IN-13.
- Fixed: 18.
  - 16 are fixed in code or tests.
  - IN-10 and IN-13 are recorded as device rows only, which is the fix the review asked for. The code is unchanged.
- Not fixed: 1 (IN-09). The reason is below.
- REVIEW-B items other than CR-01 are left to pass 2.

Final checks, run once at aae7245:

| Check | Result |
|---|---|
| `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` | Passed. 1112 tests in 106 suites, 0 failures, 0 errors. 1 skipped, in `LanInteropTest`, which is unchanged since da2dfd0. The debug APK was built. |
| `node --import tsx --test test/phone-*.test.ts` | 283 tests in 25 suites. 283 pass, 0 fail. |
| `npx tsc --noEmit -p .` (vendor/fsb/mcp) | Clean |
| `node android/check-forbidden.mjs` | Clean (12 needles) |
| `node ../scripts/verify-native-host-boundary.mjs --source` | PASS (source) |
| bridge.ts vs da2dfd0 | 14 changed lines: 12 added, 2 removed. The cap is 14. Pass 1 changed 1 line in place. |
| errors.ts vs da2dfd0 | 3 changed lines. The cap is 4. Pass 1 did not touch it. |
| Commit trailers a50549f..HEAD | None |
| Co-Authored-By / Signed-off-by | None |
| Emoji in diff or messages | None |
| `indicator/OverlayBadge.kt`, `IndicatorTest.kt` | Unchanged |

Pass 2 has no room left in bridge.ts. Any further server change must stay in `vendor/fsb/mcp/src/phone/*`.

Several fixes were checked red/green: the fix was reverted in a scratch copy, the named tests failed, and then the fix was restored. Those fixes are:
- CR-01 server: 1 failure in phone-adapt and 2 in phone-slot.
- CR-01 phone: 1 failure.
- WR-01: 2 failures.
- WR-02: 2 failures.
- WR-04: 1 failure.
- IN-03: 2 failures.

The tests for WR-03, WR-05, IN-02, IN-04 and IN-05 fail without their fix by construction. Either they call a method or word entry that did not exist, or they assert the opposite of the old behaviour.

## Fixed Issues

### B-CR-01: The agent id is dropped on the phone path, so the session cannot tell its agent from another (cross-slice)

**Files modified:**
- `vendor/fsb/mcp/src/phone/adapt.ts`
- `vendor/fsb/mcp/src/bridge.ts` (1 line)
- `vendor/fsb/UPSTREAM.md`
- `vendor/fsb/mcp/test/phone-adapt.test.ts`
- `vendor/fsb/mcp/test/phone-slot.test.ts`
- `ProtectedSessionController.kt`
- `ProtectedSessionControllerTest.kt`
- `docs/phone-capabilities.md`

**Commits:** 5d6889f (server), d991da7 (phone)

**Applied fix:**
- Server:
  - `stampPhoneClient(frame, client, agentId = null)` now removes any top-level `client` and `agentId` the caller supplied. It adds back only the hub's values.
  - bridge.ts passes `carried`, the agent the hub checked, so the phone-only tools whose payload `phoneWirePayload` narrows still name their agent at the top level.
  - `sendBrowserMessage` in upstream `agent-bridge.ts` is not changed. Adding an id there would change upstream's AGENT_NOT_REGISTERED path for senders that cannot register again.
  - UPSTREAM.md records the one-line change and the 14-line total.
- Phone:
  - In ACTIVE, a call that names no agent ends the session as `another_agent` if its class is WAKE, REF_ACTION, OWNER or TASK_END. This fails closed.
  - A listing (OTHER) with no agent still passes. The session agent's own lists (logs, sessions, vault lists through `sendBrowserMessage`) carry no id.

**Tests:**
- `phone-adapt.test.ts`: "the stamp puts the agent the hub checked at the top level, and only that one (261216-j18, B-CR-01)"
- `phone-slot.test.ts`:
  - "a phone-only call reaches the phone naming, at the top level, the agent the hub checked"
  - "a frame that names no agent in its payload reaches the phone with no top-level agent, whatever the caller put there"
- `ProtectedSessionControllerTest`:
  - `aCallNamingNoAgentThatReadsOrActsEndsTheSessionAsAnotherAgent`
  - `aListingNamingNoAgentPassesAndTheSessionGoesOn`
  - `aCallNamingItsAgentAtTheTopLevelIsTheSessionAgentsCall`

### WR-01: The held call is replayed after its session has ended

**Files modified:**
- `ProtectedSessionController.kt`
- `AndroidProtectedSession.kt`
- `bridge/BridgeClient.kt`
- tests

**Commit:** 05d0e6f

**Applied fix:**
- `Outlet.replay(call, wanted)` takes a `wanted` predicate: the state is ACTIVE and the call is still in flight.
- The adapter's foreground wait and `BridgeClient.replay(..., wanted)` both check it. The bridge re-checks it inside its serialized request, so a replay whose session has ended, been interrupted or been stopped runs nothing.

**Tests:**
- `ProtectedSessionControllerTest.aReplayIsWantedOnlyWhileTheSessionStillWaitsForItsCall`
- `BridgeFilterTest.aReplayTheSessionNoLongerWantsRunsNothing`
- A wiring pin on the `wanted()` loop and its pass-through.

### WR-02: A stop between WAKING and `startWake()` leaves the wake screen up

**Files modified:** `ProtectedSessionController.kt`, `ProtectedSessionControllerTest.kt`

**Commit:** 148ab08

**Applied fix:**
- After `platform.startWake()`, the controller re-reads the epoch. If a stop or an end moved it, the controller calls `finishWake()` instead of polling.
- After `testLock.show()`, the same re-check calls `testLock.dismiss()`.

**Tests:**
- `aStopOrAnEndBetweenTheWakeAndItsScreenFinishesTheScreenItStarted`
- `aStopBetweenTheUnlockAndTheTestLockDismissesTheTestLockItShowed`

### WR-03: A screen-off during the unlock wait asked for Resume

**Files modified:**
- `ProtectedSessionController.kt`
- `AndroidProtectedSession.kt`
- tests
- `docs/phone-capabilities.md`
- `android/DEVICE-GAP.md` (row 18)

**Commit:** 43079b4

**Applied fix:**
- The receiver now calls the new `controller.screenOff()`. It acts only in ACTIVE or AWAITING_AUTHENTICATION, and only if `device.interactive()` reads false.
- ACTIVE ends as `screen_off`.
- AWAITING_AUTHENTICATION ends as `authentication_timeout`, which needs no Resume.
- A late broadcast while the screen is on, or before a wake has turned it on, does nothing.

**Tests:**
- `theScreenTurningOffDuringTheUnlockWaitEndsItAsAuthenticationTimeout`
- `theScreenTurningOffEndsTheSessionAsScreenOff`, rewritten to drive `screenOff()` and to check that a screen still on is ignored.
- A wiring pin: the receiver body is exactly `controller.screenOff()`, and `interrupt(Reason.SCREEN_OFF)` is gone.

### WR-04: The test-lock test checked the opposite of its name

**Files modified:** `ProtectedSessionController.kt`, `ProtectedSessionControllerTest.kt`

**Commit:** df01b0a

**Applied fix:**
- A test-lock pass counts only if this wake saw the test lock showing and not yet passed (`sawUnpassedThisWake`, which is reset with `shownThisWake`).
- A pass left over from an earlier session therefore no longer skips the test lock.
- The `TestLockPort` KDoc says so.

**Test:** `aPassFromAnEarlierSessionDoesNotSkipTheTestLock`, rewritten so that it asserts what its name says.

### WR-05: `task_complete` and `task_failed` reached the agent with no words

**Files modified:** `act/ResultWords.kt`, `ProtectedSessionControllerTest.kt`

**Commit:** 32913eb

**Applied fix:**
- `ResultWords` has why/next entries for `task_complete` and `task_failed`.
- No sentence uses "timeout" or "not found". Each sentence that names "locked" also says "unlock".

**Tests:**
- `aTaskEndAnswersTheOtherCallsItEndsWithWords`
- `everyEndAndRefusalHasWords`, which now covers 15 codes.
- The server's phone-refusal-words (6/6) and phone-interruption (20/20) tests are unchanged and pass.

### IN-01: Triggers kept watching the screen while Interrupted

**Files modified:** `PhoneAccessibilityService.kt`, `ProtectedSessionWiringTest.kt`

**Commit:** 704c5d5

**Applied fix:** `canObserveScreen()` ends with `&& !locked() && !protectedSession.screenUnsafe()`. Armed triggers do not evaluate while a session is waking, relocking or interrupted.

**Test:** A wiring pin in `pauseOnTouchIsUnchangedOutsideASession`.

### IN-02: `recordingBlocked` left out INTERRUPTED

**Files modified:** `ProtectedSessionController.kt`, `ProtectedSessionControllerTest.kt`

**Commit:** 314aac1

**Applied fix:** INTERRUPTED blocks recording stills. Resume unblocks them.

**Test:** `nothingIsRecordedWhileWakingAuthenticatingOrRelocking`, extended with INTERRUPTED and Resume.

### IN-03: The idle drop did not close its calls, and the server wait was a flat 30 s

**Files modified:**
- `ProtectedSessionController.kt`
- `act/HeldStart.kt`
- `ProtectedSessionControllerTest.kt`

**Commit:** f8e14d5

**Applied fix:**
- `HeldStart.serverWaitMs(raw)` gives 45 s for snapshot, read_page and capture_screenshot, and 30 s for every other call.
- `Tracked` carries its own `wait`.
- `finish` and the idle timer judge each call by that wait.
- The idle timer now `close()`s each call it drops, so the late answer is held.

**Tests:**
- `aSnapshotAnsweredInsideTheServersLongerWaitSendsNoFrame`
- `aCallTheIdleTimerDropsIsClosed`
- `aLateInterruptionAlsoSendsTheFrame`, adapted to use a navigate call.

### IN-04: The replay had no lateness guard

**Files modified:**
- `bridge/BridgeClient.kt`
- `act/HeldStart.kt`
- `act/ResultWords.kt`
- `BridgeFilterTest.kt`

**Commit:** 35c1ae7

**Applied fix:**
- Inside its serialized request, the replay answers `wake_expired` when `HeldStart.lateToRun(arrivedAt, clock(), raw)` is true. This uses the same per-type wait and action budget as the approved-action path.
- `wake_expired` has its own words.

**Test:** `BridgeFilterTest.aReplayTooLateToAnswerInsideTheServersWaitDoesNotRun`

### IN-05: A restart with no pairing cleared `owed` after an unconfirmed lock

**Files modified:** `ProtectedSessionController.kt`, `ProtectedSessionControllerTest.kt`

**Commit:** d838d56

**Applied fix:** The `!paired` branch settles `owed` only if the lock verified (D-03). An unconfirmed lock is tried again on the next start.

**Test:** `aRestartWithNoPairingLeftLocksAndForgetsTheSession`, extended with the unverified case.

### IN-06: `paired` was read before the disallowed binding was deleted

**Files modified:** `PhoneAccessibilityService.kt`, `ProtectedSessionWiringTest.kt`

**Commit:** 85e652c

**Applied fix:** `TokenStore(filesDir).forgetDisallowed()` now runs once, just before `protectedSession.recover(...)`.

**Test:** A wiring pin that forgetDisallowed lies between the observation thread start and recover, and appears exactly once.

### IN-07: In ACTIVE, a frame with no `agentId` passed untracked

**Commits:** 5d6889f, d991da7. These are the same as B-CR-01.

**Applied fix:**
- WAKE, REF_ACTION, OWNER and TASK_END calls with no agent end the session as `another_agent`.
- Listings with no agent pass, for the reason given under B-CR-01.

**Tests:** As for B-CR-01.

### IN-08: Small changes with the switch off

**Files modified:**
- `PhoneAccessibilityService.kt`
- `session/AndroidProtectedSession.kt`
- `ProtectedSessionWiringTest.kt`
- `docs/phone-capabilities.md`

**Commit:** a125da0

**Applied fix:**
- `layerOnly` is now null when the switch is off and no touch-to-lock layer is shown. An overlays-kept screenshot then takes today's `quietly == null` path.
- The adapter exposes `layerShown`.
- The docs say that turning Allow agent to wake phone off does not clear an interruption, and neither does a restart. Only Resume agent does.
- The interruption itself is kept on purpose. Releasing it would let an agent work on a phone whose last lock may not be confirmed.

**Test:** A wiring pin in `theLayerIsInNoScreenshotEvenWithOverlays`. The existing pins on the `ScreenshotGrab.grab(...)` call line in ShownWindowsTest, ScreenCaptureTest and SettingsWiringTest are unchanged and pass.

### IN-10: A wake that brings back a no-go app stops the agent and unpairs (documented)

**Files modified:** `android/DEVICE-GAP.md` (row 19)

**Commit:** aae7245

**Applied fix:**
- The device row records what to check by hand.
- The code is unchanged. A no-go app in front stopping the agent is the existing locked policy, and the owner set no-go apps to Off by default.
- Answering `no_go` instead when FSB's own wake brought the app back is the owner's policy call. This pass does not reopen it.

### IN-11: `HandsetState.interrupted` could be left stale

**Files modified:** `session/AndroidProtectedSession.kt`, `ProtectedSessionWiringTest.kt`

**Commit:** 98335ea

**Applied fix:**
- `onState` writes `HandsetState.interrupted.value = controller.state == State.INTERRUPTED` inside `synchronized(flagLock)`. It reads the state under the controller's lock instead of using the state passed in.
- The last write is therefore always the latest state, so two ends that race cannot leave Resume agent showing for a stopped session.

**Test:** A wiring pin in `theOverviewOffersResumeOnlyWhileInterrupted`. It checks the new line, that the old one is gone, and that `flagLock` is declared before the controller.

### IN-12: ScreenOrientationTest naming, and an assertion that could not fail

**Files modified:** `ScreenOrientationTest.kt`

**Commit:** b9e105f

**Applied fix:** `APPROVAL_SHEET` is renamed `OVER_THE_APP`. The assertion that compared the constant with itself is dropped. The suite passes, 5/5.

### IN-13: `close()`'s lock may be a no-op on a service the system disabled (documented)

**Files modified:** `android/DEVICE-GAP.md` (row 20)

**Commit:** aae7245

**Applied fix:**
- The device row checks turning FSB off with the accessibility shortcut mid-session. If no lock happens, the owed lock should run when FSB is turned back on, and the agent should read `service_restart`.
- The code is unchanged, because `owed` already covers the next start.
- The review also asked to reword the SUMMARY claim. SUMMARY.md is untracked and owned by the planning step, so this fixer did not edit it. The orchestrator should reword Task 2 deviation 6 to say "locks once while the service connection lives; otherwise the next start locks it".

## Skipped Issues

### IN-09: The vault and capability approvals still pass the raw `locked()` to the supervisor

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:101`, `android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt:241`

**Reason:** Not a small, safe fix. The window it guards is a few microseconds on the main thread.
- At call entry, the service already answers a locked phone with the switch on as `phone_asleep`.
- Both controllers check `locked()` themselves, on the same main-thread pass, just before `supervisor.decide`. The vault's `live(fill)` check in `begin`, and the capability's `resumeAfterDismissal`, answer with a plain refusal that does not stop the agent.
- The supervisor only sees `locked` if the keyguard comes up between that check and `decide`.
- Passing `locked() && !protectedSession.enabled` needs a second lock parameter on both controllers. After a passing decide, the vault would then answer the misleading `manual_entry_required` from `checkFields`.
- Left as is. If it is wanted, it belongs with the vault/capability owner and needs its own codes.

**Original issue:** If the phone locks between an approval and its run, `SafetySupervisor.decide` sets `selfDisabled = true` with the switch on, against D-02.

## Notes

- One commit subject breaks the requested `fix(...)` / `test(...)` form. aae7245 is `docs(quick-261216-j18): ...`, because it changes only DEVICE-GAP.md. History was not rewritten to change it.
- Pass 1 did not touch any REVIEW-B finding other than CR-01.
- Nothing was run on a phone, an emulator or adb.
- No scratch files are left from this pass. The red/green copies in /tmp were deleted.
- Not committed: this report, REVIEW-A.md, REVIEW-B.md and SUMMARY.md are untracked.

---

_Fixed: 2026-12-17T01:09:27Z_
_Fixer: Claude (gsd-code-fixer), pass 1 of 2_
_Iteration: 1_
