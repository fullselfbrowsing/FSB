# 0076. The repository README presents the Android app

- Status: Accepted
- Date: 2026-12-26

## Context and problem statement

FSB for Android has a guide of its own in [`android/README.md`](../../android/README.md), which most visitors to the repository never open. The owner asked for its main points in the root README, without letting the app dominate: about 30% of the guide's text, an Android badge, and two demos after the FSB screens, one of the setup and one of FSB at work. The demos had to be sharp and run at 24 frames per second or more.

## Considered options

1. **The text:**
   - spread over the sections about the browser;
   - one section of its own, with a short mention where a reader would miss the phone.
2. **The demos:**
   - GIFs, which hold 256 colours and grow large at this frame rate;
   - the clip in the Android guide, which runs at 12 frames per second;
   - the site's own clips, which run at 60, as animated WebPs;
   - the same clips as animated AVIFs.
3. **The architecture chart:**
   - the phone beside the left-to-right browser lane of [0038](0038-readme-languages-rotating-screens-and-live-badges.md);
   - browser and phone as two columns.

## Decision outcome

**The browser stays first.** The tagline, the screens and the video are unchanged. The phone gets a badge, two clips below the video, and one section before Architecture, with the setup and the rules for staying in charge folded away. The Android guide keeps its full text, and the README links to it in the reader's language.

**The setup steps come from the site's catalogs** (`android.setup.*`), so their button names match the app in every language. The download link goes to the site's Android page, which knows the current release, so the README names no version and no file.

**The two clips** come from `scripts/build-readme-phones.mjs`. The site draws the clock, the date and the status bar live over its clips. A README cannot, so the script draws a fixed time into the picture, along with the phone of the Android page.
- They run at exactly 30 frames per second, which is every second frame of the source.
- They are AVIFs. The first version was WebP, and in Safari it fell from 30 frames per second to about 6 within 20 seconds, because Safari draws every earlier frame of a WebP again to show the next one. In an AVIF it goes back to the last key frame at most, so there is one every 15 frames. The AVIFs are also smaller, and closer to the source.
- A browser that cannot show AVIF gets the still.
- They are 440 px wide and shown at 220, or at 128 on a narrow screen, so the two always stand side by side.
- With reduced motion, each holds one telling moment. The first frame of the setup would say little.

**The chart runs in two columns.** With the phone beside a left-to-right lane, the text would shrink to 71%. In columns it keeps 99 to 100% of its size in all 14 languages, and it is larger on a phone too. The server's links end at the extension's worker and at the app, because Mermaid paints a linked frame over the labels next to it.

**The Android guide shows the second clip too.** Its own clip ran at 12 frames per second, and the recording behind it held no more than 5 to 20 where it played at normal speed, so encoding it again would not have made it smooth.

This updates the chart's layout and the reduced-motion rule for README loops in 0038.

## Consequences

- `tests/benchmark-assets-parity.test.js` also checks the Android badge, the clips' place, frame rate, key frames, size and stills, and that each language links its own Android guide at an anchor that exists there.
- Google asks for a credit line wherever its robot is shown. Every README ends with it, in English, and the test looks for it.
- A new clip in `showcase/assets/android` means running `node scripts/build-readme-phones.mjs` locally, with FFmpeg, librsvg, libavif and libwebp installed. CI only checks the committed files.
- The website's assistant skips the new section, so it keeps giving the Android page's own steps.

## Evidence

[README](../../README.md) · [Android guide](../../android/README.md) · [Clip builder](../../scripts/build-readme-phones.mjs) · [README copy](../../scripts/readme-locales.mjs) `androidScreens`, `androidSetup`, `architectureDiagram` · [README art builder](../../scripts/build-readme-art.mjs) · [The Android page](0068-the-android-app-has-a-page-and-phones-start-there.md)
