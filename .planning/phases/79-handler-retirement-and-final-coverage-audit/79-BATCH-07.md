# Batch 07 storefront and marketplace reads

The batch started from `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The pinned audit counted 686 active recipes with fixture parity among 1,166 baseline reads. The batch activated 20 of 40 assigned reads and held 20. The packaged audit counts 706 active reads with fixture parity. All 686 previously active reads and the exact 1,166-slug baseline are preserved. Each new recipe retains its legacy handler for rollback.

## Contract review

| App | Migrated slugs | Held slugs and evidence |
|---|---|---|
| eBay | `get_deals`, `get_seller_profile`, `get_watchlist`, `search_items`, `search_suggestions` | `get_current_user` reads the selected-page `GHpre` global in the vendored tool. The legacy FSB handler fetches homepage HTML. The exact raw HTML contract needs independent evidence. |
| Craigslist | `get_saved_search_counts` | `get_chat_messages`, `list_chat_conversations` need credentialed access to `capi.craigslist.org/web/v8/chat` from the selected account origin. The detail route also lacks read-state evidence. `get_current_user` expects WAPI JSON fields where the vendor tool reads the login cookie. `list_payment_cards`, `list_renewable_postings` have discrete collection GETs on WAPI and need supported cross-origin authorization. All vendor CAPI and WAPI requests fix `lang=en`. |
| Fiverr | `list_conversations`, `search_gigs` | `get_conversation` lacks read-state evidence for the cookie GET. The official inbox API has a distinct OAuth contract. `get_seller_profile` would accept a caller-selected top-level path without a seller prefix. `get_current_page_context`, `draft_message` use selected-page state in the vendored tool and homepage HTML in FSB. |
| Home Depot | None | `get_cart`, `get_saved_items`, `get_product`, `search_products`, `search_stores` need supported federation-host binding and parity. `get_store_context` needs a pinned homepage response contract. See [Home Depot review](79-BATCH-07-HOMEDEPOT.md). |
| Instacart | `get_cart`, `get_current_user`, `list_active_carts`, `list_addresses`, `list_orders` | `get_order` submits `order_delivery_id` in the shipped handler. The vendored tool uses `id` for the same persisted hash. |
| Domino's | `find_stores_by_address`, `get_category_products`, `get_menu_categories`, `get_product`, `search_address` | `get_deal` accepts a cart ID. Evidence for resolver immutability and selected-account cart binding is missing. See [Domino’s review](79-BATCH-07-DOMINOS.md). |
| Amazon | `get_product` | `search_products` has different query parameters in the published example. `list_orders` still needs evidence for the shipped authenticated order-history path and response. See [Amazon review](79-BATCH-07-AMAZON.md). |
| Walmart | `search_products` | None. |

The manifest pins the precise vendored and first-party sources for activated routes. The eBay and Fiverr contracts use the OpenTabs snapshot at `4b17021637d2cac12b8d84d21c40e765aa7b85e9`. Craigslist uses the same snapshot for the account GET and the exact CAPI/WAPI host and path variants. [Craigslist saved searches](https://www.craigslist.org/about/help/account/features/searches/) · [Fiverr Inbox API](https://www.fiverr.com/docs/inbox)

The shared storefront transport binds pinned GETs to the selected first-party origin, bounds response size, rejects redirects, and uses app-specific projections. Instacart fixes each persisted operation name, hash and header. Domino’s pins the exact vendored GraphQL query documents and binds only their declared variables. Consent checks and rollback run through the packaged router. [Instacart Connect API](https://docs.instacart.com/connect/api/)

## Offline verification

Node 20.20.2 checked 703 generated cohort recipes. Packaging produced 712 recipes and 2,319 descriptors, with 124 handler modules mirrored from source. Extension validation passed, including origin classification and conformance for 706 contracts. All 76 focused Node tests and the origin verifier tests passed. The standalone readiness report reproduced the same 42 passes and one Hacker News browser-stamp failure on the base and batch trees.

Signed-in browser runs and handler retirement remain deferred. The audit records zero browser-verified reads and zero retirement candidates for the packaged build.

The serialized milestone merge is `29df1ee2b`. The rebundled milestone passed extension validation and audited at 707 active baseline reads, including the Facebook Marketplace recipe from Batch 10. The audit run against the checked-out milestone produced the same results as the merge worktree.

The full `npm test` run passed on Node 20.20.2 with the shared test locks held. It completed with exit status 0 on the Batch 07 integration tree.
