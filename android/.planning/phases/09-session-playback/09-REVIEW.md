---
phase: 09-session-playback
status: clean
---

# Phase 9 review

Reviewed after execution: every source file the phase changed under `android/app/src/main` and `vendor/fsb/mcp/src`, the tests beside them, the manifest, and the docs. Fixes are in commit `466999d fix(09): apply the phase review to session playback`. After the fixes, these were rerun and pass:

- the Android unit tests: 181 tests, 0 failures, 1 skipped;
- the debug build and the release lint;
- the server build and its 72 tests;
- the forbidden scan and the repo boundary check.

Android lint reports nothing in the files the phase changed, except one warning on a line that predates it.

## Fixed

| Finding | Where | Fix |
|---|---|---|
| Recordings could leave the phone in a phone-to-phone transfer. `allowBackup="false"` stops cloud backup. On Android 12 and later, some manufacturers still copy app files during a device transfer. The owner decided that recordings, chat apps included, stay on this phone. | `AndroidManifest.xml` | `dataExtractionRules` (Android 12 and later) and `fullBackupContent` (Android 11) exclude `files/recordings` from cloud backup and device transfer. A test checks the manifest and both rule files. |
| Playback jumped ahead after the app came back from the background. Compose pauses the frame clock while the activity is stopped. The first frame afterwards measured the whole time away and moved the position by it, usually to the end. | `RecordingPlayer.kt`, `Storyboard.kt` | `Storyboard.advance` counts at most 100 ms for one frame, with a test. |
| The replayed edge glow ignored "Animated action highlights". The live overlay draws the glow only when that setting is on. | `RecordingPlayer.kt` | The player checks the same setting. |
| Closing the player reset the Sessions list to the top. | `ControlPanel.kt` | The scroll state is kept above the player. |
| Lint asked for the core-ktx canvas and bitmap helpers in code this phase wrote. | `RecordingPlayer.kt`, `OverlayBadge.kt`, `ScreenshotGrab.kt` | `withSave`, `withTranslation` and `scale`. |

Bugs found earlier, during execution, are recorded in the plan summaries:

- 09-02: five bugs, including the before-still waiting for encoding, session id reuse, and two sweep races.
- 09-03:
  - the scrubber recomposed the whole player on every frame;
  - Sessions rows were read on the main thread.

## Checked and sound

- **The player cannot act on the phone.** It has no reference to the service, the gesture sink, the bridge or an intent, and a source test fails if one appears. It runs inside `ConsentActivity`, which sets `FLAG_SECURE`. While it is open, the agent's screenshot is refused because `deviceUiVisible()` is true.
- **Paths from stored data.** The session id must be a lowercase UUID, and a still name must be `NNNN.webp`, before either becomes a path. The timeline is capped at 2 MB, 1000 frames and 200 actions. A frame it cannot trust becomes a slate, and `Storyboard` only indexes lists it built from the parsed timeline.
- **Threads.** The before-still waits at most 200 ms, on the OkHttp reader thread that dispatches actions, never on the main thread. The capture's main-thread step does not wait on that thread. The approved-action path takes no picture and does not wait. Resuming the glow posts to the main thread.
- **Locks.** The lock order is recorder, then store, everywhere. The Sessions tab's reads and deletes take only the store's or the journal's own lock.
- **Stopping.** `stopAgent` halts the recorder before the socket closes and disables the service, so a halted recorder is never reused.

## Left as is, with the reason

- **A recording still being written.** For up to about a second after a session ends, its row shows "No recording is kept for this session." until the tab is opened again.
  - Deleting the row in that window leaves the recorder writing into a removed directory. It then reports the size limit and discards the recording.
  - The row and the recording both end up gone, which is what Delete asked for. An orphan cannot survive the next sweep.
- **The 200 ms before-still wait.** It holds the bridge's reader thread for up to 200 ms per action that follows a screen change. This is the design the plan approved. It is bounded, and it keeps the action from running before its screen is read.
- **Decoded still size.** Decoded stills are full-color bitmaps, about 4.6 MB each at 720 by 1600. The player keeps only the few it needs for the next 2.4 s of playback.

## Outside this phase

The pairing binding is a plain-text file under `filesDir` (`KillSwitch.SESSION_FILE`, written by `TokenStore`). It has the same exposure the recordings had:

- A phone-to-phone transfer on some Android 12 and later devices could copy it to a new phone, which would then hold the binding.
- This predates the phase (Phase 3).
- Excluding the file is one line in `data_extraction_rules.xml`. It was not added here, because it changes what moving to a new phone does for the binding. That is the owner's decision.
