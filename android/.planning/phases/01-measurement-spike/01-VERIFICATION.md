---
phase: 01-measurement-spike
verified: 2026-12-02T02:24:15Z
status: passed
score: 16/16 must-haves verified
overrides_applied: 0
---

# Phase 1: Measurement spike Verification Report

**Phase Goal:** A throwaway harness records tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap, and is not imported by android/ or vendor/fsb/.
**Verified:** 2026-12-02T02:24:15Z
**Status:** passed
**Re-verification:** No — initial verification

ROADMAP marks this phase `mode: mvp`, but the goal is outcome-shaped, not `As a …, I want to …, so that …`. The plan states that shape is intentional and restates a coding-agent-author story that does not add a product user. Verification followed the outcome contract and the plan must-haves. A missing Pixel or Samsung, absent `adb`, `grammar_change: none`, and `chars-div-4` / `estimate` are not failures.

## User Flow Coverage

Restated story from the plan, not a ROADMAP rewrite: a coding-agent author reads a throwaway measurement table so token cost, fidelity, latency, and RecyclerView ref stability are recorded before any phone projector is committed.

| Step | Expected | Evidence | Status |
|------|----------|----------|--------|
| Run the harness | `node spike/run.mjs` exits 0 and writes the table | Ran with and without `SPIKE_SKIP_ADB`. Both exited 0. A temp regeneration matched committed `spike/MEASUREMENTS.md` and all eight serialized files byte for byte. | ✓ |
| Read the table | Separate tokens, fidelity, latency, and ref-stability cells, or a logged device gap | `spike/MEASUREMENTS.md` lines 22–32. Nine rows, no empty cells. Pixel and Samsung are `GAP —` rows. | ✓ |
| Confirm the spike stays throwaway | No phone projector, no import from `android/` or `vendor/fsb/` | Those directories do not exist. `node spike/check.mjs` exits 0. A temp `android/Fake.kt` quoting `spike/harness.mjs` makes the checker exit 1. | ✓ |
| Outcome | Measurements exist before a projector is committed | Table, masked JSON, and import check exist. No Gradle module, manifest, APK, or `package.json`. | ✓ |

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | ------- | ---------- | -------------- |
| 1 | A reader can run `node spike/run.mjs` and see separate tokens, fidelity, latency, and ref-stability cells for Views, both Compose modes, Flutter-empty, WebView, game-empty, and RecyclerView scroll-and-return. | ✓ VERIFIED | Committed table rows 24–30. Fresh `SPIKE_ROOT` run matched that file. `node --test` measurements test passed. |
| 2 | Pixel and Samsung rows are written GAP lines when those devices are absent, the harness still exits 0, and a missing device is not a blank success. | ✓ VERIFIED | `probeDevices` in `spike/run.mjs` writes `GAP — no Pixel attached` and `GAP — no Samsung attached` on `SPIKE_SKIP_ADB=1`, ENOENT, timeout, or no match. A no-skip run on this machine exited 0 with those same GAP cells. |
| 3 | The RecyclerView Send control keeps the same primary key and the same eN after a bounds change. The key is window id, resource id, class, and normalized text. Bounds are not in that key. No vendor hash. | ✓ VERIFIED | Both serialized files contain `21\|com.example.list:id/send\|android.widget.Button\|send` and `e4`. Bounds tops are 2000 and 1400; neither number is in the key. Hash is sha256 of that key. Table cell: `stable e4 to e4, collisions 1`. OK rows share a hash and have different eNs. |
| 4 | The fixture secret `s3cret-views` does not appear in serialized JSON, the local page, or MEASUREMENTS.md. | ✓ VERIFIED | Secret remains only in `spike/fixtures/views.json` and in tests that assert its absence. Password node in `views.a11y.json` has `isPassword: true` and empty text and content description. `maskNode` clears those fields before hash and `JSON.stringify`. |
| 5 | The local page renders positioned ARIA nodes from the Views JSON and records a click as a fixture tap on 127.0.0.1. It does not use PR #173 tokens. | ✓ VERIFIED | `spike/page/index.html` fetches `/snapshot.json`, sets `role`, and positions nodes with `position: absolute`. Click POSTs `/tap` with ref, hash, fixtureId, and `recorded-fixture-tap`. No `#ff6b35`, `#ff8c00`, `#fffdfb`, Poppins, or Google Fonts. Boundary test: listen address `127.0.0.1`, known tap recorded, unknown ref returns `refStale` with no x/y. |
| 6 | `android/` and `vendor/fsb/` do not import `spike/`. The spike does not declare the forbidden accessibility-tool flag, does not phone home, and is not an Android app. | ✓ VERIFIED | No `android/`, `vendor/`, Gradle file, manifest, or APK. Contiguous forbidden flag absent outside the checker's concatenated needle. No `https://` and no non-loopback `http://` under `spike/` except tests and `check.mjs`. |
| 7 | D-01: `spike/` only, not a Gradle module and not a dependency of `android/` or `vendor/fsb/`. | ✓ VERIFIED | All harness files are under `spike/`. No `package.json`. README states it must not be imported. Checker fails a quoted `spike/` import. |
| 8 | D-02: local serializer emits A11YNode-style JSON and a local page renders positioned ARIA nodes with click forwarding. The FSB extension is not vendored. | ✓ VERIFIED | `serializeFixture` writes eN, primaryKey, primaryHash, projection, and the eleven booleans. No extension clone under the repo. |
| 9 | D-03: unmodified FSB pass not run is logged. `fullselfbrowsing/FSB` is not cloned. | ✓ VERIFIED | `MEASUREMENTS.md` line 20. Origin is `fullselfbrowsing/FSB-for-Android`. A temp `.git/config` pointing at `fullselfbrowsing/FSB.git` makes `check.mjs` exit 1. |
| 10 | D-04: fixture trees cover the required frameworks. Live Pixel and Samsung rows are filled only if those devices are attached. | ✓ VERIFIED | Eight fixtures exist. This machine has no matching device, so live rows are GAP lines, not fabricated trees. `run.mjs` never calls uiautomator, screencap, dumpsys, or `adb forward`. |
| 11 | D-05: a missing device is a written gap in `spike/MEASUREMENTS.md` and does not block the phase. | ✓ VERIFIED | GAP rows are non-empty. Harness exit code was 0 with `adb` absent. |
| 12 | D-06: token method is named chars-div-4 and labeled estimate. No model API is required. | ✓ VERIFIED | Every serialized `tokens` value equals `ceil(projection.length / 4)`. Method and label are `chars-div-4` and `estimate`. No model client and no API-key read. |
| 13 | D-07: the locked hash is window id, resource id, class name, and normalized text. Bounds are not in that key. No vendor hash. | ✓ VERIFIED | `primaryKey` joins those four fields. Tie-break uses a 50px bucket only for the session key. Reported key and hash do not include it. `vendor_hash: not used` is in the table preamble. |
| 14 | D-08: `grammar_change` is none unless a measured reason is written. | ✓ VERIFIED | `grammar_change: none` is written. The following sentence says fixture counts are not the mainstream-app bar and a device gap is not a grammar change. |
| 15 | D-09: the page may be ugly and does not use PR #173 tokens. | ✓ VERIFIED | Page uses `#ffffff`, `#111111`, system sans, and a 1px border. Comment says it is throwaway and not a design surface. Forbidden product and overlay colors are absent. |
| 16 | Repo-boundary check starts here: this phase does not push or open a pull request against `fullselfbrowsing/FSB`. | ✓ VERIFIED | `spike/check.mjs` is the check. It does not push, add a remote, or create `android/` or `vendor/fsb/`. No workflow in this phase opens that PR. Upstream name still fails the checker; this repo's `FSB-for-Android` remote does not. |

**Score:** 16/16 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | ----------- | ------ | ------- |
| `spike/harness.mjs` | Serializer, locked hash, token estimate, measurement rows | ✓ VERIFIED | 292 lines. Exports `maskNode`, `primaryKey`, `primaryHash`, `assignRefs`, `estimateTokens`, `measureFixture`, `renderMeasurements`. Wired from `run.mjs`. |
| `spike/run.mjs` | CLI that writes MEASUREMENTS.md and serialized JSON | ✓ VERIFIED | 282 lines. Imports `./harness.mjs`. Full run and `--fixture` paths write under `SPIKE_ROOT` or `spike/`. |
| `spike/page/index.html` | Ugly positioned ARIA page | ✓ VERIFIED | Contains `role=` and `position: absolute`. Nodes come from `fetch('/snapshot.json')`, not baked HTML. |
| `spike/page/serve.mjs` | Loopback-only page and tap recorder | ✓ VERIFIED | 172 lines. Listens on `127.0.0.1` only. GET `/snapshot.json` reads `serialized/views.a11y.json`. POST `/tap` appends `out/taps.jsonl` or returns `refStale`. |
| `spike/MEASUREMENTS.md` | Tokens, fidelity, latency, ref stability, and device gaps | ✓ VERIFIED | Contains `chars-div-4`, nine framework rows, and GAP device rows. Matches a fresh harness run. |
| `spike/check.mjs` | Import boundary and forbidden-flag scan | ✓ VERIFIED | 113 lines. Scans `android/` and `vendor/fsb/`. Exits 0 here, 1 on a synthetic spike import, 1 on an upstream FSB remote. |
| `spike/fixtures/recyclerview-before.json` | Scroll-and-return before tree | ✓ VERIFIED | Contains `com.example.list:id/send` with top 2000. Two OK rows share that resource id. |
| `spike/fixtures/recyclerview-after.json` | Same Send control with shifted bounds | ✓ VERIFIED | Same Send resource id, top 1400. Zoe is inserted before Send in depth-first order. |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `spike/run.mjs` | `spike/harness.mjs` | ESM import | ✓ WIRED | Import at lines 5–13. `measureFixture` and `renderMeasurements` are called. |
| `spike/page/serve.mjs` | `spike/serialized/views.a11y.json` | GET `/snapshot.json` | ✓ WIRED | `paths().snapshot` joins `serialized/views.a11y.json`. Boundary test parsed that JSON and found the Send node. |
| `spike/page/index.html` | `/snapshot.json` | fetch, nodes not baked into HTML | ✓ WIRED | `fetch('/snapshot.json')` at line 62. Boundary test asserts the Send resource id is not in the HTML. |
| `spike/page/index.html` | `/tap` | relative POST of ref, hash, fixtureId, and `recorded-fixture-tap` | ✓ WIRED | Click listener at lines 76–86. Server records that line and rejects an unknown ref. |
| `spike/MEASUREMENTS.md` | `spike/harness.mjs` | tokens cell equals `ceil(projection.length / 4)` | ✓ WIRED | Views 47, Compose 36/36, Flutter 31, WebView 33, game 29, RecyclerView row 50. All match the after-or-single projection. |
| `spike/check.mjs` | `android/` and `vendor/fsb/` | import scan fails if those trees import `spike/` | ✓ WIRED | `hasSpikeImport` plus directory walk. Directories are absent, so nothing imports the spike. Synthetic import exits 1. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `spike/MEASUREMENTS.md` | table rows | `run.mjs` → `measureFixture` on fixture JSON, plus `probeDevices` | Yes. Regeneration matched the committed file. Token cells match projection length. Device rows are explicit GAP strings, not blanks. | ✓ FLOWING |
| `spike/page/index.html` | snapshot nodes | `fetch('/snapshot.json')` served from `views.a11y.json` | Yes. Serialized Views document has three masked nodes, including Send `e1` and an empty password field. | ✓ FLOWING |
| `spike/serialized/*.a11y.json` | nodes, projection, tokens | `maskNode` then `assignRefs` then `projectText` | Yes. Secret cleared before write. RecyclerView session keeps Send at `e4`. | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Skeleton, table, and boundary tests | `node --test spike/test/skeleton.test.mjs spike/test/measurements.test.mjs spike/test/boundary.test.mjs` | 4 pass, 0 fail, exit 0 | ✓ PASS |
| Import boundary on this repo | `node spike/check.mjs` | exit 0 | ✓ PASS |
| Missing adb is a GAP, not a crash | `SPIKE_ROOT=$tmp node spike/run.mjs` with adb absent | exit 0; both device cells start with `GAP —` | ✓ PASS |
| Committed table is harness output | `SPIKE_SKIP_ADB=1 SPIKE_ROOT=$tmp node spike/run.mjs`, then byte compare | MEASUREMENTS.md and all 8 serialized files match | ✓ PASS |
| Upstream remote still fails the checker | `node spike/check.mjs --root` on a temp tree whose origin is `fullselfbrowsing/FSB.git` | exit 1, `.git/config: upstream repo remote` | ✓ PASS |
| This repo name is not a false upstream hit | same checker against `FSB-for-Android` | exit 0 | ✓ PASS |

### Probe Execution

No phase plan or success criterion declares `scripts/*/tests/probe-*.sh`. None exist in the repo.

| Probe | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| none declared | — | — | SKIPPED |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ---------- | ----------- | ------ | -------- |
| RD-SPIKE | 01-01 | A throwaway mirror page produces a measurement table of tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap. `android/` and `vendor/fsb/` do not import it. | ✓ SATISFIED | Table and GAP rows exist. Page and checker exist. Neither product tree exists, so neither imports `spike/`. Checker fails if one later does. |

No Phase 1 requirement in REQUIREMENTS.md is missing from the plan. TS-REPO stays mapped to Phase 2. This phase only starts the boundary check, which is present.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| — | — | No `TBD`, `FIXME`, or `XXX` in `spike/` | — | None |

Noted, not gaps:

- Fixture latency is `fixture-local:0`. `measureFixture` times serialize, project, and hash with `hrtime` and integer milliseconds. Sub-millisecond work rounds to 0. The cell is filled, not omitted.
- `serve.mjs` treats `::ffff:127.0.0.1` as loopback. Listen host remains `127.0.0.1` only.
- The upstream check uses a name boundary so `FSB-for-Android` is not `fullselfbrowsing/FSB`. A real `FSB.git` remote still fails.
- The boundary test posts the tap payload itself. It does not click inside a browser. The click listener in `index.html` builds that same payload.

### Human Verification Required

None. The phase goal is a recorded table and an import boundary, not a visual product. Device absence is a logged GAP. The page contract is source-checked and the tap route was exercised over loopback.

### Gaps Summary

No gaps. The measurement table is real harness output. The secret is masked before write. The import checker exists and fails closed. The spike did not become a product. `grammar_change: none` is the written result.

---

_Verified: 2026-12-02T02:24:15Z_
_Verifier: the agent (gsd-verifier)_
