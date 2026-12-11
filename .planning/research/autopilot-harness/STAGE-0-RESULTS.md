# Stage 0 results: today's loop under a scripted model

Recorded 2026-11-16 against `a8c8a32a0`. No extension code was changed in stage 0. The branch was rebased on 2026-12-03 onto `1c5b9e8f` (the 0.9.96 hot patch, #166, with the first two findings below fixed); the suite passes there unchanged. On 2026-12-11 main (v0.9.99, #173) was merged into #166. v0.9.99 changed three pinned behaviours of today's loop, so those scenarios now pin the new behaviour; the rows below say which.

## What was built

| Piece | File | Notes |
|---|---|---|
| Harness | `tests/fixtures/loop-harness.js` | Virtual clock, strict scripted model, fake `chrome` and page, three wire shapes, two loaders |
| Scenarios | `tests/agent-loop-legacy-e2e.test.js` | 34 scenarios, 16 tagged "expected to change" (18 before the v0.9.99 merge) |
| Fault tool | `tests/tools/legacy-loop-faults.js` | 40 one-site faults, planted one at a time |
| Live cache check | `scripts/check-provider-cache.mjs` | Opt-in, key-gated, `npm run test:provider-cache:live` |

The harness loads the loop's real source files. The worker loader reads the load order from `background.js` (19 files; `agent-loop.js` pulls in two more itself), turns the runtime adapter on as `background.js` does, and cuts `createSessionHooks` out of `background.js`, so the hooks are wired exactly as in the extension. One scenario compares the harness's session fields and loop options with the object literals in `handleStartAutomation`, so drift between the two shows up as a failure.

## Results

- **Scenarios:** 190 scenario runs pass (34 scenarios across the OpenAI, Anthropic and Gemini wire shapes and both loaders). A full run takes about a second. Verified on Node 24.22.3, 20.18.2 and 25.9.0.
- **Faults:** 40 of 40 caught. The spike's own fault list was not available, so the first 26 were written from the loop's code paths: both limit checks, the four stuck-stop thresholds, the note injection, the message window, the three placeholder turns, the Anthropic cache mark, the output cap, the three endings, malformed arguments, result pairing, the 429 wait, the network retry count, the 401 and 400 branches, usage tracking, the tab switch, and the no-receiver result. An independent review then tried eight mutations of its own and seven went unnoticed. The suite was tightened and 14 faults were added for the areas the first set missed (usage arguments, 403, the conversation id, the final persist, the summary length, a step that throws, a crash before the step's own error handling, the conversation write, screenshot delivery, the snapshot budget, capability routing, the overlay on an init failure, tab binding, and the cleanup delay).
- **What counts as caught:** the suite must pass with no fault planted, and with the fault it must run to its summary and name a failing scenario. A crash does not count.
- **Root chain before any change:** 327 of 328 commands pass on Node 24. The one failure, `tests/mcp-install-platforms.test.js`, needs an npm binary bundled next to `node`, which the local Node 24 does not have.
- **Live cache check:** not run. It needs provider keys in the environment. Whether xAI serves loop-shaped requests from cache is still open.

## What today's loop does

Each row is pinned by a scenario. "Change" marks the ones tagged "expected to change".

| Area | Behaviour today | Change |
|---|---|---|
| Endings | A text-only reply ends the run as a success with the text as the result | yes |
| Endings | An empty reply ends the run as a success reading "Task completed." | yes |
| Endings | `complete_task` in the same reply as a failed click is accepted; the model never sees the failure | yes |
| Endings | A failure before the first step parks the session in `error` and sends no terminal message. The scenario uses an LM Studio model that is not configured; `handleStartAutomation` resolves that model before it creates a session, so the extension does not reach this path today | yes |
| Stop | A stop during a tool call ends the run before the next call in the reply, with one terminal message. Until v0.9.99 the next call still ran, the stopped session was persisted again, and a second terminal message (`session_not_found`) followed | fixed in v0.9.99 |
| Stop | A stop during the model call runs none of the reply's tools. Until v0.9.99 they still ran two seconds later | fixed in v0.9.99 |
| Delivery | A page with no receiver is reported to the model as a successful click that navigated | yes |
| Delivery | Truncated tool arguments get a paired error and are not run | no |
| Requests | The task and the page address ride in the system prompt; the first user turn is the placeholder "Begin." | yes |
| Requests | From the second request on, the Anthropic and Gemini shapes open with the assistant's tool call, not a user turn | yes |
| Requests | All 57 registry tools are declared, including narration and trigger tools, plus the two vault card tools v0.9.99 added (`list_payment_methods`, `fill_payment_method`), 59 in all; the two capability tools are named in the prompt but not declared, and the prompt names `run_task` | yes |
| Context | Only the last 12 messages are sent (widened to whole steps), plus a summary of the last 8 omitted messages, one line each. A ten-page collection no longer holds page one by the last request | yes |
| Context | A follow-up run in the same conversation starts with nothing from the previous run | yes |
| Limits | A step limit of N allows N minus 1 model calls. The result text is the harness message | yes |
| Limits | The time limit is checked only between steps; a one-minute limit ended at 75 seconds | yes |
| Limits | A 429 is retried every five seconds with no retry cap; only the step limit ends it, and the user is never told about the rate limit | yes |
| Stuck stops | Five identical clicks that each worked: `stuck_action_repetition` | yes |
| Stuck stops | Twelve working clicks across three buttons: `stuck_no_goal_progress` | yes |
| Stuck stops | Seven reads in a row: `stuck_dom_hash` | yes |
| Stuck stops | The sixth click on one target among other work: `meta_cognitive_loop_break` | yes |

## Found while building, not yet covered by a decision

Status as of 2026-12-03 is at the end of each item.

- **Progress hook wiring.** `createSessionHooks` passes a plain function to `createToolProgressHook`, which calls `.emit` on it. Every tool call logs "emitter.emit is not a function" and the hook does nothing. *Fixed in #166 (`d8a7f0bc`): the hook is no longer registered, since the worker has no emitter and the loop sends the overlay status itself.*
- **Task-type thresholds never apply.** Nothing assigns `session.taskType`, so the "no goal progress" window is 8 steps for every real session. A second, latent cause sits behind it: `goal-progress-tracker.js` exports its threshold helper on `window`, which the service worker does not have, so even with a task type set the worker would still use 8 while `require` would use the per-task value (16 for form filling). *Fixed in #166 (`a33117e3`, `1c5b9e8f`): the helper is attached to `self` in the worker, and a task whose words ask to fill in or submit a form (fill, form, submit, sign up) gets 16. The prompt builder's task classifier was tried first and dropped after review: it matches parts of words and files many form tasks under shopping, career or gaming.*
- **Two session fields are read but never written.** `session.lastKnownUrl` and `session._lastActionSummary` feed the MCP heartbeat (`current_url`, `last_action`) and the dashboard, and nothing in the extension assigns them. Both heartbeat fields are always empty. *Still open for the old loop; the new loop writes both.*
- **The MCP task snapshot is written under the session id and read under the agent id.** `_handleGetTaskSnapshot` looks up `agentId`; every write uses `sessionId`. After a worker restart the server's recovery read finds nothing. The existing test seeds the snapshot under the agent id, so it does not see this. *Fixed in stage 1 (`extension/ws/mcp-bridge-client.js`).*
- **Whether the Anthropic and Gemini APIs accept a request that opens with an assistant turn was not tested.** Anthropic documents that the first message must be a user message. If the API enforces it, today's loop fails on its second step with those providers. `npm run test:provider-cache:live -- --shape legacy` sends exactly that sequence and will show it.
- **Scripted provider errors now arrive the way the offscreen host sends them** (`<provider> provider failed with <status>: <body>`, kind `fetch_error`). With that, the old loop's 400 text reads "API rejected request (400): xai provider failed with 400: ..." which repeats the status.

## Not done in stage 0

- A baseline on real tasks. It needs real Chrome, keys, spend and a driver. `BASELINE-PROTOCOL.md` describes it.
- A port of the prototype harness and the spike. Neither was available; the harness and the faults were written from the plan and the code.

## Review

An independent review ran before this record was committed. What it found and what was done:

| Finding | Outcome |
|---|---|
| A step that throws is swallowed as a network error, so a broken loop could pass | Each scenario now fails if the loop caught an error it did not script |
| A crash outside the step's error handling ended the whole suite, and the fault tool counted that as caught | Stray errors fail the running scenario; the fault tool needs a green baseline and a named failing scenario |
| Several assertions were too weak (the failed click, the summary length, usage arguments, 403, the conversation id, the final persist) | Tightened, with a fault for each |
| The harness left out the runtime adapter, which production always loads, and its storage fake ignored the callback form the adapter uses | Both added; the tab-binding path now runs with a registry |
| Scripted errors did not match the real error envelope | They do now |
| Session fields and loop options were copied by hand | A scenario compares them with the source |
| A failed load in the CommonJS loader left the fakes installed; a misspelt loader name ran the wrong loader | Fixed; an unknown name is an error |
| The cache check sent the planned request shape only, and misread two cases | It sends either loop's own request bodies (`--shape`), treats a missing Gemini cache field as zero, and falls back to plain-text history only when history was actually rejected |
