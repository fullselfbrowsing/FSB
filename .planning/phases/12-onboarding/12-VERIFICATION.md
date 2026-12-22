---
phase: 12-onboarding
verified: 2026-12-22T22:56:53Z
status: gaps_found
score: 52/54 must-haves verified
overrides_applied: 0
gaps:
  - truth: "An Unpair, from Settings or from the computer, lands on Overview from any tab and never opens the onboarding (D-02): the panel takes HandsetState.unpairs and returns to Overview when the count passes the last one it saw"
    status: partial
    reason: "Only an Unpair made on the phone moves HandsetState.unpairs. When the computer forgets the phone (pair --phone --forget), no count moves: the phone just fails to reconnect, and the panel stays on its tab. Review IN-52 found this, and its fix (45e3182) changed the comments only. 12-08-SUMMARY.md and android/DEVICE-GAP.md still say it works. Plan 12-08's threat T-12-42 counts on it as a mitigation. D-02 does not name the computer, so this is a gap against the plan, not against a decision."
    artifacts:
      - path: "android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt"
        issue: "onClosed (lines 466-477) only schedules a reconnect for a binding's socket. The server's 1008 close ('Pairing ended' while connected, 'authentication failed' on the reconnect) never reaches HandsetState.unpaired()"
      - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt"
        issue: "Lines 26-30 now say a computer that forgets the phone moves no count (IN-52). ShellScreenTest.anUnpairLandsOnOverviewFromAnyTab pins the only two callers: the service's unpair() and SettingsActions"
      - path: ".planning/phases/12-onboarding/12-08-SUMMARY.md"
        issue: "Line 84 claims an Unpair from the computer returns the panel to Overview, and line 369 asks for that device check"
      - path: "android/DEVICE-GAP.md"
        issue: "Line 812 asks for a phone check that fails against this code: 'An Unpair from the computer, and one from each tab, lands on Overview.'"
    missing:
      - "The owner decides: accept IN-52's narrowing as an override (D-02 names an Unpair, not a computer that forgets the phone), or wire a computer's forget to HandsetState.unpaired()"
      - "If it is wired: tell a binding the computer refused (1008 on the binding's own socket) apart from an unreachable computer, call unpaired() for it, and test it beside BridgePairRefusedTest"
      - "Either way: correct 12-08-SUMMARY.md lines 84 and 369 and android/DEVICE-GAP.md line 812"
---

# Phase 12: Onboarding Verification Report

**Phase goal:** A new install opens on the owner's onboarding of 22 December 2026, built 1:1: Welcome, Access, Pair, Allow and Done on one z-axis, in light and dark. Every later pairing goes through the same steps.
**Verified:** 2026-12-22T22:56:53Z
**Status:** gaps_found. There is one partial gap, against plan 12-08. Device checks remain as well.
**Re-verification:** No. This is the first verification.
**Code:** HEAD `699bb84`. The last code commit is `e1d6c33`, and the two commits after it change docs only (`12-REVIEW-FIX.md`, and one line of `12-UI-SPEC.md`).

The roadmap goal holds in code:
- All five success criteria are met, or wait only on a device.
- All 24 decisions are covered.

One plan must-have is half built. Plan 12-08 says an Unpair from the computer also returns the panel to Overview, and it does not. The code review saw this (IN-52) and corrected the comments, not the behaviour. No override records that choice. If the owner accepts the narrowing (see "Override suggestion"), the status becomes `human_needed`, with the device checks listed below.

## Goal Achievement

### Observable Truths

#### Roadmap success criteria (the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC1 | Each step and state matches the design's picture on a 384 x 832 dp screen in light and dark, and all five steps fit a 360 x 640 dp phone without scrolling | UNCERTAIN (human) | Fit without scrolling holds by construction: `PlanePolicy` draws the column at `planeScale` and scrolls only below the smallest size (`OnboardingPlaneTest`, 2 tests). The picture match is from before the review: plan 12-10's emulator captures in `.context/onboarding-check/` (dark 18, light 18, small 5, motion 20, compare 57 montages, `rmse.txt`). The review then changed the drawing: CR-01's scales, WR-03's wordmark tint, WR-04's glow and bloom, and IN-01. The emulator check after the fixes was not run (12-REVIEW-FIX.md, "These were not run"). |
| SC2 | The steps move by their buttons, a vertical swipe and the step rail, flying through what was pressed or scanned; with Reduce Motion they fade | VERIFIED | `OnboardingScreen.kt`: the swipe (7 dp slop, `Depth.drag` into `camera.grab`, `settle()` in `finally`), the rail (44 dp ticks, a slide picks `floor(y/h*5)`), and the keys. In `OnboardingCamera.kt`, `press()` keeps the door, the finder and the flow are `always` doors, and under calm `z()` returns 0 and opacity is `1 - 1.6|d|`. Calm is read again on ON_RESUME. `OnboardingCameraTest` (27), `OnboardingFramesTest` (4) and `OnboardingMotionTest` (20) pass. |
| SC3 | Access holds until FSB is on; Pair reads the code with the camera inside the step; Allow pairs and shows Paired, a computer out of reach, or an expired code; Done shows the setup, or that it was skipped | VERIFIED | Access: `needs` holds Access until `flow.on`, and `rememberFsbOn` reads it again on resume. Pair: `OnboardingScanner.kt` binds the camera only when `active && live`, inside the finder. Allow: `answered(paired, refused, failed)`, `expire()` and `GRACE_MS` give Paired, Lost or Expired. Done: `produceState` reads the binding, or the skipped variant shows. `OnboardingFlowTest` (40) and `OnboardingWiringTest` (15) pass. |
| SC4 | The onboarding shows until it is done or skipped, and after that the app opens on Overview; Overview's Pair, Pair again and Guided setup open the onboarding, and the old scan screen and review page are gone | VERIFIED | Routing is `shellScreen(stopped, onboarded \|\| bound, opened, panel)` (`ShellScreen.kt`). The first-run hold is `LaunchedEffect(screen)` in `ConsentActivity.kt`. The entry points: `scan` opens `entry(false, fsbOn)`, Pair again opens the same with `panelBehind = false`, and Guided setup opens `ObStep.Welcome` with `panelBehind = true`. PairScanActivity is deleted and is not in the manifest. Nothing in main or test names PairScanActivity, PairingPage, PairReviewModel or authorizePair. |
| SC5 | Every word is in English and 13 more languages | VERIFIED | Each of the 14 `values*/strings.xml` has 102 `onboarding_*` keys and 809 keys in all. `LanguagesTest` (14) passes. `Onboarding*.kt` has no hard-coded user-visible English: its only literals are exception messages and the product name. |

#### Plan must-haves

| # | Truth (short) | Status | Evidence |
|---|---------------|--------|----------|
| 01-1 | The palette holds the 22 `.ob` variables of Main.html and LiveLight.html line 12, and the UI-SPEC fixed values | VERIFIED | `OnboardingPalette.kt`. `OnboardingParityTest` (12) reads `design/fsb/onboarding/html/Main.html` and `LiveLight.html`. |
| 01-2 | 24 drawables draw the design's paths. 23 are Font Awesome, credited CC BY 4.0. `ic_ob_version` has a .8 stroke. PROVENANCE names each one | VERIFIED | There are 24 `ic_ob_*.xml`. 23 carry the credit in their first comment, and `ic_ob_version` has `strokeWidth="0.8"`. All 24 are in `design/fsb/PROVENANCE.md`. `LicencesTest` (13) passes. |
| 01-3 | The state machine moves as the design's Component does | VERIFIED | `OnboardingFlow.kt` (`needs`, `may`, `reach`, `go`/`move`, `next`, `back`, `skip`, `slideTo`, `railTo`, `ticks`), checked against Main.html lines 583-679. `OnboardingFlowTest` (40) passes. |
| 01-4 | A stored binding counts as onboarded once and for good, and any pairing writes the flag | VERIFIED | `HandsetState.restore()` migrates a binding with its secret once. `paired()` writes `ONBOARDED`. `HandsetStateTest` (12) passes. |
| 01-5 | The steps draw at the Small exports' scales: .923, .731, .726, .741 and .843 | VERIFIED (as amended, D-10 and CR-01) | `planeScale()` replaces `fitSize()` for the steps, and `fitSize()` stays as the fallback. `OneScreenTest.onboardingStepsScaleAsTheSmallPagesDraw` pins .923, .731, .726, .741 and .843, and .923 for the skipped Done. D-10 was amended in `818ee01`. |
| 02-1 | The flight engine reproduces `camera()` to the frame pages' printed precision | VERIFIED | The constants in `OnboardingCamera.kt` are the ones `camera()` uses (P 1200, BASE .12, 594/522 ms, HOP 109, SPREAD 188). `OnboardingFramesTest` (4) and `OnboardingCameraTest` (27) pass. |
| 02-2 | A drag settles as `camera()` settles it: moves past ±.1, a soft flight follows, a blocked release nudges | VERIFIED | `Depth.drag`/`settle`, and `SOFT_MS` 406 with `SOFT_SPREAD` 80. `OnboardingCameraTest` passes. |
| 02-3 | With animations off, flights are fades, and each loop and transition returns its CSS base value | VERIFIED | Under calm: `z()` is 0, alpha is `1 - 1.6|d|`, `cue()` is 0 and the tweens are null. Every `ObMotion` function returns its base value. `OnboardingMotionTest` (20) passes. |
| 02-4 | The rail and the cue say what the design's script says | VERIFIED | `OnboardingCopy`. `OnboardingCopyTest` (4) passes. |
| 03-1 | Steps move by swipe, rail and keys, flying through the pressed or selected element; a blocked move nudges for 2.2 s | VERIFIED | Swipe: 7 dp slop, two-finger starts ignored, off when the plane scrolls. Rail: tap and slide, inside `systemGestureExclusion`. Keys: Down, Up, PageDown, PageUp, Space and Shift+Space. `NUDGE_MS` is 2200. |
| 03-2 | Only the current plane takes touches, semantics and focus, with its pane title; planes shrink to fit and scroll only when they cannot | VERIFIED | `.then(if (live) semantics { paneTitle = named } else inert())`, and `verticalScroll(enabled = live)`. `PlanePolicy` applies `planeScale`, with CR-02's fallback `minHeight = max(space, minIntrinsicHeight)`. `OnboardingPlaneTest` (2) passes. |
| 03-3 | Animations off is read again on every resume; flights fade, no bloom, loops stop | VERIFIED | `LifecycleEventEffect(ON_RESUME) { host.calm = BrandFold.reducedMotion(...) }`. `Bloom` returns early when `host.calm`. |
| 03-4 | The header, glow, bloom, rail and cue draw at the UI-SPEC metrics in both palettes | VERIFIED (code). The look after the fixes is in human check 1 | Each constant cites the UI-SPEC and Main.html. The 12-10 captures matched. WR-04 re-implemented the glow and bloom gradient after those captures. |
| 03-5 | Back moves to the step before; from Welcome it leaves only when opened from the panel (D-19) | VERIFIED | `BackHandler(enabled = flow.step != ObStep.Welcome \|\| backLeaves)`. Back from Welcome calls `leave()`. |
| 04-1 | Welcome draws the headline with its gradient word, the lead, three features, Get started and Skip | VERIFIED | `OnboardingSteps.kt` (WelcomeStep). Skip uses `OnboardingCopy.SKIP`. |
| 04-2 | Access holds until FSB is on, reads it again on resume, opens Accessibility settings and App info, and its Notifications switch asks as Settings does | VERIFIED | `fsbOn` (the running service, or `ENABLED_ACCESSIBILITY_SERVICES`) and `rememberFsbOn`. It opens `ACTION_ACCESSIBILITY_SETTINGS`, and App info through `Uri.fromParts`. Its switch calls `notificationsTapped(context, activity)`, the same function as `SettingsTab.kt:539`. |
| 04-3 | Done shows the setup or the skip; Explore FSB lights the wordmark over 1.4 s, then Overview | VERIFIED | `produceState` on IO, keyed on `bindingVersion`, reads purpose, dial and expiry. `ExploreHold` takes `OPENED_MS` (1400), then `explore`, which calls `removeState("panel")` and `close()`. |
| 04-4 | Every part reads OnboardingPalette and ObSizes and cites Main.html; no Android screen is drawn | VERIFIED | Android's pages are opened by intent only (D-11). |
| 04-5 | Welcome, Access and Done name their planes through ObPaneTitle | VERIFIED | Each step reports its title. Done reports "You're all set." or "Set up later." |
| 05-1 | The agent bar rolls nine agents every 1.8 s while idle, with the glitch; TalkBack reads only the phrase | VERIFIED | `ROLL_MS` is 1800. The roll runs only while Pair is current, the scan is idle and motion is not calm. |
| 05-2 | The camera runs inside the finder only while Pair is current and live: COMPATIBLE, 1080p QR-only, beam, blur-in 7 to 0 and scale 1.14 to 1 | VERIFIED | `val camera = active && live`. `PreviewView` is COMPATIBLE with FILL_CENTER. Analysis uses `Size(1920,1080)`, `FORMAT_QR_CODE` and KEEP_ONLY_LATEST. `camBlur` and `camScale` run once the preview streams. |
| 05-3 | A valid code freezes, turns green and tilted, gives the CONFIRM haptic and flies 900 ms later; a bad one recoils; 30 failed frames or a camera that does not start show Fail | VERIFIED | `found()` and `ADVANCE_MS` (900), with the finder as the door. `FAILED_FRAMES` is 30. A bind failure, or a `CameraState` error (WR-55), latches Fail. |
| 05-4 | A refused camera shows Allow camera, then Open settings to App info; granted on return goes live | VERIFIED | `CameraAsk.refusedAfter` and `forGood` (IN-55), `openCameraSettings()`, and a re-check on ON_RESUME. `CameraAskTest` (2) passes. |
| 05-5 | The token lives only in OnboardingModel; the raw QR is never drawn or logged; the frozen frame is released off Pair after the flight lands | VERIFIED | `rememberSaveable` keeps only `savedStep` and `savedSkipped`. Only error class names are logged. The frame is released off Pair once at rest. `KeepCodeOffRecents` sets FLAG_SECURE on API 30-32 while a frame is held (IN-58). |
| 06-1 | 101 UI-SPEC keys plus `onboarding_fsb_named` (102) in all 14 folders, with the design's English | VERIFIED | Counted at HEAD: 102 in each of the 14 folders. |
| 06-2 | No task ends with an English-only key | VERIFIED | Each of the three commits that touch `values/strings.xml` (`1ac8a16`, `99a7971`, `42a4f19`) touches all 14 folders. |
| 06-3 | Product names stay as written; Wi-Fi is never WLAN in an `onboarding_*` string | VERIFIED | A grep of `onboarding_*` values finds no WLAN in any folder. |
| 06-4 | OnboardingCopy gives the words through `words(R.string.onboarding_*)` and the seven reused keys | VERIFIED | `OnboardingCopy.kt`. `OnboardingCopyTest` passes. |
| 07-1 | Allow shows Wi-Fi with the private address, or USB with Computer; the code's own m:ss countdown; the three facts | VERIFIED | `link()` goes through `PairingPayload.lanHost`. The countdown keys on the code's own expiry. The facts copy is in place. |
| 07-2 | Allow calls `beginPair` or saves a pending pair; Pairing with live wires; Paired with accept and CONFIRM; Done 900 ms later | VERIFIED | `allow()` calls `service.beginPair`, which returns a Boolean, or `PendingPair.save` inside `runCatching` (IN-57). With FSB off it goes back to Access (WR-51). `answered()` plays the haptic, and the advance needs `current && Done && flow.advance`. |
| 07-3 | Expired for an expired code, a used token or 5 s past expiry; Lost for a Wi-Fi failure; Back, Don't pair and Scan a fresh code return to Pair and forget the code | VERIFIED (as amended, D-24) | `GRACE_MS` is 5000, and a 1008 refusal gives Expired. Leaving Allow for Pair withdraws the pairing: `leavingAllow` calls `model.withdraw`, which reaches `service.cancelPair`, then `BridgeClient.cancelPair` (a generation fence), and then the code is forgotten. `BridgePairWithdrawTest` (3), `BridgePairRefusedTest` (3) and `OnboardingLeaveTest` (3) pass. |
| 07-4 | One stage at the entry step; FSB-on stays current; the step comes back after config change or process death, never the token; onboarded is written at Done | VERIFIED | In `OnboardingPages`, `restored()` brings Allow back as Pair, and `snapshotFlow { step == Done }` calls `HandsetState.onboarded`. |
| 07-5 | TalkBack names Allow, or Can't find the computer while Lost; the core is spoken through `fsbNamed` | VERIFIED | `ALLOW_TITLE` or `LOST_TITLE`, and `OnboardingCopy.fsbNamed`. |
| 08-1 | The shell has three screens in this order: opened onboarding, Stopped, panel when onboarded, bound or asked for Safeguard, else onboarding | VERIFIED | `shellScreen()`. `ShellScreenTest` (16) passes. |
| 08-2 | A first run holds the onboarding until Done; after Done or Skip the app opens on Overview | VERIFIED | `LaunchedEffect(screen)` sets `opened`. Skip and Explore close it. `ConsentShellTest` (11) passes. |
| 08-3 | An Unpair, from Settings or from the computer, lands on Overview from any tab and never opens the onboarding | FAILED (partial) | The Settings half holds, and so does the service's: `ControlPanel`'s `LaunchedEffect(unpairs)` and `unpairedSince`. A computer that forgets the phone moves no count, so the panel stays. See Gaps. |
| 08-4 | Overview's Pair, the unpaired scan button and Pair again open at Pair, or at Access with FSB off; Guided setup opens at Welcome, and Back returns to the panel | VERIFIED | `scan` and Pair again open `entry(false, fsbOn)`. Guided setup opens `Welcome` with `panelBehind = true`, and the panel keeps its state in `SaveableStateProvider("panel")`. |
| 08-5 | `awaitingCameraPermission` is set while the camera question or App info shows, the service refuses agents, the flag clears on focus and after a failed launch, and `panelShown` stays false | VERIFIED (as amended, WR-54) | The flag is set before the launch. It clears on focus after an answer, on a failed launch and in `onDestroy`, as PairScanActivity's did at `85d2997`, plus a 10-minute cap ("as decided", 12-REVIEW-FIX.md). The service reads it at `PhoneAccessibilityService.kt` 1586, 1604 and 1615. `panelShown = screen == ShellScreen.Panel`. |
| 08-6 | PairScanActivity, the pairing page, the Review page and the automatic notification ask are gone | VERIFIED | The manifest lists four activities, none of them PairScanActivity. A grep finds no remaining names. |
| 09-1 | The copy only the deleted pages read is gone from ConsentCopy and ShellCopy, and nothing names it | VERIFIED | A grep in main and test finds nothing. |
| 09-2 | The 25 keys are gone from all 14 folders | VERIFIED | `42a4f19` touches all 14 folders. `LanguagesTest` passes. |
| 09-3 | `onboarding_*` (102) and the kept keys are intact in all 14 folders | VERIFIED | 809 keys and 102 `onboarding_*` keys in each folder. |
| 09-4 | `FACT_TAPS_TEXT` names authenticator apps and Safeguard, and no-go, always blocked or start Off is gone | VERIFIED | The English reads "In every app but authenticator apps. Change that in Safeguard." `RulesCopyTest` (14) passes. |
| 10-1 | Every reachable step and state was captured at 384 x 832 dp in dark and light and compared; each difference was fixed or written down | VERIFIED (before the review) | `.context/onboarding-check/` holds the 57 compare montages and `rmse.txt` (76 lines). The differences left are in DEVICE-GAP.md, "Known and left". |
| 10-2 | All five steps fit 360 x 640 dp without scrolling, compared with the small set | VERIFIED | The small set has 5 captures. The scales after CR-01 are smaller, so the steps still fit. Matching the pictures again is human check 1. |
| 10-3 | The Get started flight matches its five frames, and with animations off the steps fade | VERIFIED | `.context/onboarding-check/` motion (20 captures). |
| 10-4 | On the emulator every way in opens at the right step, Back follows D-19, Done leads to Overview, and Settings > Unpair lands on Overview | VERIFIED | DEVICE-GAP.md lines 778-782 and the captures. |
| 10-5 | The emulator was restored, only this plan's serial was driven, and nothing ran on the S24 | VERIFIED | `.context/onboarding-check/restore.txt`: size, density, night mode, the animation scales, accessibility and the font scale were read back. The app was uninstalled. |
| 10-6 | DEVICE-GAP has a Phase 12 section; STATE, ROADMAP and REQUIREMENTS record the phase; the owner's flags are raised | VERIFIED. The record is now stale; see W1 and W2 | DEVICE-GAP.md line 758. STATE.md has 12 owner flags (lines 185-196). REQUIREMENTS.md has Phase 12 notes at lines 68 and 100. |

**Score:** 52 of 54 must-haves verified. That is the 5 roadmap criteria plus 49 plan truths. One failed in part (08-3), and one waits on a device (SC1).

### Decision Coverage (D-01 to D-24)

| Decision | Status | Evidence |
|----------|--------|----------|
| D-01 Re-pairing reuses the onboarding | Met | The entry points are wired in `ConsentActivity.kt`, `OverviewTab.kt` (lines 103, 130, 161) and `HelpScreen.kt:52`. PairScanActivity and the Review page are deleted. |
| D-02 Shown until done or skipped | Met | First-run hold, `onboarded` flag, phone-side Unpair lands on Overview. A computer forget does not move the panel. D-02 does not name that case; plan 12-08 does (the gap). |
| D-03 Explore FSB | Met | `ExploreHold`, OPENED_MS 1400, then Overview. |
| D-04 GSD phase with review, fixes and verifier | Met | 12-REVIEW.md, 12-REVIEW-FIX.md (26 of 26 fixed), and this report. |
| D-05 1:1 with the HTML | Met in code; the look after the fixes is human check 1 | Parity tests read the HTML; the 12-10 captures were compared. |
| D-06 Fonts | Met | `res/font` holds only `poppins_100.ttf` and `poppins_900.ttf`, and the phase changed no font. `wordmarkFonts()` is used in `OnboardingScreen.kt`. `OnboardingTypeTest` (5) passes. |
| D-07 Palette | Met | `OnboardingPalette` Dark and Light follow the app's appearance. |
| D-08 Motion 1:1 | Met | The `OnboardingCamera` constants, and the frames test. |
| D-09 Reduced motion | Met | `host.calm` is read on resume; fades; the loops return their base values. |
| D-10 No scrolling (amended by CR-01) | Met in code; the device check is human check 1 | `planeScale`, `PlanePolicy`, and the CR-02 fallback. |
| D-11 Android's own screens | Met | Android's pages open by intent only. Nothing is drawn for them, and there is no "Restricted settings allowed" toast. |
| D-12 State machine | Met | `OnboardingFlow`. |
| D-13 to D-17 the five steps | Met | See the 04, 05 and 07 rows above. |
| D-18 Stopped, Onboarding and Panel | Met | `shellScreen`, `HandsetState` `ONBOARDED`. |
| D-19 Back | Met | `BackHandler` and `backLeaves`. |
| D-20 The service's guards keep their meaning | Met, with WR-54's 10-minute cap | The cap is a review decision and is not written into D-20. See W5. |
| D-21 Languages | Met | 102 x 14 keys; product names kept; the 25 deleted keys are gone in all 14 folders. |
| D-22 Records | Met; the DEVICE-GAP section is stale (W1) | The drawables are credited, and PROVENANCE has all 24. No commit from `85d2997` to HEAD carries a Co-Authored-By trailer, and the phase added no emoji. |
| D-23 Devices | Met | Emulator only, restored. The S24 was not touched. |
| D-24 Don't pair withdraws | Met in code; the device check is human check 4 | `leavingAllow`, `withdraw`, `cancelPair`, and the `pairingGeneration` fence under `@Synchronized`. |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt` | Stage, planes, swipe, rail, keys, glow, bloom, header | VERIFIED | 1210 lines. Wired from `ConsentActivity.Shell()`. |
| `.../shell/OnboardingFlow.kt` | Pure state machine | VERIFIED | 287 lines. Used by the host and the steps. |
| `.../shell/OnboardingCamera.kt`, `OnboardingMotion.kt` | Flight engine and loops | VERIFIED | 527 and 400 lines. |
| `.../shell/OnboardingSteps.kt`, `OnboardingPair.kt`, `OnboardingAllow.kt` | The five steps | VERIFIED | 750, 368 and 652 lines. |
| `.../shell/OnboardingScanner.kt` | CameraX and ML Kit inside the finder | VERIFIED | 545 lines. Bound only while live. |
| `.../shell/OnboardingModel.kt` | Token holder, `withdraw`, `forget` | VERIFIED | 140 lines. |
| `.../shell/OnboardingParts.kt`, `OnboardingPalette.kt`, `OnboardingCopy.kt` | Parts, palette, words | VERIFIED | 769, 149 and 230 lines. |
| `.../shell/ShellScreen.kt`, `HandsetState.kt`, `ConsentActivity.kt`, `ControlPanel.kt` | Routing, flags, entry points, Unpair landing | VERIFIED | The computer-forget path is not built (the gap). |
| `.../shell/CameraAsk.kt`, `StartedScreens.kt`, `RecentsPreview.kt` | Review fixes WR-54, WR-56 and IN-58 | VERIFIED | 34, 25 and 45 lines. Each is used by `ConsentActivity` or `OnboardingPair`. |
| `.../shell/PairScanActivity.kt` | Deleted | VERIFIED (absent) | Gone from the code, the manifest and the tests. |
| `android/app/src/main/res/drawable/ic_ob_*.xml` | 24 icons | VERIFIED | Credited, and in PROVENANCE. |
| `android/app/src/main/res/values*/strings.xml` | 102 onboarding keys in each of 14 folders | VERIFIED | `LanguagesTest` passes. |
| `android/DEVICE-GAP.md` (Phase 12) | Phone-only checks | VERIFIED; stale | See W1. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `ConsentActivity.Shell()` | `OnboardingScreen` | `shellScreen(...)` and `open(entry, panelBehind)` | WIRED | First-run hold, then the entry points. |
| Overview Pair, scan button, Pair again, Guided setup | onboarding entry | `scan` lambda and `ControlPanel(..., guide)` | WIRED | `OverviewTab.kt` 103, 130 and 161; `HelpScreen.kt:52`. |
| `PairStep` | `ScannerView` | `active && live` | WIRED | A read freezes the frame, then `model.read()`, then `found()` or Bad. |
| `AllowStep.allow()` | service | `beginPair()`, or `PendingPair.save` | WIRED | WR-51 sends it to Access when FSB is off. |
| `BridgeClient` | `AllowStep` | `HandsetState.bindingVersion`, `pairFailed`, `pairRefused` into `answered()` | WIRED | `onClosed` maps 1008 to `onPairRefused`. |
| `leavingAllow` | `BridgeClient.cancelPair()` | `model.withdraw`, then `service.cancelPair(sent)` | WIRED | When the service is not running, the PendingPair file is deleted. |
| `ConsentActivity.awaitingCameraPermission` | service guards | `privateSurfaceWords`, `ownScreen`, `deviceUiVisible` | WIRED | `PhoneAccessibilityService.kt` 1586, 1604 and 1615. |
| `HandsetState.unpairs` | `ControlPanel` | `LaunchedEffect(unpairs)` and `unpairedSince` | WIRED for the phone's Unpair; NOT WIRED for a computer forget | The only callers of `unpaired()` are `PhoneAccessibilityService.kt:1161` and `SettingsActions.kt:43`. |
| `OnboardingPages` Done | `HandsetState.onboarded` | `snapshotFlow` | WIRED | |
| `BrandFold.reducedMotion` | `host.calm` | ON_RESUME | WIRED | |

### Data-Flow Trace (Level 4)

| Artifact | Data variable | Source | Produces real data | Status |
|----------|---------------|--------|--------------------|--------|
| DoneStep setup rows | purpose, dial, expiry | `TokenStore` read on IO, keyed on `bindingVersion` | Yes | FLOWING |
| AllowStep countdown | `now` against the code's expiry | the scanned code's own `exp` | Yes | FLOWING |
| AllowStep pair state | `pair`, `bound`, `version`, `refused`, `failed` | `HandsetState` flows written by `BridgeClient` | Yes | FLOWING |
| AccessStep on/off | `flow.on` | `rememberFsbOn()`, from the service or `ENABLED_ACCESSIBILITY_SERVICES` | Yes | FLOWING |
| PairStep scan | `scan`, `model.frozen` | CameraX frames through the ML Kit QR reader | Yes | FLOWING |
| ControlPanel landing | `unpairs` | `HandsetState.unpairs` | Yes, for an Unpair made on the phone only | FLOWING (partial, see the gap) |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| The unit suite at the code under verification | The result XMLs in `android/app/build/test-results/testDebugUnitTest/` | 153 suites: 1705 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`). All files are stamped 16:33:01, after `e1d6c33` (16:32:26), and only docs changed after it. | PASS |
| IN-59's pin holds against HEAD | Read `ConsentActivity.onStop` (lines 341-348) | `screens.stopped()` comes before `ownScreenClosed()`, and there is no `showing = false` | PASS |
| Lint for release | `/tmp/p12-tools/lint-vital.log` (the orchestrator's run) | "BUILD SUCCESSFUL", "lint exit 0" | PASS |
| Forbidden needles | `node android/check-forbidden.mjs` | "forbidden scan clean (12 needles)", exit 0 | PASS |
| Repo boundary | `node scripts/check-repo-boundary.mjs` | exit 0 | PASS |
| Vendored server and scripts untouched | `git diff 85d2997..HEAD -- vendor scripts` | empty | PASS |
| Commit trailers | `git log --format=%B 85d2997..HEAD` | 0 Co-Authored-By | PASS |

The app was not run, and no emulator or phone was touched (orchestrator's rule).

### Probe Execution

| Probe | Command | Result | Status |
|-------|---------|--------|--------|
| none declared | `find scripts -path '*/tests/probe-*.sh'` and a grep of the plans and summaries | No probes exist or are declared | SKIPPED |

### Requirements Coverage

| Requirement | Source plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| (none new) | Every plan has `requirements: []` | The contract is the design and D-01 to D-24 | n/a | REQUIREMENTS.md has no traceability row for Phase 12, so no requirement is orphaned. |
| TS-CONSENT (note, line 68) | 12-09 | "names what will run, the task, allowed packages, and duration" | Noted, owner flag | The Allow facts now carry it. `FACT_TAPS_TEXT` is pinned by 12-09. "The task" has meant nothing since the task runner was dropped on 2026-12-15. |
| OS-PHONE (note, line 100) | 12-05 | "The pairing screen names fsb-mcp-server pair --phone and asking the agent to pair" | Noted, owner flag | Pair follows the design (D-05) and no longer names the command. Raised at STATE.md line 189. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| 101 files changed under `android/app/src` | n/a | TBD, FIXME, XXX, TODO, HACK or PLACEHOLDER | none found | The only "Placeholder" hits are Compose's `InlineTextContent` API (`OnboardingSteps.kt:69-70, 338`). |
| `OnboardingAllow.kt` | 213 | `code == null` after `counting` already needs `qr != null`. The compiler says "Condition is always 'false'". | Info | Harmless. |
| `OnboardingParts.kt` | 297 | Annotation-target compiler warning | Info | None. |
| `OnboardingScanner.kt` | 515-517 | Any `CameraState` error latches Fail, recoverable ones included (WR-55) | Warning | A camera that would recover on its own shows "Could not start the camera." until Try again. Device check 6. |
| `.planning/ROADMAP.md` | 11 | An emoji in the milestone line | Info | It predates the phase (`cf1a033`, 2026-12-01). It is not Phase 12's. |

### Warnings (not gaps)

- **W1. DEVICE-GAP.md's Phase 12 section is stale after the review.**
  - Line 812 asks for the computer-forget landing, which the code does not do (see the gap).
  - Line 817 still points at the "Don't pair cannot cancel" flag, but D-24 now withdraws.
  - Lines 828-838 still list the old largest-fit scales (.96, .77, .74, .78, full). CR-01 now draws .923, .731, .726, .741 and .843.
  - The device checks of 12-REVIEW-FIX.md (after both passes, and from passes 2a and 2b) are not in it.
- **W2. STATE.md is stale.**
  - Owner flag line 193 ("Don't pair ... cannot cancel the request") is answered by D-24.
  - Owner flag line 195 (360 x 640 "drawn at the largest size") is answered by CR-01.
  - Lines 8, 30, 32 and 256 still say the review and the verifier come next.
  - The orchestrator's rule keeps the 12 flags as owner questions. These two no longer describe the code.
- **W3. 12-08-SUMMARY.md overstates the Unpair.** Lines 84 and 369 claim, and ask a device check for, the computer-forget landing (the gap).
- **W4. D-24's accepted window.** If the computer wrote `device:paired` before the phone's close reached it, the computer keeps listing a binding nobody holds until it expires. This is recorded in 12-REVIEW-FIX.md and accepted by D-24.
- **W5. D-20 says "the same open and close rules".** WR-54 added a 10-minute cap ("as decided" in 12-REVIEW-FIX.md), but D-20's text was not amended. The 12-05 plan and 12-PATTERNS say "Do not add FLAG_SECURE", while IN-58 adds it for API 30-32 only, and that is written down in the UI-SPEC.
- **W6. Some tests pin source text, not behaviour, because there is no Robolectric.**
  - This covers parts of WR-53, WR-55 and WR-56, IN-52's caller pin and IN-59.
  - `OneScreenTest`'s onboarding heights are the pictures' own heights, so it pins the rule, not the device font's measurement. CR-01's own note says the last digit depends on the font.

### Disconfirmation Pass

- **Partly met.** Plan 12-08's Unpair truth: the phone half is built, the computer half is not. The wording of OS-PHONE and TS-CONSENT (owner flags).
- **Tests that pass without exercising the stated behaviour.** The `planeScale` heights are taken from the pictures. The source-text pins (W6).
- **Error paths without a behavioural test.** WR-55's `CameraState` error path (source pin only). D-24's window (accepted). Most important, a computer that forgets the phone: no test, and no handling beyond reconnecting.

### Human Verification Required

None of these can run here: they need an emulator after the fixes, a terminal printing real codes, an API 30-32 image, or the owner's S24. The orchestrator's rule and D-23 forbid touching them in this run.

#### 1. The pictures after the review (CR-01, CR-02, WR-03, WR-04, WR-05, IN-01)

**Test:** On the Android 15 emulator, compare each step and state with its PNG at 384 x 832 dp in dark and light, and at 360 x 640 dp with `design/fsb/onboarding/screens/dark/07 Small phone 360 x 640/`. In a window of about 360 x 300 dp (split screen), scroll Access and Allow. Scroll a step, leave it and come back.
**Expected:**
- At 360 x 640, Welcome is drawn at .923 with its headline on two lines.
- Access, Pair, Allow and the paired Done are drawn at about .731, .726, .741 and .843. The device font decides the last digit.
- The skipped Done is drawn at .923.
- Access and Allow scroll to their last card, and Pair shows its whole finder.
- A scrolled plane does not jump.
- The wordmark's tint and edges, the glow and the bloom look as they did.
**Why human:** These are visual comparisons on a device. The run after the fixes has not been done.

#### 2. Explore FSB and Back (WR-01)

**Test:** Tap Explore FSB, then press Back within 1.4 s.
**Expected:** The onboarding goes back to Allow (to Welcome from a skipped Done) and stays there, and the panel does not open. A Done reached again offers Explore FSB again.
**Why human:** This is timing and navigation on a device.

#### 3. A real pairing over the cable and over Wi-Fi

**Test:** Pair with a real `pair_phone` code over the cable (`pair_phone` mode usb, which maps `adb reverse tcp:7225 tcp:7228`; never map 7225 to 7225) and over the same Wi-Fi. Then:
- let a code expire on Allow;
- scan a used code;
- pair over Wi-Fi with the computer out of reach.
**Expected:**
- Paired plays its accept, and Done shows Connection, Computer, Access and Paired until.
- The expired and used codes show "This code expired" at once (IN-54).
- The out-of-reach computer shows "Can't find the computer".
- The states L4, D1, D2 and L3 over Wi-Fi are seen for the first time.
**Why human:** This needs a terminal printing codes, and a real phone or network.

#### 4. Withdrawing a pairing (CR-51, X-01, D-24)

**Test:** While Pairing shows, leave Allow for Pair:
- by Don't pair, Back, a swipe, Up, PageUp or Shift+Space, and the rail's Pair tick;
- by Scan a fresh code after expiry;
- by Back from Lost.

Then check, from a paired Allow, that Back keeps the binding.
**Expected:** No binding is stored from that code, and the computer's `list_browsers` drops it, except in D-24's window. A binding from before reconnects. A paired Allow's Back keeps its binding.
**Why human:** This needs a computer and real sockets.

#### 5. Pairing edge cases (WR-51, WR-52, IN-56)

**Test:**
- Turn FSB off on Pair or Allow, then tap Allow pairing.
- From a paired Done, press Back, and tap the rail's Pair tick.
- Pause the agent, then re-pair with a used code, and then with a fresh one.
**Expected:**
- With FSB off, the onboarding goes to Access, keeping the code that was read.
- From the paired Done, Allow and Pair stay.
- The Pause stays for the used code and ends once a fresh pairing goes out.
**Why human:** This is device state and a live service.

#### 6. The camera question (WR-53, WR-54, WR-55, WR-56, IN-55, IN-58)

**Test:**
- Tap Scan code twice quickly.
- From Shut, open App info and go Home.
- Start a scan while another app holds the camera.
- Tap the agent notification on Pair or Allow, and over the camera prompt.
- Dismiss and refuse the prompt.
- On API 30-32, open Recents with a frozen frame.
**Expected:**
- One prompt shows.
- The agent is refused for up to 10 minutes, and not after.
- The scan shows "Could not start the camera." and Try again rebinds it.
- The notification tap keeps the step.
- Dismissed shows Allow camera; refused twice shows Open settings.
- On API 30-32 the Recents card is blank and screenshots are refused while the frame is held.
**Why human:** This needs Android's permission controller, another app holding the camera, and an API 30-32 image.

#### 7. On the S24 (One UI, Android 17), only when the owner says so

**Test:** Check:
- the fonts and the 600/800 weights, and the headline's fit;
- the restricted settings and App info;
- the haptics on Code read and Paired;
- the camera's blur-in;
- the glow's frame cost (`dumpsys gfxinfo`);
- Samsung's wording on Access in each language.
**Expected:** Each looks and behaves as the design shows. Each difference is written down.
**Why human:** The owner's phone. Device checks log and continue (CLAUDE.md).

#### 8. API 30

**Test:** Run the onboarding on API 30.
**Expected:** Everything works. The camera's blur-in is not drawn there.
**Why human:** No API 30 image is installed.

#### 9. TalkBack and the largest text

**Test:** Go through the five steps with TalkBack, then use the largest text at 360 x 640.
**Expected:**
- The rail's words, the cue and focus after each flight are right.
- In the finder only the camera message is read, and Allow does not announce the countdown.
- The steps fit or scroll as D-10 says.
**Why human:** Screen-reader output and system font scale.

#### 10. The agent refused while the onboarding shows (D-20)

**Test:** With an agent connected, call tools while the camera question shows and while any step shows.
**Expected:** The calls are refused with FSB's own-screen words.
**Why human:** This needs a live agent session.

#### 11. Other ways in, rebuilds and process death

**Test:**
- Pair again on the Stopped screen, with FSB on and off.
- Unpair from each tab.
- Make a Safeguard request on a phone not yet onboarded.
- Switch dark mode on Allow.
- Kill the process on Allow.
**Expected:**
- Pair again opens Pair, or Access with FSB off.
- Each Unpair lands on Overview.
- The Safeguard request opens Safeguard.
- The code and state survive the dark mode switch.
- After the kill, the onboarding returns on Pair with nothing read.
**Why human:** Device lifecycle.

#### 12. Translations

**Test:** Have a native speaker check the 13 translations of the 102 onboarding strings.
**Expected:** Natural wording, with product names unchanged.
**Why human:** Language quality.

### Override Suggestion

**This looks intentional.** The review gave two fixes for IN-52 ("Drop 'or from the computer', or wire the reconnect's auth refusal to unpaired()"), and the fix pass took the first. If the owner agrees, add this to this file's frontmatter, and the status becomes `human_needed`:

```yaml
overrides:
  - must_have: "An Unpair, from Settings or from the computer, lands on Overview from any tab and never opens the onboarding (D-02): the panel takes HandsetState.unpairs and returns to Overview when the count passes the last one it saw"
    reason: "D-02 names an Unpair, not a computer that forgets the phone. Review IN-52 found the computer half was never wired: pair --phone --forget only makes the phone fail to reconnect. The fix pass corrected the comments (45e3182), and ShellScreenTest pins the two phone-side callers. An Unpair made on the phone, in Settings or by the service, lands on Overview from any tab."
    accepted_by: "{owner}"
    accepted_at: "{ISO timestamp}"
```

Either way, correct 12-08-SUMMARY.md (lines 84 and 369) and DEVICE-GAP.md (line 812). As they stand, they promise a check that fails.

### Gaps Summary

There is one gap, and it is narrow. Plan 12-08 promised that an Unpair from the computer would also bring the panel back to Overview. The code moves the Unpair count only for an Unpair made on the phone. When the computer runs `pair --phone --forget`, the phone just fails to reconnect, and the panel stays where it is. The code review found this as IN-52 and corrected the comments, not the behaviour. The plan's truth, its threat T-12-42, the 12-08 summary and the DEVICE-GAP checklist all still say it works. D-02, the owner's decision, does not name the computer, so this is a gap against the plan, not against the contract.

Nothing else in the code falls short of the plans or the decisions:
- The roadmap goal holds.
- Four of the five success criteria are verified.
- The fifth (SC1) and the review fixes wait on the device checks above.
- The gate is green: 1705 tests, lint, the forbidden scan and the boundary.

Two records need refreshing either way: DEVICE-GAP.md and STATE.md (W1, W2).

---

_Verified: 2026-12-22T22:56:53Z_
_Verifier: Claude (gsd-verifier)_
