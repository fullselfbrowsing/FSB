---
phase: 79-handler-retirement-and-final-coverage-audit
status: gaps_found
---

# Migration coverage and handler retirement

The audit covers 129 applications and 2,319 descriptors. It counts 1,161 active recipe replacements with fixture parity among 1,166 baseline reads. The baseline retains every operation from its original inventory.

The current runtime build has zero browser-verified reads and zero retirement candidates. Earlier browser observations remain in the ledger with their original build fingerprint. The audit records operation-level reasons for policy blocks, unavailable routes, and pending evidence. Live smoke, repeated observations on separate dates, and handler retirement remain deferred.

Regenerate the report locally with `node scripts/report-capability-migration-audit.mjs` after packaging the extension.

## Remaining offline work

| Status in the pinned baseline | Reads |
|---|---:|
| Recipe active with fixture parity | 1,161 |
| Unavailable | 4 |
| Stays on its handler | 1 |

| Read | Why it remains | What would settle it |
|---|---|---|
| `etsy.list_orders` | The purchases page needs a signed-in account, and no public source shows where it holds the status of an order. | One look at a signed-in purchases page |
| `stubhub.list_orders` | The purchases page needs a signed-in account, and no public source shows the request or the fields of an order. | One look at a signed-in orders page |
| `kayak.get_price_alert` | No public source shows the answer for a saved alert. | A signed-in account with one saved price alert |
| `lyft.get_ride_estimate` | Lyft switched fare estimates off on its website, and no web request returns a pickup time. | A new route from Lyft |
| `discord.list_members` | Discord documents the member list for bots only, and nothing shows that it answers a user account. | One call as a member and one as an owner. Until then the old handler stays |

## Page-bound reads

The last pass moved 272 reads across 58 apps. A request template cannot express most of them, because the read needs a value that only the open page holds, several requests in a row, or data that the page has already loaded. Such a read declares its requests in the handler (`boundRead`). The dispatcher in `extension/utils/capability-bound-read.js` refuses any request outside that list, pins the read to the document that was checked for consent, and ends it after 27 seconds, before the MCP client gives up at 30. Both tiers run the same declared read, so the rollback switch only changes the route to it.

Tokens and cookies stay in the page. A read that belongs to an account compares the account that the tab shows with the one that answers, where the page names it, and refuses when they differ. The origin check judges these handlers by their declaration (`DECLARED_BOUND_READS`).

`catalog/recipe-vendor-contracts.json` names the evidence behind each route. Where vendors publish no contract, it comes from the vendor's own page scripts, public pages, archived answers and third-party clients at a pinned commit. Twenty-one reads rest on weak evidence, most of them in Excel and ChatGPT, and should be checked first.

Several vendors restrict automated access in their terms, Discord among them. The owner decides per vendor before a release.

## Active writes

Five writes in the catalog are active. The closing review found that the four Notion writes took the first account and workspace of a list whose order Chrome changes, so a page could land in the wrong workspace. They now use the workspace of the record they name, or the one the tab shows, and refuse when neither is proven. A save with an unknown outcome returns `RECOVERY_AMBIGUOUS` with the record ID instead of an ordinary failure. A database row with a value that cannot be stored is refused.

`slack.chat.postMessage` now sends only from the workspace in the tab. It probably cannot send at all: public evidence says that the page it loads holds no token. The browser pass has to settle whether it stays active.

The sections below record the earlier passes. Their counts of remaining reads were true at the time.

## Offline follow-up

The follow-up enabled 38 reads across Bitbucket, Datadog, Netlify, PostHog, Reddit, Sentry, Webflow, and Zendesk. Three Zendesk ID routes became eligible after the compiler learned to preserve the literal `.json` suffix. Zendesk and Sentry authorize the bound request against the selected tenant origin. Reddit listing fixtures verify that the cursor returned for page one binds to the page-two request, and that a blank cursor starts at page one.

Normalized reads test their vendor response shape before projecting fields. Fixture replay covers error envelopes beside otherwise valid data, empty collections, and tenant origins. Webflow uses the existing dashboard contract recorded in the handler, with its separate public Data API documented as context. [Webflow Data API](https://developers.webflow.com/data/reference/rest-introduction)

The compiler moved 95 document and raw-text probes into the adapter backlog because their transport prefers a non-JSON response. Session bootstraps, HTML parsing, plain-text results, normalized caller input, and retired endpoints need their own request and response work.

The next 41 migrations covered 11 npm reads, 24 LeetCode reads, five Figma reads, and Claude's organization list. npm fixtures cover scoped package paths, the website's fixed JSON header, and blank search input. LeetCode fixtures replay the existing named GraphQL queries with the same variables and session transport, including the nested filters for problem search. The runtime matches the query to the shipped handler before granting read consent. Figma and Claude fixtures cover the normalized response fields and vendor error envelopes. [npm scopes](https://docs.npmjs.com/about-scopes/)

Successful session fixtures moved 13 apparent GET candidates into the adapter backlog. These operations in ChatGPT, Claude, Docker Hub, and Figma issue a follow-up request once the initial session or organization response contains usable data.

The full-coverage batch added 99 reads. Retool gained 25 tenant-bound reads, Meticulous gained 21 named GraphQL reads, Terraform gained 19 JSON:API reads, Medium gained 12 single-query reads, CircleCI gained 11 reads with project and page-token binding, and Bluesky gained 11 reads on its anonymous public AppView. Fixture replay checks the approved request paths, session transport, parameters, and response shapes. [CircleCI pagination](https://circleci.com/docs/guides/toolkit/api-developers-guide/#pagination) · [Bluesky AppView](https://docs.bsky.app/docs/api/app-bsky-feed-get-feed) · [Terraform JSON:API](https://developer.hashicorp.com/terraform/cloud-docs/api-docs)

Nine Hacker News recipes use the existing bundled HTML parser after a bounded, same-origin GET. The fixtures cover page-one defaults, page-two requests, profile whitespace, malformed and oversized documents, and the packaged router. The decoder returns parsed results and preserves typed HTTP failures.

The next batch migrated the remaining 23 PostHog reads. Project and organization list routes keep the selected tab's existing context lookup. The current-organization read resolves the organization ID through the signed-in user endpoint and uses the explicit organization route. Project reads use the canonical `/api/projects/` prefix. The fixtures exercise scope selection, error responses from the first request, and page-two offset binding. [PostHog API schema](https://app.posthog.com/api/schema/?format=json) · [PostHog route migration](https://posthog.com/docs/api/state-dependent-requests)

Five Reddit reads migrated in the same batch. The profile and flair recipes preserve name prefixes and the existing response fields. The subreddit listing defaults to the popular feed and passes the returned cursor into a second packaged invocation. [Reddit API reference](https://www.reddit.com/dev/api/)

The audit records a source disposition for each of the 46 unavailable reads. Eleven ClickUp reads lack supported session authentication and five previously used endpoints are retired. The remaining 30 need a confirmed transport or response parser. Each still counts toward the 100% target.

Terraform plan downloads still need a verified redirect path and a reviewed projection of plan contents. [Terraform plans](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/plans#retrieve-the-json-execution-plan)

## Selected app batch

The fixtures check first-party request binding, normalized responses, and legacy rollback. Linear and Amplitude use fixed GraphQL documents. Dashboard routes bind to the selected first-party tab. Stripe also checks the selected merchant and test or live mode. Snowflake projects diagnostics and list data, with pagination checked across two synthetic pages.

| App | Migrated | Remaining |
|---|---:|---:|
| Linear | 28 | 0 |
| Stripe | 21 | 0 |
| Tumblr | 20 | 0 |
| MongoDB Atlas | 16 | 0 |
| Starbucks | 12 | 3 |
| Amplitude | 14 | 0 |
| Cloudflare | 12 | 2 |
| Hack2Hire | 14 | 0 |
| Lucid | 14 | 0 |
| Pinterest | 13 | 1 |
| ChatGPT | 0 | 13 |
| Discord | 0 | 13 |
| Redfin | 12 | 0 |
| Snowflake | 5 | 7 |
| Todoist | 12 | 0 |
| **Total** | **193** | **39** |

- **Starbucks** links to the payment-method page used by the wallet recipe, which validates the four-digit display field. The stored-value card read returns card numbers. The quote and checkout reads need review of order context creation and browser navigation. [Starbucks account menu](https://www.starbucks.com/rewards/mobile-apps/)
- **Cloudflare and Pinterest** still need decisions on Cloudflare’s caller-defined GraphQL operation, its retired firewall rules endpoint, and the side effects of Pinterest’s current-user POST. [Cloudflare API deprecations](https://developers.cloudflare.com/fundamentals/api/reference/deprecations/)
- **Snowflake** still needs verified account-origin binding for database browsing and search, schemas, tables, warehouses, shared objects, and saved queries. Those handlers use a session credential on an account-specific host.
- **ChatGPT and Discord** still need supported authorization that preserves the existing reads. ChatGPT’s export and API Conversations resource have different contracts. Discord requires OAuth2 or bot access for user-account automation. [ChatGPT data export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) · [OpenAI Conversations API](https://developers.openai.com/api/reference/resources/conversations) · [Discord automation policy](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots)

## Developer platforms and analytics

Batch 09 activated 23 of 40 assigned reads with fixture parity and legacy rollback. The remaining 17 have operation-level holds. [Batch 09 handoff](79-BATCH-09.md)

## Final batch integration

Batches 04 and 05 added one TikTok read and 19 Coinbase, New Relic, and YNAB reads. Batch 12 recorded 44 authorization holds. The GitLab profile follow-up preserves the signed-in profile and exact-username lookup variants, including the existing rollback. Datadog downtime fixtures preserve omission of the active-only filter when it is false or absent. [Batch 04](79-BATCH-04.md) · [Batch 05](79-BATCH-05-HANDOFF.md) · [Batch 12](batch-12-authorization-blockers.md) · [GitLab Users API](https://docs.gitlab.com/api/users/) · [Datadog Downtimes API](https://docs.datadoghq.com/api/latest/downtimes/get-all-downtimes/)

The full repository suite passed on the integrated batch and GitLab build at `e112d39d9` with Homebrew Node 24.14.1. The Datadog follow-up passed extension validation, conformance for 834 contracts, and 109 focused checks under Node 20. The final archive passed its integrity check.

The next offline pass migrated `datadog.list_metrics`. The recipe sends only the effective `from` timestamp through the existing Datadog dashboard session. The bundled decoder applies the same case-sensitive prefix filter. Fixtures cover an omitted timestamp, an explicit timestamp, zero, wildcard and case handling, and HTTP 403. [Datadog active metrics API](https://docs.datadoghq.com/api/latest/metrics/get-active-metrics-list/)

The Asana follow-up migrated `asana.list_users_for_workspace` on its documented workspace route. Fixture replay verifies the default and explicit result caps, forwarding a returned offset, and an error response. Cursor issuance by the initial live request remains open. [Asana workspace users](https://developers.asana.com/reference/getusersforworkspace)

CircleCI’s three job reads use the v2 project-slug and job-number routes documented in the Cloud guides. Job details accept a numeric `number` and a `project.slug`. Artifact and test reads return the existing first-page envelope, including any next-page token. Fixtures exercise the packaged router and cohort rollback. [CircleCI job details and artifacts](https://circleci.com/docs/guides/toolkit/api-developers-guide/#get-job-details) · [CircleCI test metadata](https://circleci.com/docs/guides/test/collect-test-data/#api)

GitLab’s job trace uses the same-origin project and job route. The recipe accepts plain-text traces up to the 4 MiB transport limit and returns at most 262,144 UTF-16 code units with a truncation flag. Fixtures cover JSON-shaped log lines, HTML and redirect rejection, permission and missing-job responses, and legacy rollback. [GitLab job traces](https://docs.gitlab.com/api/jobs/#retrieve-a-log-file-for-a-job)

All 116 focused checks passed under Node 20.20.2, and the full repository suite passed under Node 24.14.1. Extension validation and archive integrity passed for the 840-contract build.

The Datadog dashboard searches apply case-insensitive title and description matching and an optional exact author handle to the dashboard page returned by the existing GET. They cap the result at 25 by default and preserve dashboard fields. [Datadog dashboard list](https://docs.datadoghq.com/api/latest/dashboards/get-all-dashboards/)

Instacart’s order lookup uses the pinned `OrderDelivery` GET. Both paths bind the delivery ID to the `id` variable and use the existing order summary. [Pinned order lookup](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/instacart/src/tools/get-order.ts)

Temporal’s settings read uses the selected namespace’s `/api/v1/settings` path and returns the version and action flags. It accepts an optional matching namespace. Fixtures cover both supported tab origins, rejection of a different namespace before session access, and legacy rollback. [Temporal Cloud namespace access](https://docs.temporal.io/cloud/namespaces) · [Temporal UI route definitions](https://github.com/temporalio/ui/blob/main/src/lib/utilities/route-for-api.ts)

The 844-contract build passed 127 focused Node 20.20.2 checks, extension validation, and archive integrity.

Temporal workflow counts, listings, and event history now use the selected namespace on both recipe and fallback paths. Count and list forward the Visibility filter as a query parameter. History accepts the same workflow ID forms as the detail read and preserves the wait-for-new-events option with a 25-second browser deadline. Fixtures replay pagination for workflows and history, check namespace scope, and prove that an expired history request cancels. [Temporal Visibility](https://docs.temporal.io/visibility) · [Workflow Service routes](https://github.com/temporalio/api/blob/master/temporal/api/workflowservice/v1/service.proto)

The 847-contract build passed 127 focused Node 20.20.2 checks, extension validation, and archive integrity.

Google Analytics standard and realtime reports use the property selected in the tab on both recipe and fallback paths. The bridge checks the documented filter and sorting object shapes before calling the page-owned client. Fixtures verify report offsets, filters, projections, and rejection of an invalid filter or another property's ID. [Standard reports](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport) · [Realtime reports](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runRealtimeReport)

Coinbase watchlists and price alerts use the fixed viewer queries on the selected signed-in tab. Price alerts keep the existing first-page limit, default of 50, and total count. [Pinned watchlists query](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/coinbase/src/tools/list-watchlists.ts) · [Pinned price alerts query](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/coinbase/src/tools/list-price-alerts.ts)

The 851-contract build passed 128 focused Node 20.20.2 checks, extension validation, and archive integrity.

Vercel's deployment and project lists accept the prior page's numeric `pagination.next` as `until`. The lists keep the existing `from` filter and dashboard session scope. The project list returns project, repository, deployment, and pagination metadata. The current-user read preserves the browser endpoint and its wrapped and unwrapped profile forms. Both metadata projections apply to recipe calls and fallback handlers. [Deployment CLI request](https://github.com/vercel/vercel/blob/1171826449869b98c484b5932583f70cace3f924/internals/cli-core/src/commands/list/index.ts#L197-L218) · [Project CLI request](https://github.com/vercel/vercel/blob/1171826449869b98c484b5932583f70cace3f924/internals/cli-core/src/commands/project/list.ts#L350-L375) · [Pinned profile adapter](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/vercel/src/tools/get-user.ts)

The 854-contract build replayed two pages for each Vercel list and exercised both legacy fallbacks and metadata projections. Extension validation, archive integrity, and 130 focused Node 20.20.2 checks passed.

Figma's current profile, team list, team details, folder files, and recent files now bind each cookie-authenticated GET to the account in the selected tab. The page's account ID must agree with the explicit URL selection or the file browser preference. Team details require the requested team ID in the response. The same checks apply on the legacy path. [Figma account switching](https://help.figma.com/hc/en-us/articles/1500005165741-Switch-between-accounts) · [Pinned browser adapter](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/figma/src/figma-api.ts)

The 859-contract build passed extension validation, archive integrity, and 134 focused Node 20.20.2 checks. Figma fixtures cover multi-account responses, exact account and resource binding, navigation during a request, and HTTP rejection and retry timing. Signed-in browser behavior remains deferred.

Medium's reading list, followers, and following use a fixed viewer lookup followed by a query that selects the active viewer alongside the requested data. Both recipe and fallback reject missing or changed viewers, and the social reads also verify the requested user ID. The data query keeps the existing first-page scope and returns its paging metadata. [Pinned Medium read transport](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/medium/src/medium-api.ts) · [GraphQL root selections](https://spec.graphql.org/September2025/#sec-Executing-the-Root-Selection-Set)

Airtable's workspace list uses the account ID from the selected page for one same-origin GET. It rechecks the document and account before returning workspace and base metadata. Fixtures cover account switching, shared-page rejection, permission failures, and both execution paths. [Airtable account switching](https://support.airtable.com/articles/4491083270-adding-and-managing-airtable-account-details) · [Pinned workspace read](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/airtable/src/tools/list-workspaces.ts)

The 863-contract build passed extension validation, archive integrity, and 137 focused Node 20.20.2 checks.

Bitbucket's repository file read uses the selected tab's first-party session. Slash-named branches and tags resolve to a commit hash before the file request. The file response must be an attachment from the exact source URL. Fixtures cover empty, JSON and HTML files, directory listings, response limits, and Git LFS redirects. Both tiers use the same read. [Bitbucket source API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source/#api-repositories-workspace-repo-slug-src-commit-path-get) · [Atlassian ref guidance](https://community.atlassian.com/forums/discussion/1899723/bitbucket-rest-api-reference-branches-with-forward-slash-in-name)

Retool's resource lookup and list use the same tenant GET and return resource IDs, names, types, and other scalar metadata. The metadata projection excludes raw connection options in both tiers. The lookup returns a null resource for an absent ID. Retool now has recipe coverage for every read in the baseline. [Pinned resource lookup](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/retool/src/tools/get-resource.ts) · [Pinned resource list schema](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/retool/src/tools/schemas.ts#L184-L223)

The 865-contract build passed extension validation, archive integrity, and 139 focused Node 20.20.2 checks.

Stack Overflow question details and answer pages use anonymous GETs from the selected Stack Overflow tab. The response URL and document identify the requested question, and the answer read verifies the requested sort and page after a canonical redirect. Stack Overflow controls page size. Both tiers share the same transport and parser. Fixtures cover page two, zero answers, mismatched destinations and document IDs, and the 4 MiB response bound. [Canonical question URLs](https://meta.stackoverflow.com/questions/336781/why-does-stack-overflow-redirects-from-incomplete-question-urls-to-complete) · [Answer sort parameters](https://meta.stackexchange.com/questions/8211/what-are-the-hidden-features-of-stack-exchange/92504)

The 867-contract build passed extension validation, archive integrity, and 139 focused Node 20.20.2 checks.

Grafana dashboard details and lists bind their GETs to the selected Grafana Cloud stack in both tiers. Detail results must identify the requested dashboard UID. Search returns dashboard metadata and supports tag and limit filters. Numeric folder IDs bind directly, and a title must resolve to exactly one visible folder before the dashboard request. Fixtures cover a stack change between requests, denied access, ambiguous titles, response scope, and both dashboard schemas. [Grafana Cloud stack hosts](https://grafana.com/docs/grafana-cloud/platform/security-and-account-management/account-management/cloud-stacks/create-update-stacks/) · [Folder and dashboard search](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/api-legacy/folder_dashboard_search/)

The 869-contract build passed a fresh descriptor import, extension validation, archive integrity, and 140 focused Node 20.20.2 checks.

Netlify's environment variable lookup and list bind the team and optional site before requesting data from the selected Netlify tab. Both tiers return keys, scopes, deploy contexts, secret status, and update time. The page projects those fields before sending data back to the extension. Fixtures exercise unmasked values in development and other contexts, malformed responses, and mismatched tabs. [Netlify environment variable API](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/#environment-variables) · [Netlify Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller/)

Coinbase price comparison uses the same UUID and currency scalars as the existing single-asset price read. A fixed named query selects up to ten requested assets in one request. The decoder checks the returned UUIDs, prices, and quote currency in input order. Fixtures cover one, two, and ten assets, missing prices, mismatched assets and currency, and legacy rollback. Coinbase and Netlify now have recipe coverage for every read in the pinned baseline. [Pinned Coinbase price query](https://github.com/opentabs-dev/opentabs/blob/4b17021637d2cac12b8d84d21c40e765aa7b85e9/plugins/coinbase/src/tools/get-asset-price.ts) · [GraphQL field selection](https://spec.graphql.org/September2025/#sec--include)

The 872-contract build passed extension validation, archive integrity, and 141 focused Node 20.20.2 checks.

Terraform resolves the requested workspace ID to its workspace and organization names before listing state versions. Both tiers verify the workspace relationship on every version and check the requested page. The page returns serials, status, timestamps, version identifiers, and numeric pagination metadata. Fixtures exercise two pages and rejection of mismatched scope, permission failures, and transfer redirects. [Workspace lookup](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/workspaces#show-workspace) · [State version list](https://developer.hashicorp.com/terraform/cloud-docs/api-docs/state-versions#list-state-versions-for-a-workspace)

Stack Overflow's advanced search and similar-question search now call the two public Stack Exchange endpoints from the selected Stack Overflow tab with credentials omitted. The recipes and fallbacks enforce all requested tags while keeping the API's page boundaries and quota. Both tiers honor backoff independently for each method. Fixtures cover two pages, empty results, response scope and size, redirects, and deferred calls after throttling. Stack Overflow now has recipe coverage for every read in the pinned baseline. [Advanced search](https://api.stackexchange.com/docs/advanced-search) · [Similar questions](https://api.stackexchange.com/docs/similar) · [Rate limits](https://api.stackexchange.com/docs/throttle)

The 875-contract build passed deterministic recipe compilation, extension validation, archive integrity, and 143 focused Node 20.20.2 checks.

AWS account identity and the region list now use metadata from the selected Console document in both tiers. The reads support the primary, global, and regional Console hosts under `console.aws.amazon.com`. Fixtures verify the selected origin and document, account IDs and session ARNs, region opt-in fields, and malformed metadata. AWS now has recipe coverage for both reads in the pinned baseline. [Console endpoints](https://docs.aws.amazon.com/general/latest/gr/mgmt-console.html) · [AWS account identifiers](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-identifiers.html)

Fiverr page context returns the selected account, page origin and path, and title. Draft previews use that account as the sender and keep the recipient and body in the extension worker. Fixtures cover signed-out state, a changed document, invalid drafts, consent, and rollback. [Pinned page context tool](../../../vendor/opentabs-snapshot/plugins/fiverr/src/tools/get-current-page-context.ts) · [Pinned draft preview tool](../../../vendor/opentabs-snapshot/plugins/fiverr/src/tools/draft-message.ts)

The 879-contract build passed deterministic recipe compilation, extension validation, archive integrity, and 148 focused Node 20.20.2 checks.

eBay and Facebook now project the signed-in account identity from the selected document in both execution tiers. The fixtures cover a document change, signed-out state, consent denial, and field projection. Both apps have recipe coverage for all their pinned reads. [eBay account identity](https://www.ebay.com/help/account/changing-account-settings/changing-your-username?id=4198) · [Pinned Facebook profile tool](../../../vendor/opentabs-snapshot/plugins/facebook/src/tools/get-current-user.ts)

The 881-contract build passed extension validation, archive integrity, and 134 focused Node 20 checks.

Gemini projects the email and user ID from the selected Gemini app document, including account-indexed URLs. Home Depot reads store and ZIP selections from the experience context on the open storefront page. Both execution tiers use the selected document, and fixtures exercise absent state, changed documents, consent, and rollback. [Gemini web app](https://support.google.com/gemini/answer/13275745) · [Home Depot store settings](https://www.homedepot.com/c/FAQ)

The 883-contract build passed extension validation, archive integrity, and 133 focused Node 20 checks.

Gemini recent chats now come from the open sidebar, and conversation messages come from the open chat. Both execution tiers bind the selected document, preserve account scope in the listed URLs, and require an explicit conversation ID to match the open chat when one is provided. Fixtures cover cross-account links, a changed document, hidden content, and an empty app shell. [Gemini recent chats](https://support.google.com/gemini/answer/13666746)

The 885-contract build passed extension validation, archive integrity, and 131 focused Node 20 checks.

Amazon product search uses the bounded first-party storefront reader. It preserves keyword, department, sort and result-limit behavior and returns the parsed cards from the first page. Fixtures cover request encoding, default filters, result limits, challenge responses, and scope checks. [Amazon search and browse](https://digprjsurvey.amazon.com/csad/help/node/GSUNWNFT2ALMPR3L)

The 886-contract build passed extension validation, archive integrity, and 133 focused Node 20 checks.

Amazon order history uses the existing signed-in account GET with a separate rollback switch. Both tiers project each readable card independently and apply the status and limit to the first page. Fixtures cover duplicate IDs, confirmed empty results, consent, response limits, and rejection of sign-in forms and redirects. All three Amazon reads in the pinned baseline now have fixture parity. [Amazon account help](https://digprjsurvey.amazon.com/csad/help/node/TJxMd8vqN3YHz8DNEo)

The 887-contract build passed deterministic recipe compilation, extension validation, archive integrity, and 134 focused Node 20 checks. Signed-in response layouts and redirects remain deferred to browser testing.

Steam reviews use the public Steamworks GET from the extension worker after a Steam Store tab passes the consent and origin checks. Both execution tiers send the existing filters and opaque cursor in the documented request format. Fixtures cover two pages, the end of pagination, unavailable counts, rate limits, redirects, and a tab changing origin during the request. All nine Steam reads in the pinned baseline now have fixture parity. [Steamworks reviews API](https://partner.steamgames.com/doc/webapi/IUserReviewsService#getappreviews)

The 888-contract build passed deterministic recipe compilation, extension validation, archive integrity, and 139 focused Node 20 checks. Live Steam API requests through the packaged extension remain part of the final browser pass.

Grafana’s metrics read resolves one Prometheus or Loki data source and submits the read-only range query to the selected Cloud stack. Both tiers validate the requested time range and return only the matching time-series frames. Fixtures cover UID and name lookup, unsupported and ambiguous sources, in-band query errors, redirects, oversized responses, consent, stack changes, and rollback. All three Grafana baseline reads now have fixture parity. [Grafana data source API](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/api-legacy/data_source/#query-a-data-source)

The 889-contract build passed deterministic recipe compilation, extension validation, origin classification, archive integrity, and 139 focused Node 20 checks. Signed-in verification of the metrics query remains part of the final browser pass.

## Final browser verification

Use the packaged archive to record public runs on separate dates. Complete either the Jira or Asana T1b pagination case with an authorized session. The inventory records the signed-in hotfix checks, including the separate Bitbucket code search pagination case. Record the build fingerprint, date, tier, case and outcome for each attempt. Keep signed-in arguments and response contents out of the evidence ledger.
