# Autopilot harness rewrite: decision record

Recorded 2026-11-16. Covers stages 0 and 1 of the seven-stage plan to replace the autopilot agent loop (`extension/ai/agent-loop.js`) with a smaller one.

- **Stage 0:** a test that runs today's loop end to end with a scripted model. No extension code changes.
- **Stage 1:** the new loop, built as four files and loaded behind a setting that defaults to the old loop.

Base commit: `a8c8a32a0`, the head of the 0.9.96 hot patch (#166) at the time. Branch: `LakshmanTurlapati/autopilot-harness-next`. Rebased on 2026-12-03 onto `1c5b9e8f`, the #166 head that fixes two old-loop bugs stage 0 found (see `STAGE-0-RESULTS.md`).

## What this record supersedes

The rewrite supersedes three invariants from `.planning/milestones/v0.10.0-REQUIREMENTS.md` and one earlier product choice. That file and `.planning/LATTICE-PIN.md` are left unedited; this record is where the change is written down.

| Superseded | What it said | What changes |
|---|---|---|
| INV-03 (provider parity) | Every improvement works equally across all seven providers | The new loop is provider-aware where providers differ: context window per model, a longer default time limit for LM Studio, screenshots kept in history for Anthropic only, a merged Gemini converter. The offscreen Lattice bridge stays the only path to a provider |
| INV-04 (MV3 survivability) | The `setTimeout`-chained iterator must not be replaced | The new loop runs as one async function. A timer-per-step driver is kept as a fallback and every scenario runs under both |
| INV-06 (Lattice primitives stay in Lattice) | FSB code is integration glue and does not re-implement Lattice primitives | The new loop keeps its own run state, context trimming and restart marker. The package pin half of INV-06 is unchanged |
| June 2026 "a tiny prompt hint, not two tool schemas" | Capability tools are named in the prompt but not declared | For the new loop only, `search_capabilities` and `invoke_capability` are declared to the model. They stay out of the shared tool registry and the MCP surface |

## Findings behind the capability-tool decision

**Capability tools (`search_capabilities`, `invoke_capability`)**
- Leaving them undeclared was deliberate. The June 2026 plan chose "a tiny prompt hint, not two tool schemas" and deferred real model use to "a later refinement" that never happened. A test (`tests/provider-parity.test.js`) requires the schemas to be absent from the old loop's tool list.
- The plumbing works: `executeTool` routes both names to the same router MCP uses (`extension/ai/tool-executor.js`, `executeCapabilityToolForAutopilot`).
- The catalog holds 2,319 capabilities across 129 apps. 1,312 are labelled ready, but that label is static. Live proof exists for 5 writes; 567 writes fail closed and fall back to the page.
- No log, test or benchmark shows any model ever calling them. The old prompt also names `run_task`, which does not exist on this path.

**OpenTabs**
- Dormant since 2026-07-27. Since FSB's pin: one new plugin (Hex), a few tools added to four plugins, and every community PR closed by the stale bot. Its autonomous build pipeline was retired in July.
- It exposes tools through two meta-tools (list, call) with no search. FSB's search-then-invoke design is already ahead of it.
- Nothing there to lean on for the harness. A snapshot refresh is not part of this work.

## Decisions

| Item | Decision | Why |
|---|---|---|
| Stuck stops | All off. Two counters add notes for the model at 3, 5 and 8 and log `would_stop`; since 2026-12-16 a third counts a call that keeps returning the same result on one page, with notes at 3, 5, 8 and every 8 after. No code path ends a run for being stuck | The owner's call. Step and time limits are the only harness stops |
| Capability tools | Declared in the new loop's own tool list as `search_capabilities{query}` and `invoke_capability{slug, params}`, with a switch to turn them off for comparison runs. The prompt keeps its four pinned phrases and drops `run_task` | See the findings above |
| Trigger tools (4) | Not declared | Arming returns at once, nothing in the loop reacts to a fire, and the extension sends no notification. They only suit an MCP caller that waits |
| `close_tab` (2026-12-24) | Declared, with its own text and a list of tab ids, answered in the loop (`closeTabs`) | Nobody had written down why it was left out. The limits are in code: not the run's own tab, the one the user looks at, one in use, or one in another window (design decision 0060) |
| `report_progress` | Not declared. `visual_reason` on each action does its work (next row) | Its text reached only the overlay; the side panel and MCP never showed it |
| Overlay text (2026-12-19) | Each of the 36 declared actions (38 since 2026-12-24, with `close_tab` and `settings`) that take it over MCP takes `visual_reason`, required, with the registry's own description, and a call without one is refused as over MCP. The overlay shows the reason of the call that runs, else the last reason given, else the first line of the model's reply, else a per-tool label. A reason is shown as written; text that names a tool still becomes a stock phrase. The loop is the only sender: its visual-session tick stores the reason and sends nothing (`broadcast: false`). The reason is scrubbed of filled secrets and never reaches the page, the session history or the repeat counters; page recordings use it as the action's label | The overlay showed the tool's name or a stock phrase, and flickered between the tick's text and the loop's. Reasons are what MCP agents already give, so the page reads the same whoever drives it |
| Step limit | Unchanged (the user setting, default 100). Now exactly N model steps, the last one the wrap-up turn | No data yet to justify a new default |
| Time limit | Stored minutes, else 10. LM Studio with nothing stored gets 30. MCP-started runs are capped at 10 | Local calls take 180 to 300 s; both MCP `run_task` timers fire at 600 s |
| Context window | Discovery cache value when present, else a table by model prefix, else 128,000, or 32,000 for LM Studio and custom. Trim when history exceeds half of (window minus fixed head minus output cap) | Fixes the small-window gap. Thresholds are provisional constants in one place |
| Output cap | Stays 4,096, one field per provider | Raising it risks 400s on models with lower limits; the loop handles cut-off replies |
| Stop label | Harness stops keep "Partial result" | The text is now the model's own wrap-up report |
| Memory | None in the new loop. The extractor itself was removed on 2026-12-21, see "Every model call goes through pi" | Its extractor is an extra model call per run outside the bridge |
| Follow-ups | The first user message gains an "Earlier in this conversation" block (previous task and result, capped at 1,500 characters, omitted on any read failure) | Today a follow-up starts with no context |
| Engine switch (removed 2026-12-21, see "Pi is the only loop") | `fsbLoopEngine` in storage only: `legacy` (default) or `next` | Experimental; no settings screen at this stage |
| Reasoning (pi engine, 2026-12-16) | A model pi-ai lists as reasoning runs at its provider's default: no reasoning or thinking field goes out. Gemini models are marked as not reasoning so no thinking config is sent; their own thought signatures still go back with their replies, as Anthropic's signed thinking and OpenRouter's reasoning details do | pi switched reasoning off (`effort: "none"`, `thinkingBudget: 0`), so a reasoning model ran without its reasoning. Nemotron 3.5 Lightning did badly that way |
| Replies with nothing to act on (2026-12-16) | Both engines count them in a row: an empty reply, or one cut off at the output limit. At 3 the history is trimmed hard once. At 5 the run ends with an error saying the model returned nothing, read as a provider failure. A reply with text or a call sets the count back to 0 | Once the context window was full, a model sent 163 one-token replies and each was sent back without bound. Not a stuck stop: the model is not acting at all |
| Summary before a trim (pi engine, 2026-12-21) | Before a normal trim, one extra model call is given the whole history as text and writes a structured summary: goal, constraints, done, not confirmed, facts with their address, pages, next steps. The trim note carries it, a later trim updates it, no trim removes it, and it is saved with the conversation. The call has no tools and asks for no reasoning (an explicit off, or the lowest level of a model that has no off; the run's own calls keep the provider's default). A line with an amount, a decimal or a number of three digits and more that the history does not hold is taken out, and a summary with more than two of those is refused. Limits: a tenth of the free window, 800 to 4,000 tokens; 60 s a call, 300 s on LM Studio; 15% of the run's time for all of them; none with under 15 s left. An error, a cut-off, an empty reply or a tool call means the trim goes on without one. It counts in tokens and cost, not as a step. No summary on the two emergency trims, nor in the next engine | A trim dropped page text for good, and what the model had not written down went with it. Adapted from pi's compaction (MIT). Three things differ, each found in the live check on Nemotron 3.5 Lightning. The newest pages go in whole, where pi leaves them out: only named, one was reported as holding no code and another was given a made-up one. Reasoning is off: at the default, 3 of 15 summaries spent their whole output on it. The figure check: 2 of 20 replayed summaries gave a price to a page the run had not opened. Measured with a 48,000-token window, two tasks, three runs each: 6 of 6 right before and 6 of 6 after, so no gain in outcome shows on this model, which writes most values down as it finds them. 21 of 21 summaries were used, at 2 to 4 s each; a run cost $0.0107 against $0.0085 and took 47 s against 40 s. In a scripted run of ten long pages by a model that writes nothing down, all ten prices reach the last request with it and fewer than six without. On a small window with long pages there is about one summary for every two pages |

Declared tools: the registry's 57, minus 8 (`get_dom_snapshot`, `close_tab`, `report_progress`, `search_memory`, four triggers), plus the 2 capability tools = **51**. Since 2026-12-11 also the 2 saved-card tools (`list_payment_methods`, `fill_payment_method`) the old loop gained in v0.9.99 = **53**. `get_site_guide` left the list later, which made it 52. Since 2026-12-24 `close_tab` is declared again and `settings` is new = **54**, or **56** with `list_credentials` and `fill_credential` while Auto-Login is on (design decision 0060).

Smaller calls:
- A read and a completion claim sent together after a send-back: the read counts, and the claim is asked for again in the next reply. This costs one model call and never mislabels.
- Anthropic keeps screenshots in history, capped at 12 per run (provisional).
- The restart message changes only when the new loop's marker exists, so old-loop behaviour is untouched.

## Outcome vocabulary

What the model is told after each action. Checked on real pages in stage 2 (`STAGE-2-RESULTS.md`): the labels stand.

| The model sees | When |
|---|---|
| `ok · page changed` | Address change, observed navigation, or evidence tied to the target element |
| `ok · value set` | Typed value read back; option or checkbox state changed |
| `ok · done` | FSB did it itself and saw it done: tabs closed, a setting changed |
| `ok · not checked` | Only whole-page signals; CDP tools; `execute_js`; a successful capability call |
| `sent · no change seen` | The page handler's own "may have executed, no effect seen" |
| `error: delivery unknown` | Budget ran out or the channel closed |
| `error: not delivered` | No receiver, page not ready, CDP blocked, a capability's typed fallback |
| `error: <text>` | Definite failures, including "Type action had no effect" (the #157 case) |

A definite failure or not-delivered adds to the failure streak. Any `ok` resets it. `sent` does neither, but it halts the batch and opens a completion debt.

A `complete_task` whose own summary says the page refused something (an invalid code, an option the page does not offer, an error) is asked about once per run, and a second `complete_task` is accepted. Added in stage 2, after a model quoted "That coupon code is not valid" in a success claim in three batches running.

## Decisions made while building

The plan left some choices open, and the review of stage 1 changed a few. They are listed in `STAGE-1-RESULTS.md` under "Where the build differs from the plan" and "Decisions made while building". Two of them adjust a row of the table above:

- **Time limit.** It runs from when the session was created, and a run an MCP `run_task` call is waiting on ends 30 seconds before the 600-second timers.
- **Output cap.** It starts at 4,096. After a reply that was cut off before it produced any text or call, it doubles, up to 16,384, and goes back to 4,096 if the provider rejects the larger value.

## Pi is the only loop

Decided by the owner on 2026-12-21, while the side panel gave way to the bar on the page (`design-system/decisions/0054-heads-up-replaces-the-side-panel.md`). The bar can steer a running task, and only the loop built on pi can read a message mid-run.

- `extension/ai/agent-loop-pi.js` runs every task. `agent-loop-next.js`, `tool-use-adapter.js`, the request half of `loop-provider.js`, the autopilot branch of `offscreen/lattice-host.js` and the `fsbLoopEngine` and `fsbLoopDriver` settings are deleted; stored values of the two are removed on install and update.
- The comparison of the two on the 28 tasks (`PLAN-PI-ENGINE.md`, step 5) was skipped on the owner's call. What is known of pi on real pages comes from the smaller live runs.
- The scenarios of the older suite that covered shared code (outcome labels, the declared tools, the prompt, tab ownership, capabilities, the restart message, the MCP snapshot) moved to `tests/agent-loop-pi-e2e.test.js`. Those about its request bodies, its retries and its Gemini and Anthropic shapes went with it: pi-ai builds the requests, and `tests/pi-bundles.test.mjs` sends each shape to a local server.
- The live prompt-cache check (`scripts/check-provider-cache.mjs`) went too, since it sent the older loop's bodies.
- `scripts/autopilot-live/run.mjs` runs pi. An older tree given with `--extension-src` can still be compared.

## Every model call goes through pi

Decided by the owner on 2026-12-21: pi and nothing else, no code left from the loops before it. Removing the older loop left two generations in place, the first loop's remains in `background.js` and the prompt and provider stack that three small features still called.

- **One call for what is not a run.** `FsbPiLoop.ask` sends one request with no tools, through the same model lookup, page and secret scrub a run uses. **Test connection** uses it with the values in the form. It passes when the provider answers with text, and a refusal shows the provider's own words and status. An empty first piece of a reply does not count as an answer: a refused request can send one. **The short title of a long task** uses it with 50 output tokens and 8 seconds, and its cost counts in the run's total. LM Studio keeps the plain cut it had.
- **Memory extraction is gone.** Only a stopped run and one kind of failure still fired it, as a second model request after the ending. The stored memories, their search and clean-up, the Memory tab and MCP `search_memory` stay. The Auto-analyze switch in the Memory tab stays too and now changes nothing.
- **Gone with their last caller:** `ai-integration.js`, `ai-providers.js`, `cli-parser.js`, `lattice-provider-bridge.js`, `lattice-step-emitter.js`, `memory-extractor.js`, the request half of `universal-provider.js`, and the provider half of `offscreen/lattice-host.js`. That page keeps the four services a session replay is signed and recovered with, beside pi's host.
- **Gone because nothing reached it:** the first loop's functions and tables in `background.js`, 81 of them, with what only they kept alive, `utils/setup.js`, `utils/task-router.js`, `utils/token-comparator.js`, a token counter library, dead report formatters in `options.js`, and the session fields and logger wrappers nothing read. Found by walking every top-level name from the manifest, the pages and the bundle entries.
- **It stays gone.** `tests/autopilot-one-engine.test.js` fails when a retired name comes back under `extension/`.
- **Checked on real pages** on 2026-12-21 with main's 1.0.0 merged in. The 11-task sample on paid Nemotron 3.5 Lightning, set up as before: 10 right, 1 partly right (it put size L in the cart where XXL is not sold, as one earlier batch did), no false success, $0.034. In headless Chrome with a scripted provider: Test connection passes, a wrong key shows OpenRouter's own refusal, a second task in a busy tab is refused, a message sent mid-run is in the next request, and a stop sends nothing more.

Left alone, on purpose:
- `ai/engine-config.js`. Nothing runs it, but the delegation contract tests cite its limits.
- Voice input: `content/stt-recognition.js`, `ui/speech-to-text.js` and their settings and copy. It comes back to the bar later (design decision 0054).
- Worker messages with contract tests of their own and no sender: `getMcpClients`, `refreshMcpCompatibility`, `reloadMcpBridgePairing`, `exportDiagnostics`, `triggerValueReport` and four `FSB_DELEGATION_*` commands.

Settled later the same day, by the owner's choice:
- Element Limit, Delta Diffing, Viewport Priority and Auto-Analyze stay in the control panel, greyed out, with a "Temporarily unavailable" note. No code stores or reads them.
- `extension/test-data/` is gone, with its entry in the manifest's `web_accessible_resources`, in the Chrome and the Safari build together. Its hand-written prompt list, `edge-cases/edge_prompts.md`, is in git history.
- The rest of the code nothing reached is gone too: the DOM snapshot store, content-script messages and tools with no caller, the reading of child frames over `postMessage`, the element highlight nothing asked for, seventeen unused UI strings, and `canvas-interceptor.js`. That last one ran on every page, wrapped 21 canvas methods and kept a log nothing read.

## Not in stages 0 and 1

- Stages 2 to 6, including any real-Chrome run, the worker-lifetime experiment and the old-versus-new comparison.
- An OpenTabs snapshot refresh.
- Pushing, opening a PR, or touching the 0.9.96 hot patch (PR #166).
