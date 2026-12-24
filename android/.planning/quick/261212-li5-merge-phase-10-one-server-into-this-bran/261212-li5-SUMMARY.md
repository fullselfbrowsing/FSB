---
quick_id: 261212-li5
status: complete
date: 2026-12-12
commits:
  - cbc9bbe
  - 5e4b307
  - 1f25ed8
---

# Quick Task 261212-li5: Merge Phase 10 (one server) into this branch

Phase 10 (one server), built in the `st-johns` workspace at `37eab52`, is merged into the session playback branch. This branch now holds Phase 9 (complete) and Phase 10 (verification `human_needed`, waiting for the owner). The planning and edits were done inline in the chat that planned Phase 10, not by spawned planner and executor agents.

The merge was built in a scratch worktree (`/tmp/fsb-integrate-9-10`, branch `integrate/phase-9-and-10`). It reached this branch as a fast-forward, so the shared workspace folder was never left half merged while other chats used it.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| cbc9bbe | Merge of `37eab52` into `f79a279`. The four conflicts are resolved and both phases are kept. Phase 9 is complete. Phase 10 stays at `human_needed`. Requirement counts are 145 of 145. The device gap log keeps both phases' entries. Phase 9's replay test is rewritten for the one server, because it called `registeredNames(true/false)`, which Phase 10 removed. The test now checks that the server lists both replay tools for browsers, `PHONE_ALLOWLIST` and `PHONE_TOOLS` leave them out, `phoneDispatch` answers `TOOL_ABSENT`, and a call routed to a phone is refused with `TOOL_NOT_ON_PHONE`. | `.planning/STATE.md`, `.planning/ROADMAP.md`, `.planning/REQUIREMENTS.md`, `android/DEVICE-GAP.md`, `vendor/fsb/mcp/test/phone-surface.test.ts` |
| 5e4b307 | A phone's refusal of `get_session_replay` or `replay_session` now names the tool, not the message type. Each tool has its own hint: a phone recording is watched in the Sessions tab of the FSB app, and `list_sessions`, `get_session_detail` and `get_logs` read what happened. The ten hidden tools and their hint table are not changed. | `vendor/fsb/mcp/src/phone/adapt.ts`, `vendor/fsb/mcp/test/phone-adapt.test.ts` |
| 1f25ed8 | The records that said a phone answers either replay tool with `TOOL_ABSENT` now describe the one server's `TOOL_NOT_ON_PHONE` refusal. TOOL-D28 and TOOL-D29 each get a merge note. | `docs/phone-capabilities.md`, `docs/android-distribution.md`, `.planning/REQUIREMENTS.md` |

## Deviation from the plan

`docs/android-distribution.md` was not in the plan's file list. Its sentence on what else a phone refuses listed the task runner and `settings`. It now names the two replay tools as well, so it agrees with `docs/phone-capabilities.md`.

## Verification

At the merge commit (cbc9bbe):

- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- Vendored suite (`node --import tsx --test vendor/fsb/mcp/test/*.test.ts`), three full runs. Two runs passed 432 of 432. The first run passed 431 of 432. The failing test was in `phone-relay.test.ts`: "a hub handing over its port ends the drain at once when only a phone on its listener is left, unless a relay still waits on that phone" (`false !== true` after 3041 ms). It then passed in 5 runs on its own and in 3 runs of its file (45 of 45). This is a Phase 10 timing test that the merge does not change, so it is recorded here as flaky, not fixed.
- Relay suite (`node --import tsx --test --test-force-exit deploy/fsb-server/test/*.test.ts`): 34 of 34.
- `node scripts/check-repo-boundary.mjs`, plus its `--self-test`: exit 0.
- `node android/check-forbidden.mjs`: clean (10 needles).
- Spike tests (`node --test spike/test/*.test.mjs`): 6 of 6.
- Android: `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintVitalRelease --offline` exit 0. That is 200 tests, 0 failures, 1 skipped (`LanInteropTest`, which runs only from `scripts/check-lan-interop.mjs`).

After the fix (5e4b307):

- Build: exit 0.
- Vendored suite: 433 of 433. The one new test checks both replay types through `adaptForPhone` and `phoneFrameRefusal`. It checks the tool name, the code, a hint of each tool's own that names only tools a phone offers, and that nothing is sent.
- Relay suite: 34 of 34.
- Boundary check: exit 0.

The later commits change no Android file.

## Open

- Phase 10 still needs its eight by-hand checks from `10-VERIFICATION.md`:
  - pairing from chat with Chrome connected;
  - running beside a stock FSB server;
  - the cable link after CR-02;
  - an upgrade from an earlier build;
  - `--phone` from a real client config;
  - an idle phone after two minutes;
  - `pair_phone` from a real chat client;
  - the recent apps screen with a blocked app.
- Phase 9's overlay frame rate on a device (30 fps or better) is still not measured.
- The flaky `phone-relay.test.ts` drain test above.
