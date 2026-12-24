# Quick Task 261221-8yq: Research

Read from the local FSB checkout at `83c8ca67` and from this repository at `6901cbb`. **Confidence:** HIGH, all of it from source.

## Upstream, usage

- Queue 200, 5 attempts, 24 h, 50 events and 30 KiB a POST, 10,000,000 tokens an event, 50 chunks, `active_count_version` 2, `ts_minute` floored to the minute.
- `_buildEvent` normalizes the client and the model. An unknown client and a null model both go out as `unknown`.
- 2xx removes the sent ids. Anything else adds one attempt to them.
- The server refuses a whole batch for an unknown field, an unknown client label, or two install ids. So an event left over from a replaced install id must be dropped.
- **Token direction differs.** Upstream's recorder counts the request to the tool as `tokens_in` and the result as `tokens_out`. The approved plan counts from the model's side, the other way round, as the app's own usage meter does. The public stats add the two together.

## Upstream, failures

- The batch leaves storage before its POST, so it is counted at most once.
- `getToolByNameOrVerb` turns a wire verb such as `cdpClickAt` into its tool name before the family lookup. The phone gets the same verbs and has no registry, so it needs the 12 verbs that lead to a family. `vendor/fsb/mcp/ai/tool-definitions.cjs` is the same file, so a test can hold the table to it.
- `active_close_override` belongs to a refused `close_tab` over tab ownership, which a phone never answers.

## The phone

- A result leaves the bridge at two places, `accept` and `sendResult`. Both already call `onResultSent`.
- `fail_task` answers `success=false`, no code, `status` `failed`.
- The stale-ref code is `refStale`.
- `BridgeClient` calls `onAuthSocketOpened` and `onDisconnected` under its lock, so a beat may only be scheduled there, never run.

## Pitfalls

- **OkHttp re-sends.** A POST on a stale pooled connection, a 408 and a 503 with `Retry-After: 0` are all sent again. A one-shot body stops each.
- **`String.toRequestBody(mediaType)` adds a charset** to the header. A body made from bytes keeps `application/json`.
- **`shutdown()` still runs delayed tasks.** The beat needs `shutdownNow()`.
- **`commit()` returning false still changed the values in memory.** A claim that did not reach the disk has to be put back.
