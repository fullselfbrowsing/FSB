# Medium viewer-scoped read review

Batch base `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The audit reports all three operations as pending T1a reads with compiler reason `unsupported-request`. The existing Medium compiler supports one fixed GraphQL document per invocation. These handlers need a successful viewer lookup before sending the data query.

## Reviewed request and response contracts

The descriptors accept only an optional integer `limit` from 1 through 50, with default 20. The handler sends `ViewerIdQuery` with empty variables to `https://medium.com/_/graphql`. It obtains a nonempty `viewer.id` from the response and uses that identifier for the second request. Both requests use the same selected tab, browser cookies, JSON headers, the corresponding `graphql-operation` header, and a singleton GraphQL batch. The read requests carry no XSRF header or exported bearer credential.

| Held slug | Follow-up request | Existing successful result |
| --- | --- | --- |
| `medium.get_reading_list` | `ReadingListQuery` sends `viewerId` and `limit` to `getPredefinedCatalog` with the fixed `READING_LIST` selector. | `data.getPredefinedCatalog`, including rendered post fields and `itemsConnection.paging.count`. A null catalog is accepted. The response supplies no viewer identity or continuation. |
| `medium.list_followers` | `FollowersQuery` sends `userId` and `paging.limit` to `user(id:)` and selects `followersUserConnection`. | `data.user`, including the queried user's ID, the followers, and the returned `pagingInfo.next`. |
| `medium.list_following` | `FollowingQuery` sends `userId` and `paging.limit` to `user(id:)` and selects `followingUserConnection`. | `data.user`, including the queried user's ID, the followed accounts, and the returned `pagingInfo.next`. |

The social connections expose a possible next page in the legacy result. Their input schemas give callers a single bounded page and expose no page or cursor parameter. The selected fields contain content, profile summaries, and paging metadata. They have no session credentials.

The reviewed [legacy handler](../../../catalog/handlers/medium.js) is pinned at the batch base with blob `15f2f0f0094c4abbb1efbb55745aebab995cc72c`. The exact second-stage query documents are pinned to OpenTabs snapshot `4b17021637d2cac12b8d84d21c40e765aa7b85e9` in [get-reading-list.ts](../../../vendor/opentabs-snapshot/plugins/medium/src/tools/get-reading-list.ts), [list-followers.ts](../../../vendor/opentabs-snapshot/plugins/medium/src/tools/list-followers.ts), and [list-following.ts](../../../vendor/opentabs-snapshot/plugins/medium/src/tools/list-following.ts). The vendored adapter gets its viewer ID from Apollo state and caches it. The shipped legacy handler uses a fresh viewer query. Medium's archived OAuth2 reference covers a different API and supplies no contract for these browser queries. [Vendored Medium transport](../../../vendor/opentabs-snapshot/plugins/medium/src/medium-api.ts) · [Medium OAuth2 reference](https://github.com/Medium/medium-api-docs)

## Hold and verification

The selected-tab and origin checks guard each request individually. An account change within that origin can still leave the second request carrying the first request's viewer ID while the browser uses the new session. The social responses identify the queried account, which does not establish the active session's identity. The reading-list response contains no owner field. The pinned queries and singleton batch contract supply no way to confirm the acting viewer in the second response without changing the request. All three slugs remain held pending a supported account-binding contract.

Local Node 20.20.2 checks reproduced both requests with the default and limit bounds, the exact vendored query documents, and first-page response envelopes. The synthetic social responses included next-page metadata and each call stopped after the data request. Wrong-origin and cross-origin navigation checks stopped before the out-of-scope request. Denied, missing, and error-bearing viewer responses stopped before the data request. Data-request errors propagated as failure. A synthetic same-origin account change demonstrated why the active viewer cannot be inferred from a successful second response. All nine local diagnostic cases passed. The existing pilot and release-audit suites passed 52 tests combined, and the conformance check passed 686 contracts and 35 descriptor overrides.
