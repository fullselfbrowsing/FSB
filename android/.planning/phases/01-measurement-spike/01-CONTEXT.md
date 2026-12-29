# Phase 1: Measurement spike - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning

<domain>
## Phase Boundary

A throwaway harness records tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap. It is not the product. `android/` and `vendor/fsb/` do not import it. It does not declare `isAccessibilityTool`. It does not set the visual language.

This phase delivers `spike/MEASUREMENTS.md` and fixture JSON a later projector can read. It does not install the phone app, vendor the MCP server, or open a pull request against `fullselfbrowsing/FSB`.

</domain>

<decisions>
## Implementation Decisions

### Harness shape
- **D-01:** The spike lives in `spike/` only. It is not a Gradle product module and not a dependency of `android/` or `vendor/fsb/`.
- **D-02:** Build a local serializer that emits A11YNode-style JSON and a local page that renders positioned ARIA nodes with click forwarding. Do not vendor the FSB extension into this repo to make the spike run.
- **D-03:** If the published FSB extension is already installed, one live pass may be recorded. If it is not, log "unmodified FSB pass not run" and still exit. Do not clone `fullselfbrowsing/FSB` for this phase.

### Measurement when no device is attached
- **D-04:** Ship fixture trees for Views, Compose with `testTagsAsResourceId`, Compose without it, Flutter-empty, WebView, one game-empty, and a RecyclerView scroll-and-return. Live Pixel and Samsung rows are filled only if those devices are attached.
- **D-05:** A missing device is a written gap in `spike/MEASUREMENTS.md`. It does not block the phase and it does not delete the spike from the milestone.
- **D-06:** Token counts use a method named in the table. If no model API is available, use a documented local estimate and label it as an estimate. Do not block on an API key.

### Ref scheme
- **D-07:** Measure the locked hash: window id, resource id, class name, normalized text or content description. Ancestor path and bounds are tie-breakers only. Do not adopt a vendor hash to make the table look good.
- **D-08:** A grammar change is allowed only as a written reason in `MEASUREMENTS.md` before Phase 2 freezes fixtures and before Phase 3 commits the projector. Default is to keep FSB's grammar.

### Visual language
- **D-09:** The spike page may be ugly. Do not apply PR #173 tokens. Do not treat the spike as a design surface.

### Claude's Discretion
- Serializer language and the exact local page stack, as long as the page is throwaway and stays inside `spike/`.
- How click forwarding is stubbed when no phone is attached. A recorded fixture tap is enough.
- Column layout of `MEASUREMENTS.md`, as long as tokens, fidelity, latency, and ref stability are separate and a missing device is a logged gap rather than a blank success.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope
- `.planning/ROADMAP.md` — Phase 1 goal, success criteria, and the rule that the spike is not imported by `android/` or `vendor/fsb/`
- `.planning/REQUIREMENTS.md` — `RD-SPIKE`
- `.planning/PROJECT.md` — repo boundary, log-and-continue, grammar lock
- `.planning/sources/architecture.md` — "The mirror page is a validation harness, not the product"
- `.planning/research/SUMMARY.md` — Phase 1 exit criteria and the pitfalls this phase must avoid

### Design and server, read so this phase does not absorb them
- `.planning/research/STACK.md` — design tokens and the clone pin. This phase copies neither.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None. The repository has a README and planning docs only. Do not import code from `fullselfbrowsing/FSB`.

### Established Patterns
- Planning docs are committed in this repo. No Co-Authored-By trailer.
- A missing device is a log line, not a blocker.

### Integration Points
- Later phases may read `spike/MEASUREMENTS.md` and fixture JSON. They must not import `spike/` as a module.
- Phase 2 must not start until any grammar change, if one exists, is written in `MEASUREMENTS.md`.

</code_context>

<specifics>
## Specific Ideas

The architecture's exit bar is filtered snapshots under about 1,000 tokens on mainstream apps, and hashed refs that survive a scroll-and-return on a RecyclerView, or a documented reason the grammar must change. If the devices are absent, the documented reason is the gap log, not a guessed grammar change.

</specifics>

<deferred>
## Deferred Ideas

- Product UI and PR #173 tokens — Phase 3, with the first real screen.
- Vendoring `fsb-mcp-server` — Phase 2.
- Unmodified FSB as a required driver — not this phase's exit. A live pass is optional evidence.

</deferred>

---
*Phase: 01-measurement-spike*
*Context gathered: 2026-12-01*
