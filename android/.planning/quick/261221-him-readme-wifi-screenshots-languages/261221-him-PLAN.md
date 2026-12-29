---
quick_id: 261221-him
mode: quick
type: execute
files_modified:
  - README.md
  - README.{es,de,fr,pt-BR,id,vi,ru,he,ar,ja,ko,zh-CN,zh-TW}.md
  - docs/android-distribution.md
  - docs/phone-capabilities.md
  - docs/assets/screenshots/*.webp
  - docs/assets/readme-screens*.webp
  - scripts/build-readme-screens.mjs
  - scripts/check-readme.mjs
must_haves:
  truths:
    - "The README says that pairing and using FSB over Wi-Fi needs neither USB debugging nor wireless debugging."
    - "The README follows the order of FSB's own, with a rotating image of the real app."
    - "The README is in the app's 14 languages, with the same links, commands, images and chart in each."
    - "Nothing the old README said is lost: the detail moved to docs/."
---

# Quick Task 261221-him: a README like FSB's

On 2026-12-21 the owner asked whether a phone needs USB or wireless debugging to pair, then asked for the answer in the README, and for the README to look like the parent repository's with the app's screenshots in it. They approved the plan and chose a rotating image with three phones a frame, all 14 languages now, and a commit pushed to pull request 1.

## Task 1: the screenshots

Nine screens, light and dark, from the app on the emulator with made-up data. `scripts/build-readme-screens.mjs` turns them into one rotating image per theme and a still for reduced motion.

## Task 2: the English page

FSB's order: what it is for, connect your agent with `npx`, put FSB on the phone, a first task, architecture, safety, telemetry, status, guides. "Put FSB on your phone" opens with the debugging question and a table. The long rules, vault and settings text moves to `docs/phone-capabilities.md`, and `docs/android-distribution.md` gains "Install without USB debugging".

## Task 3: the 13 translations

Button names come from the app's own strings, general wording from FSB's translated READMEs. Hebrew and Arabic run right to left.

## Task 4: the check

`scripts/check-readme.mjs` holds the 14 files to the same anchors, links, commands, images and chart, and fails on an emoji or a missing target.

**Done when:** both repository checks and the unit tests pass, the pages have been looked at in light and dark and on GitHub, and the branch is pushed.
