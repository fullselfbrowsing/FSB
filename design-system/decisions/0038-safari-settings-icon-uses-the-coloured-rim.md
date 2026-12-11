# 0038. Safari Settings uses the icon with the coloured rim

- Status: Accepted
- Date: 2026-12-11

## Context and problem statement

The user reported that FSB appears as a white square in Safari Settings >
Extensions in the installed TestFlight build. Its manifest `icons` still points
to the grayscale originals. The toolbar's separate `action.default_icon` already
uses the rim from [0037](0037-safari-toolbar-icon-carries-its-colour-in-a-rim.md).
The earlier build comment and README incorrectly assumed Settings never tints
the original icons.

## Considered options

1. Reuse the toolbar's existing rim treatment for the Settings icon.
2. Keep the grayscale asset and accept Safari's tinting.
3. Introduce separate Settings artwork.

## Decision outcome

Apply the existing rim treatment to Safari's manifest `icons` at 16, 48 and
128 pixels. Reuse the existing deterministic generator and its artwork; add
the missing 128-pixel asset. The black tile, white lettering, corners and
existing rim color remain the baseline from DESIGN.md and decision 0037.

## Consequences

The icon tests cover every generated size, verify the transformed manifest,
and run Safari's own grayscale classifier on macOS. Chrome's source manifest
continues to reference the original artwork.

This is a packaged extension asset change. It needs a new signed TestFlight
build, followed by a visual check in Safari Settings in light and dark mode.
An MCP update or pairing reset cannot update the installed icon.

## Evidence

- `scripts/build-safari.mjs`: distinct toolbar and Settings manifest mappings.
- `scripts/generate-safari-toolbar-icons.mjs`: shared deterministic rim generator.
- `tests/safari-toolbar-icons.test.js`: pixel comparisons, manifest assertions,
  and Safari's own grayscale classifier for all sizes, including 128 pixels.
- `tests/safari-source-parity.test.js`: packaged Safari resources match source.
