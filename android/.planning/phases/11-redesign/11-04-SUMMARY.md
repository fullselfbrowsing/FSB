---
phase: 11-redesign
plan: 04
subsystem: phone-app
one_liner: Sessions are two-line rows you swipe away with Undo, and the player has a full screen whose controls hide.
completed: 2026-12-21
---

# Plan 11-04 summary

- A row shows the first picture of its recording, when it was, the app's name, its size and its actions. A row with a recording plays it.
- Swiping left past 112 dp deletes a session. Undo lasts 6 seconds, longer for someone who asked Android for more time to act. The files go when the time is up, when another is deleted, or when the person leaves the app or the panel. TalkBack has a Delete action and a keyboard's Delete key works.
- `PlaybackPainter` draws the recording for the stage, the full screen and the saved video. The player no longer draws with Compose.
- Full screen hides the system's bars. The controls hide after 3 seconds while it plays, never under TalkBack, and come back when it ends.
- A session that starts by opening an app with `open_tab` is named after that app, as `navigate` already was.

Checked on the emulator next to the design, dark and light, with sessions recorded through a stand-in terminal.
