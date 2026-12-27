---
quick_id: 261226-7ct
status: complete
date: 2026-12-26
commits:
  - 42ba3cab6
  - e522108c8
  - 960d924a5
  - 0f9d5daf0
---

# Quick Task 261226-7ct: the first release is 0.1.0

The app is version 0.1.0 again. 0.2.0 only ever ran on the owner's own phone, and this repository has not released an app
yet. The website, the server and the READMEs are ready for that release. Nothing is tagged or published.

## What changed

- **The version** (`app/build.gradle.kts`) is 0.1.0 with version code 1000. It was 0.2.0 with 2000.
- **The guides** no longer call 0.2.0 the first version that updates itself. `docs/releasing.md` now says that an internal
  0.2.0 has to be uninstalled, and what to change on the website after a release.
- **The website:** the download button, the link to the release notes and the QR code lead to `android-v0.1.0` in this
  repository. The size is 74 MB, where it was 108.
- **The server:** `install --phone` and the help name the Releases page of this repository.
- **The 14 READMEs** start with the download. How to build the app is in the install guide.
- **Two links in the changelogs** led to the app's old repository. The owner made it private and archived it on the same
  day, so they lead to the app's folder here.

## A phone with an internal 0.2.0

Android does not install 0.1.0 over it, and its own updates wait for a version above 0.2.0. So on the owner's S24: export
the vault, uninstall FSB, install 0.1.0, turn it on in Accessibility, and pair it again. Uninstalling deletes the vault,
the pairing and the recordings.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,310: none failed, 1 skipped as always |
| The unsigned release APK | Version 0.1.0, code 1000, 73,556,023 bytes, `arm64-v8a` and `armeabi-v7a` only |
| The release workflow's own line that reads the version | Reads 0.1.0 |
| README check | Passes for 14 languages |
| The website's download test | Passes. macOS's barcode reader reads the button's address from the QR code |
| The website's build | The Android page says 0.1.0 and 74 MB in all 14 languages, and no built file names the old repository |
| CI's checks of the website, the eight that read its build, its texts or its languages | Pass |
| Server tests | 610: none failed |
| `install --phone` without an APK, and `--help` | Print the new address |
| The root tests that read the changed files | Pass |

Not run: all of `npm test`, a phone, an emulator.

## What the release still needs

Each step waits for the owner's word.

1. Merge pull request 228 into `main`. The website and server 1.1.0 go out by themselves.
2. Tag `android-v0.1.0` on `main` right after that, and approve the run. Until the release is published, the website's
   button and QR code lead to an address that GitHub does not have.
3. Compare the published APK with the size on the website, and open the button and the QR code.

## Seen on the way, left alone

The website's build logs `cancelAnimationFrame is not a function` once for each language, from the Android page's
`ngOnDestroy` outside a browser. CI logged the same before this change, and the pages come out whole.
