# 0042. Play the full logo fold once in the README

- Status: Accepted
- Date: 2026-12-11

## Context and problem statement

The showcase folds Full Self-Browsing into the FSB mark. The README previously showed the mark immediately and traced its B. The owner requested the full sequence when the README opens.

## Considered options

A recording could reproduce the transition at a fixed resolution. The existing SVG generator can share the showcase timing, palette and canonical wordmark paths, and draw a sharp final mark at any size.

## Decision outcome

Center the full name in a fixed header area for 2.2 seconds. Fold its trailing letters away, scan the F, settle the orange S into the heavy S, and trace and fill the B. The SVG plays once per load. Hovering or scrolling keeps the final frame in place.

## Consequences

The localized GitHub headers and the npm package use the same light and dark artwork. Reduced motion, the `#still` fragment and static SVG renderers show the finished FSB mark. This updates the header animation introduced in decision 0025.

## Evidence

[README artwork generator](../../scripts/build-readme-art.mjs) · [Original README wordmark](0025-readme-wordmark-and-showcase-motion.md) · [Showcase logo fold](0041-depth-navigation-brand-fold.md)
