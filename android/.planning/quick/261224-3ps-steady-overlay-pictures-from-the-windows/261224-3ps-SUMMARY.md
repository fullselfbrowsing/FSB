---
quick_id: 261224-3ps
status: complete
date: 2026-12-24
commits:
  - d1dfed65
  - 89c8a717
---

# Quick Task 261224-3ps: the overlay stays while FSB takes pictures of the screen

FSB cleared its whole overlay for each picture of the screen, about once for each thing the agent did. On Android 14 and
later it now takes the picture from the windows under the overlay, and the overlay stays.

## What changed

- **Which way a picture is taken** (`WindowParts.way`): from the windows while the pill, the glow or the line is up;
  Android's own screenshot otherwise, before Android 14, and when the agent asks for the overlays. Nothing clears the
  privacy screen, as before.
- **What a picture needs** (`WindowParts.whole`): an app or keyboard that could not be taken means no picture. A secure
  one is black in its place. Under the privacy screen that still means no picture.
- **When there is none** (`ScreenshotGrab.kt`): a replay picture is skipped and the next one catches up. The agent's own
  screenshot clears the overlay, since the agent must have it.
- **The pill** (`PhoneAccessibilityService.ownInFront`): a window that cannot be read yet no longer counts as FSB's own.

## Found while checking, not in the plan

- **A sheet open before the agent began** was pictured on black, where the old build showed the page behind it. FSB now
  remembers which windows were in front whenever it watches the screen anyway, and not only while the overlay is up. It
  keeps their numbers and places, never what they show.
- **FSB may read no window at all** after its service is switched off and on again within a second or two through adb. It
  happens on the build before this one too, and Android lists the service as crashed then. A build installed over the
  running service with adb, close to what the updater does, came through 8 times out of 8, 4 with each build. Not looked into further.

## Checks

| Check | Result |
| --- | --- |
| Unit tests | 1,994: none failed, 1 skipped as always |
| Android lint, debug and release builds | No errors |
| Blinks on the emulator, old build | 21 in four recordings |
| Blinks on the emulator, new build | None, and the privacy screen was never cleared |
| Time of a tap, two rounds each | 965 and 1,134 ms, 976 and 990 before |
| Time of the agent's own screenshot, four rounds each | Medians 417 to 703 ms, 331 to 481 before |

The review was done in the same chat, over the whole change. Its two questions were checked: the first picture of a
session does not blink the pill as it comes up, and the windows are followed on a background thread. Two comments that
still said a picture clears the overlay were corrected.

## On the owner's S24

Release-signed over the first 261224-2y0 build, data and pairing kept. With 11 taps and a screenshot each, the pill and the
glow on an unlocked phone, and the orange line on one FSB woke, were not cleared once. Before, 12 taps cleared them 12
times. A control screenshot that has to clear the line did, and showed in the same log.

## Not done yet

- On the S24: the replay's pictures, the keyboard, and two apps side by side (`DEVICE-GAP.md`).
- Android 11 to 13 keep the blink. They cannot picture a single window.
