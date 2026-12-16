# Batch 09 — Developer platforms and analytics

The batch started at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The assigned set is the 40 reads for these eight apps with `inBaseline` true and `recipeActive` false in the base audit.

The merged audit records 709 active reads with fixture parity, up from 686 across the pinned 1,166-read baseline. Each of the 23 additions retains a legacy handler. The baseline inventory and existing recipes were preserved. Seventeen assigned reads remain pending, and the milestone has 457 baseline reads left.

| App | Migrated | Held |
|---|---:|---:|
| Docker Hub | 9 | 0 |
| Google Analytics | 6 | 2 |
| Temporal | 4 | 4 |
| CircleCI | 1 | 3 |
| Bitbucket | 1 | 2 |
| Retool | 2 | 1 |
| Shopify | 0 | 3 |
| Terraform | 0 | 2 |
| **Total** | **23** | **17** |

## Operations and evidence

### Docker Hub

Migrated `dockerhub.get_current_user`, `dockerhub.get_repository`, `dockerhub.get_tag`, `dockerhub.get_user_profile`, `dockerhub.list_organizations`, `dockerhub.list_repositories`, `dockerhub.list_tags`, `dockerhub.search_catalog`, `dockerhub.search_repositories`. The pinned browser contract binds a first-party profile GET and a second GET in the selected tab’s isolated world. Request defaults, follow-up page or offset, and projected results are fixture-tested. The legacy route uses the same in-browser transport to keep the session bearer inside the tab. [Docker Hub API reference](https://docs.docker.com/reference/api/hub/latest/)

### Google Analytics

- Migrated `ganalytics.check_compatibility`, `ganalytics.get_active_property`, `ganalytics.get_current_user`, `ganalytics.get_metadata`, `ganalytics.list_accounts`, `ganalytics.run_batch_report`. Property-specific calls bind to the selected property. Metadata ID `0` remains supported, and the handler accepts the descriptor’s existing `category` argument. The account list replays a second page using the page-owned client.
- Held `ganalytics.run_report` and `ganalytics.run_realtime_report`. The legacy JSON filters and report ordering still need a typed, bounded contract for caller-supplied fields. [Analytics Data API](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties)

### Temporal

- Migrated `temporal.get_schedule`, `temporal.get_task_queue`, `temporal.get_workflow`, `temporal.list_schedules`. Fixed GETs derive the authorized namespace from the selected tab and validate the request before accessing the browser credential. The schedule list replays its returned page token. [Temporal Cloud namespaces](https://docs.temporal.io/cloud/namespaces)
- Held `temporal.count_workflows` and `temporal.list_workflows`. The visibility query language has no proven per-query work bound in the reviewed contract. [Temporal Visibility](https://docs.temporal.io/visibility)
- Held `temporal.get_workflow_history`. The published `wait_new_event` argument permits long polling and the reviewed contract does not establish a safe parity bound.
- Held `temporal.get_settings`. The published descriptor and vendored tool accept a namespace argument that the existing handler schema omits.

### CircleCI

- Migrated `circleci.list_pipelines`. Fixtures replay both pipeline routes, OAuth and GitHub App identifier formats, branch filtering, and the returned page token. [API v2](https://circleci.com/docs/api/v2/)
- Held `circleci.get_job`, `circleci.get_job_artifacts`, and `circleci.get_job_tests`. The legacy contract takes a project slug and job number. Current Cloud APIs use opaque job IDs or different identifier lookup contracts. Artifacts and tests also have different pagination and response envelopes. [API v2 specification](https://circleci.com/docs/api/v2/openapi.json) · [API v3](https://circleci.com/docs/api/v3/index.html)

### Bitbucket

- Migrated `bitbucket.search_code`. The first-party cookie-authenticated POST performs lexical search against the named workspace and its accessible repositories. Fixtures replay the response ID and cursor pair on page two. [Workspace code search](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-workspaces/#api-workspaces-workspace-codesearch-post)
- Held `bitbucket.get_file_content`. The source route may return a paginated directory or redirect LFS content to Atlassian Media. The legacy raw result and redirect behavior need further proof. [Source API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source/#api-repositories-workspace-repo-slug-src-commit-path-get)
- Held `bitbucket.get_pull_request_diff`. The documented 302 redirects to the repository diff for a revspec. The authenticated browser redirect target and raw body contract need proof. [Pull requests API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/#api-repositories-workspace-repo-slug-pullrequests-pull-request-id-diff-get)

### Retool

- Migrated `retool.get_app_docs` and `retool.list_components`. The reviewed vendored contract pins both tenant-relative GETs. Fixtures cover plain, empty and JSON documentation, and the component projection from the stored Transit state.
- Held `retool.get_resource`. The legacy result returns the full matched resource, including unrestricted environment options. The vendor contract provides no credential redaction guarantee for that result. [Resource configuration](https://docs.retool.com/data-sources/concepts/intro) · [REST API resource authentication](https://docs.retool.com/data-sources/guides/connect/rest)

### Shopify

Held `shopify.get_product`, `shopify.list_orders`, and `shopify.list_products`. Equivalent shop-scoped browser authorization and response contracts remain unproven. [Shopify hold record](79-BATCH-09-SHOPIFY.md)

### Terraform

Held `terraform.get_plan_json_output` and `terraform.list_state_versions`. The plan needs a verified authenticated redirect and safe response handling. The state list needs workspace binding and review of transfer URLs in the legacy response. [Terraform hold record](79-BATCH-09-TERRAFORM.md)

## Verification

- Node 20.20.2 passed MCP build, cohort generation and its deterministic check, extension packaging, and `npm run validate:extension`. The packaged catalog contains 715 recipes and 2,319 descriptors.
- The focused Node 20 runs passed 91 subtests across 21 files. They cover packaged invocation, rollback, request and result parity, consent, denied scopes, parsers, existing recipe schema and routing, and pagination.
- The serialized full `npm test` run passed on the Batch 09 integration branch under Node 24.14.1.
- The merge candidate against milestone commit `b6462ea97` passed generation, packaging, extension validation, and 110 focused Node 20 subtests. Its audit increased the combined milestone count from 745 to 768 across the same baseline.
- The standalone `t1-readiness-report.test.js` has one unchanged failure on the pinned base and Batch 09. Its Hacker News fixture stamps the older handler tier for a read that now resolves to a recipe.
- The audit confirmed no baseline slug changes, no prior recipe or vendor contract changes, and 23 newly active baseline reads with fixture parity and a legacy handler.

Browser observations and handler retirement remain deferred. The current build qualifies zero reads for retirement.
