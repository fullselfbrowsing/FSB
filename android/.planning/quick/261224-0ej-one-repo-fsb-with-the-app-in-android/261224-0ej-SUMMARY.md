---
quick_id: 261224-0ej
status: complete
date: 2026-12-24
commits:
  - c0854437
  - a5cf023e
  - ae39c132
  - 4f6ba5c4
  - dea5a7ea
  - 41482180
  - e7cb0db0
  - 1efd36f3
---

# Quick Task 261224-0ej: one repository, FSB with the app in `android/`

The owner asked for one repository: FSB as it is on `main`, with the app in a root folder `android/`, the same CI, and FSB
presented as the control layer. This is the first of two pull requests, the move. The READMEs follow in the second.

## What changed

- **The move:** everything the app's repository tracked is under `android/`, with its history. The copy of FSB under
  `vendor/fsb` is gone, and the app's tests, scripts and guides use the live `mcp/` and `extension/`.
- **The server:** an agent is told when its phone was unpaired or stopped (37fa637, which existed only in the copy). The
  package's version did not change, so nothing is published to npm.
- **Updates:** the app reads `fullselfbrowsing/FSB`'s releases, 100 at a time, and takes only an `android-v*` tag. Its
  links open FSB's repository, and Updates opens the releases filtered to the app's.
- **CI:** `android-build.yml` tests and builds the app. `ci.yml` calls it when the app or a server file its tests read
  changed, and `android-app.yml` on `main` and for a release. `deploy.yml` leaves the app out.
- **`all-green`** always runs and fails when any job failed. It used to be skipped then, which GitHub counts as passed.
- **`android/AGENTS.md`** replaces `CLAUDE.md`, which FSB's `.gitignore` leaves out. The owner's design rules are
  word for word the same. What was about the copied server is still in `research/STACK.md`.

## Where it differs from the plan

- Release notes link the app's own commits instead of listing pull requests, which would now be all of FSB's.
- Gradle is told which files the tests read. Without that, a change to the server left them "up to date" and untested.
- The old guide's `adb reverse tcp:7225 tcp:7225` is not in the new one. It opens the browsers' hub to every app on the
  phone; the cable goes to 7228.

## Checks

| Check | Result |
|---|---|
| Files | Of 2,045: 1,618 identical, 156 changed, 270 dropped (the copy of FSB, its link, its boundary check and the old `.gitignore`), the workflow rewritten |
| FSB outside `android/` | 27 files differ from `main` at 9ccd2da77, all of them intended |
| App unit tests | 1,971: none failed, 1 skipped as always |
| APK against one built from the old `main` | 688 entries in both, the same size; only the code with the new addresses differs |
| Server tests | 537: none failed |
| FSB's version, extension, design, README, workflow and 1Password checks | Passed, the extension's on Node 20 as in CI. On Node 25 one of them fails, on FSB's own `main` too |
| `actionlint` | Clean, all eight workflows |
| The changed-paths and `all-green` rules | 42 made-up cases, run through the workflow's own shell code, all as expected |

## Not checked

- A real update on a phone. It takes a release after 0.2.0.
- Signing and publishing from FSB. It takes the key in FSB's `android-release` environment, which only the owner can add.

## Before the next release of the server

Server 1.0.0 refuses a phone record with a key it does not know. A phone unpaired by this server writes `endedBy`, so an
older server running beside it may not accept `phone-auth.json`. Check that pair before publishing 1.0.1.
