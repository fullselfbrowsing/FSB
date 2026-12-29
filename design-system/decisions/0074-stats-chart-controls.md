# 0074. Stats keeps chart controls visible

- Status: Accepted
- Date: 2026-12-22

## Context and problem statement

Visitors had to hover, focus or tap before they could see how to explore a chart. The owner wants those controls visible at rest.

## Considered options

1. Reveal the controls when someone interacts with the plot.
2. Reserve space for the controls whenever a chart has a date range to explore.

## Decision outcome

Keep the date range, zoom, reset and timeline visible on Stars, Commits and Tokens. Narrow cards show the range selector in a compact menu.

## Consequences

The plot keeps the same dimensions during inspection. Leaving the plot or pressing Escape dismisses the point details. The view picker stays below the card.

## Evidence

The [chart explorer](../../showcase/angular/src/app/pages/stats/chart-explorer.component.html) renders the controls based on the available history. [Stats](../../showcase/angular/src/app/pages/stats/stats-page.component.ts) reserves their space in `buildChartConfig`.
