---
quick_id: 261223-ryv
status: complete
date: 2026-12-23
commits:
  - ab6b22f
  - c16e6e8
---

# Quick Task 261223-ryv: the connection line follows the ping

The owner asked for a red flat line when the phone is paired and not connected, and for a beat that is smoother and slower
on a low ping and higher on a high one.

## What changed

- **Not connected** (`ConnectionCard.kt`): the line is flat and red whenever a pairing is stored: while the phone
  reconnects (it was grey with small blips), while it waits for Reconnect (as before), and with FSB off in Accessibility
  (it was the empty grid). With no pairing the grid stays empty.
- **Connected** (`ConnectionTrace.kt`): each answered ping draws its own beat. The design's beat became one curve that the
  ping stretches and smooths, or narrows and raises, in 25 steps from 40 to 400 ms. At about 125 ms it is the design's,
  dot for dot. An answer starts one beat up to there, two up to about 260 ms, and three above.
- **`HandsetState.kt`** keeps each answer's ms with its time. The ping itself, every 2 seconds while the card is on
  screen, did not change.
- **`SettingsPalette.kt`** lost the two grey colours, which nothing draws now.

No words on screen changed.

## Checks

| Check | Result |
|---|---|
| Unit tests | 1,912: none failed, 1 skipped as always. 4 are new, and 2 about the grey line are gone |
| Android lint | No errors |
| `check-forbidden.mjs`, `check-repo-boundary.mjs`, `check-readme.mjs` | Clean |
| Emulator, Android 15, light and dark: pings of about 6, 125, 203 and 504 ms | A low wave, the design's beat, two taller beats, three of the tallest |
| Emulator: the terminal stopped | Red and flat from edge to edge in the first picture after it, 66 ms later. Back with the terminal |
| Emulator, light and dark: waiting for Reconnect, FSB off, unpaired | Red and flat, red and flat, the empty grid |
| Emulator: animations removed | The picture stands still, to the pixel, and follows the ping |
| Review of the diff | One note corrected (`261223-ryv-REVIEW.md`) |

The emulators ran read-only, with Wi-Fi and data off, against a throwaway terminal on its own port, so nothing was kept or
sent. The owner's hub on 7225 and their S24 were not touched.

The first dark pictures and clips were taken with animations still off by mistake, and were taken again on fresh emulators.

## Not checked

- Anything on a phone. `android/DEVICE-GAP.md` has the two checks left, and `13-HUMAN-UAT.md` test 7 now expects red.

## Known and left as it is

- When the computer vanishes without closing the connection, such as its lid closed, the line runs flat but stays orange,
  under "Bound", for the 25 to 50 seconds the phone needs to notice. This was so before.
