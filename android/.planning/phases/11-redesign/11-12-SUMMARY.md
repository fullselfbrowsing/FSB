---
phase: 11-redesign
plan: 12
subsystem: phone-app
one_liner: the review with its fixes, the largest text size, and every record brought up to date
completed: 2026-12-21
---

# Plan 11-12 summary

## Review

The whole diff of the phase was read: the vault and unlocking first, then the service, recording and export, then the screens. Fixed on the way:

- Saving a session: a save cancelled at the wrong moment could write "Saving" after Cancel and block the next one. Each save may now speak only while it is the current one.
- Saving a session: a failed encoder start left the video writer open.
- Safeguard's notifications button could close the app on a phone without that settings page. It now says so, as Settings does.
- The licence list still called Font Awesome "the vault icon", and its Loading line was English in every language.
- Comments that still called unlocking debug-only.

At the largest text size the tab names were cut off, the wordmark's S outgrew its B, and the link rows ran together. All three are fixed. Nothing changes at the usual size.

## Records

README, `docs/phone-capabilities.md`, `CLAUDE.md`, `PROJECT.md`, `android/DEVICE-GAP.md` (its Phase 11 section lists what a phone still has to show), the licence list and `STATE.md`.

## Checked

- 1,529 unit tests, lint without errors, debug and release builds, forbidden scan clean.
- Emulator: three saves cancelled at different moments left no file, and the next save finished. A session swiped away in Arabic. Delete all recordings and Price as. The Vault's set up, locked, wrong PIN and unlocked states and the lock screen PIN dialogs in light.
- Emulator, unlocking with a wrong saved PIN: one try, the call answered after 20 seconds, the switch off with its reason, the same PIN questioned, and with the right PIN the call ran 4.5 seconds after it was sent and the phone locked again at the task's end.

## Not checked

Everything in DEVICE-GAP's Phase 11 list. Nothing was installed on the S24.
