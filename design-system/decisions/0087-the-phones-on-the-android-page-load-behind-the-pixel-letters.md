# 0087. The phones on the Android page load behind the pixel letters

- Status: Accepted
- Date: 2026-12-30

It changes what the first phone waits for in [0082](0082-the-android-page-opens-on-the-phone.md), and when that phone sets off if the page's script never comes.

## Context and problem statement

The two phones on `/android` play clips of about 0.7 and 1.5 MB. On a slow connection the owner often saw a video player's placeholder in their place. The browser inside Android apps, which opens the links in a chat, draws one: it covers a video that has no `poster` with a grey play button until the first frame. In every browser the first phone flew in with a black screen, and its clip started too early and kept stopping. The owner asked for all of this to load behind a loader, perhaps the F, S, B pixel loader on Home.

## Considered options

1. The letters where the phones are. The name and the download button work from the start, as before.
2. The letters over the whole page until everything has loaded. On a slow connection that would hide the button for up to 14 seconds, and it works after one.
3. No loader, and a clear `poster` that lets the still picture under the clip show.

## Decision outcome

Chosen option: 1, by the owner.

## Consequences

- **A screen is dark, with the letters on it, until its clip can play on.** Then it lights up with the clip running. After three seconds the still picture stands in, and the clip starts on that when it can.
- **On a phone, the first phone comes with its picture on.** Until that has loaded, the letters run in its place.
- **The letters wait one second,** so a fast connection shows none. They begin with F.
- **A clip starts once the rest of it will arrive in four fifths of the time it runs,** at the pace so far, or once the browser has stopped loading it, as Chrome does 15 seconds into a pause. Someone who presses play gets it at once.
- **The page works that out itself.** A browser says `canplaythrough` when it expects a clip to run to its end, but Chrome takes every second of a clip to weigh the same. These weigh most where a screen changes, so on a line of 300 to 500 kbit/s its word came up to 2.6 seconds too early.
- **A clip's `poster` is one clear pixel.** The still picture under it follows the theme, which a `poster` cannot.
- **The styles draw the loader, not a script.** On a slow connection the script is part of the wait. Home's loader is the same one. Under reduced motion it is a lit F that stands still; it used to move for everyone. On Hebrew and Arabic pages its letters are no longer mirrored.
- **If the script never comes,** the screens light, and the first phone sets off, after twelve seconds. It was four, and on a slow connection the script itself takes longer. Without JavaScript and in print the pictures show at once. Without JavaScript the clips are hidden as well, because the browser would lay an empty player over the pictures.
- **On an iPhone the stage of this page is not `fixed`.** Safari paints the bar under a page like the fixed element at the window's lower edge and keeps the first colour it finds there. On the way to **Set it up** that could be the black glass of the first phone. The bar then stayed black on the light page, and with the letters it did so more often.
- **Lighter clips would shorten the wait the most.** The ones of [0085](0085-the-android-clips-speak-the-readers-language.md) weigh about a quarter less than those before them.

## Evidence

The first phone on the built site, in Chrome as a phone whose processor is four times slower, on a line of 400 kbit/s with a delay of 300 ms. The name and the button show after 0.7 seconds in both.

| | Before | Now |
|---|---|---|
| Letters | none | from 1.9 to 7.1 s |
| The phone comes | at 4.8 s, its screen black | at 7.1 s, its picture on |
| Its picture shows | at 5.4 s | at 7.1 s |
| Its clip runs | from 8.4 s | from 11.8 s |
| The clip stops while it loads | 8 times, 3.2 s in all | never |

At 1.6 Mbit/s the phone comes as early as before, after less than a second of letters. On a fast connection no letters show. In Android's WebView 124 the grey play button lay over both phones before, and over neither now. That was tried on December 29, with the clips from before 0085.

In Safari on iOS 27.3 the clips play without a stop at 400, 800 and 1600 kbit/s: Safari itself waits until most of a clip has arrived. Its bar was black in the second section in 4 of 15 visits before, in 9 of 13 with the letters, and in none of 17 once the stage was not fixed.

[Showcase surface](../surfaces/showcase.md#android-page) · [`film.ts`](../../showcase/angular/src/app/pages/android/film.ts) and [its spec](../../showcase/angular/src/app/pages/android/film.spec.ts) · [`android-page.component.scss`](../../showcase/angular/src/app/pages/android/android-page.component.scss) · [`pixel-loader.component.scss`](../../showcase/angular/src/app/components/pixel-loader/pixel-loader.component.scss) and [its spec](../../showcase/angular/src/app/components/pixel-loader/pixel-loader.component.spec.ts) · [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js)
