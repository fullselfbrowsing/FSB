# Batch 06 — Travel and local discovery

The handoff is based on `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. Its migration audit reports 686 active recipes with fixture parity in the pinned inventory of 1,166 reads. The batch assignment contains 40 baseline operations whose recipes were inactive at that commit.

## Airbnb

Migrated `airbnb.get_current_user`, `airbnb.get_header_info`, `airbnb.get_inbox_filters`, `airbnb.get_map_viewport_info`, `airbnb.get_message_thread`, `airbnb.get_user_thumbnail`, `airbnb.get_wishlist_items`, `airbnb.is_host`, `airbnb.list_wishlists`, and `airbnb.search_suggestions`.

Each recipe uses the shipped fixed operation name, persisted query hash, and web-client headers. It binds variables into the reviewed GET on the selected Airbnb origin and preserves the legacy projection. Fixture replay covers default variables, wishlist offset, denied consent, wrong tab origin, redirect rejection, and legacy rollback. [Vendored Airbnb transport](../../../vendor/opentabs-snapshot/plugins/airbnb/src/airbnb-api.ts) · [Shipped Airbnb handler](../../../catalog/handlers/airbnb.js)

`airbnb.list_message_threads` stays pending. The existing flow derives the selected user's identity from page state or a conditional Header request before the inbox GET. The vendored result contains `has_next_page`, and the existing arguments provide no continuation. Activation needs a bounded selected-viewer lookup and a reviewed continuation request and result. [Vendored message thread list](../../../vendor/opentabs-snapshot/plugins/airbnb/src/tools/list-message-threads.ts)

## Google Maps

`gmaps.get_place_details` uses the reviewed selected-tab document request and initialization-state projection. The fixtures exercise the fixed query selectors, malformed responses, redirects, scope denial, and the legacy rollback path.

- `gmaps.navigate_to_search`, `gmaps.search_nearby`, `gmaps.toggle_layer`, and `gmaps.zoom_map` change browser location in the vendored implementation. They need a separately authorized navigation contract.
- `gmaps.search_places` derives both coordinates from the selected tab when either argument is omitted, then constructs the first-party XSSI request. A future recipe needs a scoped viewport preflight and fixtures for both coordinates supplied, either omitted, missing page state, and denied scope.
- `gmaps.share_location` returns the raw selected-tab URL when it cannot derive a map center. It needs a reviewed Maps-document scope and a credential-safe fallback that preserves legitimate link results.

The evidence is the [vendored Maps transport](../../../vendor/opentabs-snapshot/plugins/google-maps/src/maps-api.ts) and [tool implementations](../../../vendor/opentabs-snapshot/plugins/google-maps/src/tools) from `4b17021637d2cac12b8d84d21c40e765aa7b85e9`. The [public Places API](https://developers.google.com/maps/documentation/places/web-service/place-details) uses a different route and response contract.

## Booking

`booking.get_property`, `booking.get_property_reviews`, `booking.search_destinations`, and `booking.search_properties` replay the first-party document GETs and legacy Apollo-cache projections. The fixtures exercise defaults, selected-tab authorization, response failure, and a second property-search page.

- `booking.navigate_to_property` and `booking.navigate_to_search` promise browser navigation. Their vendored implementations change `window.location.href`. The legacy document preview returns `navigated: false`. A separately authorized navigation contract is needed to preserve the declared behavior.

The evidence is the [vendored Booking tools](../../../vendor/opentabs-snapshot/plugins/booking/src/tools) and the [shipped Booking handler](../../../catalog/handlers/booking.js).

## Remaining apps

- Expedia holds six operations whose descriptors promise browser navigation. The shipped document projections only return preview URLs. [Expedia contract review](79-BATCH-06-EXPEDIA.md)
- KAYAK, Lyft, and OpenTable each hold three operations. Their evidence notes specify the supported route, authorization, and response contract needed for each operation. [KAYAK](79-BATCH-06-KAYAK.md) · [Lyft](79-BATCH-06-LYFT.md) · [OpenTable](79-BATCH-06-OPENTABLE.md)
- Tripadvisor holds one operation. The fixed opaque POST ID needs a pinned registration establishing a read-only query. [Tripadvisor contract review](79-BATCH-06-TRIPADVISOR.md)

## Integration verification

The regenerated audit confirms 15 new active baseline recipes with fixture parity and legacy rollback and 25 holds. All 686 previous active recipes retain their original cohort and rollback availability. The pinned inventory retains the same 1,166 slugs and digest. Active coverage is **701 of 1,166**. Browser evidence and handler retirement remain deferred.

Node 20.20.2 checked 698 generated recipe definitions, packaged 707 bundled recipes and 2,319 descriptors, validated the extension, and passed all 65 focused tests. Conformance checked 701 recipe contracts and 35 descriptor overrides. The focused suites covered runtime fetch, interpretation, recipe schema, routing, replay parity, release audit, legacy handlers, and the Maps, Lyft, and OpenTable readiness checks.

The KAYAK owner's optional readiness report reproduced the base's existing Hacker News assertion. The fixture provides a T1a observation for the active T1b route. [KAYAK verification detail](79-BATCH-06-KAYAK.md)

The full `npm test` suite exited 0 on Node 20.20.2 at batch commit `5d629e6b7`. The run held the shared full-suite locks and started with port 7226 free.

The serialized local milestone merge is `b6462ea97`. The combined branch passed cohort generation, packaging, extension validation, and all 84 focused tests on Node 20.20.2. Its audit rose from 730 to 745 active baseline recipes with fixture parity. All 15 Batch 06 additions retained legacy rollback.
