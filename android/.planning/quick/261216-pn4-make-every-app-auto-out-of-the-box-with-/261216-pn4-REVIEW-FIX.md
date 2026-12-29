---
phase: quick-261216-pn4
fixed_at: 2026-12-17T03:51:28Z
review_path:
  - .planning/quick/261216-pn4-make-every-app-auto-out-of-the-box-with-/261216-pn4-REVIEW-A.md
  - .planning/quick/261216-pn4-make-every-app-auto-out-of-the-box-with-/261216-pn4-REVIEW-B.md
  - .planning/quick/261216-pn4-make-every-app-auto-out-of-the-box-with-/261216-pn4-REVIEW-2.md
  - .planning/quick/261216-pn4-make-every-app-auto-out-of-the-box-with-/261216-pn4-REVIEW-3.md
iteration: 3
findings_in_scope: 32
fixed: 27
skipped: 0
recorded: 5
status: all_fixed
---

# Quick task 261216-pn4: Code Review Fix Report

**Fixed at:** 2026-12-17T02:45:46Z
**Source reviews:** `261216-pn4-REVIEW-A.md` (safety core) and `261216-pn4-REVIEW-B.md` (Rules tab, copy, docs)
**Iteration:** 1
**Branch:** `quick-261216-pn4`, from `854b8a0` to `22d65a5`, in `/private/tmp/fsb-261216-pn4`

**Summary:**
- Findings in scope: 20. Slice A has 2 critical, 2 warning and 4 info findings. Slice B has 4 warning and 8 info findings.
- Fixed: 19. A-IN-02 is fixed for CapabilityController only; its VaultController half is recorded for landing.
- Recorded, no code change, as the orchestrator decided: 1 (A-IN-03).
- Skipped: 0.
- 16 commits, all `fix(quick-261216-pn4): ...`. None has a trailer.

Logic fixes are marked "fixed: requires human verification". The JVM tests cover them, but their real effect is on a phone. DEVICE-GAP checks 11 to 17 of the 261216-pn4 section cover them.

## Slice A

| Finding | Status | Commit | What changed |
|---|---|---|---|
| CR-01 | fixed: requires human verification | `d78f5b8` (and `95e0526` for the scrolls' swipe) | `SCREEN_QUIET` holds only `capture_screenshot`, `focus`, `selectTextRange` and `scrollToElement`. A `cdpScrollAt` on a system screen in front now raises the sheet. `systemScreenBehind` lost its `cdpScrollAt` skip, so one on a screen that is not in front is refused `system_screen_not_in_front`. `scroll`, `scrollToTop` and `scrollToBottom` sit in a separate `SCREEN_SCROLLS` set and are not held. Their accessibility scroll action is not a touch, and the CR-02 sink rule refuses their swipe fallback on any system screen the owner did not approve. |
| CR-02 | fixed: requires human verification | `95e0526` | `Decision` has a new `approved` flag, which only the `gate.matches` branch of `decide` sets (`Decision.approved()`). `GestureSink.approvedScreen` was added; `PlatformGestureSink` holds it in a `@Volatile` field. `ActionExecutor.run` sets it to the decided package only when that decision was approved and the package is a system screen, and clears it in a `finally` after the dispatch. The backstop is the new pure `ShownWindows.touchRefused(windows, x, y, answer, approvedScreen)`. It refuses an Off or Ask window, and any system-screen window other than the approved one, in front or not. The service wires `pointRefused` to it. The source pin that kept the old exemption is now an exact-wiring pin. `ShownWindowsTouchTest` (new) covers four cases: the approved screen, an unapproved screen in front, another screen, and an Off app. |
| WR-01 | fixed: requires human verification | `2481372` | `ActionContext` has a new `foreground` field, which defaults to `packageName`; the service passes `info.packageName`. `SafetySupervisor.holdsForScreen(action)` exposes the screen rule. `BridgeClient.handleAction` refuses before its first `decide`, and so does `ActionExecutor.run` beside `systemScreenBehind`. The refusal is `system_screen_not_in_front`, given when the decided package differs from the foreground and the screen rule would hold the action. A locked phone and a lost pairing are excepted, so those stops still fire. The words now say "That point or element". `BridgeSystemScreenTest` (new) and an executor case cover it. |
| WR-02 | fixed: requires human verification | `72dfe3a` | About 25 lines in `LiveTriggers`. Its constructor takes `access` (default `AppAccess::answer`, placed before `now`, so existing trailing-lambda calls still bind `now`). `expire()` runs at every evaluation. It now marks an active watch whose app answers `app_off` or `app_ask` as `stopped`. Its status carries `stopped_reason` (the code) and a `note` sentence. The service is unchanged. A new `LiveTriggersTest` case covers it. |
| IN-01 | fixed | `95e0526`, `d78f5b8`, `0bbd4d3` | `95e0526` replaced the backstop pin with JVM tests of `touchRefused`. `d78f5b8` added a `cdpDoubleClickAt` case and a `cdpScrollAt` case. `0bbd4d3` dropped the executor's string pin, which `AppAccessActionsTest` covers by behaviour, and the redundant `!= NO_GO` assertion in `AppAccessTest`. |
| IN-02 | fixed (CapabilityController); VaultController recorded | `6c8f92d` | `CapabilityController` passes `code` to `noteRefusal` instead of calling `answerTarget` a second time. `VaultController.kt:54` and `:366-374` keep their dead `no_go` handling. That file is Unit B's, so this is a note for landing. |
| IN-03 | recorded, no code change | none | The SUMMARY records the gap. An OEM-named screen, such as `com.miui.packageinstaller` or `com.samsung.android.packageinstaller`, is covered by the sheet's suffix rule but cannot be set Off from the Rules rows. DEVICE-GAP check 2 now gives the owner's `pm list packages` command and what to record. |
| IN-04 | fixed: requires human verification | `8bf63ef` | `screenEffect` no longer holds any `AppAccess.LEAVE_TOOLS` tool, whatever its ref. It also lets through a `keyPress` of `back`, `home` or `recents`, or their `keycode_` names. The bridge and the executor now pass the frame's `key` into `decide`. Enter, Space, numeric keycodes, a missing key, an unknown tool and an empty tool stay held. `launch()` opens no effect sheet when the target is a system screen. |

## Slice B

| Finding | Status | Commit | What changed |
|---|---|---|---|
| WR-01 | fixed: requires human verification | `cd4b3b2` | `RulesCopy.systemMode(row, policy, installed: Set<String>?): Mode?` returns null until the names are read. With one or more names installed, it shows their stored mode or Auto. Two installed names that disagree show the more open one, so the row never shows Off or Ask for a screen that answers Auto. With none installed, it shows the stored mode when every stored name agrees, else Auto. `RulesCopyTest` was corrected and now checks every stored and installed combination for "never Off for Auto". |
| WR-02 | fixed | `d110068` | The slate reads "an app set to Off or Ask, the recent apps screen, or a window the phone could not read was on screen". `docs/phone-capabilities.md:28` matches it. The stored value stays `blocked_app` (A-05), and `stillRefusal` is unchanged (`ShownWindowsTest` pins it). |
| WR-03 | fixed | `b0f6983` | The behaviour is kept. `APPS_BODY` says the two system screens do not follow the default and stay Auto until set. `SYSTEM_HINT` says the same, and promises the sheet only "While it is Auto". The README says "rows under Rules that stay Auto, whatever the default, until you set them". |
| WR-04 | fixed | `850c343` | Dated continuation lines were added under 261216-9nc check 11 ("Superseded on 2026-12-16 by quick task 261216-pn4"), the 261216-600 "Not checked" Blocked-badge bullet, and the older IN-64 "Show blocked packages" item. The older lines themselves are byte-identical. |
| IN-01 | fixed | `e3fd29a` | `blockedSummary` and `ConsentCopy.allowedPackages` now name the default set to Off or Ask. |
| IN-02 | fixed | `b0f6983` | `SYSTEM_HINT` is qualified "While it is Auto", and "with no app icon" is gone. |
| IN-03 | fixed | `cd4b3b2` | `installedSystem` is `produceState<Set<String>?>(null)`. A system row is drawn only once the names are read, so it never shows a mode it then corrects. |
| IN-04 | fixed | `4889234`, `00a58f8` | PROJECT.md:64, REQUIREMENTS TS-NOGO's note, the `NotificationAsk` help and the `AppAccess` help now say "every tap". "No no-go packages by default" became "no no-go packages". REQUIREMENTS:47 ends "set to Off or Ask". |
| IN-05 | fixed | `850c343` | Check 1 names `com.google.android.apps.messaging` and says Samsung Messages gets no badge. Check 2 has a pass condition (`app_off`, then success at Auto), the owner's `adb shell pm list packages \| grep -E 'permissioncontroller\|packageinstaller'`, and what to record when neither name is present. New check 14 covers Ask, then Grant, on a system row. |
| IN-06 | fixed | `b0f6983` | The README now describes the badge list as it is: package names that mention a bank, a wallet or payments, and a short list of named apps. It adds that an app without the badge can still be sensitive. |
| IN-07 | fixed | `1f05e09` | Edited in place, with no line added or moved. `capture_refused` adds the recent apps screen and an unreadable window. `observation_unavailable` and `recording_unavailable` add FSB's own screens and permission requests, and that the agent is off (and, for recordings, disconnected). `vault_unavailable` adds paused, the FSB app in front, and a fill that ran out of time. |
| IN-08 | fixed | `cd4b3b2`, `b0f6983`, `4889234` | `RulesCopyTest` pins `produceState<Set<String>?>(null)`, the `systemMode(row, policy, installedSystem)` call and the exact `access.setMode` call. The sentence-case comment now says what the test checks. `NotificationAskTest` asserts the window-state block holds no `stopAgent(`, `selfDisabled`, `systemScreen(` or `permissioncontroller`. |

Also `22d65a5`, which only re-wraps two long lines added above.

## Choices made where the decisions left room

- **A-CR-01, the list scrolls.** The decision's first bullet lists `SCREEN_QUIET` as exactly four tools, and `SCREEN_QUIET` is exactly those four. Its third bullet lets "an accessibility scroll action, not a stroke" stay quiet. So `scroll`, `scrollToTop` and `scrollToBottom` are not held, through a separate, documented `SCREEN_SCROLLS` set. Their only possible touch, the swipe fallback, is refused by the CR-02 rule on every system screen that was not approved. The alternative was holding every list scroll behind a sheet, which would put a sheet in front of a plain list move.
- **A-WR-01, the scope of the refusal.** The refusal applies to a by-ref action that the screen rule would hold, since that is the case where a sheet could never run. A read (`getText`), a leave tool or a quiet tool on such a ref opens no sheet, so it is not refused. `BridgeSystemScreenTest` pins this.
- **A-IN-04, Recents.** Recents is let through with Back and Home. It is the same kind of global action in `PlatformGestureSink.key`, and it only leaves.
- **B-WR-01, two installed names that disagree.** The decision did not cover this case. The row shows the more open mode, so it never claims more than the phone keeps.

## For landing

- **Unit B (`261216-pn6`).** `VaultController.accessCode` and the `noteRefusal` call at `:54` still carry dead `no_go` handling (A-IN-02). Whichever change lands second can drop it, as the review shows.
- **Unit B (`261216-pn6`).** `vault_unavailable`'s words now name paused, the FSB app in front, and a fill that ran out of time. If pn6 changes those producers, re-check the sentence.
- **Shared files.** The same files are edited in different hunks:
  - j18 adds `beforeGesture` near the top of `PlatformGestureSink`; this branch adds `approvedScreen` after `pointRefused`.
  - j18 adds filters, `handle(filtered)`, `sendResult` and `replay` to `BridgeClient`; this branch changes `ActionContext` and `handleAction`.
  - In `PhoneAccessibilityService`, this branch changes only the `pointRefused` line and one `actionContext` line.
- **Original plan gates.** Two verify gates in the original plan were superseded by these fixes:
  - "Superseded on 2026-12-16 by quick task 261216-pn4" now appears 3 times in DEVICE-GAP (WR-04), not 2.
  - `PlaybackCopy` no longer holds "an app you set to Off or Ask was in front" (B-WR-02).
  - The count of removed DEVICE-GAP lines against `e65dc51` is still 3.
- **Files outside the original plan's allowlist.** These fixes needed:
  - `bridge/BridgeClient.kt`, `act/GestureSink.kt`, `act/PlatformGestureSink.kt` and `trigger/LiveTriggers.kt`;
  - `trigger/LiveTriggersTest.kt`;
  - two new tests, `project/ShownWindowsTouchTest.kt` and `bridge/BridgeSystemScreenTest.kt`.

## Verification

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0. The results XML has 104 suites, 1052 tests, 0 failures, 0 errors and 1 skipped. `app-debug.apk` was built, and the forbidden scan was clean (12 needles).
- `cd vendor/fsb/mcp && node --import tsx --test test/*.test.ts` gave 462 tests, 462 passed, 0 failed. `npx tsc --noEmit -p .` was clean.
- Gates from `854b8a0` to HEAD:
  - the diff adds no line holding "data" followed by "Sync" or the all-packages permission;
  - no emoji;
  - `OverlayBadge.kt`, `VaultController.kt`, `VaultKeyWrap.kt`, `ConfirmationActivity.kt`, `shell/Vault*`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched, and so is the service's touch-interaction block;
  - no trailer on any commit.
- The D-05 stops are unchanged; `AppAccessStopsTest` passes.
- No phone, emulator or adb was used.

## Round 2

**Fixed at:** 2026-12-17T03:21:31Z
**Source review:** `261216-pn4-REVIEW-2.md`, the re-review of the 16 round-1 commits (1 critical, 2 warning, 3 info)
**Iteration:** 2
**Branch:** `quick-261216-pn4`, from `22d65a5` to `d9e90a4`

The frontmatter now counts both rounds. Round 1 had 20 findings in scope: 19 fixed, 1 recorded. Round 2 had 6 in scope:
- 3 fixed (CR-01, WR-01, WR-02);
- 3 recorded, as the coordinator decided (IN-01, IN-02, IN-03);
- 0 skipped.

Round 2 made 5 commits, all `fix(quick-261216-pn4): ...`. None has a trailer. All three fixes are logic fixes, so they are marked "fixed: requires human verification". DEVICE-GAP checks 18 to 20 cover CR-01 and WR-01 on a phone, and the continuation line on check 2 covers WR-02.

| Finding | Status | Commit | What changed |
|---|---|---|---|
| CR-01 | fixed: requires human verification | `9cf63f4`, `d9e90a4` | See "CR-01 in detail" below. |
| WR-01 | fixed: requires human verification | `d06ab7f` | `PlatformGestureSink.dispatch` takes the stroke's start point. After `hold()`, which is the pill's wait of up to 150 ms, it computes `stale = seen != generation \|\| start != null && pointRefused(start)`, and it sends nothing when `stale` is true. That branch goes through the existing `!sent` path, so the hold is released, and `IndicatorTest`'s count of three `release.run()` calls still holds. `dispatchTap`, `dispatchDoubleTap` and `dragPath`'s move pass their start. `dragPath`'s `continueStroke` tail passes `start = null`, because it stays in the window its move went down in. The generation check also stops a gesture after a stop that arrives during the wait; before this change, such a gesture was sent and then counted as cancelled. `OverlayBadge.kt` is untouched. `SystemScreenWiringTest.theStartIsCheckedAgainOnceThePillHasStoodAside` pins the order: hold, then the re-check, then `dispatchGesture`. It also pins the three callers that pass a start and the one continuation that passes none. |
| WR-02 | fixed: requires human verification | `4e15195` | `RulesCopy.systemMode` now returns null when none of the row's names is installed. The existing `if (shownMode != null)` in `ControlPanel` then hides the row, so the stored-mode fallback is gone. Its comment and KDoc say so. In `RulesCopyTest`, `:123` and `:139` now assert null for `emptySet()`, together with an OEM-only set (`com.samsung.android.packageinstaller`). The other `emptySet()` cases moved to an installed name. The all-combinations loop now includes `emptySet()` and asserts that a row is hidden exactly when no name is installed. DEVICE-GAP check 2 has a dated continuation line. |
| IN-01 | recorded | none | See "For landing, round 2" below. |
| IN-02 | recorded; check 16 and a test comment corrected | `8aba6a4` | On a phone, `navigate` to `app://com.google.android.packageinstaller` answers `not-ready`. The installer has no launcher entry, so `getLaunchIntentForPackage` returns null and nothing opens. This is harmless: no sheet opens and nothing is touched. Commit `8bf63ef`'s message ("open the installer") overstated it, and history is left as it is. DEVICE-GAP check 16 now says the call answers `not-ready`, which is expected. The comment in `backHomeAndOpeningTheInstallerAreNotHeldButEnterIs` says the fake sink records any launch. |
| IN-03 | recorded | none | This predates pn4. Every other sheet `launch()` opens can never run either. For an `app://` target, the held run needs that app already in front. For an `http(s)` address, `gate.open` stores a null package, and the foreground is never null. So the owner's Allow ends as `confirmation_target_changed`. It is recorded in the SUMMARY as a known limit, for a follow-up. |

### CR-01 in detail

The touch backstop:
- `ShownWindows.unreadableAt(windows, x, y)` is new. It is true when the window list is empty, or when the window at the point is `TYPE_APPLICATION` with a null package, which is the rule `mask` already uses for screenshots.
- A root that can be read counts as readable even with no children, as a game's or a canvas's may be.
- A point outside every window, and a rootless system window such as the status bar, is not refused.
- `touchRefused` refuses an unreadable window first.

The bounded wait:
- `ShownWindows.settled(read, x, y, retries, pause)` is a new pure wait. While the window at the point is unreadable, it re-reads the windows up to `retries` times.
- The service wires it as `settledWindows(x, y)`. That uses the same `ROOTLESS_RETRIES` x `ROOTLESS_WAIT_MS` (3 x 100 ms) as `settledForeground` and `captureMask`, and it never waits on the main thread.
- `platformSink.pointRefused` now reads `settledWindows(x, y)`.

The refusal code for a coordinate tool:
- The executor's new `unreadableAt` param is wired to the same settled read.
- A coordinate tool's point, or a drag's start or end, that is still unreadable after the wait is refused before decide.

The own-package pass:
- `foregroundInfo()` still falls back to FSB's own package, for display and for the callers that wait for FSB's screen to leave the front.
- `rootless` is now true for no tree, for a root with no package, and for no window at all. It used to miss an empty or null window list.
- The executor's `environment` uses `settledForeground()`. It passes `packageName = null` and `unreadable = true` when the window in front is still unreadable, never FSB's own package.
- `actionContext` passes null for the same case. `foregroundInfo()` does no wait there, since the executor waits.
- `ActionExecutor.unreadableTarget` refuses a touch decided for an unreadable app in front, meaning one with no ref of its own. "A touch" is the new `SafetySupervisor.touchesScreen(action)`, which holds `screenEffect`'s conditions with no package. `screenEffect` is now `if (touchesScreen(action)) systemScreen(pkg)`.
- Leaving, reading and a list scroll are not refused. A scroll's swipe meets the sink's backstop.
- A coordinate tool is checked at its points, not against the app in front. So a tap on a readable Auto window still goes ahead while another window in front cannot be read.

Run budget (`d9e90a4` corrects the count in `9cf63f4`):
- `ActionExecutor.WINDOW_READ_WAIT_MS = 300` is pinned by `HeldStartTest` to the service's `ROOTLESS_RETRIES * ROOTLESS_WAIT_MS`.
- `longestRunMs` adds `WINDOW_READS * WINDOW_READ_WAIT_MS` once a call, with `WINDOW_READS = 5`. The five waits are the app in front, a point or a drag's two ends, the sink's first check, and its re-check.
- The longest call, a scroll to an edge, still leaves 5.1 s to approve in. A variable-speed drag approved at the 20 s choice still starts.

Tests:
- `ShownWindowsTouchTest` `:59-60` now assert the refusal. New cases cover a window that becomes readable within the wait, both as the permission dialog and as an ordinary app, a window still unreadable after the wait, the main thread, and a childless game window.
- `AppAccessActionsTest` adds `aTouchOnAWindowThePhoneCannotReadIsRefused` and `anUnreadableAppInFrontIsNeverPassedAsFsbsOwn`.
- `SafetySupervisorTest` adds `aTouchIsTheSameSetOfToolsWhateverItsApp`.
- `SystemScreenWiringTest` pins the settled wiring, `environment`, `actionContext` and `foregroundInfo`.

### Choices made where the decisions left room

- **CR-01, the code.** The refusal is `system_screen_not_in_front`, not `observation_unavailable`. That code is the touch refusal the agent already gets for these two screens, and its next step fits an unreadable window: snapshot, then retry or ask the owner to bring the screen to the front. `observation_unavailable` is a read refusal. Its next step asks the user to unlock the phone and re-pair, which is wrong for a dialog still drawing, and it would tell the agent the phone will not read the screen. The words were widened in place, still one line each: "...or on a window the phone could not read yet, which may be one of them..." The next step adds "If it shows an ordinary app there, send the tap again."
- **CR-01, where the code reaches the agent.** The executor refuses a coordinate point, or a no-ref touch on an unreadable app in front, with that code before decide. The sink's backstop stays a yes/no check. When it refuses a ref's fallback tap or a scroll's swipe, the call answers `not-ready`, which the review accepts ("A refused tap on an ordinary rootless window answers `not-ready`, and the agent retries"). Giving the sink its own codes would have changed every existing sink refusal.
- **CR-01, the empty window list.** It is refused as unreadable, since nothing about the point is known. The service's config sets `flagRetrieveInteractiveWindows`, so a working phone always lists windows.
- **CR-01, the run budget.** The new waits are counted. Leaving them out would have let an approved held action start too late to answer inside the server's 30 s, which is what A-WR-02 of 261216-hhy closed.
- **WR-01, the stop check.** `seen != generation` is folded into the re-check, because the new wait would otherwise widen an existing gap where a stop during the pill's wait did not prevent the send.
- **WR-02.** The row is hidden, as decided. `APPS_BODY` still names both screens. On a phone where both rows are hidden, that sentence describes rows the owner does not see. The text was left as it is.

### For landing, round 2

- **IN-01 (j18 rebase).** A read-only `git merge-tree` of HEAD (`d9e90a4`) and j18's `67de568` gives the same two textual conflicts the re-review found:
  - `dispatchObservation` in the service. Keep j18's `PHONE_ASLEEP` line and `lockStops()`, with pn4's two terms: `if (lockStops() || bridge.dropped) {`.
  - The appended sections in `DEVICE-GAP.md`.
- **IN-01, what merges cleanly.** The round-2 changes merge cleanly:
  - `environment` and `actionContext` take j18's `locked = lockStops()` beside this round's `settledForeground()`, `front` and `unreadable` lines.
  - `PlatformGestureSink.dispatch` reads `if (!beforeGesture()) return false` before `hold()`, and this round's re-check after it. That is the order the re-review asked for, and j18's `ProtectedSessionWiringTest.gesturesAskTheSessionFirst` pin still holds.
  - `HeldStartTest` merges cleanly.
- **IN-01, after the rebase.**
  - Two j18 pins must be updated to pn4's text: `ProtectedSessionWiringTest.kt:31` (the `NO_GO` term) and `:39` (`code == "no_go"` in `onRefusal`).
  - The ordering note stands. pn4's backstop runs in `dispatchTap` and `dragPath` before j18's `beforeGesture()`, so in a protected session a raw gesture aimed at an unapproved system screen, or at an unreadable window, is refused as `not-ready` and does not end the session as `gesture_required`. Nothing is touched. Whether it should end the session is j18's call at landing.

### Round 2 verification

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0. The results XML has 104 suites, 1060 tests, 0 failures, 0 errors and 1 skipped. That is 8 more tests than round 1: `ShownWindowsTouchTest` +3, `SystemScreenWiringTest` +2, `AppAccessActionsTest` +2, `SafetySupervisorTest` +1. `app-debug.apk` was built, and the forbidden scan was clean (12 needles).
- `cd vendor/fsb/mcp && node --import tsx --test test/*.test.ts` gave 462 tests, 462 passed, 0 failed. `npx tsc --noEmit -p .` was clean.
- Gates from `22d65a5` to HEAD:
  - no added line holds "data" followed by "Sync" or the all-packages permission;
  - no emoji;
  - `OverlayBadge.kt`, `VaultController.kt`, `VaultKeyWrap.kt`, `ConfirmationActivity.kt`, `shell/Vault*`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched since `e65dc51`;
  - the service diff touches none of the touch-interaction, `deviceUiVisible`, `onRefusal` or stop lines;
  - no commit has a trailer.
- The count of removed DEVICE-GAP lines against `e65dc51` is still 3.
- No phone, emulator or adb was used.

## Round 3

**Fixed at:** 2026-12-17T03:51:28Z
**Source review:** `261216-pn4-REVIEW-3.md`, the re-review of round 2 (0 critical, 1 warning, 5 info)
**Iteration:** 3, the final round
**Branch:** `quick-261216-pn4`, from `d9e90a4` to `2b61176`

The frontmatter counts all three rounds. Round 3 had 6 findings in scope:
- 5 fixed: WR-01, IN-01, IN-02, IN-04, and IN-05's copy;
- 1 recorded, as the coordinator decided: IN-03. IN-05's second case is recorded too, inside its fix;
- 0 skipped.

Round 3 made 6 commits, all `fix(quick-261216-pn4): ...`, none with a trailer. WR-01, IN-01 and IN-02 change how touches behave, so they are marked "fixed: requires human verification".

| Finding | Status | Commit | What changed |
|---|---|---|---|
| WR-01 | fixed: requires human verification | `77c15f8` | See "WR-01 in detail" below. |
| IN-02 | fixed: requires human verification | `8a97a32` | See "IN-02 in detail" below. `MAX_VARIABLE_STEPS` is unchanged. |
| IN-01 | fixed: requires human verification | `e800687` | I kept the executor's wait and moved it first, rather than removing it. `unreadableTarget` now runs before `systemScreenBehind` and the ref rule. A dialog whose tree arrives during the wait is then read as the permission screen and refused `system_screen_not_in_front` before decide, so it is no longer caught later by the sink as `not-ready`. The new `aDialogThatBecomesReadableInTheWaitIsReadAsTheScreenItIs` fails with the old order. DEVICE-GAP check 18 has a dated continuation line: `not-ready` also passes, which is what the sink answers for a dialog that opens after the executor's checks. |
| IN-04 | fixed | `f6552df` | The `system_screen_not_in_front` next step is now one plain literal: "Wait a moment, then call get_page_snapshot. Send the tap again only if the snapshot now lists the element at that point in an ordinary app. Otherwise ask the user what is on the screen: if the permission screen or the installer should get the tap, the user brings it to the front, you send the tap again, and the owner approves it on the phone." It no longer relies on the snapshot naming the app. For a window in front that stays unreadable, the snapshot names FSB's stand-in. `ResultWordsTest` and the server's `phone-refusal-words` test pass. |
| IN-05 | fixed (copy); second case recorded | `8f5edc4` | `APPS_BODY` reads "The permission controller and the package installer, where this phone has them, do not: they stay Auto until you set them", and `RulesCopyTest` pins it. The `systemMode` KDoc no longer says "never"; it records the known limit. That limit is a row whose name is installed while the screen itself runs under another name: the row then shows that name's mode, which the screen does not answer. DEVICE-GAP check 2 has a dated continuation line that records this limit and how to spot it. No code change for that case, as decided. |
| IN-03 | recorded | none | No window check can see a window the platform has not listed yet. A double tap's second touch-down goes to whatever window is under the point 140 ms later. Both are recorded in the SUMMARY as known limits. Check 18's continuation line asks for the time between the two calls if a permission is ever granted with no sheet. |

`2b61176` adds DEVICE-GAP check 21, the review's WR-01 device check. The agent calls `navigate`, then `scroll`. The owner touches the screen, or presses the Kill switch chord, during the first swipe's window wait, and nothing is swiped after it. The same commit adds a sentence to the pn4 summary paragraph and rewords check 18's continuation line.

### WR-01 in detail

In `PlatformGestureSink`:
- `dispatchTap`, `dispatchDoubleTap` and `dragPath` read `val seen = generation` before their first `pointRefused`, which can wait. They pass `seen` into `dispatch`.
- `dragPath` passes the same `seen` to its `continueStroke` tail, so a stop at any point sends neither part.
- `dispatch` no longer reads the generation itself.

After `hold()`, the pill's wait:
- `val refused = start != null && pointRefusedNow(start)` reads the windows once, with no wait.
- `val stale = refused || seen != generation || surfaceProtected()` is read last, just before `dispatchGesture`.
- So a stop, a Pause, an unpair, the owner's touch, or one of FSB's own screens opening in any wait sends nothing.

The new re-check:
- `pointRefusedNow` is a new sink seam. It defaults to `pointRefused`, so an unwired sink still checks.
- The service wires it to `ShownWindows.touchRefused(shownWindows(), ...)`. An unreadable window there is refused as `not-ready`.

The signature stays on one line (123 columns), so `IndicatorTest`'s and j18's `"fun dispatch(gesture: GestureDescription"` pins still find it.

The pins:
- `SystemScreenWiringTest.aStopInAnyWindowWaitSendsNothing` is new, and it fails on the old ordering. `dispatch` must not read `val seen = generation`, and the re-check must come before the `stale` line, which comes before the send. Each caller must read the generation before its first `pointRefused(`.
- `theStartIsCheckedAgainOnceThePillHasStoodAside` now pins `pointRefusedNow`, the callers' `seen` argument and the no-wait wiring.

### IN-02 in detail

Only a stroke's start is waited for:
- The executor's `unreadableAt` takes a third argument, whether it may wait.
- `unreadableTarget` waits at the first point only, a tap's point or a drag's start. A drag's end is read once and refused if unreadable.
- The test's `waits` list shows `(350, 2100)`, `(350, 2100)`, `(500, 600)`, with no end point.

The window in front is waited for once a call:
- The new executor param `treeNow` defaults to `tree`, and the stuck watch and the `before` read use it.
- The service wires it to `snapshotText(settle = false)`, which reads `foregroundInfo()` with no wait.
- `environment()` has just waited for that window. The settle wait after the gesture still uses `tree`.
- The `onlyTheAgentsOwnSnapshotNotesARefusal` pin was updated to the new `snapshotText` text.

The budget is now `WINDOW_READS = 3`: the window in front, a coordinate tool's start, and the sink's first check. The KDoc lists what does not wait.

| Call | `longestRunMs` | Cutoff from arrival |
|---|---|---|
| tap | 2 120 | 22 380 |
| `cdpDragVariableSpeed` | 2 820 | 21 680 |
| `cdpClickAndHold` | 11 550 | 12 950 |
| scroll to an edge | 18 800 | 5 700 |

`HeldStartTest`:
- asserts `WINDOW_READS == 3`;
- now also requires every listed action to start when the executor's own waits before the prompt come out of the second allowed to open it. Those waits are the window in front and the start, 600 ms. The variable-speed drag passes with 80 ms to spare.

### Round 3 verification

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0. The results XML has 104 suites, 1062 tests, 0 failures, 0 errors and 1 skipped. That is 2 more than round 2: `SystemScreenWiringTest` +1 and `AppAccessActionsTest` +1. `app-debug.apk` was built, and the forbidden scan was clean (12 needles).
- The server tests ended at 462 tests, 462 passed, 0 failed. `npx tsc --noEmit -p .` was clean.
  - The first full run had 1 failure out of 462, in `phone-relay.test.ts`: "a hub handing over its port ends the drain at once...". It is a timing wait (`until(...)`) in a test whose code no commit in this task touches. `vendor/fsb/mcp` is unchanged since `854b8a0`.
  - The file alone then gave 45 tests, 45 passed, and a second full run passed all 462.
- Gates from `d9e90a4` to HEAD:
  - no added line holds "data" followed by "Sync" or the all-packages permission;
  - no emoji;
  - `OverlayBadge.kt`, `VaultController.kt`, `VaultKeyWrap.kt`, `ConfirmationActivity.kt`, `shell/Vault*`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched since `e65dc51`;
  - the service diff touches none of the touch-interaction, `deviceUiVisible`, `onRefusal` or stop lines;
  - no commit has a trailer.
- The count of removed DEVICE-GAP lines against `e65dc51` is still 3.
- No phone, emulator or adb was used.

### For landing, round 3

A read-only `git merge-tree` of HEAD (`2b61176`) and j18's `67de568` now conflicts in three files: the service and `DEVICE-GAP.md`, as before, and `PlatformGestureSink.kt`.

- **The new conflict.** It is one hunk at the top of `dispatch`. j18 adds `if (!beforeGesture()) return false` above the old `val seen = generation`, a line this round removed, because `seen` is now a parameter. Resolve it by keeping j18's `beforeGesture` line and dropping `val seen = generation`.
- **j18's pin.** `ProtectedSessionWiringTest.gesturesAskTheSessionFirst` still holds after that resolution: `surfaceProtected` comes before `beforeGesture`, and both come before `hold`.
- **Unchanged.** The service's only conflict is still `dispatchObservation`, and the two j18 pins (`:31`, `:39`) still need pn4's text.

---

_Fixed: 2026-12-17T02:45:46Z (round 1), 2026-12-17T03:21:31Z (round 2), 2026-12-17T03:51:28Z (round 3)_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 3_
