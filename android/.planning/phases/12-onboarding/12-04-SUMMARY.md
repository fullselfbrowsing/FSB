---
phase: 12-onboarding
plan: 04
subsystem: phone-app
tags: [kotlin, compose, onboarding, accessibility, motion, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01: Onboarding (on, skipped, opened, open(), next, back), OnboardingFlow.link and OPENED_MS, OnboardingPalette and ObFixed. 12-02: ObItem, ObMotion and ObTransition. 12-03: OnboardingHost (flow, calm, update, next, back, press), rememberFlight, Modifier.flies, Modifier.obClick, ObPaneTitle, ObMark, LocalObHost, LocalObPalette and OnboardingActions. 12-06: OnboardingCopy"
  - phase: 11-redesign
    provides: "ProductUi.kt cssAngleBrush, LeftToRight, Dp.asText and autoMirror; indicator/CssMotion.kt skiaRadius, shadowSigma, mix, Keyframes, FloatTransition and ColorTransition; SettingsTab.kt openPage and agentNotificationShows; Words.kt sentences and Words.locale; Dates.monthDay; TokenStore; HandsetState.bindingVersion"
provides:
  - "OnboardingParts.kt: ObSizes, obText, ObIcon, ObIcons, ObGlyph, Modifier.obShadow, ObGo with GoState (Ready, Wait, Done), ObBack, ObSkip, ObNav, ObEyebrow, ObHeading with ObDisplay (H1, H2, End), ObLead, ObMessage with ObTone, ObSwitch, ObTile, FeatureList with ObFeature, FactList with ObFact"
  - "ObMotion: SPIN_MS and spinAngle, PULSE_MS and pulse, KNOB and knobProgress, VAST and vastLit"
  - "OnboardingSteps.kt: fsbOn(context), rememberFsbOn(), WelcomeStep(host, actions), AccessStep(host, actions), DoneStep(host, actions)"
  - "SettingsTab.kt: internal notificationsTapped(context, activity) and internal agentNotificationShows(), shared by the Settings tab and Access"
affects: [12-05, 12-06, 12-07, 12-08, 12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A step body is one root Column fitted by the plane; Done adds two full-frame own parts after it, the large wordmark and the version"
    - "A margin of an element that is itself the flight item sits outside Modifier.flies; a margin inside a wrapper item sits inside it"
    - "Switch rows: obClick(Role.Switch) outside clearAndSetSemantics, which names the row and sets its toggle state"
    - "One-item TalkBack rows (features, facts, groups, the breadcrumb, a message) use semantics(mergeDescendants = true)"
    - "Each CSS-transitioned property of a part runs its own Transitioned value, driven from a LaunchedEffect on the frame clock"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt

key-decisions:
  - "The gradient word's box is read from the text's layout into state that a custom ShaderBrush reads, because Compose gives a span's brush the whole paragraph's size"
  - "A switch's border, fill, knob colour and knob move each run their own .25 s ease transition, as CSS transitions each property from where it is"
  - "Every click on a plane presses its flight item first, as the design's click handler does for any button (line 573)"
  - "A shadow's blur is converted to px before Skia's radius, as 12-03's cssShadow does"
  - "Done's group labels give TalkBack the label as written through the label's semantics text, so the merged group still reads its value"
  - "The version's letter spacing is measured at the line's ends and cut off evenly, whatever Android adds there"
  - "Explore FSB's hold calls the newest OnboardingActions, through rememberUpdatedState"

patterns-established:
  - "Step pins: OnboardingWiringTest reads OnboardingSteps.kt without comments and pins the pages, the guard, the shared switch, the binding reads, the hold and the pane titles"
  - "Metric parity: OnboardingParityTest parses each ObSizes value from its rule in Main.html"

requirements-completed: []

# Metrics
duration: 47min
completed: 2026-12-22
---

# Phase 12 Plan 04: Welcome, Access and Done Summary

**Welcome, Access and Done are drawn on the 12-03 stage at the design's metrics.**
- **Shared parts:** OnboardingParts.kt holds the buttons, headings, message, switch and lists that 12-05 to 12-07 build on, all from `OnboardingPalette` and `ObSizes`.
- **Access:** it reads FSB-on again on every resume and opens only Android's own pages, through `openPage`.
- **Notifications:** its switch is the Settings tab's own tap and state.
- **Done:** it shows the setup from the stored binding, never its secret. Explore FSB lights the large wordmark and holds 1.4 s before handing over to the host.

## Performance

- **Duration:** about 47 min
- **Started:** 2026-12-22T16:05Z
- **Completed:** 2026-12-22T16:53Z
- **Tasks:** 3 of 3
- **Files:** 2 created, 5 modified

## Accomplishments

### Shared parts and small motions (Task 1)

- **ObSizes.** Every metric of the steps, each with its Main.html line:
  - `.go` 52 high, radius 12, gap 9; `.back` 52;
  - `.skip` 44, 4 above; `.nav` 20 above, gap 10;
  - `.tile` 36 at radius 9; `.feat .tile` 42 at radius 12;
  - `.sw` 48 x 28 with a 2 border at radius 14; the knob 16, inset 4, travel 20, scale 1.25;
  - `.msg` gap 8, 12 above, at least 20; `.say` 32; `.foot` 48;
  - the margins below the eyebrow (12), `.h2` (10), `.h1` (16) and `.end .h2` (12).
- **obText.** A style from size, line height, weight, letter spacing in em and family: the system sans, or the platform monospace for the mono roles. Its line box is `LineHeightStyle(Alignment.Center, Trim.None)` (UD-21).
- **ObGo.** It has three looks, and a change between them is instant:
  - **Ready:** the 135 degree gradient, with its 0 4 14 `shine` shadow under it;
  - **Wait:** raised and outlined, a 15 spinner in `primary` turning once a second, and disabled;
  - **Done:** outlined in `ok`, with the 13.1 x 15 check.
  Its label is a polite live region, and a press makes the button the flight's door.
- **The other parts:**
  - **Controls.** `ObBack` (52 x 52, `ic_back` mirrored, "Back"), `ObSkip` and `ObNav`.
  - **Text.** `ObEyebrow` is mono .14em in `hot`. `ObHeading` covers H1, H2 and End. `ObLead` is centred and balanced, or starts where the words do and breaks as a paragraph.
  - **ObMessage.** It is one merged item, and live by default (UD-7).
  - **ObSwitch.** The pulse is a ring of spread only, drawn outside the switch's box with `ClipOp.Difference`.
  - **Lists.** `ObTile`. `FeatureList` is max-content wide and centred, no wider than the column (UD-11). In `FactList`, each fact is one item.
- **The gradient word.** `ObHeading` draws a `*`-marked run with a `RunBrush`:
  - It reads the run's box, which `onTextLayout` sets from `getPathForRange`.
  - It draws the 135 degree gradient there, in the paragraph's coordinates (Pattern 12).
  - TalkBack reads the text without the marks.
- **ObMotion.**
  - `spinAngle`: linear, 360 degrees a second, and 0 when calm.
  - `pulse`: (spread, alpha) through 0%, 50% and 100%, ease-in-out in each half, and (0, 0) when calm.
  - `KNOB` and `knobProgress`: .25 s `ease`.
  - `VAST` and `vastLit`: 1.4 s `ease`, lit at once when calm.

### Welcome and Access (Task 2)

- **SettingsTab.kt.**
  - The Notifications click body moved, unchanged, into `internal fun notificationsTapped(context, activity)`, and `NotificationsRow` calls it.
  - `agentNotificationShows()` is internal.
  - Every SettingsCopyTest and NotificationAskTest pin still holds, including one `startActivity(` and `activity.askForNotificationsFromSettings()`.
- **FSB on.**
  - `fsbOn(context)` is the running service, or `NotificationAsk.serviceEnabled` over `ENABLED_ACCESSIBILITY_SERVICES`.
  - `rememberFsbOn()` reads it again when `activeState` changes and on every ON_RESUME.
- **WelcomeStep (W1).** Centred in the step:
  - the H1 with its gradient word (k 0);
  - the lead (k .3);
  - three features (k .5, .58 and .66);
  - Get started with its mirrored arrow (k .8), calling `host.next()`;
  - Skip setup for now (k .9).
  Its pane title is "Welcome".
- **AccessStep (A1-A3, A-n).**
  - **Top of the step.** From 27 below the top: the eyebrow (k 0), the H2 (k .08) and the lead (k .2).
  - **The settings card (k .38).**
    - The breadcrumb pill is one TalkBack item.
    - FSB's row: a switch whose state is FSB on, read as "Full Self Browsing", with the click label "Open settings" (UD-8). It holds the black app icon with the white mark and `ObSwitch(on, hint = !on)`.
    - The "Other app" row is hidden from TalkBack (UD-29).
  - **The message (k .46).** "Android asks you to confirm..." while FSB is off, or "FSB is on" in `ok` with its check.
  - **The blocked note (k .55), while FSB is off.**
    - It has the dashed 3/2 dp `strong` border (UD-17).
    - "Switch blocked?" is in `ink` at 600, and "App info" in `hot` at 600.
    - The ellipsis is inline, 3 each side and 2 below the baseline.
    - The words are joined with `sentences()`.
    - The whole note opens App info. TalkBack reads it with "More options" in place of the icon (UD-4).
  - **The Notifications row (k .62).** The Settings tab's state and tap; it never moves the step.
  - **The buttons.** Back (k .7). Open settings with the external icon becomes Continue with the arrow once FSB is on (k .75). Skip (k .8).
  - **Pane title.** "Turn on FSB".

### Done (Task 3)

- **The binding.** It is read on `Dispatchers.IO`, keyed on `HandsetState.bindingVersion`. Only the purpose, dial and expiry are read:
  - `OnboardingFlow.link(purpose ?: PURPOSE, dial ?: LOOPBACK)`;
  - the expiry as a `LocalDate` in the system zone.
- **Paired (D1, D2).**
  - **Badge (k 0).** The gradient circle with an 8 dp `soft` ring over the `halo` shadow, and the 21 x 24 check in white.
  - **Groups.** In two equal columns: Connection (Wi-Fi or USB, k .3); Computer (the address or "Computer", in mono 14, left to right, k .37); Access (check and "Granted", k .44); and Paired until (`Dates.monthDay`, k .51).
  - **The more line (k .62).**
- **Skipped (D3).**
  - **Badge.** Raised, with an 8 dp `ghost` ring and the forward icon.
  - **Groups.** Computer "Not paired" (k .3), and Access "Granted" or "Off" from `flow.on` (k .37).
  - **Headings and pane title.** "Set up later." and its lead.
- **Groups.** A label at 11/14, 600, .18em, uppercase in `Words.locale`, which TalkBack reads as written; a 24 x 1.5 `primary` rule; and the value at 16/22. Each group is one item.
- **Explore FSB (k .55).**
  - A press calls `host.update { it.open() }`, and the button becomes "FSB is running" in its Done look.
  - `ExploreHold` waits `OnboardingFlow.OPENED_MS`, calm or not, then calls `actions.explore()` on the newest actions.
- **VastMark (k .7).** It is outside the fit and never scaled.
  - **Mark.** The 224 mark, its bottom 72 below the layer's, in an offscreen layer that a `DstIn` gradient fades from 22% to 74%.
  - **Halo.** A 360 wide ellipse at the mark's top, from `shine` to `shine` at 0 (UD-27).
  - **Light-up.** The mark's colour is `CssMotion.mix(ink at 10%, primary at 36%, vastLit)`, and the halo goes from .5 to 1.
  - **TalkBack.** Hidden.
- **VersionMeta (k .5).** It is outside the fit.
  - **Placement.** Centred, 28 above the layer's bottom, the 8 x 8 triangle's foot on the text's baseline, then 6, then the version at mono 12/16 .3em.
  - **Spacing.** `Spaced` trims the letter spacing at the ends.
  - **TalkBack.** One image node, "Version" and the number. The number comes from `versionName`, as VersionLine reads it, and VersionLine is unchanged.

## Task Commits

1. **Task 1: The shared parts, their sizes and their small motions**: `5caf64b` (feat)
2. **Task 2: Welcome and Access**: `2d63402` (feat)
3. **Task 3: Done, with Explore FSB's 1.4 s light-up**: `2efa027` (feat)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs). STATE.md and ROADMAP.md are left to the orchestrator.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt` (629 lines): the shared parts, with the sizes, styles, icons and shadow they draw with.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt` (735 lines): FSB on, Welcome, Access and Done, with the large wordmark and the version.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt`: the spin, the pulse, the knob and the light-up.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt`: `notificationsTapped` extracted, and `agentNotificationShows` made internal.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt`: four new tests:
  - `theSpinnerTurnsOnceASecondAndStopsWhenCalm`
  - `theSwitchHintPulsesOutAndBackAndNotWhenCalm`
  - `theSwitchAndTheLargeMarkTakeTheirTimeOrNoneWhenCalm`
  - `stepMotionIsTheCss`, which pins CSS lines 203, 204, 208, 209, 213 and 217
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt`: `stepMetricsAreTheCss`. It parses each ObSizes value from its rule, after confirming the rule's selector on its line.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`: two new tests:
  - `welcomeAndAccessOpenAndroidsOwnPages`
  - `doneShowsTheSetupAndHoldsBeforeOverview`

## Decisions Made

- **The gradient word.** Compose 1.13's `ShaderBrushSpan` gives a span's brush the paragraph's size. So the run's box goes through snapshot state that the brush's `createShader` reads, and `derivedStateOf` in the span tracks that read. Before the first layout the gradient spans the paragraph.
- **Switch motion.** Each switch colour and the knob's move run their own transition, all on `ObMotion.KNOB`. A hint switch turning on therefore keeps its `primary` outline instead of starting again from `rail`. `knobProgress` is still provided and tested.
- **Rows and TalkBack.**
  - The FSB and Notifications rows put `obClick(Role.Switch)` outside `clearAndSetSemantics`. The row keeps its click, role and click label, and is named and stated only as UD-8 says.
  - The blocked note uses the same order with `Role.Button`.
- **Group labels.** They are cleared and set to their original-case text. A `contentDescription` there would make TalkBack read only the label and skip the merged value.
- **Shared parts.** The parts the plan names are built, plus:
  - `ObIcon` and `ObIcons`, `ObGlyph` and `obShadow`;
  - `ObNav`, `ObTone`, `ObFeature` and `ObFact`;
  - the `ObSizes` entries `GO_GAP`, `SWITCH_BORDER`, `SWITCH_RADIUS` and `END_BOTTOM`.
  `ObGo` draws the spinner and check itself in Wait and Done.
- **Names in Done.** The Done helpers are named `DoneBadge`, `SetupGroup`, `GroupGrid` and `VERSION_MARK`. ProductUi already has an internal `Badge`, and SettingsTab has a private `Group`.
- **The FSB-on sync.** It is left where 12-07's plan puts it (line 276): `OnboardingPages` copies `rememberFsbOn()` into `host.flow.on`. AccessStep and Done read `host.flow.on`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Shadows take Skia's radius from the blur in px**
- **Found during:** Task 1
- **Issue:** The plan writes `BlurMaskFilter(px(skiaRadius(shadowSigma(14))))`. Skia's sigma-to-radius inverse has a fixed .5 pixel offset, so it must be computed on device pixels. Computed in dp and then scaled, the radius is about 1.7 px short at 3x.
- **Fix:** `obShadow` computes `skiaRadius(shadowSigma(blur.toPx()))`, as 12-03's `cssShadow` does. It is used for the Go button's shine and the Done badge's halo.
- **Files modified:** OnboardingParts.kt, OnboardingSteps.kt
- **Commit:** 5caf64b, 2efa027

**2. [Rule 1 - Bug] The blocked note joins its two sentences with sentences()**
- **Found during:** Task 2
- **Issue:** The plan's "a space" between "Switch blocked?" and the how-to is wrong in Japanese and Chinese, which join sentences with no space.
- **Fix:** The words are `sentences(BLOCKED, blockedHow(...))`, the app's `common_sentences` join. The bold run is found by its text, and the ellipsis is a U+FFFC mark replaced by inline content.
- **Files modified:** OnboardingSteps.kt
- **Commit:** 2d63402

**3. [Rule 2 - Missing critical functionality] Every click on a plane presses its flight item**
- **Found during:** Tasks 1 and 2
- **Issue:** The plan names the press only for `ObGo`. But the design's click handler (line 573) records a press for any button or link on the stage, and the door is the item pressed.
- **Fix:** Each of these presses its item before acting:
  - `ObBack` and `ObSkip`;
  - FSB's row, which presses the `.set` card's item;
  - the blocked note;
  - the Notifications row.
- **Files modified:** OnboardingParts.kt, OnboardingSteps.kt
- **Commits:** 5caf64b, 2d63402

**4. [Rule 1 - Bug] The version's letter spacing is trimmed by measurement, not by a fixed amount**
- **Found during:** Task 3
- **Issue:** The design cancels the trailing .3em with a negative end margin. Android adds the spacing half before and half after each letter, and may leave it off at a line's ends on newer platforms (Pitfall 10, A6). No fixed trim is right on both.
- **Fix:** `Spaced` measures the text with and without spacing. What Android added beyond the gaps between letters is cut off evenly at both ends, so only the spacing between letters shows.
- **Files modified:** OnboardingSteps.kt
- **Commit:** 2efa027

## Issues Encountered

- **No compile errors.** Before the build, the new names were checked for clashes in the package, and the Done helpers were renamed. `MultiParagraph.intrinsics.maxIntrinsicWidth` was confirmed public in ui-text 1.13 with `javap`.
- **Fast Gradle runs.** Some guarded runs printed "BUILD SUCCESSFUL in 2s". The test results' and APK's timestamps were checked each time, and each run had compiled, tested and assembled fresh.

## Verification

- **Full build.** `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: BUILD SUCCESSFUL.
  - 145 suites and 1659 tests: 1 skipped (pre-existing), 0 failures, 0 errors. That is 7 more than 12-03's 1652.
- **Onboarding suites:**
  - Camera 26
  - Copy 4
  - Flow 34
  - Frames 4
  - Motion 14
  - Parity 10
  - Wiring 7
- **Other suites:** SettingsCopyTest 16, SettingsWiringTest 10, NotificationAskTest 8 and PhoneDesignTest 5 pass unchanged.
- **Repo checks.**
  - `node android/check-forbidden.mjs`: clean, 12 needles.
  - `node scripts/check-repo-boundary.mjs`: exit 0.
- **Non-vacuity.** Four pins were broken on purpose:
  - `GO_HEIGHT` changed from 52 to 50;
  - `PULSE_MS` changed from 1,900 to 1,800;
  - the hold changed to `DOOR_MS`;
  - `Uri.fromParts` changed to `Uri.parse`.
  As expected, exactly the five new step tests failed:
  - `stepMotionIsTheCss`
  - `theSwitchHintPulsesOutAndBackAndNotWhenCalm`
  - `stepMetricsAreTheCss`
  - `welcomeAndAccessOpenAndroidsOwnPages`
  - `doneShowsTheSetupAndHoldsBeforeOverview`
  The three files were restored from their commits with `git checkout --`, and the 99 onboarding tests were re-run green.
- **Acceptance greps.**
  - `LineHeightStyle.Trim.None` in OnboardingParts.kt: 1.
  - `MaterialTheme` in its code: 0.
  - `internal fun notificationsTapped` in SettingsTab.kt: 1.
  - `startActivity(` in OnboardingSteps.kt's code: 0.
  - `readSecret(` in OnboardingSteps.kt's code: 0.
  - ProductUi.kt has no diff.
- **Devices.** The app was not installed or run on a device or emulator, as the run notes ask. That check is 12-10.

## Known Stubs

None blocks this plan's goal, which is the three steps and their parts.
- **Not hosted yet.** `WelcomeStep`, `AccessStep` and `DoneStep` are not called yet. 12-07's `OnboardingPages` puts them in the stage's `plane(step)` and syncs `rememberFsbOn()` into `host.flow.on`.
- **Done's first frames.** Done starts from `DoneSetup(null, null)` until its first read off the main thread, so for a frame it would show USB and no date. The Done plane is composed when the stage starts, long before it is reached.
- **Parts not drawn here.** `GoState.Wait`, `FactList` and `ObMessage`'s `least` for `.say` and `.foot` are for 12-05 and 12-06. This plan's steps do not draw them.

## Threat Flags

None new. No network, auth or schema surface was added. The plan's four mitigations are in place and pinned:
- **T-12-12.** Accessibility, App info and the notification settings open only through `openPage`. There is no `startActivity(` in OnboardingSteps.kt, and SettingsTab.kt still has exactly one.
- **T-12-13.** The Access switch's tap is `notificationsTapped`, which asks through `askForNotificationsFromSettings()`. Nothing new asks for the permission.
- **T-12-14.** Done reads only the purpose, dial and expiry, on `Dispatchers.IO`. `readSecret(` is pinned absent.
- **T-12-15.** No Android screen and no "Restricted settings allowed" toast are drawn. `Toast.makeText` is pinned absent from the steps.

## For 12-10 (device and design check)

1. **Letter spacing.** Check that the version line is centred against the Done PNGs, on API 30 and on the S24's Android 17. Done's group labels (.18em, centred) keep Android's own edge spacing, so they may sit up to about .09em off the CSS centre.
2. **The gradient word.** Check "autonomous" against the Welcome PNGs. When the run wraps, its box spans all its lines, whereas CSS slices one box across the fragments. Check one language where the run wraps.
3. **Weight 800.** API 30's system Roboto has no 800, so the headings may draw at 700 or 900. Compare all three headings.
4. **The large wordmark.**
   - **Placement.** Check its centring (ObMark's box includes the B) and the DstIn fade from 22% to 74%.
   - **Halo.** Check the halo on a phone narrower than 360 dp, where the layer clips it, as the CSS mask does.
   - **Overlap.** Check where it overlaps the more line on short phones.
5. **The blocked note.** Check the inline ellipsis (9.3 dp wide, hanging 2 dp below the baseline) and the 3/2 dp dashes against the dark Access PNG (UD-17).
6. **The switch.** Check the pulse ring at 8 dp spread, the knob at 1.25 when on, and the 6 dp knob inset.
7. **Done badge.** Check the halo's blur under the 8 dp ring, and the ghost ring when skipped.
8. **Inline ellipsis line height.** Check that the 11 dp placeholder does not grow the note's line past 19.

## Next Phase Readiness

**For 12-05 and 12-06 (Pair and Allow):**
- **Buttons.** `ObGo(label, item, modifier, state, leading, trailing, enabled, onClick)`:
  - `GoState.Wait` draws the spinner and takes no tap.
  - `GoState.Done` draws the check.
  - It presses its item.
- **Other parts.** `ObBack`, `ObSkip`, `ObNav`, `ObEyebrow`, `ObHeading(…, ObDisplay.H2)`, `ObLead`, `ObTile` and `FactList(ObFact…)`. `ObFact` captions are `AnnotatedString`, for mono runs.
- **ObMessage(text, modifier, tone, icon, live, least).** Its 12 above sits inside the passed modifier, for wrapper items. Use `least = ObSizes.SAY_MIN` or `FOOT_MIN`, and `live = false` for the countdown (UD-7).
- **Sizes and styles.** `ObSizes`, `obText` and `obShadow`. `ObIcons` has the arrow, external, spinner, check and back icons.

**For 12-07 (OnboardingPages):**
- **The steps.** Call `WelcomeStep`, `AccessStep` and `DoneStep(host, actions)` from `plane(step)`.
- **FSB on.** Copy `rememberFsbOn()` into `host.flow.on`.
- **Done's nodes.** Done emits three root nodes, in this order: its column, the large wordmark and the version line. The column is fitted; the other two are the layer's own parts.
- **Explore.** `actions.explore` is called 1.4 s after Explore FSB.

**For 12-08:** `fsbOn(context)` gives the entry's FSB-on.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingParts.kt, OnboardingSteps.kt, OnboardingMotion.kt, SettingsTab.kt, OnboardingMotionTest.kt, OnboardingParityTest.kt and OnboardingWiringTest.kt
- FOUND: commits 5caf64b, 2d63402 and 2efa027
- No Co-Authored-By trailer in this plan's commits. STATE.md, ROADMAP.md, ProductUi.kt and OnboardingScreen.kt are unchanged by this plan.
