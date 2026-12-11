---
phase: 74-compiler-parity-and-two-read-pilot
status: human_needed
score: 2/3 requirements addressed
---

# Phase 74 pilot verification

| Requirement | Status | Evidence |
|---|---|---|
| PILOT-01 | Passed | Offline runs over 1,308 registered reads produced byte-identical results and 375 compilable candidates. |
| PILOT-02 | Passed | The recipe parity tests run in extension validation. Both recipe definitions regenerate from the shipped handlers and match their fixture requests and results. |
| PILOT-03 | Pending signed-in verification | Wikipedia article sections passed through T1b in an earlier packaged build. Jira and Asana have two-page fixture parity and Chrome runner options for a future authorized session. |

The public results are in [the build-scoped evidence ledger](../../../catalog/capability-read-evidence.ndjson). Stack Overflow returned forbidden on that public run. The current build has no live result.

## Deferred live check

The runner opens disposable Chrome and waits for the operator to sign in directly. It requests one visible record per page, uses the first cursor for the second call, and checks that both calls took the recipe route and returned distinct records. It prints a redacted verdict.

| Pilot | Arguments after the local extension ZIP |
|---|---|
| Asana projects | `--asana-pilot <numeric-workspace-gid>` |
| Jira Cloud issues | `--jira-pilot <https://tenant.atlassian.net>` |
| Bitbucket code search hotfix | `--bitbucket-pilot <local JSON file>` |

The selected workspace needs two visible projects or issues. The Bitbucket hotfix check reads `workspace` and `search_query` from a private local JSON file and requires matches in two distinct file paths. It verifies both page-two parameters on the existing handler route. The recipe pilot still needs Jira or Asana. Run the script from an interactive terminal when live verification resumes. Both pilots retain legacy handlers for rollback.
