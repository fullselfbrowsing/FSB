# 0028. The control panel's site knowledge graph is explorable and has a legend

- Status: Accepted
- Date: 2026-12-04

## Context and problem statement

When the site crawler was removed, the Memory tab's "Built-in site knowledge" card started drawing the showcase About page graph as decoration only: no legend, Overview only, and no pointer input. A person reviewing the panel pointed out that it had no legend and no Expanded view, so the colours meant nothing and none of the sites could be seen. The graph renderer is shared byte for byte with the showcase ([knowledge-graph.js](../../showcase/js/knowledge-graph.js)), and it coloured categories in a different order from the legend data, so 5 of the 19 dots in the About page legend already named the wrong colour.

## Considered options

1. Give the panel the About page's controls: a highlight search, an Overview/Expanded toggle, drag, zoom and hover, a hint, and a legend built from `window.__FSB_CATEGORIES`. Fix the colour order in the shared renderer.
2. Keep the canvas as decoration and add only a static legend.
3. Fix the legend colours in the panel only, and leave the shared renderer and the showcase legend as they were.

## Decision outcome

Chosen option: 1. A legend shows what the colours mean, and Expanded with hover is the only way to see which sites FSB knows. Fixing the order in the shared renderer means every legend that reads the data matches its canvas.

## Consequences

- The canvas answers only to the pointer, so it stays `aria-hidden`. The legend is its text: every category, in the canvas colour for the current theme, with a site count. The search and toggle are 44px keyboard controls with a visible focus outline.
- Under reduced motion the graph never orbits or drifts. The renderer draws one frame for each drag, zoom, highlight or detail switch while it is paused, and applies the Expanded zoom without animating it. Expanded keeps its fitted zoom through a resize or a resume, on both surfaces.
- On the showcase, Reference, Sports, Utilities, Productivity and Maps & Navigation change colour and position to match the legend.
- The canvas, tooltips and legend use the extension catalogs, with translations taken from the About page's.

## Evidence

[Control panel surface](../surfaces/control-panel.md) · [control-panel-memory-tab.test.js](../../tests/control-panel-memory-tab.test.js) · [about-knowledge-categories-parity.test.js](../../tests/about-knowledge-categories-parity.test.js) · [About page graph](../../showcase/angular/src/app/pages/about/about-page.component.html)
