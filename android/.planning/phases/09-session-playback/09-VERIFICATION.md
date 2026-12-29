---
phase: 09-session-playback
status: passed
score: 6/6 roadmap checks
---

# Phase 9 verification

**Goal:** The Sessions tab plays back what the agent did, look-only. Playback shows a still of the screen at every agent action, with FSB's overlay animation drawn again by the player at the display's frame rate. Recording never shows a permission prompt. The Phase 6 action replay is removed.

The owner set two conditions for keeping the feature:

- no permission prompt while FSB records;
- 30 fps or better for the overlay animation.

The first is met by construction and checked by the build. The second is designed for and **unmeasured**: no phone or emulator was available. The approved plan covers that case: log the gap and report the figure as unmeasured. Check 2 passes on that branch. RD-PLAYBACK-FPS stays open until a device measures it.

| Roadmap check | Evidence |
|---|---|
| 1. Recording shows no permission prompt. | `ScreenshotGrab.kt` is the only caller of a screenshot API, and it calls `AccessibilityService.takeScreenshot`. That needs only the `canTakeScreenshot` capability the service already declared. Over the phase:<br>- the manifest gained only `dataExtractionRules` and `fullBackupContent`, with no permission and no service;<br>- `accessibility_service_config.xml` and `build.gradle.kts` are unchanged;<br>- `check-forbidden.mjs` fails on any screen-recording reference, and in 09-02 a probe file made it exit 1. |
| 2. The overlay is drawn by the same painter as the live overlay, from playback time, at the display's frame rate. The 90th-percentile frame time is under 33 ms, or the gap is logged and the figure reported as unmeasured. | `IndicatorTest` checks that the live overlay draws through `FeedbackPainter`, and that the painter reads no clock of its own. `RecordingPlayerTest` checks that the player calls `FeedbackPainter`, `withFrameNanos` and `stateAt`. `StoryboardTest` (15 tests) shows that the same time gives the same state whatever the order, and that a long frame gap does not skip ahead. Only the stage and the scrubber's track redraw each frame. Frame time is **unmeasured**: `adb devices` listed nothing, and `android/DEVICE-GAP.md` has the 2026-12-11 entry. |
| 3. Every action has a still, privacy screens become named slates, and no still carries a frozen glow bead. | `SessionRecordingTest` (22 tests) covers:<br>- the first, after and before stills;<br>- slates checked before and after the capture;<br>- a late still being dropped;<br>- the limits.<br>`OverlayBadge.quietly` clears the glow until the cleared frame is committed, plus 34 ms. Whether that frame reaches the screenshot is a compositor timing, logged as a manual check. |
| 4. Recordings stay in app-private storage within the caps. Only metadata crosses the bridge, and recording never causes a refused agent `capture_screenshot`. | `RecordingStoreTest` (11 tests) covers:<br>- the 16 MiB stop;<br>- eviction order;<br>- 30-day retention;<br>- the orphan sweep;<br>- identical stills stored once;<br>- UUID-only paths.<br>`RecordingTools` sends `{available, stills, bytes}` only. `ScreenshotGateTest` (9 tests) shows the recorder giving way and the agent waiting out the interval. The review added exclusion from backup and device transfer. |
| 5. The two replay tools are absent on the phone, the replay code is gone, and the read tools still work, including for older rows. | `phone-surface.test.ts` "a phone has no session replay tools": both are unregistered in phone mode, absent from `PHONE_ALLOWLIST`, answered with `TOOL_ABSENT`, and still present for the browser. `ReplayApproval`, `ReplaySeal`, `replayClick` and the confirmation branch are deleted, and a search for them finds nothing. In `SessionJournalTest`, a row written by the old journal still lists, reads and logs, without its replay fields. |
| 6. Each row offers Watch and Delete. Playback cannot tap, type or send, and the same playback time shows the same frame after a seek or a speed change. | `ControlPanel.kt`:<br>- lead line "Recorded on this phone. Playback is look-only.";<br>- Watch when a recording is kept, Delete on every row, and the delete dialog;<br>- the Rules fact.<br>`RecordingPlayerTest` checks these strings and that the player has no way to act. `StoryboardTest` shows the same state for the same time. |

## Decisions

D-12, D-14 to D-16 and D-21 to D-23 hold. Recorded changes:

- The copy lives in `PlaybackCopy.kt`, following `ConsentCopy.kt`.
- The scrubber uses Material3 1.5.0's `SliderState` overload.
- Rows are read off the main thread.
- The replayed overlay follows the same Settings toggles as the live one.

No dependency was added: `build.gradle.kts` and `package.json` are unchanged.

## Final runs

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintVitalRelease`: exit 0. 181 tests, 0 failures, 1 skipped (the interop test, which runs only from its script).
- `./gradlew :app:lintDebug`: no warnings in files the phase changed, except one on a line that predates it.
- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 72 of 72.
- `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs`: exit 0.
- Code review: `09-REVIEW.md`, status clean after fixes.

## Not verified

Nothing ran on a phone. No emulator was started, and the app was not installed or launched. These six checks from `09-VALIDATION.md` are open:

- the 90th-percentile frame time during playback (the 30 fps condition);
- that no prompt appears while a session is recorded;
- that no still shows a frozen bead;
- that a password screen becomes a slate;
- that the agent's `capture_screenshot` succeeds right after an action;
- bytes per session.

## Carried forward

- RD-PLAYBACK-FPS stays open in `REQUIREMENTS.md` until the frame time is measured on a device with `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone`.
- The pairing binding can move in a phone-to-phone transfer on some devices. See `09-REVIEW.md`.
- The signed release candidate predates this phase, and needs a rebuild before a release build has session playback.
