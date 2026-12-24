---
quick_id: 261221-gbv
status: complete
date: 2026-12-21
commits:
  - 00930bd
---

# Quick Task 261221-gbv: the three findings of the branch review

## What changed

- **Approvals of a capability are in the app's language.** The sheet for `invoke_capability` was English in all 14: "Send a reply using ...", "Message:", "Open Wi-Fi settings". There are 19 new strings. A shortcut's own label, the search and the message are shown as they are, and the agent still reads capabilities in English.
- **The sheet asks its own question.** A reply or a search that ended in "?" became the title whole. The title is now "Confirm this action?" for every capability, with the full text under it.
- **The Save bar goes away after a language is saved.** It stayed up on Android 13 and later when the app was already in the language chosen: a phone in pt-BR with "Português (Brasil)" chosen, or that choice taken back to "Same as phone".

## Not checked

- Nothing was run on a phone or an emulator. The two checks are in `android/DEVICE-GAP.md`, Phase 11, 16 and 17.
- No native speaker has checked the 19 strings in the 13 translations.
- The Save bar's cause was read in Android 14's source, not seen on a phone.

## Checks

1,532 tests, none failed, 1 skipped as before. Lint, the debug build, `android/check-forbidden.mjs` and `scripts/check-repo-boundary.mjs` pass. Five deliberate breaks, in two runs, each failed their test.
