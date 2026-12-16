# Design snapshot

Source: read-only files from `fullselfbrowsing/FSB` at `ca78f6fba74782114304987cebe52c1cae3b08fd` (PR #173, branch `while-we-were-here`).

Fetched:

- `DESIGN.md`
- `design-system/tokens/product-surface.css`
- `design-system/tokens/overlay.css`
- `design-system/tokens/typography.css`
- `design-system/tokens/spacing.css`
- `design-system/tokens/effects.css`
- `design-system/tokens/fonts.css`
- decisions 0002, 0003, 0008, 0011, 0012, 0014, 0015, and 0018
- Poppins 100 and 900 from `extension/assets/onboarding/fonts/`, plus the upstream license note

The phone does not load Google Fonts. `fonts.css` still records the specimen `@import`. The app vendors the two wordmark weights and uses the system sans for body text. Space Mono is not bundled.

Product accent is `#ff6b35`. Overlay accent is `#ff8c00`. They are not swapped.

The Android launcher foreground and Google Play listing icon use the version-free mark from `mcp/assets/fsb-mcp-icon.png` in Full Self Browsing at `1a9abc52d`. The adaptive foreground preserves the white lettering on transparency. The listing export fills the corners with black and carries an sRGB profile. The notification glyph follows the drawn B used in the FSB wordmark.

The README logo, `docs/assets/fsb-logo-light.svg` and `docs/assets/fsb-logo-dark.svg`, is a read-only copy of `docs/assets/` in Full Self Browsing at `1a9abc52d`.

## Showcase brand fold

The phone's launch splash copies the showcase's Home logo, where "Full Self-Browsing" folds into the FSB mark. These files are read-only copies from Full Self Browsing at `1a9abc52db57d1365b9d6318aa908f20d24afc82` (`main` on 2026-12-10), byte for byte:

- `showcase/brand-fold.component.scss`, from `showcase/angular/src/app/layout/brand-fold/`. It holds every timing and curve of the fold. `BrandFoldParityTest` fails if the phone's `BrandFold.TRACKS` drifts from it.
- `showcase/brand-fold.component.html` and `showcase/brand-fold.component.ts`, from the same folder. They hold the words, the split mark and the drawn B's path.
- `showcase/fsb-wordmark.css`, from `showcase/angular/src/styles/`. It holds the mark's geometry: thin F, heavy S, and a B 0.74em tall.
- `decisions/0023-home-brand-fold-and-agents-merge.md`, from `design-system/decisions/`. It records the fold and its one motion exception, the S's overshoot.

The splash keeps every per-part timing and curve. It is not a copy of the site's clock. The site holds the whole name for 2.2 s before the fold. The splash fades the name in over 250 ms, holds it until 1.2 s, folds by 1.86 s, holds the mark, and fades out by 2.5 s.

## Vault icon

The control panel's Vault tab, and the box on the vault's status card, use the vault glyph FSB's own vault section shows (`fa-vault`).

- Source: the npm package `@fortawesome/fontawesome-free` 6.6.0, file `svgs/solid/vault.svg`, code point U+E2C5.
- Licence: Font Awesome Free. Its icons are under CC BY 4.0, by Fonticons, Inc. The licence file is copied byte for byte to `icons/fontawesome-LICENSE.txt`, and the README credits the icon.
- SHA-256 of the SVG: `cb94e16cffaa5056f3ade1a72896735713bc7c6912e70773fabb6a8a480f1188`.
- Edits: its one path is copied unchanged into the VectorDrawable `android/app/src/main/res/drawable/ic_vault.xml`, with the SVG's 576 by 512 viewBox as the viewport. The fill is set to white, and the size to 18 by 16 dp. The navigation bar tints it like the other tab icons, which are stroked rather than filled.
