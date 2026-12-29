# 0080. The website's assistant wears the site's orange

- Status: Accepted
- Date: 2026-12-26

It changes one part of [0067](0067-the-website-answers-questions.md), which put the assistant's bar on the website in the overlay palette.

## Context and problem statement

The bar came to the website as FSB draws it on other people's pages: black glass and `#ff8c00`. There that orange has to stand apart from the page. On FSB's own website it stands next to the brand orange `#ff6b35`, in the chart on Stats, in the countdown on Prometheus and on the rail, and looks like a mistake. The owner saw it on the send button: "not the same as the FSB orange that the showcase site uses".

## Considered options

1. The whole bar, and the mark it puts on the page, in the site's orange. The black glass stays.
2. The send button alone.
3. The overlay's orange stays.

## Decision outcome

Option 1. With option 2, the button would stand next to a text box edged in the other orange. The bar is still a sample of the product in its shape, its glass and the way it moves.

## Consequences

- **The orange comes from the site's tokens,** which reach into the bar's shadow root: `--primary` for the send button, rings, focus, level bars, glow, Open and Start listening; `--primary-tint` for what the visitor said and for links in a card; `--primary-gradient` for the line that shows work.
- **The rest keeps the `--fsb-ov-*` values:** the glass, the greys, the green of Done, the red of the microphone, and the near-black ink on the orange. The site's white `--on-primary` would have a contrast of 2.8 there, the ink has 7.
- **The mark is the site's orange on every page.** `.fsb-shown` reads `--fsb-shown`, which is set at the root, because PhantomStream has a blue `--primary` of its own.
- **On the Concierge page the orange is the ground.** There the send button is black with the lighter orange, like that page's own buttons, the lighter orange lights the window's edge, and the focus gets a second, black ring (`:host(.on-orange)`). The page sets `--fsb-shown` to its ink on its orange sections. The overlay's orange was hard to see there, too, with a contrast of 1.2.
- **No shadow lies on the orange,** because the same orange looks darker under one. A ring is painted above the bar's shadow. The pill's shadow is a layer of its own below the round buttons (`.dock::before`), because the pill lies above them: they come out of it.
- **Nothing changes on other websites.** Heads up, the status pill and all else FSB draws there keep `#ff8c00` ([0003](0003-overlay-accent-ff8c00.md)).

## Evidence

[Showcase surface](../surfaces/showcase.md#assistant) · [`assistant-bar.component.scss`](../../showcase/angular/src/app/core/assistant/assistant-bar.component.scss) · [`assistant.scss`](../../showcase/angular/src/styles/assistant.scss) · [`concierge-page.component.scss`](../../showcase/angular/src/app/pages/concierge/concierge-page.component.scss) · [`assistant-bar.component.spec.ts`](../../showcase/angular/src/app/core/assistant/assistant-bar.component.spec.ts)
