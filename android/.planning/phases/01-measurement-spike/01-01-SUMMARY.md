---
phase: 01-measurement-spike
plan: 01
subsystem: measurement
tags: [node, fixtures, a11y, adb, refs]

requires: []
provides:
  - Fixture measurement table for tokens, fidelity, latency, and RecyclerView ref stability
  - Masked A11YNode-style JSON and a throwaway loopback page
  - Import check that android/ and vendor/fsb/ do not import spike/
affects: [02-hub-seam, 03-nearby-phone]

tech-stack:
  added: []
  patterns:
    - "Node built-in ESM under spike/ only, no package.json"
    - "Locked primary key is window id, resource id, class, and normalized text"
    - "Token estimate is chars-div-4; missing devices are GAP rows"

key-files:
  created:
    - spike/harness.mjs
    - spike/run.mjs
    - spike/check.mjs
    - spike/MEASUREMENTS.md
    - spike/page/index.html
    - spike/page/serve.mjs
    - spike/fixtures/recyclerview-before.json
    - spike/fixtures/recyclerview-after.json
  modified: []

key-decisions:
  - "Token method is chars-div-4, labeled estimate, with no model API"
  - "grammar_change stays none; fixture emptiness is not a grammar change"
  - "An attached phone would still be a GAP row because a UI dump can include passwords"
  - "Upstream FSB remote check uses a repo-name boundary so FSB-for-Android is not a false hit"

patterns-established:
  - "SPIKE_ROOT is test-only; the committed table is written by SPIKE_SKIP_ADB=1 node spike/run.mjs"
  - "Password text is cleared before hashing or JSON write"
  - "eN is first-seen session key, not depth-first position"

requirements-completed: [RD-SPIKE]

duration: 12min
completed: 2026-12-02
---

# Phase 1 Plan 01: Measurement Spike Summary

**Fixture table with chars-div-4 token estimates, a four-field ref hash that survives a RecyclerView scroll-and-return, and GAP rows when no Pixel or Samsung is attached**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-02T02:05:40Z
- **Completed:** 2026-12-02T02:18:01Z
- **Tasks:** 3
- **Files modified:** 28

## Accomplishments

- A reader can run `node spike/run.mjs` and open `spike/MEASUREMENTS.md` for separate tokens, fidelity, latency, and ref-stability cells across Views, both Compose tag modes, Flutter-empty, WebView, game-empty, and a RecyclerView scroll-and-return.
- The Send control keeps primary key `21|com.example.list:id/send|android.widget.Button|send` and `e4` after a bounds change. The two OK rows share a hash and do not steal that ref. Bounds are not in the key.
- Pixel and Samsung are written `GAP — no Pixel attached` and `GAP — no Samsung attached`. `adb` is not on PATH. The harness still exits 0. `grammar_change: none`.
- The fixture secret is absent from serialized JSON, the page, and the table. The page binds `127.0.0.1` and does not use product tokens.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing end-to-end test for one Views measurement row** - `bffe696` (test)
2. **Task 2: Views fixture, serializer, one measurement row, and the ugly page** - `e2cb9b5` (feat)
3. **Task 3: Full measurement table, ref stability, device gap, and boundary check** - `cd1b6b7` (feat)

**Plan metadata:** `63d96c9` (docs: complete plan)

## Files Created/Modified

- `spike/harness.mjs` - Masks passwords, hashes the locked key, projects text, and estimates tokens
- `spike/run.mjs` - Writes the table from fixtures and probes device identity only
- `spike/check.mjs` - Fails on a spike import, the forbidden flag, or an outbound URL
- `spike/MEASUREMENTS.md` - Nine-row table, token method, ref scheme, and grammar line
- `spike/fixtures/` - Views, Compose, Flutter, WebView, game, and RecyclerView before/after trees
- `spike/serialized/` - Masked A11YNode-style JSON for each fixture
- `spike/page/index.html` - Ugly positioned ARIA page that fetches `/snapshot.json`
- `spike/page/serve.mjs` - Loopback page, snapshot, and fixture tap log
- `spike/test/skeleton.test.mjs` - Views walking-skeleton assertions under a temp SPIKE_ROOT
- `spike/test/measurements.test.mjs` - Full table, hash stability, and secret absence
- `spike/test/boundary.test.mjs` - Import check, loopback listen, known tap, and refStale
- `spike/README.md` - Local commands and the rule that this directory is not a Gradle module

## Decisions Made

- Token counts use `Math.ceil(projection.length / 4)`, method `chars-div-4`, label `estimate`. No model API and no API-key read.
- The reported primary key is window id, resource id, class name, and normalized text. A 50px bounds bucket and ancestor class path are session tie-breaks only. No vendor hash.
- Fixture latency is `fixture-local:0` because serialize, project, and hash finish in under one millisecond. That is a measured zero, not a missing cell.
- A missing `adb` binary, a timeout, or no matching device writes a GAP row and exits 0. Identity, if present, still does not read the tree.
- `grammar_change: none`. These fixture counts are not the mainstream-app bar.

## Measured Table

| framework | tokens | fidelity | ref stability | device gap |
| --- | --- | --- | --- | --- |
| Views | 47 | resource-ids-present | n/a-single-snapshot | n/a-fixture |
| Compose-with-testTags | 36 | resource-ids-present | n/a-single-snapshot | n/a-fixture |
| Compose-without-testTags | 36 | resource-ids-absent | n/a-single-snapshot | n/a-fixture |
| Flutter-empty | 31 | empty-tree | n/a-single-snapshot | n/a-fixture |
| WebView | 33 | unique-ids-present | n/a-single-snapshot | n/a-fixture |
| game-empty | 29 | empty-tree | n/a-single-snapshot | n/a-fixture |
| RecyclerView-scroll-and-return | 50 | scroll-and-return-stable | stable e4 to e4, collisions 1 | n/a-fixture |
| Pixel | n/a-no-live-tree | GAP — no live tree | n/a-no-live-tree | GAP — no Pixel attached |
| Samsung | n/a-no-live-tree | GAP — no live tree | n/a-no-live-tree | GAP — no Samsung attached |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Upstream repo check uses a name boundary**
- **Found during:** Task 3 (boundary check)
- **Issue:** A raw substring search for `fullselfbrowsing/FSB` matches this repo's origin, `fullselfbrowsing/FSB-for-Android`, so `node spike/check.mjs` would exit 1 on the real checkout.
- **Fix:** Match that repo name only when it is not followed by a word character or hyphen. `FSB.git` still matches. `FSB-for-Android` does not.
- **Files modified:** spike/check.mjs
- **Verification:** `node spike/check.mjs` exits 0. A temp tree whose `android/` file quotes `spike/harness.mjs` exits 1.
- **Committed in:** cd1b6b7 (Task 3 commit)

**2. [Rule 2 - Missing Critical] Accept IPv4-mapped loopback on the tap route**
- **Found during:** Task 2 (loopback server)
- **Issue:** Node can report a local client as `::ffff:127.0.0.1`. Rejecting that address would turn a local tap into a 403.
- **Fix:** Treat `127.0.0.1`, `::1`, and `::ffff:127.0.0.1` as loopback. The listen host remains `127.0.0.1` only.
- **Files modified:** spike/page/serve.mjs
- **Verification:** Boundary test observes listen address `127.0.0.1`, records the Send tap, and gets `refStale` for an unknown ref with no coordinates.
- **Committed in:** e2cb9b5 (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 missing critical)
**Impact on plan:** Both keep the checker and the tap route correct on this machine. No product module, no phone dump, and no grammar change.

## Issues Encountered

None. `adb` is not installed, so the live identity probe returns the same no-device GAP rows as `SPIKE_SKIP_ADB=1`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 1's only plan is complete. Ready for Phase 2, Hub seam.
- Phase 2 may read `spike/MEASUREMENTS.md` and fixture JSON. It must not import `spike/`.
- `grammar_change: none` is written. Fixture emptiness is not a reason to change the grammar.
- No `android/` or `vendor/` tree exists yet. The unmodified FSB pass was not run, and `fullselfbrowsing/FSB` was not cloned.

## Self-Check: PASSED

- FOUND: spike/harness.mjs, spike/run.mjs, spike/check.mjs, spike/MEASUREMENTS.md, spike/page/index.html, spike/page/serve.mjs
- FOUND: spike/fixtures/recyclerview-before.json, spike/fixtures/recyclerview-after.json
- FOUND: spike/serialized/views.a11y.json, spike/serialized/recyclerview-before.a11y.json, spike/serialized/recyclerview-after.a11y.json
- FOUND commits: bffe696, e2cb9b5, cd1b6b7, 63d96c9

---
*Phase: 01-measurement-spike*
*Completed: 2026-12-02*
