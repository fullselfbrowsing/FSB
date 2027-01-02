# Batch 10 media and account reads

Base `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The migration audit assigned operations with `inBaseline: true` and `recipeActive: false`. The vendored OpenTabs contract references below use [snapshot `4b17021637d2cac12b8d84d21c40e765aa7b85e9`](../../../vendor/opentabs-snapshot/PIN.md).

## Audit result

The batch reviewed 40 pending baseline reads. `facebook.search_marketplace` is the sole new active recipe with fixture parity and a retained legacy handler. The baseline remains 1,166 reads, active coverage increased from 686 to 687, and 479 reads remain pending across the milestone. Browser verification and handler retirement remain deferred.

| App | Migrated | Held |
| --- | ---: | ---: |
| Spotify | 0 | 11 |
| NotebookLM | 0 | 9 |
| Claude | 0 | 6 |
| Gemini | 0 | 4 |
| Instagram | 0 | 4 |
| Facebook | 1 | 1 |
| X | 0 | 2 |
| Target | 0 | 2 |
| **Total** | **1** | **39** |

## Instagram

The reviewed compiler candidates `instagram.search` and `instagram.search_users` use the shipped cookie GET to `/web/search/topsearch/` with a trimmed query and bounded projections. The vendored tools use `/api/v1/web/search/topsearch/` with additional context and Reel parameters, app and CSRF headers, and different result projections. Meta's documented account search uses the restricted Content Library corpus and different matching rules. [Selected handler](../../../catalog/handlers/instagram.js#L343) · [Vendored search](../../../vendor/opentabs-snapshot/plugins/instagram/src/tools/search.ts#L39) · [Vendored user search](../../../vendor/opentabs-snapshot/plugins/instagram/src/tools/search-users.ts#L17) · [Meta account search](https://developers.facebook.com/documentation/meta-content-library/content-library-api/guides/ig-accounts)

- `instagram.search_hashtags` stays pending. The handler strips the hash prefix and enforces the count locally. The vendored tag search forwards the query and count to a different authenticated route and reads a different response field. The public API documents exact hashtag ID and media lookups with app permissions. [Handler](../../../catalog/handlers/instagram.js#L397) · [Vendored tag search](../../../vendor/opentabs-snapshot/plugins/instagram/src/tools/search-hashtags.ts) · [Meta Hashtag Search](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/hashtag-search)
- `instagram.get_user_profile` stays pending. The handler extracts public profile HTML and checks username identity. The vendored tool reads authenticated JSON, and Meta Business Discovery targets professional accounts through a tokenized API. [Handler](../../../catalog/handlers/instagram.js#L238) · [Vendored profile](../../../vendor/opentabs-snapshot/plugins/instagram/src/tools/get-user-profile.ts) · [Meta Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery)

## Target

- `target.get_product` stays pending. The short TCIN URL and its matching embedded product data and redirect behavior lack a reviewed document contract. The vendored get tool uses Redsky with store and visitor context.
- `target.search_products` stays pending. The search document's embedded results and total, and its second-page `Nao` behavior, lack reviewed evidence. The vendored search tool queries the Redsky API with a different contract.

Target's documents describe visible product, search, and store information. The `__NEXT_DATA__` markup used by the local replay is synthetic. [Handler](../../../catalog/handlers/target.js#L332) · [HTML fixtures](../../../tests/capability-head-handlers.test.js#L1705) · [Vendored transport](../../../vendor/opentabs-snapshot/plugins/target/src/target-api.ts#L114) · [Target page guide](https://gfc.target.com/marketing/Module2-Transcript.pdf#page=1) · [Target availability help](https://www.target.com/help/article/000061976)

## Spotify

The five documented GETs below remain pending. The shipped transport obtains a Web Player bearer without proving the app grant, selected account, or required scopes. The vendored transport binds a credential from a different source. [Shipped transport](../../../extension/utils/capability-fetch.js#L5278) · [Vendored transport](../../../vendor/opentabs-snapshot/plugins/spotify/src/spotify-api.ts#L16) · [Spotify authorization](https://developer.spotify.com/personal/documentation/web-api/concepts/authorization) · [Spotify scopes](https://developer.spotify.com/personal/documentation/web-api/concepts/scopes)

| Held read | Request and response contract |
| --- | --- |
| `spotify.get_available_devices` | Playback-state grant and a devices array. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/get-a-users-available-devices) |
| `spotify.get_currently_playing` | Playback grant and a nullable item, with HTTP 204 for no content. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/get-the-users-currently-playing-track) |
| `spotify.get_playback_state` | Playback-state grant and the device and player state, with HTTP 204 for no content. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/get-information-about-the-users-current-playback) |
| `spotify.get_queue` | Playback-state grant and the current item and queue. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/get-queue) |
| `spotify.get_recently_played` | Recently-played grant and a cursor-specific page. The legacy handler accepts and forwards both cursor directions when supplied. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/get-recently-played) |

Six private GraphQL reads also remain pending. The reviewed helper documents deployment-dependent persisted hashes, with no underlying query documents or equivalent account grant. [Shipped operation bindings](../../../extension/utils/capability-fetch.js#L5349) · [Vendored GraphQL helper](../../../vendor/opentabs-snapshot/plugins/spotify/src/spotify-api.ts#L66)

| Held read | Parity gap |
| --- | --- |
| `spotify.get_album` | The web read returns one paginated GraphQL result. The public API has separate album and album-track reads. |
| `spotify.get_artist` | The overview query returns a different shape from the public artist object. |
| `spotify.get_current_user` | Two web queries return separate profile and account envelopes. The public profile has a different structure. |
| `spotify.get_playlist` | The web result uses offset and limit arguments. The public playlist metadata contract has no equivalent inputs. |
| `spotify.get_saved_tracks` | The private library result differs from the public `items` page under the `user-library-read` grant. |
| `spotify.search` | The private search envelope differs from REST, and the Personal Web API caps the page at 10 while the handler allows 50. [API reference](https://developer.spotify.com/personal/documentation/web-api/reference/search) |

## NotebookLM

The vendored app binds the browser request to the selected page's bootstrap. The shipped handler GETs a root or notebook document and extracts a bootstrap for the shared RPC transport without verifying the selected Google account. The documented Cloud option uses a licensed business account, OAuth and IAM, and project and location resource names with distinct response and pagination semantics. [Shipped bootstrap](../../../catalog/handlers/notebooklm.js#L213) · [Vendored browser contract](../../../vendor/opentabs-snapshot/plugins/notebooklm/src/notebooklm-api.ts#L30) · [Google Cloud notebook API](https://docs.cloud.google.com/gemini/enterprise/notebooklm-enterprise/docs/api-notebooks)

| Held read | Contract gap |
| --- | --- |
| `notebooklm.get_current_user` | The vendored tool reads selected-page identity. The shipped root document probe also returns a user ID. Account identity and projection parity are unresolved. |
| `notebooklm.get_notebook` | The detail and metadata RPC lacks a proven selected-account binding. |
| `notebooklm.get_notebook_guide` | The synthesis RPC describes AI generation. Passive read semantics and account binding are unproven. |
| `notebooklm.get_notes` | The timestamp-filtered notes RPC includes a sync token and needs selected-account binding. |
| `notebooklm.get_project_details` | Collaborator and sharing data require a proven selected-account binding. |
| `notebooklm.list_chat_sessions` | The bounded chat session ID list requires a proven selected-account binding. |
| `notebooklm.list_notebooks` | The recent notebook list requires a proven selected-account binding. |
| `notebooklm.list_sources` | Source metadata is projected from positional RPC fields under the unresolved account binding. |
| `notebooklm.navigate_to_notebook` | Vendored navigation changes the tab location. The shipped GET probe returns `navigated: false` based on HTTP status without verifying the notebook identity. [Handler](../../../catalog/handlers/notebooklm.js#L409) · [Vendored navigation](../../../vendor/opentabs-snapshot/plugins/notebooklm/src/tools/navigate-to-notebook.ts#L14) |

## Claude

The pending handlers resolve the first entry from `/api/organizations` and then issue an organization-scoped GET. The vendored source selects the active organization from browser state. Selecting the first membership can target a different account from the one shown in the tab. Switching the binding would change request and response parity for users with multiple organizations. `claude.list_organizations` was already active with fixture parity and legacy rollback at the pinned base. [Handler selection](../../../catalog/handlers/claude.js#L262) · [Vendored organization selection](../../../vendor/opentabs-snapshot/plugins/claude/src/claude-api.ts#L22) · [Claude account selection](https://support.claude.com/en/articles/9267400-move-your-personal-claude-account-to-a-team-or-enterprise-organization)

| Held read | Account-scoped response |
| --- | --- |
| `claude.get_conversation` | Conversation detail and messages with the legacy tree and rendering parameters. |
| `claude.get_current_user` | Account profile from the selected organization's bootstrap. |
| `claude.get_project` | Detail for the caller-supplied project UUID. |
| `claude.list_conversations` | Conversation metadata for the selected organization. |
| `claude.list_models` | Bootstrap model list with a legacy fallback to the first membership. [Claude model access policy](https://support.claude.com/en/articles/15694740-manage-model-access-for-your-organization) |
| `claude.list_projects` | Project list for the selected organization. |

## Gemini

- `gemini.get_current_user` stays pending. The shipped handler reads identity from an unqualified `/app` response. The vendored tool verifies authenticated state in the selected page. The fetched response lacks evidence of selected-account binding. [Handler](../../../catalog/handlers/gemini.js#L343) · [Vendored identity checks](../../../vendor/opentabs-snapshot/plugins/gemini/src/gemini-api.ts#L43) · [Google multi-account behavior](https://support.google.com/accounts/answer/1721977)
- `gemini.list_models` stays pending. OpenTabs pins the tuple response, with selected-page authorization and source path. The shipped private POST uses a new unqualified bootstrap and a fixed path. The documented developer API uses an API key and returns a different model resource. [Handler](../../../catalog/handlers/gemini.js#L353) · [Vendored model RPC](../../../vendor/opentabs-snapshot/plugins/gemini/src/gemini-api.ts#L296) · [Gemini API model listing](https://aistudio.google.com/api-reference/models/list-models)
- `gemini.list_conversations` stays pending. The vendored source and Google Help cover the rendered sidebar, while the legacy handler can also succeed using fetched `/app` HTML. Its document shape and account binding lack a reviewed contract. [Handler](../../../catalog/handlers/gemini.js#L368) · [Vendored sidebar](../../../vendor/opentabs-snapshot/plugins/gemini/src/gemini-api.ts#L316) · [Gemini recent chats](https://support.google.com/gemini/answer/13666746)
- `gemini.get_conversation` stays pending. The legacy handler can fetch an explicit ID and return `messages` without changing the tab. The vendored tool navigates on an ID mismatch and returns `turns`. [Handler](../../../catalog/handlers/gemini.js#L381) · [Vendored conversation read](../../../vendor/opentabs-snapshot/plugins/gemini/src/tools/get-conversation.ts#L20)

## X

- `x.get_tweet` stays pending. The shipped GET reads HTML at `/i/status/{tweet_id}` and checks the canonical status ID before projecting metadata. The vendored `TweetResultByRestId` GraphQL result has a different shape. The public API returns authorized JSON. [Handler](../../../catalog/handlers/x.js#L203) · [Vendored tweet lookup](../../../vendor/opentabs-snapshot/plugins/x/src/tools/get-tweet.ts#L15) · [X API post lookup](https://docs.x.com/x-api/posts/get-post-by-id)
- `x.get_user_profile` stays pending. The shipped HTML read checks the metadata handle and derives verification from metadata. The vendored `UserByScreenName` GraphQL query returns explicit verification and account counts. The official username route returns authorized JSON. [Handler](../../../catalog/handlers/x.js#L235) · [Vendored user lookup](../../../vendor/opentabs-snapshot/plugins/x/src/tools/get-user-profile.ts#L15) · [X API username lookup](https://docs.x.com/x-api/users/get-user-by-username)

Both X HTML fixtures are synthetic. [Handler fixtures](../../../tests/capability-head-handlers.test.js#L6898)

## Facebook

- `facebook.search_marketplace` migrates through a fixed same-origin HTML GET. The pinned OpenTabs tool specifies the Marketplace Relay preloader and listing fields. The recipe preserves the trimmed query, search URL, and legacy listing projection, including ordering and deduplication. It rejects out-of-contract documents, redirects, and oversized responses. The operation accepts a query and exposes no paging input. Fixture replay covers a query with punctuation and whitespace, multiple listings, empty results, HTTP 403, origin and consent denial, and rollback to the legacy handler when the cohort is disabled. [Pinned vendor tool](../../../vendor/opentabs-snapshot/plugins/facebook/src/tools/search-marketplace.ts#L21) · [Recipe](../../../catalog/recipes/cohorts/facebook.search_marketplace.json)
- `facebook.get_current_user` stays pending. The shipped handler parses a fresh top-level HTML document. The vendored tool checks the signed-in selected page and reads its identity module. Meta's Graph profile uses a distinct app-scoped identifier. The HTML route and selected-account projection lack a verified contract. [Handler](../../../catalog/handlers/facebook.js#L166) · [Vendored user tool](../../../vendor/opentabs-snapshot/plugins/facebook/src/tools/get-current-user.ts) · [Meta Graph User](https://developers.facebook.com/docs/graph-api/reference/user/)

## Verification

- Node 20.20.2 regenerated and checked 684 cohort recipes. Extension packaging produced 693 recipes and 2,319 descriptors. The generated catalog and handler mirrors matched the committed versions.
- `npm run validate:extension` passed, including vendor conformance, fixture replay, and the release audit. The focused Node 20 run passed all 69 cases across fetch, interpreter, recipe schema, router, handlers, audit, pagination, consent, log redaction, pilot, schema lock, and path guard.
- The pre- and post-package audits contain the same 1,166 baseline slugs. All 686 previously active baseline reads kept fixture parity and their existing rollback status. The batch's one newly active read has a legacy handler.
- The standalone `tests/t1-readiness-report.test.js` passed 42 checks and failed its existing Hacker News Chrome runtime-stamp assertion on both the pinned base and the batch branch. The readiness gate in extension validation passed.
- The serialized baseline `npm test` stopped in `browser-editing-actions.test.mjs` when the MV3 public-navigation assertion received `net::ERR_ABORTED`. The same assertion passed in an isolated retry.
- The integrated `npm test` run passed in full with exit code 0 on Node 20.20.2 and npm 10.8.2. It acquired the shared test locks and verified that port 7226 was free before starting.
