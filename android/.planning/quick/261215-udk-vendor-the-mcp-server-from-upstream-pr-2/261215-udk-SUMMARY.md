---
quick_id: 261215-udk
status: complete
date: 2026-12-15
commits:
  - 9fa0919
  - d5f3c19
  - 9c89295
---

# Quick Task 261215-udk: Vendor the MCP server from upstream PR 212 (1.0.0)

`vendor/fsb` now carries fsb-mcp-server 1.0.0 from the head of upstream pull request 212 (`83b9b3ba`), with the phone work on top. The planning and edits were done inline, with no spawned agents. They were made in a scratch worktree that reached this branch as a fast-forward.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| 9fa0919 | The re-vendor (details below). `UPSTREAM.md` records the new pin. The test that lists a browser's exact `fill_credential` keys gains `accountingAgent` and `accountingTool`. | 69 files under `vendor/fsb` |
| d5f3c19 | A test that 1.0.0's task report, `mcp:task-accounting`, is refused for a phone with `TOOL_NOT_ON_PHONE`. It covers the adapter, the bridge's own check and the routed hook. The same report for a browser is left as upstream builds it. | `vendor/fsb/mcp/test/phone-adapt.test.ts` |
| 9c89295 | The new pin is named where the current one was: `CLAUDE.md`'s stack table and sources, the helper's version in `docs/android-distribution.md`, a note under OS-BASE, and a decision row in `PROJECT.md`. | `CLAUDE.md`, `docs/android-distribution.md`, `.planning/REQUIREMENTS.md`, `.planning/PROJECT.md` |

The re-vendor in 9fa0919:
- The files were taken read-only from the local upstream clone. The pull request's head was still `83b9b3ba`, the commit compared earlier the same day.
- Its base is the previous pin, `1a9abc52`, so only the pull request's changes came in:
  - 40 files replaced by its version and 17 added;
  - none removed;
  - 10 merged three ways with the phone edits.
- The three conflicts were one line each, and each kept both sides, upstream's lines first:
  - the version line, still `"private": true`;
  - the list of codes `errors.ts` reads as codes;
  - the `install` help line, ahead of the `install --phone` lines.
- The 17 added files are two server modules, `skill-files.ts` and `task-accounting.ts`, and upstream's new scripts, such as the Safari release and icon scripts and the session-token tools.

What 1.0.0 brings, from its changelog:
- refusals with their own labels and advice (`TAB_HIDDEN`, `DIALOG_OPEN`, the active-tab guard, capability refusals);
- task reports, through `_meta["fsb/task-id"]`, `notifications/fsb/task-completed` and the `mcp:task-accounting` message;
- a bare `install` that sets up every agent it detects, with the FSB skill for each, and T3 Code as a new target;
- a longer identify wait for Safari, and a Chromium pairing that no longer shuts Safari out;
- retired site guides.

Tool names, tool arguments and dependency pins are unchanged.

How 1.0.0 meets the phone:
- The task-report fields ride on every agent-scoped call.
  - Vault, trigger, memory and capability frames are cut to their declared fields before they are written to a phone (`phoneWirePayload` in `_preparePhoneSend`). So the vault's strict key check never sees the new fields.
  - Actions and reads ignore keys they do not know.
- A task done on the phone gets no task report: the report is refused for a phone and nothing is sent.

## Deviation from the plan

The plan file was written after the first task had been applied in the worktree. Its content came from the comparison done earlier the same day, and no task changed because of it.

## Verification

- **Faithful copy:**
  - Every vendored upstream file outside the 17 with phone edits is byte-equal to `83b9b3ba`.
  - No vendored file is missing, and none is extra outside this repository's own paths.
  - Each of the 17 differs from 1.0.0 by exactly as many lines as it did from 0.95.0.
- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- **Vendored suite:** 434 of 434, 0 failed, cancelled or skipped. That is the earlier 433 plus the new test. Without the key-list update, the trial run on the same day had 432 of 433.
- **Relay suite** (`node --import tsx --test --test-force-exit deploy/fsb-server/test/*.test.ts`): 34 of 34.
- `node scripts/check-repo-boundary.mjs` and its `--self-test`: exit 0, with upstream's new scripts scanned.
- `node android/check-forbidden.mjs`: clean (10 needles).
- **Spike tests:** 6 of 6.
- **Gradle:** not run. No Android file changed, and nothing the Android build or its tests read changed. `PinnedTlsTest` reads a certificate made by `src/phone/self-signed.ts`, which is unchanged.

## Open

- The pin is the head of an open pull request. Vendor again from `main` once PR 212 merges, or sooner if the pull request changes.
- `CLAUDE.md`'s stack section is generated from `.planning/research/STACK.md`. Neither Phase 10 nor this task updated that file, so regenerating the section would bring back older pins.
- Not run against a real browser extension, a real MCP client or a phone.
