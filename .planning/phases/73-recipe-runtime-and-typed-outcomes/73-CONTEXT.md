# Phase 73 Recipe runtime and typed outcomes

**Mode** Autonomous
**Depends on** Phase 72 browser baseline

<domain>

Introduce the execution contract required by the two-read recipe pilot. This phase limits runtime changes to the shared stack and keeps existing recipe versions and handler routes usable.

</domain>

<decisions>

- Accept new recipe grammar only for bundled definitions. Continue reading versions 1 and 2.
- Support structured JSON and explicit per-call pagination. Cursor values come from validated caller inputs and result projections. This phase makes a single bounded request per capability invocation.
- Apply the typed outcomes at routing boundaries without changing the status/result contract handlers receive internally. Use actual HTTP status or a transport classification, and preserve existing policy and already-specific failures.
- Keep historical readiness categories for callers that consume them. Add an evidence-derived execution status and use it to avoid advertising blocked operations as invocable.
- Treat current Chrome evidence separately from deterministic fixture parity and historical Node smoke.

</decisions>
