# Batch 11 scheduling, events, and marketplaces

The batch started at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The before and after audits preserve the same 1,166 baseline reads and all 686 prior active recipes. Of the 39 assigned reads, 16 gained active recipes with synthetic fixture parity and a resolvable legacy handler. The audit now reports 702 active baseline reads and 464 remaining. The batch leaves browser verification and handler retirement for the later browser phase.

## Operation results

| App | Newly active recipes | Pending reads |
| --- | --- | --- |
| Calendly | `get_current_user`, `get_event_type`, `get_organization`, `get_organization_statistics`, `get_user_busy_times`, `get_user_permissions`, `list_calendar_accounts`, `list_event_types`, `list_scheduled_events` | None |
| Stack Overflow | `get_answer`, `get_tag_info`, `list_questions`, `list_tags`, `list_unanswered_questions` | `get_question`, `get_question_answers`, `get_similar_questions`, `search_questions` |
| Tinder | None | `get_current_user`, `get_fast_match_count`, `get_fast_match_preview`, `get_recommendations`, `get_user`, `list_matches` |
| Etsy | None | `get_listing`, `list_orders`, `search_listings` |
| Eventbrite | None | `get_event`, `list_orders`, `search_events` |
| Grubhub | None | `get_restaurant`, `list_orders`, `list_restaurants` |
| StubHub | None | `get_listing`, `list_orders`, `search_events` |
| Ticketmaster | `get_event`, `search_events` | `list_orders` |

Operation names in the table use their app prefix, including `stackoverflow.` for Stack Overflow.

- Calendly uses the pinned first-party browser contract. The selected tab performs the root bootstrap, keeps CSRF in page scope and issues the account-scoped GET. Fixtures cover both listing pages, omitted filters, permission failures, and the legacy rollback. Event type ID zero now binds `/0` in both paths, matching the vendored URL template. [Calendly API authentication](https://developer.calendly.com/docs/authentication/overview) · [Vendor contract manifest](../../../catalog/recipe-vendor-contracts.json)
- Stack Overflow uses the pinned public document routes. The answer recipe allows the same-origin share redirect, checks the canonical question URL and selects the requested answer. The recipe rejects zero because legacy builds the bare `/a/` path. Question detail and question answers still need evidence for the ID-only URLs with the legacy manual redirect policy. Search and similar questions accept advanced search syntax that can select account data, such as Saves and watched tags. These callers still need an equally scoped contract. [Answer share links](https://meta.stackoverflow.com/questions/251505/how-do-you-deep-link-to-an-answer) · [Question canonicalization](https://meta.stackoverflow.com/questions/336781/why-does-stack-overflow-redirects-from-incomplete-question-urls-to-complete) · [Search syntax](https://stackoverflow.com/help/searching)
- Ticketmaster uses event detail and search document routes and reuses the existing projections. Neither operation exposes pagination. The held order operation returns `ticketmaster-order-parser-unavailable`. My Tickets requires a signed-in consumer session and the available partner reads use a different authorization scope. The pinned OpenTabs `list-orders.ts` metadata uses an inert transport. [My Tickets](https://help.ticketmaster.com/hc/en-us/articles/9787464969873-Where-can-I-view-my-ticket-purchases) · [Partner API](https://developer.ticketmaster.com/products-and-docs/apis/partner/) · [Third-party Integration API](https://developer.ticketmaster.com/products-and-docs/apis/3rd-party-integration-api/)
- The held operations in the other five apps have per-slug authorization and contract records. [Tinder](batch-11-tinder.md) · [Etsy](batch-11-etsy.md) · [Eventbrite](batch-11-eventbrite.md) · [Grubhub](batch-11-grubhub.md) · [StubHub](batch-11-stubhub.md)

## Verification

- Node 20.20.2 cohort generation checked 699 reviewed recipes. Extension packaging generated 708 recipes, 2,319 descriptors, and 124 handler mirrors.
- `npm run validate:extension` passed under Node 20.20.2, including conformance, fixture replay and observation checks.
- Focused Node 20.20.2 run passed 63 tests across fetch, interpreter, pilot, schema, router, head handlers, release audit, recipe path guard and schema lock.
- The regenerated audit verified that each newly active slug has fixture parity and a legacy handler. The pinned baseline digest and prior cohorts matched the handoff.
- Tinder's optional readiness-report check passed 42 assertions and failed the matching Chrome runtime-stamp assertion on the pinned base. The hold commit only records evidence.
- The serial `npm test` run passed on Node 24.14.1 with exit code 0. The test runner held the shared suite locks and checked port 7226 before starting.
- On the combined milestone candidate, cohort generation checked 784 reviewed recipes. Packaging, extension validation and 96 focused Node 20.20.2 tests passed. The candidate audit moved from 771 to 787 active baseline reads. It retained every prior active recipe and the same 1,166-read baseline.
