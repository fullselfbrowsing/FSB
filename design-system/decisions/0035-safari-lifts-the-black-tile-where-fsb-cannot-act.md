# 0035. Safari lifts the black tile where FSB can't act

- Status: Accepted
- Date: 2026-12-03

## Context and problem statement

On a new tab, Safari showed FSB's toolbar icon as a plain white rounded square in dark appearance, and a plain black one in light appearance. The FSB mark was gone.

Safari's own code explains why. When the selected tab is one the extension can't act on, Safari greys the icon out. That covers the Start Page, an empty new tab, `about:` pages, other extensions' pages, local files and sites the user has not allowed (`hasPermissionToAccessURL:inTab:`).

The greyed-out icon (`ExtensionIconTintedImageRep`) fills the icon's shape with the label color. It draws the icon's own brightness back over it only when the icon's average luminance (`-[NSImage safari_computeAverageLuminance]`) is above 0.1. FSB's black tile measures 0.050, and 0.034 at the breathe's dimmest frame, so only its shape showed. The white tile measures 0.92 and keeps its letters.

## Considered options

1. Lift only where FSB can't act. Tabs FSB can act on keep the black tile. While the focused tab is one it can't act on, the worker shows the black tile with every channel raised to `#1a1a1a`.
2. Lift the black tile on Safari everywhere.
3. A stronger rim or an orange tile, bright enough to clear 0.1.
4. Leave it, and document it as Safari's usual look for an extension that isn't active on the page.

## Decision outcome

Chosen option: 1, picked by the user.

- **Why `#1a1a1a`.** It takes the black tile to 0.138, and its dimmest breathe frame to 0.123. Drawn through Safari's own greyed-out code, that is a gray tile with white FSB letters.
- **Where it applies.** Tabs FSB can act on keep Chrome's pure black tile and the rim of [0037](0037-safari-toolbar-icon-carries-its-colour-in-a-rim.md). The white tile needs no twin.
- **Why not the others:**
  - Option 2 would make the tile gray on every website too.
  - Option 3 adds orange to every frame, the look 0037 turned down.
  - Option 4 leaves the mark unreadable wherever the user hasn't allowed FSB.

## Consequences

- **The worker tracks the focused tab, on Safari only.** `utils/action-icon.js` asks `tabs.query` for the focused window's active tab. It does so on:
  - `tabs.onActivated`;
  - `tabs.onUpdated` for that tab's URL or status;
  - `windows.onFocusChanged`;
  - `permissions.onAdded` and `permissions.onRemoved`.

  The listeners are added as the module loads, so Safari can wake the worker for them. `windows.onFocusChanged` is a new reason to wake it.
- **What counts as a tab FSB can act on.** FSB's own pages, and http or https sites that `permissions.contains` reports allowed, asked by scheme and host. Everything else counts as one it can't. When the worker can't tell, the black tile stays.
- **The icon is global.** With two windows it follows the focused one, and the other window can show the wrong tile.
- **A new tab still shows the plain square briefly,** until the worker repaints. The static `safari-toolbar-*.png` stay black.
- **Safari's own rule may differ in edge cases.** Safari may grant temporary access after a toolbar click, which `permissions.contains` does not report. The gray tile would then show in color on that site.
- **A tab switch keeps a running motion's clock,** so neither the icon nor the status pill starts over. A theme switch still restarts it, as [0034](0034-toolbar-icon-follows-the-effective-theme.md) describes.
- **The twin shares the black tile's artwork decode.** Safari still fetches `icon16.png` and `icon128.png` once. Its frames are built when first needed.
- **Chrome is unchanged.** It shows its icon in color on every page and tracks nothing.

## Evidence

- `extension/utils/action-icon.js`: `LIFT_FLOOR`, `TILES.lifted`, `drawTileFloor`, `canActOn`, `refreshPageAccess`, `armPageAccess`, `screenTile`, `showTile`
- `tests/action-icon-behavior.test.js`, ICON-25: which tab gets which tile, the events, the waits in `init`, the twin frame by frame, and the clock kept across a swap
- `tests/safari-toolbar-icons.test.js`: the luminance port, and on macOS Safari's own `safari_computeAverageLuminance`. The black tile stays under 0.1, and the lifted and white tiles stay over it.
- `safari/README.md`: "Where FSB can't act" and V15
