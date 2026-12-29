# Phase 1: Measurement spike - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 1-Measurement spike
**Areas discussed:** Harness shape, Missing device, Token counting, Ref scheme, Visual language

[--auto] Selected all gray areas: Harness shape, Missing device, Token counting, Ref scheme, Visual language.

---

## Harness shape

| Option | Description | Selected |
|--------|-------------|----------|
| Local serializer and page in `spike/` | Throwaway, not a product module, no FSB clone | ✓ |
| Vendor the FSB extension into this repo | Makes the unmodified-FSB pass easy and violates the repo boundary | |
| Skip the harness and write the table from the architecture doc | No measurement, only a paraphrase | |

**User's choice:** [auto] Local serializer and page in `spike/` (recommended default)
**Notes:** A live pass through the published extension is optional evidence, not the exit.

---

## Missing device

| Option | Description | Selected |
|--------|-------------|----------|
| Fixture trees plus a logged gap | Phase still exits | ✓ |
| Block until a Pixel and a Samsung are attached | Violates log-and-continue | |
| Invent live numbers | Dishonest | |

**User's choice:** [auto] Fixture trees plus a logged gap (recommended default)
**Notes:** Do not delete the spike from the milestone because the devices are absent.

---

## Token counting

| Option | Description | Selected |
|--------|-------------|----------|
| Named local estimate, labeled as an estimate | Does not block on an API key | ✓ |
| Block until a model API key exists | Stops the milestone | |
| Omit token counts | Drops the exit criterion | |

**User's choice:** [auto] Named local estimate, labeled as an estimate (recommended default)

---

## Ref scheme

| Option | Description | Selected |
|--------|-------------|----------|
| Measure the locked hash | Window id, resource id, class, normalized text | ✓ |
| Adopt a vendor hash so the table looks stable | Forbidden by the pitfalls research | |

**User's choice:** [auto] Measure the locked hash (recommended default)

---

## Visual language

| Option | Description | Selected |
|--------|-------------|----------|
| Ugly page, no PR #173 tokens | Spike is not a design surface | ✓ |
| Apply the product theme now | Pulls design into a throwaway page | |

**User's choice:** [auto] Ugly page, no PR #173 tokens (recommended default)

---

## Claude's Discretion

- Serializer language and local page stack, inside `spike/` only.
- How a tap is stubbed when no phone is attached.
- Column layout of `MEASUREMENTS.md`.

## Deferred Ideas

- Product UI and PR #173 tokens — Phase 3.
- Vendoring the MCP server — Phase 2.
- Unmodified FSB as a required driver — not this phase's exit.
