---
phase: 12-onboarding
plan: 01
subsystem: phone-app
tags: [kotlin, compose, onboarding, state-machine, vector-drawables, junit4]

# Dependency graph
requires:
  - phase: 11-redesign
    provides: FsbTokens, ProductUi (FsbProductTheme's appearance decision), OneScreen.fitSize, Dates, HandsetState, TokenStore, PairingPayload.lanHost, the ic_back/ic_chevron/ic_external/ic_shield_half/ic_agent drawables
provides:
  - OnboardingPalette (Dark, Light) holding Main.html and LiveLight.html line 12 verbatim, with 19 colours and three CssShadows
  - ObFixed, the values both themes share, and cssColor, a strict CSS colour reader
  - onboardingPalette(), Dark or Light by the app's appearance setting
  - 24 ic_ob_* drawables, 23 Font Awesome Free credited and the owner's version mark at .8
  - ObStep, ScanState, PairState, TickSay, ObTick and Onboarding, the design's Component ported as plain Kotlin
  - OnboardingFlow constants (timers, agents, scramble) and its pure rules (entry, startAt, restored, link, paired, expired, rolled)
  - HandsetState.onboarded with onboarded(c), the paired() write and the one-time migration in restore()
  - Dates.monthDay ("Feb 19")
affects: [12-02, 12-03, 12-04, 12-05, 12-06, 12-07, 12-08, 12-09, 12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Design values held as the CSS writes them and parsed once, so a parity test compares string to string"
    - "A pure, immutable state machine whose methods return new values; the stage owns timers and Android calls"
    - "A persisted flag with a one-time migration that reads only whether a secret exists"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPalette.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt
    - android/app/src/main/res/drawable/ic_ob_*.xml (24 files)
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/Dates.kt
    - design/fsb/PROVENANCE.md
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt

key-decisions:
  - "OnboardingPalette holds each .ob line whole, verbatim, and narrows it to the 22 carried tokens when read; the parity test also checks the held text equals the design's line"
  - "Onboarding.next() on Done changes nothing, as the script's say() does with no NUDGE entry for done; only Access, Pair and Allow nudge"
  - "Onboarding.railTo(target) carries the rail tap's rule (a shut tick is disabled, an open one goes there) in the pure flow, so no screen can move past needs()"
  - "scanned(Found) goes through found(), so a read code always starts the pairing over"

patterns-established:
  - "Onboarding parity: every palette value and icon path is read back from design/fsb/onboarding/html by OnboardingParityTest"
  - "OnboardingFlow is the one place the onboarding's timings live; later plans read its constants rather than writing their own"

requirements-completed: []

# Metrics
duration: 16min
completed: 2026-12-22
---

# Phase 12 Plan 01: The onboarding's pure foundation Summary

**The design's two .ob palettes held verbatim and parsed once, 24 icons drawn from its own svgs, the design's Component ported as a pure Kotlin state machine, and a persisted onboarded flag with a one-time migration for phones paired before it existed.**

## Performance

- **Duration:** 16 min
- **Started:** 2026-12-22T14:05:04Z
- **Completed:** 2026-12-22T14:21:09Z
- **Tasks:** 3 of 3, plus one test-only follow-up commit
- **Files modified:** 35 (31 created, 4 modified; 24 of them drawables)

## Parallel-chat check (run before the first edit)

`git rev-parse --show-toplevel` printed `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao`.

1. `git -C "$BILBAO" status --short`: printed nothing.
2. `BASE` was `8aec307`, the commit that added this plan. `git -C "$BILBAO" log --format='%h %s' 8aec307..HEAD` printed only:
   ```
   85d2997 docs(12): start executing the onboarding
   ```
   This is the orchestrator's own phase 12 commit. No `worktree-agent-*` merge.
3. `git -C "$BILBAO" worktree list` printed:
   ```
   /Users/lakshmanturlapati/conductor/repos/fsb-for-android              73427d9 [main]
   /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao  85d2997 [LakshmanTurlapati/lakshmanturlapati/check-gsd-progress]
   ```
   There was no `/tmp/fsb-*`, `/private/tmp/fsb-*` or `worktree-agent-*` worktree. `find /tmp /private/tmp -maxdepth 1 -name 'fsb-*' -mmin -60` printed nothing.

No other chat or run was at work.

## Accomplishments

- **`OnboardingPalette` (D-07).**
  - `.Dark` and `.Light` hold Main.html and LiveLight.html line 12 verbatim and read the 22 carried tokens: 19 `Color`s and the three `CssShadow`s, `lift`, `far` and `halo`.
  - `--mono` and the nine `--s*` variables are not carried.
  - Light is `#ffffff` with `#0f172a` ink and `#c04418` hot. The product's light background appears nowhere in the file.
  - `ObFixed` holds UI-SPEC's fixed values, each checked against its own Main.html line.
  - `onboardingPalette()` picks the palette with `FsbProductTheme`'s `when (appearance().theme)` decision.
- **24 drawables (D-22).**
  - Each path is the svg's `d` verbatim, with the svg's viewBox as the viewport and its width and height as the size.
  - The 23 Font Awesome Free files carry `ic_back.xml`'s credit on line 2.
  - `ic_ob_version` strokes the line-380 triangle at 0.8.
  - None repeats an existing drawable, apart from `ic_ob_version`'s triangle, which is `ic_version`'s at the design's other stroke.
  - PROVENANCE.md names all 24, and the five existing drawables the onboarding reuses.
- **The state machine (D-12, with the pure parts of D-15, D-16 and D-19).**
  - `Onboarding` ports `needs`, `may`, `reach`, `go`, `next` (with its nudge), `back`, `skip`, `slideTo`, the rail ticks and the cue. It also has `found`, `scanned`, `pairing`, `expire`, `open` and `nextAgent`.
  - `OnboardingFlow` holds the constants and the pure rules:
    - where the onboarding opens (`entry`, `startAt`), and `restored`: a saved Allow comes back as Pair;
    - `link`, through `PairingPayload.lanHost`;
    - `paired` (`bound && version > sent`) and `expired`, with Pairing's 5 s grace (R-1);
    - the agent roll.
- **The `onboarded` flag (D-18).**
  - It lives in the "handset" prefs. `onboarded(c)` and `paired()` write it, and `unpaired()` leaves it.
  - `restore()` counts a stored binding as onboarded once and writes that down. It evaluates only `TokenStore(c.filesDir).readSecret() != null`.
- **`Dates.monthDay`** reads "Feb 19". `fitSize` reproduces the five Small exports: .923, .731, .726, .741 and .843.

## Task Commits

1. **Task 1: The onboarding palette, its 24 icons and their record**: `1970846` (feat)
2. **Task 2: The state machine, ported from Component**: `c835965` (feat)
3. **Task 3: The onboarded flag and its migration, the short date, and the fit check values**: `4b3fcbd` (feat)
4. **Follow-up: name both design pages in full in OnboardingParityTest**: `ea5bc47` (test)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs).

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPalette.kt`: contains the two palettes, `CssShadow`, `cssColor`, `ObFixed` and `onboardingPalette()`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt`: the steps' enums, `ObTick`, `Onboarding`, and `OnboardingFlow`'s constants and pure rules. It imports nothing from Android.
- `android/app/src/main/res/drawable/ic_ob_*.xml`: 24 vector drawables. Each Font Awesome source is listed by line in the plan.
- `design/fsb/PROVENANCE.md`: a lead-in and one bullet under "Onboarding design".
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt`: `onboarded`, `onboarded(c)`, the write in `paired()`, and the migration in `restore()`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/Dates.kt`: `monthDay`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt`, 8 tests: the six in the plan, plus `fixedValuesAreTheDesigns` and `noOnboardingIconRepeatsAnIconTheAppHas`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt`, 32 tests: every case in the plan, plus `skip`, `railTo`, `scanned`, `startAt` and the roll's pick range.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt`: it now gives each test its own files folder, removed in `@After`, and puts `onboarded` back afterwards. It adds five tests.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt`: adds `onboardingSmallPagesFitAsDrawn`.

## Decisions Made

- **The whole `.ob` line is held.** Each palette keeps the line verbatim, all 32 variables, and its `css` map holds only the 22 carried ones. Reasons:
  - "verbatim" stays literal;
  - the parity test can check the held text against the design's line as a whole;
  - it can also check that exactly `--mono` and the nine `--s*` variables are left out.
- **`cssColor` is strict.** It reads only `#rrggbb` and `rgba(r,g,b,a)`, with channels up to 255 and an alpha up to 1, and refuses any other form. It does no rounding of its own. Compose stores an sRGB alpha in 8 bits, so .08 reads back as .0784 (within the plan's .002).
- **`ObFixed` holds the focus ring in two parts:** `focusRing`, the colour, and `focusRingWidth`, 2 dp. A `Dp` cannot be a `const val`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The rail tap's guard lives in the pure flow**
- **Found during:** Task 2
- **Issue:** The plan's method list has no rail tap. In the design, a tap is `if (reach(id)) go(id)` on a button disabled while the tick is shut (lines 384 and 638). Left to the stage, a later screen could move past `needs()` (T-12-01).
- **Fix:** Added `Onboarding.railTo(target)`. A shut tick, or one that is not reachable, changes nothing; an open one goes there. `aRailTapGoesOnlyToAnOpenTick` tests it.
- **Files modified:** OnboardingFlow.kt, OnboardingFlowTest.kt
- **Committed in:** c835965

**2. [Rule 1 - Bug avoided] `next()` on Done does not nudge**
- **Found during:** Task 2
- **Issue:** The plan says a blocked `next()` returns `nudge = step`. The script calls `say(NUDGE[step])`, and NUDGE has no `done`, so on Done nothing happens (line 609). `nudge = Done` would show a nudge that has no words.
- **Fix:** Only Access, Pair and Allow nudge; on Done `next()` returns the same value. `nextOnDoneChangesNothing` tests it.
- **Files modified:** OnboardingFlow.kt, OnboardingFlowTest.kt
- **Committed in:** c835965

**3. [Rule 3 - Blocking] The parity test names both pages in full**
- **Found during:** Final verification
- **Issue:** The plan's key link expects `onboarding/html/(Main|LiveLight)\.html` in OnboardingParityTest.kt. The test built both paths from a folder prefix, so a search could not find the link.
- **Fix:** Both pages are named in full, `design/fsb/onboarding/html/Main.html` and `LiveLight.html`. The test logic is unchanged and the 8 tests still pass.
- **Files modified:** OnboardingParityTest.kt
- **Committed in:** ea5bc47

### Additions beyond the listed tests (no behaviour change)

- `scanned(ScanState.Found)` calls `found()`, so the pairing always resets with a read code.
- **Two more parity tests:**
  - `fixedValuesAreTheDesigns` compares each `ObFixed` value with its Main.html line: 41, 61, 62, 72, 89, 90, 91, 93, 99, 130, 208, 224 and 226 (D-05).
  - `noOnboardingIconRepeatsAnIconTheAppHas` holds the plan's rule against copying ic_chevron, ic_back, ic_external, ic_shield_half or ic_agent.
- **Line numbers.** The plan's line numbers for `go`, `next` and `back` are one or two lines off in the vendored Main.html: `go` is at 600-606, `next` at 607 and `back` at 608. The KDoc cites the real lines.

---

**Total deviations:** 3 auto-fixed (1 Rule 2, 1 Rule 1, 1 Rule 3)
**Impact on plan:** Each one keeps the port faithful to the script or keeps the step guard testable. No scope creep: nothing is drawn, routed or worded.

## Issues Encountered

- **A non-vacuity check on the parity tests.** I changed one character of `--rail` in the dark palette and one number in `ic_ob_bolt`'s path. `darkPaletteIsMainHtmlLine12` and `everyOnboardingIconIsADesignPath` both failed. I restored both files, and `cmp` confirmed them byte for byte.
- **A compiler warning that is not this plan's.** It comes from `act/ResultWordsTest.kt:255`, which this plan does not touch, so it was left alone.

## Verification

- **The whole suite and the debug build.** `./gradlew :app:testDebugUnitTest :app:assembleDebug` built successfully.
  - 140 suites and 1600 tests ran, with 0 failures and 0 errors.
  - LanguagesTest, LicencesTest, PhoneDesignTest and BrandFoldParityTest were among them.
  - One test was skipped: `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`. It needs a real listener, and that skip is not from this plan.
- `node android/check-forbidden.mjs` printed "forbidden scan clean (12 needles)".
- `node scripts/check-repo-boundary.mjs` exited 0.
- **Acceptance greps:**
  - 24 `ic_ob_*.xml` files, 23 of them credited;
  - `strokeWidth="0.8"` once in `ic_ob_version.xml`;
  - none of the product's light background in OnboardingPalette.kt;
  - no `android` or `androidx` imports in OnboardingFlow.kt;
  - `PairingPayload.lanHost` once and `GRACE_MS = 5_000L` once in OnboardingFlow.kt;
  - `readSecret() != null` once in HandsetState.kt;
  - `fun monthDay` once in Dates.kt.
- **Nothing ran on a device.** No device or emulator was used, as the plan allowed. STATE.md and ROADMAP.md are untouched.

## Known Stubs

None. Nothing here is on screen yet, as the plan intends. The routing that uses `onboarded` and the stage that draws with the palette, icons and flow come in plans 12-02 to 12-08.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- **The contracts are ready, with the plan's names:** `ObStep`, `ScanState`, `PairState`, `TickSay`, `ObTick`, `Onboarding`, `OnboardingFlow`, `OnboardingPalette`, `CssShadow`, `ObFixed` and `onboardingPalette()`.
- **One addition for the stage:** `Onboarding.railTo` is the rail tap's guard. The stage should call it rather than `go()` for a tick tap.
- **For plan 12-08:**
  - `HandsetState.onboarded` is ready for the routing. Pass `onboarded || bound`, as Pattern 9 recommends.
  - `HandsetState.onboarded(c)` is for Done.
  - `ShellScreenTest.everyPairingMovesTheBindingVersionEvenWhileBound` calls `paired()`, which now also sets the process-wide `onboarded` flow. That test does not reset it. HandsetStateTest resets it, and nothing reads it yet.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingPalette.kt, OnboardingFlow.kt, HandsetState.kt, Dates.kt, PROVENANCE.md, OnboardingParityTest.kt, OnboardingFlowTest.kt, HandsetStateTest.kt, OneScreenTest.kt, and all 24 `ic_ob_*.xml`
- FOUND: commits 1970846, c835965, 4b3fcbd, ea5bc47
- No Co-Authored-By trailer in any of this plan's commits; STATE.md and ROADMAP.md unchanged since 85d2997
