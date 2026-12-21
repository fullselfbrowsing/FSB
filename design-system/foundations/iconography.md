# Iconography

Font Awesome 6.6 Free, provider marks as SVG, no emoji. See [0005](../decisions/0005-font-awesome-icons-no-emoji.md).

## Rules

- **MUST** use Font Awesome 6.6 Free (solid, regular, brands) for interface icons. Phosphor is allowed only where the showcase already uses it.
- **Showcase:** **MUST** add a new glyph through the icon subset. Run `node scripts/build-icon-fonts.mjs` in `showcase/angular`; `tests/icon-fonts-parity.test.js` fails until the subset covers every icon class used.
- **MUST NOT** use emoji in any interface or copy. The only non-letter glyph in the brand vocabulary is ▽, the version prefix.
- **SHOULD** draw a feature icon as a tile: a 34px square at `--radius-sm`, an orange glyph on a 10% orange wash. Provider and competitor cards use larger bare glyphs in the secondary text colour.
- **Provider and client marks** are the shipped SVG and PNG files. **SHOULD** use `fill="currentColor"` where the mark allows it, so it follows the theme. Brand marks belong to their owners; do not redraw them.
- **MUST NOT** show the logo, icon or colours of an app FSB only works with, such as KeePassXC or KeePass; name it in plain text ([0019](../decisions/0019-name-keepass-as-a-format.md)).
- **MUST** give icon-only buttons an accessible name (`aria-label`).

- **Safari extension icons** use the existing colored rim in both `action.default_icon`
  and manifest `icons`. The Settings page must preserve the FSB lettering as the
  toolbar does; see [0047](../decisions/0047-safari-settings-icon-uses-the-coloured-rim.md).

## Tokens

None. Icons take the text colour or the accent.

## Specimens

[Common icons](../guidelines/icons-common.card.html), [provider marks](../guidelines/icons-providers.card.html). The provider files are in [../assets/providers/](../assets/providers/claude.svg). Each is byte-identical to its namesake in `showcase/assets/providers/`, which also holds `antigravity.svg`, `cline.svg`, `grok-bot.png` and `meta.svg`.

## Known gaps

- **Delivery differs between surfaces.**
  - The extension pages load one vendored copy (`extension/assets/vendor/fontawesome`).
  - The page overlays draw their few glyphs as inline SVG, since a shadow root on someone else's page has no icon font.
  - The showcase self-hosts subsets.
- **Not every provider mark is `currentColor`.** `openrouter.svg` uses a fixed white fill, `openclaw.svg` keeps its own colours, and `meta.svg` sets no fill, so it draws in the SVG default black.
- **`windsurf.svg` is in the design system only.** No shipped surface uses it yet.

## Evidence

- [showcase/angular/src/styles/icons/icons.manifest.json](../../showcase/angular/src/styles/icons/icons.manifest.json), [build-icon-fonts.mjs](../../showcase/angular/scripts/build-icon-fonts.mjs)
- [tests/icon-fonts-parity.test.js](../../tests/icon-fonts-parity.test.js)
- [extension/ui/control_panel.html](../../extension/ui/control_panel.html) the Font Awesome `<link>`; [extension/content/heads-up.js](../../extension/content/heads-up.js) `ICONS`
- [showcase/assets/providers/](../../showcase/assets/providers/claude.svg)
