# Batch 02 collaboration and tenant reads

The batch started at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426` on `verified-app-apis/batch-02`. The packaged audit counts 702 active recipes with fixture parity and legacy rollback among 1,166 baseline reads, up from 686. All 16 new recipes are within the 39 assigned reads. The other 23 remain pending. The baseline digest, prior recipe payloads, descriptors, and execution policy matched the base.

| App | Migrated | Held | Owner commit and evidence |
|---|---|---|---|
| slack | None | `slack.conversations.list`, `slack.get_channel_info`, `slack.get_user_profile`, `slack.list_channels`, `slack.list_files`, `slack.list_members`, `slack.list_users`, `slack.read_messages`, `slack.read_thread`, `slack.search_messages` | `6869b8e29` · [Slack contract review](batch-02-slack.md) |
| airtable | `airtable.get_base_schema`, `airtable.get_field_choices`, `airtable.get_record`, `airtable.get_record_activity`, `airtable.list_records` | `airtable.list_workspaces` | `294afb78d` · [Airtable contract review](batch-02-airtable.md) |
| gdocs | None | `gdocs.get_current_user`, `gdocs.get_document`, `gdocs.get_document_text`, `gdocs.list_comments`, `gdocs.list_recent_documents`, `gdocs.search_documents` | `032f82e2f` · [Google Docs contract review](batch-02-gdocs.md) |
| confluence | `confluence.get_page`, `confluence.get_page_children`, `confluence.get_user_profile`, `confluence.list_comment_replies`, `confluence.list_pages` | None | `5c423901c` · [Confluence REST v2 children reference](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-children/) |
| figma | None | `figma.get_current_user`, `figma.get_team_info`, `figma.list_files`, `figma.list_recent_files`, `figma.list_teams` | `f41babdc1` · [Figma contract review](batch-02-figma.md) |
| reddit | `reddit.get_comment_thread`, `reddit.get_post`, `reddit.list_posts`, `reddit.list_user_content`, `reddit.search_posts` | None | `15742b844` · [Reddit API reference](https://www.reddit.com/dev/api/) |
| github | None | `github.issues.list` | `989525827` · [GitHub contract review](batch-02-github.md) |
| jira | `jira.list_priorities` | None | `a471cefa4` · [Jira priorities reference](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-priorities/#api-rest-api-3-priority-get) |

The Jira priorities and Confluence page-children recipes preserve their documented, deprecated GETs. The available replacements change the response or pagination contract. Confluence fixtures also cover selected-tenant requests, both comment types, and both page-list routes. Reddit listing fixtures replay the returned cursor. Airtable requests derive the application header and route scope from the same base ID. The Airtable descriptors expose no cursor input.

## Verification

All checks ran locally on Node 20.20.2. The packaged runtime build was `f0393a852d6d942f874ad1ac644ad406fe7957bec43b8c153cf211ac00e4dc3c`. Fixtures covered defaults, request and result parity, denied scope, errors, and second pages where the descriptor exposes pagination.

| Check | Result |
|---|---|
| `node scripts/generate-capability-cohorts.mjs` | Passed, 699 generated cohort recipes checked |
| `npm run package:extension` | Passed, 708 recipes and 2,319 descriptors packaged. Archive integrity passed. |
| `npm run validate:extension` | Passed, including conformance for 702 contracts and 35 descriptor overrides |
| Focused Node 20 tests | 80 passed across recipe, transport, routing, handlers, audit, observation and pagination suites |
| `node scripts/report-capability-migration-audit.mjs` | Passed. All prior activations remained active and every new activation has fixture parity and legacy rollback. |
| `npm test` | Passed with exit code 0 on Node 20.20.2 and npm 10.8.2 after installing a Node 20 build of the local SQLite dependency. |

The baseline full-suite attempt stopped when the native installer could not locate npm beside the standalone Node binary. The native-installer rerun passed all 2,297 checks after pairing Node 20 with npm 10.8.2 in the test worktree.

The first integrated full-suite run stopped when the showcase server loaded a SQLite module built for Node 24. A matching local Node 20 build passed the telemetry regression and the full rerun. The overlapping pretest attempt was stopped before the port-binding suites.

The standalone readiness test reported 42 passes and one failure on both the pinned base and this batch. Its Hacker News fixture expects T1a for `hackernews.get_story_comments`, which already resolves to T1b at the base.

The audit leaves 464 baseline reads pending. Browser evidence and handler retirement remain deferred.

## Milestone integration

Batch 02 merged locally as `5c66bfdc3`. The combined audit rose from 707 to 723 active baseline reads. The merged extension passed catalog generation, packaging, validation, and 71 focused Node 20 tests.
