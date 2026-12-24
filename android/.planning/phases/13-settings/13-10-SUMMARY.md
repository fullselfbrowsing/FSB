---
phase: 13-settings
plan: 10
subsystem: phone-app
tags: [kotlin, compose, coroutines, telemetry, debug-log, clipboard, accessibility, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy PRIVACY_DATA, SHARING, ON_THIS_PHONE, DEVELOPER, LEGAL_TITLE and the kept privacy, debug and legal words (13-01); SettingsWrites.phone and settingsWrite (13-04); SettingsPage, SettingsSection, SettingsCard, CardDivider, GroupHeading, CardNote, SettingsRow (noteMono, role, enabled), SwitchRow (enabled), AccentRow, DangerRow, OutsideRow and ConfirmPanel (13-05)"
  - phase: 11-redesign
    provides: "InstallIdentity.stored and TelemetryGate.storeOf (quick task 261221-8yq), DebugLog.of, export and fileName, SettingsActions.resetUsage and clearAppMemory, openLink and HelpLinks, HelpCopy.PRIVACY and PRIVACY_CAPTION, OpenSourceLicences.TITLE and CAPTION, phoneSettings()"
provides:
  - "PrivacyPage(status, scroll, back): Privacy and data (D-23) with Sharing's two switches, the Install ID card (D-39, D-02) and On this phone's Reset and Clear behind ConfirmPanel"
  - "DeveloperPage(status, scroll, back): Debug mode, Export logs while it is stored on, and the one note (D-24, D-37)"
  - "LegalPage(status, scroll, back, licences): Legal posture, Privacy policy and Open-source licences in one card (D-26)"
  - "Private: InstallIdCard (read only, re-read on resume) and ExportLogsRow (the CreateDocument picker)"
  - "PrivacyPagesTest: 7 tests"
affects: [13-11, 13-12, 13-13, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A card that shows only once something is read returns early before its SettingsSection, so the page's 16 gap is not left empty"
    - "A row drawn only while a stored switch is on reads the stored value once (val debug = phoneSettings().debugMode) for both the switch and the condition, so they cannot disagree"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PrivacyPagesTest.kt
  modified: []

key-decisions:
  - "Developer reads phoneSettings().debugMode once into val debug, for the switch and for Export logs. With no draft, the switch and the row both follow the stored value, so Export logs shows only once the log exists"
  - "The Install ID card is a SettingsSection of its own (card, then its hint as the note) and returns before drawing anything while no id exists, as InstallIdRow did"
  - "Reset and Clear keep two saveable flags, one per confirm, as ReplayPage keeps one. Each confirm closes itself first, then launches UNDISPATCHED"
  - "Export writes through the composition's context, as today's ExportLogs does (the picker's grant is the app's). Every toast goes on the application context"
  - "Legal's card is wrapped in a SettingsSection although it has no heading or note, as AgentPage's lone cards are"

patterns-established:
  - "PrivacyPagesTest.resetAndClearRunOffMainAndAreNotCancelled: each SettingsActions call once, inside withContext(Dispatchers.IO) inside withContext(NonCancellable) with its toast, inside its confirm's action, inside an UNDISPATCHED launch"
  - "PrivacyPagesTest.debugModeHasOneNoteAndExportsOnlyWhenOn: exactly one if in the page, Export logs and its divider inside it, the note after it and outside it"

requirements-completed: []

# Metrics
duration: 5min
completed: 2026-12-22
---

# Phase 13 Plan 10: Privacy and data, Developer, and Legal Summary

**I built the last three Settings pages that 13-12 will route to. Privacy and data has the Sharing switches. Share failure diagnostics is drawn at .5 and announced disabled while usage is off, with the off note under it. A read-only Install ID card copies the id on tap. Reset usage metrics and Clear app memory each sit behind the design's confirm. Developer has the Debug mode switch, then Export logs only while debug is stored on, and the one note in both states. Legal has Legal posture, Privacy policy and Open-source licences in one card. The design's left-out rows are not drawn. The app looks as before until 13-12 wires the pages in.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-22T22:13:18Z
- **Completed:** 2026-12-22T22:18:21Z
- **Tasks:** 2
- **Files modified:** 2 (2 created)

## Accomplishments
- **Privacy and data (`PrivacyPage`, D-23):**
  - Sharing (h2): a card with "Send anonymous usage data", then its note.
  - A card with "Share failure diagnostics", drawn as `SwitchRow(FAILURE_REPORTS, usage && phone.failureReports, enabled = usage)`:
    - while usage is off it shows off, is drawn at .5 and is announced disabled (D-38);
    - the owner's stored choice comes back with usage;
    - its note is `FAILURE_REPORTS_HINT`, or `FAILURE_REPORTS_OFF` at full muted while usage is off (UD-6).
  - The Install ID card (D-39, D-02, UD-5):
    - It is read on IO through `InstallIdentity(TelemetryGate.storeOf(context)).stored()`, and again on each resume.
    - It shows nothing until an id exists.
    - It is one copy row: "Install ID", with the id as a mono note kept left to right, and a button for TalkBack.
    - A tap copies the id. Below Android 13 the "Install ID copied" toast shows.
    - The hint is the card's note.
  - On this phone (h2): Reset usage metrics and Clear app memory, divided 16 to 16. Each danger row only opens its `ConfirmPanel`.
  - The confirm's action closes the panel, then launches with `CoroutineStart.UNDISPATCHED`: `withContext(NonCancellable) { withContext(Dispatchers.IO) { ... }; toast(...) }`, with the toast on the application context.
  - Both switches write through `scope.settingsWrite { SettingsWrites.phone(app) { it.copy(...) } }`. When usage reporting is switched, `TelemetryGate.check` clears the counts at once (13-04).
- **Developer (`DeveloperPage`, D-24, D-37):**
  - One card: the Debug mode switch on the stored value. While it is on, a divider and the accent row "Export logs" follow.
  - "Writes detailed logs for troubleshooting." shows in both states. `DEBUG_HINT_ON` is not read.
  - Turning it off deletes the log at once through `SettingsWrites.phone`'s `DebugLog.follow`, with no confirm.
  - The page has no other card (D-03).
- **Export logs (`ExportLogsRow`):**
  - It is today's `ExportLogs` logic: the `CreateDocument("text/plain")` picker, with the copy in an UNDISPATCHED launch that runs NonCancellable on IO and then shows "Logs exported" or the failure toast.
  - On a phone with no picker, the tap shows the failure toast and the app keeps running.
  - The file name, through `DebugLog.fileName(System.currentTimeMillis())`, is the only clock read in the file.
- **Legal (`LegalPage`, D-26):**
  - One card with no icons, divided 16 to 16:
    - `OutsideRow(SettingsCopy.LEGAL, note = LEGAL_CAPTION)` opens `HelpLinks.LEGAL` through `openLink`;
    - `OutsideRow(HelpCopy.PRIVACY, note = PRIVACY_CAPTION)` opens `HelpLinks.PRIVACY` through `openLink`;
    - `SettingsRow(OpenSourceLicences.TITLE, note = CAPTION, onClick = licences)`, a page link with no chevron.
  - Each link constant appears once in the file. Nothing is started outside `openLink`'s guard.
- **Tests:**
  - `PrivacyPagesTest` has 7 cases (253 lines). `SettingsCopyTest` passes unchanged (16).
  - The full unit suite passes: 1754 tests, 0 failures, and the 1 test that is skipped on purpose.
  - The forbidden scan and `check-repo-boundary` pass. `PrivacyPages.kt` compiles with no warning.
- **Mutation check:** four changes were made and undone, two at a time:
  - `enabled = usage` removed from the failure row;
  - the export's launch made dispatched;
  - the Debug note made conditional;
  - Reset taken off IO.

  Each round failed exactly its two tests. In the second round these were `debugModeHasOneNoteAndExportsOnlyWhenOn` and `resetAndClearRunOffMainAndAreNotCancelled`.

## Task Commits

1. **Task 1: Privacy and data, with the Install ID card** - `4a83486` (feat)
2. **Task 2: Developer and Legal** - `7d9377e` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt`: `PrivacyPage`, `InstallIdCard`, `DeveloperPage`, `ExportLogsRow` and `LegalPage` (229 lines).
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/PrivacyPagesTest.kt`: 7 tests.

## Decisions Made
- **One read for Developer:** `val debug = phoneSettings().debugMode` drives both the switch and the Export row. With no draft, a tap's write lands through the listener, and the row follows the stored value, so it shows only once the log exists. This is the plan's "or a val read from it".
- **The Install ID card returns early.** It draws its own `SettingsSection` (card, then hint) and returns before it while there is no id, so the page leaves no empty 16 gap.
- **Two confirm flags:** `resetting` and `clearing` are saveable, as `ReplayPage`'s `asking` is, so an open confirm survives a rotation.
- **Context use:** the export writes through the composition's context, as today's code does. The picker grants the URI to the app, and the write is short. Every toast and every write uses the application context.
- **Section wrapping:** Developer's and Legal's lone cards still sit in a `SettingsSection`, as 13-05 asks and as `AgentPage` does.

## Deviations from Plan

None. The plan was executed as written.

### Additions beyond the plan
- **Stronger pins in the planned tests:**
  - Each Privacy step appears once.
  - Both switches save through `settingsWrite`.
  - The On this phone divider is the default 16 to 16.
  - Reset and Clear each sit inside their own confirm's action and an UNDISPATCHED launch.
  - The export's picker launch is UNDISPATCHED and its failure toast is pinned.
  - The Debug note is the only `CardNote` in Developer and follows the one `if`.
  - Developer has no `ConfirmPanel(`.
  - Legal has one card, two dividers, no icons and exactly two `openLink(context, ` calls.
  - Every word these pages show is pinned in English.
- **The writes' follower is pinned from this test:** `SettingsWrites.kt` holds `runCatching { DebugLog.of(context).follow(next.debugMode) }`, so turning debug off still deletes the log if 13-12 moves things.

## Issues Encountered
None. Both tasks passed their verify commands on the first run.

## Known Stubs
None. The pages read the live stores, the telemetry store and the debug log. Nothing routes to them yet; 13-12's host routes Privacy, Developer and Legal here.

## Threat Flags
None. The plan's register covers these pages, and each mitigation is pinned:
- T-13-34: the Install ID is only read and is never created here. It is copied only on a tap, and `AgentSettings.kt` has no `nstallId` (`theInstallIdIsOnlyRead`).
- T-13-35: the usage switch writes through `SettingsWrites.phone`, whose `TelemetryGate.check` clears counts at once. While usage is off, failure reports show off and are disabled (`privacyIsInTheDesignsOrder`).
- T-13-36: debug off deletes the log through the writes' follower. Export goes only to a document the owner picks (`debugModeHasOneNoteAndExportsOnlyWhenOn`, `exportRunsOffMainAndIsNotCancelled`).
- T-13-37: only the constants `HelpLinks.LEGAL` and `HelpLinks.PRIVACY`, through `openLink`. There is no `startActivity(` (`legalOpensThePoliciesAndTheLicences`, `noSecretsHere`).
- T-13-38: Reset and Clear run only through `ConfirmPanel`, NonCancellable, with their toasts (`resetAndClearRunOffMainAndAreNotCancelled`).

## Next Phase Readiness
- **13-11:** `LegalPage`'s body holds `HelpLinks.LEGAL` and `HelpLinks.PRIVACY` once each, for `eachLinkOpensFromOnePlace`.
- **13-12:**
  - Route `Privacy` to `PrivacyPage(status, scroll, back)` and `Developer` to `DeveloperPage(status, scroll, back)`.
  - Route `Legal` to `LegalPage(status, scroll, back) { open(SettingsRoute.Licences) }`.
  - Its cross-file pins only hold once `SettingsTab.kt` loses its old groups. `SettingsTab.kt` still holds:
    - `ExportLogs` (a second `System.currentTimeMillis()`);
    - `InstallIdRow`;
    - the Reset and Clear `DangerAction`s (second calls of `SettingsActions.resetUsage(` and `clearAppMemory(`);
    - the Help group's `HelpLinks.LEGAL` and `HelpLinks.PRIVACY`.
  - In `PrivacyPages.kt` each of those already occurs once. Each action call sits in IO inside NonCancellable with `toast(`. The file has no `startActivity(`, no `Text("`, no `stringResource(`, and no Material `Switch(` or `Card(`.
- **13-13:** nothing here reads `SettingsCopy.DEBUG_HINT_ON`.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt (229 lines, at least 200; `internal fun PrivacyPage(`, `internal fun DeveloperPage(`, `internal fun LegalPage(`; 0 `getOrCreate`; 0 `DEBUG_HINT_ON|Blocked|Experimental`; 1 `HelpLinks.PRIVACY`)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/PrivacyPagesTest.kt (253 lines, at least 70; 7 @Test)
- FOUND: commit 4a83486
- FOUND: commit 7d9377e

---
*Phase: 13-settings*
*Completed: 2026-12-22*
