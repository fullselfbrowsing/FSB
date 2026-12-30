# Batch 03 Office files and publishing

The audit at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426` identified 40 assigned reads with `inBaseline` true and `recipeActive` false. Three now have active recipes, fixture parity, and legacy rollback. The batch retains all 686 prior active reads and the original 1,166-read baseline. The new coverage is 689 of 1,166, with 477 reads pending across 91 apps.

| App | Migrated | Held | Evidence |
| --- | ---: | ---: | --- |
| Word | 0 | 11 | [Graph account, document, and drive review](79-BATCH-03-MSWORD.md) |
| Excel | 0 | 10 | [Graph account and workbook review](79-BATCH-03-EXCEL.md) |
| PowerPoint | 0 | 10 | [Graph account, drive, and item review](79-BATCH-03-POWERPOINT.md) |
| Medium | 0 | 3 | [Viewer and session continuity review](79-BATCH-03-MEDIUM.md) |
| Mastodon | 1 | 1 | [Status visibility and home timeline OAuth](79-BATCH-03-MASTODON.md) |
| Wikipedia | 2 | 0 | [Featured-date and summary-title paths](79-BATCH-03-WIKIPEDIA.md) |
| Asana | 0 | 1 | [Workspace argument and continuation review](79-BATCH-03-ASANA.md) |
| Threads | 0 | 1 | [Thread identity, response, and transport review](79-BATCH-03-THREADS.md) |
| **Total** | **3** | **37** | |

## Operation results

- Word held `msword.get_active_document`, `msword.get_current_user`, `msword.get_drive`, `msword.get_file_content`, `msword.get_item`, `msword.list_children`, `msword.list_permissions`, `msword.list_recent_documents`, `msword.list_shared_with_me`, `msword.list_versions`, and `msword.search_files`.
- Excel held `excel.get_current_user`, `excel.get_range`, `excel.get_table_columns`, `excel.get_table_rows`, `excel.get_used_range`, `excel.get_workbook_info`, `excel.list_charts`, `excel.list_named_items`, `excel.list_tables`, and `excel.list_worksheets`.
- PowerPoint held `powerpoint.get_current_user`, `powerpoint.get_drive`, `powerpoint.get_item`, `powerpoint.get_thumbnails`, `powerpoint.list_children`, `powerpoint.list_permissions`, `powerpoint.list_recent`, `powerpoint.list_shared_with_me`, `powerpoint.list_versions`, and `powerpoint.search_files`.
- Medium held `medium.get_reading_list`, `medium.list_followers`, and `medium.list_following`.
- Mastodon migrated `mastodon.get_status` and held `mastodon.list_timeline`.
- Wikipedia migrated `wikipedia.get_featured_content` and `wikipedia.get_page_summary`.
- Asana held `asana.list_users_for_workspace`.
- Threads held `threads.get_thread`.

The three Office reviews share one disposition for Graph authorization. The selected tab's origin does not prove that its cached Graph credential belongs to the active account and tenant. The current helper also returns the bearer from the page to the legacy handler. The evidence covers default drives, explicit drives and items, active SharePoint documents, and the four retired recent and shared-item reads. The Office batch added no new Graph credential transport.

Live vendor and signed-in browser verification remain deferred. The audit reports zero reads verified for the current browser build and zero handler retirements eligible.

## Validation

- Node 20.20.2 regenerated and checked 686 compiler-generated cohort recipes. Packaging produced 695 recipes and 2,319 descriptors and refreshed 124 handler mirrors.
- Node 20.20.2 extension validation passed for all 689 migration contracts and 35 descriptor overrides, including 47 recipe pilot tests and 22 observation, release-audit, and pagination tests.
- Twelve focused Node 20.20.2 suites passed all 77 TAP tests. They cover fetch, interpreter, router, schema, path guards, legacy handlers, recipe generation, and the migration audit. Nine further suites passed their consent, audit-log, provenance, and capability routing checks.
- The separately invoked readiness report passed 42 checks. Its existing Hacker News runtime-stamp check failed because the fixture uses T1a for an active T1b recipe. The Office retired-route checks passed.
- The before-and-after audits verified the fixed baseline digest, all 686 prior active recipes, and legacy rollback on each of the three new activations.
- The serialized full `npm test` run on the batch branch passed with exit code 0 on Node 24.14.1 and npm 11.19.0. The run held the shared port 7226 test locks.

## Shared milestone merge

Batch 03 merged locally at `806b63207521d64b4d3f5a180f38082aae517d81`. The merged audit rose from 768 to 771 active baseline reads with fixture parity and preserved all earlier activations. The three added operations retain legacy rollback. The merged catalog passed generation and extension validation for 771 contracts. The package contains 777 recipes, 2,319 descriptors, and 124 handler mirrors. Seven merged Node 20.20.2 suites passed 90 TAP tests.
