---
quick_id: 261223-uld
mode: quick
phase: quick-261223-uld
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# FSB 0.2.0: it updates itself, and the BETA badge goes

## Context

People who download the APK from GitHub have no way to hear about a new version or get it. Android only updates apps by itself for a store. You said yes to building an updater into FSB, shipping it as 0.2.0, and opening a PR.

**What people get:** once a day FSB looks for a newer release on GitHub, downloads it over Wi-Fi, checks it is signed with your key, and installs it while the phone is not in use and no agent is working. The first update asks them once to let FSB install apps. After that, Android 12 and later normally installs with no tap. Android 11 asks every time.

**This ends at an open PR.** I do not merge it or push the `android-v0.2.0` tag. The README (14 languages) points at the download once 0.2.0 is out, because 0.1.0 cannot update itself.

## How it behaves

| Situation | What happens |
|---|---|
| Phone idle, permission given, Android 12+ | Installs silently. FSB restarts, and a quiet notification says "FSB is now 0.3.0" |
| Permission missing, Android 11, or Android wants a tap anyway | One notification per version: "FSB 0.3.0 is ready". It opens the Updates page. No dialog ever appears by itself |
| An agent is working, a woken-phone session is on, a screen watch is active, or FSB is open | Waits |
| Mobile data | No automatic download. "Install" on the Updates page still works and shows the size first |
| A build made with `./gradlew` | No Updates row and no checks, since your release can never install over it. This includes your S24 today |

**Settings:** one new home row, **Updates**, above Help. Its page has:

- the switch **Update automatically**, on by default
- the version and its status
- **Check now** or **Install 0.3.0**
- **Release notes**, which opens GitHub

The Overview does not change. The agent can read the switch through its `settings` tool but not change it.

## Also: remove the BETA badge

The app shows it in one place, under the version number on the launch splash. I remove the badge from `shell/BrandFoldSplash.kt` and keep the version number where it is. A check in `BrandFoldParityTest` keeps it from coming back.

Your design files in `design/fsb/phone/` still draw it. They are a copy of your export, so I leave them and record your decision in the splash rule in `CLAUDE.md`. The README and Settings have no beta badge.

## Build

New package `android/app/src/main/java/com/fullselfbrowsing/phone/update/`:

| File | Job |
|---|---|
| `ReleaseFeed.kt` | Reads `api.github.com/repos/fullselfbrowsing/FSB-for-Android/releases` with OkHttp and picks the highest `android-v*` release that has an APK. It skips drafts and other tags, so extension releases in the same repo could never be mistaken for the app |
| `UpdateDownload.kt` | Downloads to private storage, HTTPS only, resumes after a drop, and checks size and GitHub's SHA-256 |
| `UpdateCheck.kt` | Before installing: same package, higher version code, and the same signing certificate as the installed app |
| `UpdateRules.kt` | Plain functions for when to check, download, install, wait or notify |
| `UpdateInstaller.kt`, `UpdateReceiver.kt` | The `PackageInstaller` session with `USER_ACTION_NOT_REQUIRED`, its result, and cleanup after the update |
| `UpdateJob.kt` | Two `JobScheduler` jobs: a daily check on unmetered network, and an install that needs the phone idle |
| `UpdateStore.kt`, `UpdateNotifier.kt` | Its own prefs file, kept out of backups, and its own quiet notification channel |

Changes to existing files:

- **`AndroidManifest.xml`:** `REQUEST_INSTALL_PACKAGES`, `UPDATE_PACKAGES_WITHOUT_USER_ACTION`, the job service and the receiver. Also `ACCESS_NETWORK_STATE`, which a library already adds to the built app. `TelemetrySourceTest` forbids it in our manifest, so that one line changes, with the reason.
- **`PhoneAccessibilityService.kt`:** one function that says whether an agent is busy, from `bridge.lease.held`, `protectedSession.active`, the open recording session and `triggers`.
- **`FsbApplication.kt`:** schedules the daily job if it is missing, off the main thread.
- **`PhoneSettings.kt`, `AgentSettings.kt`:** `autoUpdate`, read-only for the agent.
- **`SettingsTab.kt`, `SettingsStack.kt`, `SettingsHost.kt`, new `UpdatesPage.kt`:** the row and page, from the existing parts (`SettingsCard`, `SwitchRow`, `AccentRow`, `OutsideRow`, `CardNote`) and the existing `ic_download` icon.
- **`strings.xml`:** the new words in all 14 languages.
- **`build.gradle.kts`:** `appVersion = "0.2.0"`.
- **Docs:** an Updates section in `docs/phone-capabilities.md`, including that FSB now asks GitHub once a day; `docs/releasing.md`; `docs/android-distribution.md`.

Patterns to reuse: `HttpTelemetryPost` for the HTTP client, `PrefsTelemetryStore` for storage, `RequestNotifier` for notifications, and `SettingsWrites.phone` for the switch. No new libraries.

## Steps

1. Open a `/gsd-quick` task on this branch, after checking that no other chat is mid-work.
2. Remove the BETA badge as its own commit. Then build the update package with its tests, the Settings page and words, and the docs.
3. Do a deep code review of the diff and fix what it finds.
4. Verify as below.
5. Push and open the PR to `main`. Commits carry no Co-Authored-By line. Update the planning notes, including the ones that still say your key and first tag are to do.

## Verification

- **Unit tests** for:
  - choosing a release, using GitHub's real answer for 0.1.0 as a fixture
  - version comparison, resume and a wrong hash
  - a wrong signer, a lower version and another package
  - every row of the behaviour table
- **All existing checks:** the full unit suite (`LanguagesTest` and the Settings tests included), `check-forbidden`, `check-repo-boundary`, `check-readme`, `assembleRelease`, then the PR's own GitHub run.
- **A real update on the emulator (Android 15).** In a scratch copy, I point the updater at a local server and sign two builds with a throwaway key. I check that:
  - the update installs with no dialog
  - FSB stays on in Accessibility, and settings and app data survive
  - it waits while an agent is busy
  - an APK signed with another key is refused
- **Android 11 on the emulator:** the tap flow. This needs a system image of about 1 GB, which I delete afterwards.
- **Screenshots** in the PR: the Updates page in light, dark and Arabic, and the splash without the badge.
- **Not provable here,** so listed in `android/DEVICE-GAP.md`: Samsung's Auto Blocker, Play Protect prompts, and the first real GitHub update, which needs a release after 0.2.0.

Approving this plan lets me run the emulator. I do not touch your S24.

## Good to know

- **0.1.0 has no updater,** so anyone who has it installs 0.2.0 by hand once. It installs over 0.1.0 and keeps their data.
- **A release now reaches phones by itself.** Whoever can push an `android-v*` tag on `main` can put code on every phone with FSB, usually within a day or two. I suggest making yourself a required reviewer on GitHub's `android-release` environment, so each release waits for your click. That is a GitHub setting, not part of this PR. Tell me if you want it.
- **Google's developer verification** still applies from 2027. The updater does not replace finishing your developer account.
