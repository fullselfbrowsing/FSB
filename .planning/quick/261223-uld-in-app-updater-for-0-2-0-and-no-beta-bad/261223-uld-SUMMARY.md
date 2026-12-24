---
quick_id: 261223-uld
status: complete
date: 2026-12-23
commits:
  - 99bfb95
  - b51d553
  - 53bbcab
  - fae5d1b
---

# Quick Task 261223-uld: FSB 0.2.0 updates itself, and the BETA badge is gone

The owner asked how people who download the APK get updates without a store, said yes to an updater in the app, and asked
to remove the BETA badge too.

## What changed

- **The updater** (`android/app/src/main/java/com/fullselfbrowsing/phone/update/`): once a day, on a network that is not
  metered, FSB asks GitHub for the newest `android-v*` release and brings its APK, going on where a dropped download
  stopped. It checks the size, GitHub's hash, the package, the version and the signing certificate, and hands it to
  Android while the phone is idle, no FSB screen is open and no agent is at work.
- **Android 12 and later** asks nothing once the owner has let FSB install apps. Before that, and on Android 11 always,
  one quiet notification for each version says it is ready. No dialog opens by itself.
- **Settings, Updates:** the switch, on by default, the version and where an update stands, Check now or Install with its
  size, and the release notes. The home row shows a newer version's number.
- **Only a copy signed with the release key** has the row or asks GitHub anything. A build from `./gradlew` has neither.
- **The splash** shows the version with no BETA badge. The design files still draw it, and `CLAUDE.md` has the choice.
- **`appVersion`** is 0.2.0, version code 2000.
- **The agent** can read `autoUpdate` with its `settings` tool and not change it.

## Where it differs from the plan

- The plan counted an open recording session as an agent at work. One stays open for as long as a terminal is connected
  when an agent never ends its task, so updates could have waited for good. Instead an agent is at work for two minutes
  after its last call, a read included, or until it ends its task.
- Install asks GitHub again first, so a release that was taken back cannot be installed from an older page.

## Checks

| Check | Result |
|---|---|
| Unit tests | 1,970: none failed, 1 skipped as always. 58 are new |
| `assembleRelease`, Android lint | 0.2.0, version code 2000; no lint errors |
| `check-forbidden.mjs`, `check-repo-boundary.mjs`, `check-readme.mjs` | Clean |
| Android 15 emulator, builds signed with a throwaway key and a server on the computer | Silent updates, also asleep; waits for the agent and an open FSB; refuses another key; mobile data, resume, dark and Arabic |
| Android 11 emulator, the same | The permission, Android's question, no and yes, and leaving halfway |
| GitHub's real list and the real 0.1.0, read by the updater's code on the computer | The right hash and certificate, in two parts |
| Deep review of the diff | 7 findings, all fixed (`261223-uld-REVIEW.md`) |

The emulators, their Android 11 image and the throwaway keys were deleted afterwards. The owner's S24 was not touched.

![The splash, the Settings row, and the Updates page in light, dark and Arabic](261223-uld-screens.png)

## Open

- The owner merges the pull request and asks for the release: the tag `android-v0.2.0`.
- Then the README in 14 languages, which still says there is no download.
- The checks only a phone or a second release can show are in `android/DEVICE-GAP.md`.
- Done on 2026-12-23, before the merge and at the owner's word: the owner is the required reviewer on GitHub's
  `android-release` environment, since a release now reaches phones by itself. A release run waits for their approval
  before it signs. They may approve their own tags, or nobody could. Not yet seen on a run: the first is 0.2.0's.
