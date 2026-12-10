---
phase: 74-compiler-parity-and-two-read-pilot
status: human_needed
score: 2/3 requirements addressed
---

# Phase 74 pilot verification

| Requirement | Status | Evidence |
|---|---|---|
| PILOT-01 | Passed | Offline runs over 1,308 registered reads produced byte-identical results and 375 compilable candidates. |
| PILOT-02 | Passed | Five parity tests run in extension validation. Both recipe definitions regenerate from the shipped handlers and match their fixture requests and results. |
| PILOT-03 | Pending signed-in verification | Wikipedia article sections passed in packaged Chrome through the T1b recipe route. Jira has two-page fixture parity. Jira Cloud access is unavailable, so an authorized substitute can supply the signed-in T1b result. |

The public results are in [the build-scoped evidence ledger](../../../catalog/capability-read-evidence.ndjson). The repackaged extension reports Wikipedia article sections as verified and Jira search as unverified. Stack Overflow returned forbidden on this public run.

## Remaining check

Use an existing authorized account for a supported app with at least two visible records. Jira remains a fixture-tested candidate. If access becomes available there, use a Jira Cloud test workspace with at least two visible issues. The smoke runner opens disposable Chrome and waits for the operator to sign in directly. It requests one issue per page through `jira.search_issues`, uses the first cursor for the second call, and checks that both calls took the recipe route and returned distinct issues. It prints the verdict without account data.

Run `node scripts/capability-smoke.mjs dist/fsb-extension-v0.9.99.zip --jira-pilot https://<tenant>.atlassian.net` from an interactive terminal after packaging the current build.

A passing public and signed-in pilot closes PILOT-03 and enables the wider recipe migration. Vendor-confirmed audit repairs can proceed independently. Both legacy handlers remain available in the local branch. A pilot with an explicitly empty argument uses its handler before any recipe request.
