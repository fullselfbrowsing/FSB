# Phase 12: Onboarding - Pattern Map

**Mapped:** 2026-12-22
**Files analyzed:** 45 (8 new source and resource groups, 5 new test files, 13 modified source and config files, 3 records, 15 modified tests, 1 deleted)
**Analogs found:** 45 / 45 at file level. Twelve API-level pieces inside the new Compose files have no precedent in this repo (see "No Analog Found").

Paths are relative to `android/app/src/main/java/com/fullselfbrowsing/phone/` for main code and `android/app/src/test/java/com/fullselfbrowsing/phone/` for tests, unless they start with `android/`, `design/` or `.planning/`. Line numbers are as of commit `00635bb`, and every excerpt below was read from the file at that line.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| **New source and resources** | | | | |
| `shell/OnboardingFlow.kt` | model (pure state machine) | event-driven (step transitions) | `shell/ShellScreen.kt` (`PanelHold`), `shell/BrandFold.kt` (purity) | role-match |
| `shell/OnboardingCamera.kt` | utility (pure flight engine) | transform (per frame) | `shell/BrandFold.kt`, `indicator/CssMotion.kt`, `indicator/FirstFrameClock.kt` | exact |
| `shell/OnboardingPalette.kt` (RESEARCH calls it `OnboardingTokens.kt`; one file, pick one name) | config (tokens) | static | `shell/FsbTokens.kt` | exact |
| `shell/OnboardingScreen.kt` | component (stage, planes, rail, cue, frame loop, gestures, keys, Back) | event-driven | `shell/BrandFoldSplash.kt`, `shell/RecordingPlayer.kt`, `shell/OneScreen.kt` | role-match |
| `shell/OnboardingSteps.kt` | component (Welcome, Access, Pair, Allow, Done bodies) | request-response (button to flow) | `shell/ProductUi.kt`, `shell/SettingsTab.kt` (`NotificationsRow`), `shell/HelpScreen.kt` | role-match |
| `shell/OnboardingScanner.kt` | component + device I/O | streaming (camera frames) | `shell/CardScanScreen.kt` (`CardCamera`), `shell/PairScanActivity.kt` (QR analyzer) | exact |
| `shell/OnboardingCopy.kt` | utility (words) | transform | `shell/OverviewCopy.kt`, `shell/ConsentCopy.kt` | exact |
| `android/app/src/main/res/drawable/ic_ob_*.xml` (about 23, plus the stroke-.8 triangle) | resource | static | `res/drawable/ic_back.xml`, `res/drawable/ic_version.xml` | exact |
| **New tests** | | | | |
| `shell/OnboardingFlowTest.kt` | test (truth tables, transitions) | - | `shell/ShellScreenTest.kt` | exact |
| `shell/OnboardingCameraTest.kt` | test (pure math, golden values) | - | `shell/BrandFoldTest.kt`, `indicator/CssMotionTest.kt` | exact |
| `shell/OnboardingFramesTest.kt` | test (golden vectors from design pages) | file-I/O | `shell/BrandFoldParityTest.kt` | role-match |
| `shell/OnboardingParityTest.kt` | test (design parity) | file-I/O | `shell/BrandFoldParityTest.kt` | exact |
| `shell/OnboardingWiringTest.kt` | test (source pins) | file-I/O | `BrandFoldParityTest` wiring tests, `ShellScreenTest`, `NotificationAskTest` | exact |
| **Modified source and config** | | | | |
| `shell/ConsentActivity.kt` | controller (the shell activity) | request-response + lifecycle | itself; `shell/PairScanActivity.kt` (camera flag rules) | exact |
| `shell/ShellScreen.kt` | utility (pure routing) | - | itself | exact |
| `shell/HandsetState.kt` | store (flows + "handset" prefs) | CRUD | itself; `shell/ControlPanel.kt` lines 67-69 (TokenStore read) | exact |
| `shell/NotificationAsk.kt` | utility | - | itself (delete `due`) | exact |
| `shell/ControlPanel.kt` | component | - | itself | exact |
| `shell/OverviewTab.kt` | component | - | itself | exact |
| `shell/HelpScreen.kt` | component (doc comment only) | - | itself | exact |
| `shell/ConsentCopy.kt` | utility (words) | - | itself | exact |
| `shell/ShellCopy.kt` | utility (words) | - | itself (line 36) | exact |
| `shell/Dates.kt` | utility | transform | `Dates.day()` and `Dates.dayAndTime()` | exact |
| `PhoneAccessibilityService.kt` | service | event-driven | itself | exact |
| `android/app/src/main/AndroidManifest.xml` | config | - | itself | exact |
| `android/app/src/main/res/values*/strings.xml` (14 folders) | resource | - | themselves | exact |
| **Records** | | | | |
| `design/fsb/PROVENANCE.md` | record | - | its "Phone app design" icon line (line 73) | exact |
| `android/DEVICE-GAP.md` | record | - | "## Phase 11: the redesign" (line 697) | exact |
| `.planning/REQUIREMENTS.md` | record | - | dated sub-bullets (lines 67, 83-84, 98) | exact |
| **Modified tests** | | | | |
| `shell/ShellScreenTest.kt` | test | - | itself | exact |
| `shell/HandsetStateTest.kt` | test | - | itself | exact |
| `shell/NotificationAskTest.kt` | test | - | itself | exact |
| `shell/ConsentShellTest.kt` | test | - | itself | exact |
| `shell/PairCopyTest.kt` | test | - | itself (shrinks to `expiresIn`) | exact |
| `shell/LanguagesTest.kt` | test | - | itself | exact |
| `shell/RulesCopyTest.kt` | test | - | itself | exact |
| `AppAccessStopsTest.kt` | test | - | itself | exact |
| `ScreenOrientationTest.kt` | test | - | itself | exact |
| `shell/ScreenCaptureTest.kt` | test | - | itself | exact |
| `vault/VaultSafetyTest.kt` | test | - | itself | exact |
| `shell/SettingsCopyTest.kt` | test | - | itself | exact |
| `shell/VaultTabSourceTest.kt` (missing from RESEARCH's inventory) | test | - | itself | exact |
| `shell/OneScreenTest.kt` (the Small exports' fit vectors) | test | - | its `aPageIsDrawnAsLargeAsFits` | exact |
| `shell/OverviewCopyTest.kt`, or the new `OnboardingFlowTest.kt` (`Dates.monthDay`) | test | - | `OverviewCopyTest` lines 40-44, `RecordingPlayerTest` lines 107-110 | exact |
| **Deleted** | | | | |
| `shell/PairScanActivity.kt` | activity | streaming | its code moves to `OnboardingScanner.kt` and `ConsentActivity.kt` | n/a |

Tests that stay as they are: `PhoneDesignTest` (`secondsRemaining`, `VersionLine`, and the `"\u25BD` ban across `shell/`), `LicencesTest` (`ic_vault` still ships, so the Font Awesome credit is listed), `BrandFoldParityTest` (its `ConsentActivity` pins at lines 321-335 must still pass, so they constrain the rewrite).

---

## Pattern Assignments

### `shell/OnboardingFlow.kt` (model, pure state machine)

**Analog for shape:** `shell/ShellScreen.kt`. Pure `internal` functions and a `data class` whose methods return a new value, so a test chains transitions without Compose.

`shell/ShellScreen.kt` lines 24-39:
```kotlin
internal data class PanelHold(val panel: Boolean, val unpairsSeen: Long) {
    /** A request to open the Safeguard tab opens the panel, bound or not. */
    fun onRulesRequest(requests: Int): PanelHold = if (requests > 0) copy(panel = true) else this

    /**
     * A bound phone shows the panel anyway, so a panel opened before pairing is let go once the phone binds, and
     * losing the binding then lands on the pairing page.
     */
    fun onBound(bound: Boolean): PanelHold = if (bound) copy(panel = false) else this
    // ...
    fun onUnpairs(unpairs: Long): PanelHold = PanelHold(panel && unpairs <= unpairsSeen, unpairs)
}
```

**Analog for purity:** `shell/BrandFold.kt` lines 17-18 ("This file is pure, with no Android: the clock, the tracks and the geometry are tested on the JVM.") and lines 346-348 (Android constants as literals "so this file stays free of Android"). Keep `OnboardingFlow.kt` free of Compose and Android imports. Reading words through `OnboardingCopy` is fine: `words()` works in JVM tests through `TestWords`.

**Source to port 1:1:** `design/fsb/onboarding/html/Main.html` lines 583-609:
```js
const STEPS = ['welcome', 'access', 'scan', 'allow', 'done'];
const NAMES = { welcome: 'Welcome', access: 'Access', scan: 'Pair', allow: 'Allow', done: 'Done' };
const AGENTS = [['Claude Code', 'CC'], ['Claude Desktop', 'CD'], ['Cursor', 'Cu'], ['VS Code', 'VS'], ['Antigravity', 'Ag'], ['Codex', 'Cx'], ['Gemini CLI', 'Ge'], ['OpenCode', 'Oc'], ['Cline', 'Cl']];
const NUDGE = { access: 'Turn on FSB to continue', scan: 'Scan a code to continue', allow: 'Allow pairing to continue' };
// ...
needs(step, s = this.state) { return step === 'access' ? !s.on : step === 'scan' ? s.scan !== 'found' : step === 'allow' ? s.pair !== 'done' : false; }
may(dir) { const i = STEPS.indexOf(this.state.step); return dir < 0 ? i > 0 : i < STEPS.length - 1 && !this.needs(this.state.step); }
reach(step) {
const at = STEPS.indexOf(this.state.step), to = STEPS.indexOf(step);
if (to <= at) return to < at;
for (let i = at; i < to; i++) if (this.needs(STEPS[i])) return false;
return true;
}
go(step, extra = {}) {
if (step === this.state.step) return;
if (step === 'scan' && this.state.scan !== 'found') extra = { scan: 'idle', ...extra };
if (this.state.step === 'allow' && step === 'scan') extra = { scan: 'idle', pair: 'idle', left: 52, ...extra };
this.setState({ step, nudge: '', ...extra });
// ...
}
next() { if (this.may(1)) this.go(STEPS[STEPS.indexOf(this.state.step) + 1], { skipped: false }); else this.say(NUDGE[this.state.step]); }
back() { if (this.may(-1)) this.go(this.state.skipped ? 'welcome' : STEPS[STEPS.indexOf(this.state.step) - 1], { skipped: false }); }
say(nudge) { if (!nudge) return; clearTimeout(this.t1); this.setState({ nudge }); this.t1 = setTimeout(() => this.setState({ nudge: '' }), 2200); }
```
Also port:
- Line 626: a found code sets `scan: 'found'`, then advances after 900 ms if still on Pair.
- Line 630: Paired advances after 900 ms if still on Allow. The 1500 ms before it simulates the terminal; the real wait is the binding.
- Lines 632-643: rail ticks (`now`, `past`, `shut`, `say`), the cue's `here` and `far`, and `skip: () => this.go('done', { skipped: true })` at line 643.
- Line 665: `slideTo`.
- Line 674: the 1.8 s agent roll, only while `step == scan && scan == idle && !glitch && !calm`.

Leave out `tell()` (line 610, a 2.6 s toast). Its only caller is "Restricted settings allowed" (line 648), the toast CONTEXT defers.

**What to copy:**
- Keep one immutable state (`step`, `scan`, `pair`, `on`, `skipped`, `opened`, `nudge`, `slide`, `agent`). `go`, `next`, `back`, `skip` and `slideTo` return copies, so `OnboardingFlowTest` chains them the way `ShellScreenTest` lines 246-248 chain `PanelHold`.
- Keep timers out of the pure class. The composable runs them the way `CardScanScreen.kt` lines 165-169 run the done delay:
```kotlin
    LaunchedEffect(answer) {
        if (answer == null) return@LaunchedEffect
        delay(DONE_MS)
        read(answer)
    }
```
- Write the entry step as a pure function beside `shellScreen`, so `ShellScreenTest` covers it (D-01): Pair when FSB is on, else Access, and Welcome for Guided setup.
- Product names in `AGENTS` are constants, never translated (D-21). The precedent is `ConsentCopy.PAIR_COMMAND`, a `const val` that is "the same in every language" (`ConsentCopy.kt` lines 84-85).

---

### `shell/OnboardingCamera.kt` (utility, pure flight engine)

**Analog 1:** `shell/BrandFold.kt`, a 1:1 port of CSS motion with the reduced-motion branch inside the math. `BrandFold.kt` lines 110-122:
```kotlin
    class Track(val selector: String, val property: String, val durationMs: Long, val timing: Timing, val delayMs: Long) {
        /** Linear progress, 0 to 1, [foldMs] after the fold starts and [extraMs] later for a staggered letter. */
        fun progress(foldMs: Float, reduced: Boolean, extraMs: Float = 0f): Float {
            if (reduced) return if (foldMs >= 0f) 1f else 0f
            val local = foldMs - delayMs - extraMs
            if (local <= 0f) return 0f
            if (local >= durationMs) return 1f
            return local / durationMs
        }

        /** The eased share of the change, 0 to 1 (it leaves 1 only for an overshooting curve). */
        fun at(foldMs: Float, reduced: Boolean, extraMs: Float = 0f): Float = timing.at(progress(foldMs, reduced, extraMs))
    }
```
and lines 214-215, the one place reduced motion is decided:
```kotlin
    /** Animations off (the animator duration scale at 0) is the site's `prefers-reduced-motion: reduce`. */
    fun reducedMotion(animatorsEnabled: Boolean): Boolean = !animatorsEnabled
```
Name each constant after its source, with a doc comment that cites the selector or script line, as `BrandFold.kt` does from line 24 on. `Timing` (lines 96-100) wraps `CubicBezier`.

**Analog 2 (reuse, do not re-implement):** `indicator/CssMotion.kt`.
- `CubicBezier` (lines 10-34) for every CSS curve. `CssMotion.TEXT_IN` (line 54) is the cue fill's `cubic-bezier(.16,1,.3,1)`.
- `skiaRadius` and `shadowSigma` (lines 56-63):
```kotlin
    fun skiaRadius(sigma: Float): Float = if (sigma <= .5f) 0f else (sigma - .5f) / .57735f

    /** Sigma of a CSS box-shadow or drop-shadow blur length. */
    fun shadowSigma(blur: Float): Float = blur / 2f
```
- `once` (lines 69-72), `lerp` (line 74), `mix` (lines 77-88, premultiplied, for the cue's `color-mix(in srgb, hot cue%, muted)`), and `fade` (lines 91-94).
- `Keyframes` (from line 101) for the recoil (.55 s), the accept (.5 s) and the glitch (560 ms in 12 steps).
- `FloatTransition` and `ColorTransition` (lines 126-203) for the CSS transitions: switches and buttons take .25 s, and the light theme's plane fade takes .35 s.

**Analog 3 (clock shape):** `indicator/FirstFrameClock.kt` lines 12-37. It is a plain class on the frame clock, "Main thread only", with no Compose state.

**Source to port 1:1:** `Main.html` `camera()`, which starts at line 458. The constants are on line 460: `const P = 1200, BASE = 0.12, T_FWD = 594, T_BACK = 522, SPREAD = 188, ...`. The depth formulas are at lines 489-496:
```js
const zOf = it => comp.calm ? 0 : it.p >= 0 ? -it.p * 900 : it.door ? Math.min(-it.p * 1500, 1000) : Math.min(-it.p * 820, 760);
function apply(it) {
const d = it.p, z = zOf(it), st = it.el.style; let o = 1, b = 0, sat = 1;
if (comp.calm) o = clamp(1 - Math.abs(d) * 1.6, 0, 1);
else if (d >= 0) { o = d < 1 ? 1 - d * 0.91 : Math.max(0, 0.09 - (d - 1) * 0.18); b = Math.min(d * 12, 16); sat = 1 - Math.min(d, 1) * 0.7; }
else if (it.door) { o = clamp(1 - (-d - 0.25) / 0.5, 0, 1); b = Math.min(-d * 10, 8); }
else { o = Math.max(0, 1 + d * 1.55); b = Math.min(-d * 14, 12); }
const rest = Math.abs(d) < 0.0005, key = rest ? 'rest' : z.toFixed(1) + '|' + o.toFixed(3) + '|' + b.toFixed(2);
```
The per-item duration and delay in `fly()`, lines 535 and 540:
```js
const hops = from ? Math.abs(from.to) : 1, dur = soft ? 406 : (dir < 0 ? T_BACK : T_FWD) + clamp(hops - 1, 0, 3) * 109, spread = soft ? 80 : SPREAD, ease = soft ? out : inOut;
// ...
const k = dir < 0 ? 1 - it.k : it.k, going = dir < 0 ? it.p > -0.001 : it.p < 0.001, delay = it === way ? spread * (dir < 0 ? 0.4 : 0.55) : going ? k * spread * 0.55 : spread * 0.4 + k * spread * 0.8;
```
The follow and the vanishing point in `frame()`, lines 520-524:
```js
const dt = clamp(t - last, 0, 64) || 16.67; last = t; let moving = false; const dx = vp.tx - vp.x, dy = vp.ty - vp.y;
if (dx || dy) { if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) { vp.x = vp.tx; vp.y = vp.ty; } else { const k = 1 - Math.pow(1 - 0.265, dt / 16.67); vp.x += dx * k; vp.y += dy * k; moving = true; } origins(); }
// ...
else { const to = goal(it.L), f = 1 - Math.pow(1 - (comp.calm ? 0.3 : BASE / (1 + it.k * 0.9)), dt / 16.67); it.p += (to - it.p) * f; if (Math.abs(to - it.p) < 0.0005) it.p = to; else moving = true; }
```
Also port these, from the same function:

| Function | Lines | What it does |
|----------|-------|--------------|
| `sync()` | 503 | z-index 3/4/2/1 |
| `cue()` | 507 | the lead item, `sin(PI * abs(p))`, and the bloom at `scale(.3 + v * .9)` |
| `leave()` | 517 | picks the door |
| `kick()` | 530 | starts the frame loop |
| `set()` | 545 | jumps to a step |
| `grab()`, `settle()` | 553, 558 | the held drag and its release |

**Rules:**
- No `androidx.compose` import in this file (`BrandFold.kt` has none), so `OnboardingCameraTest` runs on the JVM.
- Geometry comes in from `OnboardingScreen.kt` as plain floats: the rest centre and the fit scale. `LayoutCoordinates` never enters the engine.
- RESEARCH.md lines 741-783 hold a ready sketch: `Depth.z`, `Depth.look`, `delay`, `follow`, `vanishingStep` and `cue`.

---

### `shell/OnboardingPalette.kt` (config, tokens)

**Analog:** `shell/FsbTokens.kt` lines 5-46:
```kotlin
object FsbTokens {
    const val productAccent = "ff6b35"
    const val productHover = "e55a2b"
    // ...
    const val dynamicColor = false
    // ...
    fun color(hex: String): Color {
        val rgb = hex.removePrefix("#").toLong(16)
        return Color(0xFF000000 or rgb)
    }
}
```

**Source:** the `.ob{...}` declaration on line 12 of `design/fsb/onboarding/html/Main.html` (dark) and of `LiveLight.html` (light). Each holds 30 variables, in this order:
```css
--primary:#ff6b35;--tint:#ff8c42;--faint:rgba(255,107,53,0.08);--soft:rgba(255,107,53,0.12);--shine:rgba(255,107,53,0.24);--strong:rgba(255,107,53,0.4);--mono:'Droid Sans Mono',monospace;--bg:#000000;--card:#0a0a0a;--raised:#141414;--ink:#f1f5f9;--second:#94a3b8;--muted:#7b8ba2;--line:rgba(255,255,255,0.08);--edge:rgba(255,255,255,0.15);--hot:#ff6b35;--ok:#22c55e;--bad:#f87171;--lift:0 4px 16px rgba(0,0,0,0.5);--far:0 8px 32px rgba(0,0,0,0.6);--halo:0 0 20px rgba(255,107,53,0.15);--ghost:rgba(241,245,249,0.1);--rail:#64748b;--sbg:#121318;...;--smenu:#2a2b31
```
Light changes these: `--bg:#ffffff`, `--card:#f8f9fa`, `--raised:#f1f5f9`, `--ink:#0f172a`, `--second:#475569`, `--muted:#5b6b82`, `--hot:#c04418`, `--ok:#15803d`, `--bad:#dc2626`, the black-based lines, shadows and halo, and the nine `--s*` colours.

**What to copy:**
- Hold each variable verbatim as a `const val` string, `rgba(...)` and shadow values included. Use two nested objects or two maps, for dark and light.
- Add one small CSS colour parser to `Color`. `FsbTokens.color(hex)` already covers the `#rrggbb` ones.
- Verbatim strings let `OnboardingParityTest` compare string to string.
- `--mono` maps to `FontFamily.Monospace`, the platform monospace. CLAUDE.md and decision 0012 forbid bundling a mono font, so `Droid Sans Mono` is a name and not an asset.
- The nine `--s*` variables (`--sbg` to `--smenu`) colour the Access step's drawing of Android's Settings page.

**Theme pick, no second decision:** the onboarding renders inside `FsbProductTheme` (`ProductUi.kt` lines 54-60). Read dark the way `dangerHue()` does, `ProductUi.kt` lines 156-159:
```kotlin
/** The product danger hue (decisions 0014 and 0015), softened on the dark background. */
@Composable
internal fun dangerHue(): Color =
    FsbTokens.color(if (colors.background.luminance() < .5f) FsbTokens.darkDanger else FsbTokens.danger)
```

---

### `shell/OnboardingScreen.kt` (component: stage, planes, rail, cue, frame loop, gestures, keys, Back)

**Analog 1, the frame loop and draw-phase reads:** `shell/BrandFoldSplash.kt`.
Line 55 reads reduced motion, line 59 holds the one clock state, lines 61-62 pass callbacks through `rememberUpdatedState`, and line 66 ends on leave:
```kotlin
    val reduced = remember { BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }
    // ...
    var elapsed by remember { mutableLongStateOf(0L) }
    // ...
    val agentBound by rememberUpdatedState(bound)
    val done by rememberUpdatedState(onDone)
    // ...
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { done() }
```
Lines 76-82 are the `withFrameNanos` loop that stops when done. Lines 87-101 show that only `graphicsLayer` reads the clock, plus the pointer handler and the semantics:
```kotlin
            var start = -1L
            while (true) {
                val now = withFrameNanos { it }
                if (start < 0L) start = now
                elapsed = (now - start) / 1_000_000L
                if (elapsed >= BrandFold.endsAt(reduced = false, fadeFromMs = fadeFrom)) break
            }
    // ...
    Box(
        Modifier
            .fillMaxSize()
            .graphicsLayer { alpha = BrandFold.layerAlpha(elapsed, reduced, fadeFrom) }
            .background(background)
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        event.changes.forEach { it.consume() }
                        fadeFrom = BrandFold.onPointer(event.type == PointerEventType.Press, agentBound, elapsed, fadeFrom)
                    }
                }
            }
            .clearAndSetSemantics { contentDescription = BrandFold.NAME },
```
One difference: the onboarding reads calm again on resume (D-09) instead of once. Use `LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { ... }` as `CardScanScreen.kt` line 156 does.

**Analog 2, a frame loop with a delta, and a gesture that does not steal children's taps:** `shell/RecordingPlayer.kt` lines 99-118:
```kotlin
    LaunchedEffect(playback.playing, playback.speed, story) {
        val board = story ?: return@LaunchedEffect
        if (!playback.playing) return@LaunchedEffect
        // ...
        var last = withFrameNanos { it }
        while (true) {
            val frame = withFrameNanos { it }
            if (position.longValue != shown) exact = position.longValue.toDouble()
            exact += Storyboard.advance(frame - last, playback.speed)
            last = frame
            // ...
            if (shown >= board.durationMs) {
                playback.playing = false
                break
            }
        }
    }
```
and lines 438-447:
```kotlin
private fun Modifier.onHeld(held: (Boolean) -> Unit): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        held(true)
        do {
            val event = awaitPointerEvent(PointerEventPass.Initial)
        } while (event.changes.any { it.pressed })
        held(false)
    }
}
```
The stage drag uses the same `awaitEachGesture { awaitFirstDown(requireUnconsumed = false) ... }` but in the Main pass, and consumes only after the 7 dp slop (RESEARCH.md lines 873-899; the design's `slide` threshold is at `Main.html` line 572).

**Analog 3, shrink to fit:** `shell/OneScreen.kt` line 207 and lines 216-239:
```kotlin
    val smallest = (.6f / LocalDensity.current.fontScale).coerceIn(.5f, .6f)
    // ...
        val size = fitSize(view - from, width, smallest) { parts.minIntrinsicHeight(it) }
        val body = parts.measure(if (size == null) Constraints(maxWidth = width)
            else Constraints(maxWidth = (width / size).toInt(), maxHeight = ((view - from) / size).roundToInt()))
        return layout(constraints.maxWidth, if (size == null) from + body.height else view) {
            top.placeRelative(edge, edge)
            // From the left in every language: drawn at its size, it is as wide as the page.
            if (size == null || size == 1f) body.place(edge, from)
            else body.placeWithLayer(edge, from) {
                scaleX = size
                scaleY = size
                transformOrigin = TransformOrigin(0f, 0f)
            }
        }
```
Each plane gets the same `MeasurePolicy`, with the design's paddings in place of `edge`: 68/36/74/24, `mid` 68/36/74/36 and `end` 68/36/116/36. `fitSize` itself (lines 34-49) is reused unchanged.

**Analog 4, the planes not in focus:** `shell/ConsentActivity.kt` lines 119-120. It is `private`, and `BrandFoldParityTest` line 329 pins the expression in `ConsentActivity.kt`. So leave it there and give the onboarding its own copy, or an `internal` twin, of the same chain:
```kotlin
    private fun Modifier.underSplash(): Modifier =
        clearAndSetSemantics { }.focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()
```

**Analog 5, keys:** `shell/SessionsTab.kt` lines 165-166:
```kotlin
            .onKeyEvent { event ->
                (event.type == KeyEventType.KeyUp && (event.key == Key.Delete || event.key == Key.Backspace)).also { if (it) delete() }
```
Arrows and Page Up/Down go in `onPreviewKeyEvent` on KeyDown. Space and Shift+Space go in `onKeyEvent` (RESEARCH.md Pattern 5).

**Analog 6, rail tick semantics:** `shell/UsageGraphCard.kt` lines 132-136, which set `contentDescription`, `stateDescription = spoken` and `setProgress { ... }` in one `semantics` block. Each tick takes:
- `Role.Button` and `contentDescription = say`;
- `stateDescription` on the current tick;
- `disabled()` when it cannot be reached, as `HelpScreen.kt` line 103 does with `semantics(mergeDescendants = true) { disabled() }`.

**Analog 7, blur as a cached effect behind an API gate:** `indicator/PillPainter.kt` lines 817-824:
```kotlin
    /** A blur of [sigma] dp, as `filter: blur()` draws it, or none on API 30. */
    private fun blurEffect(sigma: Float): RenderEffect? {
        if (sigma <= 0f || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        val radius = CssMotion.skiaRadius(px(sigma))
        if (radius <= 0f) return null
        val key = (radius * 4).roundToInt()
        return blurs.getOrPut(key) { RenderEffect.createBlurEffect(key / 4f, key / 4f, Shader.TileMode.DECAL) }
    }
```
The onboarding adds a saturation `ColorMatrixColorFilter` and `asComposeRenderEffect()`. The cache key is the quarter-pixel radius plus the saturation in hundredths (RESEARCH.md lines 852-870).

**Analog 8, Back:** `shell/ControlPanel.kt` lines 100 and 109-110 stack `BackHandler(condition) { ... }` by condition. D-19's handler is `BackHandler(enabled = step > Welcome || fromPanel)`.

---

### `shell/OnboardingSteps.kt` (component, the five step bodies)

**Analog 1, brand pieces:** `shell/ProductUi.kt`.
- Lines 102-120, the wordmark. Write a new composable that takes a size (24, 20, 14.5 or 224 dp) and builds from these parts. Do not edit `Wordmark()`; `ShellScreenTest` lines 198-200 pin its body.
```kotlin
@Composable
internal fun Wordmark() = LeftToRight {
    val ink = colors.onBackground
    Row(Modifier.clearAndSetSemantics { contentDescription = "FSB" }, verticalAlignment = Alignment.CenterVertically) {
        Text(wordmark("F", "S"), fontFamily = wordmarkFonts(), color = ink, fontSize = 24.dp.asText(), letterSpacing = (-.48).dp.asText())
        Icon(painterResource(R.drawable.ic_agent), null,
            Modifier.offset(x = (-2).dp).size(21.dp), tint = ink)
    }
}

/** The brand's two-weight letters: [thin], then [heavy]. FSB's wordmark, and its sister project's mark in Help. */
internal fun wordmark(thin: String, heavy: String): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(fontWeight = FontWeight.Thin)) { append(thin) }
    withStyle(SpanStyle(fontWeight = FontWeight.Black)) { append(heavy) }
}

@Composable
internal fun wordmarkFonts(): FontFamily =
    remember { FontFamily(Font(R.font.poppins_100, FontWeight.Thin), Font(R.font.poppins_900, FontWeight.Black)) }
```
- Lines 43-52: `cssAngleBrush(135f, listOf(primary, tint))` for the `.go` buttons. For the gradient word, the brush must be sized to the span, not the whole text (RESEARCH.md Pattern 12). `Primary` (lines 217-226) is the current gradient button, drawn with `Brush.linearGradient` over the whole button.
- Lines 187-197: `Hero()`'s `*` split, so each language places the gradient word itself:
```kotlin
    Text(buildAnnotatedString {
        title.split('*').forEachIndexed { i, part ->
            if (i % 2 == 1) withStyle(SpanStyle(color = accent)) { append(part) } else append(part)
        }
    },
```
- Lines 85-88: `LeftToRight { }` for agent names, monograms and the rolling letters.
- Lines 98-100: `Dp.asText()` for letters drawn at a fixed size, such as the wordmark. Body text is in sp (D-05).
- Lines 336-345: `VersionLine`. It stays as `PhoneDesignTest` lines 44-55 pin it (`letterSpacing = 4.7.sp`). Done's version line is a separate composable at `.3em`, with a drawable triangle. It must not be a `"\u25BD` text glyph: `PhoneDesignTest` forbids that string in every `shell/` file.

**Analog 2, the Access step's Notifications switch:** `shell/SettingsTab.kt` lines 509-551:
```kotlin
internal fun agentNotificationAllowed(notificationsEnabled: Boolean, channelImportance: Int?): Boolean =
    notificationsEnabled && channelImportance != NotificationManager.IMPORTANCE_NONE

@Composable
private fun agentNotificationShows(): Boolean? {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val shows by produceState<Boolean?>(null, resumes) {
        value = withContext(Dispatchers.IO) {
            val manager = context.getSystemService(NotificationManager::class.java)
            agentNotificationAllowed(manager.areNotificationsEnabled(),
                manager.getNotificationChannel(AgentNotifier.CHANNEL)?.importance)
        }
    }
    return shows
}

@Composable
private fun NotificationsRow(shows: Boolean?) {
    val context = LocalContext.current
    val activity = LocalActivity.current as? ConsentActivity
    Toggle(SettingsCopy.NOTIFICATIONS, shows == true) {
        val granted = context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val askedBefore = context.getSharedPreferences(NotificationAsk.PREFS, Context.MODE_PRIVATE)
            .getBoolean(NotificationAsk.ASKED_KEY, false)
        if (activity != null && NotificationAsk.askFromSettings(Build.VERSION.SDK_INT, granted, askedBefore)) {
            activity.askForNotificationsFromSettings()
        } else {
            openPage(context, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
        }
    }
}
```
`agentNotificationShows()` is `private`. Make it `internal` so the two switches always agree (RESEARCH Open Question 7). A step reaches the activity's camera ask with the same `LocalActivity.current as? ConsentActivity` cast.

**Analog 3, opening Android's pages:** `shell/SettingsTab.kt` lines 558-562. `openPage(context, intent)` shows a toast when the page is missing:
```kotlin
internal fun openPage(context: Context, intent: Intent, missing: String = SettingsCopy.NO_SETTINGS_PAGE) {
    runCatching { context.startActivity(intent) }.onFailure {
        Toast.makeText(context.applicationContext, missing, Toast.LENGTH_SHORT).show()
    }
}
```
Use it for Access's Open settings, `Settings.ACTION_ACCESSIBILITY_SETTINGS`. App info for the camera goes through the activity, under the camera flag (see `ConsentActivity.kt` below).

**Analog 4, the FSB-on check:** `shell/ConsentActivity.kt` lines 214-216. They sit inside the deleted `askForNotificationsIfDue`, but the expression survives. Pair it with `PhoneAccessibilityService.activeState` (`ControlPanel.kt` line 63):
```kotlin
        val enabled = NotificationAsk.serviceEnabled(
            Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES),
            packageName, PhoneAccessibilityService::class.java.name)
```
Read it again on `ON_RESUME` (D-14).

**Analog 5, the Allow countdown:** `shell/ConsentActivity.kt` lines 262-269, in the deleted `PairingPage`:
```kotlin
            var remaining by remember(qr) { mutableLongStateOf(secondsRemaining(qr?.exp ?: 0L, System.currentTimeMillis())) }
            LaunchedEffect(qr) {
                if (qr != null) while (remaining > 0) {
                    delay(200)
                    remaining = secondsRemaining(qr.exp, System.currentTimeMillis())
                }
            }
            if (qr != null) Text(ConsentCopy.expiresIn(remaining), fontFamily = mono)
```
Keep the top-level `secondsRemaining` (`ConsentActivity.kt` line 393), because `PhoneDesignTest` lines 10-15 call it. `ConsentCopy.expiresIn` (line 61) stays too.

**Analog 6, Wi-Fi or USB:** `shell/ConsentCopy.kt` lines 17-23 make the decision from the code:
```kotlin
    /** The Wi-Fi wording names the address so the person can check it against the terminal. */
    fun taskFor(purpose: String = "", dial: String = ""): String {
        if (purpose == PairingPayload.LAN) {
            PairingPayload.lanHost(dial)?.let { return words(R.string.consent_task_wifi, it) }
        }
        return task
    }
```
`taskFor` is deleted with `consent_task_wifi` and `consent_task_text` (RESEARCH.md lines 625 and 641-645). Copy its rule, not the function, into `OnboardingCopy`'s Allow line, with the new strings. The rule is `purpose == PairingPayload.LAN` and `lanHost(dial) != null`, and a dial that `lanHost` refuses is never echoed. Move `ConsentShellTest` lines 28-47 with it.

**Analog 7, small pieces:**
- `HelpScreen.kt` lines 43-45: Back as `ic_back` with `autoMirror()`.
- `ControlPanel.kt` lines 212-220: `Toggle`, a `toggleable(value, enabled, role = Role.Switch, onValueChange)` row.
- `OverviewTab.kt` line 166: a button whose `contentDescription` says more than its label.

**Layout rule:** `fitSize` asks each plane for `minIntrinsicHeight`. Pin the same ban that `ShellScreenTest` lines 225-226 pin for the Overview:
```kotlin
        for (file in listOf("OverviewTab.kt", "UsageGraphCard.kt")) for (name in listOf("BoxWithConstraints", "LazyColumn", "LazyRow", "SubcomposeLayout",
            "FlowRow", "Choice(", ".weight(")) assertFalse("$file: $name", repoFile("$shell/$file").contains(name))
```
`CardScanScreen.kt` uses `BoxWithConstraints` (lines 171 and 180). Do not copy that part into a fitted plane.

---

### `shell/OnboardingScanner.kt` (component + device I/O, streaming)

**Primary analog:** `shell/CardScanScreen.kt` lines 287-340, `CardCamera`. This is the binding the finder copies:
```kotlin
@OptIn(ExperimentalGetImage::class)
@Composable
private fun CardCamera(scan: ScanView, onFailed: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val view = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }
    AndroidView({ view }, Modifier.fillMaxSize().semantics { contentDescription = VaultCopy.CAMERA_VIEW })
    DisposableEffect(owner) {
        val executor = Executors.newSingleThreadExecutor()
        val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        var release: (() -> Unit)? = null
        var gone = false

        fun read(image: ImageProxy) {
            val media = image.image
            if (gone || media == null) return image.close()
            val window = image.cropRect.let { FrameWindow(it.left, it.top, it.right, it.bottom) }
            reader.process(InputImage.fromMediaImage(media, image.imageInfo.rotationDegrees))
                .addOnSuccessListener { if (!gone) scan.take(it, window, nearGuide(view)) }
                .addOnFailureListener { if (!gone && scan.missed()) onFailed() }
                .addOnCompleteListener { image.close() }
        }

        val starting = ProcessCameraProvider.getInstance(context)
        // The view's crop is known once it is laid out.
        view.doOnLayout {
            starting.addListener({
                if (gone) return@addListener
                runCatching {
                    val provider = starting.get()
                    val preview = Preview.Builder().setResolutionSelector(FRAMES).build().apply { surfaceProvider = view.surfaceProvider }
                    val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setOutputImageRotationEnabled(true).setResolutionSelector(FRAMES).build()
                    analysis.setAnalyzer(executor, ::read)
                    val both = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis)
                    view.viewPort?.let(both::setViewPort)
                    release = { provider.unbind(preview, analysis) }
                    val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, both.build())
                    // ...
                }.onFailure { onFailed() }
            }, ContextCompat.getMainExecutor(context))
        }
        onDispose {
            gone = true
            // ...
            release?.invoke()
            reader.close()
            executor.shutdown()
        }
    }
}
```
`FRAMES` (lines 494-498) is already the pairing scanner's 1080p selector; the doc comment there says so. Share it, or copy it. `FAILED_FRAMES = 30` is at line 505.

**Analyzer settings, copied verbatim from `shell/PairScanActivity.kt`.**
Lines 47-52: QR only, created lazily so it is closed only if it was made:
```kotlin
    private val analyzerExecutor = Executors.newSingleThreadExecutor()
    // The pairing code is the only symbol this screen reads.
    private val scannerDelegate = lazy {
        BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
    }
    private val scanner by scannerDelegate
```
Lines 155-178: 1080p for a version 10 QR, and only the latest frame kept:
```kotlin
                // The Wi-Fi code is a version 10 QR, 57 modules wide, read off a computer screen. CameraX's
                // default 640 x 480 leaves too few pixels per module unless the phone is closer than its
                // camera can focus, so the analyzer asks for 1080p.
                val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setResolutionSelector(ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(ResolutionStrategy(ANALYSIS_SIZE,
                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build())
                    .build()
                analysis.setAnalyzer(analyzerExecutor) { image ->
                    val media = image.image
                    if (media == null) {
                        image.close()
                    } else {
                        scanner.process(InputImage.fromMediaImage(media, image.imageInfo.rotationDegrees))
                            .addOnSuccessListener { codes ->
                                frameRead()
                                codes.firstNotNullOfOrNull { it.rawValue }?.let(::accept)
                            }
                            .addOnFailureListener(::frameFailed)
                            .addOnCompleteListener { image.close() }
                    }
                }
```
Lines 200-221: the failure counter, logging only the class name, the latch, and the parse:
```kotlin
    private fun frameRead() {
        failedFrames = 0
        if (scanStatus == ConsentCopy.CAMERA_UNREADABLE) scanStatus = ""
    }

    /** A scanner that fails on every frame says so, instead of looking like it is still searching. */
    private fun frameFailed(error: Exception) {
        failedFrames++
        if (failedFrames == 1 || failedFrames == FAILED_FRAMES_SHOWN) Log.w(TAG, "Frame not read: ${error.javaClass.simpleName}")
        if (failedFrames >= FAILED_FRAMES_SHOWN && !finishedScan) scanStatus = ConsentCopy.CAMERA_UNREADABLE
    }

    private fun accept(raw: String) {
        if (finishedScan) return
        if (!PairingPayload.parse(raw, System.currentTimeMillis()).ok) {
            scanStatus = ConsentCopy.CODE_INVALID
            return
        }
        finishedScan = true
        setResult(RESULT_OK, Intent().putExtra(RESULT_QR, raw))
        finish()
    }
```
Lines 238-240: `TAG = "FsbPairScan"`, `ANALYSIS_SIZE = Size(1920, 1080)`, `FAILED_FRAMES_SHOWN = 30`.

**Differences from the analogs** (RESEARCH.md Pattern 7):
- Key the `DisposableEffect` on the owner and on "Pair is current and the scan is live".
- Observe `view.previewStreamState` with `observe(owner) { }` inside the effect, and remove the observer in `onDispose`. STREAMING starts the blur-in: blur from 7 to 0 over .7 s after .15 s, and scale from 1.14 to 1 over 1.1 s on `CssMotion.TEXT_IN`.
- At found, at bad, and at any stop while the finder shows, take `view.bitmap` before `release`, and show it as an `Image`.
- `bad` replaces `scanStatus = CODE_INVALID` and plays the recoil. `fail` replaces `CAMERA_UNREADABLE` and the bind failure.
- Hand the parsed code to the onboarding ViewModel. It never goes into `rememberSaveable`, an `Intent` extra (as `RESULT_QR` does today) or a log.
- Do not add `FLAG_SECURE`: `ScreenCaptureTest` lines 36-39 pin `VaultTab.kt` as the only file holding it. The finder inherits `ConsentActivity`'s `blankRecentsPreview()` (line 89).

**Permission state:** `CardScanScreen.kt` lines 147-160 show the states (granted, blocked, `failed`) and the grant re-read on `ON_RESUME` (line 156). `PairScanActivity` re-reads the grant in `onResume` too (lines 184-187). When the grant is back while the scan is `off` or `shut`, go live (RESEARCH.md Pattern 8). `CardScanScreen`'s `rememberLauncherForActivityResult` (line 151) is not the model here: the launcher and the guard flag live in `ConsentActivity` (below).

---

### `shell/OnboardingCopy.kt` (utility, words)

**Analog:** `shell/OverviewCopy.kt` lines 11-34:
```kotlin
/** The Overview's words: the status sentences, the usage labels, the graph, the binding and the controls. */
internal object OverviewCopy {
    val PAIR: String get() = words(R.string.overview_pair)

    /** What Pair does, for TalkBack: the button has room for one word. */
    val PAIR_SAID: String get() = words(R.string.overview_pair_said)
    // ...
    fun pairedButOff(bound: Boolean, serviceOn: Boolean, expiresAt: Long?, hasSecret: Boolean, now: Long): Boolean =
```
- Every on-screen word is a `get()` through `words(R.string.onboarding_*)` (`Words.kt` lines 66-68).
- Formatted words are functions, like `ConsentCopy.kt` line 61, `fun expiresIn(seconds: Long): String = words(R.string.consent_expires_in, seconds / 60, seconds % 60)`, which Allow reuses.
- Product names and monograms are `const val` or plain lists, never resources (D-21).

The "Paired until" date uses a new `Dates.monthDay()` (see `Dates.kt` below), the way `OverviewCopy.bindingCaption` (lines 128-131) uses `Dates.day()`.

---

### `android/app/src/main/res/drawable/ic_ob_*.xml` (resources)

**Analog for a Font Awesome solid icon:** `res/drawable/ic_back.xml`:
```xml
<?xml version="1.0" encoding="utf-8"?>
<!-- A Font Awesome Free solid icon from the owner's design, CC BY 4.0, Fonticons, Inc. See design/fsb/PROVENANCE.md. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="15.8dp"
    android:height="18dp"
    android:viewportWidth="448"
    android:viewportHeight="512">
    <path
        android:fillColor="#ffffff"
        android:pathData="M9 233Q0 243 0 256Q0 269 9 279L169 439..." />
</vector>
```
The viewport is the SVG's `viewBox`, and the size is the SVG's `width` and `height` in dp. The fill is white, and `Icon(tint = ...)` colours it.

**Analog for a stroked icon (Done's .8 triangle):** `res/drawable/ic_version.xml`:
```xml
<?xml version="1.0" encoding="utf-8"?>
<!-- From the owner's design. See design/fsb/PROVENANCE.md. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="8dp"
    android:height="8dp"
    android:viewportWidth="8"
    android:viewportHeight="8">
    <path
        android:strokeColor="#ffffff"
        android:strokeWidth="0.6"
        android:pathData="M0.6 1.2H7.2L3.9 7.6z" />
</vector>
```
Reuse these, do not duplicate them: `ic_chevron`, `ic_back`, `ic_external`, `ic_shield_half`, `ic_version` and `ic_agent` match the design's paths (RESEARCH.md Pattern 12). `ic_check`, `ic_qr` and `ic_settings` are different icons, so the design's solid ones get `ic_ob_*` names.

---

### `shell/OnboardingFlowTest.kt` (test, truth tables)

**Analog:** `shell/ShellScreenTest.kt` lines 17-43, a full truth table that proves it covered every row:
```kotlin
    @Test
    fun everyStateRoutesToItsScreen() {
        // stopped, QR under review, bound, panel requested -> screen
        val rows = listOf(
            listOf(false, false, false, false) to ShellScreen.Pairing,
            // ...
        )
        assertEquals(16, rows.map { it.first }.toSet().size)
        for ((state, screen) in rows) {
            val (stopped, qr, bound, panel) = state
            assertEquals(state.toString(), screen, shellScreen(stopped, qr, bound, panel))
        }
    }
```
and lines 246-248, a local helper that chains the pure transitions:
```kotlin
    /** The shell's three effects on one composition, in the order Shell() declares them. */
    private fun PanelHold.compose(rulesRequest: Int, bound: Boolean, unpairs: Long) =
        onRulesRequest(rulesRequest).onBound(bound).onUnpairs(unpairs)
```
Assert rail labels and nudges in English through `TestWords`, as `ConsentShellTest` asserts `ConsentCopy.pairFailed`.

---

### `shell/OnboardingCameraTest.kt` (test, pure math)

**Analog 1:** `shell/BrandFoldTest.kt` line 10 (`private val eps = 1e-4f`) and the test at line 48: golden values at named milliseconds.
```kotlin
    @Test fun theNameFadesInThenHoldsUntilTheFold() {
        val first = BrandFold.frame(0, reduced = false)
        assertEquals(0f, first.name, eps)
        assertEquals(1f, first.layer, eps)
```
**Analog 2:** `indicator/CssMotionTest.kt` line 21 (a known midpoint) and lines 88-90 (the blur conversions):
```kotlin
        assertEquals(.8024f, CssMotion.EASE.at(.5f), .001f)
        // ...
        assertEquals(3f, CssMotion.shadowSigma(6f), 0f)
        assertEquals((4f - .5f) / .57735f, CssMotion.skiaRadius(4f), .001f)
        assertEquals(0f, CssMotion.skiaRadius(.5f), 0f)
```
The golden numbers are already worked out in RESEARCH.md lines 786-799. For example, Through1 at 160 ms gives z 64.1, opacity .879 and blur 1.09; the cue is .037; and the vanishing point is at y 254.

---

### `shell/OnboardingFramesTest.kt` and `shell/OnboardingParityTest.kt` (tests, design files)

**Analog:** `shell/BrandFoldParityTest.kt`.
Lines 16-21 and 346-349 read a vendored design file lazily and strip its comments:
```kotlin
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val showcase = "design/fsb/showcase"
    private val eps = 1e-6f

    private val scss by lazy { repoFile("$showcase/brand-fold.component.scss").readText() }
    private val css by lazy { scss.replace(Regex("/\\*.*?\\*/", RegexOption.DOT_MATCHES_ALL), "") }
    // ...
    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
```
Lines 220-230 hold a CSS variable against a Kotlin token:
```kotlin
    @Test fun theGlowAndTheGradientAreTheProductTokens() {
        val tokens = repoFile("design/fsb/tokens/product-surface.css").readText()
        assertEquals("#${FsbTokens.productAccent}", Regex("--fsb-primary: (#[0-9a-f]{6});").find(tokens)!!.groupValues[1])
        // ...
    }
```
Lines 109-121 hold every Kotlin timing against the CSS duration, delay and curve; use the same check for the onboarding's transitions and keyframes. `curve()` is at lines 102-107 and `fmt()` at lines 340-344.

Lines 208-218 hold a drawable's path against the design's; use them for `ic_ob_*` and `ic_agent`:
```kotlin
        val paths = Regex(" d=\"([^\"]+)\"").findAll(html).map { normalise(it.groupValues[1]) }.toSet()
        // ...
        val agent = repoFile("android/app/src/main/res/drawable/ic_agent.xml").readText()
        val data = Regex("android:pathData=\"([^\"]+)\"").find(agent)!!.groupValues[1]
        assertEquals(normalise(BrandFold.B_PATH), normalise(data))
```
**What the parity test parses:**
- the `.ob{...}` declaration on line 12 of `Main.html` and `LiveLight.html` (split on `;`, then on the first `:`);
- the engine's constants on `Main.html` line 460.

**What the frames test reads:** RESEARCH.md's regex (lines 803-809) over `Through1-5`, `Code1-5`, `SwipeHalf` and `SwipeBlocked`. Each page holds 17 to 22 triples like `translate: 0px 0px 64.1px; opacity: 0.879; filter: blur(1.09px)`.

**D-22 credit check (no test does this today):** for each `ic_ob_*.xml` that is Font Awesome, assert that line 2 equals `ic_back.xml` line 2.

---

### `shell/OnboardingWiringTest.kt` (test, source pins)

**Analog 1:** `BrandFoldParityTest.kt` lines 308-319 pin whole expressions, so an inverted or dropped input fails:
```kotlin
    @Test fun theSplashWiresReducedMotionTheTapAndItsEnd() {
        val splash = repoFile("$shell/BrandFoldSplash.kt").readText()
        for (expression in listOf(
            "val reduced = remember { BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }",
            "val agentBound by rememberUpdatedState(bound)",
            // ...
        )) assertTrue(expression, splash.contains(expression))
        assertFalse(splash.contains("clickable"))
    }
```
**Analog 2, order inside a block:** `NotificationAskTest.kt` lines 169-178:
```kotlin
        val ask = consent.substringAfter("internal fun askForNotificationsFromSettings() {").substringBefore("\n    }\n")
        // ...
        val asked = ask.indexOf("putBoolean(NotificationAsk.ASKED_KEY, true)")
        val answered = ask.indexOf("notificationAnswered = false")
        val open = ask.indexOf("notificationAskOpenedAt = SystemClock.elapsedRealtime()")
        val launch = ask.indexOf("notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)")
        assertTrue(asked in 0 until answered)
        assertTrue(answered in 0 until open)
        assertTrue(open in 0 until launch)
```
Use it for the camera flag: set before `launch`, cleared in the `catch` before the rethrow, and cleared on focus and on destroy. `ConsentShellTest` lines 116-125 already check this order for App info.

**Analog 3, manifest:** `ScreenCaptureTest.kt` lines 21-33 read the activity list from the manifest.

**Pins to write** (from RESEARCH.md's validation map):
- Camera: `ImplementationMode.COMPATIBLE`, `FORMAT_QR_CODE`, `Size(1920, 1080)` and `PairingPayload.parse(`, with the unbind and `close()`.
- Motion: the `VERSION_CODES.S` gate around every `RenderEffect`, and `areAnimatorsEnabled` read under `ON_RESUME`.
- Settings pages: `ACTION_ACCESSIBILITY_SETTINGS` and `ACTION_APPLICATION_DETAILS_SETTINGS`.
- The pairing code: no `rememberSaveable` of the parsed code, and no `Log` of a raw value.
- Layout: the banned layouts in `OnboardingSteps.kt`.
- Fonts: `res/font` still holds exactly `poppins_100.ttf` and `poppins_900.ttf`, and the onboarding's mark uses `wordmarkFonts()` and `R.drawable.ic_agent`.
- Pairing: `fun beginPair(` returns `Boolean`.
- Removal: no `PairScanActivity` file and no manifest entry.

---

### `shell/ConsentActivity.kt` (controller, modified)

**Keep as they are.** Each of these is pinned:

| What | Lines | Pinned by |
|------|-------|-----------|
| `attachBaseContext` | 82 | - |
| `onCreate`'s splash wiring | 94-110 | `BrandFoldParityTest` lines 323-331 |
| `underSplash()` | 115-120 | - |
| `LaunchTheme` | 126-137 | - |
| `askForNotificationsFromSettings()`, which the Access step calls | 237-249 | `NotificationAskTest` lines 167-187 |
| `onNewIntent`, `openRulesFrom`, `onStart`, `onUserInteraction`, `onStop` | 292-322 | `VaultTabSourceTest` lines 77-83, `AppAccessStopsTest` |
| The companion's `showing`, `panelShown`, `touched`, `quietMs` and `awaitingNotificationPermission` | 359-390 | - |
| `secondsRemaining` | 393 | - |

`BrandFoldParityTest` lines 333-334 also require exactly two lines matching `^\s+showing = (true|false)$`.

**Delete:**
- lines 41-44, `PairReviewModel` (replaced, see below), and 47-53, its accessors;
- lines 58-65, `openScanner`;
- lines 79-80 and 97, `splashPlays`;
- lines 192-228, `AskForNotificationsOnce` and `askForNotificationsIfDue`; line 186 calls the first;
- lines 251-290, `PairingPage`.

**Replace `PairReviewModel` with an onboarding ViewModel of the same shape** (lines 41-47):
```kotlin
internal class PairReviewModel : androidx.lifecycle.ViewModel() {
    var scanned by mutableStateOf<ParsedQr?>(null)
    var status by mutableStateOf("")
}

class ConsentActivity : ComponentActivity() {
    private val review by viewModels<PairReviewModel>()
```

**Add the camera launcher beside `notificationAsk`.** Lines 71-74 are the model:
```kotlin
    private val notificationAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        notificationAnswered = true
        if (hasWindowFocus()) notificationAskOpenedAt = 0L
    }
```
The body comes from `PairScanActivity.kt` lines 59-64:
```kotlin
    private var permissionResultReceived by mutableStateOf(false)
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        permissionResultReceived = true
        if (hasWindowFocus()) awaitingCameraPermission = false
        cameraGranted = it
    }
```
**Move the ask and App info with their exact rules** (`PairScanActivity.kt` lines 121-144). Make them `internal fun`s, which the steps call through `LocalActivity.current as? ConsentActivity`:
```kotlin
    private fun requestCamera() {
        permissionResultReceived = false
        awaitingCameraPermission = true
        try {
            cameraPermission.launch(Manifest.permission.CAMERA)
        } catch (error: RuntimeException) {
            awaitingCameraPermission = false
            throw error
        }
    }

    /**
     * App info leads to its Permissions page, which belongs to the permission controller. The flag covers that
     * page as it covers the system prompt, and clears the same way: when this screen has focus again.
     */
    private fun openCameraSettings() {
        awaitingCameraPermission = true
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (error: RuntimeException) {
            awaitingCameraPermission = false
            throw error
        }
    }
```
"Refused for good" is `permissionResultReceived && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)` (`PairScanActivity.kt` line 101). Never read it before a result.

**Merge the flag's lifecycle rules into the existing hooks** (`PairScanActivity.kt` lines 72-73, 116-119, 223-230):
```kotlin
        awaitingCameraPermission = savedInstanceState?.getBoolean(CAMERA_REQUEST) == true
        permissionResultReceived = savedInstanceState?.getBoolean(CAMERA_RESULT) == true
    // ...
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && permissionResultReceived) awaitingCameraPermission = false
    }
    // ...
        outState.putBoolean(CAMERA_REQUEST, awaitingCameraPermission)
        outState.putBoolean(CAMERA_RESULT, permissionResultReceived)
    // ...
        if (!isChangingConfigurations) awaitingCameraPermission = false
```
The existing hooks (lines 324-338) keep their notification lines unchanged, because `NotificationAskTest` lines 141-146 pin them.

**Move the flag into the companion** (`PairScanActivity.kt` lines 241-249), beside `awaitingNotificationPermission`. Also fix the doc comment at line 385, which links `[PairScanActivity.awaitingCameraPermission]`:
```kotlin
        private const val CAMERA_RESULT = "camera-permission-result"
        private const val CAMERA_REQUEST = "requesting-camera"
        /**
         * The camera permission is being asked for, in the system prompt or on the Permissions page in Settings.
         * While set, agent requests are refused because a device screen counts as visible.
         */
        @Volatile internal var awaitingCameraPermission = false
            private set
```

**Rewrite `Shell()` (lines 139-190).**
- Keep it parameterless (`ShellScreenTest` line 333).
- Keep `SideEffect { panelShown = shellScreen(...) == ShellScreen.Panel }` (line 163; D-20).
- The `scan` lambda (line 146) opens the onboarding at Pair, or at Access when FSB is off.
- The Stopped screen's Pair again (line 178) becomes `{ HandsetState.dismiss(this@ConsentActivity); open(entry, fromPanel = false) }`.
- The Panel line (line 181) becomes `ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest) { open(Welcome, fromPanel = true) }`.

RESEARCH.md Pattern 9 has the routing and the saveable state (`opened`, `entry`, `fromPanel`).

**Rewrite `authorizePair()` (lines 340-357) as the Allow action.** Keep the order: the expiry check, then `active`, then `pauseLatch.clearFromResumeControl()` before `beginPair`. Take the Boolean result, and drop the jump to Accessibility settings, which the Access step now owns:
```kotlin
    private fun authorizePair() {
        val qr = scanned ?: return
        scanned = null
        if (System.currentTimeMillis() > qr.exp) {
            pairingStatus = ConsentCopy.EXPIRED_SCAN_FRESH
            return
        }
        val service = PhoneAccessibilityService.active
        if (service == null) {
            PendingPair.save(filesDir, qr.token, qr.dial, qr.purpose, qr.exp, qr.fingerprint)
            pairingStatus = ConsentCopy.ENABLE_FIRST
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } else {
            service.pauseLatch.clearFromResumeControl()
            service.beginPair(qr.token, qr.dial, qr.purpose, qr.fingerprint)
            pairingStatus = ConsentCopy.SENT
        }
    }
```
Record `HandsetState.bindingVersion.value` before the call. Count the pairing as Paired once `bound && bindingVersion > sent` (RESEARCH.md Pattern 10). `EXPIRED_SCAN_FRESH` and `ENABLE_FIRST` die with their strings, so the outcomes take the new onboarding strings.

---

### `shell/ShellScreen.kt` (utility, modified)

Replace lines 3-47: the four-screen enum, `shellScreen`, `PanelHold`'s `onBound` and `onUnpairs`, and `backReturns`. The replacement is RESEARCH.md Pattern 9's three-screen function, in the same style as today's lines 3-16:
```kotlin
/** The four screens the app's shell shows. The control panel is the home screen whenever the phone is bound. */
internal enum class ShellScreen { Stopped, Review, Panel, Pairing }

internal fun shellScreen(stopped: Boolean, qrUnderReview: Boolean, bound: Boolean, panelRequested: Boolean): ShellScreen = when {
    stopped && !qrUnderReview -> ShellScreen.Stopped
    qrUnderReview -> ShellScreen.Review
    bound || panelRequested -> ShellScreen.Panel
    else -> ShellScreen.Pairing
}
```
Keep `PanelHold.onRulesRequest` (line 26) if the Safeguard request still routes through it. Keep `overviewStatus` (lines 49-60) unchanged; `ShellScreenTest` lines 67-95 cover it.

---

### `shell/HandsetState.kt` (store, modified)

**Self-analog,** lines 31-47:
```kotlin
    private fun state(c: Context) = c.getSharedPreferences("handset", Context.MODE_PRIVATE)

    fun restore(c: Context) {
        stopped.value = state(c).getString("stopped", "").orEmpty()
        agent.value = state(c).getString("agent", ConsentCopy.agentLabel) ?: ConsentCopy.agentLabel
    }

    fun paired(c: Context, label: String) {
        state(c).edit().putString("agent", label).remove("stopped").apply()
        agent.value = label
        // ...
        bound.value = true
        bindingVersion.value = bindingVersion.value + 1
    }
```
- Add `val onboarded = MutableStateFlow(false)` with a doc comment, as the flows at lines 7-29 have.
- `paired()` adds `.putBoolean("onboarded", true)` to its one edit chain, and sets the flow.
- A new `fun onboarded(c: Context)` writes it and sets the flow, for Done whether paired or skipped.
- The migration goes in `restore()` (RESEARCH.md lines 902-913): if the key is absent and `TokenStore(c.filesDir).readSecret() != null`, write `true` once. `ControlPanel.kt` lines 67-69 read `TokenStore` the same way.
- Never `.clear()` and never `remove("notificationsAsked")`: `NotificationAskTest` lines 40-43 read this file for both.

---

### `shell/NotificationAsk.kt` (utility, modified)

- Delete `due` (lines 30-31).
- Delete the doc lines about the pairing page's ask: lines 4-7 ("There are two ways to the ask..."), lines 12-14 ("The pairing page's check..."), and the "Unlike [due]" sentence at line 35.
- Keep `PREFS`, `ASKED_KEY`, `OPEN_MS`, `askFromSettings`, `open` and `serviceEnabled` (lines 22-28 and 39-60).

---

### `shell/ControlPanel.kt`, `shell/OverviewTab.kt` and `shell/HelpScreen.kt` (components, modified)

**`ControlPanel.kt`:**
- Lines 50-51: drop `pairingStatus` from the signature, and `guide` becomes `() -> Unit`. Rewrite the doc at lines 45-47, which describes both.
```kotlin
internal fun ControlPanel(scan: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0, pairingStatus: String = "",
    guide: @Composable (status: String, toOverview: () -> Unit) -> Unit = { _, _ -> }) {
```
- Remove `guided` (line 84) and its reset in the Safeguard request (line 91).
- Remove `BackHandler(guided)` (line 110) and the `if (guided)` branch (lines 111-118).
- Line 109 becomes `BackHandler(helping) { helping = false }`, and the comment at line 108 changes with it.
- Lines 135-136: `Overview(...)` drops `pairingStatus`.
- Line 145 becomes `else -> if (helping) HelpScreen({ helping = false }, guide)`.
- `ShellScreenTest` line 242 counts exactly two `System.currentTimeMillis()` in this file, so add none.

**`OverviewTab.kt`:**
- Drop `pairingStatus` from `Overview` (lines 60-62), from the `StateCard` call (line 102) and from `StateCard`'s signature (lines 109-110).
- Drop the comment and the two status lines in the unpaired branch (lines 142-144).
- `StateCard`'s `pairFailed` parameter is read only by line 143, so it goes too. `Overview` keeps `pairFailed` for `overviewCard` (line 101).
- `Primary(ConsentCopy.SCAN, onClick = scan)` (line 103) and the Pair button (line 166) keep calling `scan`, which now opens the onboarding.

**`HelpScreen.kt`:** only the doc comment at lines 30-33 changes ("Guided setup, which shows the pairing page through [guide]"). `SettingsCopyTest` line 475 pins `HelpCopy.SETUP_CAPTION, outside = false, onClick = guide)`, and that line stays.

---

### `shell/ConsentCopy.kt`, `shell/ShellCopy.kt` and `shell/Dates.kt` (words, modified)

**`ConsentCopy.kt`.** RESEARCH.md line 625 asks to delete "the members only the deleted pages read, `pairingStatus()`, and the already-unused `task`, `reconnecting` and `reconnectingText`".

Delete:
- `whatWillRun` (line 13) and `task` (15);
- `taskFor` (17-23), whose strings die;
- `reconnecting` (27) and `reconnectingText` (29-30), which nothing in main reads;
- `pairingStatus` (32-33);
- `allowedPackages` (35), `duration` (37) and `restrictedSettings` (39);
- `HERO_PAIR` to `DURATION` (41-47);
- `EXPIRED`, `EXPIRED_SCAN_FRESH` and `ENABLE_FIRST` (52-54);
- `reviewHero` (59);
- `HERO_SCAN` and `SCAN_BODY` (74-76);
- `CAMERA_UNREADABLE` and `CODE_INVALID` (78-79);
- `IN_TERMINAL` (82);
- `PAIR_COMMAND` (84-85), since the new Pair step does not name the command (RESEARCH.md line 111);
- `OR_ASK` and `CODE_LASTS` (86-87);
- the `PairingPayload` import (line 4), once `taskFor` goes.

Keep:
- `agentLabel` (11);
- `pairFailed` (25), and `SCAN` and `SCAN_FRESH` (48-49), which the Overview uses;
- `OVERVIEW` (51), which `ShellCopy` line 19 uses;
- `SENT`, `ALLOW` and `CANCEL` (55-57), and `expiresIn` (61);
- the Stopped block (63-72);
- `CAMERA_FAILED`, `ALLOW_CAMERA` and `CAMERA_SETTINGS` (77, 80-81), which `CardScanScreen.kt` lines 197-199 use.

`ACCESSIBILITY` (line 50) is read only by `PairingPage`. Its string, `common_accessibility`, stays for `SettingsCopy`, so keep the member only if a step uses it.

**`ShellCopy.kt`:** delete line 36, `"Review pairing" -> words(R.string.status_review)`.

**`Dates.kt`:** add a function beside `day()` (lines 18-19), with the same `format`/`best` fallback (lines 39-47):
```kotlin
    /** "22 Nov". */
    fun day(date: LocalDate): String = format(date, "dMMM", "d MMM")
```
Add it as `fun monthDay(date: LocalDate): String = format(date, "MMMd", "MMM d")` for "Feb 19". `dayAndTime` (lines 33-37) already writes English as "MMM d" through `best("MMMdHm", "MMM d, HH:mm")`. Test it with an explicit zone, as `OverviewCopyTest` lines 40-44 and `RecordingPlayerTest` lines 107-110 do.

---

### `PhoneAccessibilityService.kt` (service, modified)

**`beginPair` returns Boolean** (lines 645-659):
```kotlin
    fun beginPair(
        token: String,
        dial: String = com.fullselfbrowsing.phone.bridge.PairingPayload.LOOPBACK,
        purpose: String = com.fullselfbrowsing.phone.bridge.PairingPayload.PURPOSE,
        fingerprint: String = "",
    ) {
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.dialAllowed(purpose, dial)) return
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.consume(token)) return
        HandsetState.pairFailed.value = false
        bridge.pendingDial = dial
        bridge.sessionPurpose = purpose
        // The Wi-Fi socket trusts only the certificate this fingerprint names.
        bridge.pendingFingerprint = fingerprint.takeIf { it.isNotEmpty() }
        bridge.openPair(token)
    }
```
Both early returns become `return false`, and the end returns `true`. The other caller, `PendingPair.take` at lines 623-625, ignores the result.

**Guards: swap the class, keep the meaning.** Delete the import at line 108. Then:
- Lines 755-757 (`localApproval`): drop `|| PairScanActivity.showing`.
- Lines 764-765 (`badge.suppress`): drop `|| PairScanActivity.showing`.
- Lines 1553-1555 (`privateSurfaceWords`), 1571-1574 (`ownScreen`) and 1581-1584 (`deviceUiVisible`): drop `PairScanActivity.showing`, and `PairScanActivity.awaitingCameraPermission` becomes `ConsentActivity.awaitingCameraPermission`.

Today's `deviceUiVisible`, lines 1581-1584:
```kotlin
    private fun deviceUiVisible(): Boolean =
        vaultSurfaceProtected() || ReplyGrantActivity.isShowing() || ConsentActivity.showing ||
            PairScanActivity.showing || PairScanActivity.awaitingCameraPermission ||
            ConsentActivity.awaitingNotificationPermission || protectedSession.ownScreenShowing
```
`ownScreen()` (line 1575) stays `OwnScreen.of(ConsentActivity.showing && ConsentActivity.panelShown, held, ConsentActivity.quietMs)`. While the onboarding shows, `panelShown` is false, so it returns CLOSED (`OwnScreen.kt` lines 24-28).

`onPairFailed` (lines 297-303) sets `pairFailed` for Wi-Fi only. Leave it (RESEARCH Pitfall 9 and Open Question 1).

---

### `android/app/src/main/AndroidManifest.xml` (config, modified)

Delete lines 89-92:
```xml
        <activity
            android:name="com.fullselfbrowsing.phone.shell.PairScanActivity"
            android:exported="false"
            android:screenOrientation="portrait" />
```
`ConsentActivity`'s entry (from line 55) and the `CAMERA` permission stay.

---

### `android/app/src/main/res/values*/strings.xml` (resources, 14 folders, modified)

**Format:** flat, no comments, with keys grouped by prefix (`consent_*` at lines 36-86 of `values/strings.xml`). New keys are `onboarding_*`, added at the same place in all 14 folders. RESEARCH.md lines 640-654 list which strings die and which stay.

**Rules the harness enforces** (`TestWords.kt` lines 50-71, `LanguagesTest.kt`):
- **Quotes.** No unescaped `"` or `'` (`TestWords.kt` lines 57-58). The design writes `’` (doesn’t, You’re, Can’t, Don’t, phone’s) and curly quotes around “Pair my phone’s FSB”, and both are accepted. The existing files use `\'` 20 times and `’` 11 times.
- **Keys and placeholders.** All 14 folders have the same keys, both ways (lines 53-54), the same `%1$s` places (lines 60-69), and the same number of `*` (line 88).
- **Characters.** No `!`, `¡`, `！`, `{` or `}` (line 92), and no emoji (line 93).
- **Kept names.** "USB" is in the kept-names list (line 100), so an English string with "USB" keeps it in every language. Do not add "Wi-Fi" to that list (RESEARCH Pitfall 14).
- **Statuses.** Remove "Review pairing" from line 155's status list, along with the string.

---

### Records (modified)

**`design/fsb/PROVENANCE.md`:** add an icon bullet under "## Onboarding design" (line 76), in the form of the "Phone app design" bullet at line 73:
```markdown
- Font Awesome Free icons, by Fonticons, Inc., CC BY 4.0 (`icons/fontawesome-LICENSE.txt`): `ic_back`, `ic_bug`, `ic_chart_line`, ... and `ic_x`. Each file says so in its first comment.
```

**`android/DEVICE-GAP.md`:** add "## Phase 12: the onboarding" after the Phase 11 section, which starts at line 697. Give it the same parts:
- a dated opening paragraph naming the emulator and the sizes (line 699);
- "**Checked on the emulator:**" (line 703);
- "**To check by hand on a phone,** after installing a build of this source:" with a numbered list (line 705).

**`.planning/REQUIREMENTS.md`:** add indented, dated sub-bullets under TS-CONSENT (line 66) and OS-PHONE (line 97), in the form of line 67:
```markdown
  - 2026-12-15 note (quick 261215-v1r): the sentence that the remote phase names the remote agent on the same screen went with the remote phone. Every pairing names a nearby terminal.
```
TS-CONSENT's four facts and OS-PHONE's "names fsb-mcp-server pair --phone" both change with the owner's design (RESEARCH.md line 111).

---

### Modified tests (one change set each)

| Test | Lines | Change |
|------|-------|--------|
| `shell/ShellScreenTest.kt` | 17-65, 97-118, 146-149, 246-334, 336-348 | Write a new truth table over (stopped, onboarded or bound, opened, panelRequested), with the set-size check from line 38. Rewrite lines 45-49, which call `shellScreen` with the named `qrUnderReview`. Delete `backReturns` (51-65). Replace the `Shell()` pins at lines 101-109 and 323-331. Delete the unpaired status pin (146-149), the `PanelHold` Unpair chains with their helpers (246-317), and the `guided` pins (339-345). Keep 67-95, 121-145, 150-244 and 350-386 |
| `shell/HandsetStateTest.kt` | 13-42 | Add `onboarded` to the flows saved and restored (lines 20-42). Give the `ContextWrapper` a `getFilesDir()` that returns a temporary folder, beside `getSharedPreferences` (lines 15-17), for the migration with and without a binding file. `MemoryPrefs` (`safety/AppAccessTest.kt` line 652) supports `contains` (line 664) and `putBoolean` (line 678) |
| `shell/NotificationAskTest.kt` | 11-22, 96-131, 163, 184-185 | Delete the `due` test (11-22) and the pairing-page ask test (96-131). Line 163 becomes `ConsentActivity.awaitingCameraPermission`. Lines 184-185 name the pairing page's ask and `NotificationAsk.due(`, which no longer exist; drop them. Keep 25-94, 133-162 and 166-183 |
| `shell/ConsentShellTest.kt` | 11-151 | Delete the four facts (11-21) and the restricted-settings test (80-87). Move the Wi-Fi and other-transport tests (28-47) to the Allow line's copy, since `taskFor` goes. The failed Wi-Fi test (49-57) keeps `pairFailed` and drops `pairingStatus`. Lines 115-125 read `PairScanActivity.kt`; point them at `ConsentActivity.kt`, keeping the check that the flag is set before `ACTION_APPLICATION_DETAILS_SETTINGS`. Lines 145-147 move to the Allow fact's string (TS-CONSENT). Keep 23-27, 59-79 and 89-113 |
| `shell/PairCopyTest.kt` | 10-54 | Delete everything but the `expiresIn` cases (lines 47-48) |
| `shell/RulesCopyTest.kt` | 197-204 | Point at the Allow fact's string. Keep "every app but authenticator apps" and "or the default, to Off or Ask" |
| `shell/LanguagesTest.kt` | 155 | Remove "Review pairing" |
| `AppAccessStopsTest.kt` | 23-28, 51 | Drop `PairScanActivity` from the expression (line 23) and the screen loop (line 24). Line 51 names `ConsentActivity.awaitingCameraPermission` |
| `ScreenOrientationTest.kt` | 24 | Drop `"PairScanActivity"` |
| `shell/ScreenCaptureTest.kt` | 26, 50, 68 | Drop `"PairScanActivity"` and `"PairScanActivity.showing"` |
| `vault/VaultSafetyTest.kt` | 848-850, 872-873, 883 | The exact `localApproval` text loses `|| PairScanActivity.showing`. The `privateSurfaceWords` and `ownScreen` lists drop `PairScanActivity.showing` and name `ConsentActivity.awaitingCameraPermission` |
| `shell/SettingsCopyTest.kt` | 477 | Pin the new Guided setup wiring in place of `PairingPage(null, pairFailed, scan, status, toOverview)`. Update the comment at 473 |
| `shell/VaultTabSourceTest.kt` | 84 | It pins `ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)`. Update it with the new call |
| `shell/OneScreenTest.kt` | after 67 | Add the Small exports as `fitSize` vectors (.923 at 312 dp, .741 at 404.9 dp), in the style of lines 41-53 |
| `shell/OverviewCopyTest.kt` (or `OnboardingFlowTest.kt`) | after 45 | `Dates.monthDay` reads "Feb 19" in English, with an explicit zone |

---

## Shared Patterns

### Pure logic in its own file; Compose only reads it
**Source:** `shell/BrandFold.kt` (pure) with `shell/BrandFoldSplash.kt` (runs the clock); `shell/ShellScreen.kt` with `ConsentActivity.Shell()`.
**Apply to:** `OnboardingFlow.kt` and `OnboardingCamera.kt` (pure, JVM-tested) against `OnboardingScreen.kt` and `OnboardingSteps.kt` (Compose).
```kotlin
// BrandFoldSplash.kt line 90: only the layer reads the clock, so a frame redraws without recomposing.
            .graphicsLayer { alpha = BrandFold.layerAlpha(elapsed, reduced, fadeFrom) }
```

### Reduced motion
**Source:**
- `BrandFold.reducedMotion` (`BrandFold.kt` lines 214-215), read with `ValueAnimator.areAnimatorsEnabled()` (`BrandFoldSplash.kt` line 55).
- Infinite transitions are gated, with the CSS base value when off (`CardScanScreen.kt` lines 400-405):
```kotlin
/** A line that goes down and up the card frame while the camera looks. It rests at the top when animations are off. */
@Composable
private fun Sweep(guide: Rect) {
    val moves = remember { ValueAnimator.areAnimatorsEnabled() }
    val at = if (moves) rememberInfiniteTransition(label = "sweep").animateFloat(0f, 1f,
        infiniteRepeatable(tween(1600, easing = CubicBezierEasing(.42f, 0f, .58f, 1f)), RepeatMode.Reverse), label = "sweep").value else 0f
```
**Apply to:**
- the engine's `calm`;
- every loop: glow drift, beam, wire, switch pulse, spinner, name roll, glitch, recoil, accept, and the camera blur-in.

The onboarding reads calm again on `ON_RESUME` (D-09). Do not `remember` it once, as `Sweep` does.

### Words through copy objects
**Source:** `Words.kt` lines 66-68 (`words(id, args)`), `OverviewCopy.kt` lines 11-34, `ConsentCopy.kt` line 61.
**Apply to:** every word in `OnboardingSteps.kt` and `OnboardingScreen.kt`, through `OnboardingCopy`. Agent-facing text, audit codes and logs stay in English and are written where they are made (`Words.kt` lines 15-16).

### Guard flags held by the activity
**Source:** the `ConsentActivity` companion, lines 359-390 (`@Volatile internal var ... private set`). The open and close rules come from `PairScanActivity.kt`:
- set before launching, and cleared in the launch's `catch`;
- cleared on focus once a result has arrived;
- cleared on destroy, unless the configuration is changing;
- saved under `requesting-camera` and `camera-permission-result`.

**Apply to:** `ConsentActivity.awaitingCameraPermission` and the five service expressions that read it.

### Reading source and design files in tests
**Source:** the `repoFile` helper (`ShellScreenTest.kt` lines 388-391, `BrandFoldParityTest.kt` lines 346-349), on the `fsb.repo.root` property (`android/app/build.gradle.kts` line 61). To cut one function out, use `substringAfter(...).substringBefore("\n    }\n")` (`ShellScreenTest.kt` line 323).
```kotlin
    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
```
**Apply to:** `OnboardingParityTest`, `OnboardingFramesTest`, `OnboardingWiringTest`, and every rewritten pin.

### RenderEffect behind the API 31 gate, cached
**Source:** `indicator/PillPainter.kt`:
- line 160, the cache: `HashMap<Int, RenderEffect>`;
- lines 810 and 817-824, the `Build.VERSION.SDK_INT >= Build.VERSION_CODES.S` gate and the quarter-pixel key;
- lines 124-131, CSS box-shadows as `BlurMaskFilter(px(CssMotion.skiaRadius(CssMotion.shadowSigma(b))))`.

**Apply to:** each plane item's blur and saturation, the `.go` glow, the `.bar.ask` lift, the halo and the badge ring.

### Right to left
**Source:** `ProductUi.kt` lines 85-88 (`LeftToRight`) and 312-315 (`autoMirror()`); `OneScreen.kt` lines 231-232 (`place`, not `placeRelative`, for a scaled layer).
**Apply to:** agent names and monograms, the Back arrow, and the fit layer.

### Opening Android's pages
**Source:** `SettingsTab.kt` lines 558-562 (`openPage`, with a toast when the page is missing) for pages with no guard; `PairScanActivity.kt` lines 136-144 for App info opened under the camera flag.
**Apply to:** Access's Open settings and App info, and the Pair step's Open settings when the camera is refused for good.

---

## Pins that must move with the code (same plan)

1. **The guard move:**
   - `ConsentActivity`'s camera flag and launcher.
   - `PhoneAccessibilityService`: the import at line 108, and lines 755-757, 764-765, 1553-1555, 1571-1574 and 1581-1584.
   - Deleting `PairScanActivity.kt` and its manifest entry.
   - Tests: `NotificationAskTest` line 163, `AppAccessStopsTest` lines 23-24 and 51, `VaultSafetyTest` lines 850 and 872-873 and 883, `ScreenCaptureTest` lines 26, 50 and 68, `ScreenOrientationTest` line 24, `ConsentShellTest` lines 115-125, and `PairCopyTest`.
2. **The routing:**
   - `ShellScreen.kt`, `ConsentActivity.Shell()`, `ControlPanel.kt`, `OverviewTab.kt` and `HandsetState.kt`.
   - Tests: `ShellScreenTest`, `HandsetStateTest`, `VaultTabSourceTest` line 84, `SettingsCopyTest` line 477, and `NotificationAskTest` lines 96-131.
3. **The strings:**
   - `ConsentCopy.kt`, `ShellCopy.kt` and all 14 `strings.xml` files.
   - Tests: `LanguagesTest` line 155, `PairCopyTest`, `ConsentShellTest`, and `RulesCopyTest` lines 197-204.
   - `LanguagesTest` line 54 fails when one folder keeps a key that English dropped.
4. **Untouched but binding:**
   - `BrandFoldParityTest` lines 321-335: the splash expressions in `ConsentActivity.kt`, `underSplash()`'s chain, and exactly two `showing =` lines.
   - `ShellScreenTest` lines 198-200: the `Wordmark()` body.
   - `PhoneDesignTest` lines 44-55: `VersionLine`, and no `"\u25BD` in `shell/`.
   - `ScreenCaptureTest` lines 36-39: `FLAG_SECURE` only in `VaultTab.kt`.
   - `NotificationAskTest` lines 40-43: no `.clear()` in `HandsetState.kt`.

---

## No Analog Found

These pieces have no precedent in this codebase. Take them from RESEARCH.md (pattern named below), and pin them in `OnboardingWiringTest`.

| Piece | Lives in | Role | Data Flow | RESEARCH.md reference |
|-------|----------|------|-----------|-----------------------|
| Haptics (`performHapticFeedback`, `CONFIRM`, `CLOCK_TICK`) | `OnboardingScreen.kt` | component | event-driven | Pattern 5 |
| `systemGestureExclusion` on the rail | `OnboardingScreen.kt` | component | event-driven | Pattern 5 |
| `onPreviewKeyEvent` (only `onKeyEvent` exists, at `SessionsTab.kt` line 165) | `OnboardingScreen.kt` | component | event-driven | Pattern 5 |
| Sibling planes with `Modifier.zIndex`, and pointer input only on the current plane | `OnboardingScreen.kt` | component | event-driven | Pattern 4 |
| `rememberSaveableStateHolder().SaveableStateProvider("panel")` | `ConsentActivity.kt` | controller | - | Pattern 9 |
| `semantics { paneTitle = ... }` | `OnboardingScreen.kt` | component | - | Pattern 4 |
| `onGloballyPositioned` to capture geometry before the item's layer | `OnboardingScreen.kt` | component | - | Pattern 2 |
| Compose `graphicsLayer { renderEffect }` with `asComposeRenderEffect()` and a saturation matrix (only the platform `RenderEffect` exists, in `PillPainter.kt`) | `OnboardingScreen.kt` | component | transform | Pattern 3 |
| `graphicsLayer.outsets` for shadows mid-flight | `OnboardingScreen.kt` | component | - | Pattern 3, Pitfall 2 |
| `compositingStrategy = Offscreen` with a `DstIn` gradient mask (`.vast`) | `OnboardingSteps.kt` | component | - | Pattern 12 |
| `PreviewView.previewStreamState` observed, and `getBitmap()` as a freeze frame | `OnboardingScanner.kt` | component | streaming | Pattern 7, Pitfall 5 |
| A text span's gradient sized to the span from `TextLayoutResult` (`cssAngleBrush` sizes to the whole box) | `OnboardingSteps.kt` | component | - | Pattern 12 |

## Do Not Copy

- `CardScanScreen.kt`:
  - `rememberLauncherForActivityResult` (line 151): the camera launcher lives in `ConsentActivity`, under its guard flag.
  - `BoxWithConstraints` (lines 171, 180): a fitted plane cannot answer intrinsics with it.
  - The `VaultLock` picker hold.
- `PairScanActivity.kt`'s `RESULT_QR` Intent extra (lines 219 and 243): the token stays in a ViewModel. It never goes into an Intent, a `Bundle` or `rememberSaveable`.
- `remember { ValueAnimator.areAnimatorsEnabled() }` read once (`Sweep`, `BrandFoldSplash`): the onboarding reads it again on resume.
- The design's 250 ms click swallow after a drag: Compose's slop and consumption already keep a drag from clicking.
- `placeRelative` for a scaled layer: use `place`, as `OneScreen.kt` line 232 does.
- `ConsentCopy.taskFor` as a function: copy its LAN rule, not the call, because its strings are deleted.

## Metadata

**Analog search scope:**
- Main code under `android/app/src/main/java/com/fullselfbrowsing/phone/`: `shell/`, `indicator/`, `bridge/`, and `PhoneAccessibilityService.kt`.
- Tests under `android/app/src/test/java/com/fullselfbrowsing/phone/`: `shell/`, `indicator/`, `vault/`, `safety/`, and the root.
- Resources under `android/app/src/main/res/`: `drawable/`, `font/` and `values/`.
- `android/app/src/main/AndroidManifest.xml` and `android/app/build.gradle.kts`.
- `design/fsb/onboarding/`: `Main.html`, `LiveLight.html`, the frame pages, `README.md` and `screens.csv`.
- `design/fsb/PROVENANCE.md`, `android/DEVICE-GAP.md` and `.planning/REQUIREMENTS.md`.

**Files scanned:** 60 read or excerpted. The test and main trees were grepped for every removed name, for `repoFile`, and for each Compose API above. Every excerpt and line number was checked against the files at `00635bb` before this map was written.

**Pattern extraction date:** 2026-12-22
