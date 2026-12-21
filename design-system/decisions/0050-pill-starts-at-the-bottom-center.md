# 0050. The status pill starts at the bottom center, and saved positions reset once

- Status: Accepted
- Date: 2026-12-21

Amends [0030](0030-pill-placement.md): the initial position changes from top right to bottom center. The six positions, the drag and the control panel picker stay.

## Context and problem statement

The pill started at the top right. The owner wants it at the bottom center for everyone. A saved position survives an extension update, so a new default alone reaches only the people who never picked or dragged one.

## Considered options

1. Change the default and keep every saved position.
2. Change the default and move saved positions there once.

## Decision outcome

Option 2, by the owner. The first install or update that carries this change writes `bottom-center` over the saved position, together with a marker, `pillPositionBottomCenterApplied`. With the marker in place, no later update touches the position.

## Consequences

- Someone who had chosen another position finds the pill moved, and can move it back with a drag or in the control panel. That choice stays.
- A new install gets the marker at once, so its first choice is safe from later updates.
- If the write fails, no marker is saved and the next update tries again.
- Vault prompts follow the pill to the bottom center. The pill still rises above replay controls and trigger badges.

## Evidence

[In-page overlays](../surfaces/overlays.md) · [Control panel](../surfaces/control-panel.md) · `applyPillPositionReset` in [`background.js`](../../extension/background.js) · [`pill-position.js`](../../extension/utils/pill-position.js)
