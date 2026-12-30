# Batch 05 financial and dashboard reads

The batch started at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426` on the local integration branch `verified-app-apis/batch-05`. The pre-delegation audit selected the 40 assigned operations whose `inBaseline` flag was true and `recipeActive` flag was false. Each app owner reviewed the same commit in a separate worktree.

The integrated audit recorded **19 newly active reads with fixture parity and legacy rollback**, **21 held**, and **705 of 1,166** baseline reads active. All 686 prior active recipes retained their active status and rollback availability. The audit records 461 reads remaining across the milestone and zero retirement candidates. Browser evidence and handler retirement are deferred.

## Activated reads

| App | Exact slugs | Owner commit |
|---|---|---|
| Coinbase | `coinbase.get_asset_by_slug`, `coinbase.get_asset_by_symbol`, `coinbase.get_asset_by_uuid`, `coinbase.get_asset_categories`, `coinbase.get_asset_networks`, `coinbase.get_asset_price`, `coinbase.get_current_user`, `coinbase.list_portfolios` | `f019992d0b99df492daf7a70520d9317efc1366b` |
| YNAB | `ynab.get_current_user` | `fb7bbff3e7d09595a3040cff46d1d8d69e65851a` |
| New Relic | `newrelic.get_current_user`, `newrelic.get_dashboard`, `newrelic.get_entity`, `newrelic.list_accounts`, `newrelic.list_alert_policies`, `newrelic.list_dashboards`, `newrelic.list_entity_tags`, `newrelic.list_event_types`, `newrelic.list_nrql_conditions`, `newrelic.search_entities` | `059a5598542abf0832ab32a6623432fbec67b74d` |

The vendor contract manifest pins OpenTabs snapshot `4b17021637d2cac12b8d84d21c40e765aa7b85e9`. Coinbase uses fixed GraphQL documents, the first-party cookie session, and the legacy response mapper. YNAB uses the selected dashboard page and a fixed profile GET. The browser extracts the profile fields before returning them and keeps the session token inside the tab. New Relic uses fixed GraphQL documents with the existing first-party cookie transport. The entity search argument is a vendor filter, and the request keeps the selected fields and page cap. Tests replay a second page for each of its four cursor-based reads. [New Relic entity queries](https://docs.newrelic.com/docs/apis/nerdgraph/examples/nerdgraph-entities-api-tutorial/)

## Held reads

Paths under `vendor/opentabs-snapshot/plugins/` refer to the same pinned snapshot. AWS, Cloudflare, Netlify, Twilio, and Pinterest had zero activations and required no owner commit.

- `coinbase.compare_asset_prices` remains pending. The dynamically assembled comparison document in `coinbase/src/tools/compare-asset-prices.ts` declares string scalars where the fixed vendored documents use `Uuid` and `TickerSymbol`. The comparison scalar contract is unconfirmed.
- `coinbase.list_price_alerts` and `coinbase.list_watchlists` lack usable second-page request and result bindings in `coinbase/src/tools/list-price-alerts.ts` and `coinbase/src/tools/list-watchlists.ts`. The price-alert route uses only a first-page count and drops the cursor. The watchlist route returns connection edges without a cursor.
- `ynab.get_plan` POSTs `getInitialUserData` with device details to the write-capable catalog RPC. The effects of device registration are unverified. See `ynab/src/tools/get-plan.ts`.
- `ynab.get_account`, `ynab.get_month`, `ynab.get_transaction`, `ynab.list_accounts`, `ynab.list_categories`, `ynab.list_months`, `ynab.list_payees`, `ynab.list_scheduled_transactions`, and `ynab.list_transactions` request a full-history snapshot from the same `syncBudgetData` RPC used by writes. The public API has separate PAT or OAuth authorization. [YNAB API authentication](https://api.ynab.com/#access-token-usage)
- `aws.get_current_user` and `aws.list_regions` lack a proven bounded Console document GET. The loaded DOM and cookie sources in `aws-console/src/aws-api.ts` differ from the legacy HTML GET in profile field precedence and missing-region defaults. Official APIs have independent authentication and response shapes. [STS GetCallerIdentity](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html), [AWS Account ListRegions](https://docs.aws.amazon.com/accounts/latest/APIReference/API_ListRegions.html)
- `cloudflare.graphql_query` accepts a caller-supplied document and arbitrary variables, with no fixed operation or selected-account and zone proof in `cloudflare/src/tools/graphql-query.ts`. The public API has separate token scoping and can query multiple zones. [Cloudflare GraphQL limits](https://developers.cloudflare.com/analytics/graphql-api/limits/), [authentication](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/)
- `cloudflare.list_firewall_rules` targets the classic firewall rules endpoint, retired June 15, 2025. The successor changes action and priority semantics. [Cloudflare firewall rules upgrade](https://developers.cloudflare.com/waf/reference/legacy/firewall-rules-upgrade/)
- `netlify.get_env_var` and `netlify.list_env_vars` return contextual values directly. Both endpoints lack a metadata-only selector. Even variables marked secret can return unmasked development values, and removing the values breaks legacy result parity. [Netlify environment-variable OpenAPI](https://open-api.netlify.com/#tag/environmentVariables), [Secrets Controller policy](https://docs.netlify.com/build/environment-variables/secrets-controller/#environment-variable-secrets-policy)
- `twilio.get_current_user` needs a credential-bearing Console bootstrap followed by separately authorized REST access. The historical Console probe returned only an account SID. See `twilio/src/twilio-api.ts` and `twilio/src/tools/get-current-user.ts`. [Twilio Account API](https://www.twilio.com/docs/iam/api/account#fetch-an-account-resource)
- `pinterest.get_current_user` uses the cookie and CSRF-protected `ApiSResource/create` POST pinned in `pinterest/src/tools/get-current-user.ts`. Server-side effects remain unverified. The official GET uses separate bearer authorization and omits the legacy email field. [Pinterest Get user account](https://developers.pinterest.com/docs/api/v5/user_account-get/)

## Integration

The three owner commits were cherry-picked in the batch worktree. Coinbase and New Relic share the GraphQL compiler changes. The cohort generator and parity test harness were reconciled before catalog and extension mirror regeneration. The Coinbase origin check still pins the exact reviewed route after the handler moved that path into a constant. The baseline inventory, browser evidence ledger, and write activation policy were preserved.

## Node 20.20.2 verification

| Check | Result |
|---|---|
| `node scripts/generate-capability-cohorts.mjs` | Passed, 702 reviewed recipes checked |
| `npm run package:extension` | Passed, packaged 711 recipes and 2,319 descriptors |
| `npm run validate:extension` | Passed, including all 49 pilot tests and 22 observation, audit, and pagination tests |
| Focused recipe, router, fetch, interpreter, schema, handler, and audit suites | 68 tests passed |
| Origin classification, handler upgrades, and guarded writes | Passed |
| `node tests/t1-readiness-report.test.js` | 42 passed and one failed on both the pinned base and integration. Its Hacker News fixture stamps T1a, while the current recipe resolves to T1b. |
| `npm test` | Exit 1 under the shared port 7226 lock. The run stopped at `mcp-native-host-install.test.js` when the temporary-home installer returned `unavailable` instead of `installed`. The same assertion failed when run directly at the pinned base with Node 20.20.2. |
| Audit comparison | Passed, exactly 19 new baseline activations with fixture parity and legacy handlers. The baseline digest and prior active slugs match. |

AWS, Cloudflare, Twilio, and Pinterest owners each passed all 1,977 head-handler assertions at the base. Cloudflare also passed its packaged dashboard parity and compiler disposition tests. Twilio's synthetic route check observed zero transport calls. Pinterest passed its packaged parity test for the prior active recipes. Netlify passed 5,791 handler-upgrade assertions and synthetic request and response checks for both candidate routes.
