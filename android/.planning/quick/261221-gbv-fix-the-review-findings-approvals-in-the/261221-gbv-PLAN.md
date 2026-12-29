---
quick_id: 261221-gbv
mode: quick
type: execute
files_modified:
  - android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityCatalog.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ApprovalCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/Languages.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/res/values*/strings.xml
  - android/DEVICE-GAP.md
must_haves:
  truths:
    - "The approval of a capability is in the app's language, around the agent's own text, which is shown as it is."
    - "What the agent reads of a capability stays in English."
    - "Only the supervisor's own question is the approval sheet's title."
    - "The Save bar goes away after any language choice is saved."
---

# Quick Task 261221-gbv: the three findings of the branch review

The owner asked for a review of the branch on 2026-12-21, then for its three findings to be fixed. All three came in with the 14 languages (`dc7c082`).

## Task 1: approvals in the app's language

`CapabilityCatalog.resolve` wrote what the owner approves in English. `ApprovalCopy.opens` and `ApprovalCopy.reply` write it now, from 19 new strings in all 14 files, as `ApprovalCopy.cardAlso` does for a card fill.

## Task 2: the sheet's title

`ApprovalCopy.title` took any details that end in "?" for the question. A capability's details end with the agent's own text. Only a sentence the supervisor wrote may be the title.

## Task 3: the Save bar

`savedSettings()` read the saved language again only when the configuration changed. Android 13 and later change nothing when the app is already in the language chosen, as on a phone in pt-BR. `Languages.choices` counts the choices, and the settings follow it too.

**Done when:** a test holds each of the three and fails without its fix; the unit tests, lint, the build and both repo checks pass; the two phone checks are in `android/DEVICE-GAP.md`.
