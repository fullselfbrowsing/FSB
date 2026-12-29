# 0068. The Android app has a page, and phones start there

- Status: Accepted
- Date: 2026-12-25

## Context and problem statement

FSB has an Android app, and the website did not say so. Home offers a Chrome extension, which a phone cannot install, so a visitor on a phone had nothing to do there.

## Considered options

1. A page of its own at `/android`, and phones that open Home start on it.
2. The same page, linked from Home, with phones staying on Home.
3. Start only Android phones there, and leave iPhones on Home.

## Decision outcome

Chosen option: 1, by the owner: every phone, as designed. The page is the part of FSB a phone can use, and an iPhone's owner learns there that the app is for Android.

## Consequences

- **`/android` is the fifth depth page**, with two sections: the app, and how to set it up. It follows the rules of [0007](0007-depth-pages-on-phones.md).
- **A small script in `index.html` moves a phone** from Home to the page before anything draws, once per tab. Someone who then picks Home in the menu gets Home. Search engines, a browser without JavaScript and a link to a part of Home get Home as it is.
- **The phones on the page play clips of the app**, one per theme, over a still picture. The reader's own time, date, battery and connection are laid over the home screen. A clip plays only while its section is in view, has a pause button, and does not start under reduced motion.
- **The version, size, address and QR code of the download have one source**, `android-release.json`. A new release of the app changes that file.
- Home and About name the phone beside the browser, and the page list, the footer, the sitemap and the crawler files list the page.

## Evidence

[Showcase surface](../surfaces/showcase.md) · [`pages/android`](../../showcase/angular/src/app/pages/android/android-page.component.ts) · [`index.html`](../../showcase/angular/src/index.html) · [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js)
