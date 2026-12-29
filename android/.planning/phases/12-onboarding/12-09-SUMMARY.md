---
phase: 12-onboarding
plan: 09
subsystem: phone-app
tags: [kotlin, android-resources, strings, languages, ts-consent, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-06: OnboardingCopy.FACT_TAPS_TEXT (onboarding_fact_taps_text, the Allow fact) and the 102 onboarding_* keys in 14 folders, with OnboardingCopy reusing ConsentCopy's ALLOW, SCAN_FRESH, CAMERA_FAILED, ALLOW_CAMERA, SENT and expiresIn. 12-01: OnboardingFlow.link, which took taskFor's Wi-Fi rule. 12-08: the pairing page, the Review page and PairScanActivity deleted, so nothing in main read the dead members"
provides:
  - "ConsentCopy with only its read members: agentLabel, pairFailed, SCAN, SCAN_FRESH, OVERVIEW, SENT, ALLOW, expiresIn, the Stopped block and the three camera words"
  - "ShellCopy.status without \"Review pairing\""
  - "The TS-CONSENT pins on OnboardingCopy.FACT_TAPS_TEXT in RulesCopyTest and ConsentShellTest"
  - "14 strings.xml files without the 25 keys only the old pages read, with equal key sets"
affects: [12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A pin moves before the words it guards are deleted: the new member is pinned and the suite is green in the same commit that deletes the old member"
    - "Keys leave all 14 folders in one change, by an exact-name whole-line match that must find every key in every folder before any file is written"

key-files:
  created: []
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellCopy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LanguagesTest.kt
    - android/app/src/main/res/values/strings.xml
    - android/app/src/main/res/values-es/strings.xml
    - android/app/src/main/res/values-de/strings.xml
    - android/app/src/main/res/values-fr/strings.xml
    - android/app/src/main/res/values-pt-rBR/strings.xml
    - android/app/src/main/res/values-in/strings.xml
    - android/app/src/main/res/values-vi/strings.xml
    - android/app/src/main/res/values-ru/strings.xml
    - android/app/src/main/res/values-iw/strings.xml
    - android/app/src/main/res/values-ar/strings.xml
    - android/app/src/main/res/values-ja/strings.xml
    - android/app/src/main/res/values-ko/strings.xml
    - android/app/src/main/res/values-zh-rCN/strings.xml
    - android/app/src/main/res/values-zh-rTW/strings.xml

key-decisions:
  - "Both TS-CONSENT pins read OnboardingCopy.FACT_TAPS_TEXT itself, the member the Allow step draws (OnboardingAllow.kt line 297), so the check and the screen cannot drift apart"
  - "The Review B IN-01 pin, the consent line saying a default set to Off or Ask keeps every app that follows it, goes with the old line, as the plan says (D-05). The default's Off or Ask is still pinned on RulesCopy.DEFAULT_HINT and in the README"
  - "agentLabel and pairFailed stay properties. The plan's acceptance grep names them as functions; they were never functions, and the same check written with val prints 4"
  - "ConsentCopy's kept members sit under three comments: the Overview's and the Allow step's words, the Stopped screen, and the camera words the card scan shares"

patterns-established:
  - "Pin move with proof: a temporary English text broken two ways fails each moved pin at its own line, and the file is restored from git before the next task"

requirements-completed: []

# Metrics
duration: 7min
completed: 2026-12-22
---

# Phase 12 Plan 09: The dead copy and the 25 strings Summary

**The copy and the 25 strings that only the deleted pairing and Review pages read are gone. ConsentCopy is down from 88 lines to 39, ShellCopy no longer maps "Review pairing", and all 14 strings files lose the same 25 lines. The TS-CONSENT promise was pinned on the Allow fact, `OnboardingCopy.FACT_TAPS_TEXT`, before its old words went.**
- **The promise.** The fact says every app but authenticator apps and names Safeguard. It says none of no-go, always blocked or start Off.
- **The languages.** Every folder keeps its 102 onboarding keys and the kept consent and common keys. The key sets stay equal, and LanguagesTest passes.

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-22T18:36:52Z
- **Completed:** 2026-12-22T18:44:17Z
- **Tasks:** 2 of 2
- **Files:** 19 modified; 14 insertions and 460 deletions

## Accomplishments

### The pins move, then the dead copy goes (Task 1)

- **The TS-CONSENT pins (D-05, T-12-40):**
  - **RulesCopyTest `theConsentFactsDescribePerAppAccess`** reads `OnboardingCopy.FACT_TAPS_TEXT`. It checks:
    - no "no-go";
    - "every app but authenticator apps", under the kept 261221-5q5 comment;
    - "Safeguard".

    The "Auto under Safeguard" and "or the default, to Off or Ask" assertions went with the old line.
  - **ConsentShellTest `noPagePromisesMoreThanTheRulesDo`.** The three `ConsentCopy.allowedPackages` lines, at 185-187, became two lines on `OnboardingCopy.FACT_TAPS_TEXT`: no "always blocked" and no "start Off". The old "Off or Ask" assertion went. The README checks and the NotificationAsk.kt checks are unchanged.
- **ConsentCopy.kt.** Deleted:
  - `whatWillRun`, `task`, `taskFor` and the `PairingPayload` import;
  - `reconnecting`, `reconnectingText` and `pairingStatus`;
  - `allowedPackages`, `duration` and `restrictedSettings`;
  - `HERO_PAIR`, `CODE_SCANNED`, `WHAT_WILL_RUN`, `TASK`, `ALLOWED_PACKAGES` and `DURATION`;
  - `ACCESSIBILITY` and `CANCEL`. Their keys stay for SettingsCopy, VaultCopy and PlaybackCopy;
  - `EXPIRED`, `EXPIRED_SCAN_FRESH`, `ENABLE_FIRST` and `reviewHero`;
  - `HERO_SCAN`, `SCAN_BODY`, `CAMERA_UNREADABLE` and `CODE_INVALID`;
  - `IN_TERMINAL`, `PAIR_COMMAND`, `OR_ASK` and `CODE_LASTS`.
- **Kept, under reworded section comments:**
  - `agentLabel`, and `pairFailed`, which takes the old note that a failing Wi-Fi binding has lost its address;
  - the Overview's tab name and scan buttons, and the Allow step's words: `SCAN`, `SCAN_FRESH`, `OVERVIEW`, `SENT`, `ALLOW` and `expiresIn`;
  - the Stopped screen: `STOPPED_*`, `STOPS_*`, `PAIR_AGAIN` and `DONE`. Its title is also the stopped notification's;
  - the camera: `CAMERA_FAILED`, `ALLOW_CAMERA` and `CAMERA_SETTINGS`, which the card scan reads.
- **ShellCopy.kt.** `"Review pairing" -> words(R.string.status_review)` is deleted. The Stopped screen still sets its own status, so the doc on `status` stands.
- **Tests that read deleted members:**
  - **LanguagesTest.** "Review pairing" left the Korean status list.
  - **ConsentShellTest.** Deleted:
    - the four-facts test;
    - the two `taskFor` tests. OnboardingFlowTest lines 304-311 hold their cases on `OnboardingFlow.link`;
    - the restricted-settings test. OnboardingCopyTest pins the onboarding's own App info words exactly.

    The failed Wi-Fi test keeps only the `pairFailed` English. `everyPairingIsWithANearbyTerminal` and the camera-settings test are unchanged.

### The 25 keys leave all 14 folders (Task 2)

- **The reader check.** No `R.string.` or `@string/` reference, and no code, test, manifest or XML mention, for any of the 25 keys. This was checked before the deletion.
- **The keys:**
  - `consent_what_will_run`, `consent_what_will_run_text`, `consent_task`, `consent_task_text` and `consent_task_wifi`;
  - `consent_reconnecting`;
  - `consent_allowed_packages`, `consent_allowed_packages_text`, `consent_duration`, `consent_duration_text` and `consent_restricted_settings`;
  - `consent_hero_pair`, `consent_code_scanned`, `consent_hero_review`, `consent_hero_scan` and `consent_scan_body`;
  - `consent_in_terminal`, `consent_or_ask` and `consent_code_lasts`;
  - `consent_expired`, `consent_expired_scan_fresh`, `consent_enable_first`, `consent_camera_unreadable` and `consent_code_invalid`;
  - `status_review`.

  They left `values` and the 13 translated folders in one commit (D-21, T-12-41).
- **How.** A script outside the repo matched each line by its exact key name.
  - A dry pass had to find all 25 keys, each on one line, in every folder.
  - It also checked that no other line named a dropped key.
  - Only then did it write.

  The diff is 350 deletions and no additions.
- **Kept (T-12-43).** In each folder:
  - 102 `onboarding_*` keys;
  - `consent_expires_in`, `consent_camera_failed` and `consent_allow_camera`;
  - `common_accessibility`, `common_cancel`, `consent_scan_fresh`, `consent_sent`, `consent_allow`, `settings_no_settings_page`, `consent_pair_failed`, `consent_scan`, `consent_overview`, `consent_camera_settings`, `consent_pair_again`, `consent_done` and `status_stopped`.

  Every file is well-formed XML.

## Task Commits

1. **Task 1: Move the TS-CONSENT pins to the Allow fact, then delete the dead copy:** `d54b69a` (refactor)
2. **Task 2: Delete the 25 dead keys from all 14 languages:** `42a4f19` (chore)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt`: the read members only, under three section comments.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellCopy.kt`: the "Review pairing" status is gone.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt`: the per-app promise reads `OnboardingCopy.FACT_TAPS_TEXT`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`: four tests deleted, one trimmed, and the never-blocked pins read the Allow fact.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/LanguagesTest.kt`: the status list drops "Review pairing".
- `android/app/src/main/res/values*/strings.xml` (14 files): 25 lines each, deleted.

## Decisions Made

- **One member for the check and the screen.** Both TS-CONSENT pins read `OnboardingCopy.FACT_TAPS_TEXT`, the member `OnboardingAllow.kt` line 297 draws. A rewording of the fact meets the pins at once.
- **Review B IN-01's pin goes with the old line.** The old line said a default set to Off or Ask keeps every app that follows it. The owner's fact does not mention the default (D-05), so the plan drops that assertion. The promise is still pinned in two places:
  - `RulesCopy.DEFAULT_HINT` contains "Off or Ask" (RulesCopyTest line 188);
  - the README says "Off or Ask" (ConsentShellTest).
- **`agentLabel` and `pairFailed` stay properties.** See the deviation below.

## Deviations from Plan

### Plan wording, no code change

**1. An acceptance grep names two properties as functions**
- **Found during:** Task 1
- **Issue:** The criterion `grep -c 'fun expiresIn(\|val CAMERA_SETTINGS\|fun agentLabel(\|fun pairFailed(' ConsentCopy.kt` asks for at least 4.
  - `agentLabel` is `const val agentLabel` and `pairFailed` is `val pairFailed: String get()`, both before and after this plan, so that grep prints 2.
  - Making them functions would change eight call sites in main and tests for no reason. `HandsetState` also uses `agentLabel` as a constant default.
- **Resolution:** Both are kept as they were, as the plan's Keep list says. The same check written with `val agentLabel` and `val pairFailed` prints 4.
- **Files modified:** none for this.

### Additions within scope

- **The non-vacuity check.** After the Task 1 commit, the English `onboarding_fact_taps_text` was set for one run to "In every app but authenticator apps, which start Off.". Exactly two tests failed, each at its own moved line:
  - `RulesCopyTest.theConsentFactsDescribePerAppAccess`, at line 204 (Safeguard);
  - `ConsentShellTest.noPagePromisesMoreThanTheRulesDo`, at line 140 (start Off).

  The 20 other tests in the two classes passed. The file was restored with `git checkout --` before Task 2, and none of this was committed.
- **The APK check.** After Task 2, `packageDebug` ran again. The APK's `resources.arsc` no longer contains "Review pairing" or "Allowed packages", and still contains "Allow camera".

---

**Total deviations:** none in the code. One acceptance grep in the plan was miswritten, and it is noted above.
**Impact on plan:** None. Every planned deletion and pin move landed as written.

## Issues Encountered

- **The first count printed zeros.** The first per-folder count of the 25 keys printed 0 for every folder. zsh does not split an unquoted variable into words. The count ran again under `bash -c` and found each key once, on one line, in every folder.

## Verification

- **Task 1.** `./gradlew :app:testDebugUnitTest :app:assembleDebug` was green: 146 suites and 1664 tests, with 1 skipped, 0 failures and 0 errors.
  - That is 4 fewer than 12-08's 1668: the four ConsentShellTest tests deleted.
  - ConsentShellTest went from 12 tests to 8.
- **Task 2.** The plan's guarded command was green: `./gradlew :app:testDebugUnitTest :app:assembleDebug && node check-forbidden.mjs && node ../scripts/check-repo-boundary.mjs`.
  - 146 suites and 1664 tests: 1 skipped, 0 failures, 0 errors. The skip is the existing `LanInteropTest` case.
  - LanguagesTest 14/14, ConsentShellTest 8/8, RulesCopyTest 14/14, PairCopyTest 1/1 and OnboardingCopyTest 4/4, all from the fresh run at 18:43Z.
  - `check-forbidden.mjs`: clean, 12 needles. `check-repo-boundary.mjs`: exit 0.
- **Task 1 acceptance greps:**
  - the deleted `ConsentCopy.` members over android/app/src: 0;
  - `status_review` in ShellCopy.kt: 0;
  - `OnboardingCopy.FACT_TAPS_TEXT`: 3 in RulesCopyTest.kt and 2 in ConsentShellTest.kt;
  - the kept-members grep: 2 as written, 4 with `val` for the two properties (see the deviation).
- **Task 2 acceptance greps, in each of the 14 folders:**
  - the dead-key pattern: 0;
  - `name="onboarding_`: 102;
  - the three kept consent keys: 3.
- **Plan verification.** No file under android/app/src names `status_review` or any of the 24 deleted `consent_*` keys: 0 matches.
- **Devices.** The app was not installed or run on a device or emulator. This plan needs none, and that check is 12-10's.

## Known Stubs

None. This plan only deleted members, keys and tests. Every kept member has a reader in main.

## Threat Flags

None new. The plan removed surface and added none. Its mitigations are in place:
- **T-12-40.** The TS-CONSENT pins read the Allow fact in the same commit that deletes `allowedPackages`, so the promise is never unpinned. The non-vacuity run shows each moved pin fails on its own line.
- **T-12-41.** All 25 keys left all 14 folders in one commit. LanguagesTest's equal-key-set test passes, and the per-folder grep prints 0.
- **T-12-43.** The deletion matched whole lines by exact key name, and had to find all 25 keys in every folder before writing. The 102 onboarding keys and the kept keys are counted in every folder, and assembleDebug resolves every `R.string`.

## For 12-10 (records and the device check)

- **TS-CONSENT.** Record the change of wording.
  - The per-app promise now reads "In every app but authenticator apps. Change that in Safeguard." (`onboarding_fact_taps_text`).
  - The old allowed-packages line, with its "Apps set to Auto under Safeguard" and "or the default, to Off or Ask", is deleted in all 14 languages.
  - The default's Off or Ask is still said in Safeguard's default hint and in the README.
- **Nothing on screen changed.** The deleted words had no reader after 12-08. The Overview, the Stopped screen, the onboarding's Pair and Allow steps, and the card scan use the kept words as before.

## Next Phase Readiness

- **12-10** can record TS-CONSENT's new wording and run the device and design check. ConsentCopy, ShellCopy and the 14 strings files hold no dead copy from the old pairing path.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: all 19 modified files: ConsentCopy.kt, ShellCopy.kt, ConsentShellTest.kt, RulesCopyTest.kt, LanguagesTest.kt and the 14 strings.xml files.
- FOUND: commits d54b69a and 42a4f19.
- No Co-Authored-By trailer in this plan's commits. STATE.md and ROADMAP.md are unchanged by this plan.
