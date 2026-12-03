# 0023. The Safari toolbar icon carries its colour in a rim

- Status: Accepted
- Date: 2026-12-02

## Context and problem statement

Safari tints any toolbar icon it judges grayscale (`-[NSImage safari_isGrayscale]`). A pixel counts as colored when its channel spread is at least 25/255, and the icon keeps its colors only when at least 3% of its visible pixels are colored. Otherwise Safari keeps only the alpha and paints it gray, or the accent color while FSB is active on the page. FSB's icon is black and white, so as drawn Safari showed it as a solid gray tile.

The Safari build first had its own artwork, a warm-white square with black lettering. That artwork had no rounded corners, ignored FSB's theme, and did not look like the Chrome icon. Moving Safari to Chrome's tiles under an even 16% orange wash fixed the shape, but the user found the tiles visibly brown and cream instead of black and white.

## Considered options

1. Draw Chrome's tiles, lettering, corners and motions unchanged, and wash only a rim: the tile's outermost CSS pixel, the ring Chrome's white tile draws its hairline in, moves 16% toward `#ff8c00`.
2. An even wash over the whole tile, at 16% or at the lowest margin Safari allows, about 12%.
3. Keep the tile pure and warm only the lettering.
4. A full-strength FSB orange outline.

## Decision outcome

Chosen option: 1, picked by the user. The tile and the lettering are exactly Chrome's black and white, and only the rim differs. The rim is 17 to 21% of the icon, where Safari needs 3%. It is drawn with the plate, so no state fades it, and the breathe's dimmest frame stays in color.

The other options fall short:

- Option 2 cannot look black and white. Even Safari's 10% minimum sits about dE2000 7.5 from pure black and white, and 16% sits 11 to 14.
- Option 3 fails because the lettering covers only 2 to 5% of the tile and the breathe dims it to 45%.
- Option 4 adds a visible orange frame Chrome does not have.

## Consequences

- On Safari the black tile's rim reads `#291600`. The white tile's rim lies over Chrome's `#cccccc` hairline and reads `#d4c2ab`. Each rim pixel has a spread of about 41, against Safari's 25 and the roughly 14% a wide-gamut display takes off.
- The 16% is set in two places, `TOOLBAR_RIM` in `extension/utils/action-icon.js` and `WASH` in `scripts/generate-safari-toolbar-icons.mjs`. The rim width follows the hairline's, one CSS pixel. `tests/safari-toolbar-icons.test.js` keeps them equal.
- New toolbar motions need no Safari work: they paint over the rim as they paint over the hairline.
- When the icon artwork changes, run `scripts/build-icon-corners.mjs` and then `scripts/generate-safari-toolbar-icons.mjs`.

## Evidence

- `extension/utils/action-icon.js`: `TOOLBAR_RIM`, `drawTileEdge`
- `scripts/generate-safari-toolbar-icons.mjs`: `ringMask`, `rim`, `rimWidth`, `toolbarIcon`
- `tests/safari-toolbar-icons.test.js`: every pixel off the rim is Chrome's own. Safari's own classifier checks the shipped files and emulated frames of both tiles, at full strength and at the breathe's dimmest, with and without the rim.
- `tests/action-icon-behavior.test.js`, ICON-23: every Safari frame carries one rim stroke after the mark and the hairline and before the motions, and Chrome frames carry none.
- `safari/README.md`: "Toolbar icon"
