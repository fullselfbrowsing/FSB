# Walking Skeleton — FSB for Android

**Phase:** 1
**Generated:** 2026-12-02

This file is the Phase 1 walking skeleton. It is not a product architecture. The generic skeleton checklist (framework app, database, auth, deployment, PR #173 theme) does not apply here and must not be added to satisfy it.

## Capability Proven End-to-End

A coding-agent author runs `node spike/run.mjs --fixture views` and gets one measurement row plus A11YNode-style JSON from a fixture, then opens a throwaway local page that renders those nodes as positioned ARIA elements and records a click as a fixture tap.

That path is fixture file → serializer → locked hash → token estimate → `spike/MEASUREMENTS.md` row → local page. It is the whole stack this phase is allowed to prove.

## What this skeleton is not

- Not a product app.
- Not a database. There is no read and no write to a database.
- Not a deployable Android app. No Gradle module, no `android/`, no manifest, no `AccessibilityService`, no `isAccessibilityTool`.
- Not a UI themed from PR #173. The page may be ugly. Product accent `#ff6b35` and overlay accent `#ff8c00` are not used.
- Not the phone projector, not the MCP server, and not a module `android/` or `vendor/fsb/` may import.
- Not a network client. Nothing phones home.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Framework | None. Node built-in ESM (`.mjs`) and one plain HTML page | The spike is a harness. An Android app, Compose, or a web framework would become the product. |
| Data layer | JSON fixtures under `spike/fixtures/`. No database | Measurements must run with no device and no server. |
| Auth | None | No account, no pairing, no OAuth. Those are later phases. |
| Deployment target | None. Local command only | This run does not deploy. The page binds `127.0.0.1` and is not a hosted app. |
| Directory layout | `spike/` only | `android/` and `vendor/fsb/` are not created here and must not import `spike/`. |
| Serializer | Local script emits A11YNode-style JSON from fixtures | Per D-02. Do not vendor the FSB extension. Do not clone `fullselfbrowsing/FSB`. |
| Ref hash | `windowId\|resourceId\|className\|normalizedText`, sha256 of that key | Locked hash. Bounds and ancestor path are tie-breakers only. No vendor hash. |
| Tokens | `chars-div-4`, labeled `estimate` | No model API. Do not block on a key. |
| Live devices | Identity via `adb devices` / `getprop` only, or a written GAP | A UI dump can include passwords. This spike must not read passwords. |
| Visual language | Ugly local page. System sans, black border, no brand orange | Per D-09. Design tokens start with the first real screen in Phase 3. |

## Stack Touched in Phase 1

- [x] Throwaway harness a person can run with `node spike/run.mjs --fixture views`
- [x] One fixture serialized to A11YNode-style JSON
- [x] One measurement row (tokens, fidelity, latency, ref stability)
- [x] One local page that renders positioned ARIA nodes and records a fixture tap
- [ ] Project scaffold for a product app — forbidden this phase
- [ ] Routing for a product — forbidden. The page has three local routes only: `/`, `/snapshot.json`, `/tap`
- [ ] Database — forbidden. No read, no write
- [ ] Product UI wired to an API — forbidden
- [ ] Deployment — forbidden. No Fly app, no `fly deploy`, no Play, no APK

## Out of Scope (Deferred to Later Slices)

- Product UI and PR #173 tokens (Phase 3).
- Vendoring `fsb-mcp-server` (Phase 2).
- Unmodified FSB as a required driver. The harness logs `unmodified FSB pass not run` and still exits.
- An on-device AccessibilityService, `adb forward` as a product hop, and in-process read latency. A live tree dump is refused because it can read passwords.
- Grammar changes. Default is `grammar_change: none` unless `MEASUREMENTS.md` records a measured reason. Fixture emptiness is not that reason.
- Screenshot size, OAuth, the relay, the vault, and distribution.

## Subsequent Slice Plan

Later phases may read `spike/MEASUREMENTS.md` and `spike/fixtures/`. They must not import `spike/` as a module, must not treat this page as the design source, and must not treat Node-built-in choices here as the product stack. The product stack remains the one in `.planning/research/STACK.md`, and it starts when those phases start.

- Phase 2: Vendored hub seam on loopback. Reads the grammar line. Does not import `spike/`.
- Phase 3: Nearby phone, including the Kotlin projector and the safety rails. May read fixture JSON. Does not import `spike/`.
- Phases 4–7: Remote phone, vault, capabilities, distribution. None of them extend this page into the product.
