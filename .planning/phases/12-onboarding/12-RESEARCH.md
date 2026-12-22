# Phase 12: Onboarding - Research

**Researched:** 2026-12-22
**Domain:** Jetpack Compose port of a CSS-3D, JavaScript-driven onboarding (flight engine, gestures, shrink to fit); CameraX and ML Kit inside a transformed Compose screen; shell routing and the accessibility service's guards
**Confidence:** HIGH on the codebase, the design's formulas and the routing. MEDIUM on three rendering details that need an emulator check: blur under scale, a TextureView under RenderEffect, and the gradient word.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### The owner's answers (2026-12-22)
- **D-01 Re-pairing reuses the onboarding.** Overview's Pair (and the unpaired Overview's scan button) and the Stopped screen's Pair again open the onboarding at Pair, or at Access when FSB is off in Accessibility. Help > Guided setup opens it at Welcome. `PairScanActivity` and the Review page are deleted, so the app has one pairing look.
- **D-02 Shown until done or skipped.** The app opens on the onboarding on every launch until the person reaches Done (paired) or taps Skip setup for now. After that it opens on Overview, paired or not, and an Unpair lands on Overview, not on the onboarding. A phone that already has a binding never sees it.
- **D-03 Explore FSB** on Done shows the design's "FSB opened" state (the button becomes "FSB is running", the big wordmark and its halo light up over 1.4 s), then moves on to Overview.
- **D-04 The work runs as this GSD phase**, with a deep code review and its fixes, and the verifier.

#### Fidelity
- **D-05 1:1 with the HTML.** Every size, colour, radius, shadow, gap, word, icon and timing comes from `design/fsb/onboarding/html/`. One CSS px is one dp; font sizes are sp. Each state in `screens.csv` has its own page, and its PNG is the picture to match.
- **D-06 Fonts.** The design's Roboto is the system sans and its Droid Sans Mono is `FontFamily.Monospace`, as everywhere else in the app (CLAUDE.md); nothing new is bundled. Poppins 100 and 900 draw the wordmark (`R.font.poppins_100`, `R.font.poppins_900`, `wordmarkFonts()`), and the B is `ic_agent`, the same path as the design's.
- **D-07 Palette.** The onboarding uses the design's own two variable sets (`.ob` in `Main.html` and `LiveLight.html`): dark `#000000` / `#f1f5f9`, light `#ffffff` / `#0f172a` with hot `#c04418`, not the app's `#fffdfb` light. It follows the app's appearance (System, Light, Dark) as every screen does.
- **D-08 Motion 1:1.** `camera()` is ported with its constants and curves: perspective 1200, BASE .12, forward 594 ms, back 522 ms, +109 ms for each extra hop (up to 3), spread 188 ms; a soft flight (after a drag) 406 ms, spread 80, `out` ease; the `inOut` cubic otherwise; the door (the pressed button, or the element marked `data-door="always"`: the finder on Pair, the flow on Allow) flies further and fades between -.25 and -.75; the vanishing point follows at .265 per 16.67 ms frame; a held drag follows at BASE / (1 + .9 k); the cue lifts and warms, and the bloom grows, with sin(pi |p|) of the plane's lead element. The finder's recoil, the pairing's accept and the name glitch are copied too: the app's no-bounce rule does not cover the onboarding (CLAUDE.md, Phase 12 line).
- **D-09 Reduced motion** (`ValueAnimator.areAnimatorsEnabled()` false, as `BrandFold.reducedMotion` reads it): the flights become fades (opacity 1 - 1.6 |d|, no z), and the looping and decorative animations stop: glow drift, beam, wire, switch pulse, spinner, name roll, glitch, recoil, accept, camera blur-in.
- **D-10 No scrolling.** Each step is laid out at the design's metrics inside the safe-drawing insets (layer padding 68/36/74/24 dp, `mid` 68/36/74/36, `end` 68/36/116/36; the column's height is what is left) and drawn smaller when it does not fit: laid out wider and scaled from its top left, exactly as the 360 x 640 exports are (Welcome .923 at 312 dp wide, Allow .741 at 404.9 dp). Use `fitSize()` from `OneScreen.kt`. Only a step that does not fit at the smallest size `OneScreen` allows scrolls, as the Overview does.

#### Not drawn by the app
- **D-11 Android's own screens.** The design's "In Android's settings" group (the Accessibility list, FSB's switch page, the "full control" question, Restricted setting, App info) and the camera and notification permission questions are Android's; the app opens them and never draws them. The "Restricted settings allowed" toast is left out: Android never tells an app that this was allowed, so it has no honest trigger. The live pages' stand-in picture (`agent-qr-code.webp`) becomes the camera's live preview.

#### The steps
- **D-12 State machine.** `Component` is ported as plain Kotlin: steps `welcome, access, scan, allow, done` (shown as Welcome, Access, Pair, Allow, Done); `needs` (Access needs FSB on, Pair needs a code read, Allow needs the pairing done); `may`, `reach`, `go` (going to Pair resets a scan that was not read; going from Allow back to Pair resets the scan, the pair and the clock); `next` (or the nudge "Turn on FSB to continue", "Scan a code to continue", "Allow pairing to continue" for 2.2 s in the cue); `back` (from a skipped Done back to Welcome); skip (to Done, skipped). The rail's ticks: now (18 dp, orange), past (opacity .9), not reached (.4, disabled), with the spoken labels "Welcome, step 1 of 5", "Go to Access", "Back to Welcome", "Pair, not reached yet".
- **D-13 Welcome.** As drawn: the headline with its gradient word, three features, Get started (the door), Skip setup for now.
- **D-14 Access.** Open settings opens `Settings.ACTION_ACCESSIBILITY_SETTINGS`; App info in the "Switch blocked?" line opens `ACTION_APPLICATION_DETAILS_SETTINGS`. FSB counts as on when `PhoneAccessibilityService` is active or `NotificationAsk.serviceEnabled` finds it in `ENABLED_ACCESSIBILITY_SERVICES` (a service not bound yet), read again when the app resumes. On, the step shows "FSB is on", the switch on, and Continue; it does not move on by itself. The Notifications switch asks as the Settings tab's switch does (`NotificationAsk.askFromSettings`: the system question once, then the app's notification settings), and shows on when the permission is granted and notifications are enabled. The old automatic ask on the pairing page (`AskForNotificationsOnce`, `NotificationAsk.due`) goes.
- **D-15 Pair.** CameraX and ML Kit move from `PairScanActivity` into the finder: `PreviewView` in COMPATIBLE mode, so the flights can scale and fade it; 1080p analysis, QR only, the failed-frame counter and `PairingPayload.parse`. The camera runs only while Pair is the step in focus and a scan is on. States: idle (the ghost QR), live ("Looking for a code", the beam, the blur-in from 7 to 0 and scale 1.14 to 1 when the preview streams), found (corners green and tilted, "Code read", haptic, then after 900 ms the flight through the finder to Allow), bad (an invalid or expired code: the recoil, "This code doesn't work. Ask for a new one.", Scan again), fail (the camera did not start, or no frame can be read: "Could not start the camera.", Try again), off (camera refused: "Allow camera"), shut (refused for good: "Open settings" to App info). The agent bar rolls through the design's nine agents every 1.8 s while idle, with the monogram's glitch.
- **D-16 Allow.** The QR says how: purpose `LAN` with `lanHost(dial)` is Wi-Fi and its address; anything else is USB and "Computer". The countdown is the code's own expiry (`secondsRemaining`, the existing m:ss words). Allow pairing runs what `authorizePair()` does now: `beginPair` on the service, or `PendingPair` when the service is not running; then Pairing (the spinner, the live wires). A new binding (`HandsetState.bindingVersion` with `bound`) shows Paired (haptic, the accept), then after 900 ms Done. `HandsetState.pairFailed` shows the computer out of reach ("Can't find the computer", the cut core, "No answer", the three facts, Skip setup for now). The code expiring, or a token already used (`beginPair` returns before sending), shows "This code expired. Ask for a new one." and Scan a fresh code. Don't pair goes back to Pair.
- **D-17 Done.** Paired: Connection (Wi-Fi or USB), Computer (the address, or "Computer" over USB), Access (Granted), Paired until (the binding's `TokenStore.readExpiresAt`, as a short date in the app's language). Skipped: "Set up later.", Computer Not paired, Access Granted or Off. The version line is the app's `versionName`, in the design's spacing (.3em); `VersionLine` itself stays as `PhoneDesignTest` pins it.

#### Routing and guards
- **D-18 The shell's screens become Stopped, Onboarding and Panel.** An `onboarded` flag lives in the "handset" prefs; reaching Done (paired or skipped) sets it, and so does any pairing; a stored binding counts as onboarded, so an upgraded, paired phone goes straight to Overview. The Stopped screen stays as it is.
- **D-19 Back.** Back moves to the step before, as the design's back does. From the first step, Back returns to the panel when the onboarding was opened from it, and otherwise leaves the app.
- **D-20 The service's guards keep their meaning.** While the camera permission is being asked, agent requests are refused, as `PairScanActivity.awaitingCameraPermission` does now; the flag moves to `ConsentActivity`'s companion with the same open and close rules. The onboarding is FSB's own screen and not the panel, so `panelShown` stays false while it shows. `PhoneAccessibilityService` drops its `PairScanActivity` references.

#### Words, records, device
- **D-21 Languages.** Every word goes in `values/strings.xml` and the 13 other folders, and `LanguagesTest` passes. Product names stay as they are: Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, Gemini CLI, OpenCode, Cline, node, USB, Wi-Fi. What the agent receives, audit codes and logs stay English. The strings only the deleted pages used are deleted in all 14 folders.
- **D-22 Records.** The new icons are converted from the HTML's SVGs into `res/drawable/` (Font Awesome Free ones credited in their first comment, CC BY 4.0) and named in `design/fsb/PROVENANCE.md`. `android/DEVICE-GAP.md` gets a Phase 12 section. No Co-Authored-By trailer, no emoji.
- **D-23 Devices.** The plan's approval allows installing and running the debug build on the Android 15 emulator (AVD `Medium_Phone_API_35`), sized so the area inside the system bars is 384 x 832 dp at 2x, and 360 x 640 dp for the small set, to compare with the PNGs. The owner's S24 is used only when the owner says so.

### Claude's Discretion
- File split and names (suggested: `OnboardingFlow.kt`, `OnboardingCamera.kt`, `OnboardingScreen.kt`, `OnboardingSteps.kt`, `OnboardingScanner.kt`, `OnboardingCopy.kt`, all in the flat `shell` package), and how the flight engine is held in Compose (suggested: per-element depth read in a `graphicsLayer` block from a `withFrameNanos` loop, scale P / (P - z) about the vanishing point through `TransformOrigin`, `RenderEffect` blur and saturation on API 31 and later and none on API 30).
- Haptic constants, the hardware-key handling (arrows, Page Up/Down, Space), `systemGestureExclusion` on the rail, and the drag threshold in px for 7 CSS px.
- The translations' wording, including the phrase the person says to the agent ("Pair my phone's FSB"), which is translated.
- Test layout: pure functions tested against values worked out from the JS; the routing and the state machine tested as `ShellScreenTest` and `PanelHold` are now.

### Specific Ideas (verbatim from CONTEXT.md)
- Timings to copy: nudge 2.2 s; auto-advance 900 ms after a code read and after Paired; name roll every 1.8 s, letters settle by 460 ms, done at 560 ms, 34 ms ticks; glitch 560 ms in 12 steps; beam 1.8 s alternate over 200 dp; wire dash 600 ms linear; switch hint pulse 1.9 s; spinner 1 s; glow drift 16 s and a 1.6 s shift with progress; cue fill .7 s with cubic-bezier(.16,1,.3,1); vast glow 1.4 s; camera blur .7 s after .15 s and scale 1.1 s; recoil .55 s; accept .5 s; system-style fades .22 s; light-theme inactive layers to .3 over .35 s; switches and buttons .25 s.
- The opacity, blur and saturation of a plane at depth d (from `apply` in the script): ahead (d >= 0) opacity 1 - .91 d up to d = 1, then .09 - .18 (d - 1); blur min(12 d, 16); saturation 1 - .7 min(d, 1). Past (d < 0) opacity 1 + 1.55 d, blur min(-14 d, 12). The door: opacity 1 - (-d - .25) / .5, blur min(-10 d, 8). Depth z: ahead -900 d; past min(-820 d, 760); the door min(-1500 d, 1000).
- The agents in the bar, in order: Claude Code (CC), Claude Desktop (CD), Cursor (Cu), VS Code (VS), Antigravity (Ag), Codex (Cx), Gemini CLI (Ge), OpenCode (Oc), Cline (Cl).
- The drag: g = (start y - y) / (half the stage's height), held to -1..1 where a move is allowed and to -0.15..0.15 where it is not; a release past .1 moves, and a blocked forward release says the nudge.
- The rail slide: the step under the finger, as `floor((y - top) / height * 5)`, with its label beside the tick, a tap of haptics, and the move.
- Known mismatch to flag, not to change: Done (skipped) says "Tap Pair on Overview", while the unpaired Overview's button reads "Scan pairing QR" (2026-12-21 design).

### Deferred Ideas (OUT OF SCOPE)
- The README's screenshots of the pairing page go out of date; retaking them is a later task.
- The "Restricted settings allowed" toast, if Android ever offers a way to know.
- The Overview's unpaired wording against Done's "Tap Pair on Overview", for the owner to decide.
</user_constraints>

## Project Constraints (from CLAUDE.md)

These directives carry the same weight as the locked decisions [VERIFIED: CLAUDE.md in the repo root and the user's global CLAUDE.md]:

- **Design source.** The onboarding follows `design/fsb/onboarding/` (the Phase 12 line in CLAUDE.md):
  - its own light palette (`#ffffff` / `#0f172a`, hot `#c04418`);
  - motion copied 1:1 (the flights, the finder's recoil, the pairing's accept, the name glitch);
  - the no-bounce rule covers the app's other screens only;
  - no step scrolls; each shrinks to fit;
  - where it and `design/fsb/phone/` differ, it wins.
- **Tokens and theme.** Compose Material3 is allowed as click and layout behaviour only, and `dynamicColor` stays false. Colours, type, shape and elevation come from tokens; for the onboarding, those are the `.ob` variable sets. No Material You theme.
- **Fonts.**
  - The system sans for body text, `FontFamily.Monospace` for technical text.
  - Poppins 100 and 900 for the wordmark only; both are already vendored.
  - No Space Mono, no Google Fonts and no Font Awesome font. Icons are vector drawables.
- **Words.**
  - Every word the app shows is in `values/strings.xml` and 13 more languages; `LanguagesTest` fails when one is missing.
  - What the agent receives, audit codes and logs stay in English.
  - Sentence case.
  - No emoji anywhere: code, logs, docs, commits.
- **Stack pins.**
  - Kotlin 2.2.10, AGP 9.5.3, Gradle 9.6.0, JDK 17.
  - Compose BOM 2026.11.01, which resolves Compose UI, foundation and animation to 1.13.0 [VERIFIED: ~/.gradle cache].
  - CameraX 1.7.0 and the bundled ML Kit barcode 17.3.0. Never `play-services-mlkit-barcode-scanning`.
  - No new packages in this phase.
- **Policy.** Sideload and ADB only: no `isAccessibilityTool`, no `QUERY_ALL_PACKAGES`. `android/check-forbidden.mjs` runs before `testDebugUnitTest` and fails the build on those needles [VERIFIED: android/app/build.gradle.kts lines 64-72].
- **Secrets.** Raw secrets never cross the WebSocket bridge; the model sees ids and masked metadata only. For this phase, the pairing token is never logged, shown, or put in a saved-state Bundle.
- **Tests and review.** Tests are written beside the code, in JUnit 4, with no TDD gate; Nyquist and the verifier check them. A deep code review follows the phase, with its fixes applied.
- **Device checks.**
  - Log and continue when a Pixel, a Samsung, or a logged-in third-party app is needed and not available.
  - Use the owner's S24 only when the owner says so (D-23 and the auto-memory note).
  - Never start a screenrecord or a launch on its own while the owner uses the phone.
- **Commits.** Planning docs are committed, with no Co-Authored-By trailer, ever. Planning commits are the orchestrator's, not this researcher's.
- **Workflow.**
  - No repo edits outside a GSD workflow.
  - Parallel chats share one workspace: before touching the tree or installing on a device, check for another chat's GSD work in progress.

<phase_requirements>
## Phase Requirements

There are no new requirement IDs. The contract is the owner's design (`design/fsb/onboarding/`) plus D-01 to D-23. Two shipped requirements are affected. Each needs a dated note in `.planning/REQUIREMENTS.md`, not a status change.

| ID | Description (as in REQUIREMENTS.md) | How Phase 12 affects it | Research support |
|----|-------------|------------------|------------------|
| OS-PHONE | "...The pairing screen names fsb-mcp-server pair --phone and asking the agent to pair." [VERIFIED: REQUIREMENTS.md line 97] | The new Pair step says "Just ask your agent" and "“Pair my phone’s FSB”"; it no longer names `fsb-mcp-server pair --phone`. `PairCopyTest`'s `PAIR_COMMAND`, `OR_ASK` and `IN_TERMINAL` pins go with `PairScanActivity`. | The design's markup has no terminal command [VERIFIED: text extraction of Main.html lines 241-451]. The note names the owner's design as the reason (D-05). |
| TS-CONSENT | "The consent screen names what will run, the task, allowed packages, and duration." [VERIFIED: REQUIREMENTS.md line 66] | The Allow step carries it. "Pair with this computer?" with the Wi-Fi address or USB is the task. "Reads the screen and taps" is what will run. "In every app but authenticator apps. Change that in Safeguard." is the allowed packages. "Lasts 60 days" with "Or until you unpair it." is the duration. | `RulesCopyTest.theConsentFactsDescribePerAppAccess` (line 197) moves from `ConsentCopy.allowedPackages` to the Allow fact's string and keeps its "every app but authenticator apps" assertion. |

The roadmap's five success criteria (ROADMAP.md, Phase 12) are mapped to tests in the Validation Architecture section.
</phase_requirements>

## Summary

This phase ports a self-contained web prototype faithfully. `Main.html` holds three things the app must reproduce:

- **The CSS** (lines 8-235): two variable sets and every class.
- **The markup** (lines 241-451): five `section.layer` planes. They hold 71 `data-di` elements (Welcome 7, Access 11, Pair 15, Allow 21, Done 17, counting every conditional branch). Each `data-di` value is the element's stagger fraction k, from 0 to 1 [VERIFIED: Main.html line 473].
- **The script** (lines 453-679): `camera()`, the flight engine, and `Component`, the steps' state.

Every number the engine produces can be checked. The frame pages (`Through1-5`, `Code1-5`, `SwipeHalf`, `SwipeBlocked`) carry the engine's output inline, as `translate: 0px 0px Zpx; opacity: O; filter: blur(Bpx) saturate(S)`. Hand checks from the formulas and the `inOut` curve reproduce them to the printed precision. For example, Through1 at 160 ms: Welcome's headline has p = -inOut(160/594) = -0.07817, which gives z 64.1, opacity .879 and blur 1.09, exactly as the page writes [VERIFIED: arithmetic against Through1.html, Through3.html, SwipeHalf.html, SwipeBlocked.html]. So the engine is a pure-Kotlin unit that the JVM can test, with hundreds of golden values, and the planner should treat it that way.

The Compose side has one unusual need: about 40 elements change scale, translation, alpha and a RenderEffect every frame, without recomposing.

- **The frame loop.** The codebase already solves this shape in `BrandFoldSplash`: a `withFrameNanos` loop writes one `mutableLongStateOf` that only `graphicsLayer` blocks read [VERIFIED: BrandFoldSplash.kt lines 59, 78, 90].
- **The projection.** The engine puts `perspective: 1200px` on each animated element's parent and moves the element by `translate: 0 0 z` [VERIFIED: Main.html lines 477-479, 498]. That is a uniform scale s = 1200 / (1200 - z) about the vanishing point. In Compose: `scaleX = scaleY = s`, plus a translation of (C - V)(s - 1) / f. Here C is the element's rest centre, V the vanishing point, and f the plane's fit scale.
- **Blur.** The blur scales with the layer, as a CSS filter does, because HWUI draws the filtered layer snapshot under the node's own scale [VERIFIED: AOSP RenderNodeDrawable.cpp]. RenderEffect exists from API 31 [VERIFIED: api-versions.xml]. API 30 gets no blur; see Open Question 8 for the ghost that would leave.
- **Saturation.** Android's `ColorMatrix.setSaturation` uses the same .213/.715/.072 weights as CSS `saturate()` [VERIFIED: android-34 ColorMatrix.java lines 234-241].

The risky parts are not the math but the plumbing around it:

- **Hit testing.** Compose hit-tests siblings by z-index and stops at the first sibling whose subtree is hit [CITED: developer.android.com/develop/ui/compose/touch-input/pointer-input/understand-gestures]. An invisible past plane at z-index 4 would swallow every tap unless its subtree has no pointer input.
- **The camera** must live inside a plane that flies. `PreviewView` in COMPATIBLE mode, a TextureView, can be scaled, faded and blurred. Its `previewStreamState` STREAMING is a precise "visible now" signal only in that mode [CITED: developer.android.com/reference/androidx/camera/view/PreviewView].
- **Routing** replaces four shell screens with three and adds a persisted `onboarded` flag with a migration.
- **Tests.** Eleven test files pin today's pairing page, scanner and guards. Each must be rewritten in the same plan that changes the code it pins.

**Primary recommendation:**

1. Build the engine (`OnboardingCamera.kt`) and the step state (`OnboardingFlow.kt`) as plain Kotlin first. Test them with JUnit: parse `Main.html` for the constants and use the frame pages as golden vectors.
2. Then draw the five planes in Compose. Each item reads one frame-tick state inside its `graphicsLayer` block.
3. For the camera, reuse `CardScanScreen.CardCamera`'s binding pattern with `PairScanActivity`'s analyzer settings. Keep the camera permission launcher and its guard flag in `ConsentActivity`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Step state machine (`needs`, `may`, `reach`, `go`, `next`, `back`, skip, nudge, rail labels) | App UI logic (plain Kotlin, `shell` package) | Compose state holder | Pure decisions that the JVM can test, like `PanelHold` and `shellScreen` |
| Flight engine (depth, opacity, blur, tweens, vanishing point, cue, drag follow) | App UI logic (plain Kotlin) | Compose draw phase (`graphicsLayer` blocks) | The math is the design's and testable; Compose only reads it each frame |
| Planes, z-order, hit testing, semantics, focus | Compose UI (`ConsentActivity` content) | — | Only the plane in focus may be touched, read or focused |
| Shrink to fit | Compose layout (a `MeasurePolicy` per plane, using `fitSize()`) | — | Same rule as `OneScreen` |
| Camera preview and QR decode | Compose UI bound to the activity's lifecycle (CameraX + bundled ML Kit) | `PairingPayload.parse` (bridge) | The camera stops with the activity; the payload's validation stays in the bridge package |
| Camera permission ask and its guard flag | `ConsentActivity` (activity tier) | `PhoneAccessibilityService` guards | The flag's rules for when it opens and closes depend on window focus, destroy and saved state, which are activity callbacks |
| Pairing (Allow) | `PhoneAccessibilityService.beginPair` / `PendingPair` | `HandsetState` flows | The socket and the one-time token live in the service; the UI starts it and watches `bindingVersion`, `bound` and `pairFailed` |
| `onboarded` flag and its migration | Storage ("handset" SharedPreferences) through `HandsetState` | `TokenStore` (the binding file), read by the migration | D-18 names the prefs; both the service and the activity call `HandsetState.restore` |
| Routing (Stopped, Onboarding, Panel) and entry points | Shell (`ShellScreen.kt` pure function, `ConsentActivity.Shell()`) | `ControlPanel`, `OverviewTab`, `HelpScreen` callbacks | The same split as today: a pure function under test, wired by the activity |
| Refusing the agent while the onboarding or a permission ask shows | `PhoneAccessibilityService` (`deviceUiVisible`, `ownScreen`, `privateSurfaceWords`) | `ConsentActivity` companion flags | The service is the only tier that sees agent requests |
| Words in 14 languages | Android resources (`values*/strings.xml`) | `OnboardingCopy` accessors through `words()` | Codebase convention, enforced by `LanguagesTest` |

## Standard Stack

No new libraries. Everything the phase needs is already in `android/app/build.gradle.kts` [VERIFIED: build.gradle.kts and the Gradle cache].

### Core (already present)
| Library | Version | Purpose | Why standard here |
|---------|---------|---------|--------------|
| Compose BOM | 2026.11.01 (UI, foundation, animation 1.13.0) | Planes, `graphicsLayer`, `zIndex`, pointer input, semantics | Already the app's UI toolkit. `GraphicsLayerScope.renderEffect`, `colorFilter` (1.9) and `outsets` (1.12) are all in 1.13 [CITED: developer.android.com/reference/kotlin/androidx/compose/ui/graphics/GraphicsLayerScope] |
| `androidx.camera:camera-camera2` / `-lifecycle` / `-view` | 1.7.0 | Back camera, `PreviewView` (COMPATIBLE), `ImageAnalysis` | The stack `PairScanActivity` and `CardScanScreen` already use |
| `com.google.mlkit:barcode-scanning` (bundled) | 17.3.0 | QR decode, `FORMAT_QR_CODE` only | Already used by `PairScanActivity` (line 50); works on GMS-less phones and emulators |
| `androidx.activity:activity-compose` | 1.13.0 | `BackHandler`, `registerForActivityResult`, `LocalActivity` | Already used by the shell |
| `androidx.lifecycle` Compose artifacts | through activity-compose | `LifecycleEventEffect`, `LocalLifecycleOwner` (`androidx.lifecycle.compose`) | `CardScanScreen` imports both today [VERIFIED: CardScanScreen.kt lines 108-109] |
| Platform `android.graphics.RenderEffect` | API 31+ | Blur chained with a saturation `ColorMatrixColorFilter` | `createBlurEffect`, `createColorFilterEffect(filter, input)` [VERIFIED: android-34 RenderEffect.java lines 85, 192-199; api-versions.xml since 31] |

### Supporting (in-repo code to reuse)
| Code | Where | Use |
|------|-------|-----|
| `fitSize()`, `OneScreenPolicy` | `shell/OneScreen.kt` lines 34-49, 216-240 | Shrink each plane's column, with the same `smallest = (.6f / fontScale).coerceIn(.5f, .6f)` (line 207) |
| `CubicBezier`, `Keyframes`, `CssMotion.TEXT_IN`, `skiaRadius`, `shadowSigma`, `mix` | `indicator/CssMotion.kt` | CSS curves, keyframes (recoil, accept, glow, glitch), the CSS blur sigma as an Android radius, `color-mix` |
| `BrandFold.reducedMotion(animatorsEnabled)` (line 215), the `BrandFoldSplash` frame loop | `shell/BrandFold.kt`, `shell/BrandFoldSplash.kt` | Reading reduced motion, and the per-frame pattern |
| `CardCamera` composable | `shell/CardScanScreen.kt` lines 289-340 | `DisposableEffect(owner)`, the executor, the `gone` flag, `release = { provider.unbind(preview, analysis) }`, closing the reader and shutting down the executor in `onDispose` |
| `PairScanActivity` analyzer | `shell/PairScanActivity.kt` lines 147-182, 206-222, 237-240 | The 1080p `ResolutionSelector`, `STRATEGY_KEEP_ONLY_LATEST`, the QR-only client, the 30-frame failure counter, logging only the class name |
| `wordmark(thin, heavy)`, `wordmarkFonts()`, `ic_agent` | `shell/ProductUi.kt` lines 103-121 | The wordmark at 24, 20, 14.5 and 224 dp, in a new composable that takes a size; `Wordmark()` stays as it is pinned |
| `cssAngleBrush(135f, ...)` | `shell/ProductUi.kt` line 43 | 135-degree gradients (the `.go` buttons, the gradient word) |
| BlurMaskFilter shadow precedent | `indicator/PillPainter.kt` lines 126, 131 | A CSS `box-shadow` blur B drawn as `BlurMaskFilter(px(skiaRadius(shadowSigma(B))))` |
| `agentNotificationAllowed`, `agentNotificationShows`, `NotificationsRow` | `shell/SettingsTab.kt` lines 509-556 | The Access step's Notifications switch |
| `Dates.format` / `best` | `shell/Dates.kt` lines 39-48 | Add `fun monthDay(date) = format(date, "MMMd", "MMM d")` for the design's "Feb 19". English always takes the English pattern there, "as the design writes them" |
| The `underSplash()` modifier recipe | `shell/ConsentActivity.kt` lines 119-120 | `clearAndSetSemantics {}` plus blocked focus, reused for the planes not in focus |
| `ConsentActivity.askForNotificationsFromSettings()` | `shell/ConsentActivity.kt` line 237 | The Access step's Notifications switch, unchanged |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| One frame-tick state read in `graphicsLayer` blocks | One `Animatable` per element | `Animatable` honours `MotionDurationScale`, but it cannot express `fly()`'s follow, drag and staggered per-element delays 1:1, and it recomposes no less. Use the engine. |
| A translation of (C - V)(s - 1) / f with a centre pivot | `TransformOrigin` outside 0..1 | The docs neither allow nor forbid fractions outside 0..1 [CITED: TransformOrigin reference]. The translation is plain algebra and can be unit-tested. Use the translation. |
| `Modifier.dropShadow` (Compose 1.9) for box-shadows | `BlurMaskFilter`, as `PillPainter` does | `Shadow.radius` is "the blur radius of the shadow", with no stated CSS mapping [CITED: Shadow reference]. The BlurMaskFilter path has parity tests in this codebase. Use the BlurMaskFilter precedent. |
| `observeAsState` for `previewStreamState` | `LiveData.observe(owner)` in a `DisposableEffect` | `observeAsState` needs `compose-runtime-livedata`, a new artifact. Use `observe`. |
| `rememberLauncherForActivityResult` for the camera ask | `registerForActivityResult` in `ConsentActivity` | Both survive recreation, but the guard's rules need `onWindowFocusChanged`, `onSaveInstanceState` and `onDestroy`, which only the activity has. Use the activity launcher, as `notificationAsk` does (line 71). |

**Installation:** none.

**Version verification:** `compose-bom/2026.11.01` and `androidx.compose.ui/ui/1.13.0` are present in `~/.gradle/caches/modules-2/files-2.1` [VERIFIED: Gradle cache listing]. Nothing is added, so no registry lookup is needed.

## Package Legitimacy Audit

This phase installs no external packages, so the slopcheck gate does not apply.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| (none new) | — | — | — | — | not run (nothing to check) | — |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

Do not add `androidx.compose.runtime:runtime-livedata`, `androidx.camera:camera-compose`, or any shadow, blur or animation library.

## Architecture Patterns

### System Architecture Diagram

```
 launch / entry point                                agent requests (socket, service tier)
 (launcher, Overview Pair, Pair again,                           |
  Help > Guided setup)                                           v
        |                                     PhoneAccessibilityService guards
        v                                     deviceUiVisible() <- ConsentActivity.showing,
 ConsentActivity.onCreate                        awaitingCameraPermission, awaitingNotificationPermission
  HandsetState.restore (onboarded + migration)   ownScreen() -> CLOSED while the onboarding shows (panelShown false)
        |                                                        ^
        v                                                        | flags
 shellScreen(stopped, onboarded || bound, opened, panelRequested) |
   |            |                      |                         |
 Stopped     Panel (ControlPanel)    Onboarding ------------------+
   |            |  scan() / guide() opens the Onboarding (entry step, fromPanel)
   +-- Pair again opens the Onboarding (entry step, not from the panel)
                                       |
             +-------------------------+-------------------------------+
             v                         v                               v
     OnboardingFlow (state)     OnboardingCamera (engine)        input
     step, scan, pair, nudge    per-item p, tweens, vp, g        stage drag (7 dp slop) -> g -> engine.grab / settle
     needs/may/reach/go  -----> set(at) -> fly(): delays,        rail slide -> flow.slideTo
             |                   door from leave()               keys -> flow.next / back
             |                         |                         buttons -> flow + press record (the door)
             |                         v
             |               withFrameNanos loop (only while something moves)
             |               writes frameTick (one Long state)
             |                         |
             v                         v
     Compose planes x5 (zIndex 3/4/2/1; only the current plane is touchable, read and focusable)
       each data-di element: graphicsLayer { read frameTick -> scale s, translation (C-V)(s-1)/f,
                                             alpha, renderEffect (blur + saturate) on API 31+ }
       a fit layer per plane: fitSize() -> scaled from its top left
             |
   Pair in focus and the scan live:                     Allow pressed:
   PreviewView (COMPATIBLE) in AndroidView              beginPair(token, ...) -> Boolean
   ImageAnalysis 1080p -> ML Kit QR -> PairingPayload    or PendingPair.save while the service is not bound
   .parse -> found / bad; 30 failed frames -> fail       watch HandsetState: bound && bindingVersion moved -> Paired
   STREAMING -> blur-in; found / bad -> getBitmap freeze pairFailed (Wi-Fi) -> lost; past exp -> expired
             |                                                   |
             +-----------------------> Done <--------------------+
                                        | writes onboarded = true (prefs)
                                        v
                                 Explore FSB -> 1.4 s light-up -> Panel at Overview
```

### Recommended Project Structure

Everything goes in the flat `com.fullselfbrowsing.phone.shell` package, like the rest of the shell:

```
shell/
├── OnboardingFlow.kt      # Component port: steps, needs/may/reach/go/next/back/skip/slideTo, nudge, rail labels, scan and pair states (pure)
├── OnboardingCamera.kt    # camera() port: constants, curves, zOf/apply, items and planes, fly/set/frame/grab/settle, vanishing point, cue (pure, no Compose imports)
├── OnboardingScreen.kt    # Onboarding() composable: stage, planes, frame loop, gestures, keys, rail, cue, bloom, glow, header, Back
├── OnboardingSteps.kt     # Welcome, Access, Pair, Allow, Done content (one composable per step, at the design's metrics)
├── OnboardingScanner.kt   # The finder's camera: PreviewView + ImageAnalysis + ML Kit, stream state, freeze frame
├── OnboardingCopy.kt      # words(R.string.onboarding_*) accessors, the agent list (product names as constants), rail labels
├── OnboardingTokens.kt    # the .ob dark and light variable sets verbatim, as FsbTokens holds the product palette
└── (edits) ConsentActivity.kt, ShellScreen.kt, HandsetState.kt, Dates.kt, ControlPanel.kt, OverviewTab.kt, HelpScreen.kt, ConsentCopy.kt, ShellCopy.kt, NotificationAsk.kt
test/.../shell/
├── OnboardingFlowTest.kt      # truth tables for the state machine
├── OnboardingCameraTest.kt    # formulas, tweens, delays, vanishing point, follow, drag clamp, calm branch
├── OnboardingParityTest.kt    # constants and CSS variables parsed from Main.html and LiveLight.html
├── OnboardingFramesTest.kt    # golden vectors parsed from the Through*, Code* and Swipe* pages
└── OnboardingWiringTest.kt    # source pins: API gate, camera mode, guards, routing wiring, no token in Bundles
```

### Pattern 1: The engine is plain Kotlin; Compose reads one tick

**What:** port `camera()` into a class with plain fields (float arrays or small mutable objects), with no Compose state inside.
- A `withFrameNanos` loop calls `engine.frame(tMs)` and then bumps one `mutableLongStateOf` (`frameTick`).
- Each element's `Modifier.graphicsLayer { }` lambda reads `frameTick`, so it re-runs every frame, and then reads its item's plain fields.
- The discrete state (step, scan state, pair state, nudge) is ordinary Compose state and recomposes as usual.

**When:** every `data-di` element, the bloom, the cue's lift and the vanishing point.

**Why:**
- A state read inside a `graphicsLayer` lambda invalidates only the layer's properties, not composition or layout. `BrandFoldSplash` uses exactly this split today [VERIFIED: BrandFoldSplash.kt].
- The loop runs only while something moves. A "kick" restarts it, as the JS `kick()` does.
- At rest the JS clears all of an item's styles: no transform, no opacity, no filter (`rest` when |d| < .0005) [VERIFIED: Main.html lines 494-497]. Do the same, so a resting layer is not drawn offscreen: scale 1, translation 0, alpha 1, no effect.

**Time base:** Choreographer frame times use the `System.nanoTime()` time base [VERIFIED: android-34 Choreographer.java lines 691-715].
- Tweens started from a click use `System.nanoTime() / 1e6`, and frames use `frameTimeNanos / 1e6`, on the same clock.
- Port `dt = clamp(t - last, 0, 64)`, with 16.67 when it is zero.

### Pattern 2: CSS perspective as a scale about the vanishing point

**The CSS.** The engine sets `perspective: 1200px` on each animated element's parent. It sets `perspective-origin` to the vanishing point in that parent's coordinates, and moves the element by `translate: 0 0 z` [VERIFIED: Main.html lines 477-487]. Every point X of the element is then projected to V + (X - V) * 1200 / (1200 - z). That is a uniform scale s = P / (P - z) about V [ASSUMED: the standard CSS Transforms 2 projection; the frame pages agree numerically].

**In Compose:**
- `transformOrigin = TransformOrigin.Center`, `scaleX = scaleY = s`
- `translationX = (C.x - V.x) * (s - 1) / f`
- `translationY = (C.y - V.y) * (s - 1) / f`

C is the element's rest centre and V the vanishing point, both in stage pixels; V is the stage centre plus `vp`. f is the plane's fit scale, which is 1 on a 384 x 832 screen. The translation is applied inside the fit layer, which is why it is divided by f. The JS sets `perspective-origin` in stage pixels inside a scaled ancestor, so its origin is off by f on a plane drawn smaller. No flight frame exists at a reduced fit, so the app should do this correctly rather than copy the slip.

**Geometry capture:**
- Put `Modifier.onGloballyPositioned { item.coords = it }` *before* the element's `graphicsLayer` in the modifier chain. The coordinates then leave out its own transform, but include the fit layer.
- Compute `stageCoords.localBoundingBoxOf(item.coords)` when `leave()` needs a door and when the layout changes.
- Keep `LayoutCoordinates` and rects in plain fields, never in Compose state, which would recompose on every placement.

This replaces the JS `getBoundingClientRect()` and its un-projection in `centre()` (line 514). The captured rect is the rest rect, so nothing needs un-projecting.

### Pattern 3: Blur and saturation as one cached RenderEffect

**What:** for `blur > .05`, use `RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(sat) }), RenderEffect.createBlurEffect(r, r, Shader.TileMode.DECAL))`, converted with `asComposeRenderEffect()` [CITED: androidx.compose.ui.graphics package summary].
- Chain the saturation only when `sat < .99`, as the JS writes `saturate()` (line 498).
- CSS applies `blur()` and then `saturate()`. `createColorFilterEffect(filter, input)` applies the filter to the input's result [VERIFIED: android-34 RenderEffect.java lines 192-199].

**Radius:** CSS `blur(r)` is a standard deviation [CITED: https://www.w3.org/TR/filter-effects-1/#funcdef-filter-blur]. Skia converts Android's blur radius to a sigma, and the codebase already holds the inverse as `CssMotion.skiaRadius(sigma)`. Use `skiaRadius(cssBlurDp * density)`, in the layer's local pixels: the fit scale and the item's own scale enlarge it, as CSS does.

**Cache:** quantise as `PillPainter` does, the radius to a quarter pixel and the saturation to hundredths. Keep a `HashMap<Int, RenderEffect>` (about 2,000 possible keys, filled as needed). Never allocate 40 effects per frame.

**API gate:** wrap every RenderEffect in `if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)`, as `PillPainter` does. Open Question 8 covers what API 30 draws instead.

**Blur scales with the layer:** HWUI calls `setViewProperties`, which applies the node's scale, and then draws the filtered layer snapshot under that matrix [VERIFIED: AOSP libs/hwui/pipeline/skia/RenderNodeDrawable.cpp]. Put the effect and the scale on the same `graphicsLayer`, and the blur grows with s as a CSS filter does under a 3D transform. Check it on the emulator against Through3 and Code3.

**Offscreen clipping:** a layer with alpha below 1 or a RenderEffect is drawn offscreen at its own size, and "any content rendered outside of the specified size will be clipped" [CITED: GraphicsLayerScope.size].
- These elements paint outside their box: `.go`'s `0 4px 14px`, `.bar.ask`'s lift and 30 px glow, the core's halo, the badge's 8 px ring, and the switch pulse.
- Give each of them `outsets` on its item layer (Compose UI 1.12+), sized to the shadow's reach. Without that, they lose the shadow mid-flight.

### Pattern 4: Planes, z-order, hit testing, semantics, focus

- **z-order.** Port `sync()` with `Modifier.zIndex()` on each plane: 3 for the current plane, 4 for planes flown past, 2 for the next one, 1 for the rest.
- **Hit testing.**
  - "When there are multiple eligible composables on the same level of the tree, only the composable with the highest z-index is hit" [CITED: understand-gestures]. A past plane sits at z-index 4, scaled up and at alpha 0. If its subtree holds any `clickable`, `toggleable` or `AndroidView`, it takes the touch from the current plane.
  - Attach pointer modifiers only on the current plane (`then(if (active) Modifier.clickable(...) else Modifier)`), and compose the camera's `AndroidView` only while Pair is current.
  - The design does the same with `.layer[inert]{pointer-events:none}` [VERIFIED: Main.html line 225].
- **Semantics and focus.**
  - Planes not in focus get the existing `underSplash()` recipe: `clearAndSetSemantics { }` plus `focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()`. The JS sets `inert` and `aria-hidden` on them.
  - The current plane carries `semantics { paneTitle = <section label> }`, using the design's section `aria-label`s: "Welcome", "Turn on FSB", "Just ask your agent", "Pair with this computer?", "You’re all set." [VERIFIED: Main.html markup]. TalkBack announces a `paneTitle` change as a window change [ASSUMED].
- **The rail.** The rail is `nav aria-label="Onboarding steps"`. Each tick is a button whose label is its `say` string; the current tick has `aria-current`, and a tick not reached is disabled. In Compose: `Role.Button`, `contentDescription = say`, `stateDescription` for the current tick, and `disabled()` for ticks not reached.
- **Light theme.** `.ob[data-theme=light] .layer[inert]{opacity:.3}`, with a .35 s ease transition [VERIFIED: Main.html line 224]. Dark has no fade at the plane level.
- **Draw order, back to front:**
  1. The glow and the bloom.
  2. The stage: the planes, clipped to the frame like `overflow:hidden`.
  3. The header `.top`: z 3, above the stage, with `pointer-events:none`, holding only the mark (line 18).
  4. The rail and the cue: z 30.

  The flights pass under the header. The steps' own Back buttons (`.nav .back`, lines 283, 311, 349) are items on their planes, not part of the header.

### Pattern 5: Gestures and keys

The design's handlers, lines 553-575, read in full:

- **Stage drag.**
  - Put one `pointerInput` on the stage, the planes' parent. Use `awaitEachGesture { awaitFirstDown(requireUnconsumed = false) ... }` in the Main pass. Children see each event first, so taps still work.
  - Do nothing until the pointer has moved 7 dp vertically. D-05 makes one CSS px one dp, so use `7.dp.toPx()`, not `viewConfiguration.touchSlop`.
  - At that point the JS restarts the measure from the current position (`hand.y = Y(e); dy = 0`, line 566).
  - From then on, consume the moves. A child's `clickable` sees the consumption in the Final pass and cancels its press, which is what Compose's own scrolling does [CITED: understand-gestures].
  - The JS ignores a gesture that starts with more than one touch (line 564).
- **g and the release.**
  - g is `(startY - y) / (stageHeight * .5)`, clamped to `[may(-1) ? -1 : -.15, may(1) ? 1 : .15]`, and then `grab()` runs. `grab()` clears the tweens once, and aims the vanishing point at the door when going forward, or at the stored door of the plane behind when going back (line 553).
  - On release, `settle()` runs (lines 558-561). Past ±.1 and allowed: the haptic, then `next()` or `back()` with a soft flight. Forward but blocked: `next()`, which shows the nudge. Every other case sets g to 0.
  - The rubber band is not a spring: with g back at 0 and no tweens, the items follow home at BASE / (1 + .9 k) per frame.
- **No click swallow.** Do not port the JS 250 ms click swallow after a drag (line 573). It exists because browsers fire `click` after `mouseup`; Compose cancels the child's press when the parent consumes.
- **The rail.** Give the rail its own `pointerInput`. It is a sibling above the stage, so the stage never sees its touches.
  - After a 7 dp slide, the step under the finger is `clamp(floor((y - top) / height * 5), 0, 4)`. `slideTo(id)` shows that tick's label, and fires the haptic and `go(id)` when the step is reachable, not the current one, and the person has not skipped (line 665). Release hides the label.
  - A tap without a slide is the tick's own click.
- **System gestures.**
  - `View.setSystemGestureExclusionRects` honours at most 200 dp of vertical extent per edge [VERIFIED: android-34 View.java line 12051]. The rail is 5 x 44 = 220 dp tall and flush with the right edge.
  - Exclude the rail's middle 200 dp with `Modifier.systemGestureExclusion { rect }`. Foundation also lists `excludeFromSystemGesture`, which does the same [CITED: androidx.compose.foundation package summary].
  - A vertical slide works without the exclusion. The exclusion only stops a slightly diagonal slide from being taken as Back.
- **Keys.**
  - Make the stage focusable; it is `<main class="stage" tabindex="0">` in the design. Request focus after the splash ends, because under the splash `underSplash()` blocks focus.
  - In `onPreviewKeyEvent` on KeyDown: `DirectionDown` and `PageDown` call next; `DirectionUp` and `PageUp` call back. Return false when Alt, Ctrl or Meta is held.
  - Put Space and Shift+Space in `onKeyEvent`, which bubbles, so a focused button's own Space click wins, as the JS `own` check intends.
  - Draw the design's focus ring when focus comes from a key: 2 px `#ff6b35`, offset 2 dp; on the stage, offset -4 dp [VERIFIED: Main.html lines 226-227].
- **Haptics.**
  - The JS `tap()` is a 15 ms vibration (line 632), fired at four places: a settled swipe (560), a code read (626), Paired (630) and a rail move (665). There is none on a bad code.
  - Use `LocalView.current.performHapticFeedback(...)`: `CONFIRM` (API 30) for a code read and for Paired, `CLOCK_TICK` (API 21) for a swipe step and a rail move [VERIFIED: api-versions.xml].
  - The app has no haptics today, so this is their first use.

### Pattern 6: Shrink to fit per plane

**Layout.** Each plane is a frame with padding (68/36/74/24, `mid` 68/36/74/36, `end` 68/36/116/36) holding a column.
- Measure with `fitSize(space = columnHeight, width = columnWidth, smallest) { width -> column.minIntrinsicHeight(width) }`.
- Lay out at `width / s`, with `maxHeight = space / s`.
- Then `placeWithLayer { scaleX = s; scaleY = s; transformOrigin = TransformOrigin(0f, 0f) }`.
- When `fitSize` returns null, scroll at full size, exactly as `OneScreenPolicy` does [VERIFIED: OneScreen.kt lines 216-240].
- Place the fit layer from the left in every language, as `OneScreenPolicy` does with `place`, not `placeRelative`. The origin is the top-left corner.

**The small exports confirm the rule.** Each Small page's laid-out width times its scale equals the 360-wide column (300 dp, or 288 dp for `mid` and `end`). Its min-height times the scale equals the 360 x 640 column height (498 dp, or 456 dp for `end`) [VERIFIED: SmallWelcome 312 x .923, SmallAccess 410.4 x .731, SmallScan 413.2 x .726, SmallAllow 404.9 x .741, SmallDone 341.6 x .843].

**Rules for step content, so that intrinsics work:**
- Use fixed heights wherever the design has them, such as the finder's 286 dp and the button heights.
- No `BoxWithConstraints`, `SubcomposeLayout` or lazy lists.
- No `AndroidView` measured for intrinsics: the camera's `AndroidView` sits inside a fixed-size `Box`.

**Font scale.** `smallest` is OneScreen's `(.6f / fontScale).coerceIn(.5f, .6f)`. With a larger font scale the text is taller, and the plane shrinks further, down to .5. Android 14 and later scale large sp sizes non-linearly [ASSUMED], so the fit differs per text size. Nothing needs handling beyond measuring.

### Pattern 7: The camera inside a flying plane

- **The view.**
  - Use `PreviewView` with `implementationMode = COMPATIBLE` (a TextureView). PERFORMANCE uses a SurfaceView, which the parent's scale, alpha and RenderEffect do not reach [CITED: PreviewView reference, setImplementationMode]. Set the mode before the surface provider.
  - Fill the finder with `scaleType` FILL_CENTER. The design's 380 x 380 `.cam` box at `left: calc(50% - 207px); top: -36px` (line 92) frames the stand-in picture. For a live camera, fill the finder and apply the blur-in and the 1.14 scale about its centre (A13).
- **Binding.** Bind with `CardCamera`'s pattern:
  - a `DisposableEffect(owner)` that is also keyed on "Pair is current and the scan is live";
  - `ProcessCameraProvider.getInstance`, then `bindToLifecycle(owner, DEFAULT_BACK_CAMERA, preview, analysis)`;
  - `release = { provider.unbind(preview, analysis) }`, and a `gone` flag checked in every callback;
  - in `onDispose`, close the `BarcodeScanner` and shut down the analyzer executor, as `PairScanActivity.onDestroy` does (lines 229-235).

  The activity is the `LifecycleOwner`, so the camera stops when the person goes to App info and restarts on the way back.
- **Analysis.** Copy `PairScanActivity` verbatim:
  - `STRATEGY_KEEP_ONLY_LATEST`;
  - `ResolutionSelector(RATIO_16_9_FALLBACK_AUTO_STRATEGY, ResolutionStrategy(Size(1920, 1080), FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))`;
  - `BarcodeScannerOptions` with `FORMAT_QR_CODE` only;
  - "fail" after 30 failed frames;
  - log only the exception's class name (line 208).
- **Stream state.**
  - Observe `previewView.previewStreamState` with `LiveData.observe(owner) { }` inside the effect. Per the docs, "This state guarantees the preview is visible only when the ImplementationMode is COMPATIBLE" [CITED: PreviewView.getPreviewStreamState].
  - STREAMING starts the blur-in on the PreviewView's own `graphicsLayer`: blur 7 to 0 over .7 s `ease`, after .15 s, and scale 1.14 to 1 over 1.1 s with `TEXT_IN` (`.cam`, Main.html lines 214-215).
  - The design shows the picture in live, found and bad, and keeps it sharp after found and bad (line 651).
- **Freeze frame.**
  - At found, at bad, and whenever the camera stops while the finder is on screen, take `previewView.bitmap`. It runs on the UI thread, has the view's size, and may be null before streaming [CITED: PreviewView.getBitmap]. Show it as an `Image` in the finder, then unbind.
  - The finder is the door of the Pair-to-Allow flight and scales up to about 6x. By Pattern 4 the `AndroidView` is gone once Pair stops being current, so the frozen frame is what flies.
  - This also stops the camera as soon as the scan is over.
- **Latch.** After found or bad, ignore further analyzer results. The JS and `PairScanActivity` both latch (`finishedScan`, line 56).
- **Touches.** A `PreviewView` without a `CameraController` does not handle touches, so the stage's drag over the finder still works [ASSUMED, A14].

### Pattern 8: Camera permission and the guard flag

Register the launcher in `ConsentActivity`, as `notificationAsk` is, and move the flag with its exact rules from `PairScanActivity` [VERIFIED: PairScanActivity.kt lines 59-73, 116-145, 223-250]:

- **Before asking.** `requestCamera()` sets `permissionResultReceived = false`, then `awaitingCameraPermission = true`, then launches. Opening App info sets the flag first too. When either throws a `RuntimeException`, clear the flag and rethrow.
- **The answer.** The result callback sets `permissionResultReceived = true`, and clears the flag if the window already has focus.
- **Closing the flag:**
  - `onWindowFocusChanged(true)` clears it once a result has arrived;
  - `onDestroy` clears it unless `isChangingConfigurations`;
  - `onSaveInstanceState` saves both booleans under the existing keys, `requesting-camera` and `camera-permission-result`.
- **Refused for good** means `permissionResultReceived && !shouldShowRequestPermissionRationale(CAMERA)` (line 101). Never read it before a result: it is false both before the first ask and after "Don't allow" twice. `CardScanScreen` uses the same rule.
- **On return.** Check the permission again on `ON_RESUME` (`LifecycleEventEffect`). If it is now granted while the scan is `off` or `shut`, go live, as the design does.

Then, in `PhoneAccessibilityService` [VERIFIED: lines 108, 757, 764-765, 1552-1555, 1568-1575, 1581-1584]:
- Replace `PairScanActivity.awaitingCameraPermission` with `ConsentActivity.awaitingCameraPermission` in `privateSurfaceWords()`, `ownScreen()` and `deviceUiVisible()`.
- Drop `PairScanActivity.showing` from `localApproval` and `badge.suppress`. The onboarding is inside `ConsentActivity`, whose `showing` already covers it.
- Delete the import.

### Pattern 9: Routing, the onboarded flag, entry points, Back

The recommended pure function replaces `shellScreen`, `PanelHold`'s binding and Unpair logic, and `backReturns`:

```kotlin
internal enum class ShellScreen { Stopped, Onboarding, Panel }

internal fun shellScreen(stopped: Boolean, onboarded: Boolean, opened: Boolean, panelRequested: Boolean): ShellScreen = when {
    opened -> ShellScreen.Onboarding                   // an entry point opened it; as today, where a code under review beats Stopped
    stopped -> ShellScreen.Stopped
    onboarded || panelRequested -> ShellScreen.Panel   // pass onboarded || bound; a Safeguard request still opens the panel
    else -> ShellScreen.Onboarding                     // first run, until Done or Skip
}
```

- **The flag.**
  - `HandsetState` gets `onboarded: MutableStateFlow<Boolean>` and a `fun onboarded(c)` that writes `"onboarded"` to the "handset" prefs.
  - `paired()` writes it too (D-18: any pairing).
  - Never `.clear()` those prefs; `NotificationAskTest` line 42 asserts it.
  - Pass `onboarded || bound` to the routing. A bound phone then never sees the onboarding, even before the migration below has run in this process (D-02).
- **The migration.**
  - It runs in `HandsetState.restore(c)`, which both `ConsentActivity.onCreate` (line 90) and the service's connect path (line 449) call.
  - If the flag is absent and `TokenStore(c.filesDir).readSecret() != null`, write `onboarded = true` at once. That is one small file read, done once.
  - Persisting matters. An Unpair deletes the binding file, so a "binding counts as onboarded" rule that was never written down would send an upgraded phone back to the onboarding after an Unpair, against D-02.
- **Opening the onboarding.**
  - Keep three values in `rememberSaveable` in `Shell()`: `opened`, `entry` (Welcome, Access or Pair) and `fromPanel`.
  - Overview's Pair, the unpaired scan button, and Stopped's Pair again open it at `Pair` when FSB is on, otherwise at `Access`. Help's Guided setup opens it at Welcome.
  - "FSB is on" means `activeState != null || serviceEnabled(...)`, read when the button is pressed.
- **The panel's side.**
  - `ControlPanel`'s `guide` parameter becomes a plain `() -> Unit`.
  - Remove `guided`, its reset in the Safeguard request, its `BackHandler` and the `if (guided)` branch (ControlPanel.kt lines 84, 91, 110-115). Showing the onboarding inside `ControlPanel` would keep `panelShown` true, against D-20.
  - Remove the `pairingStatus` parameter as well.
- **Keep the panel's place.**
  - Wrap `ControlPanel` in `rememberSaveableStateHolder().SaveableStateProvider("panel")`, so Back from the onboarding's first step lands on Help, where Guided setup was pressed.
  - At Done, call `holder.removeState("panel")` before closing, so Explore FSB lands on Overview (D-03).
- **Back (D-19).** Use `BackHandler(enabled = step > Welcome || fromPanel)`.
  - It steps back as `flow.back()` does; a skipped Done goes to Welcome.
  - At Welcome with `fromPanel`, it sets `opened = false`.
  - On a first run, and from the Stopped screen's Pair again, the handler is off at Welcome, and the system closes the app.
- **Done.** Reaching Done calls `HandsetState.onboarded(c)`. `opened` stays true until Explore FSB's 1.4 s have run; then `opened = false` shows the Panel at Overview.
- **Unpair.** Both Unpair paths, `PhoneAccessibilityService.unpair()` (line 1146) and `SettingsActions.kt` (line 43), only call `HandsetState.unpaired()`. With `onboarded` true the route stays at Panel, which is D-02. `PanelHold.onUnpairs` and `onBound` become dead; keep only the Safeguard request.
- **The Stopped screen.** Pair again becomes `{ HandsetState.dismiss(this); open(entry, fromPanel = false) }`.
- **Not the panel.** `panelShown = shellScreen(...) == ShellScreen.Panel` stays as it is. While the onboarding shows, `ownScreen()` is CLOSED and `deviceUiVisible()` is true, so the agent's calls are refused with the own-screen words.

### Pattern 10: Allow and the pairing state

```
allow():
  if now > qr.exp -> pair = expired
  else service = PhoneAccessibilityService.active
       if service == null -> PendingPair.save(filesDir, token, dial, purpose, exp, fingerprint); pair = busy
       else service.pauseLatch.clearFromResumeControl(); pair = if (service.beginPair(...)) busy else expired
  sentVersion = HandsetState.bindingVersion.value       (recorded before the call)
watch: bound && bindingVersion > sentVersion -> pair = done, CONFIRM haptic, accept, 900 ms -> next()
watch: pairFailed (onPairFailed sets it for Wi-Fi only) -> pair = lost
tick (1 s, only while pair == idle): secondsRemaining(qr.exp, now) == 0 -> pair = expired
```

- **`beginPair` returns a Boolean.** Today it returns `Unit`, with early returns when `dialAllowed` fails and when `PairingPayload.consume(token)` refuses a used token [VERIFIED: PhoneAccessibilityService.kt lines 645-660]. Make it return `false` in both cases, so D-16's "token already used" can be seen. Its other caller, `PendingPair.take` (line 623), ignores the result.
- **Check `bound` as well as the version.** `HandsetState.unpaired()` also increments `bindingVersion` [VERIFIED: HandsetState.kt lines 61-69], so a version that moved alone does not mean a binding.
- **No settings from Allow.** Unlike `authorizePair()`, do not open Accessibility settings when the service is null. The Access step already required FSB to be on, so a null service means "enabled, not bound yet".
- **Clear `pairFailed`.** `beginPair` already clears `HandsetState.pairFailed`. Also clear it when a new code is read, as the current scanner callback does (ConsentActivity line 60), and when Allow goes back to Pair.
- **Where the token lives.**
  - Keep the `ParsedQr`, with its token, in a `ViewModel` like `PairReviewModel` (line 41). Never put it in `rememberSaveable`: saved-state Bundles leave the process.
  - After process death the token is gone. A saved step past Pair is restored as Pair, with the scan idle.
- **Countdown.** It uses `ConsentCopy.expiresIn` ("Code expires in %1$d:%2$02d", already in all 14 languages).

### Pattern 11: Reduced motion

- **Reading it.** Read `calm = BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())` in a `LifecycleEventEffect(ON_RESUME)`; the JS listens for the media query to change. `areAnimatorsEnabled()` is false when the animator duration scale is 0, or when Battery Saver disables animations [VERIFIED: android-34 ValueAnimator.java lines 396-411; since API 26].
- **The system scale does not slow the engine.**
  - `withFrameNanos` just waits for a frame. Compose's animation APIs read `MotionDurationScale`, where 0 makes "motion finish in the next frame callback" [CITED: MotionDurationScale reference].
  - So the engine must switch to calm itself: z 0, opacity `clamp(1 - 1.6|d|)`, no blur, no tweens, and a follow at .3 per frame. `set()` clears the tweens when calm, and `zOf` returns 0 (line 489).
- **Infinite transitions.**
  - At scale 0 they jump to their target value and stop [VERIFIED: androidx InfiniteTransition.kt source, `skipToEnd()` then suspend until the scale is positive].
  - That is the wrong frame for the design: the beam would sit at 200 dp, the spinner at 360 degrees.
  - Gate every loop on `!calm` and draw the CSS base values when calm, as `CardScanScreen` gates its sweep.
- **The CSS block.** The reduced-motion block also cuts transitions to .01 s and hides the bloom (`.bloom{display:none}`) [VERIFIED: Main.html line 234].

### Pattern 12: Palette, type, icons, wordmark, gradient word, version line

- **Tokens.** An `OnboardingTokens` object holds both `.ob` variable lines verbatim: dark from Main.html, light from LiveLight.html. Pick one by `appearance().theme`, or `isSystemInDarkTheme()` for System, as `FsbProductTheme` decides dark [VERIFIED: ProductUi.kt lines 55-60]. A parity test parses both lines.
- **Type.**
  - Sizes and line heights in sp; `letterSpacing` in em, for example `(-.035).em`.
  - Uppercase where the CSS says so (`.gl`, `.lbl`, `.ct`), with `uppercase(Words.locale)`, as `OverviewTab` does (line 261).
  - Agent names, monograms and the rolling letters are Latin product text. Put them in a `LeftToRight` container, as `Wordmark()` is, so Arabic and Hebrew do not reorder them.
- **Wordmark.**
  - Write a new composable that takes a size: 24 in the header, 20 in the flow's node, 14.5 on the Access card, 224 on Done. Build it from `wordmark("F", "S")`, `wordmarkFonts()` and `ic_agent`.
  - Do not change `Wordmark()`. `ShellScreenTest` (lines 198-199) reads `substringAfter("internal fun Wordmark()")` and pins `fontSize = 24.dp.asText()`.
- **Gradient word.**
  - The h1 is "The future of <span class=hl>autonomous</span> browsing.", where `.hl` is `linear-gradient(135deg, primary, tint)` clipped to the text [VERIFIED: Main.html lines 33, 251].
  - Mark the word with the app's `*...*` convention in the string, so each language places it; `LanguagesTest` line 88 checks the number of `*`.
  - CSS sizes the gradient to the span's box. The Compose docs do not say what size a `SpanStyle` brush gets [CITED: developer.android.com/develop/ui/compose/text/style-text].
  - Use a `ShaderBrush` whose `createShader` builds the 135-degree gradient from the span's rect. Take the rect in `onTextLayout`, from `TextLayoutResult.getBoundingBox` of the span's first and last characters. Check it against Welcome's PNG.
- **Version line on Done.**
  - A separate composable: a triangle 8 x 8 with stroke .8 (the existing `ic_version` has .6), a 6 dp gap, mono 12/16 sp, letter spacing .3 em, colour `second`, and `contentDescription` "Version 0.1.0" built from `versionName` [VERIFIED: Main.html line 380].
  - `VersionLine` stays as `PhoneDesignTest` pins it.
- **Shadows.**
  - CSS box-shadows follow the precedent `BlurMaskFilter(px(skiaRadius(shadowSigma(blur))))`.
  - Spread-only rings, such as the badge's `0 0 0 8px`, are a larger shape with no blur.
  - The switch pulse is a spread animating from 0 to 8 dp, with alpha from .45 to 0.
- **Masks and gradients.**
  - `.vast`'s `mask-image: linear-gradient(to bottom, #000 22%, transparent 74%)` becomes `graphicsLayer(compositingStrategy = Offscreen)` plus `drawWithContent { drawContent(); drawRect(verticalGradient(...), blendMode = DstIn) }`.
  - The glow's `radial-gradient(ellipse 62% 41% at 50% 14%)` (line 16) needs a non-uniform scale around a circular `radialGradient`, because Compose's radial gradient is circular.
- **Icons.**
  - The onboarding's markup has 29 unique SVG paths. Five match existing drawables exactly (`ic_chevron`, `ic_back`, `ic_external`, `ic_shield_half`, `ic_version`), and the B is `ic_agent`.
  - That leaves 23 new drawables [VERIFIED: path comparison; their Font Awesome names are ASSUMED, A7], plus the stroke-.8 triangle.
  - The existing `ic_check`, `ic_qr` and `ic_settings` are the owner's 24-viewport line icons and differ from the design's solid ones, so the new files need their own names.
  - Each Font Awesome file opens with the existing credit comment, copied from `ic_back.xml` line 2: `<!-- A Font Awesome Free solid icon from the owner's design, CC BY 4.0, Fonticons, Inc. See design/fsb/PROVENANCE.md. -->`.

### Anti-Patterns to Avoid

- **Compose state per element per frame, or an `Animatable` per element.** Forty state writes a frame invalidate far more, and cannot reproduce the follow, the drag and the staggered delays.
- **Pointer input on hidden planes.** A disabled `clickable` still takes part in hit testing. Remove the modifier instead.
- **PERFORMANCE mode or a SurfaceView for the finder.** The surface ignores the parent's transforms and alpha.
- **Keeping the camera bound through the flight.** The plane is no longer current: unbind it, and fly the frozen frame.
- **Using `MotionDurationScale` or the system animator scale as the engine's reduced-motion switch.** The engine must branch on `calm` itself.
- **Putting the token in `rememberSaveable`, an `Intent` extra or a log.** Keep it in a ViewModel, and log only exception class names.
- **Reading "refused for good" before any result.** `shouldShowRequestPermissionRationale` is false before the first ask too.
- **Reusing `ConsentActivity.panelShown` for the onboarding.** D-20 requires it to stay false.
- **Painting Android's own screens (the design's "In Android's settings" group).** That breaks D-11: open the real pages instead.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Shrink to fit | A new scale search | `fitSize()` and `OneScreenPolicy`'s layout | Same rule as the Overview, already tested in `OneScreenTest` |
| CSS cubic-bezier, keyframes, colour mix | New easing code | `CubicBezier`, `Keyframes`, `CssMotion.mix`, `TEXT_IN` | Parity tests already match them to CSS |
| CSS blur sigma to an Android radius | Guessing a factor | `CssMotion.skiaRadius(sigma)` | Holds Skia's radius-to-sigma conversion; `PillPainter` relies on it |
| QR payload validation | Parsing the scanned text by hand | `PairingPayload.parse`, `lanHost`, `consume`, `dialAllowed` | Covers the token charset, expiry, the dial allow-list, the fingerprint length, private IPv4 hosts and one-time use |
| A pending pairing until the service starts | A new file or pref | `PendingPair.save/take` | Validated on read, and excluded from backup and transfer |
| The camera binding's lifecycle | Camera2 by hand, or a new owner | `ProcessCameraProvider.bindToLifecycle(activity, ...)`, as `CardCamera` does | Stops and restarts with the activity |
| The notification ask and its guard | A second ask path | `ConsentActivity.askForNotificationsFromSettings()` + `NotificationAsk.askFromSettings` | Already sets `awaitingNotificationPermission` and falls back to the app's notification settings |
| Whether FSB is on | Reading the service list another way | `PhoneAccessibilityService.activeState` + `NotificationAsk.serviceEnabled(setting, pkg, cls)` | Covers "enabled, not bound yet" |
| Short dates per language | String templates | `Dates`, with a new `monthDay()` (skeleton `MMMd`, English `MMM d`) | `best()` falls back where `java.time` cannot read the system's pattern |
| A starred word in a translated line | Index arithmetic per language | The `*...*` split that `Hero()` uses | Lets each language place the word; `LanguagesTest` counts the stars |
| Keeping the camera out of the recents thumbnail | New window flags | `blankRecentsPreview()`, which `ConsentActivity` already applies | The finder lives in the same activity, so it inherits this |

**Key insight:** almost every hard piece already exists in this codebase in a tested form. The genuinely new code is the engine port and the planes' composition, and both can be pinned to the design's own numbers.

## Runtime State Inventory

This phase removes a screen (`PairScanActivity`) and the Review page, and adds a persisted flag with a migration.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | The "handset" SharedPreferences (`stopped`, `agent`, `notificationsAsked`) gain `onboarded`. The binding file `fsb-device-session` (`TokenStore`) is the migration's input. `fsb-pending-pair` keeps its format [VERIFIED: HandsetState.kt, TokenStore.kt, PendingPair.kt] | Code edit: write `onboarded` in `paired()` and at Done. Data migration: in `restore()`, if the flag is absent and a binding exists, write `onboarded = true` once |
| Live service config | None. Neither the server nor the QR format changes; the server is out of scope [VERIFIED: CONTEXT.md scope] | None |
| OS-registered state | `PairScanActivity`'s `<activity>` entry in AndroidManifest.xml (lines 89-92: not exported, portrait) [VERIFIED]. It registers nothing else with the OS: no intent filters, shortcuts or task affinities | Code edit: delete the manifest entry with the class. An old build's back stack that holds `PairScanActivity` goes away with the update |
| Secrets and env vars | Nothing is renamed. The one-time token moves from an `Intent` extra (`RESULT_QR`, ConsentActivity lines 58-64) to a ViewModel in the same process | Code edit only |
| Build artifacts / installed packages | `android/app/build/` holds intermediates for `PairScanActivity`. An installed debug build on the emulator keeps the old screens until it is reinstalled | Rebuild; reinstall on the emulator under D-23 |
| Device-to-device transfer | `allowBackup="false"`, but the rules note that some manufacturers copy app files during a phone-to-phone transfer. The binding and the pending pair are excluded from both cloud backup and device transfer; the "handset" prefs are not [VERIFIED: data_extraction_rules.xml, backup_rules.xml] | See Open Question 6: a transferred `onboarded = true` would open a new phone on Overview, with FSB off and unpaired |

**Code and tests that reference what goes.** The counts below are lines that match the removed names [VERIFIED: grep of src/test].

| File | What references the removed pieces | Change |
|------|-------------------------------------|--------|
| `shell/PairScanActivity.kt` | The scanner | Delete. The camera code moves to `OnboardingScanner.kt` and the flag to `ConsentActivity` |
| `shell/ConsentActivity.kt` | `PairReviewModel` (41), `openScanner` (58), `splashPlays` (80, read only by `AskForNotificationsOnce` at 201), the `Review` and `Pairing` routes, `AskForNotificationsOnce` (199), `askForNotificationsIfDue` (211), `PairingPage`, `pairingStatus` (51), `authorizePair` (340) | Rewrite `Shell()`. Keep `askForNotificationsFromSettings`, `showing`, `panelShown`, `touched`, `quietMs` and `awaitingNotificationPermission`. Add the camera launcher and `awaitingCameraPermission`. Replace `PairReviewModel` with an onboarding ViewModel |
| `shell/ShellScreen.kt` | `ShellScreen.Review` and `.Pairing`, `PanelHold.onBound` and `.onUnpairs`, `backReturns` | Replace with Pattern 9. `overviewStatus` stays |
| `shell/NotificationAsk.kt` | `due(...)` (line 30) | Delete `due`. Keep `PREFS`, `ASKED_KEY`, `OPEN_MS`, `askFromSettings`, `open` and `serviceEnabled` |
| `shell/ControlPanel.kt` | `guide: @Composable (status, toOverview) -> Unit`, `guided` and `helping` handling (lines 83-115), `pairingStatus` (line 50) | `guide: () -> Unit`. Drop `guided` and `pairingStatus` |
| `shell/OverviewTab.kt` | The `pairingStatus` parameter (61, 102, 109) and the status line in the unpaired card (143-144) | Drop the parameter and that line. The onboarding's Allow step now shows sent, expired and failed. The `LastTryFailed` card still shows `ConsentCopy.pairFailed` from `HandsetState.pairFailed` (lines 129-131) |
| `shell/ShellCopy.kt` | The `"Review pairing" -> status_review` branch (line 36) | Delete the branch |
| `shell/ConsentCopy.kt` | The members only the deleted pages read (listed below), `pairingStatus()`, and the already-unused `task`, `reconnecting` and `reconnectingText` | Delete them |
| `PhoneAccessibilityService.kt` | The import (108); lines 757, 765, 1554-1555, 1572-1573, 1582-1583; `beginPair` returns Unit | Pattern 8; `beginPair(): Boolean` |
| `AndroidManifest.xml` | Lines 89-92 | Delete the entry |
| `shell/ShellScreenTest.kt` (33) | Routing rows, `backReturns`, the `PanelHold` Unpair tests, source pins on `Shell()` | Rewrite to the new truth table and pins |
| `shell/NotificationAskTest.kt` (19) | The pairing page's ask, `due`, the `deviceUiVisible` pin on `PairScanActivity.awaitingCameraPermission` | Rewrite to `ConsentActivity.awaitingCameraPermission` and delete the `due` cases. Keep the "never `.clear()`" pin (line 42) |
| `shell/ConsentShellTest.kt` (15) | The four facts, the Wi-Fi task wording, `restrictedSettings`, reads of `PairScanActivity.kt` and `ConsentActivity.kt` | Move the "no page promises more than the rules do" checks to the Allow step's words |
| `shell/PairCopyTest.kt` (11) | `PAIR_COMMAND`, `OR_ASK`, `CODE_LASTS`, `IN_TERMINAL`, `HERO_PAIR`, `reviewHero`, `expiresIn` | Delete them with the copy. Keep the `expiresIn` cases: the countdown still uses it |
| `shell/RulesCopyTest.kt` (4) | `ConsentCopy.allowedPackages` (lines 197-204) | Point the test at the Allow fact (TS-CONSENT) |
| `AppAccessStopsTest.kt` (3) | `ConsentActivity.showing \|\| PairScanActivity.showing` (23), the loop over both screens (24), `deviceUiVisible` (51) | Drop `PairScanActivity` |
| `ScreenOrientationTest.kt` (1, line 24), `shell/ScreenCaptureTest.kt` (3, lines 26, 50, 68) | `PairScanActivity` in their screen lists and in `deviceUiVisible` | Drop it; keep `ConsentActivity` |
| `vault/VaultSafetyTest.kt` (4, lines 850, 872-873, 883) | The exact `localApproval` text, and the `privateSurfaceWords` and `ownScreen` lists | Update the pinned expressions |
| `shell/SettingsCopyTest.kt` (line 477) | Pins `PairingPage(null, pairFailed, scan, status, toOverview)` | Pin the new Guided setup wiring. The `HelpScreen` pin at line 475 stays |
| `shell/LanguagesTest.kt` (line 155) | Loops over `ShellCopy.status` values, including "Review pairing" | Remove "Review pairing" from the list |
| `shell/LicencesTest.kt` | The Font Awesome credit is listed only when `ic_vault` ships, and its text names only the vault icon (`OpenSourceLicences.kt` lines 46-47, 107-109) | No change is needed: `ic_vault` ships, so the credit is shown, and Phase 11's 20 Font Awesome icons already rely on it. If the credit's sentence should name the onboarding's icons, update `fontAwesomeIsListedOnlyWithTheVaultGlyph` with it |

**Strings that die.** Only the deleted pages use these, or nothing does; delete them from all 14 folders [VERIFIED: grep of `ConsentCopy` members across `src/main`]:
- the four facts and their values: `consent_what_will_run`, `consent_what_will_run_text`, `consent_task`, `consent_task_wifi`, `consent_allowed_packages`, `consent_allowed_packages_text`, `consent_duration`, `consent_duration_text`;
- the old pages' headings and lines: `consent_restricted_settings`, `consent_hero_pair`, `consent_code_scanned`, `consent_hero_review`, `consent_hero_scan`, `consent_scan_body`, `consent_in_terminal`, `consent_or_ask`, `consent_code_lasts`;
- the old outcomes: `consent_expired`, `consent_expired_scan_fresh`, `consent_enable_first`, `consent_camera_unreadable`, `consent_code_invalid`;
- `status_review`;
- the already-unused `consent_task_text` and `consent_reconnecting`.

`LanguagesTest` line 54 fails when a translation keeps a key that English dropped, so a deletion made in one folder only is caught.

**Strings to keep:**
- `common_accessibility` (SettingsCopy), `common_cancel`;
- `consent_overview` (ShellCopy), `consent_done` (NoticeCopy and Stopped), `consent_pair_again` and the Stopped and stop-reason strings;
- `consent_pair_failed`, `consent_scan`, `consent_scan_fresh` (Overview);
- `consent_camera_failed`, `consent_allow_camera`, `consent_camera_settings` (CardScanScreen);
- `consent_expires_in`, `consent_sent`, `consent_allow`.

**Strings to add.**
- **The count.** The markup holds 149 distinct text nodes and labels [VERIFIED: text extraction of Main.html lines 241-451]. About 41 belong to Android's own screens (D-11), and a few are data or names: F, S, 0.1.0, Feb 19, node. The script adds its own strings: the three nudges, "Begin", and the rail's four spoken patterns. In all, about 95-100 keys are new, which at 14 languages is about 1,400 entries.
- **Reuse, same English and same role:**
  - `consent_allow` ("Allow pairing"), `consent_scan_fresh` ("Scan a fresh code"), `consent_camera_failed` ("Could not start the camera."), `consent_allow_camera`, `consent_sent` ("Pairing request sent."), `consent_expires_in`.
  - `consent_camera_settings` reads "Open camera permission settings", while the design says "Open settings", so the design's words need a new string.
- **Same English, different role.** These words already exist under other screens' keys: `shell_tab_settings` "Settings", `safeguard_off` "Off", `vault_continue` "Continue", `player_back` "Back", `overview_pair` "Pair", `approval_allow` "Allow", `settings_connection` "Connection", `status_not_paired` "Not paired", `vault_scan_again` "Scan again", `player_try_again` "Try again", and others [VERIFIED: value comparison against values/strings.xml]. Give the onboarding its own `onboarding_*` keys for them: those translations were made for another role, such as a tab name against Android's Settings app.

## Common Pitfalls

### Pitfall 1: An invisible plane takes the touch
**What goes wrong:** the buttons on the current step stop responding after the first flight.
**Why it happens:** past planes sit at z-index 4, scaled up to 2.7x (the door to 6x) and fully transparent. Compose hit-tests the sibling with the highest z-index first and stops there [CITED: understand-gestures].
**How to avoid:** no pointer modifiers and no `AndroidView` outside the current plane (Pattern 4).
**Warning signs:** taps work on Welcome but not after Get started; TalkBack reads text from the previous step.

### Pitfall 2: Shadows and glows cut off mid-flight
**What goes wrong:** Get started's glow, the agent bar's lift or the badge ring disappear as soon as the element starts to fade.
**Why it happens:** alpha below 1, or a RenderEffect, draws the layer offscreen at its own size and clips whatever lies outside it [CITED: GraphicsLayerScope.size].
**How to avoid:** `outsets` on those items' layers (Compose UI 1.12+), sized to the shadow's reach.
**Warning signs:** shadows pop at the first frame of a flight.

### Pitfall 3: The engine ignores Remove animations
**What goes wrong:** the flights still fly with the system's animations off.
**Why it happens:** `MotionDurationScale` does not scale `withFrameNanos`; it only scales Compose's animation APIs [CITED: MotionDurationScale].
**How to avoid:** branch on `calm` inside the engine (Pattern 11), and read it again on resume.

### Pitfall 4: Infinite animations frozen at the wrong frame
**What goes wrong:** with animations off, the beam sits at the bottom of the finder and the spinner at an arbitrary angle.
**Why it happens:** at scale 0, `InfiniteTransition` skips to its target value [VERIFIED: InfiniteTransition.kt].
**How to avoid:** do not start the loops when calm; draw the CSS base values instead.

### Pitfall 5: The camera keeps running or flies as a black box
**What goes wrong:** the camera light stays on through Allow, or the finder flies out empty.
**Why it happens:** the `AndroidView` leaves composition when Pair stops being current, and an unbound TextureView may show nothing.
**How to avoid:** freeze the frame with `getBitmap()` at found, at bad and at any stop while visible, then unbind (Pattern 7). Close the ML Kit client and shut down the executor in `onDispose`.

### Pitfall 6: Intrinsic measurement throws
**What goes wrong:** `IllegalStateException: Asking for intrinsic measurements of SubcomposeLayout layouts is not supported`.
**Why it happens:** `fitSize` asks the column for `minIntrinsicHeight`, and `BoxWithConstraints` and lazy layouts are subcompositions [ASSUMED: long-standing Compose behaviour].
**How to avoid:** build steps from plain `Column`, `Row`, `Box` and fixed sizes, and unit-test the fit as `OneScreenTest` does.

### Pitfall 7: Blur radius off by the Skia factor
**What goes wrong:** blurs look about 40 percent too strong next to the PNGs.
**Why it happens:** CSS `blur(r)` is a sigma, while Android's blur takes a radius that Skia converts to a sigma.
**How to avoid:** `CssMotion.skiaRadius(cssBlur * density)`.

### Pitfall 8: Guards drift during the move
**What goes wrong:** the agent can act on the camera permission dialog, or `VaultSafetyTest` fails on a stale string.
**Why it happens:** the flag moves to another file, and five expressions in the service change at once.
**How to avoid:** move the flag, update the service, and update its pinning tests in one plan. Keep the rules for opening and closing the flag identical (Pattern 8).

### Pitfall 9: A USB pairing that never ends
**What goes wrong:** over the cable, Allow spins on "Pairing" forever.
**Why it happens:** `onPairFailed` sets `HandsetState.pairFailed` only for the Wi-Fi purpose; "The cable keeps its own status" [VERIFIED: PhoneAccessibilityService.kt lines 297-303]. The design's lost state is Wi-Fi only ("Not Paired / Wi-Fi", "Share one network").
**How to avoid:** see Open Question 1.

### Pitfall 10: Trailing letter-spacing shifts centred mono text
**What goes wrong:** the version line and the cue sit a few dp off centre.
**Why it happens:** CSS adds letter-spacing after the last letter, which the design cancels with `margin-right:-.3em` on the version span. Android may not add the trailing space [ASSUMED].
**How to avoid:** compare against Done's PNG and the cue's; correct with an end padding if needed.

### Pitfall 11: The splash hides key focus
**What goes wrong:** the arrow keys do nothing after a cold start.
**Why it happens:** `underSplash()` cancels focus entering the screen under the splash.
**How to avoid:** request the stage's focus after `splashing` turns false. The Welcome plane rests under the splash, and no flight runs before it ends.

### Pitfall 12: Light theme planes too bright or too dim
**What goes wrong:** light-theme flights look different from the light PNGs.
**Why it happens:** the light theme adds a .3 opacity to the planes not in focus, with a .35 s transition; dark has none [VERIFIED: Main.html line 224].
**How to avoid:** apply that fade with the light set only.

### Pitfall 13: A scrolling plane fights the stage drag
**What goes wrong:** on a screen too small for the fit, a vertical drag scrolls the step and also flies to the next one.
**Why it happens:** D-10 lets a step that cannot fit scroll at full size, and the design never scrolls, so it has no rule for this.
**How to avoid:** start the stage's hold only when the plane cannot scroll in the drag's direction (`canScrollForward` / `canScrollBackward`), so the scroll takes the drag first.

### Pitfall 14: "Wi-Fi" in German, and LanguagesTest's names
**What goes wrong:** the German Done fact says "WLAN" where D-21 keeps "Wi-Fi". Or "Wi-Fi" is added to `LanguagesTest`'s kept names and the existing German strings fail.
**Why it happens:** the shipped German strings write "WLAN" (for example `consent_pair_failed`), while D-21 lists Wi-Fi as a name kept as is [VERIFIED: values-de/strings.xml; LanguagesTest.kt lines 99-103].
**How to avoid:** keep "Wi-Fi" and "USB" as written in the onboarding's Connection value and eyebrow, in every language, and leave the existing German sentences alone. Pin it with a test over the onboarding's keys only, not by adding "Wi-Fi" to the global kept-names list.

## Code Examples

The engine's formulas, ported 1:1 from `Main.html` lines 489-498 and from `fly()` and `frame()`. This is a sketch for the planner, and the names are suggestions:

```kotlin
// Source: design/fsb/onboarding/html/Main.html, camera() (zOf, apply, inOut, out, fly, frame)
internal object Depth {
    const val P = 1200f; const val BASE = .12f; const val T_FWD = 594f; const val T_BACK = 522f
    const val HOP = 109f; const val SPREAD = 188f; const val SOFT_MS = 406f; const val SOFT_SPREAD = 80f

    fun inOut(u: Float) = if (u < .5f) 4f * u * u * u else 1f - (-2f * u + 2f).pow(3) / 2f
    fun out(u: Float) = 1f - (1f - u).pow(3)

    fun z(p: Float, door: Boolean, calm: Boolean): Float = when {
        calm -> 0f
        p >= 0f -> -p * 900f
        door -> min(-p * 1500f, 1000f)
        else -> min(-p * 820f, 760f)
    }

    data class Look(val alpha: Float, val blur: Float, val saturation: Float)

    fun look(d: Float, door: Boolean, calm: Boolean): Look = when {
        calm -> Look((1f - abs(d) * 1.6f).coerceIn(0f, 1f), 0f, 1f)
        d >= 0f -> Look(if (d < 1f) 1f - d * .91f else max(0f, .09f - (d - 1f) * .18f), min(d * 12f, 16f), 1f - min(d, 1f) * .7f)
        door -> Look((1f - (-d - .25f) / .5f).coerceIn(0f, 1f), min(-d * 10f, 8f), 1f)
        else -> Look(max(0f, 1f + d * 1.55f), min(-d * 14f, 12f), 1f)
    }

    fun scale(z: Float) = P / (P - z)
    fun duration(hops: Int, back: Boolean, soft: Boolean) =
        if (soft) SOFT_MS else (if (back) T_BACK else T_FWD) + (hops - 1).coerceIn(0, 3) * HOP

    /** The JS per-item delay: the door, an item on the plane being left ("going"), or one arriving. */
    fun delay(k: Float, dir: Int, going: Boolean, isDoor: Boolean, spread: Float): Float {
        val kk = if (dir < 0) 1f - k else k
        return when {
            isDoor -> spread * (if (dir < 0) .4f else .55f)
            going -> kk * spread * .55f
            else -> spread * .4f + kk * spread * .8f
        }
    }

    fun follow(dtMs: Float, k: Float, calm: Boolean) = 1f - (1f - (if (calm) .3f else BASE / (1f + k * .9f))).pow(dtMs / 16.67f)
    fun vanishingStep(dtMs: Float) = 1f - (1f - .265f).pow(dtMs / 16.67f)
    fun cue(leadP: Float) = sin(PI.toFloat() * abs(leadP).coerceIn(0f, 1f))
}
```

Golden checks for the tests. Each was worked by hand from the formulas and matches its frame page to the printed precision:

```kotlin
// Through1.html, t = 160 ms, Welcome h1 (k 0, going, forward): p = -inOut(160/594) = -0.07817
//   -> z 64.1, opacity .879, blur 1.09 (the page: "translate: 0px 0px 64.1px; opacity: 0.879; filter: blur(1.09px)")
// Through1.html, Access lead (k 0, arriving, delay 75.2): p = 1 - inOut((160-75.2)/594) = .98836
//   -> cue .037; the bloom's opacity 0.037 and scale(0.333)
// Through1.html, the vanishing point y: 268 * (1 - .735^(160/16.67)) = 254, so the bloom's top is 416 + 254 = 670
//   (Get started's centre is 268 below the stage centre at (192, 416))
// Through3.html, t = 380 ms, Access eyebrow: p = 1 - inOut((380-75.2)/594) = .46163
//   -> z -415.5, opacity .580, blur 5.54, saturate .68; Welcome h1 z 666.6 -> opacity 0, blur 11.38, hidden
// SwipeHalf.html eyebrow: z 337.5 -> d -.41159 -> opacity .362, blur 5.76
// SwipeBlocked.html eyebrow: z 122.4 -> d -.14927 -> opacity .769, blur 2.09
```

The frames test recipe. Parse every inline triple and check that one reading of its z reproduces its look:

```kotlin
// Source: the frame pages' inline styles, e.g. "translate: 0px 0px 64.1px; opacity: 0.879; filter: blur(1.09px)"
val triple = Regex("""translate: 0px 0px (-?[\d.]+)px; opacity: ([\d.]+)(?:; filter: blur\(([\d.]+)px\)(?: saturate\(([\d.]+)\))?)?""")
// z < 0 -> ahead, d = -z / 900. z > 0 -> past (d = -z / 820) or the door (d = -z / 1500): one of the two must match.
// Assert |alpha - O| <= .001, |blur - B| <= .01, |saturation - S| <= .01 (S defaults to 1, B to 0).
// Skip values at the 760 and 1000 clamps, where opacity is 0 and d cannot be recovered.
```

Applying a look in the draw phase, with the BrandFoldSplash pattern. `frameTick` is the one state the loop writes:

```kotlin
// Source: pattern from shell/BrandFoldSplash.kt; GraphicsLayerScope API per the developer.android.com reference
Modifier
    .onGloballyPositioned { item.coords = it }          // before the layer: the rest geometry, without its own transform
    .graphicsLayer {
        engine.frameTick.longValue                       // read, so this block runs again each frame
        if (item.atRest) return@graphicsLayer            // |d| < .0005: identity, nothing offscreen
        val z = Depth.z(item.p, item.door, engine.calm)
        val s = Depth.scale(z)
        val look = Depth.look(item.p, item.door, engine.calm)
        scaleX = s; scaleY = s
        translationX = (item.cx - engine.vx) * (s - 1f) / item.fit
        translationY = (item.cy - engine.vy) * (s - 1f) / item.fit
        alpha = if (look.alpha < .004f) 0f else look.alpha
        renderEffect = effects.of(look.blur, look.saturation, density)   // null on API 30, or when blur <= .05
    }
```

The frame loop, which runs only while something moves:

```kotlin
// Source: pattern from shell/BrandFoldSplash.kt (withFrameNanos); the JS kick() and frame()
LaunchedEffect(engine) {
    while (true) {
        engine.kicks.receive()                           // Channel<Unit>(Channel.CONFLATED), sent by kick()
        var last = System.nanoTime() / 1e6
        do {
            val moving = withFrameNanos { now ->
                val t = now / 1e6
                val dt = (t - last).coerceIn(0.0, 64.0).toFloat().takeIf { it > 0f } ?: 16.67f
                last = t
                engine.frame(t, dt)
            }
            engine.frameTick.longValue++
        } while (moving)
    }
}
```

The blur and saturation effect, cached (API 31+):

```kotlin
// Source: android.graphics.RenderEffect (API 31), ColorMatrix.setSaturation; the cache's shape follows indicator/PillPainter.kt
@RequiresApi(Build.VERSION_CODES.S)
private class Effects {
    private val made = HashMap<Int, androidx.compose.ui.graphics.RenderEffect>()
    fun of(blurDp: Float, sat: Float, density: Float): androidx.compose.ui.graphics.RenderEffect? {
        if (blurDp <= .05f) return null
        val quarter = (CssMotion.skiaRadius(blurDp * density) * 4).roundToInt().takeIf { it > 0 } ?: return null
        val hundredths = if (sat < .99f) (sat * 100).roundToInt() else 100
        return made.getOrPut(quarter * 128 + hundredths) {
            val blur = android.graphics.RenderEffect.createBlurEffect(quarter / 4f, quarter / 4f, Shader.TileMode.DECAL)
            val both = if (hundredths == 100) blur else android.graphics.RenderEffect.createColorFilterEffect(
                ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(hundredths / 100f) }), blur)
            both.asComposeRenderEffect()
        }
    }
}
```

The stage drag: a 7 dp slop in the Main pass, so children keep their taps. It follows the JS `down`, `move`, `up` and `settle`:

```kotlin
// Source: Compose pointer input docs (awaitEachGesture, awaitFirstDown, consume); Main.html lines 553-570
Modifier.pointerInput(engine, flow) {
    val slop = 7.dp.toPx()
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        var startY = down.position.y
        var held = false
        while (true) {
            val event = awaitPointerEvent()
            if (!held && event.changes.size > 1) break        // the JS ignores a gesture with more than one touch
            val change = event.changes.firstOrNull { it.id == down.id } ?: break
            if (!change.pressed) break
            if (!held) {
                if (abs(change.position.y - startY) < slop) continue
                held = true; startY = change.position.y         // the JS restarts the measure here: hand.y = Y(e); dy = 0
            }
            change.consume()
            val g = ((startY - change.position.y) / (size.height * .5f))
                .coerceIn(if (flow.may(-1)) -1f else -.15f, if (flow.may(1)) 1f else .15f)
            engine.grab(g)
        }
        if (held) engine.settle()   // past +-.1 and allowed: haptic and next/back (soft flight); forward but blocked: the nudge
    }
}
```

The migration, inside the existing `restore` (its first two lines are today's code):

```kotlin
// HandsetState: paired() also writes "onboarded"; the migration runs once, so an Unpair (which deletes the binding) keeps it
fun restore(c: Context) {
    stopped.value = state(c).getString("stopped", "").orEmpty()
    agent.value = state(c).getString("agent", ConsentCopy.agentLabel) ?: ConsentCopy.agentLabel
    val prefs = state(c)
    if (!prefs.contains("onboarded") && TokenStore(c.filesDir).readSecret() != null) prefs.edit().putBoolean("onboarded", true).apply()
    onboarded.value = prefs.getBoolean("onboarded", false)
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `Modifier.shadow(elevation)` only | `Modifier.dropShadow` / `innerShadow` with `Shadow(radius, spread, offset)` | Compose UI 1.9.0 [CITED: Shadow reference] | Available, but its radius has no documented CSS mapping; this phase keeps the BlurMaskFilter precedent |
| Layers clip offscreen content to their size | `GraphicsLayerScope.outsets` | Compose UI 1.12.0 [CITED] | Lets flying items keep their shadows |
| `GraphicsLayerScope` with alpha, transforms and `renderEffect` | Adds `colorFilter` and `blendMode` (1.9.0), and `backdropRenderEffect` (1.14.0-alpha03) | 2025-2026 [CITED] | `backdropRenderEffect` is not in 1.13 and is not needed |
| `androidx.compose.ui.platform.LocalLifecycleOwner` | `androidx.lifecycle.compose.LocalLifecycleOwner` | lifecycle 2.8 [ASSUMED] | The codebase already imports the new one |
| A separate scan activity that returns an Intent extra | The camera inside the onboarding's Pair step | This phase | One activity, one guard flag, and no token in an Intent |

**Deprecated or outdated in this codebase after the phase:** `PairScanActivity`, `PairingPage`, the Review route, `AskForNotificationsOnce`, `splashPlays`, `NotificationAsk.due`, `PanelHold.onBound` and `onUnpairs`, `backReturns`, `ConsentCopy.pairingStatus`, and `PairReviewModel` (replaced by an onboarding ViewModel).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | CSS `perspective` + `translateZ` equals a uniform scale P/(P - z) about the perspective origin (the standard projection) | Pattern 2 | Low: the frame pages' numbers agree, and comparing Through1-5 on the emulator would show any difference |
| A2 | A `PreviewView` backed by a `TextureView` inside an `AndroidView` takes the parent `graphicsLayer`'s scale, alpha and RenderEffect | Pattern 7 | Medium: if not, the finder would not fade or blur in flight. Check Code1-5 on the emulator |
| A3 | Compose does not size a `SpanStyle` brush to its span, so the gradient word needs a shader built from the span's rect | Pattern 12 | Low: at worst the gradient spans a wider box, which Welcome's PNG would show |
| A4 | `semantics { paneTitle }` on the current plane makes TalkBack announce each step | Pattern 4 | Low: fall back to a polite live region on the plane's title |
| A5 | `BoxWithConstraints` and lazy layouts throw on intrinsic queries | Pitfall 6 | Low: avoided by construction |
| A6 | Android's letter-spacing does not add a trailing space the way CSS does | Pitfall 10 | Low: an offset of a few pixels |
| A7 | The Font Awesome names of the 23 new paths: bolt, circle-check, plug, arrow-right, gear, circle-info, ellipsis-vertical, bell, qrcode, video-slash, circle-xmark, spinner, check, laptop, mobile-screen, hand-pointer, clock (solid), power-off, wifi, clock (regular), forward, compass, comment | Pattern 12 / records | Low: the names only matter for PROVENANCE and the drawable names; the path data is the design's |
| A8 | Freezing the preview with `getBitmap()` at found and bad, instead of keeping it live, matches the owner's intent | Pattern 7 | Low: the design's stand-in is a still picture |
| A9 | Done's Explore FSB holds 1.4 s before Overview under both normal and reduced motion | Pattern 9 | Low |
| A10 | The rail mirrors to the left in Arabic and Hebrew (Compose's default for `CenterEnd`) | Open Question 5 | Low |
| A11 | The server also enforces single use of a pairing token, so the per-process `PairingPayload.consume` is not the only replay guard | Security | Medium: if not, a scan again after process death within 60 s could reuse a token. The server is out of scope |
| A12 | `CLOCK_TICK` is an acceptable stand-in for the JS 15 ms vibration on step moves (`SEGMENT_TICK` needs API 34) | Pattern 5 | Low |
| A13 | The live preview should fill the finder (FILL_CENTER), not copy the stand-in's 380 x 380 offset box | Pattern 7 | Low: a one-line layout change |
| A14 | A `PreviewView` without a `CameraController` does not consume touches, so the stage drag works over the finder | Pattern 7 | Low: if it does consume them, set `Modifier.pointerInteropFilter { false }` on the `AndroidView` |
| A15 | Android 14 and later scale large sp sizes non-linearly | Pattern 6 | Low: the fit measures whatever text height results |
| A16 | On the AVD (1080 x 2400 px at 420 dpi), `adb shell wm density 320` with `wm size 768x<(832 + status + navigation bar dp) x 2>` gives 384 x 832 dp inside the bars, with the bar heights read from `dumpsys window` | Environment / D-23 | Low: the executor measures the insets first; reset with `wm size reset` and `wm density reset` |

## Open Questions (RESOLVED)

All nine were resolved on 2026-12-22 by adopting the recommendation below. Each answer names where it was adopted.

1. **How does a failed USB pairing end?**
   - What we know: `pairFailed` is set only for Wi-Fi, and the design's lost state is Wi-Fi specific.
   - What's unclear: what Allow shows over the cable when no binding arrives.
   - Recommendation: in `busy`, move to `expired` ("This code expired. Ask for a new one.", Scan a fresh code) once `now > qr.exp` plus a 5 s grace has passed without a new binding, for both purposes. `lost` stays Wi-Fi only.
   - RESOLVED: adopted as UI-SPEC R-1 (Allow, D-16); built in the Allow plan.
2. **Back when the onboarding was opened at Pair or Access from the panel.** D-19 says Back moves to the step before, and returns to the panel from the first step. Recommendation: read "first step" as Welcome, the design's first, so the order is Pair, Access, Welcome, then the panel. If the owner meant the entry step, `BackHandler` changes in one line.
   - RESOLVED: adopted as UI-SPEC R-2 (System Back); built with the stage and the routing plans.
3. **A live or a frozen camera picture after found.** Recommendation: frozen (A8).
   - RESOLVED: adopted as UI-SPEC R-3; built in the Pair plan.
4. **Explore FSB under reduced motion.** Recommendation: the light-up is instant, and the 1.4 s hold stays (A9).
   - RESOLVED: adopted as UI-SPEC R-4; built with Done.
5. **The rail in right-to-left languages.** Recommendation: mirror it with the layout (A10). The flights have no direction to mirror.
   - RESOLVED: adopted as UI-SPEC R-5 (and UD-12); built with the stage.
6. **A phone-to-phone transfer that carries `onboarded`.** Recommendation: leave the "handset" prefs as they are, since D-18 names them. A transferred phone lands on Overview, whose "FSB is off" card leads to Pair. Raise it with the owner only if they want the onboarding on a moved phone.
   - RESOLVED: adopted; the "handset" prefs stay as they are (12-01 threat T-12-03).
7. **When the Access step's Notifications switch shows on.** D-14 says "granted and notifications are enabled". The Settings tab's switch also requires that the Agent channel is not blocked (`agentNotificationAllowed`, SettingsTab.kt line 509). Recommendation: reuse `agentNotificationAllowed`, so the two switches always agree.
   - RESOLVED: adopted as UI-SPEC R-6 and UD-19; built with Access.
8. **What API 30 draws without blur.** At rest, the next plane sits at d = 1 with opacity .09 and blur 12. Without RenderEffect, API 30 would show a sharp, faint copy of the next step in the middle of the screen. Recommendation:
   - fade blurred items on API 30: alpha x `clamp(1 - (blur - 2) / 6, 0, 1)`, so anything blurred past 8 dp is not drawn;
   - keep it a pure function with a unit test;
   - log the visual check in DEVICE-GAP.md, since no API 30 image is installed;
   - optionally desaturate with `GraphicsLayerScope.colorFilter` there [ASSUMED: honoured on API 30].
   - RESOLVED: adopted as UI-SPEC R-7 and UD-13; the visual check is logged in DEVICE-GAP.md.
9. **Requirement notes.** Add dated notes under OS-PHONE and TS-CONSENT (see Phase Requirements), with no status change.
   - RESOLVED: adopted; the records plan adds the dated notes and leaves both requirements ticked.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| JDK | Gradle build | yes | OpenJDK 17.0.15 (Homebrew) | — |
| Android SDK platforms | compileSdk 37 minor 2, targetSdk 36 | yes | android-36, android-37.2 (also 34, 35) | — |
| Build-tools | AGP | yes | 36.0.0 | — |
| Gradle wrapper | build | yes | 9.6.0 distribution cached | — |
| Node | `check-forbidden.mjs` before `testDebugUnitTest` | yes | v25.9.0 | — |
| adb | D-23 emulator install | yes | platform-tools on PATH | — |
| Android emulator and AVD | D-23 checks | yes; the binary is at `~/Library/Android/sdk/emulator/emulator`, not on PATH | `Medium_Phone_API_35` (folder `Medium_Phone.avd`): google_apis_playstore API 35, 1080 x 2400 at 420 dpi, back camera `virtualscene` [VERIFIED: config.ini] | — |
| A camera that can read a code on the emulator | Pair step checks | yes: Phase 11 read three made-up cards with the emulator's camera [VERIFIED: DEVICE-GAP.md line 703] | — | — |
| An API 30 system image | the API 30 path (no RenderEffect) on a device | no | — | Pin the API gate in a unit test and log the check in DEVICE-GAP.md, as CLAUDE.md's "log and continue" says. Installing an image needs the owner's approval |
| ctx7 CLI | documentation lookups | no | — | Official docs fetched directly |
| The owner's S24 | real-phone checks | not to be used without the owner | — | The DEVICE-GAP.md list |

**Missing dependencies with no fallback:** none.
**Missing dependencies with fallback:** the API 30 image (a source pin plus a logged gap).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | JUnit 4.13.2, local JVM unit tests, with `unitTests.isReturnDefaultValues = true` and the `fsb.repo.root` system property for reading source and design files [VERIFIED: build.gradle.kts lines 32, 61] |
| Config file | `android/app/build.gradle.kts` (no separate config) |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.Onboarding*'` |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest`: 1,533 tests in 137 classes, about 24 s of test time at the last run, plus Gradle and `checkForbidden` [VERIFIED: build/test-results] |

### Phase Requirements (decisions) to Test Map
| Decision | Behaviour | Test Type | Automated Command / Check | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| D-01 | Overview Pair, the unpaired scan button and Pair again open at Pair (at Access when FSB is off); Guided setup opens at Welcome; `PairScanActivity` is gone | unit + source pin | `ShellScreenTest` (the entry function); `OnboardingWiringTest` (the ControlPanel, HelpScreen and Stopped wiring; no `PairScanActivity` file or manifest entry) | partly (rewrite) |
| D-02 | Onboarding until Done or Skip, then Panel, paired or not; Unpair lands on Panel; a bound phone never sees it | unit | `ShellScreenTest`: the truth table over (stopped, onboarded or bound, opened, panelRequested). `HandsetStateTest`: the migration, with `MemoryPrefs` and a temporary `filesDir` holding a binding | rewrite / Wave 0 |
| D-03 | Explore FSB: "FSB is running", the 1.4 s light-up, then Overview | unit + emulator | `OnboardingFlowTest` (the opened state, then close); the emulator against the DoneOpen and DoneOpenLight PNGs | Wave 0 |
| D-04 | Deep review and the verifier | process | `/gsd-code-review`, then the verifier | — |
| D-05 | Sizes, colours, words and timings from the HTML | parity + emulator | `OnboardingParityTest` parses Main.html and LiveLight.html (the `.ob` variables, the engine's constants, the timings); the emulator against every state's PNG at 384 x 832 | Wave 0 |
| D-06 | Fonts: system sans, Monospace, Poppins for the wordmark, the `ic_agent` B | source pin | `OnboardingWiringTest`: no new `res/font` entries; the mark uses `wordmarkFonts()` and `R.drawable.ic_agent` | Wave 0 |
| D-07 | Two palettes that follow the appearance | parity | `OnboardingParityTest` (both variable lines equal `OnboardingTokens`) | Wave 0 |
| D-08 | The engine's constants and curves | unit + golden | `OnboardingCameraTest` (formulas, `inOut`, `out`, delays, durations, follow, vanishing step, drag clamp). `OnboardingFramesTest` (every inline triple in Through1-5, Code1-5, SwipeHalf, SwipeBlocked, plus the bloom's opacity and scale) | Wave 0 |
| D-09 | Calm: fades, no loops | unit + pin + emulator | `OnboardingCameraTest`'s calm branch; a pin that the loops are gated on `calm` and that `areAnimatorsEnabled` is read on resume; the emulator with the animator scale at 0 | Wave 0 |
| D-10 | No scrolling; the fit matches the Small exports | unit + emulator | `OnboardingFitTest`, or additions to `OneScreenTest`: `fitSize` with stubbed heights reproduces .923 at 312 and .741 at 404.9. The emulator at 360 x 640 against the Small PNGs | Wave 0 |
| D-11 | Android's screens are not drawn; no toast | source pin | `OnboardingWiringTest`: the intents `ACTION_ACCESSIBILITY_SETTINGS` and `ACTION_APPLICATION_DETAILS_SETTINGS`; no "Restricted settings allowed" string | Wave 0 |
| D-12 | The state machine and the rail labels | unit | `OnboardingFlowTest`: `needs`, `may`, `reach`, `go`, `next`, `back`, skip and `slideTo`; the 2.2 s nudge; the rail's `say` strings for every (step, at, skipped) | Wave 0 |
| D-13 | Welcome as drawn | emulator | The Welcome, WelcomeLight and SmallWelcome PNGs | — |
| D-14 | Access: seeing FSB on, the settings intents, the notifications switch | unit + pin | `NotificationAskTest` (reuse of `serviceEnabled`; `due` gone); a pin on the `LifecycleEventEffect(ON_RESUME)` re-read; the emulator against AccessOn | rewrite |
| D-15 | The camera in the finder: COMPATIBLE, 1080p QR, 30 failures, the states | pin + emulator | `OnboardingWiringTest` pins `ImplementationMode.COMPATIBLE`, `FORMAT_QR_CODE`, `Size(1920, 1080)`, `PairingPayload.parse`, the unbind path and the scanner's `close()`. `OnboardingFlowTest` covers the scan transitions. The emulator runs the Scan pages with a QR placed in the virtual scene | Wave 0 |
| D-16 | Allow: Wi-Fi or USB, the countdown, `beginPair` returning a Boolean, Paired, lost and expired | unit + pin | `OnboardingFlowTest`: the pair transitions, including `bound` with the version (not the version alone) and the countdown reaching 0. A pin that `fun beginPair(...): Boolean` returns false on `consume`. `PhoneDesignTest`'s `secondsRemaining` stays | Wave 0 |
| D-17 | Done's facts; the version line at .3em; `VersionLine` untouched | unit + pin | A `Dates.monthDay` test ("Feb 19" in English, the system's order elsewhere); `PhoneDesignTest`'s pin unchanged | partly |
| D-18 | Three shell screens; `onboarded` set by Done and by any pairing; a binding counts | unit | `HandsetStateTest`: `paired()` writes the flag; the restore migration; never `.clear()` | rewrite |
| D-19 | Back steps back; the first step returns to the panel or leaves | unit + pin | `OnboardingFlowTest.back`, plus a pin on the `BackHandler`'s enable condition | Wave 0 |
| D-20 | Guards: the camera flag moved with the same rules; `panelShown` false; no `PairScanActivity` in the service | pin | Updated pins in `NotificationAskTest`, `AppAccessStopsTest`, `VaultSafetyTest` and `ScreenCaptureTest`. A new pin on the flag: set before the launch, cleared on focus, cleared on destroy, the saved keys | rewrite |
| D-21 | 14 languages; dead strings gone; names kept | unit | `LanguagesTest` (every check, including line 54's leftover-key check); a test over the `onboarding_*` keys that "Wi-Fi", "USB" and "node" stay as written (Pitfall 14) | rewrite |
| D-22 | Icons converted and credited; PROVENANCE lists them | unit | A test that each new Font Awesome `ic_*` drawable's first comment is the credit line, as Phase 11's are. `LicencesTest` needs no change (see the inventory) | Wave 0 |
| D-23 | Emulator comparisons at 384 x 832 and 360 x 640 | manual (emulator) | `adb shell wm density` and `wm size` (A16); compare with the PNGs in `.context/onboarding-design/FSB for Android onboarding/screens/{dark,light}/` (74 pictures: 46 dark, 28 light) | — |
| Security | No token in Bundles or logs | pin | `OnboardingWiringTest`: no `rememberSaveable` of `ParsedQr` or the token, and no log of the raw value in the scanner | Wave 0 |

### Sampling Rate
- **Per task commit:** the touched classes, with `--tests`. Each class runs in seconds; Gradle's startup dominates.
- **Per wave merge:** `cd android && ./gradlew :app:testDebugUnitTest`.
- **Phase gate:** before `/gsd-verify-work`:
  1. the full suite is green;
  2. `./gradlew :app:assembleDebug` succeeds;
  3. the D-23 emulator comparison is done: dark and light states and the Small set.

### Wave 0 Gaps
- [ ] `shell/OnboardingCameraTest.kt`: the engine's formulas, tweens, delays, vanishing point, follow, drag clamp and calm branch (D-08, D-09)
- [ ] `shell/OnboardingFramesTest.kt`: parse the inline triples from the frame pages and check `z()` and `look()` against them (D-08)
- [ ] `shell/OnboardingParityTest.kt`: the constants and both `.ob` variable sets from the HTML, in the style of `BrandFoldParityTest` (D-05, D-07)
- [ ] `shell/OnboardingFlowTest.kt`: the state machine, rail labels, scan and pair transitions, and Back (D-12, D-15, D-16, D-19)
- [ ] `shell/OnboardingWiringTest.kt`: source pins for the camera, intents, guards, API gate and the token's place (D-06, D-11, D-15, D-20, security)
- [ ] Extend `HandsetStateTest` (onboarded, the migration) and rewrite `ShellScreenTest`'s routing (D-02, D-18)
- [ ] Read the design files with the existing `repoFile` pattern (the `fsb.repo.root` property), as `BrandFoldParityTest` and `ShellScreenTest` do

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (device pairing) | One-time token, 60 s code expiry, `PairingPayload.consume`, pinning the Wi-Fi certificate's fingerprint. Unchanged by this phase |
| V3 Session Management | yes | The 60-day binding in `TokenStore`, excluded from backup and transfer; Unpair revokes it. Unchanged |
| V4 Access Control | yes | The agent is refused while FSB's screens or its permission asks show (`deviceUiVisible`, `ownScreen` CLOSED). Touches in the permission controller are classified as `PermissionGrant` [VERIFIED: EffectClassifier.kt] |
| V5 Input Validation | yes | The QR is untrusted input. `PairingPayload.parse` checks the token (`[A-Za-z0-9_-]{1,128}`), the expiry, the dial allow-list and the 43-character fingerprint; `lanHost` accepts private IPv4 only |
| V6 Cryptography | no new crypto | The existing TLS fingerprint pinning for Wi-Fi; nothing hand-rolled |
| V7 Errors and Logging | yes | The scanner logs only exception class names, as `PairScanActivity` does (line 208); never the raw QR or the token |
| V8 Data Protection | yes | The token stays in a ViewModel: not in saved state, Intents or files, except `PendingPair`, which is excluded from backup and transfer. The frozen camera frame stays in memory only. `ConsentActivity` blanks its recents preview |

### Threat Summary for this phase

| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| The agent taps "Allow" in the camera permission dialog, or acts on App info opened from the finder | Elevation of privilege | `ConsentActivity.awaitingCameraPermission` is set before the launch and cleared only on focus after a result, on destroy, or through saved state. `privateSurfaceWords`, `ownScreen` and `deviceUiVisible` read it (Pattern 8). Touches in the permission controller are `PermissionGrant` effects |
| The agent drives the onboarding itself (presses Allow pairing, Skip or Explore FSB) | Elevation of privilege | The onboarding lives in `ConsentActivity`. `showing` makes `deviceUiVisible()` true, and `panelShown` false makes `ownScreen()` CLOSED, so agent calls are refused and the agent cannot leave the screen. The person's own touches in FSB do not pause the agent (`localApproval`) |
| A hostile QR names an attacker's computer on the LAN | Spoofing | Allow shows the address with "Check that it's your computer's address." `lanHost` accepts private IPv4 only, the fingerprint pins the certificate, and the person must press Allow pairing |
| A crafted QR with oversized or malformed fields | Tampering / DoS | `parse` rejects it; the step shows "bad" and stops analysis until Scan again. `STRATEGY_KEEP_ONLY_LATEST` bounds the work, and the raw value is never drawn |
| A replayed or reused token | Spoofing | `consume(token)` refuses a used token in this process: `beginPair` returns false and D-16 shows "expired". The 60 s expiry bounds the window; A11 covers the server side |
| The token or the camera picture leaking | Information disclosure | The token stays in a ViewModel and is never logged. Agent requests are refused while FSB's own screen shows. The recents preview is blanked. The frozen frame is a memory bitmap, released when the step leaves |

## Sources

### Primary (HIGH confidence)
- Repository code read in this session:
  - shell: `ConsentActivity.kt`, `PairScanActivity.kt`, `ShellScreen.kt`, `HandsetState.kt`, `NotificationAsk.kt`, `OneScreen.kt`, `ProductUi.kt`, `BrandFold.kt`, `BrandFoldSplash.kt`, `CardScanScreen.kt`, `SettingsTab.kt`, `Dates.kt`, `OverviewTab.kt`, `ControlPanel.kt`, `HelpScreen.kt`, `ConsentCopy.kt`, `OpenSourceLicences.kt`, `LicencesDialog.kt`;
  - indicator: `CssMotion.kt`, `PillPainter.kt`;
  - service and bridge: `PhoneAccessibilityService.kt`, `TokenStore.kt`, `PairingPayload.kt`, `PendingPair.kt`, `OwnScreen.kt`, `EffectClassifier.kt`;
  - build and resources: `AndroidManifest.xml`, `build.gradle.kts`, `check-forbidden.mjs`, the backup and data extraction rules, `values*/strings.xml`;
  - the tests named above.
- `design/fsb/onboarding/html/Main.html` (CSS, markup, script), `LiveLight.html`, the Small pages, Through1-5, Code1-5, SwipeHalf, SwipeBlocked, `screens.csv`; `design/fsb/PROVENANCE.md`.
- Local Android SDK sources (android-34):
  - `View.setSystemGestureExclusionRects`: the 200 dp limit, line 12051;
  - `RenderEffect`, lines 85 and 192-199;
  - `ColorMatrix.setSaturation`, lines 234-241;
  - `ValueAnimator.areAnimatorsEnabled`, lines 396-411;
  - `Choreographer`'s time base, lines 691-715.
- `platforms/android-36/data/api-versions.xml`:
  - `HapticFeedbackConstants` CONFIRM, REJECT and GESTURE_START since 30; CLOCK_TICK since 21; SEGMENT_TICK and TOGGLE_ON since 34;
  - `RenderEffect` since 31, `setSystemGestureExclusionRects` since 29, `areAnimatorsEnabled` since 26.
- AOSP `libs/hwui/pipeline/skia/RenderNodeDrawable.cpp` (android.googlesource.com, main): the image filter is applied to the layer snapshot, which is drawn under `setViewProperties`' matrix.
- androidx `compose/animation/animation-core/.../InfiniteTransition.kt` (androidx-main): `skipToEnd()`, then suspend while the duration scale is 0.
- https://developer.android.com/reference/androidx/camera/view/PreviewView: `getPreviewStreamState`, `getBitmap`, `setImplementationMode`.
- https://developer.android.com/develop/ui/compose/touch-input/pointer-input/understand-gestures: hit testing by z-index, the passes, consumption.
- https://developer.android.com/reference/kotlin/androidx/compose/ui/graphics/GraphicsLayerScope: `renderEffect`, `colorFilter`, `compositingStrategy`, `outsets`, `size`.
- https://developer.android.com/reference/kotlin/androidx/compose/ui/MotionDurationScale
- https://developer.android.com/reference/kotlin/androidx/compose/ui/graphics/package-summary: `asComposeRenderEffect`, `BlurEffect`.

### Secondary (MEDIUM confidence)
- https://developer.android.com/reference/kotlin/androidx/compose/ui/graphics/TransformOrigin: no stated range for the fractions
- https://developer.android.com/develop/ui/compose/graphics/draw/shadows and the `Shadow` reference: the `dropShadow` API; the radius's meaning is undocumented
- https://developer.android.com/develop/ui/compose/text/style-text: span brushes; the size is unstated
- https://developer.android.com/reference/kotlin/androidx/compose/foundation/package-summary: `systemGestureExclusion`, `excludeFromSystemGesture`
- https://www.w3.org/TR/filter-effects-1/: the `blur()` length is the standard deviation; the `saturate()` matrix weights

### Tertiary (LOW confidence)
- None relied on.

## Metadata

**Confidence breakdown:**
- **Standard stack: HIGH.** No new packages; the versions were read from the build and the Gradle cache.
- **Architecture:**
  - HIGH for the engine port, routing, guards and fit: the code and the design were read, and the numbers checked.
  - MEDIUM for a TextureView under transforms, the look of the blur, and what API 30 draws, all pending the emulator.
- **Pitfalls:**
  - HIGH for hit testing, offscreen clipping, reduced motion, the guards and the string inventory, which are documented or verified in source.
  - MEDIUM for letter-spacing and the gradient span.

**Research date:** 2026-12-22
**Valid until:** 2027-01-21 (a stable stack; the design is vendored and pinned)
