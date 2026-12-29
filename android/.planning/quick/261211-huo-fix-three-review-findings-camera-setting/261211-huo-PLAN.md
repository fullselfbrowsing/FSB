---
quick_id: 261211-huo
mode: quick
type: execute
autonomous: true
files_modified:
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/SessionRecordingTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt
---

# Quick Task 261211-huo: Fix three review findings

Three findings from the code review of this branch against origin/main. Each is one atomic commit.

## Task 1: The camera settings button must not stop the agent

**Files:** `shell/PairScanActivity.kt`, test in `shell/ConsentShellTest.kt`

**Problem:** When the camera permission is permanently denied, "Open camera permission settings" opens App info. Its Permissions page belongs to the permission controller, which `NoGoList` refuses. `PhoneAccessibilityService.onAccessibilityEvent` skips that refusal only while `PairScanActivity.awaitingCameraPermission` is set, and this path never sets it. With the service on, the page stops the agent, revokes the binding, and calls `disableSelf()`.

**Action:** Open settings through a new `openCameraSettings()` that sets `awaitingCameraPermission = true` before `startActivity`, and resets it if the launch throws, the same way `requestCamera()` does. The flag also keeps `deviceUiVisible()` true, so agent frames are refused while the permission controller is exempt. It clears through the existing path: `onWindowFocusChanged` once the scan screen has focus again (`permissionResultReceived` is already true on this path), or `onDestroy`. Clearing on focus rather than in `onResume` matches the system prompt path, where the activity can resume before the permission window has left the front. Document the flag.

**Verify:** A source test in `ConsentShellTest` checks that `openCameraSettings` sets the flag before it starts `ACTION_APPLICATION_DETAILS_SETTINGS`, and that the button calls it.

**Done:** The settings path is covered by the same exemption and frame refusal as the system prompt.

## Task 2: Halt stills before the socket closes in onDestroy

**Files:** `PhoneAccessibilityService.kt`, test in `record/SessionRecordingTest.kt`

**Problem:** `bridge.shutDown()` now ends a live session, so `onDisconnected` runs `recorder.close("partial_task")` and `stills.finish(...)` before `stills.halt()`. Within 900 ms of the last action, `finish` delays the last picture and timeline write. `stillThread.quitSafely()` drops that delayed message, and the recording is swept later although its journal row was saved.

**Action:** Move `if (stillThread.isAlive) stills.halt()` above `bridge.shutDown()` in `onDestroy`, the order `stopAgent` already uses, and keep the comment with it.

**Verify:** A source test checks that in `onDestroy` the halt comes before `bridge.shutDown()`. The behaviour of halt-then-finish (written at once, nothing delayed) is already covered by `aStoppedAgentsRecordingIsWrittenAtOnceWithNoFurtherPicture`.

**Done:** A service destroyed with a live connection writes its last recording before the still thread quits.

## Task 3: The pill fades in with no bounce or scale-in

**Files:** `indicator/OverlayBadge.kt`, test in `indicator/IndicatorTest.kt`

**Problem:** The pill enters by scaling up from 0.55 with an `OvershootInterpolator`. CLAUDE.md: "Motion 150 / 250 / 400 ms, eased. No bounce, spring, or scale-in. Honor reduced motion."

**Action:** Replace the scale and overshoot with an alpha fade from 0 to 1 over 250 ms (the medium motion token) with a `DecelerateInterpolator`. Keep the `ValueAnimator.areAnimatorsEnabled()` check. Remove the pivot and scale lines.

**Verify:** `IndicatorTest` checks that `OverlayBadge.kt` has no `Overshoot`, `scaleX` or `scaleY`.

**Done:** The pill entrance stays inside the documented motion rules.

## Verification

Run the touched test classes: `./gradlew :app:testDebugUnitTest --tests '*ConsentShellTest' --tests '*SessionRecordingTest' --tests '*IndicatorTest'`, then the full unit suite and `node android/check-forbidden.mjs`.

On-device checks (log and continue if no phone is available): deny the camera twice, tap "Open camera permission settings", open Permissions, and confirm the service stays on.
