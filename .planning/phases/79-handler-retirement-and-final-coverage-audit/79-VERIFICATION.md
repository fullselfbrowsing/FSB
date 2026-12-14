---
phase: 79-handler-retirement-and-final-coverage-audit
status: gaps_found
---

# Migration coverage and handler retirement

The audit covers 129 applications and 2,319 descriptors. It counts 316 active recipe replacements with fixture parity among 1,166 baseline reads. The 80% target is 933 replacements, leaving 617 to reach the target.

The current runtime build has zero browser-verified reads and zero retirement candidates. Earlier browser observations remain in the ledger with their original build fingerprint. The audit records operation-level reasons for policy blocks, unavailable routes, and pending evidence. Live smoke, repeated observations on separate dates, and handler retirement remain deferred.

Regenerate the report locally with `node scripts/report-capability-migration-audit.mjs` after packaging the extension.

## Remaining offline work

| Status in the pinned baseline | Reads |
|---|---:|
| Recipe active with fixture parity | 316 |
| Candidate needs response and vendor contract review | 76 |
| Existing read needs a different recipe binding | 728 |
| Unavailable under current policy or transport support | 46 |

The report includes the compiler reason for each unmigrated operation. Keep the pinned denominator and review GET candidates for response parity before widening account-backed bindings.

## Offline follow-up

The follow-up enabled 38 reads across Bitbucket, Datadog, Netlify, PostHog, Reddit, Sentry, Webflow, and Zendesk. Three Zendesk ID routes became eligible after the compiler learned to preserve the literal `.json` suffix. Zendesk and Sentry authorize the bound request against the selected tenant origin. Reddit listing fixtures verify that the cursor returned for page one binds to the page-two request, and that a blank cursor starts at page one.

Normalized reads test their vendor response shape before projecting fields. Fixture replay covers error envelopes beside otherwise valid data, empty collections, and tenant origins. Webflow uses the existing dashboard contract recorded in the handler, with its separate public Data API documented as context. [Webflow Data API](https://developers.webflow.com/data/reference/rest-introduction)

The compiler moved 95 document and raw-text probes into the adapter backlog because their transport prefers a non-JSON response. Session bootstraps, HTML parsing, plain-text results, normalized caller input, and retired endpoints need their own request and response work. The remaining contracts include Vercel's older dashboard aliases, Webflow's billing and entitlements projections, and PostHog's deprecated `@current` organization route. [PostHog removal schedule](https://posthog.com/docs/api/state-dependent-requests)

## Final browser verification

Use the packaged archive to record public runs on separate dates. Complete either the Jira or Asana T1b pagination case with an authorized session. The inventory records the signed-in hotfix checks, including the separate Bitbucket code search pagination case. Record the build fingerprint, date, tier, case and outcome for each attempt. Keep signed-in arguments and response contents out of the evidence ledger.
