# Build the new autopilot harness: stages 0 and 1

## Context

You decided to replace FSB's autopilot harness with a small new one. The research, the merged design and a working prototype are done (`.context/harness-research/`). This plan covers the first two of seven stages:

- **Stage 0:** a test that runs today's loop end to end with a scripted model. No extension code changes.
- **Stage 1:** the new loop, built as four files and loaded behind a setting that defaults to the old loop. Nothing changes for users until that setting is flipped.

It folds in your three answers: all stuck stops off, the capability-tool investigation, and the smaller settings you left to me.

## What the investigation found (your point 2)

**Capability tools (`search_capabilities`, `invoke_capability`)**
- Leaving them undeclared was deliberate. The June 2026 plan chose "a tiny prompt hint, not two tool schemas" and deferred real model use to "a later refinement" that never happened. A test (`tests/provider-parity.test.js:450-452`) even requires the schemas to be absent.
- The plumbing works: `executeTool` routes both names to the same router MCP uses (`tool-executor.js:971-1093`).
- The catalog holds 2,319 capabilities across 129 apps. 1,312 are labelled ready, but that label is static. Live proof exists for 5 writes; 567 writes fail closed and fall back to the page.
- No log, test or benchmark shows any model ever calling them. The prompt also names `run_task`, which does not exist on this path.

**OpenTabs**
- Dormant since 2026-07-27. Since FSB's pin: one new plugin (Hex), a few tools added to four plugins, and every community PR closed by the stale bot. Its autonomous build pipeline was retired in July.
- It exposes tools through two meta-tools (list, call) with no search. FSB's search-then-invoke design is already ahead of it.
- Nothing there to lean on for the harness. A snapshot refresh would be cheap but adds little; it is not in this plan.

**Decision:** declare both tools to the model in the new loop (about 2.2K characters), with a switch to turn them off for comparison runs. They stay out of the shared tool registry and the MCP surface.

## Decisions

| Item | Decision | Why |
|---|---|---|
| Stuck stops (yours) | All off. Two counters add notes for the model at 3, 5 and 8 and log `would_stop`. No code path ends a run for being stuck; the prototype's enforcement switch and both stuck endings are deleted | Your call. Step and time limits are the only harness stops |
| Capability tools | Declared in the new loop's own tool list as `search_capabilities{query}` and `invoke_capability{slug, params}`; prompt keeps its four pinned phrases and drops `run_task` | See above |
| Trigger tools (4) | Not declared | Arming returns at once, nothing in the loop reacts to a fire, and the extension sends no notification. They only suit an MCP caller that waits |
| `report_progress` | Not declared. The overlay shows the first line of the model's own reply text, else a per-tool label | Its text reached only the overlay; the side panel and MCP never showed it |
| Step limit | Unchanged (your setting, default 100). Now exactly N model steps, the last one the wrap-up turn | No data yet to justify a new default |
| Time limit | Stored minutes, else 10. LM Studio with nothing stored gets 30. MCP-started runs are capped at 10 | Local calls take 180 to 300 s; both MCP `run_task` timers fire at 600 s |
| Context window | Discovery cache value when present, else a table by model prefix, else 128,000, or 32,000 for LM Studio and custom. Trim when history exceeds half of (window minus fixed head minus output cap) | Fixes the small-window gap the report left open. Thresholds are provisional constants in one place |
| Output cap | Stays 4,096, one field per provider | Raising it risks 400s on models with lower limits; the loop now handles cut-off replies |
| Stop label | Harness stops keep "Partial result" | The text is now the model's own wrap-up report |
| Memory | None in the new loop | Its extractor is an extra model call per run outside the bridge |
| Follow-ups | The first user message gains an "Earlier in this conversation" block (previous task and result, capped at 1,500 characters, omitted on any read failure) | Today a follow-up starts with no context |
| Engine switch | `fsbLoopEngine` in storage only: `legacy` (default) or `next` | Experimental; no settings screen at this stage |

Declared tools: the registry's 57, minus 8 (`get_dom_snapshot`, `close_tab`, `report_progress`, `search_memory`, four triggers), plus 2 = **51**.

Smaller calls made while planning:
- A read and a completion claim sent together after a send-back: the read counts, and the claim is asked for again in the next reply. This costs one model call and never mislabels.
- Anthropic keeps screenshots in history, capped at 12 per run (provisional).
- The restart message changes only when the new loop's marker exists, so old-loop behaviour is untouched.

## Stage 0: a test that runs today's loop

**Branch and preservation**
- `git switch -c LakshmanTurlapati/autopilot-harness-next a8c8a32a0`. Local commits only. No push or PR until you ask.
- Copy the research into the repo so it survives this workspace: `.planning/research/autopilot-harness/` holding `reports/harness-audit.md`, `designs/unified.md`, `research_notes/` (10 files), `prototype/`, `spike/`, plus a new `DECISIONS.md`. No test scans that folder; `.planning/LATTICE-PIN.md` and `milestones/v0.10.0-REQUIREMENTS.md` are not edited.
- `DECISIONS.md` records that the rewrite supersedes INV-03, INV-04 and INV-06, and for the new loop only, the June "prompt hint, not schemas" choice. It also holds the decisions table above.

**Harness** (`tests/fixtures/loop-harness.js`, about 450 lines)
- Port from `prototype/test/harness.js`: the self-advancing virtual clock, the strict scripted model (fails on an unexpected call and on an unused reply), the fake `chrome` and page, and the three wire shapes.
- Port from `scratch/spike/`: today's session and options shapes, `createSessionHooks` cut from `background.js`, and the 17-file import order.
- Fixes while porting: the CDP fake takes `({tool, params}, tabId)` like the real `executeCDPToolDirect` (BG:19895); scripted replies see only the request, never internal state.
- Two loaders for every scenario: a service-worker-style `vm` realm and Node `require`.

**Scenarios** (`tests/agent-loop-legacy-e2e.test.js`, about 25)
- They assert what today's loop actually does, including its defects. Each defect is tagged "expected to change" so stage 5 can delete it by tag: text-only reply ends as success, empty reply shown as "Task completed.", claim accepted beside a failed click, stop mid-call still clicks, no receiver reads as success, the four stuck stops, 429 with no cap, the step-limit off-by-one.
- Acceptance bar: plant the spike's 26 loop faults one at a time (`tests/tools/legacy-loop-faults.js`); at least 24 must be caught.

**Live cache check** (`scripts/check-provider-cache.mjs`, npm script `test:provider-cache:live`)
- Opt-in and key-gated by environment variables (`XAI_API_KEY` and the like); skips when none is set. Not in the `npm test` chain.
- Sends a short loop-shaped sequence per provider and prints input, cached and output tokens. It answers the open question of whether xAI caches. It needs keys from you to run.

**Registration:** append the new suite to `scripts.test` in `package.json` and to `REFINEMENT_ROOT_TEST_COMMANDS` (`tests/delegation-phase-contract.test.js:129-169`). The two stored digests do not move.

**Baseline on real tasks:** not run in stage 0. It needs real Chrome, keys, spend and a driver that does not exist. Stage 0 writes `BASELINE-PROTOCOL.md` (tasks, metrics, thresholds) only.

## Stage 1: the new loop behind the switch

Four classic scripts in `extension/ai/`, one global each, built in this order. Each starts from the prototype file of the same name and adds what the prototype left out plus every "not built" correction in the report.

| File | Target lines | Main additions over the prototype |
|---|---|---|
| `loop-context.js` (`FsbLoopContext`) | 300 to 330 | Prompt with the result vocabulary and the capability bullet; follow-up block; size-based trim that keeps the repeat map; overlay text; restart text |
| `loop-provider.js` (`FsbLoopProvider`) | 430 to 470 | Settings load (window, time limit, earlier messages); `callProviderWithTools` moved with identical output when called the old way; the full Gemini converter with adjacent function responses merged; exact rule separating the loop's time clamp from the adaptive timeout; image-rejection retry |
| `loop-tools.js` (`FsbLoopTools`) | 560 to 620 | The 51-tool projection; every wait inside a tool call raced against budget and stop; the real CDP wrapper; tab scope from `allowedTabs` plus the agent registry; navigation between calls; screenshots; spawn provenance, icon and metrics; the outcome classification below |
| `agent-loop-next.js` (`FsbLoop`) | at most 440 (ceiling 450) | Debt rules; counters with notes only; per-address tally; second-run-on-a-busy-tab error; ten-line timer-per-step fallback driver |

**Outcome classification** (to be confirmed on real pages in stage 2):

| The model sees | When |
|---|---|
| `ok · page changed` | Address change, observed navigation, or evidence tied to the target element |
| `ok · value set` | Typed value read back; option or checkbox state changed |
| `ok · not checked` | Only whole-page signals; CDP tools; `execute_js`; a successful capability call |
| `sent · no change seen` | The page handler's own "may have executed, no effect seen" |
| `error: delivery unknown` | Budget ran out or the channel closed |
| `error: not delivered` | No receiver, page not ready, CDP blocked, a capability's typed fallback |
| `error: <text>` | Definite failures, including "Type action had no effect" (the #157 case) |

A definite failure or not-delivered adds to the failure streak. Any `ok` resets it. `sent` does neither, but it halts the batch and opens a completion debt.

**Edits to existing files**

| File | Edit | Pin that moves |
|---|---|---|
| `extension/background.js` after line 814 | One guarded line loading `ai/agent-loop-next.js`; no comment containing the word `importScripts` | Counts 330 to 331 and 326 to 327 in `tests/lattice-provider-bridge-smoke.test.js` |
| `background.js:13812-13816` | Read `fsbLoopEngine`; compute `useNextLoop` (also requires `FsbLoop.run` to exist) | none found |
| `background.js:13898` | Skip the multi-company rewrite when `useNextLoop` | none found |
| `background.js:14109-14123` | Name the options object; call `FsbLoop.run` or `runAgentLoop` | `runAgentLoop` must still appear after line 13605; it does |
| `background.js:5062-5103` | Only when a `fsb_run_<id>` marker exists: restart text naming the action in flight, written to the conversation store and the MCP task snapshot; marker removed | the slice must not contain `bootstrapAgentRegistry(` |
| `extension/ws/mcp-bridge-client.js` | Carry `in_flight_action` in the heartbeat snapshot and in the reconnect result | covered by `run-task-*` and `mcp-task-store` tests |
| `extension/content/dom-state.js:636` | Separate one-line commit: snapshot refs are never reused within a document | `autopilot-page-guards` (real Chrome) |

Not edited: `agent-loop.js`, `tool-executor.js`, `tool-definitions.js`, `screenshot-attachments.js`, anything under `mcp/`.

**Scenario suite** (`tests/agent-loop-e2e.test.js`, about 1,100 lines)
- Port most prototype rows unchanged. Rewrite the rows whose rules changed (debt, notes at 3, 5, 8 with no stop, size trim, redirect between steps). Drop the enforced-stop row.
- Add the scenarios the reviews demanded: capability calls reaching the router, a spawned tab, a ten-page collection that still holds page one, the follow-up block, a stop during each bounded wait, a second run on a busy tab, the timer driver, screenshots in OpenAI and Anthropic shapes, the restart path cut from the real `background.js`, tool counts, and the #157 failing `type_text` getting notes and no stop.
- Invariants after every scenario: one terminal message, calls and results paired in all three wire shapes, the first message after the system prompt is `user`, each request extends the previous one except across a trim, no ending reason starts with `stuck`, the core is at most 450 lines, exactly four new globals.
- Acceptance bar: the 54 planted faults re-keyed to the new source plus one per correction (`tests/tools/agent-loop-next-faults.js`); every one caught.

## Commits (each leaves the suite green)

1. `docs(planning): preserve the autopilot harness audit, design and decision record`
2. `test(autopilot): add a scripted end-to-end harness for the current agent loop`
3. `test(autopilot): register the legacy loop end-to-end suite in the root chain`
4. `test(autopilot): add an opt-in live provider cache check`
5. `docs(planning): record the stage 0 results and the baseline protocol`
6. to 9. `feat(autopilot): add the next-loop context / provider / tools / core module`
7. `test(autopilot): add and register the next-loop end-to-end suite`
8. `feat(autopilot): load the next loop behind fsbLoopEngine, default legacy`
9. `feat(autopilot): report the action in flight after a worker restart`
10. `test(autopilot): add the next-loop fault-injection tool`
11. `fix(content): never reuse snapshot refs within a document`

Before every commit: `git status --short` and `git log -1` (another session can share this worktree), stage by explicit path, no Co-Authored-By or other attribution line. An independent review pass runs before the last commit of each stage.

## Verification

- **Per step, Node 24:** the two new suites with `FSB_LOADER=worker` and `FSB_LOADER=require`; `node tests/delegation-phase-contract.test.js` after each registration; `npm run validate:extension`.
- **Per step, Node 20:** the new suites only, through `npx -y node@20`. The full chain on Node 20 is unreliable locally (no bundled npm, sqlite mismatch), so that check waits for CI once you ask for a push.
- **After the `background.js` switch:** `lattice-provider-bridge-smoke`, `mcp-bridge-background-dispatch`, `runtime-contracts`, `autopilot-disabled-and-stuck`, `provider-parity`, `capability-autopilot-parity`, `tool-definitions-parity`, and the three request tests.
- **After the restart edit:** `telemetry-registry-bootstrap`, `run-task-heartbeat`, `run-task-resolve-discipline`, `mcp-task-store`.
- **End of each stage:** full `npm test` on Node 24 with ports 7225 and 7226 free, then restore the date-churned `llms*.txt` files.
- **Pin audit:** `git diff a8c8a32a0 -- extension/ai/agent-loop.js extension/ai/tool-executor.js extension/ai/tool-definitions.js extension/ai/screenshot-attachments.js` is empty; the only test edits are new files, two chain entries, two list entries and the two import counts.

**Stage 1 is done when:**
- With the setting absent or `legacy`, the old loop's requests are byte-identical with and without the new files loaded, and the chain is green.
- With `next`, every scenario and invariant passes under both loaders and both drivers.
- Every planted fault is caught.

## Risks and the check for each

| Risk | Check |
|---|---|
| Hidden text pins on `background.js` or `mcp-bridge-client.js` | Targeted tests after each edit, then the full chain |
| The word `importScripts` in a new comment | `grep -c importScripts extension/background.js` equals 331 |
| Another session commits or runs the chain in this worktree | `git status` and `git log -1` before each commit; port check before the chain |
| Classic-script, Node 20 or Chrome 116 incompatibility | Worker loader on every scenario; a forbidden-API scan in the suite |
| A failed load leaves a half-defined loop | `FsbLoop` assigned last; a planted load fault; the switch falls back to legacy |
| The MCP snapshot is written by session id but read by agent id | A new test ties the two; a fallback lookup if it fails |
| The 450-line core ceiling | A scenario asserts the line count; overflow moves helper text to the context file |

## What later stages need from you

- **Stage 0 (optional):** provider keys in the environment to run the live cache check.
- **Stage 2:** a Chrome session with the unpacked extension and the setting flipped by hand; a running LM Studio model for the long-call cells; ideally an Anthropic account created after 2026-08-31 for the history-edit gate.
- **Stage 3:** approval and spend for 20 to 30 tasks run three times on both loops, and someone to read the end states.
- **Stage 4:** the default flip. **Stage 5:** permission to delete the old loop and its tests.

## Not in this plan

- Stages 2 to 6, including any real-Chrome run, the worker-lifetime experiment and the comparison.
- An OpenTabs snapshot refresh.
- Pushing, opening a PR, or touching the 0.9.96 hot patch (PR #166).