---
quick_id: 261211-huo
status: complete
date: 2026-12-11
commits:
  - 5874939
  - c4330ce
  - fc4b8df
---

# Quick Task 261211-huo: Fix three review findings

Three findings from the review of this branch against origin/main are fixed, one commit each. The planning and edits were done inline in the review chat, not by spawned planner and executor agents.

## What changed

| Commit | Fix | Files |
|--------|-----|-------|
| 5874939 | The camera settings button sets `awaitingCameraPermission` before it opens App info, through a new `openCameraSettings()`. The Permissions page (permission controller) no longer stops the agent, and agent requests are refused while it is in front. The flag clears when the scan screen has focus again, as on the system prompt path. | `shell/PairScanActivity.kt`, `shell/ConsentShellTest.kt` |
| c4330ce | `onDestroy` halts the session stills before `bridge.shutDown()`, as `stopAgent` does, so a live session's last recording is written at once rather than dropped when the still thread quits. | `PhoneAccessibilityService.kt`, `record/SessionRecordingTest.kt` |
| fc4b8df | The overlay pill fades in over 250 ms with a decelerate curve instead of a 0.55 scale-in with an overshoot. Reduced motion still shows it at once. | `indicator/OverlayBadge.kt`, `indicator/IndicatorTest.kt` |

## Deviation from the plan

None. The flag in task 1 clears on window focus, as the plan said, rather than in `onResume` as the review comment first suggested: on the prompt path the activity can resume before the permission window has left the front.

## Verification

- New source tests: `cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt`, `theServiceHaltsStillsBeforeItClosesTheSocket` (covers `onDestroy` and `stopAgent`), `pillEntersWithAnEasedFadeAndNoBounceOrScale`.
- Full Android unit suite: 184 tests, 0 failures, 1 skipped (`LanInteropTest`, which runs only from `scripts/check-lan-interop.mjs`). Gradle exit 0.
- `node android/check-forbidden.mjs`: clean.

## Open

On-device check not run: `adb devices` listed no device. To check on a phone: deny the camera permission twice on the scan screen, tap "Open camera permission settings", open Permissions, allow the camera, return, and confirm the accessibility service is still on and the pairing is kept.
