---
phase: 261216-302-play-the-showcase-brand-fold-as-a-2-5-s-
verified: 2026-12-16T09:29:34Z
status: human_needed
score: 6/7 must-have truths verified (truth 3 uncertain on one edge); artifacts 6/6; key links 4/4
overrides_applied: 0
human_verification:
  - test: "Screen-record a launcher cold start on the phone (plan Verification step 4). Set t = 0 at the splash's first frame, and compare the frames at 0, 0.25, 1.2, 1.5, 1.86, 2.25 and 2.5 s with the showcase fold."
    expected: "The name fades in on the product background. The space in 'Full Self' has width, and 'Self' is in the 135 degree orange gradient. The F scan line, the S ink sweep with its small settle overshoot, and the B trace then fill all run. The mark lands centred and holds. The splash fades out over the already-drawn screen by 2.5 s."
    why_human: "The painter draws with android.graphics. Under JVM unit tests Paint.measureText returns 0, so glyph placement, clips, blur and the gradient can only be judged on a screen."
  - test: "On Android 12 or later, cold-start from the launcher in each appearance: System day, System night, a Light override on a dark system, and a Dark override on a light system. Launch once after setting an override so the system stores the splash theme. Include the owner's Samsung (One UI). Also do a light-mode cold start on an API 31 to 34 emulator (review WR-01)."
    expected: "The system splash is the plain product background (#FFFDFB or #000000) with no icon, and the status-bar icon colour matches. Nothing changes visibly when the first frame replaces it."
    why_human: "The seam between the system starting window and the first Compose frame, and whether One UI honours a transparent windowSplashScreenAnimatedIcon, show only on a device."
  - test: "Launch-gate edge. Start with no FSB task in Recents and an agent bound. Tap the 'Agent bound' notification body ('Open controls'), press Home, then tap the FSB launcher icon. Run `adb shell dumpsys activity activities | grep -c ConsentActivity` before and after the icon tap."
    expected: "Truth 3: the live task comes forward with no splash and no second ConsentActivity."
    why_human: "Suspected failure, not confirmed. The task's root intent here has no action, and the launcher's is MAIN + LAUNCHER. AOSP's ActivityStarter starts a new instance on top when a task's root intent does not filter-match. That instance passes playsSplash (no saved state), and the gate has no isTaskRoot() check. Platform and launcher behaviour cannot be confirmed without a device, and this verification did not touch the phone."
  - test: "Optional runtime confirmation of rules that are verified only in code: animator duration scale off; TalkBack on; taps on the splash while unbound; one tap while bound."
    expected: "Animations off: the name, the mark at 1.2 s with no in-between frames, then a cut at 2.5 s. TalkBack on: no splash. Unbound taps: nothing happens, and the splash runs the full 2.5 s. Bound tap: the splash fades out within 250 ms, and the tap neither pauses the agent nor presses anything underneath."
    why_human: "The pure decisions are unit-tested and the Compose wiring is pinned as source text. Nothing exercises the pointer loop, the z-order or the reduced-motion timeouts at runtime, and the plan's phone check injects no taps."
  - test: "After the phone check runs, or is logged as not run, add the splash's device gaps to android/DEVICE-GAP.md (plan Task 4)."
    expected: "Entries for: an API 31 to 34 light cold start, the API 30 starting window, the first launch after this update with a stored Light or Dark override, reduced motion, the TalkBack gate, the Light and Dark override persisting across launches, the icon-less splash on Samsung, and the launch-gate edge above."
    why_human: "Bookkeeping sequenced after the phone check. The review's 'Fixes applied' table says the WR-01 and IN-06 checks 'are logged as device gaps', but no tracked file has them yet."
---

# Quick Task 261216-302: Brand fold launch splash, verification report

**Goal:** The FSB Android app plays the showcase site's brand fold ("Full Self-Browsing" folding into the FSB mark) as a 2.5 s launch splash.
**Contract:** the PLAN frontmatter `must_haves` (7 truths, 6 artifacts, 4 key links).
**Tree verified:** `/tmp/fsb-261216-302`, branch `quick-261216-302`, HEAD `1e4e69d`, rebased onto `cd4c5c8`. The task's commits are `a14658b..1e4e69d` (9 commits).
**Verified:** 2026-12-16T09:29:34Z
**Status:** human_needed
**Re-verification:** No. This is the initial verification.

## Goal Achievement

### Observable Truths

| # | Truth (abridged) | Status | Evidence |
|---|---|---|---|
| 1 | A launcher open plays a 2.5 s splash: the name fades in, holds, folds on the showcase timings, the mark holds, and the splash fades out over the already-composed screen | VERIFIED (code); the on-screen look is device item 1 | `BrandFold.kt:25-29` gives beats of 250 / 1200 / 2250 / 2500 ms. `frame()` uses an `ease` fade-in (`:199`), and `layerAlpha()` an `ease` fade-out from 2250 (`:221-228`). `ConsentActivity.kt:79-82` composes `Shell()` under `BrandFoldSplash`, so the screen is already composed under the fade. The fold is 660 ms (`FOLD_MS`, test `thePhasesMake...`). Test beats: name 0 at 0 and 1 at 250, held at 1199, mark held at 1860, layer 1 at 2250 and 0 at 2500. |
| 2 | Every fold track equals the showcase SCSS at 1a9abc52, the S overshoot included, and a unit test fails on drift | VERIFIED | My own parser, separate from the test's, matched the 19 SCSS fold entries to the 19 `TRACKS` rows (duration, delay and curve, with `cubic-bezier(0.2, 1.5, 0.4, 1)`). The 5 vendored files have the same blob SHAs as `1a9abc52` in the local upstream clone. In mutation runs against the compiled `BrandFoldParityTest` on a scratch copy, the test failed on a tail delay of 28 to 29 ms, the S curve's 1.5 to 1.4, an added fold transition, and a stagger of 22 to 23 ms. It passed on an unfold-only change, which is correct. |
| 3 | The splash plays only for a fresh MAIN + LAUNCHER start: not on rotation, process-death restore, the notification's Open controls, a live task brought forward, or with touch exploration on | UNCERTAIN (one edge): device item 3 | Each listed case is handled. `playsSplash` (`BrandFold.kt:338-339`) needs `!restored`, `!touchExploration`, MAIN and LAUNCHER. It is called with `savedInstanceState != null` and `isTouchExplorationEnabled == true` (`ConsentActivity.kt:68-69`). The notification intent has no action (`AgentNotifier.kt:62-64`), and the manifest sets no `configChanges`, so rotation recreates with saved state. 6 gate cases pass in `onlyAFreshLaunchFromTheHomeScreenPlaysTheSplash`. **Edge:** a live task whose root intent is not the launcher's may get a second ConsentActivity on top when the launcher icon is tapped. That instance passes the gate, and no `isTaskRoot()` check stops it. See Gaps Summary. |
| 4 | Taps are swallowed for the full 2.5 s; while bound the first tap starts the 250 ms fade at once; a later tap, or one after 2250 ms, never brings the splash back or runs it past 2.5 s | VERIFIED | `BrandFoldSplash.kt:82-90`: the full-screen top sibling consumes every change and has no click semantics. `onPointer()` counts only `Press` (`BrandFold.kt:211-212`), and `tap()` takes only the first one while bound (`:207-208`). `layerAlpha` is the min of the planned fade and the tap fade (`:221-226`). `endsAt` is capped at `TOTAL_MS` (`:231-235`), and the frame loop stops at `endsAt` (`BrandFoldSplash.kt:71`). Tests: `onlyTheFirstTapWhileBoundStartsTheFade`, `aBoundTapFadesTheSplashOutOverAQuarterSecond`, `aLateTapNeverBringsTheSplashBackOrRunsItLong`, `onlyAPressIsATap`. A touch on FSB's own screen while `ConsentActivity.showing` is true does not trip the pause latch (`PhoneAccessibilityService.kt:459-464`). |
| 5 | Reduced motion: the name, then the mark at 1200 ms with no in-between frames and no fades, cut at 2500 ms | VERIFIED | `reduced = reducedMotion(areAnimatorsEnabled())`, read once (`BrandFoldSplash.kt:45`). The reduced path waits 1200 ms, sets `elapsed = 1200`, waits 1300 ms, then calls `done()`; a bound tap ends it at once (`:59-64`). `Track.progress` steps 0 to 1 at fold start (`BrandFold.kt:113`). `name = 1` (`:199`), and `layerAlpha` gives 1 or 0 (`:222`). The test `reducedMotionSwapsTheNameForTheMarkAtOnceAndCuts` checks every ms from 0 to 2600: only 0 or 1 values, no scan line, a swap at 1200 and a cut at 2500. |
| 6 | On Android 12+ the system splash is a plain product-background screen with no icon, in the app's chosen appearance, so the hand-off is invisible | VERIFIED (code); the seam is device item 2 | All three `values-v31` styles set `windowSplashScreenBackground` (`fsb_launch_background` / `_light` / `_dark`) and `windowSplashScreenAnimatedIcon=@android:color/transparent`. aapt2 on the built APK shows `0x0101062c` / `0x0101062d=@0x0106000d` for all three, and ConsentActivity has `android:theme=@0x7f0f0111` (Theme.Fsb.Launch). `LaunchTheme()` maps Light, Dark and System to `Theme_Fsb_Launch_Light`, `_Dark` and `ID_NULL` (`ConsentActivity.kt:98-109`), the same mapping as `FsbProductTheme` (`ProductUi.kt:26-30`). The only appearance values are "System", "Dark" and "Light" (`ControlPanel.kt:105`). `setOnExitAnimationListener { it.remove() }` (`:67`). The first frame is the plain background, because the name alpha is 0 at t = 0. |
| 7 | Product palette only (#ff6b35 / #ff8c42 on the theme background and ink); #ff8c00 not used | VERIFIED | The painter's colours are `FsbTokens.productAccent` and `productTint` (`BrandFoldPainter.kt:29-30`), `colors.background` and `colors.onBackground` (`BrandFoldSplash.kt:46-47`), and the glow at `GLOW_FAR_ALPHA` 0.4. The splash sources have no other hex literal. No added line in the task diff contains `ff8c00` or `overlayAccent`, apart from the test that forbids them. The gradient and glow values are parsed from `design/fsb/tokens/product-surface.css` in `theGlowAndTheGradientAreTheProductTokens`. |
| - | `ConsentActivity.showing` untouched (orchestrator check, plan key link 1) | VERIFIED | The diff adds no assignment. `showing` is still set only in `onStart`/`onStop` (`ConsentActivity.kt:211-219`), and the companion is unchanged (`:240-243`). The splash's own flag is `splashing` (`:77`). The parity test pins exactly two assignments (`BrandFoldParityTest.kt:333-334`). |

**Score:** 6/7 truths verified, and truth 3 is uncertain on one edge. Truths 1 and 6 are verified in code, and their visual parts are left to the device as instructed.

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `android/.../shell/BrandFold.kt` | Pure model: TRACKS, frame(), tap(), layout() in em, B_PATH, WORDS, playsSplash() | VERIFIED | 344 lines, no Android imports. All named members are present. It is used by the splash, the painter and both tests. |
| `android/.../shell/BrandFoldPainter.kt` | android.graphics renderer of one frame | VERIFIED (wired; device for look) | 310 lines. Built in `BrandFoldSplash.kt:48` and called at `:95`. There is no JVM behaviour test (expected for rendering). |
| `android/.../shell/BrandFoldSplash.kt` | Compose splash: clock, touch rule, semantics, canvas | VERIFIED | 98 lines. Called from `ConsentActivity.kt:81` under the gate. |
| `android/app/src/main/res/values-v31/themes.xml` | Blank system splash in the product background, Light/Dark variants | VERIFIED | It is in the APK (aapt2). Selected through the manifest and `setSplashScreenTheme`. |
| `design/fsb/showcase/brand-fold.component.scss` | Vendored source of truth | VERIFIED | Blob `5820d604` equals upstream `1a9abc52:showcase/angular/src/app/layout/brand-fold/brand-fold.component.scss`. |
| `android/.../test/.../BrandFoldParityTest.kt` | Parity of TRACKS with the SCSS, B path, colours, manifest, themes | VERIFIED | 17 tests pass, and the mutation runs show it catches drift. |

`gsd-sdk query verify.artifacts`: 6/6 passed.

### Key Link Verification

`gsd-sdk query verify.key-links` reports 0/4 with "Source file not found" because the plan's `from` fields are symbol names, not paths. I traced each link by hand.

| From | To | Via | Status | Details |
|---|---|---|---|---|
| `ConsentActivity.onCreate` | `BrandFoldSplash` | playsSplash gate + remember'd `splashing` over `Shell()` | WIRED | `ConsentActivity.kt:68-69` gate, `:77` flag, `:80` Shell under `underSplash()`, `:81` splash on top with `{ splashing = false }`. |
| `BrandFold.TRACKS` | `brand-fold.component.scss` | `BrandFoldParityTest` | WIRED | `BrandFoldParityTest.kt:20` reads the SCSS. `:111-120` compare each track, and `:132` checks the count. Mutations fail it. |
| `BrandFoldSplash` (via BrandFold and BrandFoldPainter) | `indicator/CssMotion.kt` | CubicBezier, EASE, lerp, Keyframes, skiaRadius, shadowSigma | WIRED | `BrandFold.kt:3-5` imports, `:98` `Timing` wraps `CubicBezier`, `:161` `Keyframes`, `:181,285` `CssMotion.lerp`. `BrandFoldPainter.kt:190-191` `shadowSigma`, `:241` `skiaRadius`. There is no second bezier solver. Note: `EASE` is BrandFold's own `Timing(.25, .1, .25, 1)` on the shared solver, not `CssMotion.EASE`, so the parity test can read its control points. |
| `ConsentActivity` | `res/values-v31/themes.xml` | `setSplashScreenTheme(Light/Dark or ID_NULL)` keyed on `appearance().theme` | WIRED | `ConsentActivity.kt:72` calls `LaunchTheme()`, and `:101-107` keys it on the theme. Swapping Light and Dark in v31 fails `androidTwelveShowsABlankSplashInEachLaunchTheme`. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|---|---|---|---|---|
| `BrandFoldSplash` canvas and layer | `elapsed`, `fadeFrom` | `withFrameNanos` loop (`:66-72`), reduced-motion timeouts (`:59-64`), pointer loop (`:87`) | Yes. Frame time from the first frame, and tap times. | FLOWING |
| `BrandFoldSplash` | `bound` | `HandsetState.bound.collectAsState()` (`ConsentActivity.kt:78`), then `rememberUpdatedState` (`:51`) | Yes. Live binding state. | FLOWING |
| `BrandFoldPainter` | glyph metrics | `measureText` and `fontMetrics` on the system sans 800 and the bundled Poppins 100/900 (`res/font/` present) | Yes, on a device. 0 under JVM tests. | FLOWING (device) |
| Splash colours | `background`, `ink`, accent and tint | `FsbProductTheme` scheme and `FsbTokens` | Yes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| BrandFold tests run fresh | `gradlew :app:testDebugUnitTest --tests '*BrandFold*' --rerun` | BrandFoldTest 25/25, BrandFoldParityTest 17/17, 0 failures, 0 skipped | PASS |
| Full unit suite | `gradlew :app:testDebugUnitTest --rerun` | 434 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`, not touched by this task) | PASS |
| Timing parity, independent parser | Node script over SCSS and `BrandFold.kt` | 19/19 match, the S overshoot included | PASS |
| Parity test catches drift | Compiled test vs scratch copy with mutated inputs (6 runs) | Fails on delay, curve, added transition, stagger, and the v31 Light/Dark swap; passes on an unfold-only change | PASS |
| Vendored files byte-identical | `git hash-object` vs `git rev-parse 1a9abc52:<path>` in the local upstream clone | 5/5 identical | PASS |
| Overshoot shape | Independent cubic-bezier solve | S scale peaks at 1.00800, about 1589 ms, inside 1486-1717 | PASS |
| Shipped APK carries the launch theme | `aapt2 dump xmltree` and `dump resources` on `app-debug.apk` (no source newer than the APK) | ConsentActivity theme is Theme.Fsb.Launch; 3 v31 styles have both splash attributes | PASS |
| Lint | `lint-results-debug.xml` (newer than every source) | 28 warnings, none in BrandFold*, ConsentActivity, the manifest or the launch resources | PASS |
| Repo boundary | `node scripts/check-repo-boundary.mjs` | exit 0; worktree unchanged | PASS |
| On-screen fold and hand-off | Phone screen recording | Not run (phone in use; device must not be touched) | SKIP (human items 1-2) |

### Probe Execution

Not applicable. The plan declares no probes, there are no `scripts/*/tests/probe-*.sh`, and this is an app feature, not a migration or tooling task.

### Requirements Coverage

Not applicable. This quick task declares no requirement IDs, and the PLAN `must_haves` are the contract.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| (all task-modified files) | - | TBD / FIXME / XXX / TODO / HACK | none found | - |
| `BrandFoldPainter.kt` | 242 | `return null` in `blur()` | Info | Intended: a radius that rounds to 0 means no blur, and `BlurMaskFilter(0)` throws. |
| `BrandFoldParityTest.kt` | 308-335 | Source-text pins of the Compose wiring | Info | Whole-expression matches catch inverted inputs, but not runtime z-order, hit testing or the loop's exit. Device item 4 covers the runtime check. |
| `ConsentActivity.kt` | 68-69 | Gate has no `isTaskRoot()` check | Warning | See the launch-gate edge below. |

### Human Verification Required

#### 1. The fold's on-screen look (truth 1)
**Test:** Screen-record a launcher cold start, and save frames at 0, 0.25, 1.2, 1.5, 1.86, 2.25 and 2.5 s from the splash's first frame.
**Expected:** The fold matches the showcase. The space in "Full Self" has width, "Self" is in the gradient, the scan line, the ink sweep with its small overshoot, and the B trace and fill all run, the mark is centred, and the splash fades out over the screen.
**Why human:** Rendering cannot be measured on the JVM.

#### 2. The seamless Android 12+ hand-off (truth 6)
**Test:** Cold-start in System day, System night, a Light override on a dark system, and a Dark override on a light system, after one launch to store the theme. Include the Samsung, and an API 31 to 34 emulator in light mode.
**Expected:** A plain product background with no icon and matching bar icons, and no visible change at the first frame.
**Why human:** The starting-window hand-off and OEM icon handling show only on a device.

#### 3. The launch-gate edge (truth 3)
**Test:** With no FSB task and an agent bound, open the app through the notification body ("Open controls"), press Home, then tap the launcher icon. Count ConsentActivity instances with `adb shell dumpsys activity activities`.
**Expected:** No splash and no second instance.
**Why human:** This is unconfirmed platform behaviour. A device is needed.

#### 4. Runtime confirmation of rules verified only in code (truths 3-5, optional)
**Test:** Animator scale off; TalkBack on; unbound taps; one bound tap.
**Expected:** As in truths 3 to 5.
**Why human:** No runtime test exercises the Compose pointer loop or the timeouts, and the plan's phone check injects no taps.

#### 5. Log the splash's device gaps (plan Task 4)
**Test:** After the phone check, add the splash entries to `android/DEVICE-GAP.md`.
**Expected:** The entries listed in the frontmatter.
**Why human:** This is sequenced after the phone check. The review's fixes table already describes these as logged, but no tracked file has them.

### Gaps Summary

No must-have truth FAILED, and every artifact and key link is present, substantive and wired. The timing contract in particular is solid. My own parser confirmed it, the vendored source is byte-identical upstream, and the parity test is shown to fail on drift.

**One gate edge is unconfirmed (truth 3, WARNING).** ConsentActivity uses the standard launch mode, and the gate only checks MAIN + LAUNCHER, no saved state, and touch exploration. When a live task's root intent is not the launcher's, AOSP's ActivityStarter starts a new instance of the root activity on top instead of only bringing the task forward. This happens when the task was first opened from the notification's "Open controls" (no action), from the agent's `launch` of FSB itself (`getLaunchIntentForPackage` sets a package), or from an installer's Open button. The launcher's intent does not filter-match such a root intent. The new instance has no saved state, so the splash plays on what the user sees as a live task brought forward.

If a device confirms this, adding `isTaskRoot` to the gate is a one-line fix. A related problem is pre-existing and outside this task. In that stacked state the lower instance's `onStop` runs after the new instance's `onStart`, which leaves `ConsentActivity.showing` false while the FSB screen is visible. That weakens the review's point that an injected gesture cannot count as the bound first tap. The owner should decide whether to track it separately.

**Platform limits, not gaps (Info).** Two cases still show a starting window in the wrong appearance: the first launch after this update for a user who already stored a Light or Dark override (nothing has called `setSplashScreenTheme` yet), and API 30, which has no SplashScreen API. Truth 6 is scoped to Android 12+, and both cases belong in DEVICE-GAP.md.

---

_Verified: 2026-12-16T09:29:34Z_
_Verifier: Claude (gsd-verifier)_

## After verification (orchestrator, 2026-12-16)

- **Truth 3, the launch-gate edge.** Fixed in `c675726`: `playsSplash` also needs `isTaskRoot`, which ConsentActivity passes. `onlyAFreshLaunchFromTheHomeScreenPlaysTheSplash` holds the stacked case, and `onlyAFreshLaunchPlaysTheSplashAndTheScreenUnderItStaysShut` pins the call. Not run on a device.
- **Items 1 and 2.** Run once on the owner's S24 Ultra, in system dark mode only.
  - The system splash was plain black with no icon.
  - The fold matched the site, and the timing held to 2.5 s.
  - The launch transition hid the fade-in's first 75 ms.

  The SUMMARY's device check has the details.
- **Items 3 and 4, and the API 30 and first-launch limits.** Logged in `android/DEVICE-GAP.md`.
- **Item 5.** Done: `android/DEVICE-GAP.md` has the splash entry.
- **The `ConsentActivity.showing` race in the stacked state.** It predates this task and is left for the owner.
- **The full run after the fix and the rebase onto `d0b424a`:**
  - 434 tests, 0 failures, 1 skipped;
  - lint, 28 warnings;
  - `check-repo-boundary`, exit 0.
