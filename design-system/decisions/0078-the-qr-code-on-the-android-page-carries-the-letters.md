# 0078. The QR code on the Android page shifts into F, S and B

- Status: Accepted
- Date: 2026-12-26

## Context and problem statement

The Android page shows a QR code for the download on screens 960px and wider ([0068](0068-the-android-app-has-a-page-and-phones-start-there.md)). The owner asked for the pixel letters of the loader on Home, F, S and B, inside that code: the noisy black squares of the code itself should shift into the letters, and the code should go on opening the download.

A QR code holds an address, then filler that fills up the space, then check bytes that follow from both. Readers stop at the end of the address. So the filler can be anything, and with it more than half of the squares.

## Considered options

1. Choose the filler so that the noise of the code thickens into a letter. Each letter is a whole code for the same address.
2. Orange letters in a white window in the middle of the code, paid for with error correction. This was built first.
3. All squares leave the code and pack into a solid letter.

## Decision outcome

Option 1, by the owner, who had this in mind from the start.

- **Four codes for one address:** the plain one, F, S and B. Each is a valid code, and none of its error correction is spent. The page goes through them in that order and starts over.
- **The code** is 57 squares a side at level M, drawn at 3px a square inside a white edge four squares wide, the quiet zone the standard asks for. Its squares are black on white only.
- **A letter** is the loader's 3 by 5 grid, each pixel 8 by 8 squares. The squares that hold the address cannot move, so a letter has stray squares in it. That is the look: the letter comes out of the noise.
- **Squares move, they do not blink.** Each goes to the nearest free place. Where the counts differ, two slide into one place or two leave from one. They set off in a sweep, from another side each time.
- **The code rests for 1.4 seconds and shifts for 0.7,** because it cannot be read in the middle of a shift. A change to these times has to keep the rest at least twice as long as the shift.
- **The code is the plain one, at rest,** under reduced motion, in print, and until the script starts. It moves only where it can be seen: on the download section, in a tab in view, on a screen wide enough to show it.
- **The rule for any mark in a QR code of ours:** draw it with the filler before covering anything. A mark that has to cover squares may spoil at most a third of the bytes each block can put right, and never a corner marker, a timing line, or the squares that name the level, the mask or the version.

## Consequences

- [`build-android-qr.mjs`](../../showcase/angular/scripts/build-android-qr.mjs) draws the four codes from the address in `android-release.json` and the letters in `pixel-sequence.json`. Run it with every release of the app. [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) fails until it has run.
- The code's box grows from 132px, before there were letters, to 197px.
- The filler is not the one the standard names (the bytes EC and 11, in turn). A reader that insists on it would refuse the letters. None of the five below does, and the plain code uses the standard's own.
- A longer address leaves less filler. Up to version 10.20.30 of the app the weakest pixel of a letter has at least 70% of its squares right; the test asks for two thirds.
- Option 2 worked and was turned down for its look: the letters sat on the code and did not come out of it. It also cost 3 of the 11 bytes a block could repair. Option 3 gives the cleanest letters and no code while they show.

## Evidence

The states were drawn from the page as the build writes it and from the shipped `qr-letters.ts`, on a dark and on a light page, at 3px and at 6px a square. Five readers read them: Core Image and Vision of macOS, ZXing in C++ and in JavaScript, and jsQR.

- Each reader read the plain code, F, S and B every time. Of 2,960 reads, with a picture every 20 ms of every shift, none gave another address.
- A shift cannot be read for 220 to 280 ms, so the code can be read about 88% of the time.
- Through a simulated camera (near, at arm's length, far, out of focus, tilted, noisy) Core Image, Vision and ZXing in C++ read all of the new codes. Under a strong blur Core Image read 17 of 24, and 20 of 24 of the first version. The two readers in JavaScript cope badly with a tilted picture of either version.
- No phone has scanned it yet, and Google's own reader was not among the five.
- About 230 to 400 of the 1,650 to 1,800 black squares move in a shift, most of them by a few squares ([`qr-letters.spec.ts`](../../showcase/angular/src/app/pages/android/qr-letters.spec.ts)).
- Russ Cox described the method: [QArt Codes](https://research.swtch.com/qart).
