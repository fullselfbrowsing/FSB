---
phase: 79-handler-retirement-and-final-coverage-audit
status: gaps_found
---

# Migration coverage and handler retirement

The audit covers 129 applications and 2,319 descriptors. It counts 493 active recipe replacements with fixture parity among 1,166 baseline reads. The full-coverage target leaves 673 replacements to implement. The baseline retains every operation from its original inventory.

The current runtime build has zero browser-verified reads and zero retirement candidates. Earlier browser observations remain in the ledger with their original build fingerprint. The audit records operation-level reasons for policy blocks, unavailable routes, and pending evidence. Live smoke, repeated observations on separate dates, and handler retirement remain deferred.

Regenerate the report locally with `node scripts/report-capability-migration-audit.mjs` after packaging the extension.

## Remaining offline work

| Status in the pinned baseline | Reads |
|---|---:|
| Recipe active with fixture parity | 493 |
| Candidate needs response and vendor contract review | 54 |
| Existing read needs a different recipe binding | 573 |
| Unavailable under current policy or transport support | 46 |

The report includes the compiler reason for each unmigrated operation. Keep the pinned denominator and review GET candidates for response parity before widening account-backed bindings.

## Offline follow-up

The follow-up enabled 38 reads across Bitbucket, Datadog, Netlify, PostHog, Reddit, Sentry, Webflow, and Zendesk. Three Zendesk ID routes became eligible after the compiler learned to preserve the literal `.json` suffix. Zendesk and Sentry authorize the bound request against the selected tenant origin. Reddit listing fixtures verify that the cursor returned for page one binds to the page-two request, and that a blank cursor starts at page one.

Normalized reads test their vendor response shape before projecting fields. Fixture replay covers error envelopes beside otherwise valid data, empty collections, and tenant origins. Webflow uses the existing dashboard contract recorded in the handler, with its separate public Data API documented as context. [Webflow Data API](https://developers.webflow.com/data/reference/rest-introduction)

The compiler moved 95 document and raw-text probes into the adapter backlog because their transport prefers a non-JSON response. Session bootstraps, HTML parsing, plain-text results, normalized caller input, and retired endpoints need their own request and response work. The remaining contracts include Vercel's older dashboard aliases and Webflow's billing and entitlements projections.

The next 41 migrations covered 11 npm reads, 24 LeetCode reads, five Figma reads, and Claude's organization list. npm fixtures cover scoped package paths, the website's fixed JSON header, and blank search input. LeetCode fixtures replay the existing named GraphQL queries with the same variables and session transport, including the nested filters for problem search. The runtime matches the query to the shipped handler before granting read consent. Figma and Claude fixtures cover the normalized response fields and vendor error envelopes. [npm scopes](https://docs.npmjs.com/about-scopes/)

Successful session fixtures moved 13 apparent GET candidates into the adapter backlog. These operations in ChatGPT, Claude, Docker Hub, and Figma issue a follow-up request once the initial session or organization response contains usable data.

The full-coverage batch added 99 reads. Retool gained 25 tenant-bound reads, Meticulous gained 21 named GraphQL reads, Terraform gained 19 JSON:API reads, Medium gained 12 single-query reads, CircleCI gained 11 reads with project and page-token binding, and Bluesky gained 11 reads on its anonymous public AppView. Fixture replay checks the approved request paths, session transport, parameters, and response shapes. [CircleCI pagination](https://circleci.com/docs/guides/toolkit/api-developers-guide/#pagination) · [Bluesky AppView](https://docs.bsky.app/docs/api/app-bsky-feed-get-feed) · [Terraform JSON:API](https://developer.hashicorp.com/terraform/cloud-docs/api-docs)

Nine Hacker News recipes use the existing bundled HTML parser after a bounded, same-origin GET. The fixtures cover page-one defaults, page-two requests, profile whitespace, malformed and oversized documents, and the packaged router. The decoder returns parsed results and preserves typed HTTP failures.

The next batch migrated the remaining 23 PostHog reads. Project and organization list routes keep the selected tab's existing context lookup. The current-organization read resolves the organization ID through the signed-in user endpoint and uses the explicit organization route. Project reads use the canonical `/api/projects/` prefix. The fixtures exercise scope selection, error responses from the first request, and page-two offset binding. [PostHog API schema](https://app.posthog.com/api/schema/?format=json) · [PostHog route migration](https://posthog.com/docs/api/state-dependent-requests)

Five Reddit reads migrated in the same batch. The profile and flair recipes preserve name prefixes and the existing response fields. The subreddit listing defaults to the popular feed and passes the returned cursor into a second packaged invocation. [Reddit API reference](https://www.reddit.com/dev/api/)

The audit records a source disposition for each of the 46 unavailable reads. Eleven ClickUp reads lack supported session authentication and five previously used endpoints are retired. The remaining 30 need a confirmed transport or response parser. Each still counts toward the 100% target.

Terraform plan downloads need a verified redirect path, and the documented state-version listing uses workspace and organization names. Three legacy CircleCI job endpoints use project slugs and job numbers where the current Cloud reference uses a job ID. Medium's three viewer-scoped operations require a preceding viewer request. [Terraform plans](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/plans#retrieve-the-json-execution-plan) · [Terraform state versions](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/state-versions#list-state-versions-for-a-workspace) · [CircleCI API v2](https://circleci.com/docs/api/v2/)

## Final browser verification

Use the packaged archive to record public runs on separate dates. Complete either the Jira or Asana T1b pagination case with an authorized session. The inventory records the signed-in hotfix checks, including the separate Bitbucket code search pagination case. Record the build fingerprint, date, tier, case and outcome for each attempt. Keep signed-in arguments and response contents out of the evidence ledger.
