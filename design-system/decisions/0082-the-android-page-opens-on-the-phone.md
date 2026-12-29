# 0082. On a phone, the Android page opens on the phone

- Status: Accepted
- Date: 2026-12-27

It redraws the first section of the page from [0068](0068-the-android-app-has-a-page-and-phones-start-there.md), and makes the second exception to the rule against scaling things in ([motion](../foundations/motion.md)).

## Context and problem statement

Home sends phones to `/android`, so for a visitor on a phone it is the first page of FSB. Its first section showed them everything a computer shows, in smaller type: a sentence, the version line, a way back to Home, a note about Google Play in 10px type and a link to its explanation, around a picture of the app 182px wide. The owner redrew it.

## Considered options

1. The owner's drawing: a big phone that fades out behind the name, the facts inside the button, two short links, and a phone that zooms and turns into its place as the page opens.
2. The same with the phone in its place from the start, which keeps the rule against scaling in.
3. The page as it was.

## Decision outcome

Chosen option: 1, by the owner. The entrance is an exception for this one picture on this one page, not a new pattern.

## Consequences

- **Up to 639px the first section has a layout of its own:** the phone, the name, the button with the version, the oldest Android and the size in it, then "Browser extension instead?" and "Why not Google Play?". The sentence under the name, the line of facts and the note are for wider windows.
- **The words keep their size and the picture gives way.** It gets the height that the bars (164px) and the words (188px) leave, from 170 to 500px, so the section does not have to shrink as a whole ([0007](0007-depth-pages-on-phones.md)).
- **The entrance plays once,** when the page has loaded and someone can see it: 1.1 seconds of zoom, 1.5 of turning. The clip loads meanwhile and starts when the phone has landed. In a wider window and under reduced motion the phone is in its place at once. If the page's script never comes, the phone sets off by itself after four seconds.
- **On a phone, the first phone is its pause button,** as far down as it shows. A tap stops the clip and the next one starts it, as a touch pauses FSB. The button ends where the picture has faded out: a mask alone doesn't stop taps in Safari, and the rest of the phone lies behind the name and the links.
- **The disc wears the keyboard focus there,** as a white ring. The screen clips an outline of the button, and the wallpaper in the clip is as orange as the site's own outline.
- **"Google Play" opens the explanation** at both sizes, in the note and in the short line. "Why, and how to check it" is gone.
- **The title is "Full Self Browsing for Android"** in every language. The browser's tab, search engines and the assistant keep the app's name, FSB for Android.
- **Three things differ from the drawing.** Each of the two links is 44px tall for a thumb, which costs the picture 6px. A clip still does not start by itself under reduced motion. The words follow the reading direction, so Hebrew and Arabic begin on the right in a wide window too.
- **A movement is set outside `@media` and taken away inside it.** In the built site Angular overlooks an `animation` that comes first in a rule inside `@media`, and nothing moves. Four movements of this page had stood still for that reason: the floating of the phones, the second hand of their clock, the opening of the explanation and the change from one step to the next.
- **The screen of a drawn phone keeps its layers to itself** (`isolation: isolate` on `.face`). Sorted by depth together with the tilted body, the picture came out in front of the pause button and took its clicks.

## Evidence

[Showcase surface](../surfaces/showcase.md#android-page) · [`android-page.component.scss`](../../showcase/angular/src/app/pages/android/android-page.component.scss) · [`android-page.component.ts`](../../showcase/angular/src/app/pages/android/android-page.component.ts) · [`android-page.component.spec.ts`](../../showcase/angular/src/app/pages/android/android-page.component.spec.ts) · [`showcase-build-smoke.test.js`](../../tests/showcase-build-smoke.test.js)
