---
phase: 12-onboarding
plan: 03
subsystem: phone-app
tags: [kotlin, compose, onboarding, motion, accessibility, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01: Onboarding (step, ticks, next, back, railTo, slideTo, may, nudge, clearNudge, cueFill, cueAway), ObStep, ObTick, OnboardingFlow.NUDGE_MS, OnboardingPalette and onboardingPalette(). 12-02: ObCamera, Depth (frameDt, drag, api30Alpha), Look, ObItem, Settle, ObMotion and ObTransition. 12-06: OnboardingCopy (STAGE, TAG, RAIL, FSB and name)"
  - phase: 11-redesign
    provides: "OneScreen.kt fitSize; indicator/CssMotion.kt Transitioned, FloatTransition, ColorTransition, skiaRadius and mix; BrandFold.reducedMotion; ProductUi.kt LeftToRight, Dp.asText, wordmark and wordmarkFonts; R.drawable.ic_agent"
provides:
  - "OnboardingHost: the flow, the camera, the frame tick, calm, update, next, back, go, press, haptic, slide, settle, rest and project"
  - "rememberOnboardingHost(start) and OnboardingScreen(host, actions, focusReady, backLeaves, plane)"
  - "The step-body API: rememberFlight(k, always), Modifier.flies(item, shadow), Modifier.obClick(role, enabled, onClickLabel, shape, onClick), Modifier.obFocusRing(shape, outset), ObPaneTitle(title), LocalObHost, LocalObActive, LocalObPalette, LocalObPlane, OnboardingActions(skip, explore, leave) and ObHaptic"
  - "ObMark(size, color, described): the F, S and B mark at any size, for 12-04 and 12-07"
  - "The chrome: the header, the glow, the bloom, the rail with its slide and labels, and the cue"
affects: [12-04, 12-05, 12-07, 12-08, 12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "One withFrameNanos loop, woken by a conflated kick and stopped at rest, bumps a tick that only graphicsLayer and draw lambdas read, so a flight recomposes nothing"
    - "Window-sized planes with the insets inside their padding, so the live plane's scroll never clips a flight"
    - "A plane fitted with fitSize and placeWithLayer from the top-left, as OneScreenPolicy does"
    - "Off-plane content made inert: clearAndSetSemantics, focus refused on entry, and no pointer input from obClick"
    - "CSS transitions set in a SideEffect and run by their own withFrameMillis loop only while one runs"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt
  modified: []

key-decisions:
  - "The planes are window-sized, with the safeDrawing insets inside PlanePolicy's padding. A separate frame Spacer gives host.frame, camera.setStage and the stage's focus ring (UD-1)"
  - "The plane fade uses CompositingStrategy.ModulateAlpha, so the light set's .3 fade does not render offscreen and clip flights"
  - "With a keyboard, the stage takes focus back after a step change unless a rail tick holds it"
  - "The engine runs in dp, the design's px. Modifier.flies takes the fit from its bounding box's width over its own width"
  - "The swipe measures the frame's height. A second finger before the hold abandons it, and a cancel settles in a finally"
  - "The cue's fill grows from the physical left in every language, as .cf{left:0} does"
  - "Blur and saturation effects exist only on API 31 and up, from a cache bounded at 512 entries"

patterns-established:
  - "Stage wiring pins: OnboardingWiringTest reads OnboardingScreen.kt without comments and pins the loop, the planes, the input, Back, and the chrome's order and values"

requirements-completed: []

# Metrics
duration: 54min
completed: 2026-12-22
---

# Phase 12 Plan 03: The onboarding stage Summary

**The onboarding stage, in OnboardingScreen.kt, runs on 12-02's engine.**
- **Planes:** five window-sized planes are fitted with `fitSize`. Only the current one is live and named for TalkBack.
- **Motion:** one frame loop recomposes nothing while a flight runs.
- **Input:** a swipe, the keys, the rail, haptics and Back.
- **Chrome:** the design's header, glow, bloom, rail and cue.
- **Item API:** what the step bodies of 12-04, 12-05 and 12-07 are drawn with.

## Performance

- **Duration:** about 54 min
- **Started:** 2026-12-22T15:09:08Z
- **Completed:** 2026-12-22T16:03Z
- **Tasks:** 2 of 2
- **Files:** 2 created

## Accomplishments

### Mechanics (Task 1)

- **Host.** `OnboardingHost` holds the flow in state, the `ObCamera`, the frame tick and calm.
  - `update` sets the camera on a step change, on the `System.nanoTime() / 1e6` clock, and kicks the loop. It counts a new nudge, and `next` counts a repeated one, so the nudge's timer restarts.
  - `go(step)` is `update { it.railTo(step) }`, as 12-01 asks. `slide` is `slideTo`, with a Tick when the step under the finger moved.
  - `settle()` follows 12-02's release:
    - Next gives a Tick, then `next()`.
    - Back gives a Tick, then `back()`.
    - Nudge calls `next()`.
    - Home kicks.
  - `haptic` gives CONFIRM or CLOCK_TICK through the view.
- **Frame loop.** One `withFrameNanos` loop is woken by a conflated kick. It steps `Depth.frameDt` and `camera.frame`, bumps the tick, and stops when `frame()` reports rest. Only `graphicsLayer` blocks and draw lambdas read the tick.
- **Calm.**
  - Calm is `BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())`. It is read at the start and again on every ON_RESUME, so a change to Remove animations made in Settings applies on return.
  - Setting it sets `camera.calm` and kicks.
- **Projection.** `project` sets scale, translation and alpha. The translation is in dp, times density.
  - On API 31 and up, a cached RenderEffect adds blur from `CssMotion.skiaRadius` with DECAL, plus saturation below .99.
  - On API 30, `Depth.api30Alpha` stands in for the blur.
  - Outsets of 32 dp keep a shadow or a blur from being cut at the layer's bounds.
- **Planes.**
  - **Padding.** `PlanePads` gives each step the design's padding.
  - **Fit.** `PlanePolicy` fits a plane with `fitSize(space, width, smallest)`, where `smallest` is `.6 / fontScale` held to .5 to .6. It scales the plane from the top-left with `placeWithLayer`. A plane that cannot fit scrolls at full size.
  - **The live plane.** The current plane carries a pane title, from `ObPaneTitle` or else `OnboardingCopy.name(i)`. It scrolls, and its `obClick`s take touches.
  - **The other planes.** Every other plane is inert.
  - **Order and fade.** The planes sort by `camera.zOrder(i)` and fade with PLANE_FADE.
- **Input.**
  - **Swipe.**
    - It has a 7 dp slop and runs in the Main pass with `awaitFirstDown(requireUnconsumed = false)`, so it takes over from a child's tap once it moves past the slop.
    - It is ignored when it starts with two fingers or when the plane scrolls.
    - It feeds `Depth.drag` over the frame's height into `camera.grab`.
  - **Keys.** Down and PageDown go forward, and Up and PageUp go back. Space goes forward and Shift+Space back. A key held with Alt, Ctrl or Meta passes through.
  - **Back.** `BackHandler` is enabled away from Welcome, or on Welcome when `backLeaves` is set. On Welcome it calls `actions.leave`; elsewhere it calls `back()`. There is no predictive back.
  - **Focus.** The stage asks for focus once `focusReady` is set.
- **Item API.** `rememberFlight`, `Modifier.flies`, `obClick`, `obFocusRing`, `ObPaneTitle` and the four locals.
  - `obClick` adds nothing when `LocalObActive` is false.
  - `obFocusRing` draws a 2 dp ring only in keyboard input mode.

### Chrome (Task 2)

- **Header.**
  - **Layout.** A 58 dp row sits inside the top and side insets, with 24 dp padding and a 14 dp gap. It is read first by TalkBack (traversal index -1).
  - **Contents.** It holds `ObMark(24.dp, palette.ink, described = true)` and the mono tag `OnboardingCopy.TAG`.
  - **Tag style.** 11/16 sp, `.16em`, muted, at the end. A layout modifier takes `.16em` off its width, the design's negative end margin.
- **ObMark.**
  - **F and S.** The F in Poppins 100 and the S in Poppins 900 come from `wordmark("F", "S")`. They are size E, with a line height of 1E and letter spacing of -.02E.
  - **B.** The `ic_agent` B is a tinted .8621E square. It sits .1408E before the end of the S's advance, with its bottom .0718E below the baseline.
  - **Direction.** The mark is always laid out left to right.
  - **TalkBack.** With `described = true` it reads as the image "FSB".
- **Glow.**
  - **Box.** A box 1.2W by 1.28H, at (-.1W, -.14H), sits behind everything.
  - **Motion.** It drifts with `ObMotion.glowDrift(t, calm)` and shifts with the step through GLOW_SHIFT.
  - **Fill.** A radial fill from soft to clear at .7, stretched to the design's ellipse.
  - **Drift loop.** The drift has its own `withFrameMillis` loop, which runs only while animations are on.
- **Bloom.**
  - **Source.** It follows the camera's V (`camera.cue()`) and is centred on the vanishing point.
  - **Size.** Its radius is 430 dp times (.3 + .9V).
  - **Fill.** Shine, to faint at .42, to clear at .72, at alpha V.
  - **When it is skipped.** It is not drawn when calm, or when V is 0.
- **Rail.**
  - **Place.** It sits at the end, centred inside the safe area. TalkBack reads it after the stage, under `OnboardingCopy.RAIL`.
  - **Ticks.** It has five 44 dp ticks.
    - Each is a button that calls `host.go(step)`.
    - A tick is disabled when the flow shuts it.
    - Each speaks `ObMotion.railSaid(flow)`, and the current one is `selected`.
  - **Tick drawing.** Width, alpha and colour come from the transitions. Each tick is drawn 6 dp from the end and mirrors in RTL.
  - **Slide.**
    - A slide, with a 7 dp slop, picks the step under the finger with `floor(y / h * 5)`.
    - It shows that step's label card: mono 12/16 sp, `.1em`, upper case in `Words.locale`, a card fill, a 1 dp edge, radius 8 and the design's shadow.
  - **Gesture exclusion.** `systemGestureExclusion` covers the middle 200 dp, so the system's edge Back does not take the slide.
- **Cue.**
  - **Place.** Bottom centre, 14 dp above the safe area.
  - **Words.**
    - The words are `ObMotion.cueSaid(flow)` in upper case: 11/14 sp, W600, `.2em`.
    - Their width is capped at the stage's width minus 48 dp.
    - Their colour is muted, mixed toward hot by the lift. It is fully hot while a nudge shows.
  - **Lift.** The words rise 2V and the 84 by 1.5 dp track rises 6V.
  - **Track.** Rail at .38, with a primary fill from CUE_FILL.
  - **Fade.** The whole cue fades with CUE_AWAY.
  - **TalkBack.** It is a polite live region, and its description is set only while a nudge shows.

## Task Commits

1. **Task 1: The stage's planes, frame loop, input and Back**: `b70d35d` (feat)
2. **Task 2: The stage's header, glow, bloom, rail and cue**: `153373b` (feat)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs). STATE.md and ROADMAP.md are left to the orchestrator.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt` (1061 lines). It holds:
  - the host;
  - the screen;
  - the plane policy and pads;
  - the style transitions;
  - the API 31 effects;
  - the chrome;
  - the step-body API.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`. Five tests read the screen without its comments:
  - `theStageFliesOnOneTickAndTurnsCalmOnResume`
  - `onlyTheCurrentPlaneIsLiveAndNamed`
  - `inputAndBackFollowTheDesign`
  - `noOnboardingFileUsesABannedLayoutOrMaterialColour`
  - `theChromeIsTheDesigns`

## Decisions Made

- **Units.** The engine runs in dp, the design's px, as 12-02's KDoc sets out.
  - `rest` measures an item from the frame's centre in dp.
  - `Modifier.flies` takes its fit as its bounding box's width over its own width, so a part outside a fitted plane gets a fit of 1.
  - `Modifier.flies` uses `composed`, with `onGloballyPositioned` before `graphicsLayer`.
- **Plane fade.** It uses `CompositingStrategy.ModulateAlpha`. Group opacity would render each plane offscreen and cut flights at the plane's bounds. Where a plane's own content overlaps, this differs from CSS group opacity (see 12-10 below).
- **Swipe.**
  - Its travel is measured over the frame's height.
  - A second finger before the hold abandons it.
  - A cancelled gesture still settles, in a `finally`.
- **Cue fill.** It grows from the physical left in every language. This is the design's `.cf{left:0}`, which UD-12 does not list among what mirrors.
- **Rail label padding.** It is 12/8 dp, because Compose draws a border inside the bounds. The label is hidden from TalkBack, since each tick already speaks its step.
- **Glow drift.** Its 16 s loop runs only while animations are on, and redraws only the glow. The engine's loop stops at rest (T-12-39).
- **Style transitions.** They are set in a `SideEffect` and run on their own `withFrameMillis` loop only while one runs.
- **Effects cache.** It is keyed by quarter pixels and hundredths, and cleared above 512 entries.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The stage takes keyboard focus back after a step change**
- **Found during:** Task 1
- **Issue:** A step change makes the old plane inert. That removes the focused control's clickable and leaves no focus target, so the arrow keys and Space stop working.
- **Fix:**
  - On each step change, the stage asks for focus again in keyboard input mode, unless a rail tick holds focus.
  - The stage's ring is drawn from its own focus state.
- **Files modified:** OnboardingScreen.kt
- **Commit:** b70d35d

**2. [Rule 1 - Bug] The planes are window-sized, with the insets inside (UD-1)**
- **Found during:** Task 1
- **Issue:** The live plane's `verticalScroll` clips vertically at its own bounds. Planes sized to the frame would cut a flight at the frame's top and bottom edges.
- **Fix:**
  - The planes fill the window. `PlanePolicy` puts the safeDrawing insets inside its padding, and the 36 dp pad stays on the rail's side in RTL.
  - A separate frame Spacer gives `host.frame` and `camera.setStage`, and draws the stage's focus ring 4 dp inside the frame.
  - Any extra part of a plane is measured at the frame's size, at the frame's top-left.
- **Files modified:** OnboardingScreen.kt
- **Commit:** b70d35d

## Issues Encountered

- **Wrong line citations.** Six citations of the design's lines in the KDoc were wrong. They were corrected before the commits, in comments only:
  - the `.layer` sections, 247-354;
  - `frame()` and `kick()`, 519-530;
  - `.cf`, 161 and 216;
  - `.cue.away`, 158 and 218;
  - focus-visible, 226-227;
  - the stage ring, 227.
- **Name clashes.** The transition helper is named `toward`, not `to`, so it cannot be read as Kotlin's infix `to`. The tick colour function is `tickHue`, so it does not clash with the `tickColor` property.
- **Build.** There were no compile errors. `compileDebugKotlin --rerun` showed no warnings in OnboardingScreen.kt after either task.

## Verification

- **Full build.** `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: BUILD SUCCESSFUL.
  - 145 suites and 1652 tests: 1 skipped (pre-existing), 0 failures, 0 errors.
- **Onboarding suites:**
  - Camera 26
  - Copy 4
  - Flow 34
  - Frames 4
  - Motion 10
  - Parity 9
  - Wiring 5
- **Other suites:** ShellScreenTest 21 and PhoneDesignTest 5.
- **Repo checks.**
  - `node android/check-forbidden.mjs`: clean, 12 needles.
  - `node scripts/check-repo-boundary.mjs`: exit 0.
- **Non-vacuity.**
  - Two pins were broken on purpose: `TransformOrigin(0f, 0f)` changed to `(0f, 1f)`, and `ObMark(24.dp` changed to `ObMark(20.dp`.
  - As expected, `onlyTheCurrentPlaneIsLiveAndNamed` and `theChromeIsTheDesigns` failed.
  - The file was restored byte for byte, and the suite was re-run green.
- **Acceptance greps.**
  - There is one `internal fun ObPaneTitle(`.
  - No `PredictiveBackHandler` and no `MaterialTheme.colorScheme` appear in code.
  - ProductUi.kt and ConsentActivity.kt are unchanged.
- **Devices.** The app was not run on a device or emulator, as the run notes ask. That check is 12-10.

## Known Stubs

None blocks this plan's goal, which is the stage itself.
- `OnboardingScreen` is not routed yet. 12-08 puts it in the app.
- The `plane` slot is filled by the step bodies of 12-04, 12-05 and 12-07.
- `OnboardingActions.skip` and `explore` are taken here and used by those bodies.

## Threat Flags

None new. No network, auth, file or schema surface was added. The plan's four mitigations are in place and pinned:
- **T-12-08.** Off the current plane, `obClick` returns the modifier unchanged (`if (!LocalObActive.current) return this`), so a hidden "Allow pairing" or "Skip" takes no touch.
- **T-12-09.** The other planes are `clearAndSetSemantics { }` and refuse focus on entry. Only the current plane has a pane title.
- **T-12-38.** The swipe, the keys and the rail call only `next`, `back`, `go` (`railTo`) and `slideTo`, which check `needs()` and `reach()`.
- **T-12-39.** The loop runs after a kick and stops at rest. When calm, the bloom is not drawn and the glow's drift loop does not run.

## For 12-10 (device and design check)

1. **Plane fade.** Compare the ModulateAlpha fade with CSS group opacity where a plane's content overlaps, at the light set's .3.
2. **Letter spacing.** Android puts half of the letter spacing before each glyph and half after it.
   - The tag sits about .08em further toward the end than in CSS, with its -.16em end margin applied.
   - The cue's words sit about .1em, roughly 1.1 dp, right of CSS.
3. **ObMark.** The B is placed from the S's laid-out width as its advance. Compare it with the Welcome PNG.
4. **Rail label.** Check its 12/8 dp padding against the design's card.
5. **Glow drift.** It redraws the glow every frame while animations are on. Check the cost on the Samsung.
6. **Cue fill in RTL.** It grows from the physical left in RTL too. Confirm that this is the design.

## Next Phase Readiness

**For 12-04, 12-05 and 12-07 (the step bodies):**
- **Where a body runs.** It is called as `plane(step)` inside a plane that provides `LocalObHost`, `LocalObPalette`, `LocalObPlane` and `LocalObActive`.
- **Flights.**
  - `rememberFlight(k, always)` adds an `ObItem` with its k to the plane, and removes it when the body leaves.
  - Put `Modifier.flies(item, shadow)` on the element that flies. `shadow = true` keeps room for a shadow.
- **Clicks.**
  - `Modifier.obClick(role, enabled, onClickLabel, shape, onClick)` is the one click to use. It takes no touch off the current plane, shows no ripple, and draws the keyboard focus ring.
  - Use `host.haptic(ObHaptic.Confirm)` for an accept and `host.press(item)` for a press flight.
- **Names.** `ObPaneTitle(title)` names the plane for TalkBack. Without it, the plane is named `OnboardingCopy.name(i)`.
- **Marks.** `ObMark(size, color, described)` draws the mark at the sizes 12-04 and 12-07 ask for.
- **Banned layouts.** No `Onboarding*.kt` file may use `BoxWithConstraints`, `LazyColumn`, `LazyRow`, `SubcomposeLayout` or `FlowRow`, because `fitSize` measures intrinsics. OnboardingWiringTest checks every such file in `shell/`.

**For 12-08 (routing):**
- Call `rememberOnboardingHost { start }` and `OnboardingScreen(host, actions, focusReady, backLeaves, plane)`.
- `focusReady` lets the stage take focus.
- `backLeaves` enables Back on Welcome, where it calls `actions.leave`.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingScreen.kt and OnboardingWiringTest.kt
- FOUND: commits b70d35d and 153373b
- No Co-Authored-By trailer in this plan's commits. STATE.md and ROADMAP.md are unchanged by this plan.
