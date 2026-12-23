---
quick_id: 261223-ns6
status: complete
date: 2026-12-23
commits:
  - 1f33862
  - 248e900
  - 319af86
---

# Quick Task 261223-ns6: a signed APK from a release tag on main

A tag `android-v<version>` on `main` publishes `fsb-for-android-v<version>.apk`, signed with the owner's release key, the
way FSB's `extension-v*` tags publish the extension. It came in through PR 1, together with 261223-32z.

## What changed

- **Version** (`android/app/build.gradle.kts`): `appVersion` is the one number to change. The version code follows from
  it, 1000 for 0.1.0, where it was 1 by hand.
- **Workflow** (`.github/workflows/android-app.yml`): `build` runs the unit tests and builds the unsigned APK, for pull
  requests to `main`, for `main` and for release tags. `release` runs for `android-v*` tags only and does nothing but
  sign, check and publish, so no build script or dependency runs next to the key.
- **Setup** (`scripts/setup-release-signing.sh`): one command for the owner. It makes the key, or uses the one there, and
  stores it in the environment `android-release`, which only `android-v*` tags may use. It never replaces a different key.
  The environment and its tag rule are on GitHub already, without a key.
- **Docs**: `docs/releasing.md`, with the notes in `CLAUDE.md` and `PROJECT.md`. Key files are in `.gitignore`.

## Checks

| Check | Result |
|---|---|
| Unit tests, with 261223-32z merged in | 1,907: none failed, 1 skipped as always (it needs `check-lan-interop.mjs`) |
| Release APK | 0.1.0, version code 1000 |
| `actionlint` 1.7.12, `shellcheck` 0.12.0 | Clean |
| Tag rules, run from the workflow file in a throwaway clone | A right tag passes, plain or annotated. A wrong version, a suffix and a commit off `main` are refused |
| Signing and checking, run from the workflow file with a throwaway key | Signed with v2 and v3, 16 KB alignment kept, no key file left. Refused with another fingerprint, with none, and with no key |
| [PR 1's run on GitHub](https://github.com/fullselfbrowsing/FSB-for-Android/actions/runs/51461227527), the first on Linux | Tests and build passed in 5 minutes, and `release` was skipped. The APK it uploaded passes the workflow's own signing and checking steps, run here with the throwaway key |
| Setup script, with a stand-in for `gh` | Stores what the workflow then signs and checks with. Refuses a short or mistyped password, a wrong one, another key, a lost key, a non-admin, and a GitHub that does not answer |

## Open

- The owner runs `bash scripts/setup-release-signing.sh`. Until then a release tag stops at the signing step and says so.
- The first tag. Two things show only there: publishing on GitHub, and the key being out of reach for anything but a tag.
- After the first release: the README's install steps in 14 languages, which still say there is no download.
