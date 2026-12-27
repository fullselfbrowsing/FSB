# 0065. An outside agent's tab glows too, for as long as its pill

- Status: Accepted
- Date: 2026-12-25

It widens who gets the tab glow of [0056](0056-the-autopilots-tab-comes-forward-and-glows.md). The look stays the one [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md) set.

## Context and problem statement

0056 marked only the tab of the built-in autopilot, while the user is on another tab. A coding agent that works through MCP (Claude Code, Codex, Cursor and others), or that got its task from Heads up, left no mark. Yet its tabs are the ones most often behind the user: FSB brings the autopilot's tab forward, and leaves an MCP client's tab where it is. The owner asked for the glow on those as well.

An outside agent sends single calls. Nothing says that it has begun, and often nothing says that it is done.

## Considered options

1. The autopilot only, as before.
2. A mark per call, on and off with each one.
3. The mark goes with the agent's pill, which already lasts from its first action to its last.

## Decision outcome

Chosen option: 3. The page and the tab then say the same thing at the same time, and there is no second clock to keep.

## Consequences

- **An outside agent's tab glows from its first action** and shows the look of a run at work: the site's icon in orange, taking turns with the site's own. It ends when the pill's entry does ([`mcp-visual-session-lifecycle.js`](../../extension/utils/mcp-visual-session-lifecycle.js)): with the agent's last call (`is_final`), with Stop, or 60 seconds after its last action. A read carries no reason for the pill, so it neither starts the mark nor keeps it.
- **It leaves no answer mark.** What an outside agent found is in its own window, not in the tab.
- **A task handed to a coding agent from Heads up has the whole mark**, as an autopilot run has: from the start, and then steady for its answer until the user opens the tab. The answer is in the bar on that tab. The tabs the agent opens for itself are an outside agent's.
- **`run_task` is an outside agent's run.** It glows while it works, and its answer goes to the client that asked.
- **Several agents are several marked tabs.** Each tab says only that someone works there. Who it is stands on the pill.
- **Only the mark is sent** (`mark` in [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) and in the page's [`heads-up.js`](../../extension/content/heads-up.js)). A whole state of the bar could take the pill from the agent, or cut short the moment an ended task shows for. The bar's own runs keep a pill entry too, and are left out there (`outside`): the bar knows them better.
- **An agent does not read the mark as the page's doing.** The mark changes the page's head every beat, and a change report watches the whole document. FSB's own link and the page's links it sets aside are left out of the report and of its count (`isTabGlow` in [`mcp-tool-dispatcher.js`](../../extension/ws/mcp-tool-dispatcher.js)). What the page does to its icons stays in. An agent that asks for the page's icon link by name can still find FSB's while the mark shows.
- **FSB does not bring an outside agent's tab forward.** That stays as 0056 has it.
- **No mark for the old `start_visual_session` calls.** Only MCP servers older than 0.9.0 send them. They have no end the worker can count on, so a mark could stay on.
- **Known gap.** An agent that thinks for more than a minute between two actions loses the mark, as it loses its pill, and gets both back with the next one. In Safari the mark is still untested.

## Evidence

[Overlays surface](../surfaces/overlays.md) · [Heads up surface](../surfaces/heads-up.md) · `noteTabWork` in [`mcp-visual-session-lifecycle.js`](../../extension/utils/mcp-visual-session-lifecycle.js) · [`heads-up-controller.test.js`](../../tests/heads-up-controller.test.js) · [`heads-up-bar.test.js`](../../tests/heads-up-bar.test.js) · [`mcp-visual-tick-lifecycle.test.js`](../../tests/mcp-visual-tick-lifecycle.test.js) (case R) · [`hung-page-recovery.test.js`](../../tests/hung-page-recovery.test.js) · [`tab-glow-browser.test.mjs`](../../tests/tab-glow-browser.test.mjs)
