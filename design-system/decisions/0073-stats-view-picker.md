# 0073. Stats uses the depth pages’ underlined view picker

- Status: Accepted
- Date: 2026-12-22

## Context and problem statement

The owner wants the Stats view switcher to work like the page menu on the 3D showcase. The picker sits below a chart that has its own pointer and keyboard controls.

## Considered options

1. Keep the centered pill and its two rows of alternatives on phones.
2. Share the underlined name and upward list with the depth pages.

## Decision outcome

Use the shared cue. The current view stays below the chart while the other views appear above it. Each view keeps its existing keyboard shortcuts and chart selection.

## Consequences

The list overlays the chart, which dims while the list is visible. The chart and footer keep their positions. Stats uses buttons with 44px targets for local view changes. The depth pages keep their route links.

## Evidence

[`_nav-cue.scss`](../../showcase/angular/src/styles/_nav-cue.scss) defines the shared cue. [Stats](../../showcase/angular/src/app/pages/stats/stats-page.component.html) uses `.stats-tab-wrap` and the [showcase shell](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.html) uses `.fsb-navcue`.
