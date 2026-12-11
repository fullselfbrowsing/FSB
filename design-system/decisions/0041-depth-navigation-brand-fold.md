# 0041. Use the folding navigation logo on every depth page

- Status: Accepted
- Date: 2026-12-11

## Context and problem statement

Home introduced a navigation link that folds Full Self-Browsing into the FSB mark. About, Privacy and Support share its 3D layout and navigation. The owner requested the same logo behavior on all four pages.

## Considered options

The shell can select the animated link by individual route or through the depth-page setting it already uses for navigation.

## Decision outcome

Use the depth-page setting to select the shared folding link. Each page gets a fresh 2.2-second hold on its opening plane, including when reached from another page’s opening plane. A later plane shows the compact mark, and hover or keyboard focus reveals the name.

## Consequences

All four routes share one set of animation timings and one wordmark. Reduced motion makes each switch immediate. At widths of 768px and below, the bottom navigation provides the page links.

## Evidence

[Original animation and artwork](0023-home-brand-fold-and-agents-merge.md) · [Depth pages on phones](0007-depth-pages-on-phones.md)
