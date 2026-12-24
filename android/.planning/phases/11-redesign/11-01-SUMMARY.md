---
phase: 11-redesign
plan: 01
subsystem: phone-app
one_liner: The design is vendored, words can come from string resources, the shared pieces exist, and the test lock, Auto-Login and test PIN are gone.
completed: 2026-12-21
---

# Plan 11-01 summary

- `design/fsb/phone/` holds the design's HTML, notes and screen list. `PROVENANCE.md` names its source and the icons taken from it.
- `shell/Words.kt` looks a string up by its resource id. Unit tests read the same `strings.xml` through `TestWords`. The screens keep their words in the `*Copy.kt` objects; they move to resources in plan 11-11, in one pass.
- `ProductUi.kt` has the link row, the message bar with an action, the version line and a hero whose accent words sit between asterisks.
- `TestLockActivity`, `TestLockPin`, `TestLockScreen`, `AutoLogin` and `TestPinRow` are gone. `Retired.kt` deletes what they stored, once per app start.
