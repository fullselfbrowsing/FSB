# 0030. The status pill and vault prompts share a saved position

- Status: Accepted
- Date: 2026-12-04

## Context and problem statement

A status pill in a fixed corner can cover the part of a page someone is watching. A vault prompt temporarily replaces the pill during a login or payment.

## Considered options

- Drag the whole status pill or use its wordmark as a handle.
- Save one position for all sites or remember a position per site.
- Open the vault prompt at the saved position or in the top-right corner.

## Decision outcome

The pill body accepts a drag after 6px of movement. The top and bottom edges each offer left, center and right positions. An outline shows the nearest destination. Releasing settles the pill there over 200ms. Escape or a cancelled gesture restores the saved position. Reduced motion places it immediately.

Top right was the initial position until [0050](0050-pill-starts-at-the-bottom-center.md) made it bottom center. A completed drag or a control panel selection saves the position for every site in the profile. Vault prompts follow it, including when a field has focus.

## Consequences

- The pill opens toward the page interior. A center position keeps its midpoint as the width changes. Edge insets accommodate the viewport safe area and are at least 16px.
- A bottom position rises above overlapping replay controls and trigger badges. Stop and the other round buttons handle their own clicks, and FSB's automated pointer gestures reach their page targets.
- The control panel presents six native radios in a miniature browser. Each target is at least 44px square. Two strokes and a pulsing activity dot depict the selected pill. The status stroke changes length to suggest the step updates shown in the release notes. The position name appears beneath the browser.

## Evidence

[In-page overlays](../surfaces/overlays.md) · [Control panel](../surfaces/control-panel.md) · [Vault](../surfaces/vault.md)
