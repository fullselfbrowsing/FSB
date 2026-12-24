---
phase: 11-redesign
plan: 05
subsystem: phone-app
one_liner: A session can be saved to the gallery as an MP4 that shows what the player shows.
completed: 2026-12-21
---

# Plan 11-05 summary

- `VideoExport` draws every frame off screen and encodes it with the phone's H.264 encoder through OpenGL, so each frame carries its own time. Three painters draw neighbouring frames at once.
- `Gallery` writes to `Movies/FSB` through MediaStore with no storage permission. The file is pending until it is whole, and a stopped or failed save leaves nothing behind.
- Saving goes on when the player is closed, and its message follows the person to the panel. Only a full phone is told to free up space.
- The pill's short blur as it comes and goes is not in the video: a bitmap canvas has no blur effect.

Checked on the emulator: a 7.4 second session became a 222 frame, 720 x 1560 video in about 5 seconds, with the pill, highlights, ripples and slates in it. Cancel left no file. Not checked: a full phone, and a phone's own hardware encoder.
