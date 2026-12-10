---
phase: 76-opt-in-observation-and-drift-recovery
status: passed
---

# Local observation and drift verification

The Consent & Audit panel exposes opt-in controls for eligible exact origins. An authorized bundled read can record its operation, origin, timestamp, and bounded outcome. Revocation purges local records and a grant token prevents in-flight results from restoring them. Sensitive origins fail closed.

Fixtures cover response-shape drift, revocation races, and persisted-ID recovery constrained to the same reviewed operation, origin, path, and query. The replacement registry ships empty pending a vendor-specific proof. The design system, extension copy and localization gates pass.
