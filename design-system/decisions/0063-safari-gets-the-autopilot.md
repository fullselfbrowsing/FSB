# 0063. Safari gets the autopilot, and hears through FSB's Mac app

- Status: Accepted
- Date: 2026-12-25

It replaces what [0051](0051-autopilot-back-on-in-chrome.md), [0054](0054-heads-up-replaces-the-side-panel.md), [0055](0055-icon-opens-the-search-homepage.md), [0056](0056-the-autopilots-tab-comes-forward-and-glows.md), [0057](0057-the-mic-comes-back-inside-heads-up.md) and [0058](0058-voice-mode-keeps-listening.md) say about Safari. The rest of each stands.

## Context and problem statement

Safari ran MCP-only. That was the contract of [0029](0029-chrome-mcp-only-until-autopilot-returns.md), and Safari kept it when the autopilot came back in Chrome: no text box, no model calls, no mic. Nobody had decided that Safari should go without. Chrome makes the model calls and hears the microphone in its offscreen document, and Safari has no such page. Three more things stood in the way:

- Safari unloads an extension's worker 30 seconds after its last event. A model call can take longer.
- Safari starts a microphone only on a page that is in front, and drops the grant minutes after the microphone goes quiet. FSB's address in Safari is a new one at every start of Safari, so a grant would not be remembered.
- A coding agent as the engine, and `run_task`, need the pairing with FSB's local host. Safari's native messages go to a sandboxed helper that cannot make it.

The owner asked for the autopilot, the mic and continuous voice mode in Safari too.

## Considered options

1. Leave Safari MCP-only.
2. Run the model calls in Safari's worker, and take the microphone from FSB's Mac app.
3. Run both in a tab of FSB's own that stays open.
4. Run both in the Mac app.

## Decision outcome

Chosen option: 2. The provider bundle needs nothing a page has: loaded into a worker with no page behind it, it streamed replies in the three formats FSB uses. Safari keeps a worker loaded while a page holds a port that the worker writes to, and every page FSB works on holds one already. FSB's Mac side may open a microphone whatever page is in front, and macOS remembers what the user answered.

Option 3 needs a tab the user must not close, and Safari stops a microphone in a tab that is not in front. Option 4 would move the loop, its tools and its prompt into Swift or into a second JavaScript engine, while the page tools stay in the extension.

## Consequences

- **A switch for each browser.** `SAFARI_BUILT_IN_AI` sits beside `CHROME_BUILT_IN_AI` in `platform-adapter.js`. Set to false, Safari is MCP-only again with every gate of 0029.
- **What a browser's autopilot can do has a name.** `caps.delegation` (a coding agent as the engine), `caps.runTask`, `caps.micHost` (`offscreen` or `native`) and `caps.voiceInput` (the mic in the bar). Code asks for the one it means, never for the browser.
- **Heads up in Safari is the same bar,** with the same two frames, pill, cards and copy. Safari writes FSB's address with capital letters in one place and small ones in another, so the bar and its controller compare the two without regard to that.
- **The icon** opens Heads up on a page. Where the bar cannot show, such as the Start Page or a site FSB is not allowed on, it opens the control panel. Safari has no search API, so there is no homepage to open, and the Toolbar Icon card is not shown there.
- **The engine is an API provider, always.** Safari's provider list has no coding agents. A saved choice of one reads as the API provider saved beside it, and a hand-off to an agent is refused in words that say why.
- **`run_task` stays off in Safari.** The server and the extension both refuse it, and name the direct tools.
- **A key is pasted.** Sign in with OpenRouter needs an API Safari does not have.
- **A task needs a page that holds the worker.** The pages FSB works on do that. [`worker-awake.js`](../../extension/utils/worker-awake.js) only watches. When a task runs and no page holds the worker, it writes that to the log and puts FSB's scripts into the task's tabs again.
- **The microphone is native.** [`MicCapture.swift`](../../safari/FSB/Shared/MicCapture.swift) opens it, and the worker reads what it hears over native messages, 20 ms at a time. It closes by itself when the worker stops asking for five seconds. Nothing is written to disk, and macOS shows its orange dot while it is open.
- **Voice comes in two steps.** First the microphone and a test of it: the control panel's Voice Input card shows what macOS says about the microphone, with **Test microphone** and a level bar, while its three settings are greyed out. FSB's Mac app has the same row in its window. Then dictation and voice mode, with [`voice-host.js`](../../extension/offscreen/voice-host.js) in the worker. Safari will not offer the browser's own speech recognition, which needs a page. Since [0066](0066-safaris-bar-gets-the-mic.md) the second step is in.
- **Onboarding** runs both of its paths in Safari, without the Pin step: Safari puts an enabled extension in its toolbar itself.
- **The control panel approves a card fill for an older MCP server on every build,** whichever way tasks run. Before, it did so only while a build was MCP-only.
- **Safari's limits stay** for the autopilot as for outside agents: clicks and keys are page events, a screenshot shows the visible part, replay is unavailable, and a page in a tab behind another is not kept drawing. Of [0062](0062-the-autopilot-waits-when-the-browser-asks.md) one half holds: the user answers a page's own message or question, and the model is told which button they pressed. Safari does not say that a box is open, so the task's time runs on meanwhile, and a step waits 150 seconds at most.
- **The tab glow ([0056](0056-the-autopilots-tab-comes-forward-and-glows.md), [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md)) is untested in Safari.** It is drawn into the tab's icon, which Safari may not redraw. The task's tab comes forward as in Chrome.
- **A press on a disabled control is refused** on the page-event path, in every browser: an event sent to a disabled button still reached the page's listeners. Safari's autopilot uses that path for every click.

## Evidence

[Heads up](../surfaces/heads-up.md) · [Control panel](../surfaces/control-panel.md) · [Onboarding](../surfaces/onboarding.md) · [`platform-adapter.js`](../../extension/utils/platform-adapter.js) · [`build-safari.mjs`](../../scripts/build-safari.mjs) `WORKER_MODULES`, `WORKER_LOADS` · [`agent-loop-pi.js`](../../extension/ai/agent-loop-pi.js) `connect` · [`port-pair.js`](../../extension/utils/port-pair.js) · [`native-mic.js`](../../extension/utils/native-mic.js) · [safari-autopilot.test.js](../../tests/safari-autopilot.test.js) · [pi-in-worker.test.mjs](../../tests/pi-in-worker.test.mjs) · [worker-awake.test.js](../../tests/worker-awake.test.js) · [native-mic.test.js](../../tests/native-mic.test.js) · [FSB for Safari](../../safari/README.md)
