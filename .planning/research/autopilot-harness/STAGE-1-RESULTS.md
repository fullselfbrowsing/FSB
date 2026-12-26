# Stage 1 results: the new loop behind the switch

Recorded 2026-11-18 on branch `LakshmanTurlapati/autopilot-harness-next`, base `a8c8a32a0`. Local commits only. Rebased on 2026-12-03 onto `1c5b9e8f` (the 0.9.96 hot patch, #166, with its stuck-detection fixes); the only conflicts were the two test lists, which keep both sides.

Nothing changes for users. The new loop runs only when `fsbLoopEngine` is `next` in `chrome.storage.local`. With the setting absent or `legacy`, the old loop runs and its requests are byte-identical to before.

To try it, from the service worker's console: `chrome.storage.local.set({ fsbLoopEngine: 'next' })`. To go back: `chrome.storage.local.remove('fsbLoopEngine')`.

## What was built

| File | Lines | Global | Holds |
|---|---|---|---|
| `extension/ai/agent-loop-next.js` | 438 | `FsbLoop` | The loop: steps, endings, the rules after "sent, no change seen", the two counters, retries, the two drivers |
| `extension/ai/loop-tools.js` | 417 | `FsbLoopTools` | The tool list (51 at stage 1, 53 since the v0.9.99 card tools), one bounded dispatch per call, the outcome classification, tab scope |
| `extension/ai/loop-provider.js` | 376 | `FsbLoopProvider` | Run settings, the request for each wire shape, the reply reader, usage, screenshots |
| `extension/ai/loop-context.js` | 270 | `FsbLoopContext` | The system prompt, notes, the size trim, ending, overlay and restart text |

The old loop is 3,261 lines and is unchanged, as are `tool-executor.js`, `tool-definitions.js`, `screenshot-attachments.js` and everything under `mcp/`.

Edits to existing files:

| File | Edit |
|---|---|
| `extension/background.js` | One guarded load line after `ai/agent-loop.js`. In `handleStartAutomation`: `fsbLoopEngine` read, `useNextLoop`, a busy-tab refusal before the session is created, the loop options named and passed to whichever loop runs, the multi-company rewrite skipped for the new loop. `fsbRecordInterruptedRun` and the marker-aware restart text |
| `extension/ws/mcp-bridge-client.js` | `in_flight_action` and the agent id in the `run_task` snapshot; the reconnect lookup finds an unfinished snapshot by agent id |
| `extension/content/dom-state.js` | Snapshot refs keep counting for the life of the document |
| `tests/lattice-provider-bridge-smoke.test.js` | The two import counts: 330 to 331 and 326 to 327 |
| `package.json`, `tests/delegation-phase-contract.test.js` | The two suites registered; the two stored digests did not move |

## What a run sends

Measured with `node scripts/check-provider-cache.mjs --dry-run`:

| | Old loop | New loop |
|---|---|---|
| Fixed part of every request (system prompt and tools) | about 96 KB | about 45 KB |
| Tools declared | 57 (59 since v0.9.99) | 51 (53 since 2026-12-11) |
| The task | In the system prompt, so the prompt differs per run | The first user message; the system prompt is the same for every run |
| History | Last 12 messages plus an 8-line summary | Everything, shortened by size only when the context window requires it |
| Each request extends the previous one | No | Yes, except across a trim |

## Verification

- **New suite:** `tests/agent-loop-e2e.test.js`, 88 scenarios, each under both loaders, both drivers and the three wire shapes: 936 runs, all passing, about seven seconds. Verified on Node 24.22.3, 20.18.2 and 25.9.0.
- **Invariants after every scenario:** one terminal message per run; every call has its result; the first message is the user's task; each request extends the previous one except across a trim; the system prompt never changes; no ending reason starts with `stuck`; no run marker and no image bytes left in storage; no internal error logged.
- **Faults:** `tests/tools/agent-loop-next-faults.js` plants 159 one-site faults across the four files, the restart path and the bridge client. All 159 are caught. A fault counts only when the suite runs to its summary and names a failing scenario. Writing the tool found several rules that no scenario exercised (each has one now) and three pieces of redundant code (removed).
- **Old loop untouched:** a scenario runs the old loop with and without the new files loaded and compares every request byte for byte. Another calls the moved `callProviderWithTools` the old way and compares its request with the old loop's for five providers.
- **Real Chrome:** `tests/browser-editing-actions.test.mjs` and `tests/autopilot-page-guards.test.mjs` pass with the snapshot-ref change (30 of 30).
- **Root chain on Node 24:** every command passes except `tests/mcp-install-platforms.test.js`, which fails the same way before any change (it needs an npm binary bundled next to `node`). `npm run validate:extension` passes.

## Review

An independent review ran before this record was committed and reported 20 findings. All but the three in the last table were fixed, each with a scenario and a planted fault.

| Found | Fixed by |
|---|---|
| After a navigation the page has no FSB script until one is injected. The loop waited on a readiness check that could not finish inside its own cap, so a navigate and a read in one reply ended "not delivered" | Calling the injection routine and waiting for it |
| Moving to another tab injected one script file again, which doubled the page's message listener: every later action there ran twice. The old loop does the same | Removing the injection |
| A reply that arrived while a stop was in progress, or after the tab closed, was still honoured: two terminal messages | Dropping late replies; someone else's terminal message for the session ends the run's wait at once |
| A 200 with no reply in it was treated as an empty reply and asked again at once, up to the step limit | Treating it as a failed call; a prompt Gemini blocks is a refusal |
| A Gemini screenshot was attached to the first step's result, because every step's first call had the same stand-in id | Ids unique across steps |
| The agent-id lookup could return the agent's previous, finished task | Returning only a snapshot that was cut short |
| A completion claim with broken arguments ended the run as a success | Answering it as an error |
| A screenshot settled "sent, no change seen"; a model that rejects images was told the screenshot was attached | Only reads settle it; the model is told once and later captures are refused |
| The prompt named `fill_credential`, which is not declared | Removed; a scenario checks every tool the prompt names |
| A reply cut off before any text or call could repeat forever | The output cap doubles after such a reply, up to 16,384, and goes back if rejected |
| Tokens were estimated as characters over four | The provider's own count corrects the estimate; a context-length rejection shortens the history once and retries |
| A second trim rewrote the first trim's markers; a short result became a marker longer than itself | Results are shortened only when that removes more than 400 characters |
| History and metrics recorded a call that never reached the page as a success | They record the classified outcome |
| Labels carried typed text into the marker, the MCP snapshot and the restart message | Typing is labelled by its field |
| The time limit ran from the loop's start; the MCP margin was 15 s | It runs from the session's start; the margin is 30 s |
| The busy-tab check ran after the second task's overlay was already on the first task's page | `handleStartAutomation` refuses before it creates a session |
| Five rules and six session fields had no assertion | Each has one |

Not changed:

| Finding | Why |
|---|---|
| The output cap and reasoning: Gemini now gets a cap of 4,096 where the old loop sent none, and reasoning counts against it | The growing cap covers the case where nothing is produced. Whether 4,096 is the right start for models that reason by default is a stage 2 question |
| Any new snapshot makes every earlier ref unknown, including refs to elements that did not change. This applies to the old loop and to MCP clients | Intended: an old ref used to resolve to whatever element had that number in the newest snapshot. It is the one change in stage 1 that is not behind the switch |
| Whether Gemini accepts two user turns in a row | Unknown without a live call. The old loop has always sent its hints that way |

## Where the build differs from the plan

| Plan | Built | Why |
|---|---|---|
| Port the prototype files and the 54 planted faults | Written from the plan text and the code | The research folder (`harness-research`, with the audit, the design, the prototype and the spike) was not in the workspace, in the archived contexts or anywhere else on the machine. Anything in those files that the plan did not restate has not been checked against the build |
| Target sizes of 300 to 620 lines per module | 270 to 438 | The plan's sizes were estimates for the prototype plus corrections |
| The suite before the engine switch in the commit order | The suite after the switch and the restart commits | The suite includes the restart path and the wiring checks, so it could only be green after them |
| A harness note merged into the Gemini turn of function responses | The note is the next turn | No evidence that Gemini accepts text beside function responses; the old loop's shape is the known one |
| A time check at each step, a `delivered` flag per screenshot | Removed | The fault tool showed neither changed anything |

Decisions made while building that the plan left open:

- **A refusal ends the run as an error** (`model_refused`), quoting the model. It is not sent back for another try.
- **Reading the page settles "sent, no change seen":** `read_page`, `get_page_snapshot`, `get_text`, `get_attribute`, `read_sheet`. A screenshot does not.
- **"Delivery unknown" also holds a completion claim**, the same as "sent, no change seen".
- **Only unconfirmed outcomes count toward the repeat tally.** `ok · not checked` neither counts nor clears; a confirmed effect clears.
- **A cut-off reply runs none of its calls.** Each is answered as skipped.
- **A 429 is retried after 5, 15 and 30 seconds**, then the run ends and the user is told. Network errors, timeouts and replies with nothing in them are retried after 2 and 5 seconds.
- **Time held back for the report:** 45 seconds, 300 for LM Studio, and never more than a quarter of the time limit.
- **One tool result is capped at a quarter of the free context window**, so one large page read cannot overflow a small window.
- **Reasoning blocks** (models that reason by default return them) are replayed unchanged. A trim drops all of them, because they are signed against the history that came before them.
- **A page that moved while the model was deciding** is said in the next result, in addition to the note between steps.
- **A session taken away with no terminal message** (one path in `background.js` does this) gets one from the loop after 8 seconds, so an MCP `run_task` call is not left waiting for its 600-second timer.

## Not verified

These need a real browser, real providers or both. They are stage 2.

- No run against a real page or a real model. The scripted model answers what the scenario tells it to.
- The outcome classification is checked against the response shapes read from `extension/content/actions.js`, not against live pages.
- Whether each provider accepts the requests as built: three cache marks for Anthropic, a note turn after Gemini function responses, a history that keeps reasoning blocks. The live check (`npm run test:provider-cache:live`) covers the first two: from its third request each sequence carries a harness note where the loop puts one. A rejected request with the note is sent again without it, and if only the note was refused the check fails and says so. `tests/check-provider-cache.test.mjs` tests that logic offline. Reasoning blocks need a real model's replies, so they wait for stage 2.
- How long the page-script injection takes after a real navigation. The loop allows it 10 seconds.
- The service worker's lifetime under one long async function, and whether the timer driver is ever needed.
- The context-window table by model prefix is a guess at current limits; the discovery cache is the real source where it has a value.
- The full `npm test` chain on Node 20 (CI's version). Locally the two new suites pass on Node 20; the rest of the chain runs on Node 24 here.

## Also changed, and worth knowing

- **Snapshot refs.** They no longer restart at `e1` on every snapshot, for the old loop and MCP clients too. See the review table.
- **The MCP snapshot lookup after a reconnect** used to find nothing outside the tests, because snapshots are stored under the session id and were looked up by agent id. It now finds an unfinished one.
- **`current_url` and `last_action` in the MCP heartbeat** have values under the new loop. Under the old loop they are still always empty.

## What v0.9.99 added to the old loop that the new loop lacks

Recorded 2026-12-11, when main (v0.9.99, #173) was merged into #166. v0.9.99 gave the old loop four things the new loop does not have yet. The new loop stays behind `fsbLoopEngine`, and Chrome runs MCP-only (`CHROME_BUILT_IN_AI = false`), so none of this reaches a user today, but each is needed before the new loop replaces the old one.

- **The second secret scrub.** Both loops call `executeTool`, which scrubs every result for its tab (`autopilotScrubbedResult`). The old loop scrubs the result again for the tab the call started on before it joins the conversation (`_al_scrubSecrets`). The new loop relies on the executor alone.
- **The vault card tools.** The old loop declares `list_payment_methods` and `fill_payment_method` (`AUTOPILOT_VAULT_TOOLS`), 59 tools in all. The new loop declares the 57 registry tools.
- **Sign-in on a login page.** `handleStartAutomation` passes `signInOnLoginPage` (`fsbAutopilotSignIn`) to both loops. Only the old loop calls it.
- **Page recording.** The old loop notes each action's start and end with `FsbPageRecorderHost` and finalizes the recording when the run ends. The new loop records nothing.

v0.9.99 also made the old loop check that the run is still going after each wait, so a stop now holds (see the stage 0 record). The new loop already did.

### Closed on 2026-12-11

All four are in the new loop now, and one more the list above missed: the old loop also scrubs each outgoing request (`_al_scrubRequest`).

| Gap | Where | Checked by |
|---|---|---|
| Second scrub | `loop-tools.js` `scrub`: every result once more for the tab the call started on, which also covers what the loop answers itself (`get_page_snapshot`, `get_site_guide`) and the vault tools, which the executor does not scrub | e2e "filled secrets are hidden from results and from the request"; faults `result-not-scrubbed-again`, `request-not-scrubbed` |
| Request scrub | `loop-provider.js` `scrubRequest`, before the request goes to the bridge. A scrub that throws stops the request | the same scenario |
| Card tools | `loop-tools.js` declares `AUTOPILOT_VAULT_TOOLS` after the registry tools (53 tools, 51 with the capability tools off). The executor gets `sessionId` and a `stillRunning` that also turns false once the loop stops waiting on the call, so an approval that comes after the 150-second call cap fills nothing | e2e "the saved-card tools reach the vault, tied to the run" and "a card approval that comes after the loop stopped waiting fills nothing"; faults `card-tools-not-declared`, `card-tools-without-session`, `card-fill-outlives-the-wait` |
| Sign-in | `loop-tools.js` `signIn`, called before each model call as the old loop does, bounded like a tool call. Its note joins the history as a user turn | e2e "a sign-in on a login page comes before the model call, as a note" and the stop scenario "while the sign-in waits on the user"; faults `sign-in-skipped`, `sign-in-note-dropped` |
| Page recording | `loop-tools.js` notes each call's start and end on the tab it started on; `agent-loop-next.js` finalizes the recording after the final overlay frame, waiting at most 5 seconds | e2e "each action is marked in the page recording, which ends with the run"; faults `actions-not-recorded`, `recording-not-ended` |

The e2e suite also had a hole: a scenario that awaited something that never came emptied the event loop, and node ended with code 0 before the last scenario. It now fails with a message instead.
