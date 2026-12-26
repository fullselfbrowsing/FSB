# 0078. The QR code on the Android page carries the F, S, B letters

- Status: Accepted
- Date: 2026-12-26

## Context and problem statement

The Android page shows a QR code for the download on screens 960px and wider ([0068](0068-the-android-app-has-a-page-and-phones-start-there.md)). The owner asked for the pixel letters of the loader on Home, F, S and B, to move inside that code, and for the code to go on opening the download.

A QR code splits its bytes into blocks, and each block can put right a set number of wrong bytes. Anything drawn over the code spends some of that. Error correction does not bring back the patterns a reader finds the code by: the three corner markers, the timing lines, and the squares that name the level, the mask and the version.

## Considered options

1. A window for the letters in the middle of a denser, stronger code that keeps GitHub's address.
2. The same window in the code as it was: 41 squares a side, level M.
3. A short address on the site that forwards to the file, which fits a level H code of the old size.
4. Small letters, one square of the code to a letter pixel, in the code as it was.

## Decision outcome

Option 1, by the owner: GitHub's own address, large letters, and a denser code drawn larger.

- **The code** is 49 squares a side at level Q. Each of its six blocks puts right 11 wrong bytes. It is drawn at 3px a square, inside a white edge four squares wide, the quiet zone the standard asks for.
- **The window** is 8 by 12 squares in the middle of the code, all white. The letters are the loader's 3 by 5 grid, each pixel 2 by 2 squares, with one clear square around them. The dots are `--primary`, and an unlit dot stays faintly visible, as on Home.
- **The rule: a mark inside a QR code may spoil at most a third of the bytes each block can put right.** Count it as if a reader got every square under the mark wrong, because during a sweep it may. Here that is 3 of 11. The mark covers no corner marker, no timing line and none of the squares that name the level, the mask or the version. It may hide one alignment pattern, the one in the middle.
- **The code is whole, with no window,** under reduced motion, in print, and until the script starts the letters.
- **The letters move only where they can be seen:** on the download section, in a tab in view, on a screen wide enough to show the code.
- **One sequence.** The loader and the code both draw from [`pixel-frame.ts`](../../showcase/angular/src/app/components/pixel-loader/pixel-frame.ts), so the two cannot drift apart.

## Consequences

- The code's box grows from 132px to 173px: 147px of code, 12px of white on each side, and the border.
- The address may grow to 108 bytes. Past that the code needs a larger version, the window sits elsewhere in it, and [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) fails until the window is weighed again.
- A release of the app changes the drawing of the code and nothing else. Its level and its window stay as they are.
- Option 2 read in every frame and was still turned down: the window cost 4 of the 8 bytes a block of that code repairs, and with 18 more wrong squares scattered over it the code no longer read at all. Option 3 was the strongest and needed a forwarding address on the server. Option 4 gave letters 8px wide.

## Evidence

Each state was drawn from the page as the build writes it and read with the QR reader built into macOS (Core Image).

- All 769 states read on a dark and on a light page, at 3px and at 6px a square, sharp and blurred by 0.3 of a square: the whole code, a frame every 41 ms through each letter in each of the eight sweeps, and every square under the window turned the wrong way round.
- With the letters in it and 22 more wrong squares scattered over it, the code read 25 times of 25, and 22 times of 25 with 30. The old code with nothing in it read 20 times of 25 with 22, and 5 times with 30.
- On a dark page the code took a blur of 1.35px with the white edge four squares wide, and 1.12px with three.
- [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) reads the address back out of the drawing square by square, and counts the bytes under the window in every block.
- [`android-release.json`](../../showcase/angular/src/app/core/android/android-release.json): `qrLevel`, `qrMark` and `qrPath`. [`android-page.component.html`](../../showcase/angular/src/app/pages/android/android-page.component.html), [`.ts`](../../showcase/angular/src/app/pages/android/android-page.component.ts) and [`.scss`](../../showcase/angular/src/app/pages/android/android-page.component.scss) draw it.
