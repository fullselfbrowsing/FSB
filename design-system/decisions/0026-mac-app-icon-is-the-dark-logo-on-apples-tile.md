# 0026. The Mac app icon is the dark logo on Apple's tile, without its version tag

- Status: Accepted
- Date: 2026-12-04

## Context and problem statement

The Safari build ships inside a Mac app, FSB.app. Its icon is what the Finder, the Dock, Safari Settings and an App Store listing show. Xcode's Safari extension converter had made it from `icon128.png`: the 128 px tile enlarged to 1024 px inside a white rounded square, blurry, with the tiny version tag the extension icon carries under the lockup.

The brand's app icon is the mark on a black tile cut at 30/128 of its side. A Mac app icon has its own constraints:

- macOS draws app icons on Apple's grid, an 824 px rounded square with continuous corners on a 1024 px canvas.
- macOS 26 puts an app icon whose shape it does not accept on a grey tile. Probed on macOS 26.6 through `NSWorkspace`, a round test icon got the grey tile. This icon, drawn on Apple's grid, did not, with or without the template's shadow.
- Xcode's `actool` stores an icon set whose pixels are all grey as a monochrome image. In the same probe, the identical picture stored that way got the grey tile, and stored as RGB it did not.
- A version in the icon goes stale with the next release.

## Considered options

1. Read the lockup from `fsb_logo_dark.png`, the 1000 px master behind `icon128.png`, and draw it on Apple's tile without the version tag, from a script.
2. Keep the converter's icon.
3. Rebuild the lockup from the outlined glyphs in `scripts/build-benchmark-assets.mjs`: the Poppins F and S and the drawn B.
4. An Icon Composer `.icon` file, macOS 26's layered icon format.

## Decision outcome

Chosen option: 1, at the user's request: recreate the icon from the extension icon's design files, without the version number.

- **The art is the logo as drawn.** The F, S and B keep the shapes and spacing the extension icon has. Option 3's outlines are the site's tight lockup, whose F is narrower than the icon's, so the icon would change.
- **Apple's grid.** An 824 px tile with continuous corners of radius 185.4, as SwiftUI's `RoundedRectangle(style: .continuous)` draws them, and 100 px of transparent margin. Under it is the template's shadow: a 28 px blur, 12 px down, black at 50%. The brand's 30/128 cut stays for the extension and toolbar icons.
- **The lockup keeps its share of the tile,** 40%, centred. At 32 px and below it is drawn at 62%, so the S and B still read as letters. The hairline F fades at those sizes either way.
- **RGB by one level of blue.** Every visible pixel gets one level of blue, so `actool` keeps the set RGB. It cannot be seen.
- **Why not the others:**
  - Option 2 is blurry and shows a version.
  - Option 4 needs the Icon Composer app and applies Liquid Glass to the mark. Developers report that Xcode 26.1 and later then use it on every macOS version. It can follow later.

## Consequences

- `scripts/generate-safari-app-icons.mjs` writes the ten slots of `AppIcon.appiconset` and the 256 px `Resources/Icon.png` the app's window shows. `--check` reports drift.
- When `fsb_logo_dark.png` changes, rerun the script. It refuses a logo that is no longer opaque grey, or whose ink is not exactly two bands, the lockup and the tag.
- The Mac app icon differs from the extension icon in its shape and in having no version tag. The extension and toolbar icons are unchanged.
- On macOS 26 the system draws its own edge over the icon, as it does for other apps' icons.

## Evidence

- `scripts/generate-safari-app-icons.mjs`: `TILE_OUTLINE`, `SHADOW`, `SMALL`, `SMALL_SHARE`, `readLockup`, `keepRgb`
- `tests/safari-toolbar-icons.test.js`, section 7: every file matches the script, at its size, with transparent corners, one band of light rows (no tag), the lockup centred, and RGB by one level
- Apple Developer Forums, [thread 670578](https://developer.apple.com/forums/thread/670578): the template's grid and shadow values
- `safari/README.md`: "App icon"
