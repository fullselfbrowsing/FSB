---
phase: quick-261216-j18
slice: B
pass: 2 of 2
fixed_at: 2026-12-17T01:24:48Z
review_path: .planning/quick/261216-j18-protected-agent-sessions-wake-the-phone-/261216-j18-REVIEW-B.md
excluded: CR-01 (fixed in pass 1, commits 5d6889f and d991da7; see 261216-j18-REVIEW-FIX-A.md)
iteration: 1
base: aae7245
head: a7b8135
findings_in_scope: 10
fixed: 10
skipped: 0
status: all_fixed
---

# Quick 261216-j18: Code Review Fix Report, pass 2 (REVIEW-B except CR-01)

**Fixed at:** 2026-12-17T01:24:48Z
**Source review:** 261216-j18-REVIEW-B.md, every finding except CR-01
**Iteration:** 1
**Worktree:** /private/tmp/fsb-261216-j18, branch quick-261216-j18, aae7245..a7b8135 (13 commits)

**Summary:**
- Findings in scope: 10. That is WR-01, WR-02, and IN-01 to IN-08.
- Fixed: 10.
  - 2 are fixed by new tests: WR-01 and IN-03. Both were checked red/green in a scratch copy.
  - 4 are fixed in code with tests: IN-04, IN-05, IN-06 and IN-08.
  - 4 are fixed in the docs, which is the fix the review asked for: WR-02, IN-01, IN-02 and IN-07.
- Not fixed: 0 findings. Some findings have an optional or partial part that was left on purpose. Each is listed under its finding, with the reason.
- Pass 1's changes are kept as they were. Nothing from REVIEW-FIX-A was undone.

Final checks, run once at a7b8135:

| Check | Result |
|---|---|
| `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` | Passed. 1113 tests in 106 suites, 0 failures, 0 errors. 1 skipped, in `LanInteropTest`, unchanged since da2dfd0. The debug APK was built. |
| `node --import tsx --test test/phone-*.test.ts` | 285 tests in 25 suites. 285 pass, 0 fail. |
| `npx tsc --noEmit -p .` (vendor/fsb/mcp) | Clean |
| `node android/check-forbidden.mjs` | Clean (12 needles) |
| `node ../scripts/verify-native-host-boundary.mjs --source` | PASS (source) |
| `node scripts/check-repo-boundary.mjs` | Exit 0 (run after the UPSTREAM.md edit) |
| bridge.ts vs da2dfd0 | 14 changed lines: 12 added, 2 removed. The cap is 14. Pass 2 did not touch it. |
| errors.ts vs da2dfd0 | 3 changed lines. The cap is 4. Pass 2 did not touch it. |
| `vendor/fsb/mcp/src/` in aae7245..HEAD | No change. The server changes in this pass are tests and UPSTREAM.md only. |
| Commit trailers aae7245..HEAD | None. No Co-Authored-By, no Signed-off-by, no `Key: value` paragraph. Every commit is subject-only. |
| Emoji in diff or messages | None |
| `indicator/OverlayBadge.kt`, `IndicatorTest.kt` | Unchanged |
| Test PIN digits | No change routes them anywhere new. The only new read is the test lock's own `TestLockPin.read`, which it already did. |

## Fixed Issues

### WR-01: "Delivered even after the agent's place was lost" was not pinned

**Files modified:** `vendor/fsb/mcp/test/phone-slot.test.ts`
**Commit:** d67a2d0

**Applied fix:** A new test in "a phone interruption": "an interruption kept for an agent whose place went with the phone's old socket answers that agent's next call". The steps are:
1. Register agent X.
2. Attach the same device again on a new socket. This releases X's place.
3. From the new socket, send `device:interruption` naming X.
4. Call `mcp:get-tabs` with `{ agentId: X }`.
5. Assert `connection_lost`, `status: "interrupted"` and `resume_required: true`. Assert the alert is no longer kept and the phone was sent nothing.
6. Call again with X and assert `AGENT_NOT_REGISTERED`. This shows the place really was gone. The phone is again sent nothing.

**Red/green:** In a scratch copy of `vendor/fsb/mcp` under /tmp, outside the tree, the two `takeInterruption` lines were moved below `if (!place) return { outcome: 'unregistered' }`. `phone-slot.test.ts` then failed 1 of 64: the new test read `AGENT_NOT_REGISTERED` instead of `connection_lost`. With the tree's bridge.ts copied back, it passed 64 of 64. The scratch copy is deleted.

### WR-02: DEVICE-GAP row 14 expected `connection_lost` once

**Files modified:** `android/DEVICE-GAP.md`, `docs/phone-capabilities.md`
**Commits:** f37e538, a7b8135

**Applied fix:**
- Row 14 now says this: once the phone reconnects, every call from the agent reads `connection_lost`, not only the first, until the owner taps Resume agent (row 16). With the server restarted, the agent registers under a new id, so the alert comes from the phone's own refusal, not from the server's copy.
- I re-checked every j18 device row and docs sentence against the code after pass 1. Three more were corrected:
  - Row 9 said "the agent's next call reads `service_restart` until Resume agent", which has the same flaw as row 14. It now says the agent's calls read it until Resume agent.
  - The j18 intro said pause-on-touch is skipped "during" a session. The code skips it only in ACTIVE (`!protectedSession.active`). The intro now says it is skipped while the agent works under the layer, which matches the next sentence about a late event during the relock.
  - `docs/phone-capabilities.md` listed only `list_tabs` and triggers as answered `phone_asleep` on a locked phone. `dispatchObservation` also answers that for memory reads and site guides, which are now listed too.
- The rest were checked and match the code as it stands:
  - Rows 1 to 8, 10 to 13 and 15 to 20.
  - The intro paragraph.
  - The capabilities section: wake triggers, `phone_waking`, the interruption list, the no-agent rule from B-CR-01, clean ends, the frame, Resume, and the lock predicate.
  - The README bullet.

**Test:** Docs only.

### IN-01: The server's kept copy is stale after Resume agent

**Files modified:** `docs/phone-capabilities.md`
**Commit:** ee049c7

**Applied fix:** The capabilities section now says this: if you tap Resume agent before the agent's next call, the server can still answer that one call with the old interruption, from the copy the phone sent it, and the call after it reaches the phone. DEVICE-GAP already said so.

**Left, with reasons:**
- *Dropping the kept entry when the phone answers that agent with `status: "interrupted"`* (optional in the review). It needs a hook on the phone's answer path in `bridge.ts`, which is at its 14-line cap. `phone/*` alone cannot see those answers.
- *In-flight calls.* The server never settles a pending call from the frame. That is deliberate and recorded in UPSTREAM.md ("nothing in it settles a pending call"). The phone ends the in-flight call itself with the interruption. A call in transit during RELOCKING reads `phone_waking`, as the docs say.
- *A frame resent after a server restart names the old process's agent id.* That entry is never delivered and stays until it is evicted (64 devices x 16 agents). It is harmless, because the phone answers every call with the interruption itself until Resume agent. Row 14 now says the alert then comes from the phone.

### IN-02: `bridge.ts` doc comments describe the pre-j18 rule

**Files modified:** `vendor/fsb/UPSTREAM.md`
**Commit:** 2ad6850

**Applied fix:** `bridge.ts` was not edited, because it is at its 14-changed-line cap. UPSTREAM.md now has a paragraph after the j18 entry listing the three stale comments and what each should say when the change goes upstream:
- the `_handlePhoneMessage` JSDoc;
- the `refused` line of the `PhoneSend` comment;
- the `_preparePhoneSend` step list. The kept interruption is answered between steps 3 and 4, and step 5 does not say it stamps the agent.

The j18 paragraph's old sentence about the doc comment now points to that list.

### IN-03: The "only from the socket its slot holds" check was not exercised

**Files modified:** `vendor/fsb/mcp/test/phone-slot.test.ts`
**Commit:** 526258d

**Applied fix:** A new test: "a frame from the phone's replaced socket, still open, is kept by nobody, and the same frame from the socket its slot holds is kept".
- The phone's first socket stops reading, so it never reads the hub's close and stays open.
- The same device attaches again.
- The first socket sends the frame, and the hub's side of that socket is still CLOSING. A `message` listener added after the hub's own one shows the hub has handled the frame. The frame is not kept.
- The same frame sent on the new socket is kept.
- The stranger-socket block in the earlier test stays. Its comment now says that frame is dropped before the phone's handler reads it.

**Red/green:** In the scratch copy, the check `const from = this._slotOf(ws); if (from?.kind === 'android' && from.deviceId) ...` was replaced by `this.acceptedSocketMetadata.get(ws)?.deviceId`. Under that change, only the new test failed (1 of 65). The old stranger test passed, which confirms the review's point. With the tree's code restored, the suite passed 65 of 65, three runs in a row.

### IN-04: The PIN row cleared FLAG_SECURE in the same pass that removed the digits

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/TestPinRow.kt`
- `ScreenCaptureTest.kt`
- `SettingsCopyTest.kt`

**Commit:** 4193e17

**Applied fix:**
- A `held` state stays true from a show until two `withFrameNanos {}` after Show test PIN goes off. This runs in a `LaunchedEffect(shown)`.
- The flag's `DisposableEffect` now runs under `if (shown || held)`. So the digits leave at once, a frame without them is drawn, and only then does the effect dispose and clear the flag.
- `secured` is no longer keyed on `shown`. It is set after `addFlags` and reset in `onDispose` before `clearFlags`. So a re-show within the hold shows the digits under the flag that is still on, and a fresh show still waits for the flag.

**Tests:** Source pins in `ScreenCaptureTest.theVaultAndTheTestLockAreTheOnlyScreensTheOwnerCannotCapture` and `SettingsCopyTest`:
- the effect is under `if (shown || held)`;
- `onDispose` is exactly `secured = false`, then `clearFlags`;
- two `withFrameNanos {}` come before `held = false`.

**Left, with reasons:**
- *Leaving the Settings tab with the PIN shown still clears the flag in the same pass.* A delayed clear there could remove the flag the Vault tab sets on the same window when the owner goes straight to the Vault tab. Compose runs the old tab's dispose before the new tab's effect. The comment in TestPinRow says so.
- *VaultTab's same pattern.* It was not changed. The file belongs to quick task cvu, and `VaultTabSourceTest` and `ScreenCaptureTest` pin its one-line `onDispose`.

### IN-05: Auto-Login got one Unlock per wake

**Files modified:**
- `ProtectedSessionController.kt`
- `ProtectedSessionControllerTest.kt`
- `session/TestLockActivity.kt`
- `TestLockTest.kt`
- `docs/phone-capabilities.md`

**Commits:**
- 5f0aefd: the controller.
- 201d3d2: the test lock screen.
- 7fbd535: the docs line.

**Applied fix:**
- **Controller.** The `filledThisWake` latch is gone. While the test lock shows and has not passed, the fill is tried again every `FILL_RETRY_MS` (500 ms). It stops when the test lock passes or the 20 s wait ends. The `TestLockPort.autoFill` KDoc says that true is not a pass.
- **TestLockActivity.** It now reads the PIN again after each write. It collects `TestLockPin.written` and keys its `produceState` on it, the same pattern TestPinRow uses. So a test lock that opened before the first save's commit finished takes the PIN once it is stored, and does not refuse every entry.
- **Docs.** The docs say Auto-Login tries again every half second until the screen takes the PIN.

**Tests:**
- `ProtectedSessionControllerTest.autoLoginFillsAgainWhenUnlockWasPressedButTheEntryDidNotPass`. The fake test lock rejects the first two fills that press Unlock. The test asserts three fills at least `FILL_RETRY_MS` apart, ACTIVE, the replay, and no fill after the pass.
- A source pin in `TestLockTest.autoLoginFillsOnlyFsbsOwnTestLockByNodeActions` for the re-read.
- Not run red. The controller test fails without the fix by construction: the old latch stops after the first fill that returns true, so there is 1 fill and not 3.

### IN-06: The Enable Auto-Login hint did not say it needs Test lock screen

**Files modified:** `shell/SettingsCopy.kt`, `SettingsCopyTest.kt`
**Commit:** bec0f74

**Applied fix:** `AUTO_LOGIN_HINT` now ends: "... using the test PIN. It works only with Test lock screen on. It never fills your phone’s real lock screen." The toggle was not disabled: Settings saves a draft, and the two switches can be turned on in either order.

**Test:** `SettingsCopyTest` asserts the new sentence. The existing start and end pins still hold.

### IN-07: With the test lock armed, the woken phone is unlocked and unprotected for up to 20 s

**Files modified:** `docs/phone-capabilities.md`, `android/DEVICE-GAP.md`
**Commit:** 91028c4

**Applied fix:**
- The test lock paragraph now says this. The test lock comes after the phone's own lock, so the phone is already unlocked while the test lock waits, and the touch-to-lock layer is not up yet. Home or Recents leaves the test lock, and a touch is not an interruption. For up to those 20 seconds the phone is unlocked with no layer. Then FSB locks it again as `authentication_timeout`.
- New DEVICE-GAP row 21 checks this by hand and records how long the phone stayed unlocked.

**Left, with reasons:**
- *Ending the wait early when the test lock pauses without finishing* (optional in the review). This changes the session's unlock flow, for a debug-only simulation. It would need its own device check: `onPause` also fires when something is only shown over the screen, such as a system dialog, so it is not a clear signal that the owner left. The docs fix is the one the review gave first.

### IN-08: Two TestLockTest assertions could not fail

**Files modified:** `TestLockTest.kt`
**Commit:** 2e27c1e

**Applied fix:**
- **The JVM block.** It now sets `showing` and `passed` to true by reflection first, because their setters are private, and asserts they read true. Then:
  - `finishIfShowing()` clears `wanted` and `showing`, and leaves `passed`, which the test asserts;
  - `reset()` clears `passed`.

  A dismiss or a reset that clears nothing now fails.
- **The drawn-digits check.** It now scans every `Text(`, `BasicText(`, `TextField(` and `OutlinedTextField(` call in the screen, with its arguments balanced to the closing parenthesis, for `entry` or `pin` as a word.
  - It asserts at least the screen's 5 known text calls are found.
  - It checks itself against `Text(text = pin)`, `Text("$entry")`, `BasicText(entry)`, `Text("${pin}", ...)`, `OutlinedTextField(value = entry, ...)` and `Text(entry.take(3))`.

  No production test hook was added.

## Skipped Issues

None. The parts of findings left on purpose are listed under IN-01, IN-04 and IN-07 above.

## Notes

- Commit subjects use `test(...)` for the two server tests and IN-08, `fix(...)` for the code changes, and `docs(...)` for the docs-only ones. Every commit is subject-only, with no trailer.
- Nothing was run on a phone, an emulator or adb.
- No `npm install` was run. `vendor/fsb/mcp/node_modules` is still the symlink into the shared tree. The scratch copy linked to the same target, and it is deleted.
- No scratch files are left. The /tmp red/green copy and the two log files are deleted.
- The shared tree at /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao was not touched, and no other /tmp/fsb-* path was used.
- Not committed: this report, REVIEW-A.md, REVIEW-B.md, REVIEW-FIX-A.md and SUMMARY.md are untracked.

---

_Fixed: 2026-12-17T01:24:48Z_
_Fixer: Claude (gsd-code-fixer), pass 2 of 2_
_Iteration: 1_
