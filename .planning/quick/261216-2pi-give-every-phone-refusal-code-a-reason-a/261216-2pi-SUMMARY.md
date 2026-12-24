---
quick_id: 261216-2pi
status: complete
date: 2026-12-16
commits:
  - f5d9ab2
  - 019ce9a
  - ea4c324
  - 3dc585d
  - a6a4502
  - b8ae8ea
device_check: pending
---

# Quick Task 261216-2pi: Give every phone refusal code a reason and a next step

## Why

The phone sends about 60 distinct failure codes. The vendored server words only three of them: `session_not_found`, `vault_unavailable` and the `vault_*` family. `resolveErrorKey` turns every other code into `action_rejected`, and the agent read:

> Page state: The current page state did not allow the requested tool call to complete. Refresh page state with read_page or get_dom_snapshot, then retry.

That happened on 2026-12-16 right after pairing, while the FSB app was in front. The phone had refused with `confirmation_pending`, and the agent was told to retry. The server prints `error` as Why and `recoveryHint` as Next action. The fix is therefore on the phone, and upstream `errors.ts` is unchanged (OS-DIFF).

## What changed

- **`act/ResultWords.kt`**
  - It is now one table, with a reason and a next step for every code the app sends: 58 entries, plus `refStale` through `StaleRef`.
  - Any other code gets GENERAL words, so no refusal reaches the agent without a reason.
  - Rules the words follow:
    - Each says why and what next, and nothing contains a phrase that `resolveErrorKey` would remap ("not found", "timeout", "no tab" and the rest).
    - Any call on a locked phone stops the agent, so every sentence that names a lock asks for the unlock before any other call.
    - The stop codes cover both outcomes: a stop that removed the pairing and turned the service off, and a stop flag alone.
    - For the `vault_*` codes the server prints its own next step, so their reason carries the phone's.
- **`bridge/BridgeClient.kt`**
  - **Words on every refusal.** `resultJson` adds `error` and `recoveryHint` to every refusal that has a code. A payload's own words are kept.
  - **The FSB app in front.** It still answers `confirmation_pending`, but with its own words ("The FSB app's own screen is open on the phone..."), since nothing was asked of the owner.
  - **Stops after the reply (review WR-03).** A refusal that stops the agent (`locked`, `pairing_lost`, `no_go`, `advanced_protection`) now runs its stop after the frame's reply is written. The stop shuts the socket, so the agent used to read a dropped connection and the generic retry text instead of the reason.
- **Other review fixes**
  - **A declined held action** (`PhoneAccessibilityService.kt`) answers `confirmation_denied`. This covers an action the owner declined or left until its sheet closed. It used to answer `confirmation_pending`, which read as "still waiting".
  - **`fail_task`** (`act/Perception.kt`, `PhoneAccessibilityService.kt`) names its tool, so the server reads `success: false` as the task's outcome and not as a refusal to retry.
  - **A capability decision that lets it through unasked** (`capability/CapabilityController.kt`) is refused as `confirmation_required`, instead of being sent as the code `allow`.

## Review

`261216-2pi-REVIEW.md` lists 4 critical findings, 8 warnings and 10 info items. Its Resolution table gives the outcome of each.

The critical findings were next steps that fail or do harm:
- `stop_trigger` does not free a trigger id.
- `stuck` advised another element, which the phone counts as a repeat.
- `key_unavailable` covered keys the screen did not take.
- `confirmation_target_changed` named a locked phone and then asked for `get_page_snapshot`, which unpairs a locked phone.

All of them are fixed. IN-10 is left for the owner. It is a pre-existing bug outside this task: an approved `open_tab` or `navigate` to a URL the phone classes as risky re-opens its own approval gate in `ActionExecutor.launch()`, so it never runs.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintRelease`:
  - 395 tests, 0 failures, 1 skipped.
  - The forbidden scan is clean.
  - Lint has 28 warnings, the 261216-10h baseline. The one in `BridgeClient.kt` (`scheduleAtFixedRate`) predates this task.
- `ResultWordsTest`:
  - It scans the app's sources for every code literal in a refusal's call shape, plus the codes that arrive through a variable, and fails on any without words.
  - It checks the remapped phrases, the lock rule and the FSB-screen words.
  - At the socket level, it checks that a lock refusal is written before the stop runs, and that the stop still runs with no reply to write. That test fails with the old ordering.
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 450 pass, 0 fail.
  - The new `phone-refusal-words.test.ts` reads the Kotlin table and runs every entry through the real `mapFSBError`.
  - Each reason is printed, the generic sentence never is, and Next action is the phone's step for every code except a vault code.
- `node scripts/check-repo-boundary.mjs`: clean. `git diff b02506d -- vendor/fsb/mcp/src` is empty.
- **Device check: pending.** Another chat had overlay edits uncommitted in the shared workspace, and the owner was using the phone. The APK was therefore not installed, and the words were not read off a live refusal.

## Landing

The task was written on b02506d. Before landing, the other chat landed 261216-10h's edge correction (b2e65ac, 1917b4b, c8f59f1). The branch was rebased onto c8f59f1 with no conflicts. The checks above were rerun on the rebased tree, and the branch was landed on the workspace by fast-forward.
