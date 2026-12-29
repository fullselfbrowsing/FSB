---
phase: 13-settings
plan: 16
subsystem: phone-app
tags: [git-merge, kotlin, compose, onboarding, settings, strings, records]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "13-01 to 13-15, the deep code review and its 9 fixes (13-REVIEW.md, 13-REVIEW-FIX.md): the new Settings home and pages, SettingsHost, the stack in ControlPanel, the round trip, HelpScreen.kt deleted, the 26 new keys and 13 deleted"
  - phase: 12-onboarding
    provides: "12-01 to 12-10, its review, fixes and verification (human_needed, 53/54) on LakshmanTurlapati/lakshmanturlapati/check-gsd-progress at a95c891: ControlPanel's unpairs and guide, LaunchedEffect(unpairs), VG-01's computer-side Unpair, the onboarding as the one pairing path, 25 keys deleted"
  - phase: quick-261222-me6
    provides: "The agent on a locked phone and the privacy screen (merge 7b1ae5d on the bilbao branch): PhoneSettings.privacyScreen, read-only to the agent, with no Settings row yet"
provides:
  - "Merge commit ef93d63 on LakshmanTurlapati/settings-redesign: Phase 12 and 261222-me6 joined with Phase 13, every clash resolved so all three hold"
  - "ControlPanel: 12-08's signature and Unpair landing with the Settings host; the Unpair effect also sends the Settings stack home; SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan, guide)"
  - "Help's Guided setup opens the onboarding at Welcome and the not-paired card's Pair opens it at Pair or Access, through the panel's own guide and scan"
  - "common_accessibility deleted in all 14 languages, unread once both phases' removals met (2612767)"
  - "DEVICE-GAP's Phase 13 section with three hand checks for the joined flows; STATE and ROADMAP with both phases' records"
affects: [phase-13-verification, merge-back-to-bilbao, quick-261222-me6-task-6]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A merge that meets two phases' dead-code removals is checked for resources that both sides' readers left (lint UnusedResources plus a key-reader scan)"

key-files:
  created:
    - .planning/phases/13-settings/13-16-SUMMARY.md
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt
    - android/app/src/main/res/values*/strings.xml (14 files)
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsHostTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWordsTest.kt
    - android/DEVICE-GAP.md
    - design/fsb/PROVENANCE.md
    - .planning/ROADMAP.md
    - .planning/STATE.md
  deleted:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpScreen.kt (kept deleted against 12-08's doc edit)

key-decisions:
  - "The Settings stack and its holder are declared beside watching, above both effects, and the Unpair effect sets settings = settingsPages.settle(settings, SettingsStack.home()) between watching = null and tab = \"Overview\", so an Unpair from Settings or from the computer (VG-01) cannot bring a removed pairing's Nearby terminal page back"
  - "STATE keeps Phase 13 as the current phase in the frontmatter and Current Position, since 13-16 is Phase 13's plan; Phase 12's position is kept as its own paragraph, and every Phase 12 record (metrics row, decisions, outcome, owner flags) is kept beside Phase 13's"
  - "DEVICE-GAP orders the sections Phase 12, quick task 261222-me6, Phase 13; PROVENANCE orders the locked-phone design before the Settings design, both whole"
  - "261222-me6 added no row to the old SettingsTab, so nothing is re-homed; its task 6, the Privacy screen switch on Agent and safety, stays the owner's next step after the merge back, as that task planned"

patterns-established: []

requirements-completed: []

# Metrics
duration: 10min
completed: 2026-12-22
---

# Phase 13 Plan 16: Merge Phase 12 into the Settings branch Summary

**Phase 12's onboarding and quick task 261222-me6 are merged into the Settings branch in the worktree (merge ef93d63). An Unpair lands on Overview with the Settings stack sent home, and Help's Guided setup and the card's Pair open the onboarding. HelpScreen.kt stays deleted. One key that neither side reads any more is gone. All 1850 unit tests, lint, assembleDebug and the three node checks pass. Merging back into the bilbao branch waits for the owner.**

## Performance

- **Duration:** about 10 min
- **Started:** 2026-12-23T01:33:57Z
- **Completed:** 2026-12-23T01:44Z
- **Tasks:** 2 of 3 executed here (Task 1, the precondition checkpoint, was run and passed by the orchestrator at 19:34 CST)
- **Files modified:** 143 in the merge (most are Phase 12's and 261222-me6's own); 15 in the follow-up fix

## Accomplishments

- `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress` at `a95c891` is merged into `LakshmanTurlapati/settings-redesign` with `--no-ff`. The merge commit is `ef93d63` (parents `04a3ae2` and `a95c891`). Nothing was written, checked out, merged or pushed in the bilbao tree. Its branch is still at `a95c891`, it does not contain the merge, and its status is clean.
- 12-08's routing holds with the new Settings:
  - An Unpair, from Nearby terminal or from the computer (VG-01), lands on Overview from any tab or page. It also sends the Settings stack home.
  - Help's Guided setup opens the onboarding at Welcome. Back returns to Settings' Help page, because the panel keeps its saveable state under the onboarding.
  - The not-paired card's Pair opens the onboarding at Pair, or at Access while FSB is off.
- Phase 13 holds: the home and its pages, no Save bar, the round trip, and no `guided` or `helping` in ControlPanel.
- VG-01 and the round trip work together in BridgeClient: `onClosed` runs `endSession()`, which calls `resetRoundTrip()`, before `bindingEnded()`. So when the computer ends the binding, the ms is cleared and the pings stop.
- Strings, checked in all 14 folders:
  - 12-09's 25 keys and 13-13's 13 keys are absent.
  - Every folder has the same 836 keys.
  - `ic_flask` is named nowhere.

## Conflicted files and their resolution

| File | Kind | Resolution |
|------|------|------------|
| `shell/ControlPanel.kt` | content | Built from 12-08's side, with the Settings hunk put back:<br>- 12-08's signature, its KDoc and `unpairsSeen`.<br>- No `guided`, `BackHandler(guided)`, guided branch, `helping`, `HELP`, draft or Save row.<br>- `settings` and `settingsPages` are declared above both effects.<br>- The `rulesRequest` effect sets `watching = null` and `tab = "Safeguard"`.<br>- The Unpair effect sets `watching = null`, sends the stack home with `settings = settingsPages.settle(settings, SettingsStack.home())`, and sets `tab = "Overview"`. It never calls `guide`.<br>- `SettingsHost(..., pairedButOff, scan, guide)`.<br>- Two `System.currentTimeMillis()` calls, as before. |
| `shell/SettingsTab.kt` | content | This phase's home. Phase 12 changed only the old Unpair comment. Its wording moved to TerminalPage's Unpair (`SettingsPages.kt`), to SettingsHost's KDoc (Unpair, scan and guide) and to HelpPage's KDoc (Guided setup opens the onboarding at Welcome). |
| `shell/HelpScreen.kt` | modify/delete | Kept deleted (`git rm`). 12-08's doc edit goes with it. |
| `test/.../ShellScreenTest.kt` | content | 12-08's `helpStacksOverSettingsAndGuidedSetupOpensTheOnboarding` is replaced by `settingsPagesStackInThePanelAndTheTabReturnsHome`:<br>- the `BackHandler(guided)` pin is dropped;<br>- added pins: the SettingsHost call, `guide: () -> Unit = {}`, no `guided`, and a Safeguard request that leaves the stack alone.<br>`anUnpairLandsOnOverviewFromAnyTab` now pins the stack sent home, with no `helping` and no `guide`, and the holder declared before both effects. |
| `test/.../SettingsCopyTest.kt` | content | Help's pin reads `HelpPage.kt` (`onClick = guide`) with 12-08's comment. 12-08's ConsentActivity pin `open(ObStep.Welcome, panelBehind = true)` auto-merged in. |
| `android/DEVICE-GAP.md` | content | Phase 12, then 261222-me6, then Phase 13, each whole. |
| `design/fsb/PROVENANCE.md` | content | Both the locked-phone design section and the Settings design section are kept whole. |
| `.planning/ROADMAP.md` | content | Both progress tables carry Phase 12 at 10/10 and Phase 13's row. Each phase's own block is as that phase left it. |
| `.planning/STATE.md` | content | Both sides' metrics rows, decisions, Roadmap Evolution lines and Blockers/Concerns paragraphs. Phase 13 stays the current phase, with Phase 12's position kept as its own paragraph. Phase 13's merge line now says the merge is done in the worktree and the merge back waits for the owner. |

These merged on their own: BridgeClient.kt, HandsetState.kt, PhoneAccessibilityService.kt, AgentSettings.kt, ShellCopy.kt, the 14 strings.xml files, OnboardingWiringTest and VaultTabSourceTest. Their merged code was read for the VG-01 and round-trip seam described above.

Edited without a clash, as the plan asks:
- `SettingsHostTest` test 5: the stack is held before `RecordingPlayer(open)` and before `LaunchedEffect(unpairs)`, and `guided` is on its list of what is gone.
- KDoc in `SettingsHost.kt`, `SettingsPages.kt` and `HelpPage.kt`.
- Three hand checks in DEVICE-GAP's Phase 13 section, items 17 to 19:
  - Guided setup to Welcome, and Back to Help;
  - the card's Pair to Pair or Access;
  - an Unpair to Overview with Settings back at its home, from Nearby terminal and from the computer.

## Task Commits

1. **Task 2 and Task 3: the merge, the resolved clashes, the records** - `ef93d63` (merge)
2. **Follow-up fix: the key nothing reads after the merge** - `2612767` (fix)

**Plan metadata:** this SUMMARY, STATE and ROADMAP are committed in the final docs commit.

## Checks on the merged tree (after 2612767)

All on JDK 17:
- `./gradlew lintDebug assembleDebug testDebugUnitTest`: BUILD SUCCESSFUL.
  - 1850 tests, 0 failures, 0 errors, 1 skipped (as before).
  - Every test the plan names passed: ShellScreenTest 17, SettingsHostTest 5, SettingsCopyTest 16, LanguagesTest 14, VaultTabSourceTest 28, NotificationAskTest 6, SettingsWordsTest 5, OnboardingWiringTest 16, BridgeClientTest 59.
- Lint: 0 errors and 209 warnings. 261222-me6 recorded 206 on its side. No warning points at a file this plan resolved.
- `node android/check-forbidden.mjs`: clean.
- `node scripts/check-repo-boundary.mjs`: exit 0.
- `node scripts/check-readme.mjs`: passed.
- Neither commit has a Co-Authored-By trailer or an emoji.

## Decisions Made

See key-decisions above.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `common_accessibility` was read by nothing once both phases' removals met**
- **Found during:** Task 3 (lint UnusedResources on the merge).
- **Issue:** Each phase deleted the reader the other one relied on:
  - 13-13 deleted `SettingsCopy.ACCESSIBILITY` and kept the key for `ConsentCopy.ACCESSIBILITY`.
  - 12-09 deleted `ConsentCopy.ACCESSIBILITY` and kept the key for `SettingsCopy.ACCESSIBILITY`.

  After the merge the key was unread in 14 languages, against D-31 ("words no longer read are deleted"). `SettingsWordsTest` still pinned it as a kept key.
- **Fix:**
  - The line is deleted whole in all 14 `strings.xml` files.
  - `theRetiredKeysAreGone` now pins it absent, and checks that neither ConsentCopy nor SettingsCopy reads it.
  - The other three kept keys stay pinned.
  - A scan of every key against main's Kotlin and XML found no other unread key.
- **Files modified:** the 14 `strings.xml`, `SettingsWordsTest.kt`.
- **Commit:** `2612767`

### Other differences from the plan's text

- **Test name.** The plan names 12-08's test `helpAndGuidedSetupStackOverSettingsAndBackUnstacksThem`. On the branch it is `helpStacksOverSettingsAndGuidedSetupOpensTheOnboarding`, and that is the one replaced as the plan says.
- **HEAD is not the merge commit.** Task 3's automated check expects HEAD to be the merge commit. With the follow-up fix and the docs commit after it, HEAD is later. The two-parent check was run on the merge commit, `ef93d63`. The other checks were run on HEAD: the bilbao branch is an ancestor, it does not contain HEAD, the tree is clean, and every build check passes.
- **STATE.** The plan says to take Phase 12's side for everything but Phase 13's own lines. The frontmatter and Current Position stay Phase 13's, because Phase 13 is the phase executing. Phase 12's position is kept below them as its own paragraph.

## Issues Encountered

None beyond the deviation above. The compile and the suite passed on the first run of the merged tree.

## Known Stubs

None.

## User Setup Required

None.

## Next Phase Readiness

- **The merge back is the owner's call.** Merging `LakshmanTurlapati/settings-redesign` back into `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress` waits for the owner's word, through the orchestrator. The bilbao branch and tree are untouched.
- **Quick task 261222-me6's task 6 is still to do.** That is the Privacy screen switch on Agent and safety, with its two strings in 14 languages. That task planned it for after Phase 13 merges. Until then the privacy screen cannot be turned on from the app.
- **The verifier runs next** for Phase 13, through /gsd-execute-phase.
- **No emulator run has seen the joined flows yet.** They are in DEVICE-GAP's Phase 13 section, items 17 to 19.

## Self-Check: PASSED

- FOUND: `.planning/phases/13-settings/13-16-SUMMARY.md`.
- FOUND: commit `ef93d63`, a merge with two parents.
- FOUND: commit `2612767`.
- ABSENT, as intended: `HelpScreen.kt`, `ic_flask`, 12-09's 25 keys, 13-13's 13 keys and `common_accessibility`, in all 14 folders.
- PRESENT: `unpairedSince(unpairs, unpairsSeen)` once in ControlPanel.kt, and `pairedButOff, scan, guide)` once. There is no `guided` and no `helping`.
- The bilbao checkout is on `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress` at `a95c891`, clean, without the merge.
