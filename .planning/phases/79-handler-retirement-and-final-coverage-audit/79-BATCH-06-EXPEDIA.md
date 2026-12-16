# Batch 06 Expedia evidence

The audit at `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426` reports six pending baseline reads with compiler reason `requires-non-json-response-adapter`. All six stay pending.

| Held slug | Reviewed vendored operation | Route |
|---|---|---|
| `expedia.navigate_to_hotel` | [navigate-to-hotel.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/navigate-to-hotel.ts) | `/Hotel-Search` |
| `expedia.search_activities` | [search-activities.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/search-activities.ts) | `/Activities-Search` |
| `expedia.search_car_rentals` | [search-car-rentals.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/search-car-rentals.ts) | `/Cars-Search` |
| `expedia.search_cruises` | [search-cruises.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/search-cruises.ts) | `/Cruise-Search` |
| `expedia.search_flights` | [search-flights.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/search-flights.ts) | `/Flights-Search` |
| `expedia.search_packages` | [search-packages.ts](../../../vendor/opentabs-snapshot/plugins/expedia/src/tools/search-packages.ts) | `/Vacation-Packages-Search` |

The vendored sources at the batch base were introduced by `f00d560f3c4353bd7c67c0bcf4f66e985a22ab5b`. Each descriptor promises browser navigation. Each vendored handler assigns `window.location.href` and returns `navigated: true`. The shipped T1a handler performs a same-origin document GET and returns `{search_url, navigated: false}` after checking for an HTML-like response. That projection contains no search results, availability, or pagination state. [Shipped Expedia handler](../../../catalog/handlers/expedia.js)

A migration to a read recipe needs an approved read contract and evidence for a bounded, selected-origin route. It also needs fixture-backed request, authorization, and result parity with that contract, including a second page if the approved contract is paginated. Preserving the existing navigation promise requires a separately authorized browser action. Reservation and purchase actions are outside this read batch.

The existing synthetic handler suite passed on Node 20.20.2 with 1,977 checks, including six Expedia route bindings, default arguments, the URL preview projection, and the non-HTML failure. [Handler fixture suite](../../../tests/capability-head-handlers.test.js)
