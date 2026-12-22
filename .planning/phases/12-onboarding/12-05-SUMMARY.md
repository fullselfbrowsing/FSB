---
phase: 12-onboarding
plan: 05
subsystem: phone-app
tags: [kotlin, compose, onboarding, camerax, mlkit, pairing, motion, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01: Onboarding (scan, agent, found(), scanned(), nextAgent()), ScanState, PairState, OnboardingFlow (ADVANCE_MS, ROLL_*, AGENTS, rolled, paired, FAILED_FRAMES), OnboardingPalette and ObFixed. 12-02: ObMotion, ObTransition and ObItem (always, selected). 12-03: OnboardingHost, OnboardingActions, rememberFlight, Modifier.flies, ObPaneTitle, LocalObActive and the frame loop. 12-04: ObGo with GoState, ObBack, ObSkip, ObNav, ObEyebrow, ObHeading, ObMessage with ObTone, ObGlyph, ObIcon, ObIcons, ObSizes, obText and Modifier.obShadow. 12-06: OnboardingCopy"
  - phase: 11-redesign
    provides: "indicator/CssMotion.kt (CubicBezier, Keyframes, skiaRadius, shadowSigma, FloatTransition, ColorTransition); ProductUi.kt LeftToRight; CardScanScreen.kt's CardCamera binding and FRAMES; PairScanActivity's QR analysis; PairingPayload.parse; HandsetState.pairFailed and bindingVersion"
provides:
  - "OnboardingModel.kt: CameraAnswer(granted, forGood) and OnboardingModel (scanned, frozen, cameraAnswer, flow; read, freeze, releaseFrame, cameraAnswered, takeCameraAnswer, allow, paired, forget, reset)"
  - "ObMotion: FINDER, BEAM_MS/BEAM_TRAVEL/beamY, RECOIL_*/recoil -> Recoil, GLITCH_*/glitch -> Glitch, CAM_*/camBlur/camScale"
  - "OnboardingScanner.kt: FinderSizes (with FinderCorner CORNERS), ScannerHandle (view, streamingAt, frame()), Finder(scan, frame, handle, calm, onCode, onFailed, modifier)"
  - "OnboardingPair.kt: PairStep(host, model, actions), with the private AgentBar, Monogram and PairNote"
  - "OnboardingScreen.kt: OnboardingActions.askCamera and cameraSettings; OnboardingHost.resting and OnboardingHost.leaving"
affects: [12-06, 12-07, 12-08, 12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A token read off a camera lives only in a ViewModel's snapshot state, never in saved state, an Intent or a log"
    - "The camera is composed only inside the element that shows it, only on the plane in focus and only while a scan is live; leaving freezes its picture first through a host hook"
    - "A one-shot answer from the activity (the camera question) is a model field taken once by a LaunchedEffect keyed on it"
    - "A CSS transition that continues across an element swap (live picture to frozen frame) runs on a wrapper both share, timed from a handle's snapshot clock"
    - "A loop that the design runs on setInterval keeps an absolute schedule from its start, however long each turn takes"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScanner.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt

key-decisions:
  - "OnboardingModel.paired is false until allow has sent a code, so a phone already bound before the scan never reads as paired"
  - "The whole finder recoils at a bad code, its fill and border too, because .finder.no animates the .finder element itself"
  - "The camera blur-in runs on a wrapper shared by the live preview and the frozen frame, timed from ScannerHandle.streamingAt, so a code read early keeps sharpening as the design's transition does"
  - "The ML Kit client is made with the camera's DisposableEffect, as CardCamera makes its reader, so it is always closed"
  - "The agent roll keeps the design's setInterval schedule, a turn every 1.8 s from its start, not 1.8 s after each roll"
  - "kick() marks the host not resting at once, so a wait for rest that starts before the frame loop's first frame does not see a stale true"
  - "A decoded code or a camera failure applies only while Pair is current and the scan is live"

patterns-established:
  - "Pair pins: OnboardingWiringTest reads OnboardingPair.kt, OnboardingModel.kt and OnboardingScanner.kt without comments and pins the activity's camera actions, the model's hold on the code, the leave and rest hooks, and the scanner's release"
  - "Finder parity: OnboardingParityTest parses each FinderSizes value and each corner's place, sides and read transform from its rule in Main.html"

requirements-completed: []

# Metrics
duration: 38min
completed: 2026-12-22
---

# Phase 12 Plan 05: Pair Summary

**Pair scans the agent's pairing QR inside the design's finder, with CameraX and bundled ML Kit, and keeps the token in an in-memory ViewModel only.**
- **Camera.** The camera runs only on the plane in focus while a scan is live. A read, a bad code or a step away freezes the picture so it flies, and the camera is unbound at once.
- **Camera permission.** The question and App info go through the activity's two new actions. The step never asks for a permission itself.
- **Motion.** The beam, the recoil, the monogram's glitch, the blur-in and the agent roll are the CSS's, and stop when calm.

## Performance

- **Duration:** about 38 min
- **Started:** 2026-12-22T16:55Z
- **Completed:** 2026-12-22T17:33Z
- **Tasks:** 3 of 3
- **Files:** 4 created, 5 modified

## Accomplishments

### The model and the Pair motions (Task 1)

- **OnboardingModel.** It holds the pairing code. The code lives only in `scanned`, a snapshot state in a ViewModel, and there is no saved state.
  - **`read(raw, now)`.** The code goes through `PairingPayload.parse`. A good code is kept and clears `pairFailed`. A refused code leaves everything as it was.
  - **`allow(...)`.** It keeps `authorizePair()`'s order: no code or out of time is Expired, with nothing called. Otherwise it records `sent`, then either saves the pending pair or begins it.
  - **`paired(bound, version)`.** It is true only once a code was sent.
  - **The rest.**
    - `freeze` and `releaseFrame` hold and drop the frozen frame.
    - `cameraAnswered` and `takeCameraAnswer` deliver the activity's answer once.
    - `forget` and `reset` drop the code; `onCleared` calls `reset`.
- **ObMotion.**
  - **`FINDER`:** .25 s `ease`.
  - **`beamY`:** 0 to 200 and back over 1.8 s `ease-in-out`, alternating.
  - **`recoil`:** 550 ms. The x and z keyframes are taken under perspective 700, which blends in from none, and give a scale and an x.
  - **`glitch`:** 560 ms, with `steps(12, end)` applied per keyframe interval, in integer milliseconds.
  - **`camBlur` and `camScale`:** the `.cam` transitions, timed from the moment the preview streams.
  - **When calm,** each one returns its CSS base value.

### The finder (Task 2)

- **FinderSizes.** Every metric from lines 89-104 and 298-300. The four corners are a `FinderCorner` list: place, quarter turn, and read move and turn.
- **Finder.**
  - **The box.** 286 high, 14 below the note, with a 1 dp border at radius 16 and the near-black fill. Its content is clipped inside the border at radius 15.
  - **Picture and ghost.** The live preview shows only when the plane is in focus and the scan is live. Otherwise the frozen frame shows for Live, Found and Bad, and the ghost QR shows where there is no picture.
  - **Camera message.** It shows for Off and Shut.
  - **Corners.** A drawn band in four turns: white, or green with the read transforms, over .25 s `ease`. The border goes from `line` to `primary` with them.
  - **Beam.** Its two glows sit under it, last listed first, with Skia radii taken in px.
  - **Recoil.** It plays once when Bad is entered.
  - **TalkBack.** It hears only the camera message.
- **ScannerView.**
  - **Preview and frames.** A `PreviewView` in COMPATIBLE mode, FILL_CENTER, hidden from TalkBack. 1080p frames, the latest only, on one thread.
  - **Binding.** As CardCamera does it: on layout, inside `runCatching`, to the activity's lifecycle.
  - **Reading.** QR codes only. The first code, good or bad, latches the scanner. Thirty failed frames in a row latch it as a failure.
  - **Logging.** Only an error's class name is logged, at the 1st and 30th failure.
  - **onDispose.** It unbinds, closes the scanner, shuts the executor down and clears the handle.
- **ScannerHandle.** `frame()` reads the preview's bitmap on the UI thread. `streamingAt` records the first STREAMING time.

### The Pair step and the host's hooks (Task 3)

- **PairStep.** Eyebrow, heading, agent bar (flying with its shadow), note, finder (`always`, selected while Found), the 32-high `.say` slot, then Back, the primary button and Skip, at the design's k values.
  - **P1-P7.** Each state swaps its button and message at once, as the plan's table gives them.
  - **Scan code, Scan again and Try again.** Each goes live when the camera is granted, and calls `actions.askCamera()` when it is not.
  - **The camera answer.** It is taken once, and only while Pair is current: Live, Shut or Off.
  - **On resume.** If Pair is current and the scan is Off or Shut, a camera granted in the meantime goes live.
  - **A good code.** It freezes the frame, reads into the model, marks the scan Found and plays `CONFIRM`.
  - **A bad code.** It freezes the frame and goes to Bad, with no haptic.
  - **A camera failure.** It releases the frame and goes to Fail.
  - **The advance.** 900 ms after a read, if Pair and Found still stand. "Code read" moves on at once.
  - **The frame's life.**
    - Leaving Pair mid-scan freezes the picture.
    - Off Pair, the picture is released once the stage rests.
    - On Pair, it is released whenever the scan shows no picture.
- **AgentBar.**
  - **Box.** The `.bar.ask` box under `lift` and the 30 dp `faint` glow.
  - **Monogram.** It glitches during a roll, and blurs only from API 31, with 8 dp outsets.
  - **Name.** Left to right in every language, on one line.
  - **Phrase.** It wraps only when a translation is too long.
  - **Roll.** Every 1.8 s while Pair is current, the scan is idle and motion is not calm. The name unscrambles on the design's 34 ms ticks.
  - **TalkBack.** It reads only the phrase.
- **PairNote.** The circle-info, 2 down in `primary`, and the note in `muted`.
- **OnboardingScreen.kt.**
  - `OnboardingActions` gains `askCamera` and `cameraSettings`.
  - `OnboardingHost` gains `resting` and the `leaving` hooks:
    - `resting` is false from a kick until the engine rests.
    - The `leaving` hooks are called before a step change applies.

## Task Commits

1. **Task 1: OnboardingModel and the Pair motions**: `e857de4` (feat)
2. **Task 2: The finder, with CameraX and ML Kit inside it**: `eb3a360` (feat)
3. **Task 3: The Pair step and the host's hooks**: `bf9ccbc` (feat)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs). STATE.md and ROADMAP.md are left to the orchestrator.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt` (122 lines): the ViewModel that holds the code, the frozen frame and the camera answer.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScanner.kt` (534 lines): FinderSizes, ScannerHandle, Finder and the private ScannerView.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt` (363 lines): PairStep, AgentBar, Monogram and PairNote.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt` (201 lines): nine model tests.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt`: Recoil, Glitch and the finder, beam, recoil, glitch and camera motions.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`: the two camera actions, `resting` and `leaving`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt`: the beam, recoil, glitch and blur-in.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt`: `finderMetricsAndPairMotionAreTheCss`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`: `pairAsksThroughTheActivityAndKeepsTheTokenInTheModel`.

## Decisions Made

- **FinderSizes has more than the plan lists.** It also holds:
  - `BORDER`;
  - the video-slash's 32.5 x 26;
  - the beam's height, radius and two glow blurs;
  - the `CORNERS` list.
  The parity test parses each of them from the CSS, so the drawing has no bare numbers.
- **The corners are one path, turned.** They are a's band, a quarter circle of 6 outside and 3 inside, turned 90, 180 and 270 degrees about the box's centre. The parity test checks that each corner's two bordered sides match its quarter.
- **The live preview fills the finder.** It does not copy the design's 380 x 380 stand-in picture (UI-SPEC "Camera preview", A13). The blur-in's scale is taken about the finder's centre.
- **One frame clock per motion.** The recoil, the beam's sweep and the blur-in each run their own `withFrameMillis` loop, only while they move. The beam's loop runs only while the camera does.
- **The monogram's blur gets its own outsets.** 8 dp, enough for the glitch's 2.2 dp blur, set only while it blurs (UD-14's reason, at the monogram's scale).
- **The name stays where the design puts it.** It is not stretched to the column, so in right-to-left it sits next to the monogram while it reads left to right.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] `paired()` is false until a code was sent**
- **Found during:** Task 1
- **Issue:** The plan's `paired(bound, version) = OnboardingFlow.paired(bound, version, sent)` starts with `sent = -1`. So a phone already bound, at any version of 0 or more, reads as paired before Allow has sent anything.
- **Fix:** `paired` is `sent >= 0L && OnboardingFlow.paired(...)`. 12-07 calls it only while Busy, after `allow` has set `sent`. Tested in `allowRecordsTheVersionBeforeBeginning`.
- **Files modified:** OnboardingModel.kt, OnboardingModelTest.kt
- **Commit:** e857de4

**2. [Rule 1 - Bug] The whole finder recoils**
- **Found during:** Task 2
- **Issue:** The plan puts the recoil on an inner layer under the border. But `.finder.no` (line 222) animates the `.finder` element itself, so its fill and border move and scale with it.
- **Fix:** The recoil's `graphicsLayer` wraps the box's fill, content and border, inside the flight's own layer.
- **Files modified:** OnboardingScanner.kt
- **Commit:** eb3a360

**3. [Rule 1 - Bug] The blur-in carries over to the frozen frame**
- **Found during:** Task 2
- **Issue:** The plan puts the blur-in on the `AndroidView`'s layer. A code read in the first 1.1 s would then swap a blurred, scaled preview for a sharp frame. In the design, the same `.cam` element keeps transitioning to `.cam.sharp` across live, found and bad (lines 214-215 and 650).
- **Fix:**
  - The picture sits in a wrapper whose layer takes `camScale` and `camBlur`. The wrapper holds either the preview or the frozen `Image`.
  - Its clock is `ScannerHandle.streamingAt`, which is snapshot state. So `ScannerView` no longer takes `calm`.
  - A frame frozen before any stream is drawn sharp.
  - The frame loop runs 1,250 ms after streaming starts, as planned.
- **Files modified:** OnboardingScanner.kt
- **Commit:** eb3a360

**4. [Rule 1 - Bug] The ML Kit client is made eagerly**
- **Found during:** Task 2
- **Issue:** The plan's lazily made scanner would be made on the analysis thread. A frame already past the `gone` check can make it after `onDispose` has checked `isInitialized()`. That client would then never be closed.
- **Fix:** The client is made at the start of the `DisposableEffect`, as CardCamera makes its reader, and `onDispose` always closes it.
- **Files modified:** OnboardingScanner.kt
- **Commit:** eb3a360

**5. [Rule 2 - Missing critical functionality] The scanner cannot fail twice or crash on a frame**
- **Found during:** Task 2
- **Issue:** The plan's bind failure calls `onFailed()` unless `gone`, separately from the frame latch. A frame that throws synchronously in `process` would also leak its image and skip the failure count (T-12-21).
- **Fix:**
  - The bind failure also takes the latch, so `onFailed` runs at most once.
  - `process` is wrapped: a synchronous throw closes the image and counts as a failed frame on the main thread.
  - `gone` and `latched` are `AtomicBoolean`s, since the analyzer reads them on its own thread.
- **Files modified:** OnboardingScanner.kt
- **Commit:** eb3a360

**6. [Rule 2 - Missing critical functionality] The preview's own view is hidden from TalkBack**
- **Found during:** Task 2
- **Issue:** `clearAndSetSemantics { }` on the `AndroidView` clears the Compose node. The embedded `PreviewView` still has its own accessibility node (UD-9).
- **Fix:** The `PreviewView` sets `IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS`.
- **Files modified:** OnboardingScanner.kt
- **Commit:** eb3a360

**7. [Rule 1 - Bug] The agent roll keeps the design's schedule**
- **Found during:** Task 3
- **Issue:** The plan's "waits ROLL_MS" after each roll gives a turn every 1.8 s plus the roll, about 2.4 s. The design's `turn` is `setInterval(..., 1800)` (line 674), a turn every 1.8 s, as UI-SPEC "Loops" says.
- **Fix:**
  - The roll waits for `began + n * ROLL_MS` on `System.nanoTime()`.
  - The old name stays until the first 34 ms tick (line 616).
  - A `finally` clears the scramble and the glitch when the roll stops.
- **Files modified:** OnboardingPair.kt
- **Commit:** bf9ccbc

**8. [Rule 1 - Bug] `kick()` marks the host not resting at once**
- **Found during:** Task 3
- **Issue:** If only the frame loop set `resting = false` after `receive()`, a step change would recompose Pair first. Its "wait for rest" would then start while `resting` was still true from before, and release the frame before the flight.
- **Fix:**
  - `kick()` sets `resting = false` before it sends.
  - The loop also sets it after `receive()`, and sets it to true when the engine rests.
- **Files modified:** OnboardingScreen.kt
- **Commit:** bf9ccbc

**9. [Rule 2 - Missing critical functionality] A code or a failure applies only to a live scan on Pair**
- **Found during:** Task 3
- **Issue:** An ML Kit callback is asynchronous. A late code must not freeze a frame or change a scan that is no longer live.
- **Fix:** `onCode` and `onFailed` return early unless Pair is current and the scan is Live. The scanner's `gone` flag already guards the usual case.
- **Files modified:** OnboardingPair.kt
- **Commit:** bf9ccbc

**Additions within the plan's scope:**
- **`ObMotion.FINDER`,** the finder's .25 s `ease` (line 213).
- **A ninth model test,** `theFrameIsHeldAndLetGo`.
- **More checks in the motion test:** early-recoil blending, more glitch steps, and the API-independent blur-in.
- **More wiring pins:** the hook order in `update()`, rest, and the scanner's release.

## Issues Encountered

- **One test-fixture failure in Task 1.**
  - **The failure.** The first run failed 2 of 37 tests with an NPE in a `Proxy` ImageBitmap's `equals`: Compose's structural policy compares the stored bitmap, and the proxy answered null.
  - **The fix.** The fixture's handler now answers `equals`, `hashCode` and `toString`. No production code changed.
- **Fast Gradle runs.** The guarded runs reported 2 s and 4 s. Each time, the class files, the APK and the test XML timestamps were checked: each run had compiled, tested and assembled fresh.

## Verification

- **Full build.** `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: BUILD SUCCESSFUL.
  - 146 suites and 1674 tests: 1 skipped, 0 failures, 0 errors. The skip is the existing `LanInteropTest`, which runs only through `scripts/check-lan-interop.mjs`.
  - That is 15 more than 12-04's 1659.
- **Onboarding suites:**
  - Camera 26
  - Copy 4
  - Flow 34
  - Frames 4
  - Model 9
  - Motion 18
  - Parity 11
  - Wiring 8
- **Other suites.** ScreenCaptureTest 5 and HandsetStateTest 10 pass unchanged. ScreenCaptureTest still pins VaultTab.kt as the only `FLAG_SECURE` file.
- **Repo checks.**
  - `node android/check-forbidden.mjs`: clean, 12 needles.
  - `node scripts/check-repo-boundary.mjs`: exit 0.
- **Acceptance greps.**
  - The camera markers in OnboardingScanner.kt: 5.
  - Log lines with `raw` or `token`: 0.
  - `FLAG_SECURE`, `rememberSaveable` or `putExtra` in OnboardingScanner.kt: 0.
  - `rememberSaveable`, `putExtra` or `rememberLauncherForActivityResult` in OnboardingPair.kt: 0. `startActivity(` and `requestPermissions`: 0.
  - `internal fun PairStep`: 1.
  - `val askCamera: () -> Unit` in OnboardingScreen.kt: 1.
  - Banned layouts across `Onboarding*.kt`: 0.
- **Non-vacuity.** Two pins were broken on purpose: `FinderSizes.HEIGHT` was changed from 286 to 285, and the leave hooks were moved after `flow = next`. Exactly the two new tests failed:
  - `finderMetricsAndPairMotionAreTheCss`
  - `pairAsksThroughTheActivityAndKeepsTheTokenInTheModel`
  Both files were restored with `git checkout --`, and the full suite was re-run green.
- **Devices.** The app was not installed or run on a device or emulator, as the run notes ask. That check is 12-10.

## Known Stubs

None blocks this plan's goal, which is the Pair step, its finder and its model.
- **Not hosted yet.** `PairStep` is not called yet. 12-07's `OnboardingPages` puts it in `plane(ObStep.Pair)` with the activity's `OnboardingModel`.
- **No actions yet.** Nothing constructs `OnboardingActions`. 12-08 provides `askCamera` and `cameraSettings` from ConsentActivity, under `awaitingCameraPermission`, and feeds the answer through `model.cameraAnswered(granted, forGood)`.
- **Model not wired.** `OnboardingModel.allow` and `paired` are tested here and called from Allow in 12-07. `PairReviewModel` is deleted in 12-08.

## Threat Flags

None new. No network, auth or schema surface was added. The plan's mitigations are in place:
- **T-12-16.** Every decoded value goes through `PairingPayload.parse`. Anything else is Bad and never reaches Allow. Tested in OnboardingModelTest.
- **T-12-17.** The token lives only in `OnboardingModel.scanned`, and `onCleared` and `reset` drop it. Pinned in OnboardingWiringTest: no saved state, Intent extra or log in the model or the step.
- **T-12-18.** The scanner logs only `javaClass.simpleName`. The frozen frame is in memory only, and is released once Pair is not current and the stage rests.
- **T-12-19.** `ScannerView` is composed only while Pair is current and the scan is Live. `onDispose` unbinds, closes the scanner and shuts the executor down.
- **T-12-20.** The step only calls `actions.askCamera()` and `actions.cameraSettings()`. It has no launcher of its own (pinned).
- **T-12-21.** Binding runs in `runCatching`, a frame that throws is caught, and 30 failed frames latch to Fail.

## For 12-10 (device and design check)

1. **The camera in flight.** Leave Pair mid-scan with Back, and check that the frozen picture flies and that the camera light goes off at once. Then check that no camera is held while Allow shows.
2. **Blur-in.** On API 31 and later, check the 7 dp blur and the 1.14 scale easing in after the preview streams. Read a code within the first second and check that the frozen frame keeps sharpening. On API 30, check the scale only.
3. **Corners and beam.** Check the read corners' tilt and green, and the beam's two glows, against ScanRead and ScanLooking, dark and light.
4. **Recoil.** Check the whole finder's recoil against ScanOld, and that it does not play under Remove animations.
5. **The roll.** Check the 1.8 s rhythm, the monogram's glitch (blur on API 31 and later only) and the name's scramble, and that it stops while a scan runs and under Remove animations.
6. **The camera question.** With 12-08 in, check that Allow camera, a refusal, a refusal for good, App info and the return live up to P5 and P6, and that a grant on return goes live.
7. **A real code.** Check a USB code and a Wi-Fi code read off a computer screen at 1080p frames, and that a used or foreign code shows P4.
8. **TalkBack.** Check that only the camera message is read in the finder, and only the phrase in the agent bar.

## Next Phase Readiness

**For 12-07 (OnboardingPages and Allow):**
- **The step.** Call `PairStep(host, model, actions)` from `plane(ObStep.Pair)`, with one `OnboardingModel` per activity, from `viewModel()`.
- **Allow.**
  - `model.allow(now, begin, savePending)` returns Busy or Expired.
  - Poll `model.paired(bound, HandsetState.bindingVersion.value)` while Busy.
  - Call `model.forget()` on "Don't pair" and "Scan a fresh code".
- **The flow across rebuilds.** `model.flow` can hold the live `Onboarding`, so a rebuilt host resumes where it was.
- **The host's hooks.** `host.resting` and `host.leaving` are general: any step can wait for rest or act before it is left.

**For 12-08 (ConsentActivity):**
- **Actions.** Construct `OnboardingActions(skip, explore, leave, askCamera, cameraSettings)`.
- **Asking.** `askCamera` asks for `CAMERA` under `awaitingCameraPermission`, and reports the answer with `model.cameraAnswered(granted, forGood)`.
- **App info.** `cameraSettings` opens App info.
- **Cleanup.** `model.reset()` runs when the onboarding ends.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingModel.kt, OnboardingScanner.kt, OnboardingPair.kt, OnboardingModelTest.kt, OnboardingMotion.kt, OnboardingScreen.kt, OnboardingMotionTest.kt, OnboardingParityTest.kt, OnboardingWiringTest.kt and this SUMMARY
- FOUND: commits e857de4, eb3a360, bf9ccbc and cacc57f
- No Co-Authored-By trailer in this plan's commits. STATE.md and ROADMAP.md are unchanged by this plan.
