---
phase: 13-settings
plan: 01
subsystem: phone-app
tags: [kotlin, strings, i18n, rtl, settings, junit4]

# Dependency graph
requires:
  - phase: 11-redesign
    provides: "shell/Words.kt (words, wordsFor, leftToRight, Words.with, Words.rightToLeft), shell/SettingsCopy.kt (address, transport and the existing members), LanguagesTest and TestWords/StringsFile"
provides:
  - "26 new keys in one block right after the settings_days plural in all 14 strings.xml files"
  - "SettingsCopy: PRIVACY_DATA, DEVELOPER, LEGAL_TITLE, ON, BACK, CLOSE_MENU, ALL_LANGUAGES, NEARBY_TERMINAL, ROUND_TRIP, THIS_PHONE, NO_ANSWER, NO_TERMINAL, RECORDINGS, KILL, APPROVALS, LOCKED_PHONE, CALLS, OPEN_ACCESSIBILITY, SEARCH_MODELS, NO_MATCHING_MODELS, SHARING, ON_THIS_PHONE, LICENCE_UNREADABLE"
  - "SettingsCopy functions: ms(ms: Long), linkOver(dial: String?), joined(parts: List<String>), pxWide(px: Int, more: Boolean = false)"
  - "SettingsWordsTest: the English, the formatters, right-to-left isolation and the block's place in all 14 files"
affects: [13-07, 13-08, 13-09, 13-10, 13-11, 13-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A new word lands in one contiguous block per strings.xml at a fixed anchor (after settings_days), and a test pins the block's place so a parallel branch's deletions merge cleanly"
    - "A copy function that puts an address inside translated words isolates it with leftToRight(), as VaultCopy.lastFour does, so the line is right in TalkBack and in plain text"

key-files:
  created:
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWordsTest.kt
  modified:
    - android/app/src/main/res/values/strings.xml
    - android/app/src/main/res/values-ar/strings.xml
    - android/app/src/main/res/values-de/strings.xml
    - android/app/src/main/res/values-es/strings.xml
    - android/app/src/main/res/values-fr/strings.xml
    - android/app/src/main/res/values-in/strings.xml
    - android/app/src/main/res/values-iw/strings.xml
    - android/app/src/main/res/values-ja/strings.xml
    - android/app/src/main/res/values-ko/strings.xml
    - android/app/src/main/res/values-pt-rBR/strings.xml
    - android/app/src/main/res/values-ru/strings.xml
    - android/app/src/main/res/values-vi/strings.xml
    - android/app/src/main/res/values-zh-rCN/strings.xml
    - android/app/src/main/res/values-zh-rTW/strings.xml
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt

key-decisions:
  - "linkOver(dial) is one function, not a linkOverParts pair: it wraps the address in leftToRight() itself, so the line reads right in Hebrew and Arabic as TalkBack and plain text; 13-07 styles the address in mono by finding leftToRight(address(dial)) in the line"
  - "ms(ms) holds the value to 0..Int.MAX_VALUE before toInt(), so neither a negative nor an oversized round trip wraps"
  - "Hebrew isolates settings_ms, settings_px_wide and settings_px_wide_more with U+2066/U+2069 around the figure and its Latin unit, as size_mb does; Arabic writes its own unit words (بكسل, مللي ثانية) without isolates, as its size_mb and settings_screenshot_hint do"
  - "settings_link_over is %1$s · %2$s in all 14 files, and SettingsWordsTest pins it, since the card builds its second line in that order"
  - "Units follow each file's own habit: ja and zh write ミリ秒 and 毫秒 as they write 秒, ru мс, in md, ko writes 24ms and 720px with no space as its file does"

patterns-established:
  - "SettingsWordsTest.theNewKeysAreOneBlockAfterTheDaysPlural: the 26 keys on consecutive lines after the settings_days plural's </plurals>, one blank line after, each key once, in all 14 files"
  - "A test switches language with a private nested WordSource over StringsFile.read(folder), so it does not clash with LanguagesTest's file-private FileWords"

requirements-completed: []

# Metrics
duration: 7min
completed: 2026-12-22
---

# Phase 13 Plan 01: The Settings redesign's new words Summary

**I added 26 new Settings keys in all 14 languages as one block after `settings_days` in each file. `SettingsCopy` reads each of them, through getters or through `ms`, `linkOver`, `joined` and `pxWide`. In Hebrew and Arabic the address in `linkOver` stays left to right. `SettingsWordsTest` pins the English text, the formatters and where the block sits.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-22T20:39:36Z
- **Completed:** 2026-12-22T20:46:15Z
- **Tasks:** 2
- **Files modified:** 16 (15 modified, 1 created)

## Accomplishments
- Each of the 14 `strings.xml` files has the 26 keys of 13-UI-SPEC.md "New keys (26)", in that order. The block starts on the line after the `settings_days` plural's `</plurals>`, and one blank line still comes before `help_title`. With this block in place, no plan touches the 14 files again until the cleanup in 13-13.
- `SettingsCopy` has 22 new getters, plus `NEARBY_TERMINAL` on the existing `common_nearby_terminal` key. It also has four formatters: `ms`, `linkOver`, `joined` and `pxWide`. Each new member sits beside the existing members it relates to. No existing member was moved, renamed or removed.
- `SettingsWordsTest` has five tests:
  - the design's English for the 22 plain words;
  - the formatters, including both transports and the clamping;
  - Hebrew and Arabic isolation;
  - the block's position in all 14 files;
  - a check that the 6 keys 13-13 retires still exist.
- The whole unit suite passes: 1679 tests, 0 failures, and the 1 test that is skipped on purpose (LanguagesTest 14/14, SettingsCopyTest 16/16, SettingsWordsTest 5/5).

## Task Commits

1. **Task 1: The 26 new keys in all 14 strings.xml files, and SettingsCopy members for them** - `edff2a1` (feat)
2. **Task 2: SettingsWordsTest pins the new words** - `0ec46a6` (test)

## Files Created/Modified
- `android/app/src/main/res/values/strings.xml` and the 13 translated `values-*/strings.xml`: the 26-key block after `settings_days`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt`: the getters and formatters for the new keys.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWordsTest.kt`: new test class.

## Decisions Made
- **`linkOver` instead of `linkOverParts`:** the plan left this choice open. `linkOver(dial)` returns the whole line, and in Hebrew or Arabic it wraps the address in `leftToRight()`, the same isolation `VaultCopy.lastFour` uses. One string then reads correctly for TalkBack (UD-3's joined label) and as plain text. To set the address in mono, 13-07's card finds `leftToRight(address(dial))` inside the line and styles that range. It does not have to hard-code the ` · ` separator.
- **`ms` clamps at both ends:** the plan asked for a clamp at `Int.MAX_VALUE`. I also clamp at 0, so an odd negative value can never show as a negative round trip.
- **Translations:** the wording was left to me (CONTEXT "Claude's Discretion"). Each file keeps its own voice and terms:
  - Kill reuses `overview_kill`'s word.
  - Back and On reuse the onboarding's words.
  - "This phone" reuses `onboarding_this_phone`.
  - "Calls" is the word each file already uses in `settings_price_as_hint`.
  - The "model" and "search" words match `vault_search_apps` and `settings_each_agent_default`.

## Deviations from Plan

**One small extension to the plan:** `ms(ms)` clamps to 0 at the bottom as well as to `Int.MAX_VALUE` at the top (see Decisions Made).

**One test beyond the four the plan named:** `theFiguresAndTheAddressKeepTheirOrderRightToLeft`. The plan's must-haves list "Hebrew isolation" among what the test covers. This test:
- checks that the three Hebrew figure-and-unit strings carry U+2066/U+2069;
- checks `linkOver` and `ms` read in Hebrew and Arabic;
- pins `settings_link_over` as `%1$s · %2$s` in every language, as the plan's action requires.

Everything else was done exactly as written.

## Issues Encountered
None. Both verify commands passed the first time.

## Known Stubs
None. The new members are words and formatters only. Plans 13-07 to 13-11 show them on screen.

## Next Phase Readiness
- Plans 13-07 to 13-11 can use every new word through `SettingsCopy` without touching a strings file.
- 13-13 deletes the 13 retired keys. When it does, it must also remove `SettingsWordsTest.theRetiredKeysStillExistUntilTheCleanup`, as the test's comment says.

## Self-Check: PASSED
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWordsTest.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt (contains settings_link_over)
- FOUND: android/app/src/main/res/values/strings.xml (contains settings_licence_unreadable)
- FOUND: commit edff2a1
- FOUND: commit 0ec46a6

---
*Phase: 13-settings*
*Completed: 2026-12-22*
