# Batch 08 verification

Batch 08 reviewed the 39 operations marked `inBaseline: true` and `recipeActive: false` for its eight assigned apps at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. Seven reads migrated and 32 remain pending. The audit increased from 686 to 693 active recipes with fixture parity on the same 1,166-read baseline. All seven new reads retain their legacy handlers. The audit still records zero current-build browser verifications and zero retirement candidates.

The shared vendor snapshot is [OpenTabs `4b17021637d2cac12b8d84d21c40e765aa7b85e9`](../../../vendor/opentabs-snapshot/PIN.md). The migration manifest and vendor contract manifest record the recipe cohorts, scope and contract sources.

## Migrated reads

| App | Operations | Fixture evidence |
|---|---|---|
| Panda Express | `pandaexpress.find_restaurants`, `pandaexpress.get_product_modifiers`, `pandaexpress.get_restaurant`, `pandaexpress.get_restaurant_menu` | Credential-free public GETs, store and menu projections, search defaults, slug precedence and external reference fallback, malformed responses, denied consent and tab drift. The public routes have no pagination parameters. |
| Yelp | `yelp.autocomplete`, `yelp.get_business`, `yelp.search_businesses` | Selected-tab GETs, bounded decoding of the embedded search and business data, legacy omission of blank filters, rejection of invalid path segments, denied consent and out-of-scope tabs. Search uses the first response’s offset and page size to request page two. |

The Panda Express and Yelp worktree commits were `cfd7fc0f6` and `221804d53`. The batch shares the existing reviewed response decoder transport and keeps per-app endpoint, argument and authorization checks.

## Pending reads

| App | Operations | Evidence and disposition |
|---|---|---|
| Starbucks | `starbucks.get_cards` | The pinned `starbucks/src/tools/get-cards.ts` and its schema project stored-value numbers. A redacted projection would change the response contract. |
| Starbucks | `starbucks.navigate_to_checkout` | The pinned `navigate-to-checkout.ts` changes the selected tab’s location. The legacy handler probes the cart document and reports that it did not navigate. |
| Starbucks | `starbucks.price_order` | The pinned `price-order.ts` posts caller cart variables and returns an expiring pricing session. The contract leaves server-side quote creation unresolved. |
| Zillow | `zillow.get_market_overview`, `zillow.search_by_owner`, `zillow.search_for_rent`, `zillow.search_for_sale`, `zillow.search_foreclosures`, `zillow.search_new_construction`, `zillow.search_open_houses`, `zillow.search_recently_sold` | Fixtures verify property-only projections and page-two requests. The pinned `zillow-api.ts` and shipped handler use a cookie-bound search-state PUT. The market overview sends three such requests to obtain totals. The evidence leaves server-side effects unresolved. |
| Uber | `uber.get_current_user`, `uber.get_enabled_products`, `uber.get_membership`, `uber.get_past_activities`, `uber.get_product_suggestions`, `uber.get_travel_status`, `uber.get_upcoming_activities`, `uber.search_locations` | The pinned `uber-api.ts` and tools establish the private cookie-bound POST request and client projection. They leave server-side effects unresolved, and upcoming activities can return an untyped object. The published Riders API uses separate token-authenticated routes. [Uber Riders API](https://developer.uber.com/docs/riders/references/api) |
| DoorDash | `doordash.get_current_user`, `doordash.get_notifications`, `doordash.get_order`, `doordash.list_addresses`, `doordash.list_orders`, `doordash.list_payment_methods` | The pinned `doordash-api.ts` uses a shared private GraphQL POST with session cookies, CSRF, and a signed-in consumer preflight. Its named queries establish client behavior. The partner APIs cover separate routes. Consumer authorization parity and resolver effects remain unverified. Order detail can require several history calls. Payment instrument fields need a separately approved response contract. [DoorDash Marketplace API](https://developer.doordash.com/en-US/docs/marketplace/faq/getting_started/) |
| Chipotle | `chipotle.get_menu`, `chipotle.get_ordering_status`, `chipotle.get_preconfigured_meals`, `chipotle.get_restaurant` | The pinned `chipotle-api.ts` uses an application header and signed-in JWT for GETs to the separate services origin. The legacy path sends the application header alone. Their authorization parity remains unverified. |
| Uber Eats | `ubereats.get_menu` | The pinned consumer tool calls an inert helper. The Marketplace menu contract uses a merchant store ID, OAuth scope and a different response schema. [Marketplace menu](https://developer.uber.com/docs/eats/references/api/v2/get-eats-stores-storeid-menu) |
| Uber Eats | `ubereats.list_orders` | The inert consumer route declares recent orders with filters. The Marketplace contract retrieves one merchant order by ID. [Marketplace order](https://developer.uber.com/docs/eats/references/api/v2/get-eats-order-orderid) |
| Uber Eats | `ubereats.list_restaurants` | The inert consumer route declares delivery-address search. The Marketplace contract lists stores authorized for a merchant integration. [Marketplace stores](https://developer.uber.com/docs/eats/references/api/v1/get-eats-stores) |

Uber’s Consumer Delivery API requires account linking and grants wire specifications on a case-by-case basis. The browser transport contract for these three reads remains unverified. [Consumer Delivery API](https://developer.uber.com/docs/consumer-delivery/introduction)

## Verification

- Node 20.20.2 reproduced 687 cohort recipes and packaged 699 total recipes, 2,319 descriptors and 124 handler mirrors. Extension validation passed, including 49 pilot tests and 22 observation, audit and pagination tests. The focused run passed 63 tests.
- The audit comparison checked the exact assigned slugs, the baseline digest, retention of prior active recipes, and the seven new legacy rollback routes.
- The optional standalone readiness-report test passed 42 checks and failed one on both the pinned base and the batch. Its Hacker News fixture still expects T1a for a T1b recipe.
- Browser verification, live vendor calls, and handler retirement remain deferred.

The serial `npm test` run passed on Node 24.14.1. The release ZIP includes all seven recipe entries and the corresponding canonical legacy handlers.

The milestone merge retained the earlier Batch 02, Batch 07 and Batch 10 activations. The merged tree passed Node 20 cohort generation, packaging, extension validation and 81 focused tests. Its audit increased from 723 to 730 active baseline reads, with all seven additions attributed to Batch 08.
