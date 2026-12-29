---
phase: 12-onboarding
fixed_at: 2026-12-23T00:18:30Z
review_path: .planning/phases/12-onboarding/12-REVIEW.md
iteration: 3
fix_passes: 4
findings_in_scope: 30
fixed: 30
skipped: 0
status: all_fixed
---

# Phase 12: Code Review Fix Report

**Fixed at:** 2026-12-22T21:08:01Z (pass 1), 2026-12-22T21:48:45Z (pass 2a), 2026-12-22T22:34:48Z (pass 2b), 2026-12-22T23:27:45Z (VG-01, after verification), 2026-12-23T00:18:30Z (RG-01, SB-01 and DF-01, after the emulator check)
**Source review:** .planning/phases/12-onboarding/12-REVIEW.md
**Iteration:** 1, fix pass 1 (the stage half), fix pass 2a (the pairing flow and the bridge) and fix pass 2b (the camera question, the shell, the comments, the tests, and X-01). Iteration 2, fix pass 3: VG-01, the verifier's one gap (`12-VERIFICATION.md`), fixed after verification. Iteration 3, fix pass 4: RG-01, SB-01 and DF-01, found by the emulator check after the review fixes (`.context/onboarding-check/review/RESULTS.md`).

## Summary

- Findings in scope: 30. That is the review's 25 (fix scope "all"), X-01, VG-01, RG-01, SB-01 and DF-01. X-01 is not in the review: the orchestrator added it for pass 2b. VG-01 is not in the review either: it is the verifier's one gap, fixed in iteration 2. RG-01, SB-01 and DF-01 are the emulator check's: a regression that WR-05's first fix caused, and two smaller defects, fixed in iteration 3.
- Fixed in pass 1: 9. These are the stage half: CR-01, CR-02, WR-01 to WR-05, IN-01 and IN-02.
- Fixed in pass 2a: 7. These are CR-51, WR-51, WR-52, IN-53, IN-54, IN-56 and IN-57. IN-59 is partly fixed: its parts that go with CR-51 and WR-52 landed with them.
- Skipped: 0.
- Fixed in pass 2b: 10. These are X-01, WR-53, WR-54, WR-55, WR-56, IN-51, IN-52, IN-55, IN-58 and the rest of IN-59.
- Fixed in iteration 2: 1. That is VG-01. See "VG-01 (after verification)" near the end.
- Fixed in iteration 3: 3. These are RG-01, SB-01 and DF-01. See "After the emulator check (RG-01, SB-01, DF-01)" at the end.
- Status: all 30 fixed. Several need the device check below, and the ones marked "logic" need a person to confirm the rule as well.

Pass 1 worked in place on `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress`, from `9e11a06`, with one commit per finding (CR-01 also has a docs commit). It used no worktree, temp branch, stash or merge, and no device was touched. Every commit was checked with `git log -1 --format=%B`: none carries a trailer.

The new tests for CR-01, CR-02 and WR-01 were each run once on the code before the fix, and each failed there (details below).

Pass 2a worked in place on the same branch, from `818ee01`, with one commit per finding (CR-51 also has a docs commit, D-24). It used no worktree, temp branch, stash, merge, rebase or amend, and no device or emulator was touched. Nothing under `vendor/fsb/mcp` changed; `bridge.ts` and `lan-listener.ts` were only read. `.planning/STATE.md` and `.planning/ROADMAP.md` were not edited. Every commit was checked with `git log -1 --format=%B`: none carries a trailer.

The new tests for CR-51, WR-51 and WR-52 were each run once on the code before the fix, and each failed there. IN-53's new test was run on the old code too and failed there (details below).

Pass 2b worked in place on the same branch, from `de2a4f7`, with one commit per finding, except as follows:
- X-01 also has a docs commit (D-24).
- WR-56 has three commits, because of one mistake. Its change was first committed as `0029410` under WR-54's message: the new message file could not be written, so the commit took the file's previous message. With no amend or rebase allowed, `fb41644` backs that commit out, and `862d919` commits the same change under WR-56's own message. The tree under `android/` at `862d919` is the same as at `0029410`, which was checked with `git diff`. The back-out and the second commit were made with `git apply`, then `git add` of the eight paths and a plain `git commit`.

Pass 2b used no worktree, temp branch, stash, merge, rebase or amend, and no device or emulator was touched. Nothing under `vendor/fsb/mcp` changed. `.planning/STATE.md` and `.planning/ROADMAP.md` were not edited. Every commit was checked with `git log -1 --format=%B`: none carries a trailer.

The new tests for X-01, WR-53, WR-54 and WR-56 were each run once on the code before the fix, and each failed there. IN-55's new test was run on the old rule too, and it failed there as well (details below).

| Finding | Severity | Status | Commits |
|---|---|---|---|
| CR-01 | critical | fixed: requires human verification (device check) | a75d902, 2f1fd12 |
| CR-02 | critical | fixed: requires human verification (device check) | 9fd7697 |
| WR-01 | warning | fixed: requires human verification (device check) | d1df37c |
| WR-02 | warning | fixed, through CR-01 and WR-05 | a75d902, fdec82b |
| WR-05 | warning | fixed: requires human verification (device check). Its first fix caused RG-01, which replaced it | fdec82b, then 2c64e07 (RG-01) |
| WR-03 | warning | fixed | a1656af |
| WR-04 | warning | fixed | 8278f5d |
| IN-01 | info | fixed | a7791a9 |
| IN-02 | info | fixed | 223ad5f |
| CR-51 | critical | fixed: requires human verification (logic, device check) | c30ec04, e243e6a |
| WR-51 | warning | fixed: requires human verification (logic, device check) | 13b01a6 |
| WR-52 | warning | fixed: requires human verification (logic, device check) | 8c6727b |
| IN-53 | info | fixed | 2355a88 |
| IN-56 | info | fixed: requires human verification (device check) | 5c87569 |
| IN-57 | info | fixed | ff8cf4e |
| IN-54 | info | fixed: requires human verification (logic, device check) | de2a4f7 |
| IN-59 | info | fixed: its parts that go with CR-51 and WR-52 in pass 2a, the rest in pass 2b | c30ec04, 8c6727b, e1d6c33 |
| X-01 | added (not in the review) | fixed: requires human verification (logic, device check) | f4947ee, deba526 |
| WR-53 | warning | fixed: requires human verification (logic, device check) | acb1907 |
| WR-54 | warning | fixed: requires human verification (logic, device check) | 81f8f2f |
| WR-55 | warning | fixed: requires human verification (logic, device check) | deb8378 |
| WR-56 | warning | fixed: requires human verification (logic, device check) | 862d919 (0029410 and fb41644, see above) |
| IN-55 | info | fixed: requires human verification (logic, device check) | 6d00d13 |
| IN-58 | info | fixed: requires human verification (device check on Android 11 or 12) | a2c5ebc |
| IN-51 | info | fixed (comment; the migration is unchanged) | 58d4eeb |
| IN-52 | info | fixed (comments) | 45e3182 |
| VG-01 | verification gap (not in the review) | fixed: requires human verification (logic, device check) | 3fdf17a, a398642 |
| RG-01 | regression from WR-05 (emulator check) | fixed: requires human verification (device check) | 2c64e07 |
| SB-01 | emulator check | fixed: requires human verification (logic, device check) | e338615 |
| DF-01 | emulator check | fixed: requires human verification (logic, device check) | 204dd25 |

### Checks at the end of pass 1

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: exit 0.
  - 1673 tests in 148 classes: 0 failures, 0 errors, 1 skipped (`LanInteropTest`). Before this pass there were 1669.
  - The 4 new tests are `OnboardingPlaneTest` (2), `OnboardingFlowTest.leavingDoneClosesExploreSoItsHoldEndsThere` and `OnboardingTypeTest.theFitMeasuresATightLineAsItIsLaidOut`. `OneScreenTest`'s onboarding test was replaced one for one.
  - `app-debug.apk` was rebuilt.
- `node android/check-forbidden.mjs`: "forbidden scan clean (12 needles)", exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0.

### Checks at the end of pass 2a

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: exit 0.
  - 1691 tests in 150 classes: 0 failures, 0 errors, 1 skipped (`LanInteropTest`). After pass 1 there were 1673 in 148.
  - The 18 new tests:
    - `BridgePairWithdrawTest` (new, 3) and `BridgePairRefusedTest` (new, 3).
    - `OnboardingFlowTest` (5): `aPairingInFlightTakesItsAnswerAndOnlyThen`, `aBindingThatLandsBehindASkippedDoneMakesItThePairedDone`, `fsbOffAtAllowGoesBackToAccessWithTheCodeKept`, `onlyAFreshReadOrAFreshPairingMovesOnByItself` and `aCodeTheComputerRefusedShowsExpiredNotLost`.
    - `OnboardingWiringTest` (5): `allowWithFsbOffGoesBackToAccessInsteadOfSavingACode`, `onlyTheReadAndThePairingArmTheAdvance`, `theOwnersPauseEndsOnlyOnceTheCodeGoesOut`, `aCodeThatCannotBeSavedEndsNoProcess` and `theComputersRefusalReachesAllowApartFromNoAnswer`.
    - `OnboardingModelTest.aCodeThatCannotBeSavedLeavesAllowToBeTappedAgain` and `HandsetStateTest.pairingsAndUnpairsOnSeveralThreadsLoseNoCount`.
  - Changed, not new: `OnboardingModelTest.forgetAndResetDropTheCode` is now `dontPairWithdrawsThePairingAndForgetAndResetDropTheCode`; the pins in `OnboardingWiringTest.pagesKeepOnlySafeValuesAndWriteTheFlagAtDone` and `ShellScreenTest.anUnpairLandsOnOverviewFromAnyTab` follow the new code; the reset checks in `OnboardingModelTest` and `HandsetStateTest` cover `pairRefused`.
  - `app-debug.apk` was rebuilt.
- `node android/check-forbidden.mjs`: "forbidden scan clean (12 needles)", exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0.

### Checks at the end of pass 2b

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: exit 0.
  - 1705 tests in 153 classes: 0 failures, 0 errors, 1 skipped (`LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`). After pass 2a there were 1691 in 150. Every result file is from this run.
  - The 14 new tests:
    - `OnboardingLeaveTest` (new, 3): X-01.
    - `CameraAskTest` (new, 2): `theQuestionClosesByItselfAtTheNotificationAsksLimit` (WR-54) and `aDismissedPromptIsAskedAgainAndOnlyARefusalAfterARefusalIsForGood` (IN-55).
    - `StartedScreensTest` (new, 3): WR-56.
    - `ConsentShellTest` (3): `aSecondCameraAskWaitsForTheFirstAnswer` (WR-53), `everyLaunchOfTheAppReachesAnOpenScreenInPlace` (WR-56) and `aCameraDismissedIsAskedAgain` (IN-55).
    - `OnboardingWiringTest.aCameraThatNeverOpensReachesFail` (WR-55), `ScreenCaptureTest.beforeAndroid13AFrozenPairingCodeKeepsTheWindowSecure` (IN-58) and `HandsetStateTest.aBindingUnpairedBeforeTheFlagExistedDoesNotCount` (IN-51).
  - Changed, not new:
    - `OnboardingWiringTest.pagesKeepOnlySafeValuesAndWriteTheFlagAtDone` (X-01).
    - `ConsentShellTest.cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt` (WR-54 and IN-55).
    - `AppAccessStopsTest.aWindowComingToTheFrontOnlySuppressesTheBadge` (WR-56 and IN-59).
    - `BrandFoldParityTest.onlyAFreshLaunchPlaysTheSplashAndTheScreenUnderItStaysShut` and `IndicatorTest.theAgentNotificationHasARedKillOnItsLineIsImmediateAndComesBackAfterASwipe` (WR-56).
    - `ScreenCaptureTest.theVaultIsTheOnlyScreenTheOwnerCannotCapture` (IN-58).
    - `HandsetStateTest.restoreMigratesAStoredBindingOnce` (IN-51).
    - `ShellScreenTest.anUnpairLandsOnOverviewFromAnyTab` (IN-52).
  - `app-debug.apk` was rebuilt.
- `node android/check-forbidden.mjs`: "forbidden scan clean (12 needles)", exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0.
- No new words were shown, so `strings.xml` and its 13 translations are unchanged.

### For the device check after both passes

These were not run: the orchestrator runs them after pass 2.

- **CR-01.** On a 360 x 640 emulator, compare the five steps with `design/fsb/onboarding/screens/dark/07 Small phone 360 x 640/`. Expected scales:
  - Welcome: .923.
  - Access, Pair, Allow and the paired Done: within a few thousandths of .731, .726, .741 and .843. The device's own font decides the last digit; the design's font gives .736, .729, .742 and .846.
  - The skipped Done: .923.
- **CR-02.** In a window of about 360 x 300 dp (split screen), Access and Allow scroll to their last card, and Pair shows its whole finder.
- **WR-05.** Scroll a step in that window, then leave it and come back. The plane must not jump, on the way out or back.
- **WR-01.** Tap Explore FSB, then press Back within 1.4 s. The onboarding goes back to Allow (to Welcome from a skipped Done) and stays there, and the panel does not open. A Done reached again offers Explore FSB again.
- **WR-03 and WR-04.** The large wordmark's light-up, the glow and the bloom should look as they did. Check the lit mark's letter edges too (see WR-03).

### For the device check, from pass 2a

These were not run either. Each needs a terminal printing a pairing code.

- **CR-51.** Read a code, tap Allow pairing, and leave Allow for Pair at once: by Don't pair, by Back, by a swipe, by Up, PageUp or Shift+Space, and by the rail's Pair tick.
  - Each time, the phone stores no binding from that code, and the computer's `list_browsers` no longer shows it, except in the window under CR-51 below.
  - A phone that was already paired connects again with its old binding.
  - Let a code run out while it shows Pairing, or Skip while it does. A binding that lands afterwards shows the paired Done.
- **WR-51.** On Pair or Allow, turn FSB off (Kill on the agent notification, or in Settings), then tap Allow pairing. The onboarding goes to Access. Once FSB is on again, Pair still shows the code read.
- **WR-52.** From a paired Done, press Back: Allow stays. From Done, tap the rail's Pair tick: Pair stays.
- **IN-54.** Send a code the computer refuses: scan a code another phone already used, or scan a used code again after FSB's app restarted, since its own used-code check is in memory. Allow shows "This code expired" at once, over the cable and over Wi-Fi.
- **IN-56.** Pause the agent, then re-pair with a code already used: the Pause stays. With a fresh code, the Pause ends once the pairing goes out.

### For the device check, from pass 2b

These were not run either. X-01 needs a terminal printing a pairing code, and IN-58 needs an Android 11 or 12 emulator (API 30 to 32).

- **X-01.** Read a code and tap Allow pairing.
  - Let the code run out while it shows Pairing, then tap Scan a fresh code.
  - Over Wi-Fi, make the pairing Lost, then press Back.
  - Each time, the phone stores no binding from that code, and the computer's `list_browsers` no longer shows it, except in CR-51's window.
  - From a paired Allow, Back still keeps the binding.
- **WR-53.** On Pair, with the camera not allowed yet, tap Scan code twice quickly. One prompt shows. Allow goes live, and nothing shows Shut under the prompt.
- **WR-54.** From Shut, tap Open settings, then go Home from App info.
  - For 10 minutes, the agent's calls are refused with FSB's own-screen words.
  - After 10 minutes they are not.
  - Coming back to FSB before then closes the question at once, as before.
- **WR-55.** Start a scan while another app holds the camera, or with the camera disabled by policy. Pair shows "Could not start the camera." with Try again. Once the camera is free, Try again binds it again.
- **WR-56.**
  - **The tap.** During the onboarding, on Pair with a code read and on Allow while Pairing, pull down the shade and tap the agent notification. The onboarding stays on its step with its code and its pairing. While it shows, the agent stays refused (D-20).
  - **The stopped notification.** Do the same with it.
  - **Over the prompt.** Tap the agent notification while the camera prompt is open. The prompt closes, and Pair shows Allow camera, not Open settings (with IN-55).
  - **After an update.** Install this build over an older one that has a notification showing. A tap on the new agent notification does not start the screen again: its request code is new.
- **IN-55.** Start with the camera never asked, as on a fresh install.
  - Tap Scan code and dismiss the prompt (a tap outside it, or Back). Pair shows Allow camera, and a tap on it shows the prompt again.
  - Refuse once: Allow camera. Refuse again: Open settings.
  - Turn the camera off in App info first, then refuse it once in the prompt: Open settings.
- **IN-58.** On API 30 to 32:
  - Read a code (Found) or a bad one (Bad), then open Recents. The card is blank, and a screenshot is refused while the frozen frame is held.
  - After Scan again on Pair, or once the flight to Allow has landed, screenshots work again.
  - On API 33 and later nothing changes: the card is blank, and the owner can take a screenshot of Pair.

## Fixed Issues

### CR-01: Steps on a phone narrower than 384 dp are drawn at the wrong scale (K-1)

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`
- `.planning/phases/12-onboarding/12-UI-SPEC.md`

**Commits:** a75d902 (fix), 2f1fd12 (docs)

**Applied fix:**
- **`planeScale`.** Added `planeScale(space, width, designWidth, smallest, least)` next to `PlanePolicy`, with `DESIGN_WIDTH = 384.dp`. It computes `s = min(1, Wc / Wd, Hc / least(Wc))` and falls back to `OneScreen.fitSize` below `smallest`.
- **`PlanePolicy`.** It computes the design's column width as `(DESIGN_WIDTH - pads.start - pads.end).roundToPx()`: 312 on Welcome and Done, 324 between. It calls `planeScale(space, width, design, smallest)` and lays the column out at `Constraints.fixed((width / size).roundToInt(), (space / size).roundToInt())`. The width cap always applies, so the skipped Done draws at .923 on a 360 dp phone.
- **Left unchanged:** `fitSize` and the Overview.
- **Tests.** `OneScreenTest.onboardingSmallPagesFitAsDrawn` is replaced by the review's width-dependent `onboardingStepsScaleAsTheSmallPagesDraw`. The `OnboardingWiringTest` pin `fitSize(space, width, smallest)` is now `planeScale(space, width, design, smallest)`. Two more pins hold the design-width line and the rounded `Constraints.fixed`.
- **UI-SPEC.** The fit step (step 2) now states `planeScale`'s rule with `fitSize` as its fallback, and step 3 says the sizes are rounded. The check table now has columns for the column's height at `Wc`, `Wc / Wd`, `Hc / height`, the scale and the laid-out size, so it agrees with the rule. A row for the skipped Done was added: .923, by width, laid out at 312 x 494. The "Reused, unchanged" list now names `fitSize()` as `planeScale()`'s fallback.

**Before the fix:** `planeScale` did not exist yet, so the new test was run against a stand-in `planeScale` that returned `fitSize(space, width, smallest, least)`, the rule `PlanePolicy` used. It failed at the first case, Welcome: `expected:<0.923> but was:<0.954023>`. The stand-in was replaced by the real function before the commit and was never committed.

**Beyond the review's text:**
- **The rounding comment.** The review's comment said `288 / (288f / 312)` can come out at 311.99. In float32 that case divides back to exactly 312.0, and so do the 360 dp phone's columns (288 over 312, and 300 over 324) at densities 1, 2, 3 and 4. The code comment now cites a case that really does lose a pixel: Access on a 336 dp phone at density 3, where `828 / (828f / 972)` is 971.99994.
- **`12-CONTEXT.md` is not changed.** D-10 there still says "Use `fitSize()` from `OneScreen.kt`". It was left as the decision record; the UI-SPEC now carries the rule. Say if D-10 should be amended as well.

### CR-02: When nothing fits, Welcome, Access, Pair and Allow are crushed instead of scrolling

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingPlaneTest.kt` (new)

**Commit:** 9fd7697

**Applied fix:**
- **The fallback.** When the fit is null, the column is measured with `minHeight = maxOf(space, column.minIntrinsicHeight(width))`, the review's fallback. The plane keeps its existing scroll.
- **Visibility.** `PlanePolicy` and `PlanePads` went from private to internal, so the test can measure a plane. Nothing else about them changed.

**Before the fix:** `aStepTooTallForTheSmallestSizeScrollsWholeInsteadOfBeingCrushed` failed on the old fallback with `expected:<Constraints(minWidth = 300, maxWidth = 300, minHeight = 700, maxHeight = Infinity)> but was:<Constraints(minWidth = 300, maxWidth = 300, minHeight = 158, maxHeight = Infinity)>`. The column got the view's 158, not the 700 its content needs.

**Beyond the review's text: how the test works.** The stack has no Robolectric or Compose test harness, so a real `Column` cannot be laid out in a unit test. `OnboardingPlaneTest` instead measures the real `PlanePolicy` through a plain `MeasureScope`, with a stand-in column.
- The stand-in follows the rule in Compose's `RowColumnMeasurePolicy` for weights under an unbounded maximum height: a Column shares out its least height among its weights. The review cites this rule (`targetSpace`).
- The test also checks CR-01's layout. At 360 x 640, Welcome is laid out at `Constraints.fixed(312, 540)` and Access at `(410, 681)`.

### WR-01: Explore FSB opens the panel 1.4 s later even after the person has left Done

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** d1df37c

**Applied fix:**
- **The flow.** `Onboarding.move()` now clears `opened`. That one field is the only change to `move()`, which leaves room for pass 2's `advance` (WR-52).
- **The hold.** `DoneStep` keys `ExploreHold` on `flow.opened && flow.step == ObStep.Done`.
- **Tests.** A flow test covers Back, the rail, a slide, and a skipped Done's Back. It also checks that Done's no-op `next()` keeps `opened`. A wiring pin holds the hold's key, which the flow test cannot reach.

**Before the fix:** the new flow test failed at the review's own assertion, `assertFalse(Onboarding(step = ObStep.Done).open().back().opened)` (OnboardingFlowTest.kt:260).

**Note:** `VastMark` is keyed on `opened`, so leaving Done after Explore FSB now also turns the large wordmark dim at once, while Done flies away. The design never clears `opened`, but its prototype has no panel to open. Since DF-01 (after the emulator check), a Done that is left keeps what it showed, so the mark now stays lit, and the button says "FSB is running", while Done flies away. The hold itself still ends with the step.

### WR-02: The onboarding's fit test cannot fail, and two wiring pins hold the bugs in place

**Files modified:**
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commits:** a75d902 (with CR-01), fdec82b (with WR-05)

**Applied fix:** this finding needed no commit of its own; the work landed with CR-01 and WR-05.
- **The fit test.** It is now the width-dependent `planeScale` test, which fails on the old rule (CR-01).
- **The two pins.**
  - `fitSize(space, width, smallest)` became `planeScale(space, width, design, smallest)` (CR-01).
  - `if (live) Modifier.verticalScroll(scrolls[i]) else Modifier` became `.verticalScroll(scrolls[i], enabled = live)`, placed after `inert()` (WR-05). That pin was replaced in RG-01: see the note under WR-05.

### WR-05: A plane's scroll offset is dropped and restored at the start of each flight

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** fdec82b

**Applied fix:**
- **The scroll.** Every plane now carries `.verticalScroll(scrolls[i], enabled = live)`. `inert()` stays before it in the chain, so it clears the scroll's semantics on the planes not in focus.
- **The pin.** The wiring pin checks three things:
  - the enabled scroll is present;
  - it comes after `else Modifier.inert()`;
  - the old toggle is gone.

**Note:** every plane now also has the scroll's own clip. That clip sits at the plane's bounds, which are the window's, so it cuts nothing the stage's `clipToBounds` did not. Each plane also gets its own idle overscroll effect. No visible change is expected.

**After the emulator check: this first fix caused RG-01.** The note above was right about drawing and wrong about input.
- **What went wrong.** A scroll with `enabled = false` still carries its drag node and its overscroll's pointer-input node; `enabled` only stops them acting. The planes flown past sit above the plane in focus (z 4 over 3). So after Welcome, every touch on the stage went to a plane flown past, and no control or scroll answered it.
- **What replaced it** (2c64e07): `.then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i]))`.
  - The plane in focus takes the scroll.
  - The others take `heldScroll`, a layout and a clip that place the content where the scroll would at the same offset, with no input, key, focus or semantics node.
  - WR-05's goal holds: each plane keeps its `ScrollState`, and is held at the offset it was left at, so nothing jumps when its flight starts or comes back.
  - WR-05's pin is replaced by `OnboardingWiringTest.noPlaneOffFocusTakesATouch`.
- See RG-01 under "After the emulator check (RG-01, SB-01, DF-01)" at the end.

### WR-03: The large wordmark's light-up recomposes Done's mark every frame for 1.4 s

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** a1656af

**Applied fix:** the review's shape. The mark is drawn in one fixed colour inside its own offscreen layer and tinted in draw with `drawRect(Color(CssMotion.mix(dim, bright, lit.floatValue)), blendMode = BlendMode.SrcIn)`. `lit` is now read only in draw. `OnboardingFramesTest` and `OnboardingParityTest` pass unchanged; neither pins this code. Two wiring pins hold the draw-time tint.

**Beyond the review's text, to keep the drawn result identical:**
- **The tint layer spans the box's full width.** In the review's snippet it was the mark's own size. An offscreen layer clips at its bounds, and the B's box reaches .15 em past the mark's layout width. A full-width layer has the same bounds as the existing outer layer, so it clips nothing new.
- **The mark is drawn in `palette.ink`, not white.** `SrcIn` keeps only the letters' coverage, so the base colour never shows. But Android shapes glyph edges by the paint colour's luminance (alpha aside). The resting colour, `dim`, is `ink` at 10%, so drawing in `ink` keeps the resting mark's letter edges as they were, in both palettes.
- **One small difference remains: the letters' edges while the mark is lit.** The old code drew the letters in the lit colour itself, so their edges were shaped by that colour's luminance. They are now shaped by `ink`'s at every stage of the light-up. At most this changes how strong the letters' edge pixels are, and the device check should look at it. The review's shape (one fixed colour, tinted in draw) cannot avoid this for any one colour; `ink` makes the resting mark exact.

### WR-04: The glow and the bloom build a new gradient shader every frame

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 8278f5d

**Applied fix:**
- **Glow.** It builds its box and its `Brush.radialGradient` once per size in `drawWithCache`. Each frame runs only the same transforms, clip and `drawCircle` as before.
- **Bloom.** It caches one gradient at its full 430 dp radius, centred at the origin. Each frame draws it with `translate(middle)` and then `scale(.3 + .9v)` about the origin: the same circle and stops as before.
- **Unchanged:** the drift and the cue values are still read in draw only. `OnboardingFramesTest` and `OnboardingParityTest` pass unchanged.

**Pins:**
- **Updated:** `OnboardingWiringTest` pinned the old bloom code as text, `if (host.calm) return@drawBehind`. It now reads `return@onDrawBehind`.
- **Added:** a structural pin checks that each gradient is made inside `.drawWithCache {` before `onDrawBehind {`.
- **Kept:** the two gradient pins' text is unchanged.

**Not changed, and minor:**
- The glow still makes a small `GlowPose` per frame.
- `VastMark`'s `DstIn` fade still builds its vertical gradient each time its layer redraws. That happens during the light-up and flights, not every frame.

Neither is part of the review's fix.

### IN-01: The fit measures H2 and Done headings taller than they are laid out

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingTypeTest.kt`

**Commit:** a7791a9

**Applied fix:**
- **The modifier.** `cssLineBox` is now a `LayoutModifier`, `CssLineBox`. Its measure is unchanged, and it overrides `minIntrinsicHeight` and `maxIntrinsicHeight` with `CssLines.boxHeight(height, line)`.
- **`boxHeight`.** It returns the whole lines in the height Compose would lay out: `height / ceil(line)` lines. Compose's pad is the font's height over a line's, which is less than a line, so it is never counted as one. For text with nothing padded on, it returns the height as it is.
- **Tests.** A new `OnboardingTypeTest` case checks `boxHeight` against `CssLines.box` for one to four lines and for the known `.h2`, `.end .h2` and wordmark cases. A pin holds the two intrinsic overrides.
- **Re-runs after the change:** CR-01's test (`OneScreenTest`), `OnboardingPlaneTest` and `OnboardingTypeTest` all pass.

**Simpler route than the review's, and why:** the review suggested subtracting the overhang computed from `Paint.fontMetrics`. The intrinsic height here instead uses the same arithmetic the measure already uses, without baselines:
- It needs no typeface resolution for the 800-weight system sans.
- It removes exactly the pad Compose added. That includes the taller metrics of a fallback font in a translation, such as Devanagari, which the primary font's `fontMetrics` would miss.
- It is a `LayoutModifier`, as `OneScreen.kt`'s `Between` and `Trim` are, rather than a `LayoutModifierNode`.

### IN-02: `cssShadow` duplicates `obShadow`

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 223ad5f

**Applied fix:**
- **The rail label.** `RailLabel` calls `obShadow(palette.lift, 8.dp)`.
- **Removed:** the private `cssShadow`, and its now unused `BlurMaskFilter` import.
- **The pin.** A wiring pin holds the one shadow and checks that no `cssShadow` remains.

### CR-51: "Don't pair" and every other exit from a pairing in flight leave it running; a late binding goes live while the onboarding shows Pair

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgePairWithdrawTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`
- `.planning/phases/12-onboarding/12-CONTEXT.md` (D-24)

**Commits:** c30ec04 (fix), e243e6a (docs)

**Applied fix:** the decided option (b), withdraw.
- **The bridge.** `BridgeClient.cancelPair()` withdraws only the pairing's own socket: the generation `openPair` opened, before its `device:paired` was read (`pairingGeneration`).
  - It runs `unbind()`, which moves the generation on, so the A-IN-01 fence drops a `device:paired` that lands later. Nothing is sent on the pairing socket; it is closed with 1000.
  - Then `reconnectNow()` dials a binding from before.
  - It answers false, and touches nothing, when no such pairing is in flight: none was opened, it closed, its `device:paired` was read, or the client was stopped.
- **The service.** `cancelPair(sentVersion)` deletes `fsb-pending-pair` at once, on the main thread. Then, on the observation thread as Unpair's work is, it asks the bridge to withdraw. When the bridge had nothing to withdraw and a binding has landed since Allow sent the pairing, it runs the existing `unpair()`.
- **The model.** `OnboardingModel.withdraw(cancel)` sits beside `forget()`. It calls `cancel(sent)` when a pairing was sent, then forgets.
- **The leave hook.** `OnboardingPages`' one leave hook withdraws when the step goes from Allow to Pair while `pair == Busy`, and otherwise forgets as before. With no service running, `withdrawPairing` deletes the saved code, which is the whole withdraw.
  - Hooks run in `OnboardingHost.update` before `flow` changes, so the hook still reads Allow's pairing.
  - Every route from Allow to Pair goes through `update`: Don't pair and system Back (`back()`), a swipe (`settle()`), Up, PageUp and Shift+Space, the rail's Pair tick (`railTo`) and a rail slide (`slideTo`).
- **Exits where the person did not decline.**
  - Allow's answer moved into the flow as `Onboarding.answered(...)`, which also takes a binding while the pairing is `Expired`.
  - `pairing(Done)` clears `skipped`, so a binding that lands while a skipped Done shows brings the paired Done.
  - Skip does not withdraw.
- **D-24.** Added to `12-CONTEXT.md` after D-23, adjusted to what was built. It names the one leave hook, the saved code as the whole withdraw without the service, the window below, and that Skip, and Scan a fresh code after the code expired, do not withdraw.

**Before the fix:** the new and updated tests were run against stand-ins of today's behaviour, and 7 failed:
- The stand-ins: a bridge `cancelPair()` that answered true and did nothing, `withdraw` as `forget()`, and `answered` with today's Busy-only rule.
- `BridgePairWithdrawTest.aWithdrawnPairingStoresNothingWhenItsAnswerLandsLate`: `expected:<1000> but was:<null>`. The pairing socket was never closed.
- `BridgePairWithdrawTest.aWithdrawnRePairDialsTheBindingFromBeforeAgain`: `expected:<2> but was:<1>`. The pairing's session never ended.
- `BridgePairWithdrawTest.onlyThePairingsOwnSocketIsWithdrawn`: a withdraw was reported with nothing opened.
- `OnboardingFlowTest.aPairingInFlightTakesItsAnswerAndOnlyThen`: `expected:<Done> but was:<Expired>`.
- `OnboardingFlowTest.aBindingThatLandsBehindASkippedDoneMakesItThePairedDone`: `skipped` stayed true.
- `OnboardingModelTest.dontPairWithdrawsThePairingAndForgetAndResetDropTheCode`: `expected:<[5]> but was:<[]>`.
- `OnboardingWiringTest.pagesKeepOnlySafeValuesAndWriteTheFlagAtDone`: the withdraw pin was absent.
- A throwaway check, deleted and never committed, confirmed K-2 itself. A `device:paired` delivered after the stand-in's "Don't pair" wrote its secret: `expected:<null> but was:<late-secret>`.

The stand-ins were replaced by the real code before the commit and were never committed.

**Beyond the review's text:**
- **`pairingGeneration` is cleared when `device:paired` is read.** So `cancelPair()` answers false once the pairing has landed, even before `openAuth` moves the generation, and the service then ends that binding with `unpair()`.
- **The landed-binding test.** The service uses `OnboardingFlow.paired(bound, version, sent)`, the rule Allow uses for Paired, rather than a bare `bindingVersion > sent`. An Unpair's version bump alone therefore starts no second Unpair.
- **`unpair()` runs from the observation thread**, inside the posted work, as in the review's code. It posts its own work, and `cancelInFlight()` is safe from any thread.
- **The windows the fix cannot cover:**
  - **The decision's window.** When the computer wrote `device:paired` before the phone's close reached it, the computer keeps listing a binding nobody holds until it expires. There is no new frame and no server change, and nothing is sent as `device:unpaired` on a pairing socket.
  - **Scan a fresh code after expiry.** As decided, Scan a fresh code from Expired (a code that ran out while Pairing) only forgets. The computer takes a code until it expires, and the phone shows Expired 5 s after that, by its own clock. So an answer slower than that, or a computer clock behind the phone's, can still land. Pair would then show nothing read while the phone is bound, until the next Allow replaces the binding.
  - **The rail to Access or Welcome.** Leaving Allow that way keeps the pairing, by design. It shows the truth when it lands.

### WR-51: Allow with FSB switched off saves a code nobody will send, shows Pairing, then "This code expired"

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 13b01a6

**Applied fix:** the review's.
- `allow()` checks `running == null && !fsbOn(context)` before the model is asked. It then runs `host.update { it.fsbOff() }` and returns, so no code is saved and no Pairing shows.
- `Onboarding.fsbOff()` is `copy(on = false).go(ObStep.Access)`. Access waits for FSB, and the code read stays, so Pair shows it once FSB is on again.
- The model's KDoc no longer says that Access already turned FSB on.

**Before the fix:** the flow test ran against a stand-in `fsbOff()` that did what today's tap does, show Pairing. It failed with `expected:<Access> but was:<Allow>`. The wiring pin failed on the old `allow()`, which had no FSB check before `model.allow(`.

**Beyond the review's text:** the transition is a named `Onboarding.fsbOff()`, so the flow test can hold it. `OnboardingAllow.kt`'s file header also names this route; that line changed in IN-57's commit.

### WR-52: Back from a paired Done (and the rail to Pair or Allow) flies back to Done by itself

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 8c6727b

**Applied fix:**
- **The flag.** `Onboarding` has an `advance` flag beside `opened`. Both are kept, and every `move()` clears both.
  - `found()` sets it.
  - `pairing(state)` sets it to `state == Done` while Allow is the step, so any other pairing state clears it.
- **The advances.** Pair's and Allow's 900 ms advances require the flag before the delay and after it.
- **Tests.** `onlyAFreshReadOrAFreshPairingMovesOnByItself` covers:
  - Back from a paired Done lands on Allow, paired, and does not arm the advance;
  - the rail's Pair tick from Done keeps the code read and arms neither advance;
  - a slide does the same;
  - a new read arms it again.
- **Pins.** A wiring pin holds both conditions.

**Before the fix:** both new tests ran against a stand-in `advance` that was always true, which is today's behaviour: the state alone arms the advance. The flow test failed at its first disarm check, a read moved past by hand (`OnboardingFlowTest.kt:295`). The wiring pin on `flow.advance` failed too.

**Beyond the review's text:** `pairing(Done)` arms the flag only while Allow shows. With a single flag that any `pairing(Done)` sets, a binding that lands while Pair shows would arm Pair's advance. That can happen when Allow was left by the rail through Access while Pairing, then Pair reached again. The flow test covers that route.

### IN-53: Binding and Unpair counters are read-modify-write across threads

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`

**Commit:** 2355a88

**Applied fix:** the review's. `bindingVersion.update { it + 1 }` in `paired()` and `unpaired()`, and `unpairs.update { it + 1 }`.

**Tests:**
- **The new test.** `pairingsAndUnpairsOnSeveralThreadsLoseNoCount` runs eight threads that pair and unpair 5,000 times each. Each pairing thread has its own in-memory preferences, so only the counters are shared.
- **On the old code** it lost about half the bumps: `expected:<40000> but was:<19625>`, then `19780`. It passes on the new code, three runs in a row.
- **The pin.** `ShellScreenTest` pinned the old `unpairs.value = unpairs.value + 1` text; it now pins `unpairs.update { it + 1 }`.

**Not changed:** `UsageMeter`'s `changes.value = changes.value + 1` has the same shape. It is outside this finding.

### IN-56: Allow pairing clears the owner's Pause before it knows the code will be sent

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 5c87569

**Applied fix:**
- **The tap.** It now only calls `beginPair`.
- **`beginPair`.** It clears the latch with `if (bridge.openPair(token) != null) pauseLatch.clearFromResumeControl()`. That runs after the dial check and `consume()`, once the pairing socket is open.
- **The saved-code path.** The service pairing with `fsb-pending-pair` as it starts goes through the same `beginPair`, so it is covered too.
- **The pin.** A wiring pin holds four things: the tap clears nothing, the clear comes after `consume`, there is one clear in `beginPair`, and the saved code goes through `beginPair`.

**Before the fix:** the pin failed on the old code, where `allow()` cleared the latch on the tap.

**Beyond the review's text:**
- **Stricter than the review's "after `consume()`".** The latch clears only once `openPair` opened a socket. A pairing that opens none, from a stopped bridge or a Wi-Fi code with no fingerprint, resumes no agent.
- **The order.** The clear runs on the main thread just after `openPair` returns. The agent's first call needs the pairing's answer and a round trip before it can arrive.

### IN-57: The pending code is written on the main thread with no catch

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** ff8cf4e

**Applied fix:**
- **The save.** The tap wraps `PendingPair.save` in `runCatching`. It logs only the error's class name, under the tag `FsbPairAllow`, and tells the model whether the code was kept.
- **The model.** `OnboardingModel.allow`'s `savePending` now answers a Boolean. When the code was not kept, it returns `PairState.Idle` and forgets the pairing's version, so no binding counts as this pairing's. Allow stays as it was and the person can tap again.
- **Words.** No words are shown and none were added. "This code expired" and "Can't find the computer" would both be untrue here.
- **Tests.**
  - The model tests' `savePending` lambdas answer true.
  - A new model test covers a save that fails: it answers Idle, the code stays for a second tap, and there is nothing to withdraw.
  - A wiring pin holds the catch and the one log line, and checks that the line carries no token, dial, fingerprint, message or code.

**Beyond the review's text:**
- **No Expired, no toast.** The review offered `PairState.Expired` or a toast; Idle was the decision.
- **`PendingPair.save` is unchanged.** It still returns quietly, without writing, for a token, dial or fingerprint it refuses. A code that passed `PairingPayload.parse` cannot reach those.
- **The file header.** `OnboardingAllow.kt`'s header now also names WR-51's way back to Access. The commit body says so.

### IN-54: A Wi-Fi code the computer refuses reads as "Can't find the computer"

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgePairRefusedTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** de2a4f7

**The computer's close code** (read only): a refused pairing token is closed with 1008, "Pairing token rejected".
- On the hub: `_acceptDevicePair` calls `_closeDeviceUnauthenticated` (`vendor/fsb/mcp/src/bridge.ts` lines 2446-2449 and 2498).
- On the Wi-Fi listener: `_reject` (`vendor/fsb/mcp/src/lan-listener.ts` lines 382-385).

**Applied fix:** phone side only.
- **The close code.** `SocketEvents.onClosed` now carries it. `OkHttpDeviceSocket` passes the code from `onClosing` and `onClosed`, and null from `onFailure`.
- **The bridge.** A pairing socket closed with `BridgeClient.PAIR_REFUSED` (1008) calls the new `onPairRefused`. Every other close, and every failure, still calls `onPairFailed`.
- **The service.** On a refusal it sets the new `HandsetState.pairRefused`, over the cable and Wi-Fi alike. It is cleared wherever `pairFailed` is: `beginPair`, the model's `read` and `forget`, `paired`, `stop` and `unpaired`.
- **Allow.** `Onboarding.answered(paired, refused, failed)` takes a refusal while Pairing as `expire()`: "This code expired", with the scan starting over. A stored binding still wins, and Lost stays for a pairing nothing answered.
- **Tests.**
  - `BridgePairRefusedTest` covers: 1008 is one refusal and no failure; null, 1000, 1001, 1011 and 1013 stay failures; an authenticated socket closed with 1008, or a withdrawn pairing's late 1008, reports neither.
  - The flow test `aCodeTheComputerRefusedShowsExpiredNotLost` covers the state.
  - Pins on the service and Allow, and reset checks in `HandsetStateTest` and `OnboardingModelTest`.

**Beyond the review's text:**
- **Other 1008s.** The computer also closes a pairing socket with 1008 when it turns the pairing away for another reason. The Wi-Fi listener's `_reject` covers a first frame that is too large or too late, a listener with no hub, and an unknown first frame. The hub also turns away a socket that misses its handshake, and a new Wi-Fi binding that is not live when it is attached. Each is the computer's own refusal, and Scan a fresh code is the remedy, so each shows Expired too.
- **The cable.** `pairRefused` is set there too. A refused cable code now shows Expired at once, not Pairing until its expiry plus 5 s.
- **The Overview.** Its last-try note, "Could not reach the computer on this Wi-Fi. Scan a fresh code.", reads `pairFailed`, so it no longer shows after a refused Wi-Fi code. For a refusal that sentence was untrue, and no new words were added.
- **Still Lost.** 1011 ("Pairing could not be stored") and 1013 ("Too many browsers attached") still show Lost on Wi-Fi. Both leave the code unspent, so neither is Expired. A truer message for them would need new words.
- **The test fakes.** `SocketEvents.onClosed`'s new `code` defaults to null, so the fakes that call it with one argument are unchanged.

### IN-59: The tests pin source text, not behaviour, and two of them enshrine CR-51

**Files modified:** see CR-51 and WR-52.

**Commits:** c30ec04 (with CR-51), 8c6727b (with WR-52)

**Applied fix, its pass 2a parts.** This finding needed no commit of its own; these parts landed with CR-51 and WR-52.
- **The bridge test.** `BridgePairWithdrawTest` uses a fake `DeviceSocket`. It opens a pairing, calls `cancelPair()` and delivers `device:paired`, then checks that no secret or device id was stored and that `onPaired` did not run. It also checks that `cancelPair()` answers false when the current socket is not the pairing's: an authenticated session, a pairing whose answer was read, one that closed, or a stopped client.
- **The two tests that enshrined CR-51.** `OnboardingModelTest` (now `dontPairWithdrawsThePairingAndForgetAndResetDropTheCode`) and the pin in `OnboardingWiringTest.pagesKeepOnlySafeValuesAndWriteTheFlagAtDone` now assert the withdraw.
- **The flow test.** Back from a paired Done stays on Allow (WR-52's `onlyAFreshReadOrAFreshPairingMovesOnByItself`).

**Left for pass 2b:** replacing the source pins that WR-53, WR-54 and WR-56 change, the camera-flag tests and `AppAccessStopsTest`, with behaviour tests.

### X-01: An expired, refused or lost pairing was only forgotten on the way back to Pair (not in the review)

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt` (KDoc)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt` (comments)
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` (the KDoc of `cancelPair` only)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingLeaveTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`
- `.planning/phases/12-onboarding/12-CONTEXT.md` (D-24)

**Commits:** f4947ee (fix), deba526 (docs)

**The issue.** CR-51's leave hook withdrew only while the pairing was Busy. Scan a fresh code from Expired, and Back from Lost, only forgot the code. The computer takes a code until it expires, and the phone shows Expired 5 s after that, by its own clock. So a slow answer, or a computer whose clock is behind the phone's, could still pair the phone while Pair showed nothing read. CR-51's section lists this window under "Scan a fresh code after expiry"; X-01 closes it.

**Applied fix:** as decided.
- **The hook.** It is now a top-level `leavingAllow(host, model, withdraw)`, registered by `OnboardingPages` as before. Going from Allow to Pair, it forgets when the pairing is Done, and otherwise withdraws through CR-51's `model.withdraw`. The model withdraws only what was sent (`sent >= 0`), so the rule is "whenever a code was sent and the pairing is not Done": Busy, Expired, Lost, and Idle with an older code still sent.
- **A paired Allow** (pair Done) still only forgets.
- **Skip** does not withdraw, as before.
- **D-24.** Its last sentence now says that Scan a fresh code after the code expired, and Back from the Lost state, withdraw too.

**Before the fix:** `OnboardingLeaveTest` drives a real `OnboardingHost` and `OnboardingModel` through the hook. It was run against a stand-in `leavingAllow` with the old rule (`if (host.flow.pair == PairState.Busy) model.withdraw(withdraw) else model.forget()`), and 2 of its 3 tests failed:
- `leavingAllowForPairWithdrawsEveryPairingSentThatIsNotDone`: "expired while pairing, back expected:<[5]> but was:<[]>".
- `aCodeReadAgainAfterOneSentRanOutStillWithdrawsTheOneSent`: "expected:<[5]> but was:<[]>".
- The third, `onlyTheWayToPairWithdrawsAndNothingSentIsNothingToWithdraw`, passed, as it should on both.

The stand-in was replaced by the real rule before the commit and was never committed.

**Beyond the decision's text:**
- **The hook was moved out of the composable.** It became a top-level function so that a JVM test can run it. Its registration did not change, and the wiring pin now holds only that registration.
- **Idle with an older code sent** is covered too. That state is reached when a code ran out, the rail went around Allow, and a new code was read.
- **Lost.** On the bridge, a withdraw there does nothing: the pairing socket has closed and is not dialled again. It still deletes the saved code.
- **Expired with a binding landing in the same frame.** The withdraw ends that binding with `unpair()`, as CR-51 does for Busy.

### WR-53: A second camera ask while the prompt is out shows Shut under it

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`

**Commit:** acb1907

**Applied fix:** the review's shape. `ConsentActivity` keeps a per-instance `cameraAsking` flag:
- `requestCamera()` returns at once while it is set.
- It is set before the launch.
- It is cleared first thing in the permission callback, and in the catch of a launch that failed.

Being per instance, a screen that went away cannot block the next one's ask.

**Before the fix:** the new pin `aSecondCameraAskWaitsForTheFirstAnswer` failed on the old code, which had no guard.

**Kept as a source pin:** the guard lives in the activity's `requestCamera` and in its `registerForActivityResult` callback. `ComponentActivity` cannot be built in a JVM test here: there is no Robolectric, and its `LifecycleRegistry` needs a main looper.

**Limit:** the flag is not saved. A configuration change between the tap and the prompt showing could still let a second tap through. Android saves its own in-flight flag across that change and would answer the second request as a cancellation. Once the prompt shows, it takes every touch.

### WR-54: App info's camera question can stay open for hours

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/CameraAsk.kt` (new)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/CameraAskTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`

**Commit:** 81f8f2f

**Applied fix:** as decided.
- **The flag is now a time.** It is the time the question opened (`cameraAskOpenedAt`, `SystemClock.elapsedRealtime()`), read through `CameraAsk.open`.
- **The limit.** `CameraAsk.open` uses the notification ask's own rule, `NotificationAsk.open`, so the question is open until it closes, and for `NotificationAsk.OPEN_MS` (10 minutes) at most.
- **Every place that cleared the flag clears the time.** These are the focus after an answer, `onDestroy`, a launch that failed, and an App info that would not open.
- **Saved state.** The time is carried through `onSaveInstanceState` as the notification ask's is.
- **The service.** `ConsentActivity.awaitingCameraPermission` keeps its name, so `PhoneAccessibilityService`'s reads are unchanged.

**Before the fix:** `CameraAskTest` was run against a stand-in `CameraAsk.open = openedAt > 0L`, the old rule (open until cleared). It failed at "left in App info past the limit". The stand-in was replaced before the commit and was never committed.

**Beyond the decision's text:**
- **The saved key was renamed.** It was "requesting-camera" (a Boolean) and is now "camera-ask-opened-at" (a Long), so a state saved by an older build is never read as the wrong type.
- **The restore.** As the notification ask's does, it sets the time only when one was saved. A fresh screen no longer clears another screen's open question: the old code set the flag to false on every fresh create.
- **A clock earlier than the opening.** Through `NotificationAsk.open`, the question also closes when the clock reads earlier than the opening, as after a reboot.

### WR-55: A camera CameraX opens and then reports an error never reaches Fail

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScanner.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** deb8378

**Applied fix:** as decided. After the bind, the scanner observes `camera.cameraInfo.cameraState`.
- Any state with an error ends the scan as failed, once, through the existing latch. Such a state is a camera in use, too many cameras open, a camera disabled by policy, a stream that could not be configured, or a fatal error.
- The observer is removed in `onDispose`, after `gone` is set and before the camera is released.
- Fail takes the scanner out of the composition (`val camera = active && live`), so Try again binds again.

**Kept as a source pin:** CameraX's camera state cannot be produced in a JVM test, so `aCameraThatNeverOpensReachesFail` pins the watch, its latch, its removal and the way back through Try again.

**Limits:**
- **Any error means Fail.** That includes the ones CameraX would retry, such as a camera another app holds for a moment.
- **An error still held when the observer is added** is delivered at once. It could end a Try again tapped within the same instant.

### WR-56: The agent notification starts the app again, and an old instance's stop hid a new one

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/StartedScreens.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/StartedScreensTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/BrandFoldParityTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`

**Commits:** 862d919. The same change first went in as 0029410 under WR-54's message, and fb41644 backs that out (see the Summary).

**Applied fix:**
- **The launch.** `openControls()`, used by the agent notification and the stopped one, adds `FLAG_ACTIVITY_NEW_TASK or FLAG_ACTIVITY_CLEAR_TOP or FLAG_ACTIVITY_SINGLE_TOP`, as the two Safeguard senders already did.
- **`onNewIntent`.** Its code is unchanged; it was checked and given a KDoc. Only `AppAccess.EXTRA_OPEN_RULES` acts there: it bumps `rulesRequest`, and that opens the panel's Safeguard tab. The notification's intent carries no extra, so it only becomes the screen's intent, and an open onboarding stays on its step with its code and pairing. An existing screen gets no `onCreate`, so no splash plays.
- **`showing`.** It is now read-only and counts the started instances: `StartedScreens`, an `AtomicInteger` that never goes below 0, as `VaultSurface`'s count does. `onStart` calls `screens.started()`, and `onStop` calls `screens.stopped()` before `ownScreenClosed()`.

**Before the fix:** `StartedScreensTest` was run against a stand-in with today's semantics, in which a start sets the flag, a stop clears it, and the last one wins. 1 of its 3 tests failed: `theScreenShowsUntilItsLastInstanceStops`, with "the old instance's stop hid the new one in front". The other two pass on both, as expected. The stand-in was replaced before the commit and was never committed.

**Pins kept, since only Android reads launch flags and lifecycles:**
- `ConsentShellTest.everyLaunchOfTheAppReachesAnOpenScreenInPlace` covers the senders, the request code and `onNewIntent`. Every `Intent(..., ConsentActivity::class.java)` in the app has NEW_TASK, CLEAR_TOP and SINGLE_TOP.
- `AppAccessStopsTest` holds the stop's order.
- `BrandFoldParityTest` checks that only `onStart` and `onStop` move the count, and that `showing` cannot be set.

**Beyond the review's text:**
- **A new request code.** The PendingIntent moved from request code 2 to 7 (`CONTROLS_REQUEST`). `FLAG_UPDATE_CURRENT` replaces only the extras of a PendingIntent record Android still holds; an intent's flags are not part of the record's identity. So a record left by an older build, for example behind a notification that outlived the update, would have kept sending CLEAR_TOP alone. `IndicatorTest` pinned request code 2 in its unique-codes check; it now pins 7, and checks that RequestNotifier does not use it.
- **What CLEAR_TOP still does.** It still closes the camera prompt or App info when they sit above the screen in its task, as it did before. The prompt then answers as a cancellation, which IN-55 now shows as Allow camera, not Open settings.

### IN-55: A dismissed first camera prompt is treated as refused for good

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/CameraAsk.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/CameraAskTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`

**Commit:** 6d00d13

**Applied fix:** as decided.
- **The flag.** The handset prefs keep `cameraRefused` (`CameraAsk.REFUSED_KEY`): whether Android has shown the camera's rationale since the camera was last granted. It is set by an answer with a rationale and cleared by a grant (`CameraAsk.refusedAfter`).
- **The answer.** An answer with no rationale is refused for good, and shows Shut, only when the flag was set before it (`CameraAsk.forGood`). Otherwise it shows Off, which asks again. So a dismissed first prompt goes to Off.
- **Unchanged:** a prompt that cannot open still answers Shut.

**Before the fix:** the new test models the camera permission as Android 11 and later keep it, and runs FSB's rule against it at every answer of 16 sequences. The sequences cover dismissals, refusals, grants, a camera taken back in Settings, and a one-time grant that ran out. At every answer it checks that Pair shows Shut exactly when Android would show no prompt at the next ask. On the old rule (no rationale means for good) it failed at "dismiss, step 1 expected:<Off> but was:<Shut>". The old rule was a stand-in that was never committed.

**Beyond the decision's text:**
- **A rationale before the prompt counts too.** `requestCamera()` sets the flag when Android shows the rationale before the prompt. That means a refusal made elsewhere: in Settings, on an earlier visit, or under an older build. A refusal in the prompt after that then reaches Shut instead of looping on Off.
- **A grant clears the flag,** so a camera granted and later taken back starts again from Android's own state.

**Known limits:**
- **A camera already refused for good before this build** (refused twice under an older build), **or fixed by device policy.** Android answers Allow camera at once, with no prompt and no rationale, so Pair stays on Off and offers no way to App info. The person can still turn the camera on in Android's settings, and Pair goes live on return. Skip also works.
- **A grant made in App info sends no answer,** so it does not clear the flag. If Android later took that grant back with no rationale, as when a one-time grant runs out, a dismissed prompt would show Shut. Shut still leads to App info.

### IN-58: On Android 11 and 12 the recents snapshot can keep the frozen code frame

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RecentsPreview.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt`

**Commit:** a2c5ebc

**What FSB already did** (checked first, as decided): nothing covered the finder on API 30 to 32.
- `blankRecentsPreview()` acts only from API 33 (`setRecentsScreenshotEnabled(false)`).
- `FLAG_SECURE` was only in `VaultTab.kt`, which `ScreenCaptureTest` pinned as the only file holding it.
- `RecentsPreview.kt`'s own KDoc said that before Android 13 the card shows the screen.
- The review's "FSB's own screens already refuse screenshots" holds for the agent's capture only (`deviceUiVisible()`). The owner can take a screenshot of every screen but the vault.

**Applied fix:**
- **The flag.** `KeepCodeOffRecents(held)`, in `RecentsPreview.kt`, sets `FLAG_SECURE` on API 30 to 32 only (`RecentsCard.secure`), while `held`. It clears the flag in the same `DisposableEffect`, once the frame is let go or the step leaves.
- **The call.** `PairStep` calls it once, with `held = model.frozen != null`. The stage composes each of the five planes once, so nothing else sets or clears the flag on that window while the onboarding shows. The panel's Vault tab is never composed at the same time.
- **Unchanged:** API 33 and later keep `setRecentsScreenshotEnabled(false)` and the owner's capture. `ConsentActivity.kt` and `OnboardingScanner.kt` hold no flag of their own.
- **Tests.** `ScreenCaptureTest` tests `RecentsCard.secure` for API 30 to 37, held and not. It pins the add and the clear, the single caller and its condition. The files holding the flag are now `VaultTab.kt` and `RecentsPreview.kt`.

**Beyond the decision's text:**
- **What counts as held.** `held` is the frozen frame itself, not only Found or Bad. It also covers the flight to Allow, and a frame frozen while leaving Pair mid-scan. Both can show the code.
- **The owner's screenshot.** On Android 11 and 12 it is refused while the frame is held. That is a second exception beside the vault, for a few seconds at Found and until Scan again at Bad.
- **The plans.** This goes against "Do not add `FLAG_SECURE`" in `12-05-PLAN.md` and `12-PATTERNS.md`, for API 30 to 32 only. Those two and `12-UI-SPEC.md` (line 982, "The recents preview stays blank") were not edited. Say if the UI-SPEC line should name the Android 11 and 12 case.

### IN-51: The onboarded migration's comment says an Unpair deletes the binding

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt` (comment)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt`

**Commit:** 58d4eeb

**Applied fix:** the comment only; the migration is unchanged (D-18). The comment now says what is true:
- A live binding, one that still has its secret, counts as onboarded.
- The flag is written down because Unpair and Kill (`KillSwitch.revoke`) strip the secret, and only the secret.
- So a phone unpaired before this build opens on the onboarding once.

**Beyond the decision's text:** `HandsetStateTest.restoreMigratesAStoredBindingOnce` repeated the same wrong claim, and deleted the whole session file to stand for an Unpair. It now calls `KillSwitch.revoke`, as an Unpair does, and checks that the device id stays. A new test, `aBindingUnpairedBeforeTheFlagExistedDoesNotCount`, pins D-18's letter.

### IN-52: Comments say an Unpair "from the computer" moves `unpairs`

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt` (comment)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt` (comment)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`

**Commit:** 45e3182

**Applied fix:** the comments now say that an Unpair made on this phone, in Settings or by the service, moves the count, and that a computer that forgets the phone moves none: the phone only fails to reconnect. "By the service" includes CR-51's and X-01's withdraw of a pairing that has landed. `ShellScreenTest`'s comment said the same thing and was corrected too.

**Beyond the decision's text:** `ShellScreenTest.anUnpairLandsOnOverviewFromAnyTab` now pins the callers of `HandsetState.unpaired()`, so the comments stay true. They are `PhoneAccessibilityService.kt`, once and inside `unpair()`, and `SettingsActions.kt`.

**After verification:** VG-01 changed the behaviour these comments describe, so they changed again. An Unpair from the computer now moves the count while the phone is connected. See "VG-01 (after verification)" at the end.

### IN-59, the rest: behaviour tests for WR-53, WR-54 and WR-56

**Files modified:** `android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt`, and the tests listed under each finding above.

**Commits:** e1d6c33, plus the tests in the WR-54, WR-56 and IN-55 commits

**Applied fix:**
- **Behaviour tests, where the JVM reaches the behaviour:**
  - `CameraAskTest` covers the camera question's time limit (WR-54) and which answer is refused for good (IN-55).
  - `StartedScreensTest` covers the started-instance count (WR-56).
  - `OnboardingLeaveTest` covers the leave hook (X-01).
- **The one-item loop.** `AppAccessStopsTest` looped over a one-item list. It now reads `ConsentActivity`'s `onStop` directly, pins `screens.stopped()` before `ownScreenClosed()` in place of the unconditional `showing = false`, and leaves the count to `StartedScreensTest`.

**Source pins kept, because nothing else reaches the behaviour:**
- **WR-53.** `ConsentShellTest.aSecondCameraAskWaitsForTheFirstAnswer`: the guard is inside the activity.
- **WR-54.** `ConsentShellTest.cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt`: where the activity opens and closes the question, and what it saves. The limit itself is `CameraAskTest`'s.
- **WR-55.** `OnboardingWiringTest.aCameraThatNeverOpensReachesFail`: CameraX's camera state cannot be produced in a JVM test.
- **WR-56.** `ConsentShellTest.everyLaunchOfTheAppReachesAnOpenScreenInPlace` (launch flags, request code, `onNewIntent`), `AppAccessStopsTest` (the stop's order) and `BrandFoldParityTest` (only `onStart` and `onStop` move the count). Only Android reads launch flags and lifecycles.
- **IN-55.** `ConsentShellTest.aCameraDismissedIsAskedAgain`: how the activity reads Android's rationale and keeps the flag.
- **IN-58.** The `ScreenCaptureTest` pins of the effect and its one caller. The SDK rule itself is tested.
- **X-01.** The `OnboardingWiringTest` pin of the hook's registration in `OnboardingPages`. The hook itself is `OnboardingLeaveTest`'s.

## Pass 2

Pass 2 runs in two parts. Pass 2a fixed CR-51, WR-51, WR-52, IN-53, IN-54, IN-56 and IN-57, and IN-59's parts that go with CR-51 and WR-52; they are under Fixed Issues above. These findings are left to pass 2b, which runs after it. They are not skipped.

- WR-53, WR-54, WR-55 and WR-56
- IN-51, IN-52, IN-55 and IN-58
- The rest of IN-59: the source pins that WR-53, WR-54 and WR-56 change, replaced with behaviour tests

Pass 2b fixed all of them, and X-01, which the orchestrator added. They are under Fixed Issues above, after IN-59's pass 2a parts.

## VG-01 (after verification)

### VG-01: An Unpair from the computer does not land the panel on Overview

**Source:** `12-VERIFICATION.md`, the verifier's one gap. Plan 12-08's truth, and its threat mitigation T-12-42, say an Unpair from Settings or from the computer lands the panel on Overview from any tab. Only an Unpair made on the phone moved `HandsetState.unpairs`. IN-52 had corrected the comments, not the behaviour.

**Status:** fixed: requires human verification (logic, device check).

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt` (comment)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt` (comment)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt` (comments)
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeBindingEndedTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`
- `android/DEVICE-GAP.md`
- `.planning/phases/12-onboarding/12-08-SUMMARY.md`

**Commits:** 3fdf17a (fix: the code, the comments and the tests), a398642 (docs)

**Applied fix:** the design the orchestrator decided.
- **The signal.** The computer says a binding has ended in one way only.
  - `_closeUnpairedPhone` closes the phone's socket with 1008 `Pairing ended`.
  - `_preparePhoneSend` calls it at the computer's next send to the phone, once `pair --phone --forget` has removed the binding or the binding has run out.
  - `vendor/fsb/mcp/src/bridge.ts` was only read.
- **The bridge.**
  - `SocketEvents.onClosed` now carries the close reason beside the code that IN-54 added. `OkHttpDeviceSocket` passes both from `onClosing` and `onClosed`, and neither from `onFailure`.
  - The end applies only to the current socket, and only when that socket opened with the binding's auth (`authOpenGeneration`). On it, a close of exactly 1008 `Pairing ended` ends the session as any close does, and then stops:
    - no retry is scheduled;
    - the backoff and the stalled count are reset;
    - `onBindingEnded` runs once, under the client's lock on the socket's thread;
    - nothing is sent.
  - The new constants are `BINDING_ENDED_CODE` and `BINDING_ENDED_REASON`.
- **What still reconnects.** Every other close is a drop and is retried as before:
  - 1008 with `authentication failed`, which also covers a handshake that timed out, or with any other reason, a change of case or punctuation included;
  - a pairing token's refusal (IN-54), which still reaches `onPairRefused`;
  - any other code, such as 1000, 1001, 1011, 1012 and 1013;
  - a network failure;
  - a socket that never opened;
  - a socket that is no longer current: after `unbind()`, after `shutDown()`, or after a new dial.
- **The service.** `onBindingEnded` logs "unpaired by the computer" and calls the service's own `unpair()`.
  - On the socket's thread, it ends a gesture in flight, as it does on the main thread from Settings.
  - The observation thread then unbinds, removes the stored secret, deletes `fsb-pending-pair`, closes the session under the request lock, and calls `HandsetState.unpaired()`. The panel lands on Overview.
  - The bridge has already dropped the closed socket, so the unbind finds no live session to tell. Neither `device:unpaired` nor `owner_unpaired` is sent.
  - `onboarded` stays set (D-02).
- **The comments.** The ones IN-52 narrowed say again that an Unpair from the computer moves the count, now with "while the phone is connected". They are in `ShellScreen.kt` (`unpairedSince`) and in `ControlPanel.kt` (its KDoc and the comment over `LaunchedEffect(unpairs)`).
- **The docs.**
  - DEVICE-GAP's check 9 has its own line for the computer's Unpair, with the brief's wording.
  - `12-08-SUMMARY.md`'s claim (line 84) and its device check for 12-10 (line 369) each get an "Updated after verification (VG-01)" note. Neither was rewritten. This answers the verifier's W3.

**Tests:**
- `BridgeBindingEndedTest` (new, 4), next to `BridgePairRefusedTest` and `BridgePairWithdrawTest`:
  - `theComputerEndingTheBindingIsReportedOnceAndNotRetriedAndNothingIsSaid`:
    - an authenticated session, then 1008 `Pairing ended`, delivered twice as OkHttp does, with Reconnect automatically on and off;
    - the callback runs once, no reconnect is scheduled, and nothing is sent;
    - a later `unbind()` sends nothing, and the client can still pair again.
  - `everyOtherCloseOfTheBindingIsADropAndIsRetried`:
    - 1008 `authentication failed` and nine more closes;
    - a socket that never opened;
    - a pairing socket closed with `Pairing ended`, which is refused, as IN-54 says, and not ended.
  - `anEndOnASocketThatIsNoLongerCurrentIsIgnored`: after `unbind()`, after `shutDown()`, and after a new dial.
  - `theComputerStillClosesAnEndedBindingWithThisCodeAndReason` reads `bridge.ts` and asserts four things:
    - `_closeUnpairedPhone` still closes with `1008, 'Pairing ended'`;
    - `_preparePhoneSend` still calls it only for a binding that is not live;
    - no other server file has the reason;
    - `authentication failed` is still the reason of the other 1008.
- `ShellScreenTest`:
  - `anUnpairLandsOnOverviewFromAnyTab` (changed). Its comment is restored. The callers pin now has the service's two calls of `unpair()`, from `bridge.cancelPair()`'s path and from `onBindingEnded`, and Settings' `service.unpair()`.
  - `theComputerEndingTheBindingMovesTheCount` (new) uses a real `BridgeClient` whose end calls `HandsetState.unpaired()`:
    - an `authentication failed` close moves nothing and is retried;
    - on the next socket, 1008 `Pairing ended` moves `unpairs` by one;
    - `unpairedSince` is true, `onboarded` stays, and the shell shows the panel.

**Before the fix:** the new tests were run once against a stand-in: the new API (the reason parameter, the constants, and an `onBindingEnded` that nothing called) with the old close logic and no service wiring. The targeted run gave 21 tests and 3 failures:
- `BridgeBindingEndedTest.theComputerEndingTheBindingIsReportedOnceAndNotRetriedAndNothingIsSaid`: `true expected:<1> but was:<0>`, in the first loop, with Reconnect automatically on. The callback never ran, and the close was retried.
- `ShellScreenTest.anUnpairLandsOnOverviewFromAnyTab`: `expected:<2> but was:<1>`. Only `cancelPair`'s path led to the service's Unpair.
- `ShellScreenTest.theComputerEndingTheBindingMovesTheCount`: `expected:<1> but was:<0>`. `unpairs` did not move.

Tests 2, 3 and 4 passed there, as they must on both. The stand-in was replaced by the real code before the commit, and was never committed.

**Checks:**
- **Targeted run after the fix, with `--tests`: 0 failures.**
  - The bridge: `BridgeBindingEndedTest` (4), `BridgePairRefusedTest` (3), `BridgePairWithdrawTest` (3), `BridgeClientTest` (42), `BridgeFilterTest` (13) and `PairingEndTest` (9).
  - The shell and the service: `ShellScreenTest` (17), `SettingsWiringTest` (10), `HandsetStateTest` (12) and `OnboardingWiringTest` (15).
  - The words: `DebugLogTest` (8) and `ResultWordsTest` (15).
- **`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: exit 0.**
  - 1710 tests in 154 classes: 0 failures, 0 errors, 1 skipped (`LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`). After pass 2b there were 1705 in 153.
  - Every result file is from this run, and no committed file changed after it.
  - The 5 new tests are `BridgeBindingEndedTest` (new, 4) and `ShellScreenTest.theComputerEndingTheBindingMovesTheCount`.
  - `app-debug.apk` was rebuilt.
- `node android/check-forbidden.mjs`: "forbidden scan clean (12 needles)", exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0.
- No new words are shown, so `strings.xml` and its 13 translations are unchanged. The debug log's new event, "unpaired by the computer", stays in English, as logs do.

**How this iteration worked:**
- It worked in place on `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress`, from `699bb84`, with one fix commit and one docs commit.
- It used no worktree, temp branch, stash, merge, rebase or amend.
- No device or emulator was touched.
- Nothing under `vendor/fsb/mcp` changed.
- `.planning/STATE.md`, `.planning/ROADMAP.md` and `12-VERIFICATION.md` were not edited.
- Both commits were checked with `git log -1 --format=%B`: neither carries a trailer.

**Beyond the brief:**
- **The service reuses its own `unpair()`, not a copy of its steps.**
  - That keeps A-IN-01's order, the unbind before the secret is removed, and `SettingsWiringTest`'s pins on that body.
  - "Minus the frame" holds by construction: the bridge has already dropped the closed socket, so the unbind has no session to tell. Test 1 checks this.
  - The cost is a window `unpair()` already accepts: the unbind would end a pairing started in the milliseconds between the signal and the observation thread's work.
- **Two more comments changed.** The KDocs of `HandsetState.unpaired()` and of the service's `unpair()` now name the computer's end as a caller. The code under them is unchanged.
- **The DEVICE-GAP line says when, and what each link shows.** It keeps the brief's wording and adds two things:
  - the phone lands at the computer's next send to it, such as the agent's next call, because that is when `_preparePhoneSend` runs;
  - "shows unreachable" is told per link, as `overviewCard` draws it: over Wi-Fi the Overview shows the computer unreachable, and over the cable the header reads Reconnecting.
- **A binding that runs out while the phone is connected now unpairs too**, since the computer closes it the same way. Before, the phone kept retrying a secret the computer no longer took.
- **Not touched: the rest of the verifier's W1 and W2.** They are left to the orchestrator:
  - DEVICE-GAP's line on the "Don't pair" flag, which is line 818 now and was 817 before this edit;
  - its old largest-fit scales, at lines 829 to 839 now and 828 to 838 before;
  - this report's device checks, which are not yet in DEVICE-GAP;
  - STATE.md (W2).

**For the device check:** these were not run. Each needs a terminal and a paired phone.
- **While the phone is connected,** over the cable and over Wi-Fi, run `pair --phone --forget` on the computer, then make an agent call to the phone.
  - The phone lands on Overview from any tab, the player and Help included.
  - The card shows the phone unpaired. The onboarding does not open.
  - A new pairing from Pair works.
- **While the onboarding shows over the panel,** do the same. The panel lands on Overview once the onboarding closes (D-02).
- **While the phone is offline,** with Wi-Fi off or the cable out, forget it, then bring the phone back.
  - It goes on reconnecting: over Wi-Fi the Overview shows the computer unreachable, and over the cable the header reads Reconnecting.
  - An Unpair on the phone then lands on Overview, as before.
- **Restart the server while the phone is connected.** The phone reconnects with its binding, as before.

## After the emulator check (RG-01, SB-01, DF-01)

The emulator check after the review fixes (`.context/onboarding-check/review/RESULTS.md`) found a regression and two smaller defects. They were fixed in that order, one commit each.

### RG-01: Touch does nothing on any step after Welcome (a regression from WR-05)

**Source:** the emulator check, its tap finding. The rail's ticks worked; every control on Access, Pair, Allow and Done, and those planes' own scroll, did not answer a touch.

**Status:** fixed: requires human verification (device check).

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 2c64e07

**The cause.** It was confirmed in the bytecode of foundation 1.13.0 (Compose BOM 2026.11.01) in the Gradle cache, read with `javap`; the cache has no sources jar.
- `verticalScroll(state, enabled, ...)` is `scrollableArea(...)` followed by `ScrollingLayoutElement`, and `scrollableArea` is `clipScrollableContainer(orientation)` followed by `ScrollableAreaElement`.
- `ScrollableAreaNode` delegates to two nodes that take pointer input:
  - a `ScrollableNode`, which is a `DragGestureNode` and so a `PointerInputModifierNode`;
  - the overscroll's node (`StretchOverscrollNode` from API 31, `GlowOverscrollNode` before), which delegates the effect's own `SuspendingPointerInputModifierNode`.
- Both are attached whatever `enabled` says. So WR-05's `.verticalScroll(scrolls[i], enabled = live)` gave every plane pointer input.
- The planes flown past (z 4) sit above the plane in focus (z 3). Compose gives a touch to the topmost node that takes input where it lands, and skips the siblings under it. So after Welcome, a plane flown past took every touch. Welcome has none above it, which is why it still scrolled.

**Applied fix:**
- **The chain.** It is now `.then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i]))`. The z-order and the flight drawing are unchanged.
- **`heldScroll`.** It is private: `clipScrollableContainer(Orientation.Vertical).then(HeldScrollElement(state))`. Its `HeldScrollNode` is a `Modifier.Node` and a `LayoutModifierNode`, and nothing else: it has no pointer, key, focus or semantics node.
- **Where it puts the content.** It matches `ScrollNode`'s bytecode, so at the same `state.value` the content lands where the live scroll puts it:
  - It measures the content with `constraints.copy(maxHeight = Constraints.Infinity)`. The least constraints are kept, as the scroll keeps them, so `PlanePolicy` still reads the view's height from `minHeight`.
  - Its own size is the content's, at most the constraints' maximum.
  - It places the content with `placeRelativeWithLayer(0, -offset)` inside `withMotionFrameOfReferencePlacement`, as the scroll does. The offset is `state.value.coerceIn(0, content.height - height)`.
  - Its intrinsics are the scroll's: the width at an unbounded height, and the height at the given width.
  - It clips with the same public `clipScrollableContainer(Orientation.Vertical)` that the scroll's `scrollableArea` applies first.
- **Nothing else in the live chain moves the content at rest.**
  - The overscroll draws the content unchanged when nothing is stretched: `StretchOverscrollNode.draw` returns after `drawContent()`.
  - The scrollable's other delegates (nested scroll, `ContentInViewNode` and the bring-into-view responder) are not layout nodes.
- **WR-05's goal is kept.** Each plane keeps its `ScrollState`. A plane that leaves focus is held at the offset it was left at, so nothing jumps when its flight starts or when it comes back.

**The guard.** `OnboardingWiringTest.noPlaneOffFocusTakesATouch` is new. It checks:
- **The plane chain.** The one thing in it that takes input is `verticalScroll`, and only right after `if (live) Modifier.`. The other branch is `heldScroll`.
- **The held layout.** `heldScroll` and its node name nothing that takes a touch, a key or focus, and no semantics.
- **The stage's file.** In `OnboardingScreen.kt` the only lines that take input are:
  - the stage's swipe;
  - the live branch;
  - the rail's slide;
  - the rail ticks' `clickable`;
  - `obClick`'s `clickable`, which comes after `if (!LocalObActive.current) return this`.
- **The other onboarding files.** In every other `Onboarding*.kt` file the only one is the scanner's `AndroidView`, composed only while `val camera = active && live`.
- **WR-05's pin is replaced.** In `onlyTheCurrentPlaneIsLiveAndNamed` it was `.verticalScroll(scrolls[i], enabled = live)`. It now checks four things:
  - the new line comes after `else Modifier.inert()`;
  - there is one scroll state per plane;
  - `enabled = live` is gone;
  - so is the old toggle, with its bare `else Modifier)`.
- **One pin is scoped to `PlanePolicy`.** The file-wide `assertFalse(code.contains("placeRelativeWithLayer"))` now covers `PlanePolicy` only, the column it was for (CR-01). The held node places with `placeRelativeWithLayer`, as the scroll does, at x 0 and as wide as the plane, where mirroring changes nothing.

**Before the fix:** the guard was run once on the old code. It failed at OnboardingWiringTest.kt:78, the check that every use comes right after `if (live) Modifier.`: the chain's `.verticalScroll(scrolls[i], enabled = live)` applied to every plane.

**The audit: what a plane not in focus carries now.** Nothing in the chain takes a touch after the fix.
- **The plane chain.** Only the live scroll in it takes input. It has:
  - `zIndex` and `fillMaxSize`;
  - `semantics`, or `inert()` (`clearAndSetSemantics`, `focusProperties` and `focusGroup`);
  - `graphicsLayer`;
  - the scroll or the held layout.
- **Each step's root** is a `Column(Modifier.fillMaxSize())` and takes no input.
- **The controls.** Every control in the steps is an `obClick`: `ObGo`, `ObBack`, the skip-style buttons under them, Access's FSB row and its App info card, and the Notifications switch. Off the plane in focus, `obClick` returns the modifier unchanged. Pair's agent bar rolls on a timer and takes no touch.
- **Nothing else.** No onboarding file has `pointerInput`, `draggable`, `scrollable`, `nestedScroll`, `selectable`, `toggleable`, `hoverable`, `combinedClickable` or text selection.
- **The camera's `AndroidView`**, the one view that takes touches, is composed only on the plane in focus while the scan is live.
- **Outside the planes:**
  - The stage's own swipe (`pointerInput`) is on the planes' parent, so it is on every touch's way to them, as before WR-05. It leaves a plane that scrolls to its scroll.
  - The rail's slide and its ticks' clicks are beside the stage and drawn over it. They take touches only on the rail.

**Beyond the brief:**
- **A held plane's range is not measured.** `ScrollState.maxValue` has an internal setter, and only the scroll sets it. A plane that has never been in focus keeps its first `maxValue`, `Int.MAX_VALUE`, until it is.
  - The only reader is the stage swipe, and it reads only the plane in focus.
  - That plane's scroll measures it in the first layout after it comes into focus.
  - A touch that started in that same frame would be left to the plane instead of the stage swipe.
- **WR-05's note is corrected** in place, under WR-05.

**For the device check:**
- **Taps.** At 360 x 640 and in the short window, tap every control:
  - Welcome: Get started and Skip;
  - Access: Open settings, the Notifications switch, Back and Continue;
  - Pair: Scan code and Back;
  - Allow: Allow pairing and Don't pair;
  - Done: Explore FSB.
- **Swipes.** Swipe the stage between steps.
- **Scrolls.** Drag a step that scrolls.
- **WR-05 again.** Scroll a step, leave it, and come back: no jump.

### SB-01: In the scroll fallback the last control ends half under the gesture bar

**Source:** the emulator check, in a window of 348 x 312 dp between the bars.

**Status:** fixed: requires human verification (logic, device check).

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingPlaneTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** e338615

**What was found:**
- **The range already ended right.** `PlanePolicy` counts the insets and both paddings in the scrolled height.
  - `top` is the safe-drawing top inset plus the layer's 68 dp. `bottom` is the bottom inset plus 74 dp, or 116 dp on Done.
  - CR-02's fallback measures the column at `minHeight = max(space, minIntrinsicHeight)`, so the column is never shorter than the band it is laid out in.
  - The plane reports `constraints.constrainHeight(tall)`, with `tall = max(view, top + body.height + bottom)`. Under the scroll's unbounded maximum, that is `top + body.height + bottom`.
  - The scroll's range is that height less the view's. At the range's end, the column's foot is 74 dp (116 dp on Done) over the bottom inset: over the cue, which is 14 dp over the inset and at least 44 high, and over the gesture bar, as at the fitted layout's foot.
- **Focus put the control half under the gesture bar.** In the check, touch could not scroll Access, Pair or Allow (RG-01), so they were scrolled by keyboard focus only.
  - Focus scrolls the plane only until the focused control is inside the plane, and the plane is the whole window.
  - The check's "end" of Access was such a position. Its UI dump puts Access's last control, Skip, with its foot at the window's foot (720 px), under the 48 px gesture bar.
  - Access was scrolled 662 px there, out of a range of about 858 px. At 858, Skip's foot would be at 524 px, over the cue's top at about 556 px.

**Applied fix:**
- **`PlaneInView`.** It is an internal `BringIntoViewSpec`, one per plane. Each plane's `Layout` is wrapped in `CompositionLocalProvider(LocalBringIntoViewSpec provides inView)`, which is where the scroll's node reads it.
- **Its band.** It measures a focused control against the band `PlanePolicy` lays the column out in: the bars' insets, plus the layer's 68 dp above and 74 dp (116 dp on Done) below.
  - Inside that band, or taller than it and covering it, nothing moves.
  - Otherwise it moves the least that brings the control into the band, as the default does against the window.
  - A window with no band left is taken whole, as by default.
- **The API.** `LocalBringIntoViewSpec` and `BringIntoViewSpec` are public foundation API with no opt-in; this was checked in the bytecode. On a phone the default spec is the plain one. The pivot spec is used only on a device with `android.software.leanback`.
- **The fitted layout is unchanged.** `PlanePolicy` was not touched, and a plane that fits has no range, so focus scrolls nothing there. The 360 x 640 scales cannot move.

**Tests:**
- `OnboardingPlaneTest.aScrollingPlaneEndsWithItsLastControlOverTheBarsAndTheCue` (new). It measures Access and Done in the check's short window: 696 x 720 px at density 2, with 48 px bars.
  - The plane's height counts the insets and both paddings.
  - The column is placed at (48, 184).
  - At the range's end, the column's foot is 196 px over the window's foot, over the cue.
- `OnboardingPlaneTest.focusScrollsAControlIntoTheBandItsColumnIsLaidOutIn` (new). It uses the check's Skip, 1300 px down and 82 px high.
  - The default spec scrolls 662 px, so Skip's foot stops at the window's.
  - The plane's spec scrolls 858 px, so the foot stops 196 px over it.
  - A control under the header comes down to the column's top.
  - A control in the band stays, and so does one that covers it.
  - Done's band ends 116 dp over the bar.
  - With no band, the plane's spec gives what the default gives.
- `OnboardingWiringTest.onlyTheCurrentPlaneIsLiveAndNamed` pins the spec's `remember` and the provider around the plane's `Layout`.
- `OnboardingPlaneTest`'s two earlier tests and `OneScreenTest` pass unchanged.

**The header, rail and cue over the scrolled content: left as they are.**
- The Overview's fallback (`OneScreen.kt`) puts its header inside the scrolled `Layout`. The header scrolls away with the page, and nothing is drawn over the page.
- The onboarding's header, rail and cue belong to the stage, over five planes that fly and each keep their own offset.
  - Moving the header with the plane in focus would make it jump at each step change, to the next plane's offset.
  - The cue carries the nudges, which must stay in view.
  - The rail is the step control.
- None of that is cheap or safe, so it was left. The overlap happens only in windows smaller than the design's smallest size, and a focused control now stops clear of all three.

**Beyond the brief:** TalkBack's "show on screen" action (`ACTION_SHOW_ON_SCREEN`) is not covered. Compose's accessibility delegate answers it against the scroll's whole viewport, not the bring-into-view spec. So in the fallback, a control TalkBack moves to can still stop under the cue. It was not changed.

**For the device check:** in the short window:
- Tab through Access, Pair and Allow. Each focused control, the last one too, stops over the cue and the gesture bar.
- Drag each to the end of its scroll. The last control sits over the cue.
- The header, the rail and the cue still draw over content in the middle of a scroll, as above.

### DF-01: Leaving a skipped Done shows the paired Done's text while it flies away

**Source:** the emulator check, on a skipped Done. For about 0.2 to 0.5 s after Back, Done read "You're all set." instead of "Set up later.".

**Status:** fixed: requires human verification (logic, device check).

**Files modified:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`

**Commit:** 204dd25

**The design flashes too, but less.**
- In `Main.html`, the paired Done's badge, heading, lead and groups are inside `<sc-if value="{{ set }}">` (line 358). The skipped Done's are inside `<sc-if value="{{ skipped }}">` (line 367). `back()` calls `go(..., { skipped: false })` (line 608).
- So Back from a skipped Done removes the skipped Done's nodes at once and builds the paired Done's new. `track()` (lines 471-474) starts a new item at its plane's goal, far behind and hidden, so the paired badge, heading, lead and groups never show.
- But the "more" line's flight wrapper, `<div data-di="0.62">` (line 375), sits outside its `sc-if`. So "Now ask your agent to use your phone." appears on the plane flying away.
- "Set up later.", its badge and its groups vanish from that plane at once instead of flying away.
- The app keeps each item on its plane. Its badge, heading and lead changed to the paired Done's in place, and flew away like that.

**Applied fix:**
- **`DoneLook`.** It is what Done shows: skipped or not, FSB on, Explore FSB pressed, and the binding readout. That readout, `DoneSetup`, is now internal.
- **`DoneHeld`.** It decides what Done shows:
  - while Done is the step, the flow's look;
  - while it is not, the last look Done showed as the step;
  - before Done was ever the step, the flow's look.
- **When it records.** A `SideEffect` records the look after each applied frame in which Done is the step, so an abandoned composition records nothing.
- **What uses it.** `DoneStep` draws all of these from the held look:
  - the badge, the heading and the lead;
  - the groups: Later's Access value, and the setup;
  - the button's label, state and icon;
  - the "more" line;
  - the large mark;
  - the pane title.
- **What does not.** Explore FSB's 1.4 s hold still goes by the flow, `flow.opened && flow.step == ObStep.Done` (WR-01).

**Tests:**
- `OnboardingFlowTest.aDoneLeftKeepsWhatItShowedUntilItIsTheStepAgain` (new) runs the real flow through `DoneHeld`, as `DoneStep` does. It covers:
  - Skip setup, then Back: Done still says "Set up later.".
  - Access, Pair and Allow, with a binding landing: Done keeps that.
  - Done again, paired: the live look and binding.
  - Explore FSB, then Back, then an Unpair: Done keeps "FSB is running" and its binding.
  - Done once more: Explore FSB is offered again, over the binding as it is now.
- `OnboardingWiringTest.doneShowsTheSetupAndHoldsBeforeOverview` pins the held look's use in `DoneStep`. Its pins on the pane title and on the hold's key are unchanged.

**Before the fix:** the new test was run once against a stand-in `look()` that returned the flow's look, as before. It failed at OnboardingFlowTest.kt:394, the Back from the skipped Done: `expected:<DoneLook(skipped=true, ...)> but was:<DoneLook(skipped=false, ...)>`. The stand-in was never committed.

**Beyond the brief:**
- **Explore FSB's look is held too**, under the brief's rule that a plane keeps what it showed.
  - After Explore FSB and Back, Done flies away still showing "FSB is running" and the lit mark, as the design does: its `go()` never clears `opened`.
  - Before, the mark turned dim and the button turned back to Explore FSB at once (WR-01's note).
  - A Done reached again offers Explore FSB again, dim.
- **The faint preview behind Allow keeps the held look.**
  - The plane one step behind shows at 9% opacity under a 12 dp blur, and not at all on API 30.
  - So after Skip, Back and the steps again, that preview reads "Set up later." until Done is the step. It changes to the paired Done as Done's flight in begins, at that faintness.
  - Before this fix, the preview showed the paired Done there.
- **The hold is in memory only.** A recreated activity starts with nothing held, and shows the flow.

**For the device check:**
- Skip setup, then Back. Done flies away as "Set up later.", with its badge and groups.
- Pair through to Done, tap Explore FSB, and press Back within 1.4 s.
  - Done flies away as "FSB is running", and the panel does not open.
  - Done reached again offers Explore FSB.

### Checks after RG-01, SB-01 and DF-01

- **Targeted runs with `--tests`, after each item:**
  - RG-01: the guard alone on the old code failed, as above. After the fix, `OnboardingWiringTest` (16), `OnboardingPlaneTest` (2) and `OneScreenTest` (10) gave 0 failures.
  - SB-01: `OnboardingWiringTest` (16), `OnboardingPlaneTest` (4) and `OneScreenTest` (10) gave 0 failures.
  - DF-01: `OnboardingFlowTest` (41), `OnboardingWiringTest` (16) and `OnboardingPlaneTest` (4) gave 0 failures.
- **`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: exit 0.**
  - 1714 tests in 154 classes: 0 failures, 0 errors, 1 skipped (`LanInteropTest`). After VG-01 there were 1710.
  - The 4 new tests are `OnboardingWiringTest.noPlaneOffFocusTakesATouch`, the two new `OnboardingPlaneTest` tests and `OnboardingFlowTest.aDoneLeftKeepsWhatItShowedUntilItIsTheStepAgain`.
  - `app-debug.apk` was rebuilt.
- `node android/check-forbidden.mjs`: "forbidden scan clean (12 needles)", exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0.
- No new words are shown, so `strings.xml` and its 13 translations are unchanged.

**How this iteration worked:**
- It worked in place on `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress`, from `02ea7de`, with one commit per item.
- It used no worktree, temp branch, recovery sentinel, stash, merge, fast-forward, rebase, amend or branch switch.
- The app was not run, and no device or emulator was touched.
- Nothing under `vendor/fsb/mcp` changed, and `.context/tmp/wt-settings` was not touched.
- `.planning/STATE.md`, `.planning/ROADMAP.md` and `12-VERIFICATION.md` were not edited.
- Each commit was checked with `git log -1 --format=%B`: none carries a trailer.

---

_Fixed: 2026-12-22T21:08:01Z_
_Fixer: Claude (gsd-code-fixer), pass 1 of 2_
_Iteration: 1_

_Fixed: 2026-12-22T21:48:45Z_
_Fixer: Claude (gsd-code-fixer), pass 2a_
_Iteration: 1_

_Fixed: 2026-12-22T22:34:48Z_
_Fixer: Claude (gsd-code-fixer), pass 2b_
_Iteration: 1_

_Fixed: 2026-12-22T23:27:45Z_
_Fixer: Claude (gsd-code-fixer), VG-01 after verification_
_Iteration: 2_

_Fixed: 2026-12-23T00:18:30Z_
_Fixer: Claude (gsd-code-fixer), RG-01, SB-01 and DF-01 after the emulator check_
_Iteration: 3_
