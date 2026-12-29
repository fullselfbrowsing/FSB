---
quick_id: 261215-udk
mode: quick
type: execute
autonomous: true
files_modified:
  - vendor/fsb/mcp/**
  - vendor/fsb/scripts/**
  - vendor/fsb/skills/fsb/**
  - vendor/fsb/UPSTREAM.md
  - vendor/fsb/mcp/test/phone-browser.test.ts
  - vendor/fsb/mcp/test/phone-adapt.test.ts
  - CLAUDE.md
  - docs/android-distribution.md
  - .planning/REQUIREMENTS.md
  - .planning/PROJECT.md
---

# Quick Task 261215-udk: Vendor the MCP server from upstream PR 212 (1.0.0)

The owner asked to bring the latest MCP server from upstream pull request 212 into this repository.

- PR 212 is the owner's open pull request, "fix(extension): keep agent tabs working in the background".
- Its head is `83b9b3bae898441ee134af7b9fc4cafd6fc0e512`, which carries fsb-mcp-server 1.0.0.
- Its base is `1a9abc52`, the vendored 0.95.0 pin, so the change is exactly the pull request's.
- The 1.0.0 server installed on this Mac is a build of the same branch.

The work is done in a scratch worktree and reaches this branch as a fast-forward, so the shared workspace folder is never half changed while other chats use it.

## Task 1: Apply PR 212 to the vendored copy

**Files:** `vendor/fsb/mcp` (without `build/`), `vendor/fsb/scripts`, `vendor/fsb/extension/ai/tool-definitions.js`, the vendored `vendor/fsb/skills/fsb` files, `vendor/fsb/UPSTREAM.md`

**Action:**
- Take each vendored file the pull request changes from the local upstream clone, read-only.
  - A file this repository has not edited is replaced by the pull request's version.
  - A file with phone edits is merged three ways: base `1a9abc52`, ours, theirs `83b9b3ba`.
- The comparison on 2026-12-15 predicts three one-line conflicts. Resolve each by keeping both sides, upstream's lines first:
  - the version line: 1.0.0, still `"private": true`;
  - the list of codes `errors.ts` reads as codes: upstream's three, then `TOOL_NOT_ON_PHONE`;
  - the `install` help line: upstream's 22 platforms, then the `install --phone` lines.
- Record the new pin in `UPSTREAM.md`: an unmerged pull request head, to be vendored again from `main` once it merges.

**Done when:**
- Every vendored upstream file outside the 17 with phone edits is byte-equal to the pull request's head.
- Each of those 17 differs from the head by as many lines as it did from 0.95.0.

## Task 2: Tests for 1.0.0

**Files:** `vendor/fsb/mcp/test/phone-browser.test.ts`, `vendor/fsb/mcp/test/phone-adapt.test.ts`

**Action:**
- A browser's `fill_credential` payload now also carries `accountingAgent` and `accountingTool`, the task-report fields 1.0.0 adds to every agent-scoped call. The test that lists upstream's exact keys gains those two.
- Add a test that 1.0.0's task report, `mcp:task-accounting`, is refused for a phone with `TOOL_NOT_ON_PHONE` and never written to it. The check covers:
  - `adaptForPhone`;
  - the bridge's own check;
  - the hook, which leaves a browser's report alone.

## Task 3: Records

**Files:** `CLAUDE.md`, `docs/android-distribution.md`, `.planning/REQUIREMENTS.md`, `.planning/PROJECT.md`

**Action:**
- State the new pin where these name the current one:
  - the stack table and its sources in `CLAUDE.md`;
  - the helper's version in `docs/android-distribution.md`;
  - a note under OS-BASE;
  - a decision row in `PROJECT.md`.
- Earlier records that describe what was true at the time stay as written.

## Verification

- `npm run build --prefix vendor/fsb/mcp`.
- The vendored suite and the relay suite.
- `node scripts/check-repo-boundary.mjs` and its `--self-test`.
- `node android/check-forbidden.mjs`.
- The spike tests.
- No Android file changes, so Gradle is not run.
