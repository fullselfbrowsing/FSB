---
phase: 09-session-playback
plan: 03
one_liner: A Sessions row opens a look-only player that shows the stills and draws FSB's overlay again on the display's frame clock, and the records now describe playback in place of the action replay.
requirements-completed: [RD-PLAYBACK, RD-PLAYBACK-NOPROMPT, RD-PLAYBACK-GUARD, RD-PLAYBACK-CAPS]
---

# Storyboard, player, Sessions rows, records

The player is built and the records describe it. The 30 fps condition was not measured, because no phone or emulator was available.

## What was built

- `record/Storyboard.kt` (commit d2baf2c): playback time in, what is drawn out. Each action has a 1600 ms beat: 250 ms settling onto the screen before it, the highlight and ripple to 1100 ms, a 250 ms eased crossfade to the screen after it, then a hold. There is 400 ms before the first beat and 600 ms after the last. The bead laps every 4 s of playback time. With system animations off, stills cut, the mark is drawn at full strength and the bead stays still. `previous` and `next` land on beat starts. The caption's "at m:ss" is the action's real time in the session.
- `shell/RecordingPlayer.kt`: header, stage, caption, transport, scrubber, speed chips and footnote, as in the UI contract. The stage is a Compose `Canvas`. It draws the base still, the crossfading still over it, and then calls `FeedbackPainter.edge` and `mark` on the native canvas in the recorded screen's own pixels, scaled to fit. Playback advances with `withFrameNanos` and a Double accumulator, and resyncs when a seek moves the position. Reaching the end stops on the last still, and Play then starts from the beginning. Only the stills for the next 2.4 s of playback are decoded, off the main thread. The highlight and ripple follow the same Settings toggles as the live overlay.
- `shell/PlaybackCopy.kt`: the player's words, the seven slate sentences, the speed labels, and "N stills · X MB".
- Four vector drawables, `ic_play`, `ic_pause`, `ic_previous`, `ic_next`, in the 24-unit 1.8 stroke style of `ic_sessions`.
- `shell/ControlPanel.kt`: the lead line "Recorded on this phone. Playback is look-only." Each row keeps its date, package and status. When a recording is kept, the row shows its size and a Watch button. Otherwise it says "No recording is kept for this session." Every row has a Delete button, and Delete asks once. The player replaces the panel. Back and the player's Back button return to the Sessions tab. The Rules tab has the "Session playback" fact.
- `PhoneAccessibilityService.sessionRows()` returns each summary with its recording stats, and `RecordingStore.DIRECTORY` names the directory once for the service and the player.
- `.planning/REQUIREMENTS.md`:
  - RD-REPLAY now reads as look-only playback, with nothing re-executing a recorded action.
  - TOOL-D28 and TOOL-D29 read as absent on the phone, answered with TOOL_ABSENT.
  - TS-NORETAIN is narrowed to the logs, the journal and anything that leaves the phone.
  - Those four stay mapped to their phases, marked "Complete, rewritten in Phase 9".
  - RD-PLAYBACK, RD-PLAYBACK-NOPROMPT, RD-PLAYBACK-GUARD and RD-PLAYBACK-CAPS are complete.
  - RD-PLAYBACK-FPS stays open and is marked unmeasured.
- `.planning/ROADMAP.md`: Phase 6 notes that Phase 9 replaced its replay.
- `docs/phone-capabilities.md`: a "Session playback" section covering:
  - what is kept and where;
  - the caps;
  - what becomes a slate;
  - that nothing leaves the phone;
  - how to turn recording off;
  - that the two replay tools are absent.
- `android/DEVICE-GAP.md`: a 2026-12-11 entry naming the six manual checks and stating that the 30 fps condition is unmeasured.

## Checks run

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: 179 tests, 0 failures, 1 skipped. The skipped one is the interop test, which runs only from its script. New tests: `StoryboardTest` (14) and `RecordingPlayerTest` (9). The debug APK assembled and was not installed.
- `node android/check-forbidden.mjs` prints `forbidden scan clean (10 needles)`.
- `npm run build --prefix vendor/fsb/mcp` succeeds. `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 72 tests, 72 pass.
- `git diff --stat android/app/build.gradle.kts` is empty. No dependency was added.
- `adb devices` (platform-tools on PATH) listed no device. The adb daemon it started was stopped afterwards. No emulator was started, and the app was not installed or launched.

## Deviations from the plan

1. **The copy has its own file.** `PlaybackCopy.kt` holds the slate sentences, following `ConsentCopy.kt`. As a result:
   - The acceptance line "RecordingPlayer.kt contains `Nothing was recorded here`" holds for `PlaybackCopy.kt`, which the player calls.
   - The test calls the function `slate`, not `slateText`.
2. **The scrubber uses Material3 1.5.0's `SliderState` overload.** That version has no `value` overload that takes a custom `track`. A snapshot flow moves the slider's state from the position, and the track reads the fraction while drawing. As a result, the scrubber does not recompose during playback, and only the stage and the track redraw each frame.
3. **Sessions rows are read and deleted off the main thread.** A row's size comes from listing its recording directory, which can be thousands of files across 30 recordings.
4. **The player follows the "Animated action highlights" and "Tap ripples" settings**, as the live overlay does. A recorded action with no mark draws none.
5. **RD-PLAYBACK-FPS is not marked complete.** Its own text allows an unmeasured result, but the 30 fps condition is the owner's condition for keeping the feature. It stays open until a device measures it.

## Not done here

- The six manual checks in `09-VALIDATION.md`, including the frame-time measurement for the 30 fps condition. No phone or emulator was available. The owner asks before the app is run.
- Motion inside the app between stills, terminal fetch, export and the redrawn status pill are out of scope, as the plan says.
