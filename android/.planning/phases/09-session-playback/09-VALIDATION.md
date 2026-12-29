---
phase: 09-session-playback
slug: session-playback
status: draft
nyquist_compliant: true
wave_0_complete: true
created: 2026-12-11
---

# Phase 9 validation

Tests are written beside the code in each task. There is no TDD gate and no new test framework.

## Test infrastructure

| Property | Value |
|----------|-------|
| Phone framework | JUnit 4.13.2 JVM tests, already used by `android/app/src/test/` |
| Server framework | `node --test` with `tsx`, already used by `vendor/fsb/mcp/test/` |
| Quick phone run | `cd android && ./gradlew :app:testDebugUnitTest --tests '*SessionJournalTest' --tests '*ScreenshotGateTest' --tests '*RecordingStoreTest' --tests '*RecordingTimelineTest' --tests '*SessionRecordingTest' --tests '*StoryboardTest' --tests '*IndicatorTest'` |
| Quick server run | `node --import tsx --test vendor/fsb/mcp/test/phone-surface.test.ts` |
| Full run | `cd android && ./gradlew :app:testDebugUnitTest` and `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` |

Existing infrastructure covers the phase. No Wave 0 install is needed. The JVM tests cannot use `android.graphics`, so the store, the timeline, the recorder's decisions, the screenshot gate, and the storyboard are written without Android types and tested directly. The painter and the Compose player are checked by compilation, source assertions, and the manual checks below.

## Sampling

- After every task: that task's `<automated>` command.
- After every plan: the full run for the side that plan touched.
- Before verification: both full runs, `npm run build --prefix vendor/fsb/mcp`, and `node android/check-forbidden.mjs`.

## Per-task map

| Task | Decisions | Threats | Proof | Command |
|------|-----------|---------|-------|---------|
| 09-01-1 | D-18, D-19 | T-09-01, T-09-02 | New rows are unsigned and carry no replay field; a row written by the old journal still lists, reads, and logs; the wire copy of an old row has no replay field | `./gradlew :app:testDebugUnitTest --tests '*SessionJournalTest'` |
| 09-01-2 | D-17 | T-09-03 | Both replay tools are unregistered in phone mode and dispatch as TOOL_ABSENT; the three read tools are still listed | `node --import tsx --test vendor/fsb/mcp/test/phone-surface.test.ts` |
| 09-02-1 | D-04, D-13 | T-09-04 | The live overlay and the painter share one drawing file; overlay palette only | `./gradlew :app:testDebugUnitTest --tests '*IndicatorTest'` |
| 09-02-2 | D-01, D-05 | T-09-05, T-09-10 | Recorder skips inside the window; the agent's capture waits; an interval error widens the window; forbidden scan fails on the screen-record API | `./gradlew :app:testDebugUnitTest --tests '*ScreenshotGateTest'` and `node android/check-forbidden.mjs` |
| 09-02-3 | D-03, D-09, D-10 | T-09-06, T-09-07 | JSON round trip; 16 MiB stop; total-cap eviction order; 30-day retention; orphan sweep; identical still stored once; a session id that is not a UUID is refused | `./gradlew :app:testDebugUnitTest --tests '*RecordingStoreTest' --tests '*RecordingTimelineTest'` |
| 09-02-4 | D-02, D-06, D-07, D-08, D-11, D-20 | T-09-06, T-09-08, T-09-09 | First still, after still, before still only when the screen changed; slate before and after a capture; markers continue past the cap; id shared with the journal; metadata shape | `./gradlew :app:testDebugUnitTest --tests '*SessionRecordingTest' --tests '*SessionJournalTest'` |
| 09-03-1 | D-12, D-15 | T-09-11 | State at beat boundaries; the same time gives the same state; cuts with animations off; slates | `./gradlew :app:testDebugUnitTest --tests '*StoryboardTest'` |
| 09-03-2 | D-14, D-16, D-22 | T-09-11, T-09-12 | The player source has no gesture, bridge, or share path and calls the shared painter; exact copy strings | `./gradlew :app:testDebugUnitTest --tests '*RecordingPlayerTest'` |
| 09-03-3 | D-21, D-23 | T-09-13 | Requirement text, traceability rows, document sections, and the device-gap entry | `grep` checks in the task, then both full runs |

## Manual-only checks

| Behavior | Why manual | Steps |
|----------|------------|-------|
| No prompt appears while a session is recorded | Needs a phone or emulator and a running app | Pair, drive a cross-app task, watch the phone for any system dialog |
| Overlay animation at 30 fps or better in playback | Frame timing is a device measurement | Open Sessions, Watch, then `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone`; the 90th-percentile frame time is under 33 ms |
| Stills carry no frozen bead | The quiet frame is a compositor timing | Open a still in the player and look at the screen edge under the animated bead |
| A password screen is a slate | Needs a real login screen | Drive the agent to a sign-in form and watch the session |
| An agent `capture_screenshot` right after an action succeeds | The platform rate limit is in the system server | Call `click` then `capture_screenshot` at once |
| Bytes per session against the 2 to 3 MB estimate | Depends on real screens | Read "N stills · X MB" on the row after a 30-action session |

If no device is available these are logged in `android/DEVICE-GAP.md` and the phase continues. Condition 2 is then reported as unmeasured.

## Sign-off

- [x] Every task has an automated verify command.
- [x] No three consecutive tasks lack automated proof.
- [x] No watch-mode flags.
- [x] Existing test infrastructure is enough.
