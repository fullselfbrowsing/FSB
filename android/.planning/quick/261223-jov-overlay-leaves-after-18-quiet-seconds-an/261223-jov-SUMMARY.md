---
quick_id: 261223-jov
status: complete
date: 2026-12-23
commits:
  - f80bbca
  - a43e68f
  - 3c9a65e
  - ef0e5d7
  - dcfecad
  - f44c471
  - c44d4d0
---

# Quick Task 261223-jov: the overlay leaves after 18 quiet seconds, and at once when the phone locks

The owner's plan, done and seen working on the emulator. Nothing was pushed. With the owner's yes, a release build of it
together with 261223-32z's branch went on their S24 at 15:26 the same day.

## What changed

- **18 seconds of quiet** (`indicator/VisualSession.kt`). The pill and the glow leave 18 seconds after the agent's last
  call, reads included, where they stayed 60 after its last action. Its next action brings them back, and the timer
  carries on when that is within a minute. "Paused" and "Reconnecting to terminal" leave after 18 seconds too.
- **Gone with the lock** (`session/AndroidProtectedSession.kt`, `PhoneAccessibilityService.kt`). An interruption, the end
  of a session, the power key and the lock screen take the overlay down. Before, it was only hidden while the lock screen
  was up, so an unlock within its minute brought the old step back over an agent that was paused.
- **A quiet agent on a phone FSB woke** (`session/TouchToLockLayer.kt`, `session/PrivacyPainter.kt`). The tab drops its
  step and time, and the letters settle on the F and draw no frames. The layer stays, and the phone still locks 60 seconds
  after the last call, as the owner approved.
- **How long things stay is read from the clock that goes on while the phone sleeps.** On the screen's own clock, what was
  left of a task would still have been there at an unlock hours later.
- **A capability counts as the agent acting** once the owner has approved it (`capability/CapabilityController.kt`).

The task's session goes on for a minute without the overlay, so a session replay keeps its timer and its closing pill. No
new words, no translations, no server change.

## Checks

- The new tests failed before the code and pass after it. The full run on the final code: 1898 tests, 0 failed, 1
  skipped. Lint reports no errors and the same 209 warnings as before. The repository, README and pixel table checks pass.
- That run first failed on one older test, `AppAccessStopsTest`, which looked for the window event's line as it was written
  before the first review fix. What it protects still holds, and it now follows the new line (c44d4d0).
- An Android 15 emulator, before and after, through every row of the plan: see `android/DEVICE-GAP.md`.
- The review is in `261223-jov-REVIEW.md`: two warnings, both fixed.
- A trial merge with the unmerged branch of 261223-32z, which rewrote the pixels: only `.planning/STATE.md` and
  `android/DEVICE-GAP.md` clash, 1907 tests, 0 failed. That build on the emulator drew 239 frames in 4 seconds while the
  agent worked, none in 6.5 seconds once it was quiet, and 242 in 4 seconds after its next action.

## Not checked

- The owner's S24, beyond the app starting there with its pairing kept and connecting again. `android/DEVICE-GAP.md`
  lists three things to look at.

## Left out

- The phone's own lock stays at 60 seconds. At 18 it would cut in on about one pause in ten and cost a wake, a PIN and
  usually a new snapshot each time. It would also need the "60 seconds" in 14 languages and a server change upstream.
