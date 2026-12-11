---
phase: 79-handler-retirement-and-final-coverage-audit
status: gaps_found
---

# Migration coverage and handler retirement

The audit covers 129 applications and 2,319 descriptors. It counts 278 active recipe replacements with fixture parity among 1,166 baseline reads. The 80% target is 933 replacements, leaving 655 to reach the target.

The current runtime build has zero browser-verified reads and zero retirement candidates. Earlier browser observations remain in the ledger with their original build fingerprint. The audit records operation-level reasons for policy blocks, unavailable routes, and pending evidence. Live smoke, repeated observations on separate dates, and handler retirement remain deferred.

Regenerate the report locally with `node scripts/report-capability-migration-audit.mjs` after packaging the extension.

## Remaining offline work

| Status in the pinned baseline | Reads |
|---|---:|
| Recipe active with fixture parity | 278 |
| Candidate needs response and vendor contract review | 205 |
| Existing read needs a different recipe binding | 637 |
| Unavailable under current policy or transport support | 46 |

The report includes the compiler reason for each unmigrated operation. Keep the pinned denominator and review GET candidates for response parity before widening account-backed bindings.

## Final browser verification

Use the packaged archive to record public runs on separate dates. Complete either the Jira or Asana T1b pagination case with an authorized session. The inventory records the signed-in hotfix checks, including the separate Bitbucket code search pagination case. Record the build fingerprint, date, tier, case and outcome for each attempt. Keep signed-in arguments and response contents out of the evidence ledger.
