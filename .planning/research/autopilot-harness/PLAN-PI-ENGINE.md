# Put pi inside the FSB autopilot, and add OpenRouter sign-in

## Context

The original idea for the autopilot was a condensed pi harness living inside the extension: pi's loop, FSB's tools, signed in to a model provider. The loop built in November and December matches pi's core but is FSB's own code, and it lacks four things pi has: conversations that carry on, messages while it works, streaming replies, and switching models mid-conversation.

Decided on 2026-12-16:
- **Engine:** embed pi's own packages (`@earendil-works/pi-agent-core` and `@earendil-works/pi-ai`, both 1.10.0, MIT) as the autopilot's engine.
- **Sign-in:** add Sign in with OpenRouter. Keep API keys. Keep Claude Code and Grok Build as hand-offs in the same provider list.

Outcome wanted: the autopilot runs on pi's loop with FSB's 53 tools and FSB's safety rules on top, behaves like pi in the four missing ways, and can be signed in without pasting a key.

## What the research settled

- **API keys and agent logins cannot be merged.** Claude Code and Grok Build keep their login inside their own CLI profile (`mcp/src/agent-providers/grok-auth.ts` runs `grok login --oauth`). Anthropic's terms forbid other apps from using Claude plans. xAI documents API keys only. Pi's own logins (ChatGPT, Copilot, Grok, Claude) need Node and a loopback server, so they do not come along into an extension.
- **OpenRouter sign-in fits an extension.** Its PKCE flow needs no app registration, accepts an `https` callback, and returns a key the user can cap and revoke. The key drops into the existing `openrouterApiKey` setting.
- **Pi runs under Chrome's rules.** Its argument checker (`pi-schema`) generates no code, and its Anthropic and OpenAI clients already set the browser flag. `pi-agent-core` is about 60 KB and takes the model call as a function (`streamFn`), so the loop and the provider code can live in different places.
- **Pi's loop has the hooks FSB's rules need** (table below). Pi's LLM-summary compaction and its session files are in `pi-coding-agent`, which is a terminal app and is not embedded. (The summary step was ported on 2026-12-21: see `DECISIONS.md`, "Summary before a trim".)

## Design

**Where things run.** Pi's loop runs in the service worker, next to FSB's tools and sessions. Pi's provider code runs in the offscreen document, where provider calls already go, and streams events back over a `chrome.runtime` port. This is the pattern `pi-agent-core`'s own `proxy.ts` uses. It keeps the heavy provider SDKs out of the worker and keeps the offscreen document as the only path to a provider.

**FSB's modules that stay:** `extension/ai/loop-tools.js` (tool list, bounded dispatch, outcome labels, secret scrub, sign-in, page recording) and `extension/ai/loop-context.js` (system prompt, notes, trim, endings, labels). The pi adapter calls them.

**How FSB's rules sit on pi:**

| FSB rule | Pi mechanism |
|---|---|
| One browser action at a time | `toolExecution: 'sequential'` |
| After a call that is not "ok", skip the rest of that reply | `beforeToolCall` returns `{ block: true, reason }` with FSB's "skipped" text |
| A run ends only on `complete_task`, `partial_task` or `fail_task`; the two holds on a false success | The closing tools are pi tools. A held claim returns an error result. An accepted one ends the run after that batch (`terminate`, or `abort()` when the batch is mixed) |
| A reply with no tool call does not end the run | The adapter queues FSB's note as a follow-up when pi would otherwise stop |
| Notes at 3, 5 and 8 repeats; redirect and new-tab notes | `agent.steer()` |
| Size trim, request scrub, screenshot cap | `transformContext` and `onPayload` |
| Step and time limits, with the model writing the report | Count `turn_end`; last turn with `toolChoice: 'none'`; `abort()` at the hard deadline |
| Overlay line, restart marker, page recording | Pi's events (`turn_start`, `message_update`, `tool_execution_start/end`) |
| Retries, reasoning replay, cache marks, context windows, cost | Pi-ai (`maxRetries`, `sessionId`, `cacheRetention`, its model table) |

**The four pi behaviours:**
- **Conversations that carry on.** Pi's message list is saved per side-panel conversation (IndexedDB in the worker, last 50 conversations, image bytes left out). A follow-up loads it into `agent.state.messages` and prompts. This replaces the 1,500-character "Earlier in this conversation" block. MCP `run_task` runs have no conversation and stay one-shot.
- **Messages while it works.** Pi's rule: Enter while a run is active sends a steering message, which the model reads after the current tool calls finish. A queued follow-up (Alt+Enter) waits and is sent as the next task when the run ends.
- **Streaming.** Text deltas reach the side panel's status line, throttled.
- **Switching models.** A follow-up uses whatever model is selected. Pi-ai drops the previous model's reasoning blocks and keeps text and tool calls.

## Steps

Work continues on `LakshmanTurlapati/autopilot-retire-legacy`. Commits follow the repo rules: no attribution lines, explicit paths, local only until asked. Each step leaves the chain green.

**0. Lock the baseline.** The second stage 3 batch finished (84 of 84) but was never judged. Run `scripts/autopilot-live/judge.mjs` on `.context/live/stage3b`, read the runs, and write `STAGE-3-RESULTS.md` from the draft in `.context/milestone/`. Decision 0051 cites that file and it does not exist. Copy the original pasted plan and this plan into `.planning/research/autopilot-harness/`. These numbers are what the pi engine is measured against.

**1. Bundle pi and prove it loads.** No behaviour change.
- `package.json`: add both pi packages, pinned exactly.
- `esbuild.config.js`: two entries, built and committed like `extension/dist/offscreen/lattice-host.js`.
  - `extension/pi/worker-entry.js` to `extension/dist/pi/agent.js`: IIFE, one global `FsbPi` (pi's `Agent` plus the port stream client).
  - `extension/offscreen/pi-host.js`, bundled into the offscreen page: imports only `pi-ai/api/openai-completions`, `anthropic-messages` and `google-generative-ai`, and the model tables for xAI, OpenAI, Anthropic, Google and OpenRouter. LM Studio and custom endpoints are described as custom `openai-completions` models.
- A test that scans both bundles: no `node:` import, no `eval` or `new Function`, nothing Chrome 116 or Node 20 lacks (reuse the forbidden-API list in `tests/agent-loop-e2e.test.js`), and a size ceiling.
- Exit check: both bundles load in the Node harness and in real Chrome, and worker start-up time is unchanged within noise.

**2. The pi engine behind a switch.** `fsbLoopEngine` in storage: `next` (default, today's loop) or `pi`.
- New `extension/ai/agent-loop-pi.js`, global `FsbPiLoop`, same `run(sessionId, options)` signature as `FsbLoop.run`, plus `steer(sessionId, text)`. It builds the pi `Agent`, wires the table above, and ends a run exactly as today (one terminal message, same session fields, same MCP snapshot).
- `extension/offscreen/pi-host.js`: answers the port, calls pi-ai, posts events without the `partial` field, aborts when the port closes.
- `extension/background.js`: one guarded load line, the engine read in `handleStartAutomation`, and the busy-tab check for both engines.
- Tests: `tests/agent-loop-pi-e2e.test.js` ports the behaviour scenarios from `tests/agent-loop-e2e.test.js` (endings, holds, notes, limits, stop, scrub, cards, sign-in, recording, restart). The scripted model moves to `streamFn`, using pi-ai's faux provider. Scenarios about request shape are not ported, since pi-ai owns the three wire formats now. `tests/tools/agent-loop-pi-faults.js` plants faults in the adapter and the offscreen host. Register both in `package.json` and `REFINEMENT_ROOT_TEST_COMMANDS`, and update the `importScripts` counts in `tests/lattice-provider-bridge-smoke.test.js`.

**3. The four pi behaviours** (pi engine only).
- New `extension/ai/loop-session-store.js` for saved conversations; cleared with the conversation.
- `extension/background.js`: a `steerAutomation` action.
- `extension/ui/sidepanel.js`: send while running, the queued follow-up, and streamed text in the existing status element. No change to `sidepanel.html` or `sidepanel.css`, which are hash-pinned. New copy goes through `extension/_locales/*/messages.json`.
- `design-system/surfaces/side-panel.md` and a decision record for the composer staying live during a run.

**4. Sign in with OpenRouter.**
- `extension/manifest.json`: add `identity` (it shows no install warning; confirm on a packed build).
- `extension/ui/control_panel.html` and `options.js`: a button in the OpenRouter group. `chrome.identity.launchWebAuthFlow` opens `https://openrouter.ai/auth` with a PKCE challenge, the code is exchanged at `/api/v1/auth/keys`, and the key is saved as `openrouterApiKey` with a "signed in" marker and a Sign out button. Hidden where `builtInAI` is false, so Safari is untouched.
- `--fsb-*` tokens, 44px targets, visible focus, copy in ten locales, `design-system/surfaces/control-panel.md`.

**Status, 2026-12-21.** Step 6 is done and step 5 was skipped: the owner decided that only pi stays, without the 28-task comparison. The older loop, the `fsbLoopEngine` switch, its suites and its fault tool are deleted (`DECISIONS.md`, "Pi is the only loop"). The 28 tasks still run once on pi before a release.

Step 6 went further than written here. The first loop's remains in `extension/background.js` went as well, and Test connection and the task title moved to pi so the old prompt and provider stack could go with them (`DECISIONS.md`, "Every model call goes through pi").

**5. Measure pi against today's loop.** The live driver already sets `fsbLoopEngine` per run. Extend its OpenRouter patch to the built bundles, then run the 28 tasks three times on each engine and judge them against `BASELINE-PROTOCOL.md`. Pi must match or beat today's loop on right answers and false successes. Record it as a stage results file.

**6. Flip and remove.** Only if step 5 passes. Default to `pi`, then delete `extension/ai/agent-loop-next.js`, the request-building half of `extension/ai/loop-provider.js`, the old autopilot branch in `extension/offscreen/lattice-host.js`, the old e2e suite and fault tool, and the switch. Update `DECISIONS.md`, the changelog and the README.

## Verification

- `npm run build`, then the two new suites under both loaders, the fault tool (every fault caught), `npm run validate:extension` and `npm run test:design`.
- Full `npm test` on Node 24 with port 7226 free; the touched suites on `npx node@20.20.2`, CI's version.
- Offscreen host: a Node test against a local server that speaks each of the three streaming formats.
- Real Chrome, throwaway profile, free model through `free-proxy.mjs`, as in stages 2 and 3. These runs start only on your go, and a full batch takes about three days of free quota.
- By hand in the side panel: correct a task mid-run and see it applied after the current step; ask a follow-up that depends on the earlier page; change model between the two; sign in with OpenRouter (you make the final consent click).
- Optional, needs your keys: `npm run test:provider-cache:live` through pi-ai, to confirm xAI, OpenAI, Anthropic and Gemini still serve the history from cache.

## Risks

- **The bundle uses something Chrome 116 or Node 20 lacks.** Pi declares Node 22. Step 1 finds out. The fix is a small polyfill in the bundle banner, or a higher `minimum_chrome_version`, which would be your call.
- **Pi-ai's requests behave differently from ours** (output caps, cache marks, the OpenAI Responses API). Step 5 measures the result, and the optional cache check covers paid providers.
- **This replaces a driver that was just verified** (174 planted faults, the stage 3 runs). The switch keeps today's loop as the default until pi has passed the same checks.
- **Pi moves fast** (two package scopes and a 1.x line within a year). Versions are pinned exactly and the built bundles are committed.

## Not in this plan

- Pi's ChatGPT, Copilot, Grok and Claude logins, and pi as a hand-off agent.
- Pi's session branching and `pi-web-ui`.
- Steering through MCP `run_task`.
- Safari, which stays MCP-only.
- Pushing or opening a PR.
