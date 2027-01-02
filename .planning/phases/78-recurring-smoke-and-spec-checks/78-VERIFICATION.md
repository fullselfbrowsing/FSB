---
phase: 78-recurring-smoke-and-spec-checks
status: human_needed
---

# Offline conformance and public smoke workflow

Extension validation checks 278 recipe contracts and 35 descriptor overrides. The importer preserves the reviewed overrides. Local tests catch drift in endpoints, methods, origin, and query parameters and verify a fresh catalog import.

The public smoke workflow packages the extension and runs the reviewed public cases in Chrome. It uploads redacted results and distinguishes retryable failures from unavailable reads. It requires an explicit repository setting and default-branch context. CI-01 awaits an enabled live run.
