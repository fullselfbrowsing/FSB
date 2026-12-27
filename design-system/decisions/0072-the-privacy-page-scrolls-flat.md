# 0072. The privacy page scrolls flat

- Status: Accepted
- Date: 2026-12-26

Amends [0007](0007-depth-pages-on-phones.md): the privacy page, which that record left as a scrolling document on a plane of its own, has no planes in depth any more. The four other depth pages keep every rule of 0007.

## Context and problem statement

The privacy page was a depth page like Home: an overview, the policy and the site index stood on three planes, and scrolling flew a camera between them. The policy is one long text that people read from top to bottom, look something up in, or reach through a link such as `/privacy#telemetry-disclosure` in a store listing. A camera between its parts adds nothing to reading, and the scroll that moved it was not the browser's own. The owner asked for the depth and the 3D scroll to go on this page only, with everything else as it was.

## Considered options

1. A flat mode of the depth stage: the same markup, chrome and engine, with the parts in one scrolling column.
2. Move the page to the flat family, with the shell's links and footer, as `/legal` has.
3. Keep the three planes and only drop the flight between them.

## Decision outcome

Chosen option: 1, by the owner. Option 2 changes the nav, the rail, the page menu and the site index, which were to stay. Option 3 still stops the scroll between the parts.

The owner also chose two details. The policy starts right below the overview, with no opening that fills the window. The groups of the site index keep their slight drift toward the mouse.

## Consequences

- **One attribute.** `data-depth-flat` on the stage switches it on, and only privacy carries it. In the engine and in depth.scss every difference depends on that attribute, so the other pages run as before.
- **Gone on privacy:** the camera, the blur, the scaling to fit, the lean at the ends, one section per swipe, and `inert` on the parts out of view. Wheel, trackpad and touch scroll the browser's own way.
- **Kept on privacy:** the rail with the section being read, the keys, `#fragment` links, the folding logo, the page menu, the fades under the nav and above the menu, and the site index, which fills the last screen.
- **The parts stay three.** The policy page keeps its three `.fsb-depth-layer` blocks, because the assistant's index, the folding logo and the rail count them.
- **Readable before scripts run.** Nothing has to be hidden until the engine starts, so the whole policy shows at once.
- A new page that is mostly one long text can use the same attribute. A page made of sections stays in depth.

## Evidence

[Showcase](../surfaces/showcase.md) · [`privacy-page.component.html`](../../showcase/angular/src/app/pages/privacy/privacy-page.component.html) `data-depth-flat` · [`depth-engine.ts`](../../showcase/angular/src/app/layout/depth/depth-engine.ts) `flat`, `follow`, `glide` · [`depth.scss`](../../showcase/angular/src/styles/depth.scss) `.fsb-depth[data-depth-flat]`, `--depth-foot` · [`depth-sway.ts`](../../showcase/angular/src/app/layout/depth/depth-sway.ts) `onScreen` · [`assistant-pointer.ts`](../../showcase/angular/src/app/core/assistant/assistant-pointer.ts) `isFlat` · [`depth-engine.spec.ts`](../../showcase/angular/src/app/layout/depth/depth-engine.spec.ts) · [showcase-privacy-page.test.js](../../tests/showcase-privacy-page.test.js)
