---
phase: 11-redesign
plan: 11
subsystem: phone-app
one_liner: the app in 14 languages, with its own Language setting and right-to-left layouts
completed: 2026-12-21
---

# Plan 11-11 summary

## Built

- All words the app shows are in `res/values/strings.xml` (713 strings, 14 plurals) and in 13 more languages: Spanish, German, French, Brazilian Portuguese, Indonesian, Vietnamese, Russian, Hebrew, Arabic, Japanese, Korean, Simplified and Traditional Chinese. 230 texts reuse FSB's own extension translations where the English matches; the rest were written here and no native speaker has checked them.
- Settings has a Language row and dialog. From Android 13 the system keeps the choice and lists the app in its own App languages; Android 11 and 12 keep it in the app's own preferences.
- Dates, months, numbers and sizes follow the chosen language. A phone in a language the app lacks shows English.
- Hebrew and Arabic mirror. The wordmark, PIN boxes, player controls, the graph's time line, card numbers, passwords, addresses and licence texts keep their left-to-right order.
- Rows with a label and a value share their width fairly, paired buttons are equally high and centred, and choice chips wrap to a second line, so long words are never cut to single letters.
- The agent's answers, audit codes, recordings and the debug log stay in English. App names are read in the phone's own language in one place (`act/AppNames.kt`), so the agent and the screens name an app as the home screen does, whatever language FSB is set to.

## Changed on the way

- "..., so nothing was saved" became two sentences, so languages can order them freely.
- The card approval names its fields in words ("security code" instead of "cvv").
- The player shows a step's description in the app's language; the recording itself keeps English.

## Checked

- 1,528 unit tests, lint without errors, debug and release builds, forbidden scan clean. `LanguagesTest` holds every language to the English list: same strings, plural forms and placeholders, no emoji.
- Emulator, 384 x 832 dp: Overview in all 14 languages; every tab, Help, the player, the vault's forms, the pairing page, the approval sheet and the notification in Arabic or Hebrew; Settings, Safeguard and Vault in the longest languages; dark mode in Hebrew; Android's App language page.

## Not checked

- The language choice on Android 11 and 12 (only the Android 15 image is installed here).
- The translations, by native speakers.
