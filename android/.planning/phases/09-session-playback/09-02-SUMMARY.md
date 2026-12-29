---
phase: 09-session-playback
plan: 02
one_liner: The phone keeps a still of the screen at every agent action, with no permission prompt, slates where a screenshot would be refused, and only counts crossing the bridge.
requirements-completed: []
---

# Capture and store

Stills come from `AccessibilityService.takeScreenshot`, which the service could already call. The manifest and the accessibility config are unchanged, and the forbidden scan now fails on any mention of the screen-record API.

## What was built

- `indicator/FeedbackPainter.kt`: the edge glow, bead, target highlight and ripple, drawn from values passed in. The live `FeedbackView` keeps the clock and calls it. The player in plan 03 calls the same code.
- `OverlayBadge.quietly`: clears the live glow for one screenshot, waits for the cleared frame to be committed plus 34 ms (120 ms fallback), runs the capture, and restores the glow when the screenshot is in hand or after 1.5 s.
- `act/ScreenshotGate.kt`: one record of the last screenshot request. The recorder's `tryAcquire` gives way inside the interval. The agent's `acquire` waits it out. `widen` moves to Android 11's one second after a refusal. The interval is 383 ms on Android 12 and later and 1050 ms on Android 11 (platform limit plus 50 ms).
- `act/ScreenshotGrab.kt`: `grab` (the agent's JPEG) waits on the gate and retries an interval refusal. `still` (the recorder's WebP, quality 60, 720 px wide) skips when the agent holds the slot, runs inside `quietly`, and copies and scales off the main thread.
- `record/RecordingTimeline.kt`: frames (a still or a slate reason, with the screen size) and actions (tool, the journal's sanitized summary, package, and the highlight and tap point when there was one). No typed text and no node label. A still name that is not `NNNN.webp` or an unknown slate parses as the `unavailable` slate.
- `record/RecordingStore.kt`: `filesDir/recordings/<sessionId>/`. The id must be a lowercase UUID before it becomes a path. Identical stills are stored once. Stills stop at 16 MiB. `sweep` removes recordings with no journal row, unfinished ones and ones older than 30 days, then the oldest beyond 256 MiB or 30 recordings, and never one still being made.
- `record/SessionRecording.kt`: a still when the first action starts, 900 ms after each action, and before an action when the screen changed since the last still. A slate when `stillRefusal` objects, checked before and after the capture. At 200 actions it stops adding actions. At the size limit it adds one `limit` slate and keeps listing actions.
- `record/SessionJournal.kt`: `session()` mints the id before the first step, so the row and the recording share it. `record` returns the step. `ids` and `delete`.
- `record/RecordingTools.kt`: list rows and session detail carry `recording: {available, stills, bytes}`.
- `PhoneAccessibilityService.kt`: `stillRefusal` (locked, paused, blocked app, any FSB screen or approval, secret on screen; it never calls `screenRefusal`), the recorder on its own thread `fsb-session-stills`, `beforeAction` and `afterAction` in `dispatchAction` behind the "Record sessions" setting, the highlight from `platformSink.feedback`, screen changes from other packages, `finish` when the recorder closes, `halt` when the agent is stopped or the service is destroyed, `deleteSession` and `recordingStats` for the Sessions tab.

## Checks run

- `cd android && ./gradlew :app:testDebugUnitTest`: 156 tests, 0 failures, 1 skipped (the interop test, which runs only from its script). New: `ScreenshotGateTest` (9), `RecordingTimelineTest` (5), `RecordingStoreTest` (11), `SessionRecordingTest` (22), 5 more in `SessionJournalTest`, 1 in `IndicatorTest`.
- `node android/check-forbidden.mjs` prints `forbidden scan clean (10 needles)`. A probe file naming the screen-record API made it exit 1, and was removed.
- `git diff --stat` of `AndroidManifest.xml` and `res/xml` is empty. `grep -rn recordings` under `bridge/` prints nothing.

## Deviations from the plan

1. **The gate holds the recorder's slot 150 ms ahead.** The recorder's request goes out after the quiet frame, not when it takes the slot. Without the allowance the agent's capture right after a still could still be refused by the system.
2. **The action waits until the screen has been read, not until the still is encoded.** `still` reports when the screenshot is in hand. A still read after the 200 ms wait ran out is dropped, because the action may already show in it.
3. **The recording is written after the last action's picture.** When the agent ends a task less than 900 ms after its last action, the recorder waits out the rest before writing. When the agent was stopped it writes at once with no further picture, so the write is done before the thread stops.
4. **Every end retires the session id**, including one that saved no journal row. An id reused by the next session could let one session's cleanup delete the next one's recording.
5. **The sweep protects every recording not written yet**, not only the open one, and runs under the recorder's lock so a session cannot start between choosing what to protect and deleting.
6. **An approved action takes no before-still.** It runs under FSB's approval card; its picture was taken when it was first asked for.
7. **`finish` takes a function for the journal ids** and **`display` returns a small class**, in place of a set and a triple.
8. **Content changes from FSB's own package do not count as a screen change**, so the status pill's clock does not cause stills.

## Not done here

- Nothing ran on a phone or an emulator. Whether the quiet frame keeps the bead out of every still, and the real bytes per session, are manual checks in 09-VALIDATION.md.
- The Sessions tab does not show the recording yet. That is plan 03.
