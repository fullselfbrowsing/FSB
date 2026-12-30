# Batch 04 mail, notes, and account content

The batch started at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The starting audit identified 40 assigned reads with `inBaseline` true and `recipeActive` false. One now has an active recipe, fixture parity, and legacy rollback. The audit retains all 686 prior active baseline reads and the original 1,166-read baseline. There are 687 active baseline recipes and 479 pending reads across 91 apps.

| App | Migrated | Held | Evidence |
| --- | --- | --- | --- |
| Outlook | 0 | 11 | [Mailbox, user, tenant, and Graph permissions](79-BATCH-04-OUTLOOK.md) |
| OneNote | 0 | 8 | [User, tenant, and notebook scope](79-BATCH-04-ONENOTE.md) |
| Teams | 0 | 4 | [Consumer Graph support and selected account scope](79-BATCH-04-TEAMS.md) |
| Google Drive | 0 | 6 | [Implicit GAPI account and drive scope](79-BATCH-04-GDRIVE.md) |
| Notion | 0 | 4 | [Unverified workspace binding and POST contracts](79-BATCH-04-NOTION.md) |
| LinkedIn | 0 | 5 | [Ambient member and mailbox scope](79-BATCH-04-LINKEDIN.md) |
| Bluesky | 0 | 1 | [Anonymous AppView search destination and pagination](79-BATCH-04-BSKY.md) |
| TikTok | 1 | 0 | [Pinned profile document contract](../../../catalog/recipe-vendor-contracts.json) |

## Exact operation results

- Outlook held `outlook.get_attachment_content`, `outlook.get_calendar_view`, `outlook.get_current_user`, `outlook.get_event`, `outlook.get_message`, `outlook.list_attachments`, `outlook.list_calendars`, `outlook.list_events`, `outlook.list_folders`, `outlook.list_messages`, and `outlook.search_messages`.
- OneNote held `onenote.get_current_user`, `onenote.get_notebook`, `onenote.get_recent_notebooks`, `onenote.get_section`, `onenote.get_section_group`, `onenote.list_notebooks`, `onenote.list_section_groups`, and `onenote.list_sections`.
- Teams held `teams.get_conversation_details`, `teams.get_current_user`, `teams.list_conversations`, and `teams.read_messages`.
- Google Drive held `gdrive.get_current_user`, `gdrive.get_file`, `gdrive.get_storage_quota`, `gdrive.list_files`, `gdrive.list_permissions`, and `gdrive.search_files`.
- Notion held `notion.get_database`, `notion.getSpaces`, `notion.loadPage`, and `notion.search`.
- LinkedIn held `linkedin.get_conversation_messages`, `linkedin.get_current_user`, `linkedin.get_mailbox_counts`, `linkedin.get_user_profile`, and `linkedin.list_conversations`.
- Bluesky held `bsky.search_posts`.
- TikTok migrated `tiktok.get_user_profile`. The selected tab issues one bounded same-origin GET for the normalized username and returns the established user and stats projection. Fixtures cover sparse defaults, status and shape failures, response truncation, redirect handling, consent denial, origin mismatch, and the cohort switch back to T1a. [Reviewed recipe](../../../catalog/recipes/cohorts/tiktok.get_user_profile.json) · [Pinned vendored tool](../../../vendor/opentabs-snapshot/plugins/tiktok/src/tools/get-user-profile.ts)

## Validation

- Node 20.20.2 cohort generation and verification passed for 684 reviewed recipes. The extension package contains 693 recipes, 2,319 descriptors, and 124 mirrored handlers.
- Node 20.20.2 extension validation passed, including 46 recipe-pilot tests and 22 observation, release-audit, and pagination tests.
- Eleven additional Node 20.20.2 suites passed. The first run reproduced a stale Hacker News readiness fixture at the pinned base. The fixture now stamps the active T1b tier.
- The packaged audit verified the original baseline digest and recalculated the activation delta. It reports zero verified reads for the current browser build and zero eligible legacy handler retirements. Live vendor and signed-in browser checks are deferred.
- Full `npm test` passed on Node 24.14.1 under the shared repository and port 7226 test locks.
