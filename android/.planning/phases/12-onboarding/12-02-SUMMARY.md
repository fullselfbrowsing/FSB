---
phase: 12-onboarding
plan: 02
subsystem: phone-app
tags: [kotlin, onboarding, motion, flight-engine, css-parity, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01: ObStep, TickSay, ObTick, Onboarding (ticks, cueFill, cueAway, next, skip), OnboardingFlow.DOOR_MS, ObFixed.INACTIVE_LIGHT and INACTIVE_FADE_MS. 12-06: OnboardingCopy.name, railNow, railGo, railBack, railShut, nudge and CUE_BEGIN"
  - phase: 11-redesign
    provides: "indicator/CssMotion.kt: CubicBezier, CssMotion.EASE, EASE_IN_OUT and TEXT_IN, Keyframes, Transitioned, FloatTransition and ColorTransition"
provides:
  - "Depth: camera()'s constants and formulas (z, look, scale, inOut, out, duration, delay, follow, vanishingStep, cue, api30Alpha, frameDt, drag)"
  - "Look (alpha, blur, saturation, with the hidden, blurs and desaturates thresholds), ObTween, ObItem and Settle"
  - "ObCamera: add, remove, setStage, press, set, grab, release, frame, cue, zOrder, at, vx, vy and calm"
  - "GlowPose, ObTransition and ObMotion: glowDrift, glowShiftX, cueFillWidth, cueAwayAlpha, tickWidth, tickAlpha, planeAlpha, the seven transitions, railSaid and cueSaid"
affects: [12-03, 12-04, 12-05, 12-07]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A design script ported as plain Kotlin with plain fields, checked by replaying the design's recorded frames element by element"
    - "A CSS transition held as duration and curve, 0 ms under reduced motion, driving the existing Transitioned classes"
    - "Parity by reading the design's script and CSS as text and comparing each number with its constant"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCamera.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCameraTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFramesTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt
  modified:
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt

key-decisions:
  - "ObCamera.grab takes the time as a third argument, grab(g, mayForward, now): leave() runs inside grab() and needs the clock for the 1600 ms press window (line 517)"
  - "Each plane stores its door with the door's rest centre when the flight leaves it, as the script stores L.door; a removed item no longer serves as a door, a press or the cue's lead (isConnected)"
  - "Depth.cue rounds as Math.round does, floor(1000v + .5) / 1000, computed in double"
  - "release() with no drag held returns Home and changes nothing, as settle() returns early"
  - "GlowPose keeps the drift's scale and translate apart: the drift moves the box by scale x translate, and the progress shift (the CSS translate property) is added unscaled"
  - "Every ObTransition is 0 ms under reduced motion, where the design's CSS cuts transitions to .01s"

patterns-established:
  - "Frame replay: OnboardingFramesTest rebuilds the recorded flights from the markup's k values and compares every element of every Through and Code page"
  - "Engine parity: OnboardingParityTest.engineConstantsAreTheScripts reads camera()'s constants and formulas from Main.html"

requirements-completed: []

# Metrics
duration: 23min
completed: 2026-12-22
---

# Phase 12 Plan 02: The onboarding's flight engine and stage motion Summary

**The design's `camera()` ported as plain Kotlin, held to the frame pages' printed precision. Every inline value of the 12 motion pages is reproduced, and both recorded flights replay element by element. The glow, cue, ticks and planes are pure functions that sit at their CSS base under reduced motion, and the rail and cue speak the script's words.**

## Performance

- **Duration:** about 23 min
- **Started:** 2026-12-22T14:45:20Z
- **Completed:** 2026-12-22T15:08Z
- **Tasks:** 2 of 2, plus one KDoc-only follow-up commit
- **Files modified:** 7 (5 created, 2 modified)

## Accomplishments

- **`Depth` (D-05, D-08).**
  - It holds camera()'s constants:
    - from line 460: P 1200, BASE .12, T_FWD 594, T_BACK 522 and SPREAD 188;
    - from `fly()`: HOP 109, SOFT_MS 406 and SOFT_SPREAD 80;
    - the thresholds: REST .0005, HIDDEN .004, BLUR_MIN .05 and SAT_MAX .99;
    - the vanishing point: VP_FOLLOW .265, VP_SNAP .3 and AIM .42.
  - Its formulas are `zOf`, `apply()`'s look, the projection's scale, `inOut` and `out`, the duration, the stagger delay, the follow, the vanishing point's step and the cue.
  - It also has the API 30 fade (R-7, UD-13), the frame step of line 520 and the drag's travel of line 568.
- **`ObCamera` (D-08, D-09).** It holds the items by plane and ports camera()'s motion functions:
  - `set` and `fly`, with the door choice (a selected `always` item, or a press within 1600 ms) and the ±.42 aim;
  - going back through the plane's stored door, the soft flight after a drag, and `land`;
  - `grab` and `release` (Next, Back, Nudge, Home);
  - `frame`, `cue` and `zOrder`.
  - **Reduced motion:** with `calm` set, z is 0, opacity is 1 - 1.6|d|, and there is no blur, tween, door, aim or cue. Items follow at .3 a frame.
- **`ObMotion`.**
  - **The glow:** its 16 s drift, with `ease-in-out` in each keyframe interval, and its progress shift.
  - **The cue:** the fill and the fade on Done.
  - **The rail ticks:** their widths and opacities.
  - **The planes:** the light theme's .3 fade.
  - **Transitions:** each `ObTransition` holds the design's duration and curve, and its time is 0 when calm. It can drive the app's `FloatTransition` and `ColorTransition` directly.
- **Words (D-12).**
  - `railSaid` maps `ticks()` through `OnboardingCopy`'s rail words, for example "Welcome, step 1 of 5", "Go to Access", "Back to Pair" and "Pair, not reached yet".
  - `cueSaid` gives what the script's `here` gives: the nudge ("Turn on FSB to continue"), "Begin" on Welcome, or the step's name.

## Task Commits

1. **Task 1: The flight engine, ported from camera(), with its golden tests**: `f567b86` (feat)
2. **Follow-up: correct three line citations in the engine's KDoc**: `eb6b8cb` (docs)
3. **Task 2: The stage's own motion and words**: `f87e374` (feat)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs). STATE.md and ROADMAP.md are left to the orchestrator.

## Files Created/Modified

- `OnboardingCamera.kt`: `Depth`, `Look`, `ObTween`, `ObItem`, `Settle` and `ObCamera`. It imports nothing from Android or Compose.
- `OnboardingMotion.kt`: `GlowPose`, `ObTransition` and `ObMotion`.
- `OnboardingCameraTest.kt`, 26 tests:
  - the curves, durations and delays;
  - the Through1 golden values at 160 ms (h1 p -.07817, z 64.1, alpha .879, blur 1.09; the lead at .98836, a cue of .037 and a bloom scale of .333; vy 254 ± 1);
  - Through3 at 380 ms (z -415.5, alpha .580, blur 5.54, saturation .68), and the two drag looks;
  - the door, the press window, the back flight, the landing and the loop stopping;
  - a two-hop jump, and the four settles;
  - the calm branch, the rest snap, `zOrder`, `add` and `remove`, `api30Alpha` and the frame step.
- `OnboardingFramesTest.kt`, 4 tests:
  - Every inline triple of the 12 pages is held to `look()`. The per-page counts are asserted (17, 17, 17, 19, 19; 20, 20, 20, 22, 22; 18; 19), 236 triples in all.
  - Through1's bloom is checked: `opacity: 0.037` at `scale(0.333)`.
  - The two drag pages' blooms come from their lead.
  - The replay rebuilds both recorded flights from the markup's k values. It matches each element of the 10 Through and Code pages to the page's z, opacity, blur and saturation. The 9 blooms match in opacity and scale, and in position within 1 dp.
- `OnboardingMotionTest.kt`, 10 tests:
  - the glow's keyframes, its in-between curve and its scaled move;
  - the glow shift (-36.86, 0, +36.86 for a 460.8 wide box) and the cue fill (`cueFillWidth(.75f)` is 63);
  - the ticks, the plane fade, every timing and its calm 0, and `ObTransition` driving a `FloatTransition`;
  - `stageMotionIsTheCss`, which reads each value from its Main.html line.
- `OnboardingParityTest.kt`: adds `engineConstantsAreTheScripts`.
- `OnboardingFlowTest.kt`: adds `railSaysWhatTheDesignSays` and `cueSaysBeginTheStepOrTheNudge`.

## Decisions Made

- **The door's stored centre.** Each plane keeps its door and the door's rest centre from the moment the flight leaves it, as the script's `L.door` does. A removed item no longer serves as a door, a press or the cue's lead, like a disconnected element in the script.
- **Rounding.** `Depth.cue` rounds as JavaScript's `Math.round` does, in double, so a .0005 boundary rounds up.
- **A release with no drag** returns Home and changes nothing, as `settle()` returns early.
- **The glow's transforms.** CSS applies `scale(s) translate(t)` as scale x translate, and the separate `translate` property outside the whole `transform`. So `GlowPose.dx(width)` is the drift's move, and `glowShiftX` adds to it unscaled.
- **`Look` is a data class** (the plan wrote `class`). It adds `hidden`, `blurs` and `desaturates`, the line 500 thresholds, so the stage and the tests read one rule.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug avoided] `grab` takes the time**
- **Found during:** Task 1
- **Issue:** The plan's contract is `grab(g, mayForward)`. In the script, `grab()` calls `leave()` when a drag turns forward, and `leave()` counts a press only within 1600 ms of `now()` (line 517). Without a time, the camera could only fall back on a stale frame time. A press made after the loop stopped would then count however old it was.
- **Fix:** `grab(g: Float, mayForward: Boolean, now: Double)`, on the same clock as `set` and `press`. The press window is tested both ways (1599 ms counts, 1600 ms does not).
- **Files modified:** OnboardingCamera.kt, OnboardingCameraTest.kt
- **Committed in:** f567b86

### Additions beyond the plan (no change to the planned names)

- **Depth:**
  - `frameDt(t, last)` (line 520) and `drag(dy, stageHeight, mayBack, mayForward)` (line 568);
  - the constants they and the settle use: CALM_FOLLOW, FRAME_MS, MAX_FRAME_MS, HELD, SETTLE and DRIFT.
- **Engine state:** `ObItem.resting`, and `ObCamera.at`, the plane in focus. The tween is the class `ObTween`.
- **Parity:** `engineConstantsAreTheScripts` also pins VP_SNAP, BLUR_MIN, SAT_MAX, CALM_FOLLOW, the frame step, SETTLE, DRIFT and HELD. It pins verbatim the `zOf` line, the four look lines, the delay, the cue's sine, the bloom's scale and the z-index line.
- **Motion:** `ObMotion` adds `tickWidth`, `tickAlpha` and `planeAlpha`, the targets the transitions run to, and `GlowPose.dx` and `dy`.
- **Tests:** the frame replay test, and the drag pages' bloom test.

---

**Total deviations:** 1 auto-fixed (Rule 1)
**Impact on plan:** One argument added to `grab`, so the door's press window works during a drag as it does in the script. Everything else is as named in the plan.

## Issues Encountered

- **Line citations.** Before Task 2, I checked the engine's KDoc line numbers against Main.html, and three were one line off: `track()` creates items on line 473, and the door's look is line 494. They were corrected in `eb6b8cb`, with no code change. In Task 2, `.cl` and `.cf` are lines 160 and 161; that was corrected before its commit.
- **The tests catch a change (non-vacuity check).**
  - **Task 1:** I changed the past opacity's 1.55 to 1.5, the going delay's .55 to .5, and HOP to 108. Ten tests failed across the camera, frames and parity tests, each on the value it guards. I restored the file, and `cmp` confirmed it byte for byte.
  - **Task 2:** I changed the glow's 1.08 to 1.07, the tick width's 300 to 280, and made the Back tick say "Go to". Four tests failed. I restored the file the same way.
- **What the pages hold.** No frame page has a value at the 760 or 1000 clamp, so the plan's skip is kept and counted but never fires. Through5's export has no bloom element. The other nine replayed pages each have one.

## Verification

- **Task verifies:** both passed behind the toplevel guard.
  - **Task 1:** OnboardingCameraTest passed 26 of 26, OnboardingFramesTest 4 of 4 and OnboardingParityTest 9 of 9.
  - **Task 2:** OnboardingMotionTest passed 10 of 10 and OnboardingFlowTest 34 of 34.
- **The plan's verification.** `./gradlew :app:testDebugUnitTest :app:assembleDebug` built successfully.
  - 144 suites and 1647 tests ran, with 0 failures and 0 errors.
  - One test was skipped: `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`. It was skipped before this plan.
- `node android/check-forbidden.mjs` printed "forbidden scan clean (12 needles)".
- `node scripts/check-repo-boundary.mjs` exited 0.
- **Acceptance greps:**
  - no `android` or `androidx` imports in OnboardingCamera.kt;
  - `fun railSaid` once in OnboardingMotion.kt;
  - `internal class ObCamera` once;
  - `SwipeBlocked.html` named in OnboardingFramesTest (197 lines);
  - `const P = 1200` in OnboardingParityTest;
  - `OnboardingCopy.railNow`, `railGo`, `railBack` and `railShut` in OnboardingMotion.kt.
- **Nothing ran on a device or emulator**, as the plan allowed. STATE.md and ROADMAP.md are untouched.

## Known Stubs

None. Nothing here draws, as the plan intends. The stage that draws with the engine and the motion is 12-03.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

For 12-03, the stage:
- **Calls `camera.grab(g, mayForward, now)`**, with now on the `System.nanoTime() / 1e6` clock that `set` and `press` use.
- **Can take two pure helpers:**
  - `Depth.frameDt(t, last)` for the loop's step;
  - `Depth.drag(dy, stageHeight, mayBack, mayForward)` for g, with its ±.15 hold.
- **Reads the thresholds from `Look`:** `hidden`, `blurs` and `desaturates`. `ObItem.resting` is the rest check (draw identity).
- **Keeps g until the set after a release.** After `Settle.Next` or `Back`, `host.next()` or `back()` must reach `camera.set` before another `grab`, so the flight is soft.
- **Draws the glow** at `pose.scale` about the glow box's centre, with alpha `pose.alpha`. Its translation is `pose.dx(glowWidth) + glowShiftX(index, glowWidth)` across and `pose.dy(glowHeight)` down. The glow box is 1.2 x by 1.28 x the stage.
- **Runs the transitions through `ObTransition.drive(...)`:** `TICK_WIDTH`, `TICK_OPACITY`, `TICK_COLOR`, `CUE_FILL`, `CUE_AWAY`, `GLOW_SHIFT` and `PLANE_FADE`. The targets come from `tickWidth`, `tickAlpha`, `cueFillWidth`, `cueAwayAlpha`, `glowShiftX` and `planeAlpha`.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingCamera.kt, OnboardingMotion.kt, OnboardingCameraTest.kt, OnboardingFramesTest.kt, OnboardingMotionTest.kt, OnboardingParityTest.kt, OnboardingFlowTest.kt
- FOUND: commits f567b86, eb6b8cb, f87e374
- No Co-Authored-By trailer in any of this plan's commits; STATE.md and ROADMAP.md unchanged since 3f9b3ed
