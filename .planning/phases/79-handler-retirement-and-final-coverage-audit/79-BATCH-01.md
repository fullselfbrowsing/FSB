# Batch 01 verification

Batch 01 reviewed the 39 operations marked `inBaseline: true` and `recipeActive: false` for Carta, Steam, Datadog, Grafana, Priceline, Vercel, Webflow and GitLab at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. Twenty-five reads migrated and 14 remain pending. The batch audit increased from 686 to 711 active recipes with fixture parity on the same 1,166-read baseline. All 25 new reads retain their legacy handlers. The audit still records zero current-build browser verifications and zero retirement candidates.

The shared vendor snapshot is [OpenTabs `4b17021637d2cac12b8d84d21c40e765aa7b85e9`](../../../vendor/opentabs-snapshot/PIN.md). The migration manifest and vendor contract manifest record the recipe cohorts, scope and contract sources.

## Migrated reads

| App | Operations | Fixture evidence |
|---|---|---|
| Carta | `carta.check_favourite`, `carta.get_company_profile`, `carta.get_inbox_count`, `carta.get_tasks`, `carta.list_accounts` | Session-scoped GETs on the exact `app.carta.com` tab with the shipped handler's headers. Projections drop the fields the handler drops. A Django error body beside valid data fails on both paths, because the handler now rejects such bodies for these five reads. Lookalike origins, consent and rollback are covered. Carta publishes no contract for these first-party routes. [Carta API authorization](https://docs.carta.com/api-platform/guides/guides/authorization/) |
| Steam | `steam.get_app_details`, `steam.get_app_user_details`, `steam.get_featured`, `steam.get_featured_categories`, `steam.get_popular_tags`, `steam.get_user_data`, `steam.search_store` | A reviewed `steam-store` response decoder reuses the handler projection. The fixtures cover app-keyed envelopes, the search `count` as a response-only argument, signed-in reads without session fields, and 401, 403, login redirects and HTML bodies. |
| Datadog | `datadog.get_service_dependencies`, `datadog.list_metric_tags`, `datadog.list_monitor_tags`, `datadog.search_services` | The service-dependency route and its `env` default come from Datadog's docs-site spec, pinned at [commit `7ca2996ae645`](https://raw.githubusercontent.com/DataDog/documentation/7ca2996ae645a8803d2cd82dd7bccc0f08f4577a/hugo/data/api/v1/full_spec.yaml), where the route is public beta. The two tag reads replay the shipped handler and pinned OpenTabs tools. A reviewed `datadog-web` decoder applies the handler's service filter to the fixed `page[size]=100` request. Fixtures cover path encoding, error envelopes, 401, 403, 429, off-site tabs and `..` segments. |
| Priceline | `priceline.search_airports`, `priceline.search_locations`, `priceline.search_points_of_interest` | Credential-free autosuggest GETs. The fixtures cover keyword path-segment encoding, city key combinations, the default limit, malformed rows, error bodies, HTML responses and redirects. |
| GitLab | `gitlab.get_issue`, `gitlab.get_merge_request_diff`, `gitlab.list_merge_requests`, `gitlab.list_projects` | The pinned GitLab OpenAPI v3 contract. Fixtures cover `group/sub/project` encoding, numeric IDs, every merge request filter, combined membership and ownership flags, and page two through `page` and `per_page`. The merge request `/changes` route is deprecated but still documented. [Merge requests API](https://docs.gitlab.com/api/merge_requests/) |
| Webflow | `webflow.get_workspace_billing`, `webflow.get_workspace_entitlements` | A reviewed `webflow-dashboard` decoder reuses the handler mapping, including the entitlement key fallback. An empty, `null` or 204 billing body maps to the free plan. A 2xx `{err, msg}` body, and a non-JSON billing body, fail closed. The legacy handler still maps them. |

The worktree commits were `62157da1b` (Carta), `2ff2f5a9e` (Steam), `13d141233` and `142d91295` (Datadog), `da898f3d5` (Priceline), `794e4abe1` (GitLab) and `a145860c7` (Webflow and Datadog decoders). The reviewed response decoder transport gained the `steam-store`, `webflow-dashboard` and `datadog-web` kinds, and its decoder input now carries the final URL. The compiler samples integer-or-string IDs as integers and accepts an opt-in alternation for adjacent boolean flags.

## Pending reads

| App | Operations | Evidence and disposition |
|---|---|---|
| Steam | `steam.get_app_reviews` | Valve deprecated the store `/appreviews` route. Its replacement runs on `api.steampowered.com` with different argument encoding and response fields. The legacy projection ignores the `success` envelope. [Deprecated reviews route](https://partner.steamgames.com/doc/store/getreviews) · [IUserReviewsService](https://partner.steamgames.com/doc/webapi/IUserReviewsService) |
| Datadog | `datadog.search_dashboards`, `datadog.search_dashboards_advanced` | The legacy handler sends a bare `GET /api/v1/dashboard` and ignores `query`, `limit` and `author_handle`. The handler needs a reviewed fix before a recipe can match it. |
| Datadog | `datadog.list_metrics` | The handler filters by prefix on the client and defaults `from` to one hour before the request. A template cannot express that default. |
| Datadog | `datadog.list_downtimes` | The handler sends `current_only` only when it is true. An optional template sends `current_only=false` for an explicit false. |
| Datadog | `datadog.get_trace` | The handler converts hex trace IDs to decimal. The v1 route is undocumented and the documented v2 route returns a different body. |
| GitLab | `gitlab.get_user_profile` | The presence of `username` selects `/users?username=` or `/user`, which return an array and an object. |
| GitLab | `gitlab.get_job_log` | The plain-text log is truncated at 256 KiB and still reported as success. No bounded decoder preserves that result. |
| Grafana | `grafana.get_dashboard`, `grafana.list_dashboards`, `grafana.query_metrics` | The handler pins `grafana.com`, which serves the Grafana Cloud API rather than an instance. No tenant binding covers stack hosts or self-hosted origins. Grafana has no `folder` search key, and documents `/api/ds/query` only as a POST with caller-defined queries. [Grafana HTTP API](https://grafana.com/docs/grafana/latest/developers/http_api/) |
| Vercel | `vercel.get_user` | The `/api/www/user` alias is absent from the pinned OpenAPI. The documented `/v2/user` returns a different shape. |
| Vercel | `vercel.list_deployments`, `vercel.list_projects` | The handler pages with `from`, which the pinned spec defines as a created-after or updated-after filter. Vercel's CLI pages with `until`. [Vercel REST API](https://vercel.com/docs/rest-api) |

## Steam reviews follow-up

`steam.get_app_reviews` now binds the documented Steamworks `GetAppReviews` method. The extension worker requires the selected Steam Store tab and makes the fixed public GET with credentials omitted. It preserves the language, sort, sentiment, page-size, and cursor inputs. Missing summary counts and the removed author game count use `null`. The dedicated cohort supports rollback to the handler, which uses the same public read. [Steamworks reviews API](https://partner.steamgames.com/doc/webapi/IUserReviewsService#getappreviews) · [Chrome extension network requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)

## Grafana metrics follow-up

`grafana.query_metrics` resolves the supplied UID or name to one visible Prometheus or Loki data source on the selected Grafana Cloud stack. The two execution tiers use the same data source lookup and read-only range query. The range defaults to the last hour, and the result contains time-series frames for the request’s single query. The dedicated cohort supports handler rollback. [Grafana data source API](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/api-legacy/data_source/#query-a-data-source) · [Time series frames](https://grafana.com/developers/dataplane/timeseries/)

## Verification

- Node 20.20.2 reproduced 708 cohort recipes from the merged sources with no diff, and conformance passed for 711 contracts and 35 descriptor overrides. Extension validation passed, including 59 pilot tests and 22 observation, audit and pagination tests. The focused capability, router, interpreter, fetch, schema, handler and phase-contract suites passed.
- The audit comparison checked the exact assigned slugs, the baseline digest, retention of all 686 prior active recipes, the 25 new legacy rollback routes, and no change to compiler results outside the batch.
- The optional standalone readiness-report test passed 42 checks and failed one on both the pinned base and the batch.
- Browser verification, live vendor calls, and handler retirement remain deferred.

The serial `npm test` run passed all 334 chain commands on Node 24.14.1 at `a145860c7`. Under Node 20.20.2 the chain stopped at `mcp-native-host-install`, whose production install check refuses a Node binary outside the Homebrew layout on macOS. Batch 05 recorded the same result.

The milestone merge at `fdacc1a54` retained the recipes from Batches 02, 03, 06, 07, 08, 09, 10 and 11. It passes the final URL to the reviewed decoder only for the Webflow and Datadog kinds. The merged tree passed Node 20 cohort generation for 809 recipes, packaging, extension validation, conformance for 812 contracts, 96 pilot tests and the focused capability suites. Its audit increased from 787 to 812 active baseline reads, with all 25 additions attributed to Batch 01.
