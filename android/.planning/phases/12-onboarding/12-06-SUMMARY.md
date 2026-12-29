---
phase: 12-onboarding
plan: 06
subsystem: phone-app
tags: [kotlin, android-resources, i18n, onboarding, junit4]

# Dependency graph
requires:
  - phase: 11-redesign
    provides: Words.words(), TestWords and StringsFile, LanguagesTest's rules, ConsentCopy (ALLOW, SCAN_FRESH, CAMERA_FAILED, ALLOW_CAMERA, SENT, expiresIn), SettingsCopy.NO_SETTINGS_PAGE and openPage()
provides:
  - 102 onboarding_* keys in all 14 strings.xml, after consent_stopped_because, in the UI-SPEC table order
  - The UI-SPEC's 101 keys with the design's exact English, and onboarding_fsb_named ("FSB, %1$s") right after onboarding_dont_pair
  - OnboardingCopy, one member per key, with name(index), railNow/railGo/railBack/railShut, nudge(index), blockedHow(more), scanned(link), lostFirewall(node), fsbNamed(label), version(name)
  - OnboardingCopy's constants FSB, FULL_NAME, USB and NODE, and the six ConsentCopy words the onboarding reuses
  - The product-name pin and the Wi-Fi pin over the onboarding keys of all 14 folders
affects: [12-02, 12-03, 12-04, 12-05, 12-07, 12-08, 12-09]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A Copy object whose reused words are getters onto the owning Copy object, so a language chosen in Settings is followed"
    - "A pin over one key prefix across the 14 folders (StringsFile.read), instead of widening LanguagesTest's global names"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCopy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCopyTest.kt
  modified:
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
  - "OnboardingCopy's reused words are getters (get() = ConsentCopy.ALLOW), not initializers, so they follow a language change"
  - "settings_no_settings_page gets no OnboardingCopy member, as the plan's interfaces say: openPage() already shows SettingsCopy.NO_SETTINGS_PAGE by default. The test pins its English"
  - "name(index) refuses an index outside 0..4 with IllegalArgumentException; nudge(index) gives an empty string for any step but 1 to 3, as the plan says"
  - "New translated strings use the typographic apostrophe and each language's own quotation marks, never a raw ', even where older strings in the same file use \\' (French, Korean)"

patterns-established:
  - "Onboarding words: every later onboarding plan reads its words through OnboardingCopy, never R.string directly"
  - "Product names in onboarding strings are pinned per key across all 14 folders by OnboardingCopyTest, not by LanguagesTest"

requirements-completed: []

# Metrics
duration: 20min
completed: 2026-12-22
---

# Phase 12 Plan 06: The onboarding's words in 14 languages Summary

**All 102 onboarding strings are now in English and 13 more languages: the UI-SPEC's 101 in the design's exact English, plus `onboarding_fsb_named`. Every word is read through `OnboardingCopy`, and tests pin the English, the product names and "Wi-Fi" in all 14 folders.**

## Performance

- **Duration:** about 20 min
- **Started:** about 2026-12-22T14:23Z, right after 12-01's last commit at 14:22:20Z. The start was not recorded to the second.
- **Completed:** 2026-12-22T14:46Z
- **Tasks:** 2 of 2
- **Files modified:** 16 (2 created, 14 modified)

## Accomplishments

- **Shared, Welcome and Access (44 keys, Task 1).**
  - Each of the 14 strings.xml has one block right after `consent_stopped_because`, in the UI-SPEC table order.
  - The English is the design's own, with `’`: `The future of *autonomous* browsing.`, `Open *App info*, tap %1$s and choose Allow restricted settings.` and `%1$s, step %2$d of %3$d`.
- **Pair, Allow and Done (58 keys, Task 2).**
  - These keys continue the same block. `onboarding_fsb_named` (`FSB, %1$s`) sits right after `onboarding_dont_pair`.
  - The pair phrase is `“Pair my phone’s FSB”`, with U+201C and U+201D.
- **The 13 translations** follow the UI-SPEC's translation rules:
  - **Product names** are kept as written: Claude Code, Codex, Cursor, FSB, USB, Wi-Fi and Android.
  - **"Wi-Fi"** stays "Wi-Fi", German included.
  - **Android's own words** use Android's wording in each language: the confirmation's "Allow", "App info", "Allow restricted settings", "More options", and the breadcrumb's "Settings" and "Accessibility".
  - **The app's own terms** are worded as the app already words them: Safeguard as `shell_tab_safeguard`, Kill as `overview_kill`, Overview as `consent_overview`, Pair as `overview_pair` and Settings as `shell_tab_settings`.
  - **Format arguments and `*`** are the same in every folder.
- **`OnboardingCopy`** has:
  - a getter for every key, read through `words(R.string.onboarding_*)`;
  - the functions the plan's contract names;
  - the constants `FSB`, `FULL_NAME`, `USB` and `NODE`;
  - the six reused ConsentCopy words, read through getters.
- **`OnboardingCopyTest` (194 lines, 4 tests):**
  - `sharedWelcomeAndAccessWordsAreTheDesigns` and `pairAllowAndDoneWordsAreTheDesigns` check every member's English exactly, including the plan's examples.
  - `onboardingKeysKeepProductNamesInEveryLanguage` checks the 21 English keys that hold a name. 12 say FSB, 4 USB and 5 Wi-Fi, with one saying both USB and Wi-Fi, and 1 names the agents. Each of these keys must keep its names in all 14 folders.
  - `wifiIsWifiInEveryLanguage` checks that `onboarding_wifi` is exactly "Wi-Fi" in all 14 folders and that no `onboarding_*` text says "WLAN".

## Task Commits

1. **Task 1: Shared, Welcome and Access words (44 keys) in all 14 languages**: `1ac8a16` (feat)
2. **Task 2: Pair, Allow and Done words (58 keys, the Flow row's spoken name included) in all 14 languages, and the product-name pin**: `99a7971` (feat)

**Plan metadata:** recorded by the commit that adds this SUMMARY (docs). STATE.md and ROADMAP.md are left to the orchestrator.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCopy.kt`: every onboarding word, the four constants, and the six reused ConsentCopy words.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCopyTest.kt`: the four tests above.
- `android/app/src/main/res/values*/strings.xml` (14 files): 102 `onboarding_*` keys each. Each file gains a blank line and 102 lines, after `consent_stopped_because` and before `overview_pair`.

## Translation choices

**Quotation marks.** Each language uses its own:
- Spanish: «» for the pair phrase.
- German: „“.
- French: « » with U+00A0 inside, and U+00A0 before `?`, as the file already does.
- Portuguese, Indonesian, Vietnamese and Korean: “”.
- Russian: «».
- Hebrew: `\"`, as the Hebrew file does.
- Arabic: `\"` around Android's words, as the file does, and «» for the spoken pair phrase.
- Japanese and Traditional Chinese: 「」.
- Simplified Chinese: “”.

Korean puts Android's and the app's names in ‘’ (U+2018 and U+2019). The file's older strings use `\'`, but this plan's rules rule out `'`.

**Android's wording.** These are AOSP's names; Samsung One UI names some pages differently.

| Word | Examples |
|------|----------|
| Allow | de "Zulassen", fr "Autoriser", ru "Разрешить", iw "אישור", ar "سماح", ja "許可" |
| More options | es "Más opciones", de "Weitere Optionen", ru "Другие параметры", ko "옵션 더보기", zh-CN "更多选项" |
| Accessibility | de "Bedienungshilfen", ru "Специальные возможности", ja "ユーザー補助", zh-CN "无障碍". This is the page's own name, not `common_accessibility`'s "Accessibility settings" wording. |

App info and Allow restricted settings are worded as each folder's `consent_restricted_settings` already words them.

**Eyebrows.** They keep the "X / Y" form, in title case where the language has letter case, as the UI-SPEC rules. Examples: "Este Teléfono / Accesibilidad", "Ce Téléphone / Accessibilité" and "Код Отсканирован / %1$s".

**Status words.** Russian "Paired" and "Not paired" are "Сопряжено" and "Не сопряжено". These follow `status_not_paired` and `overview_paired_but_off`, while the verb Pair stays "Связать", as `overview_pair` has it.

**`onboarding_fsb_named`.** Every language keeps "FSB" first and uses its own comma:
- Arabic: "FSB، %1$s";
- Japanese: "FSB、%1$s";
- Chinese: "FSB，%1$s";
- the others: "FSB, %1$s".

**Korean `blocked_how`.** It reads "*앱 정보*를 열고 %1$s에서 ‘제한된 설정 허용’을 선택하세요." The particle 에서 fits both the ellipsis icon on screen and "옵션 더보기" spoken by TalkBack. 을/를 would depend on what `%1$s` is.

**Gender-neutral wording.**
- Spanish and French "when you're ready" became "cuando quieras" and "quand vous le souhaitez".
- "Not reached yet" agrees with the word "step" ("paso aún no alcanzado", "étape pas encore atteinte"), not with the step's name.

## Decisions Made

- **Reused words are getters.** `ALLOW_PAIRING`, `SCAN_FRESH`, `CAMERA_FAILED`, `ALLOW_CAMERA` and `SENT` are `get() = ConsentCopy.X`, and `expiresIn(seconds)` calls `ConsentCopy.expiresIn`. See the deviation below.
- **`settings_no_settings_page` gets no member.** The plan's interfaces say `openPage()` already shows it through its default, `SettingsCopy.NO_SETTINGS_PAGE`. `pairAllowAndDoneWordsAreTheDesigns` asserts its English, so all seven reused keys are pinned.
- **`name(index)` refuses an index outside 0..4.** The plan names only 0 to 4. A step's index comes from the flow, so anything else is a programming error, and an exception makes it visible. A blank TalkBack name would hide it. `nudge(index)` gives `""` for any step but 1 to 3, as the plan says.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug avoided] The reused words are getters, not initializers**
- **Found during:** Task 2
- **Issue:** The plan writes the reused members as `ALLOW_PAIRING = ConsentCopy.ALLOW`. As a Kotlin `val` initializer, that reads the words once, when `OnboardingCopy` is first used. A language chosen later in Settings would then leave them in the old language, while every other onboarding word follows it.
- **Fix:** `val ALLOW_PAIRING: String get() = ConsentCopy.ALLOW`, and the same for the other four. `expiresIn` is a function. The names and the English are as planned.
- **Files modified:** OnboardingCopy.kt
- **Committed in:** 99a7971

### Additions beyond the listed assertions (no behaviour change)

- `name(5)` throws.
- `nudge` gives "" for -1, 0, 4 and 5.
- `blockedHow(MORE_OPTIONS)` is the spoken sentence.
- `scanned(USB)`, `fsbNamed(OVER_USB)` and `expiresIn(60) == "Code expires in 1:00"` are checked.
- `lostFirewall(NODE)` equals `lostFirewall("node")`.
- `SettingsCopy.NO_SETTINGS_PAGE`'s English is checked.
- The product-name pin also checks that the English has 102 `onboarding_*` keys, and 21 of them with a name.

---

**Total deviations:** 1 auto-fixed (Rule 1)
**Impact on plan:** The member names, keys and English are as planned. Only the reused words' binding changed, so they follow a language change.

## Issues Encountered

- **A miscount, caught before the first run.** I first wrote 25 as the number of English keys that hold a name. Counting them from values/strings.xml gave 21, and I fixed the test before it ran.
- **The pins catch a change (non-vacuity check).** I changed German `onboarding_over_wifi` from "über Wi-Fi" to "über WLAN" and ran OnboardingCopyTest. `onboardingKeysKeepProductNamesInEveryLanguage` and `wifiIsWifiInEveryLanguage` both failed. I restored the file from a copy, `cmp` showed it identical, and `git status` was clean. The re-run passed 4 of 4.

## Flags for the owner (not changed here)

- **German "WLAN".** German says "Wi-Fi" in the onboarding and "WLAN" elsewhere (`settings_wifi`, `consent_pair_failed`). The UI-SPEC already flags this. Only the onboarding keys are pinned.
- **Title-case eyebrows.** They read unusually in Spanish, French, Portuguese, Russian and Vietnamese, where headings are not title case. They follow the UI-SPEC rule.
- **Mixed punctuation in a file.**
  - French and Korean strings now mix two styles: the new strings use `’` and ‘’, the older ones `\'`.
  - The Arabic pair phrase uses «», while the rest of the Arabic file quotes with `"`.
- **AOSP wording versus Samsung.** The breadcrumb's "Settings" and "Accessibility", and the confirmation's "Allow", follow AOSP's wording. Samsung One UI names some of these differently in some languages, for example German "Eingabehilfe" for Accessibility. A check on a Samsung in each language is logged and left, per CLAUDE.md's device-check rule.

## Known Stubs

None. `OnboardingCopy.nudge()` returns "" for Welcome and Done because those steps have no nudge, as the plan specifies. No screen reads these words yet. 12-02 to 12-05 and 12-07 draw with them.

## Verification

- **Task verifies.** Task 1 ran `./gradlew :app:testDebugUnitTest --tests '...OnboardingCopyTest' --tests '...LanguagesTest'`. Task 2 ran the same tests plus `:app:assembleDebug`. Both passed, each behind the toplevel guard. OnboardingCopyTest passed 1 of 1 after Task 1 and 4 of 4 after Task 2; LanguagesTest passed 14 of 14 both times.
- **The plan's verification.** `./gradlew :app:testDebugUnitTest :app:assembleDebug` built successfully.
  - 141 suites and 1604 tests ran, with 0 failures and 0 errors.
  - One test was skipped: `LanInteropTest`'s real-listener test, which was skipped before this plan.
- `node android/check-forbidden.mjs` printed "forbidden scan clean (12 needles)".
- `node scripts/check-repo-boundary.mjs` exited 0.
- **Acceptance greps:**
  - `grep -c 'name="onboarding_'` prints 102 in each of the 14 folders. It printed 44 in each after Task 1.
  - `grep -h 'name="onboarding_fsb_named"' ... | grep 'FSB' | grep -c '%1\$s'` prints 14.
  - `grep -h 'name="onboarding_wifi"' ... | grep -c '>Wi-Fi<'` prints 14.
  - German `onboarding_*` lines with "WLAN": 0.
  - `grep -c '"Wi-Fi"' LanguagesTest.kt` prints 0, as before. LanguagesTest.kt is untouched.
- **A lint over the inserted strings** found no doubled spaces, no padding and no unpaired quotation marks. Its 14 hits were all “…” pairs that a German-only rule misread, in non-German strings.

## Next Phase Readiness

- 12-02 to 12-05 and 12-07 can read every word through `OnboardingCopy`, and need no new strings for the UI-SPEC's copy.
- 12-07 has `fsbNamed(OVER_WIFI)` for the Flow row's core node.
- 12-09 deletes the dead keys of the old pages. This plan adds none of them and removes none.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCopy.kt
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCopyTest.kt
- FOUND: 1ac8a16 (Task 1)
- FOUND: 99a7971 (Task 2)
- STATE.md and ROADMAP.md: untouched by this plan
