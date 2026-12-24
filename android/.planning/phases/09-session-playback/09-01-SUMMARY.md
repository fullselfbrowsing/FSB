---
phase: 09-session-playback
plan: 01
one_liner: The phone can no longer re-execute a recorded session, and an agent on a phone has no replay tool to call.
requirements-completed: []
---

# Action replay removed

The Phase 6 replay staged an approval card and then re-ran recorded taps. That code is deleted, not switched off. The journal still records what the agent did as sanitized summaries, and the three read tools still answer.

## What was built

- `record/SessionJournal.kt` replaces `ReplayJournal.kt`. `SessionStep` has a package, a kind and a summary. A new row is `{manifest}` with kind `fsb-phone-session/v1`: no signature fields, no `replay` field, and no resource id. `describe()` holds the wording so the recorder in plan 02 can use the same sentence.
- `detail()` removes `replay` and `resourceId` from every step, so a row written by the old journal does not tell an agent that a replay exists.
- `record/RecordingTools.kt` answers `mcp:list-sessions`, `mcp:get-session` and `mcp:get-logs` and nothing else. It went from 149 lines to 44.
- Deleted: `ReplayApproval.kt`, `ReplaySeal.kt`, `ReplayApprovalTest.kt`, `LiveTree.replayClick`, `ReplayClick`, the service's `performReplayStep`, `executeReplayAction` and `reviewRecording`, and the replay branch of the confirmation card.
- `PhoneAccessibilityService.dispatchAction` no longer reads the tapped node's resource id. It was kept only so a replay could find the control again.
- The Sessions tab has no "Review replay" button. Its lead line reads "Recorded on this phone." until plan 03 adds Watch.
- `vendor/fsb/mcp/src/phone/recording-tools.ts` lists `list_sessions`, `get_session_detail` and `get_logs`. The phone-mode filter in `runtime.ts` therefore drops `replay_session` and `get_session_replay`, and `phoneDispatch` answers `TOOL_ABSENT` for both.

## Checks run

- `cd android && ./gradlew :app:testDebugUnitTest`: 103 tests in 19 classes, 0 failures, 1 skipped (the interop test, which runs only from its script). `SessionJournalTest` has four tests: new rows are unsigned with three-key steps; private operations keep their generic wording; a file in the old replay shape lists, logs and reads with no replay field, resource id or signature; an unreadable file is an empty journal.
- `node android/check-forbidden.mjs` exits 0.
- `npm run build --prefix vendor/fsb/mcp` exits 0. `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 72 pass, 0 fail. The new test asserts both replay names are unregistered in phone mode, out of the allowlist, answered with `TOOL_ABSENT`, and still registered for the browser.
- A grep over `android/app/src` for the replay class, function and message names prints nothing.

## Deviations from the plan

1. **A click is "Tapped control" with or without a resource id.** The old journal wrote "Interacted with the app" for a click on a node with no stable id, because that click could not be replayed. With no replay the distinction means nothing.
2. **The server test also sends `get_session_detail`** and checks the message that reaches the phone, in place of the removed `replay_session` call.

## Not done here

- The signing key the old journal made stays in the phone's Keystore under its old alias. Nothing reads it. It goes when the app is uninstalled.
- `src/tools/observability.ts`, `queue.ts` and `types.ts` on the server still name the replay tools. They are the browser side and were not edited.
