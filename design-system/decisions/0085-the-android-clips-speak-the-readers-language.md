# 0085. The Android clips speak the reader's language

- Status: Accepted
- Date: 2026-12-30

## Context and problem statement

The Android page, the root README and the Android guide exist in 14 languages, but the phone in their clips spoke English in all of them. Both clips were recorded from drawn pages, and the page behind the home screen one was not in the repository. The app had moved on as well: its setup shows the agents' logos now, and a way in without a computer. The owner asked for the clips in every language.

## Considered options

1. Draw the phone in pages of our own, with the words the app and Android really use, and record those pages once per language.
2. Record a real phone in each language. Its clock, its notifications and its speed differ from take to take, so no two languages would run alike.
3. Lay translated words over one clip without any. In the setup the words fly and blur along with the screen, and a README can draw nothing live.
4. Leave the clips in English.

## Decision outcome

Chosen option: 1. [`build-android-clips.mjs`](../../scripts/build-android-clips.mjs) opens the pages in [`scripts/android-clips/`](../../scripts/android-clips/home.html) in headless Chrome with their clock stopped, and moves them on frame by frame. The English clips were matched to the earlier recordings frame by frame before any other language was made.

## Consequences

- **The words are the ones a phone shows.** FSB's come from the app's `strings.xml` as the clip is recorded, and the ones of Android's Settings, Clock and permission dialog from Android's own translations. Only what the agent says it is doing, the calendar's entries and a few names were translated for the clips ([`words.json`](../../scripts/android-clips/words.json)).
- **When the app's words change, the clips have to follow.** `node scripts/build-android-clips.mjs --list` names the ones that still show the old words. Without `--list` it records them, and `node scripts/build-readme-phones.mjs` then builds the phones for the READMEs. CI does neither, and only checks the files.
- **Hebrew and Arabic mirror the whole phone,** as Android does. Clock faces, the camera's picture and the QR code do not mirror. What the page draws live over the clip keeps its distance from the side the language starts on.
- **Every language has the frames of the English clip,** because the page keeps its captions, its steps and its live clock in time with them.
- **The letters are Android's:** Roboto, and Noto for the scripts Roboto does not have, cut down to the characters in the clips. The recording stops when a character has neither, or when a word does not fit.
- **A language without clips gets the English ones,** on the site and in its READMEs. [`android-clips.json`](../../showcase/angular/src/app/core/android/android-clips.json) lists the languages that have their own. One that reads from right to left needs its own, because the page mirrors the date and the clock for it.
- **The built site holds each clip once.** `ng build` copies the assets into the folder of every language, so it leaves the clips out, and [`copy-android-clips.mjs`](../../showcase/angular/scripts/copy-android-clips.mjs) adds them afterwards.
- **The READMEs' phones** are drawn in the same Chrome with the same fonts, so they no longer need librsvg. This updates [0076](0076-the-readme-presents-the-android-app.md), where both clips were English in every README.
- **The pictures of the app** in the Android guide are screenshots, and stay in English.

## Evidence

[Showcase surface](../surfaces/showcase.md#android-page) · [`film.ts`](../../showcase/angular/src/app/pages/android/film.ts) `clipsFor` · [`words.mjs`](../../scripts/android-clips/words.mjs) · [`recorder.mjs`](../../scripts/android-clips/recorder.mjs) · [`build-readme-phones.mjs`](../../scripts/build-readme-phones.mjs) · [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) · [`benchmark-assets-parity.test.js`](../../tests/benchmark-assets-parity.test.js)
