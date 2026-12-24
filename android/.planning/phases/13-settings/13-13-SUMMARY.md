---
phase: 13-settings
plan: 13
subsystem: phone-app
tags: [kotlin, compose, strings, i18n, cleanup, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsHost and the new SettingsTab home with no Save bar (13-12); HelpPage, LicencesPage and LicenceTextPage (13-11); PillPictures on the Appearance page (13-08); SettingsWordsTest and its retired-keys test (13-01)"
provides:
  - "No old Settings tab code left: HelpScreen.kt, LicencesDialog.kt and PillPositionPicker.kt deleted, with ProductUi's LinkRow, LinkWords and GoesTo that only they drew"
  - "ConfirmationActivity.kt holds a private PillPosition.alignment(), so the approval sheet still sits at the pill's edge"
  - "SettingsCopy, ShellCopy, HelpCopy and OpenSourceLicences without the old tab's members (17 members gone)"
  - "13 retired keys gone from all 14 strings.xml files, 13 whole lines per file"
  - "SettingsWordsTest.theRetiredKeysAreGone: the 13 keys absent and the four kept keys present once, in all 14 folders"
affects: [13-14, 13-15, 13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Clean-up order that compiles at every commit: the files that read a member go first, the members next, the string keys last"
    - "A key is deleted as whole lines only, so the merge with another branch's deletions of other keys stays clean; the hunks were checked against Phase 12's for touching ranges"

key-files:
  created: []
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellCopy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpCopy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentSettings.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWordsTest.kt
    - android/app/src/main/res/values/strings.xml (and the 13 translated values-*/strings.xml)
  deleted:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpScreen.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencesDialog.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PillPositionPicker.kt

key-decisions:
  - "LinkRow, LinkWords and GoesTo leave ProductUi.kt with the three files: only HelpScreen.kt and LicencesDialog.kt drew them, and Phase 12's branch has no reader either; autoMirror stays, the onboarding uses it"
  - "PillPosition.alignment() is private in ConfirmationActivity.kt, its one caller, with the call left as it was"
  - "13-12's hand-off list also named VOLUME_HINT, DELETE_FAILED, NOTHING_TO_DELETE, STANDARD, SHARPER, USB and WIFI; each is still read through an in-file helper that main calls (volumeHint, deletedRecordings, detailLabel, transport), so they stay"
  - "ic_file and ic_shield_half are left in place although no main code reads them now: PROVENANCE and SettingsParityTest list them (named for the review)"
  - "HelpCopy's KDoc says the Help page, not the Help screen; SettingsCopy's KDoc speaks of page titles and headings, not group titles"

patterns-established:
  - "SettingsWordsTest.theRetiredKeysAreGone: each retired key absent from all 14 files, each kept look-alike key present exactly once in all 14"

requirements-completed: []

# Metrics
duration: 6min
completed: 2026-12-22
---

# Phase 13 Plan 13: Remove what only the old Settings tab used Summary

**The old Settings tab is gone from the code and from all 14 languages. HelpScreen.kt, LicencesDialog.kt and PillPositionPicker.kt are deleted, along with the three ProductUi rows only they drew. The approval sheet keeps its place at the pill's edge through a private `PillPosition.alignment()` in ConfirmationActivity.kt. Seventeen copy members are deleted, including `SettingsCopy.ACCESSIBILITY` and `LOADING_PRICE_AS`; their shared keys stay, because ConsentCopy and OpenSourceLicences still read them. Thirteen retired keys are gone from every strings.xml, as 13 whole lines per file.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-22T23:01:06Z
- **Completed:** 2026-12-22T23:07:32Z
- **Tasks:** 3
- **Files modified:** 28 (3 deleted, 11 Kotlin modified, 14 strings.xml modified)

## Accomplishments
- **Task 1: the three files (T-13-49):**
  - Before deleting, a grep found only one outside reader of the three files: `ConfirmationActivity.kt` line 112 calls `.alignment()`. Apart from that, only LicencesTest's dialog test read `LicencesDialog.kt`, and the other mentions in tests were absence checks inside strings.
  - `ConfirmationActivity.kt` now has `private fun PillPosition.alignment(): Alignment = if (top) Alignment.TopCenter else Alignment.BottomCenter`, with a one-line KDoc. The call `contentAlignment = PillPosition.of(appearance().pillPosition).alignment()` is unchanged.
  - `git rm` of `HelpScreen.kt`, `LicencesDialog.kt` and `PillPositionPicker.kt`: 463 lines (158, 128 and 177).
  - `ProductUi.kt` loses `LinkRow`, `LinkWords` and `GoesTo` (see Deviations). Every import it has is still used.
  - `SettingsPages.kt`: the `PillPictures` KDoc no longer names `PillPositionPicker`.
  - `LicencesTest`: `theDialogLooksTheGlyphUpByNameAndReadsTextsOffTheMainThread` is gone. 13-11's page test holds the same rules.
- **Task 2: the copy members (T-13-50):**
  - Each member was grepped across main and test. The only readers were its declaration, `GROUPS` (for `CONNECTION`, `PRIVACY`, `DATA` and `HELP`), the two planned test pins, and absence checks inside strings.
  - A sweep of every `val` and `fun` in the four objects found no other member that main never reads. The 13-12 hand-off's extra names are all still read; see Decisions.
  - `SettingsCopy` loses `CONNECTION`, `PRIVACY`, `DATA`, `HELP`, `GROUPS` (and its KDoc), `LISTED_AS`, `DETAIL_HINT`, `LOADING_PRICE_AS`, `DEBUG_HINT_ON` (and its KDoc), `ACCESSIBILITY` and `HELP_CAPTION`. Its object KDoc now says "page titles, headings" instead of "group titles".
  - `ShellCopy` loses `UNSAVED`, `DISCARD`, `SAVE` and `SAVED` (D-28). `HelpCopy` loses `BACK`, and its KDoc says "the Help page". `OpenSourceLicences` loses `CLOSE` and keeps `LOADING`.
  - Readers of the kept keys: `ConsentCopy.ACCESSIBILITY` reads `common_accessibility` (ConsentActivity), `OpenSourceLicences.LOADING` reads `settings_loading_price_as` (LicencePages), and `VaultCopy.SAVE` reads `vault_save` (VaultForms, VaultDevicePin).
  - `AgentSettings`' KDoc (D-28) now says a write goes through the same stores the Settings pages write as they are tapped and read back through their listeners, so an open page follows an agent's change. This is accurate: `appearance()` and `phoneSettings()` register `OnSharedPreferenceChangeListener`.
  - `SettingsCopyTest` drops the `DETAIL_HINT` assertion and nothing else. `LicencesTest`'s sentence-case list drops `CLOSE`.
- **Task 3: the keys (D-31):**
  - For each of the 13 keys, nothing in main or test reads `R.string.<key>` or `@string/<key>`. The only literal was in SettingsWordsTest's old test 4.
  - Every entry was a single line in all 14 files. Each one was deleted as a whole line: 13 deletions and 0 insertions per file, 182 in all.
  - `vault_save`, `settings_screenshot_hint`, `settings_loading_price_as` and `common_accessibility` appear exactly once in each of the 14 files.
  - `SettingsWordsTest.theRetiredKeysStillExistUntilTheCleanup` is replaced by `theRetiredKeysAreGone`. It checks that none of the 13 keys appears as `name="<key>"` in any folder, and that each of the four kept keys appears exactly once in every folder.
  - Merge check for 13-16: our hunks in each of the 14 files were compared with Phase 12's branch (12-09's deletions) from the merge base `e72fc96`. No hunk overlaps or touches one of Phase 12's.

## Task Commits

1. **Task 1: The three old files go, and the sheet keeps its edge:** `5cd4679` (refactor)
2. **Task 2: The old copy members go, ACCESSIBILITY and LOADING_PRICE_AS included:** `b3f265b` (refactor)
3. **Task 3: The 13 retired keys go from all 14 languages:** `c2bc408` (refactor)

**Plan metadata:** the docs commit after this SUMMARY.

## Files Created/Modified
- `ConfirmationActivity.kt`: the private `PillPosition.alignment()` with its KDoc.
- `ProductUi.kt`: `LinkRow`, `LinkWords` and `GoesTo` removed.
- `SettingsPages.kt`: one KDoc line.
- `SettingsCopy.kt`: 11 members removed and the object KDoc reworded (308 lines to 293).
- `ShellCopy.kt`, `HelpCopy.kt`, `OpenSourceLicences.kt`: 4, 1 and 1 members removed.
- `AgentSettings.kt`: the KDoc's Save sentence.
- `LicencesTest.kt`, `SettingsCopyTest.kt`: one test removed and two pins dropped.
- `SettingsWordsTest.kt`: test 4 replaced, plus the `assertFalse` import.
- The 14 `strings.xml` files: 13 lines removed from each.
- Deleted: `HelpScreen.kt`, `LicencesDialog.kt`, `PillPositionPicker.kt`.

## Decisions Made
- **The hand-off's extra names stay.** 13-12's SUMMARY also listed `VOLUME_HINT`, `DELETE_FAILED`, `NOTHING_TO_DELETE`, `STANDARD`, `SHARPER`, `USB` and `WIFI` as no longer read. Each one is still read inside `SettingsCopy`:
  - `VOLUME_HINT` by `volumeHint`;
  - `DELETE_FAILED` and `NOTHING_TO_DELETE` by `deletedRecordings`;
  - `STANDARD` and `SHARPER` by `detailLabel`;
  - `USB` and `WIFI` by `transport`.

  Main calls all four helpers (`AgentPages.kt` for the first three, `SettingsPages.kt` for `transport`), so the members and their keys stay.
- **Drawables left for the review:** `ic_file` (read only by `LicencesDialog.kt`) and `ic_shield_half` (read only by `HelpScreen.kt`) have no main reader now, on this branch or on Phase 12's. They stay because:
  - `design/fsb/PROVENANCE.md` lists both;
  - `SettingsParityTest` names `ic_shield_half`;
  - PROVENANCE says the onboarding reuses `ic_shield_half`.

  The other drawables the two files used are still read by `HelpPage.kt`, `PriceAsPage.kt`, `LicencePages.kt`, `OnboardingParts.kt` or the vault.
- **KDoc wording:**
  - SettingsCopy's object KDoc no longer says "group titles", since the groups are gone.
  - HelpCopy's says "Help page", since the Help screen is gone.

  Neither line is pinned by a test, and Phase 12's branch does not touch either file.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Dead rows left in ProductUi.kt by the deletion**
- **Found during:** Task 1
- **Issue:** `LinkRow`, and the `LinkWords` and `GoesTo` it draws, were called only from `HelpScreen.kt` and `LicencesDialog.kt`. Once those files were deleted, nothing read the three functions: not in main, not in tests (except the removed dialog test), and not on Phase 12's branch. The plan's objective is to remove what only the old tab used, and these rows were only the old tab's.
- **Fix:** Removed the three functions (29 lines). `autoMirror` stays, because `OnboardingParts.kt` uses it. `ic_chevron` and `ic_external` stay, because the onboarding and `SettingsParts.kt` read them. No import became unused.
- **Files modified:** ProductUi.kt
- **Commit:** `5cd4679`

**2. [Rule 1 - Bug] KDoc naming removed things**
- **Found during:** Tasks 1 and 2
- **Issue:** Two KDocs described code that no longer exists: SettingsPages' `PillPictures` KDoc named `PillPositionPicker`, and HelpCopy's said "the Help screen".
- **Fix:** Reworded both. The plan's action asks for this for removed symbols.
- **Files modified:** SettingsPages.kt, HelpCopy.kt
- **Commits:** `5cd4679`, `b3f265b`

Everything else was done as written.

## Issues Encountered
- In Task 1's first run, Gradle's exit status was hidden behind a pipe. The test reports (fresh timestamps, 0 failures) confirmed the run. From Task 2 on, Gradle's output went to a log file so its exit code could be read directly.
- Task 3 results:
  - The full unit suite: 1,778 tests and 0 failures. That is 13-12's 1,779 minus the removed dialog test. The one skip is `LanInteropTest`, in the bridge package, as before.
  - LanguagesTest passed 14/14 and SettingsWordsTest 5/5.
  - `assembleDebug` built.
  - `node android/check-forbidden.mjs` ("forbidden scan clean (12 needles)") and `node scripts/check-repo-boundary.mjs` both exit 0.
- **What was not run:** no app, device, emulator or adb.

## Known Stubs
None. This plan only deletes code. No screen lost a data source.

## Threat Flags
None. The plan's register covers this surface:
- **T-13-49:** `alignment()` moved before `PillPositionPicker.kt` was deleted, and `assembleDebug` compiles its caller.
- **T-13-50:** every file, member and key was grepped before it was deleted, and each task compiled main and the unit tests. The shared keys are pinned in all 14 folders by `theRetiredKeysAreGone`.
- **T-13-51 (accepted):** turning debug mode off still deletes the log (13-10). Only the old note's words are gone.

## Next Phase Readiness
- **13-16, the Phase 12 merge:**
  - `HelpScreen.kt` is a modify/delete conflict, because 12-08 changes one doc line in it. Keep the deletion, as the plan says.
  - `ShellCopy.kt`: Phase 12 removes `"Review pairing"` at about line 36, and this plan removed lines 12 to 15. The two hunks do not touch.
  - The 14 `strings.xml` files: no hunk of this plan touches one of 12-09's.
- **Review:**
  - `ic_file` and `ic_shield_half` are unread drawables. Decide whether to delete them, together with their PROVENANCE lines and SettingsParityTest's mention.
  - `SettingsCopyTest`'s private `call` helper is still unread (13-12 noted this).

## Self-Check: PASSED
- MISSING (as intended): android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpScreen.kt, LicencesDialog.kt, PillPositionPicker.kt
- FOUND: ConfirmationActivity.kt holds `fun PillPosition.alignment(): Alignment` once and `PillPosition.of(appearance().pillPosition).alignment()` once
- FOUND: SettingsWordsTest.kt holds `theRetiredKeysAreGone`
- FOUND: 0 strings.xml files hold any of the 13 keys; `vault_save`, `settings_loading_price_as`, `common_accessibility` and `settings_screenshot_hint` appear once in each of the 14
- FOUND: commit 5cd4679
- FOUND: commit b3f265b
- FOUND: commit c2bc408

---
*Phase: 13-settings*
*Completed: 2026-12-22*
