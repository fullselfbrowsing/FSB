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

- **Three codes for one address:** F, S and B. Each is a valid code, and none of its error correction is spent. The page goes from F to S to B and straight back to F. No code without a letter shows in between.
- **The code** is 57 squares a side at level M, drawn at 3px a square inside a white edge four squares wide, the quiet zone the standard asks for. Its squares are black on white only, at rest and in the air.
- **A letter** is the loader's 3 by 5 grid, each pixel nine blocks of 3 by 3 squares with a hole in the middle of each block. Three clear squares run around the letter, so that the noise ends before it. The owner chose the texture in steps: solid pixels were far too solid, and a mesh with a hole at every second square was not blocky enough. The squares that hold the address cannot move, so a letter has stray squares in it. That is the look: the letter comes out of the noise.
- **The motion follows the privacy screen of the Android app,** by the owner's wish. Every square sets off at its own random moment. The squares the next letter needs go to the nearest free place. With them fly the sparks: 250 pairs of black squares that trade places, so that more than 700 squares are on their way in one shift.
- **Squares move, they do not blink.** Where the counts differ, two fly to one place or two leave from one. The corner markers, the timing lines and the alignment squares never move.
- **Everything is black.** On the privacy screen new pixels flash orange. Orange squares in the air were built here too, and the owner turned them down.
- **A letter stands for 0.9 seconds and shifts in 0.56,** because the code cannot be read in the middle of a shift. A change to these times or to the number of sparks has to leave a letter standing for at least 0.8 seconds, and longer than it shifts.
- **The code stands still on the F** under reduced motion, in print, and until the script starts, as the privacy screen does. It moves only where it can be seen: on the download section, in a tab in view, on a screen wide enough to show it.
- **The rule for any mark in a QR code of ours:** draw it with the filler before covering anything. A mark that has to cover squares may spoil at most a third of the bytes each block can put right, and never a corner marker, a timing line, or the squares that name the level, the mask or the version.

## Consequences

- [`build-android-qr.mjs`](../../showcase/angular/scripts/build-android-qr.mjs) draws the three codes from the address in `android-release.json` and the letters in `pixel-sequence.json`. Run it with every release of the app. [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) fails until it has run.
- The code's box grows from 132px, before there were letters, to 197px.
- The filler is not the one the standard names (the bytes EC and 11, in turn). A reader that insists on it would refuse the letters, and there is no other code to fall back on. None of the five readers below does.
- A longer address leaves less filler. Up to version 10.20.30 of the app the weakest pixel of a letter has at least 67% of its squares right. The test asks for 60%, and plain noise would have about 50%.
- Option 2 worked and was turned down for its look: the letters sat on the code and did not come out of it. It also cost 3 of the 11 bytes a block could repair. Option 3 gives the cleanest letters and no code while they show.
- The first version of option 1 went back to a code without a letter after every B, rested for 1.4 seconds, shifted for 0.7, and sent the squares off in a sweep. The owner asked for a quicker one with more particles and no blank in between. It could be read 88% of the time; this one trades part of that for the motion.

## Evidence

The letters were drawn from the page as the build writes it and from the shipped `qr-letters.ts`, on a dark and on a light page, at 3px and at 6px a square. Five readers read them: Core Image and Vision of macOS, ZXing in C++ and in JavaScript, and jsQR.

- Each reader read F, S and B every time. Of 1,680 reads, with a picture every 20 ms of every shift, none gave another address.
- A shift cannot be read for up to 380 ms, so the code can be read 74% of the time.
- With solid letters, the same sparks and a shift of 0.6 seconds the unreadable stretch reached 460 ms. The shift was shortened and the sparks were kept.
- Through a simulated camera (near, at arm's length, far, out of focus, tilted, noisy) Core Image, Vision and ZXing in C++ read all three letters at rest. Under a strong blur ZXing read all of 24, Vision 22 and Core Image 13. The holes cost something there: of the solid letters Vision read all and Core Image 19. The two readers in JavaScript cope badly with a tilted picture of either.
- No phone has scanned it yet, and Google's own reader was not among the five.
- 745 to 813 of the 1,540 to 1,700 black squares are on their way in a shift ([`qr-letters.spec.ts`](../../showcase/angular/src/app/pages/android/qr-letters.spec.ts)).
- The privacy screen, for comparison: a letter stands for 428 ms and changes in 700 ([its design](../../android/design/locked/README.md)). At that pace the code could be read about 55% of the time.
- Russ Cox described the method: [QArt Codes](https://research.swtch.com/qart).
