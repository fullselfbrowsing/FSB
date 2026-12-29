---
quick_id: 261222-me6
type: review
depth: deep
date: 2026-12-22
base: acb1907
findings:
  critical: 2
  warning: 2
  info: 3
status: fixed
---

# Review of quick task 261222-me6

The whole diff from `acb1907` was read: the session's order, the layer, the wake screen, the capture behind the cover, the
overlay's locked mode, the pixels and their generator, the setting and the notification. The app was then run again on
the emulator, with an all-green test app that makes even a dim glimpse measurable.

## Critical

### CR-01: the app showed for about 0.2 s while the keyguard went (fixed, 6841a2c)

`WakeActivity` was solid to the eye but still translucent to Android. Android then draws the app under it as well, and
fades both in together as the keyguard goes, so the app showed through the half-faded wake screen, dimmed but readable.
It is a race: four of five wakes over Settings, and one of three over the green app. The earlier frame check looked for
light pixels only, and called these frames "other". The wake screen now calls `setTranslucent(false)` with the privacy
screen on. Twelve wakes in a row then let nothing through.

### CR-02: the app showed for the whole of a turn (fixed, 6841a2c)

Android takes every overlay off the screen while it turns the display. The cover's window now asks for
`SCREEN_ORIENTATION_LOCKED`, so the display does not turn under it. An app that only runs sideways is drawn upright
instead, and the agent can still use and picture it.

## Warning

### WR-01: one window that never answers cost the whole picture (fixed, 8efec05)

A hung app's small overlay window kept the first round of pictures waiting until the 3 s limit, and the agent got no
picture. The round now ends after 2 s. A missing app or keyboard still means no picture, and a missing bar is black.

### WR-02: reading the windows behind a menu could throw on a bare thread (fixed, 8efec05)

After a timeout that read runs on a thread of its own, where an exception would end the app. It is now caught, and the
picture has black there.

## Info, left as they are

- IN-01: a lock that is never confirmed keeps the layer up for 5 s, and then 1 s more for a dark screen.
- IN-02: a change of the setting during a session takes effect at the next one.
- IN-03: lint has six more notes than the build before this task, five `UseKtx` and one `InlinedApi`, both kinds the code
  already has. Two `ViewConstructor` notes, a new kind, were settled in the code.
