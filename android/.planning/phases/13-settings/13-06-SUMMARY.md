---
phase: 13-settings
plan: 06
subsystem: phone-app
tags: [kotlin, compose, canvas, frame-clock, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "settingsPalette() with traceBox, traceRing, traceGrid and the six trace colours, and SettingsMotion.TRACE_STEP_MS (13-03); HandsetState.answers on elapsedRealtime (13-02)"
provides:
  - "TraceState (Bound, Reconnecting, Disconnected, Still) and TraceColumn"
  - "TraceModel: the design's grid, layers, beats, masks and pen as pure functions (columns, x, y, span, step, beatStart, penX, stillPenX, written, live, still, offset, side, trail, head, gridFade)"
  - "traceInk(state, palette): the base and head colours by state"
  - "@Composable ConnectionTrace(state, answers, calm, modifier): the card's trace box, ready for 13-07 to place"
  - "ConnectionTraceTest: 12 tests against Settings.html, SettingsReconnecting.html, SettingsDisconnected.html, SettingsUsb.html and their Light twins"
affects: [13-07, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "An animation driven by a pure column function of (step, answers, state): no ring buffer in Compose, and every dot testable on the JVM"
    - "A step held in a mutableLongStateOf, written by a withFrameMillis loop only when it changes, read only in a drawBehind lambda: a tick redraws one box and recomposes nothing"
    - "A static layer drawn once per size and palette into an ImageBitmap with CanvasDrawScope inside drawWithCache, kept apart from the moving layer's drawBehind so the moving layer never rebuilds the cache"
    - "A design's SVG dot paths parsed as (x, y) sets per stroke width and compared with the model's frame, the page's every h0 dot accounted for"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionTrace.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionTraceTest.kt
  modified: []

key-decisions:
  - "On a box of another width the masks' px stops stay px (side 6 and 18, trail 20 and 21) and their percent stops follow the sweep of n x 3.5 dp (trail 40 and 75 %, head 90 and 99 %), so the mask repeats with the pen; the static mask is 262 of 322 of that sweep"
  - "The step keeps the plan's floating floor(t / TRACE_STEP_MS). ConnectionTraceTest holds it equal to the whole-number floor(t x 92 / 4000) at every ms from 0 to 200 000 and at 100 001 large times, so a 1 s boundary never lands one step early"
  - "When two beats overlap a column, the newest beat wins it"
  - "The base and head colours are picked inside the draw lambda from the stable palette and state, so a recomposition does not hand the draw node a new Pair"

patterns-established:
  - "ConnectionTraceTest.theTraceRedrawsWithoutRecomposing: one LaunchedEffect whose first line leaves when calm or TraceState.Still, step.longValue read three times in the composable (two in the loop, one in the draw lambda), and the grid's cache never naming the step"

requirements-completed: []

# Metrics
duration: 6min
completed: 2026-12-22
---

# Phase 13 Plan 06: The connection trace Summary

**The connection card's trace is now a Compose copy of the design's dot-matrix sweep. Every dot, mask stop and timing comes from a pure `TraceModel`, which `ConnectionTraceTest` checks against the design's own `M x y h0` paths in all six trace pages. The `ConnectionTrace` composable draws it live from real answers. A pen step redraws only the box and recomposes nothing.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-22T21:40:43Z
- **Completed:** 2026-12-22T21:46:30Z
- **Tasks:** 2
- **Files modified:** 2 (both created)

## Accomplishments
- **The model (`TraceModel`, D-16):**
  - **Geometry:** columns at `1.75 + 3.5 c`, rows at `6 + 3.5 k` (25 rows), the baseline at 58.5.
  - **Layers:** main 2.9 at alpha 1, mid 2.6 at .6, faint 2.2 at .24.
  - **Beats:** the 16-column bound beat, the 5-column weak beat and the baseline column, as the research's tables give them.
  - **Masks:** the side, trail and head masks, and the grid's vertical fade.
  - **The pen:** one column every `SettingsMotion.TRACE_STEP_MS`.
  - **`live`:** a column shows what the pen last wrote into it (`written = step - floorMod(step - c, n)`):
    - Bound: one beat per answer, starting the step after the answer.
    - Reconnecting: a weak beat every 46 steps at phase 11, with no answer needed.
    - Disconnected: the baseline.
    - Still: null.
  - **`still`:** the design's static frame, with beats at columns 11 and 57 and the mask at 262.
- **The composable (`ConnectionTrace`):**
  - **The box:** full width, 96 high, radius 7, `traceBox`, a 1 dp inset ring `traceRing`, clipped, and `clearAndSetSemantics {}` (D-30).
  - **The grid:** 2300 dots of r .9 in `traceGrid` under the fade and side masks. They are drawn once per size and palette into an `ImageBitmap` inside `drawWithCache`, then drawn as an image.
  - **The dots:** drawn in a separate `drawBehind`. Each column is drawn in the base colour under trail x side, then in the head colour under head x side.
  - **The pen:** a `LaunchedEffect(state, calm)` loop on `withFrameMillis` reads `SystemClock.elapsedRealtime()`, the bridge's clock. It writes the step only when it changes, and the step is read only in the draw lambda (Pitfall 9).
  - **When it stands still:** under `calm` it draws the static frame and runs no loop (D-11). `TraceState.Still` draws the grid only and runs no loop (D-38).
  - **Direction:** x is never mirrored (UD-19).
- **`ConnectionTraceTest`, 12 tests:**
  - **Dot frames:** for Bound, Reconnecting and Disconnected, each layer must appear twice (base and head copy) in two colours. Each copy must have its layer's opacity, repeat no dot, and equal the model's set. The totals are main 150 / mid 12 / faint 146, then 96 / 6 / 168, then 92 / 0 / 184, and every `h0` dot on the page is accounted for (616 on the Bound page).
  - **Light pages and USB:** the Light pages, and the USB page, draw the same dots.
  - **Masks:** column 74 has trail .994 and head .961, columns 75 to 80 are erased, column 81 has trail .262, and the side mask's ends are right. The three gradients, `mask-size` and `mask-position` are rebuilt from the constants and found in the page's CSS.
  - **The grid:** its pattern, circle, rect and fade stops are pinned the same way.
  - **Live beats:** a beat starts the step after its answer and lasts 16 columns. The newest beat wins an overlapping column, and a sweep later the pen writes over the beat.
  - **Reconnecting and Disconnected live:** weak beats come every 2 s with no answer, and Disconnected is the baseline only.
  - **Still:** it draws nothing, live or static.
  - **The pen:** 92 steps in 4 s, `penX(95, 92) == 10.5`, the `pen` keyframes and `steps(92)` text, and the floating step equal to the whole-number one.
  - **Source pins:** the draw-only read and the calm or Still guard (test 9).
  - **Colours:** the colours by state in both palettes.
- **Mutation check:** I changed one faint dot of the bound beat and the trail's .26 stop. Two tests failed (the Bound frame, and the masks), then the file was restored.

## Task Commits

1. **Task 1: TraceModel, the pure trace, and ConnectionTraceTest against the design** - `ffeac1e` (feat)
2. **Task 2: The ConnectionTrace composable** - `7710682` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionTrace.kt`: 400 lines. It holds `TraceState`, `TraceColumn`, `TraceModel`, `traceInk`, `ConnectionTrace` and its private drawing helpers.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionTraceTest.kt`: 12 tests.

## Decisions Made
- **Other widths:** the research had marked this as an assumption, so I settled it.
  - The px stops stay px.
  - The percent stops follow the sweep (`n x 3.5`), as if the design's `mask-size` were that sweep. The mask then wraps exactly where the pen wraps.
  - The static mask is `262 / 322` of the sweep.
  - On the design's 322 box every value is the design's.
- **The floating step:**
  - I first worried that `floor(t / (4000.0 / 92))` could land one step early at whole seconds.
  - A Python check, then the JVM test, found it equal to `floorDiv(t * 92, 4000)`: at every ms up to 200 000, and at 100 001 times up to about 10^11 ms.
  - So the plan's formula, and with it the `TRACE_STEP_MS` key link, stays, and the test holds it.
- **Overlapping beats:** the newest beat wins. With the 2 s fast ping, beats never overlap, but a burst after a reconnect could.
- **`traceInk` is internal:** the colour mapping can then be tested without Compose. The draw lambda calls it, so a recomposition does not create a new `Pair` that would replace the draw node.

## Deviations from Plan

### Auto-fixed Issues

None. No bug, missing check or blocker came up.

### Additions beyond the plan
- **Three tests beyond the plan's nine:**
  - `theGridIsTheDesigns`: pins the grid to line 53.
  - `reconnectingBeatsWeaklyEveryTwoSecondsWithoutAnAnswer`: covers the live Reconnecting and Disconnected rules, which the plan's list covered only for Bound and Still.
  - `theColoursFollowTheState`: covers the colour by state.
- **Helpers beyond the plan's list:**
  - Functions: `y`, `span`, `written`, `stillPenX`, `offset` and `gridFade`.
  - Constants, each with its CSS line in its KDoc: the grid's radius and fade stops, the layer alphas, and the mask stops.
- **Test 6:**
  - The plan put the check on the column written at 1001 + 16 at step 1001 + 15. At that step that column was last written a sweep earlier (step 925), so it shows the baseline for that reason.
  - The test also checks it at step 1017, where the pen has just written it.
  - Both read the baseline.

## Issues Encountered
- **Build and tests:** both tasks' verify commands passed the first time.
  - The full unit suite passes: 1732 tests, 0 failures, and the 1 test skipped on purpose.
  - `:app:compileDebugKotlin` succeeds.
- **Repo checks:** `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs` both pass.
- **What was not run:** no app, device, emulator or adb.

## Threat Flags
None.
- The trace reads only the local answer times already in `HandsetState`. It adds no endpoint or storage.
- T-13-20 is mitigated as planned: the step is written only when it changes, read only while drawing, and the grid is cached. No loop runs when calm or Still.

## Known Stubs
None. The trace is complete, but nothing places it yet: 13-07's home card does.

## Next Phase Readiness
- **13-07** places the trace in the connection card as `ConnectionTrace(state, answers, rememberCalm())`:
  - `answers` is `HandsetState.answers` collected as state.
  - `state` is mapped as UI-SPEC "Connection card" says. Not paired and FSB off map to `TraceState.Still`.
  - The card's own content description carries the facts, since the trace is hidden from TalkBack.
- **Device check for 14:** the trace against `01 Settings.png` on the emulator, and a live beat on each 2 s answer, belong in DEVICE-GAP's Phase 13 section.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionTrace.kt (400 lines; `internal object TraceModel`, `STATIC_MASK = 262f`, `internal fun ConnectionTrace(state: TraceState, answers: List<Long>, calm: Boolean`, `drawWithCache`, `withFrameMillis`, `clearAndSetSemantics`, `TRACE_STEP_MS`)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionTraceTest.kt (12 @Test)
- FOUND: commit ffeac1e
- FOUND: commit 7710682

---
*Phase: 13-settings*
*Completed: 2026-12-22*
