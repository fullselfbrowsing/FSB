---
quick_id: 261221-him
status: complete
date: 2026-12-21
commits:
  - 880be74
---

# Quick Task 261221-him: a README like FSB's

## What changed

- **Debugging.** The README says that Wi-Fi pairing and use need no USB debugging and no wireless debugging. Only the cable needs USB debugging, and only installing with `adb` needs either. A table shows the four cases, and the install steps give the way without `adb` first.
- **The server.** FSB PR 212 merged on 2026-12-21 with the phone support in it, and `fsb-mcp-server` 1.0.0 on npm carries it, so the README uses `npx -y fsb-mcp-server@latest`. Its `install --phone` needs `--apk`, which the copy in `vendor/` does not.
- **The page.** FSB's order and its animated install picker, a rotating image of nine screens in light and dark, and a chart that runs top to bottom. The long text moved to `docs/phone-capabilities.md`.
- **14 languages.** Hebrew and Arabic run right to left. Lines there start with a word of the language, and code with punctuation at its ends is marked left to right, because GitHub otherwise mirrors both.
- **Two scripts.** `scripts/build-readme-screens.mjs` builds the rotating image. `scripts/check-readme.mjs` checks all 14 files.

## Not checked

- No native speaker has read the 13 translations.
- The screenshots are from the emulator, in English on every page. The Overview may look different once the task that fits it on one screen lands, and its two captures should be taken again then.
- There is still no published APK. Without debugging, a reader has to build it or be given it.

## Checks

- `scripts/check-readme.mjs` and `scripts/check-repo-boundary.mjs` pass. A broken link, a changed command and a changed chart in one file each made the README check fail.
- 1,532 unit tests, none failed, 1 skipped as before.
- `npx fsb-mcp-server@1.0.0` was compared with `vendor/fsb/mcp`: pairing and use behave the same.
- Looked at: English in light and dark, Hebrew in dark, Arabic in light, Japanese in dark, all rendered by GitHub's Markdown API; then English and Hebrew on GitHub, where the images load and the chart draws.
