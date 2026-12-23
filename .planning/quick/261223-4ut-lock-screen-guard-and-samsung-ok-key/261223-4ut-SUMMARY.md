---
quick_id: 261223-4ut
status: complete
date: 2026-12-23
commits:
  - 967016c
  - 1dbed2a
---

# Quick Task 261223-4ut: the guard on the lock screen, and One UI's OK key

Two findings of the branch review, both fixed. Nothing was pushed, and nothing was installed on the owner's S24.

## What changed

- **The injection guard never runs with the keyguard up** (`bridge/BridgeClient.kt`, wired in `PhoneAccessibilityService.kt`).
  261223-30e had prevented it with waking off only. With waking on, `list_tabs`, triggers, memory, vault lists and a task's
  end still had the lock screen read, and one notification could stop the agent and remove the pairing. The paths that read
  the screen keep their own checks.
- **One UI's OK key is known by its id**, `key_enter_text` (`session/KeyguardAutoUnlock.kt`). Until now only the English
  text "OK" found it. The two key matchers moved out of the private `Keypad` class so that tests call them.

The review also suspected the clear key. The S24's dump of 2026-12-21 shows its id is `delete_button`, which was accepted
already, so nothing changed there.

## Checks

- Both new behaviour tests failed on the code before the fixes and pass after them. 1876 unit tests, no failure, 1 skipped.
- Android lint, the forbidden scan, the repo boundary and the README check pass.
- An Android 15 emulator, before and after: see `android/DEVICE-GAP.md`.

## Not checked

- The OK key on a Samsung phone in another language. The emulator's key has stock Android's id.

## Left out

- A phone locked in the middle of a running action: the snapshot after that action can still read the lock screen.
