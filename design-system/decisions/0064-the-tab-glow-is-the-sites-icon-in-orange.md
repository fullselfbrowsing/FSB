# 0064. The tab glow is the site's icon in orange, with a halo

- Status: Accepted
- Date: 2026-12-25

It replaces the look of the tab glow that [0056](0056-the-autopilots-tab-comes-forward-and-glows.md) set. When the mark shows, who gets it and how the page's icon links are handled stay as 0056 has them.

## Context and problem statement

0056 marked a tab the autopilot works in behind the user with an orange ring around the site's icon. The owner asked for the icon itself to glow orange.

A tab's icon is 16 points square, 32 pixels on a dense screen, and a page can draw nothing outside it. So a glow has to fit inside the picture, and the room it takes is taken from the icon.

Four looks were drawn from six real site icons with the canvas code the extension would run, on a light and a dark tab strip, and shown to the owner.

## Considered options

1. Keep the ring.
2. Recolour only: the icon at full size, redrawn in orange.
3. Recolour and halo: the icon in orange at 24px, with a glow that follows its shape.
4. Recolour inside the ring.

## Decision outcome

Chosen option: 3, by the owner, with two more choices of theirs. While a run works, the orange icon takes turns with the site's own icon. And every icon gets the same look: no ring is kept for an icon that is orange already.

The pictures showed what each choice costs. Fading the orange icon to 45%, as the ring faded, nearly hid it, so the low beat is the site's own icon. The halo shows on a dark tab strip and is faint on a light one. An icon that is orange already hardly changes under any recolour.

## Consequences

- **The bright picture.** In the 32px picture the site's icon is 24px (`ROOM`), redrawn in orange, over a glow in the overlay accent that follows its shape: two passes of a 4px blur at 90% (`HALO`).
- **The recolour keeps the drawing** (`recolour`). The icon's main tone, the middle lightness of its solid pixels, becomes the accent (`--fsb-ov-accent`). Lighter pixels go up to 82% of the way to white and darker ones up to 62% of the way to black. Each pixel keeps its alpha. No colour comes in that is not mixed from the accent, so there is no new token.
- **The low picture is the site's own icon**, the same size, with no glow. While a run works the two take turns every 1.2 seconds (`SWAP_MS`, as before). The tab stays recognisable, and the pulse shows on a light and a dark strip alike. For an answer, and under reduced motion, the bright picture stays. Since [0089](0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md) all tabs take their turns together.
- **The glow has 4px.** A blur wider than the margin would be cut off square at the picture's edge. On a light tab strip it is faint, and there the orange icon is what marks the tab.
- **An icon that is orange already changes little.** It is a little smaller, with a faint glow, and takes turns with an icon of nearly its own colour. One look for every tab was the owner's choice over a ring for these.
- **The icon is three quarters of its size while marked.** Inside the ring it was 22px.
- **Where there is no icon to draw**, an orange dot with the same glow stands in, as a dot in the ring did. It has no icon to turn to, so its low picture is the same one at 45% (`DIM`).
- **The icon's pixels are read now, not only drawn.** That takes a picture the page may read, which 0056 asks for already: the icon is loaded by the page's own rules. An icon the canvas may not be read with leaves the dot.
- **The ring is gone**, and the toolbar icon's corner with it.
- **Unchanged.** Only the autopilot's own runs are marked (since [0065](0065-an-outside-agents-tab-glows-too.md) coding agents and MCP clients too). The page's icon links are set aside and put back, an icon the page writes meanwhile is its own, a page that takes no `data:` pictures gets FSB's icon, and recordings leave the mark out. No new permission and no new text. In Safari the mark is untested, as the ring was.

## Evidence

[Overlays surface](../surfaces/overlays.md) · [Heads up surface](../surfaces/heads-up.md) · `paint`, `recolour` and `halo` in [`tab-glow.js`](../../extension/content/tab-glow.js) · [`tab-glow.test.js`](../../tests/tab-glow.test.js) · [`tab-glow-browser.test.mjs`](../../tests/tab-glow-browser.test.mjs)
