# Phase 9: Session playback - Context

**Gathered:** 2026-12-11
**Status:** Ready for planning
**Source:** PRD Express Path (owner-approved implementation plan, 2026-12-11, owner decisions recorded in STATE.md under Roadmap Evolution)

<domain>
## Phase Boundary

The Sessions tab on the phone plays back what the agent did, look-only, the way the Chrome extension's session playback does. The phone keeps a still of the screen at every agent action and the player draws FSB's overlay animation again on top at the display's frame rate. This replaces the Phase 6 action replay, which re-executed recorded taps and is removed.

The owner set two conditions for keeping the feature. If either cannot be met the phase is dropped, not reshaped:

1. No permission prompt when FSB records a session.
2. The overlay animation plays at 30 fps or better.

This phase does not record screen video, does not use MediaProjection, does not send recordings off the phone, and does not show motion inside the app between stills.

</domain>

<decisions>
## Implementation Decisions

### Capture
- **D-01:** Stills come from `AccessibilityService.takeScreenshot`, which needs only the `canTakeScreenshot` capability the service already declares. No new permission, no new service, no foreground-service type change, no MediaProjection.
- **D-02:** One still when a session's first action starts. One about 900 ms after each action, off the agent's critical path, after the live highlight has faded. One just before an action when the screen changed since the last still, waiting at most 200 ms.
- **D-03:** Stills are WebP (`Bitmap.CompressFormat.WEBP_LOSSY`) at `ScreenshotPolicy.WIDTH` (720 px). A still identical to the previous one is stored once.
- **D-04:** `FeedbackView` gets a quiet flag. For the capture frame it draws nothing, then resumes, so no glow or bead is frozen into a still. The status pill stays in the still as captured and is not re-drawn by the player.
- **D-05:** Android allows one screenshot per 333 ms per service (1 s on Android 11). One shared gate tracks the last request. The recorder skips a still inside that window. The agent's own `capture_screenshot` waits the window out. Recording must never cause a refused agent screenshot.
- **D-06:** Recording stays behind the existing "Record sessions" setting (`PhoneAppearance.recording`).

### Privacy
- **D-07:** A still is replaced by a named slate when any existing privacy check would refuse a screenshot: `vault.busy`, `vault.containsFilledSecrets`, `liveTree.hasSecret()`, `gateVisible`, `deviceUiVisible()`, FSB itself in front, `locked()`, `NoGoList.refuses(pkg)`, `pauseLatch.paused`. Checked before and after the capture, as `perception.captureSink` does. The recorder does not call `screenRefusal`, so it never triggers the injection stop on its own.
- **D-08:** Chat apps the agent is allowed to drive are recorded. Recordings stay in app-private storage (`filesDir/recordings/<sessionId>/`) and never cross the bridge or the relay. Only metadata does.
- **D-09:** `timeline.json` holds display size and density, stills or slates with times, and per action: tool name, the sanitized summary the journal already writes, package, target bounds, tap point, whether it was a tap. No typed text and no node labels.

### Storage
- **D-10:** Caps: 16 MiB or 200 actions per recording, 256 MiB total, 30 sessions, 30 days, oldest evicted first. At the per-recording cap stills stop and the action markers continue. Each row has a Delete. Recordings with no journal row are swept.
- **D-11:** The session id moves from `ReplayJournal.finish()` to the first `record()` so the journal row and the recording directory share it.

### Playback
- **D-12:** `Storyboard.stateAt(t)` is a pure function from playback time to what is drawn: which stills, crossfade amount, mark age, bead phase, caption, slate. Each action gets a fixed beat of about 1.6 s (hold, highlight and ripple, 250 ms crossfade, hold). Agent wait time does not stretch playback. The real elapsed time shows in the caption.
- **D-13:** The overlay is drawn by the same code as the live overlay. `FeedbackView.onDraw` is extracted into `indicator/FeedbackPainter.kt` with time passed in. The live view and the player both call it.
- **D-14:** The player is a Compose `Canvas` advanced with `withFrameNanos`, in new `shell/RecordingPlayer.kt`, opened from the Sessions row. Controls: play and pause, scrubber with a tick per action, previous and next action, speed 0.5, 1, 2, 4 (default 1), an "Agent" caption with the tool name, slate text "Nothing was recorded here: reason", and the footnote "Playback is look-only: nothing here can tap, type or send on this phone." No new dependency.
- **D-15:** With system animations off the player shows static highlights and cuts. Motion follows the design tokens: 150, 250, 400 ms, eased, no bounce, spring or scale-in.
- **D-16:** Product palette from `FsbTokens`, overlay palette for the re-drawn overlay, vector drawables for icons, sentence case, no emoji, no Font Awesome.

### Action replay removal
- **D-17:** `replay_session` and `get_session_replay` leave the phone surface. Both are unregistered in phone mode and dispatch as `TOOL_ABSENT`. `list_sessions`, `get_session_detail` and `get_logs` stay.
- **D-18:** Deleted on the phone: `ReplayApproval`, `ReplaySeal`, the approval and execution half of `RecordingTools`, `performReplayStep`, `executeReplayAction`, `reviewRecording`, `LiveTree.replayClick`, `ReplayClick`, the replay branch of `ConfirmationActivity`.
- **D-19:** `ReplayJournal` becomes `SessionJournal` and `ReplayStep` becomes `SessionStep`. New rows are not signed and carry no `replay.availability`. Old rows in `phone-sessions.json` still load.
- **D-20:** `list_sessions` and `get_session_detail` gain `recording: {available, stills, bytes}`.

### Records
- **D-21:** RD-REPLAY is rewritten as look-only playback. TOOL-D28 and TOOL-D29 are marked absent on the phone. TS-NORETAIN is narrowed to logs, the journal and anything that leaves the phone. New RD-PLAYBACK ids cover capture, guards, caps, the player and the two owner conditions.
- **D-22:** The Sessions copy becomes "Recorded on this phone. Playback is look-only." The row button is "Watch". The Rules tab gains one line saying action screenshots are kept on the phone for 30 days and how to turn that off.
- **D-23:** If no phone or emulator is available, the gap is logged in `android/DEVICE-GAP.md`, the phase continues, and condition 2 is reported as unmeasured.

### Claude's Discretion
- Internal shape of `SessionRecording`, `RecordingStore` and `RecordingTimeline`, and the thread they run on.
- Exact beat timings inside the 1.6 s action beat, within the motion tokens.
- How the quiet frame is synchronised with the capture, as long as the live overlay always resumes.
- Wording of slate reasons and player copy beyond the quoted strings.
- Test file layout, as long as the tests under Specific Ideas exist.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope
- `.planning/ROADMAP.md` — this phase's goal and success criteria
- `.planning/REQUIREMENTS.md` — RD-REPLAY, TS-NORETAIN, TOOL-D26 to TOOL-D29, TS-SCREENSHOT, TS-PASSWORD-MASK
- `.planning/PROJECT.md` — repo boundary, design source, no Co-Authored-By trailer
- `.planning/phases/06-capabilities-replay-classifier/` — what the action replay was and how it was verified
- `design/fsb/decisions/0003-overlay-accent-ff8c00.md` — overlay palette

### Phone code this phase edits
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt` — `FeedbackView.onDraw`, `target`, `suppress`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotGrab.kt`, `ScreenshotPolicy.kt`, `Perception.kt` — the existing capture path and its refusals
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` — `dispatchAction`, `perception.captureSink`, `platformSink.feedback`, `deviceUiVisible`, `locked`, `recordingBlocked`, the replay functions
- `android/app/src/main/java/com/fullselfbrowsing/phone/record/` — `SessionRecorder`, `ReplayJournal`, `RecordingTools`, `ReplayApproval`, `ReplaySeal`
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt` — `hasSecret`, `bounds`, `replayClick`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt`, `ConfirmationActivity.kt`, `PhoneAppearance.kt`, `FsbTokens.kt`, `ProductUi.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/record/`, `bridge/BridgeClientTest.kt`, `indicator/IndicatorTest.kt`, `shell/PhoneDesignTest.kt`

### Server code this phase edits
- `vendor/fsb/mcp/src/phone/recording-tools.ts`, `tool-surface.ts`, `parity-tools.ts`
- `vendor/fsb/mcp/test/phone-surface.test.ts`

### How the extension does it (read-only reference, not vendored)
- FSB `extension/ui/recording-player.html` and `recording-player.js` — transport controls, caption, slate and footnote wording
- FSB `design-system/decisions/0027-session-recordings-show-overlays.md` — why overlays are re-drawn in the player and why wall-clock replay of them drifts

</canonical_refs>

<specifics>
## Specific Ideas

New phone files: `indicator/FeedbackPainter.kt`, `record/SessionRecording.kt`, `record/RecordingTimeline.kt`, `record/RecordingStore.kt`, `record/Storyboard.kt`, `shell/RecordingPlayer.kt`, four vector drawables (play, pause, previous, next).

`SessionRecording` surface: begin(sessionId), beforeAction(), mark(bounds, x, y, tapped), afterAction(tool, summary, package), finish(status). Wired at `dispatchAction`, the `platformSink.feedback` hook that already feeds `badge.target`, `recorder.close`, `onDestroy` and `stopAgent`.

Size estimate to check in verification: 25 to 60 KB per still, at most two per action, so a 30-action session is roughly 2 to 3 MB.

Three plans:
1. Remove the action replay (D-17 to D-19).
2. Capture and store (D-01 to D-11, D-13, D-20).
3. Player, requirements and docs (D-12, D-14 to D-16, D-21 to D-23). UI contract first.

Phone tests, JUnit 4 in `android/app/src/test/`:
- `StoryboardTest`: state at beat boundaries; the same time gives the same state after a seek or a speed change; slates.
- `RecordingTimelineTest`: JSON round trip.
- `RecordingStoreTest`: 16 MiB stop, total-cap eviction order, 30-day retention, orphan sweep, identical-still reuse.
- Interval gate test: the recorder skips inside the window, the agent's capture waits.
- `SessionJournalTest`: id at first record, recording metadata, old rows load.

Server test, `node --test`: `phone-surface.test.ts` asserts `replay_session` and `get_session_replay` are unregistered in phone mode and dispatch as `TOOL_ABSENT`.

Verification commands:
- `cd android && ./gradlew :app:testDebugUnitTest`
- `node android/check-forbidden.mjs`
- `npm run build --prefix vendor/fsb/mcp` and `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`
- On an emulator, only when the owner asks for the app to be run: a cross-app session with no prompt at any point; `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` shows 90th-percentile frame time under 33 ms during playback; a password screen shows a slate; stills carry no frozen bead; an agent `capture_screenshot` right after an action still succeeds.

Known limits to document: the app's own scrolling and transitions are not shown in motion. The live glow drops out for about a tenth of a second per still. The status pill appears as captured.

</specifics>

<deferred>
## Deferred Ideas

- Screen video. Rejected by the owner: Android requires a person to tap a consent dialog for it.
- Fetching a recording from the terminal, export to the gallery, poster thumbnails.
- Re-drawing the status pill in the player and a "Show FSB overlays" switch.
- A tree-based (accessibility) wireframe recording. It cannot reproduce what the screen looked like.

</deferred>
