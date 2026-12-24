---
quick_id: 261221-3ya
status: complete
date: 2026-12-21
commits:
  - d134101
  - 41f679e
---

# Quick Task 261221-3ya: Re-vendor the MCP server from upstream PR 212's new head

`vendor/fsb` now follows upstream pull request 212 at `fd37a397b57615ab6aac1486dd9a4a82f101f8b9`, with the phone work on top. It was at the same pull request's head of 2026-12-15, `83b9b3ba`, 39 commits earlier. The version is still 1.0.0 and no dependency pin moved. The planning and edits were done inline, with no spawned agents.

## What changed

| Commit | Change |
|--------|--------|
| d134101 | The re-vendor: 23 upstream files. 12 replaced, 4 added (`browser-presence.ts`, `browser-wake.ts` and two benchmark scripts), 7 merged with the phone edits. `UPSTREAM.md` records the pin. A test that read the source line of upstream's tool wrapper follows its new form. |
| 41f679e | A phone's part in the new features (below), with tests. |

Eleven conflicts, in `bridge.ts` (3), `browsers.ts` (3), `errors.ts` (2), `index.ts` (2) and `runtime.ts` (1). Each was both sides adding lines at one place, and both were kept. On exit a stdio server now releases its agents, then closes the phone listeners, then disconnects.

What the 39 commits bring to the server:
- a call that needs a sleeping Safari waits up to 55 s for it, and `list_browsers` lists that Safari under `sleeping`;
- a session that ends releases its agents, so other agents can close or take over the tabs it left (`orphanTabs`);
- `EXECUTE_JS_BLOCKED_BY_CSP` as its own refusal, and new tool and skill text.

The rest of the 39 commits is in the browser extension and the showcase, which are not vendored.

How they meet the phone:
- Upstream's wait asks whether anything is attached. A phone counted, although it is never chosen for a call that names no browser, so with a phone attached such a call would not have waited for Safari. A phone no longer counts there, and the failure after the wait also says how to name the phone.
- A call for the phone never waits for Safari. `pair_phone` is registered ahead of the wait and is not held by it.
- `agent:release` is refused for a phone and never written to it, as other browser-only frames are. A relay's places against a phone are still given back when the relay goes.

## Verification

- **Faithful copy:** 183 of the 201 files shared with upstream are byte-equal to the new head, and none is missing. The other 18 carry phone edits. 16 of them differ from upstream by exactly as many lines as before. `errors.ts` differs by 4 more and `browser-wake.ts`, new upstream, by 5: that is commit 41f679e.
- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- **Vendored suite:** 501 of 501. That is the earlier 494 and 7 new. With upstream's own `browser-wake.ts`, 3 of the new tests fail.
- **Upstream's MCP tests at the new head** (74 files, `HOME` in a scratch folder): 74 pass on a clean upstream build and 71 on this one. The 3 others fail the same way on the tree from before this task, because upstream's lists do not know `pair_phone` or the phone's vault arguments: `mcp-tool-annotations`, `mcp-version-parity` and `vault-mcp-errors`. The six install and native-host files were not run; that code did not change.
- `check-repo-boundary.mjs` with its `--self-test`, and `check-forbidden.mjs`: clean.
- **Spike tests:** 6 of 6.
- **Gradle:** not run. No Android file changed, and the FSB files the app quotes (vault, UI, pricing data) are the same at both heads.

## Open

- The pin is the head of an open pull request. Vendor again from `main` once PR 212 merges, or sooner if it changes.
- The copy installed globally on the owner's Mac was not refreshed. It is an older build of this branch.
- Not run against a real Safari, a real MCP client or a phone.
