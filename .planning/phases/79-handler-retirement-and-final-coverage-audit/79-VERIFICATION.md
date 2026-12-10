---
phase: 79-handler-retirement-and-final-coverage-audit
status: gaps_found
---

# Migration coverage and handler retirement

The audit covers 129 applications and 2,319 descriptors. It counts 56 active recipe replacements with fixture parity among 1,166 baseline reads. The 80% target is 933 replacements, leaving 877 to reach the target.

The current runtime build has zero browser-verified reads and zero retirement candidates. Earlier browser observations remain in the ledger with their original build fingerprint. The audit records operation-level reasons for policy blocks, unavailable routes, and pending evidence. Live smoke, repeated observations on separate dates, and handler retirement remain deferred.

Regenerate the report locally with `node scripts/report-capability-migration-audit.mjs` after packaging the extension.
