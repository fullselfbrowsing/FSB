# 0062. The autopilot waits for the user when the browser asks something

- Status: Accepted
- Date: 2026-12-24

It adds a rule to the [Heads up surface](../surfaces/heads-up.md).

## Context and problem statement

A page can put up a box of the browser's own: `alert()`, `confirm()`, `prompt()`, or "Leave site?" when somebody is about to lose unsaved changes. The page stands still until the box is answered. The autopilot did not notice. A navigation the browser was still asking about came back as "ok · page changed", and each step after it waited two and a half minutes for a page that could not answer, then failed as if the tool were broken. All of it ran on the task's own time.

An outside agent over MCP has been told of such a box since 1.0.0, and answers it with the keyboard tools. The autopilot never got either half of that.

## Considered options

1. Wait for the user, and tell the model what they answered.
2. Let the model answer, as an outside agent does.
3. FSB answers by itself, always with Cancel or Stay.

## Decision outcome

Chosen option: 1. Most of these boxes stand before something that cannot be taken back: text that is lost, an order that goes out. The autopilot works in the user's own tabs with the user beside it, so the one who can decide is there. Option 2 gives the autopilot a new power over exactly those moments. It can be added later for a page's own "Are you sure?", if waiting turns out to be a nuisance. Option 3 decides for the user too, and the task cannot go on.

## Consequences

- **What the user chooses is what the model is told.** After Leave or OK the task goes on, on the page that is there now. After Stay the step has failed: the model is told not to leave that page again, and to open the address in a new tab or to end and say what is left. For a page's own box it learns which button was pressed, never what was typed.
- **The task's time stands still** while a box is open in its tab, for ten minutes at most (`boxMs`), as it does for the vault's sheet. A task that an outside agent started keeps its 150 seconds, since its client is waiting.
- **After ten minutes the page is given up, not the task.** Steps on that page are refused at once. The model can work in another tab, or end and say that the page waits for an answer.
- **An answer is not a fault.** A step that ends in Stay, or without an answer, is left out of the failure diagnostics.
- **Nothing new shows on the page.** It stands still, and the pill, the bar and the ring in its icon with it. The box itself is what the user sees. Chrome brings a tab forward for "Leave site?" only: a page's own message or question in a tab behind another waits until the user goes there.
- **FSB's debugger is what keeps such a box open.** In a tab behind another Chrome lets an `alert` go and answers a `confirm` with Cancel, both at once, but not while a debugger is on the tab. So the page waits longer than it would without FSB, and the user gets to answer.
- **Safari has no such debugger.** There a guard in the page lets the user answer a message or a question and reports which button they pressed (`fsbDialogGuardInPage`, mode `ask`). FSB learns of the box only then, so the task's time does not stand still ([0063](0063-safari-gets-the-autopilot.md)). "Leave site?" is not reported.
- **FSB must hold the browser's debugger on the tab to see a box.** It does on the tab a task starts in and on every tab the task opens. It does not on a tab the user had open and the task only switched to, nor after the user ends debugging. A navigation that has not left its page then says so, and that the browser may be asking.

## Evidence

[Heads up](../surfaces/heads-up.md) · [`loop-tools.js`](../../extension/ai/loop-tools.js) `watchBoxes`, `arrive`, `boxLine` · [`dialog-watch.js`](../../extension/utils/dialog-watch.js) `onClosed` · [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js) "the browser's own boxes" · [dialog-watch.test.js](../../tests/dialog-watch.test.js) · [Browser tools: JavaScript dialogs](../../mcp/docs/browser-tools.md#javascript-dialogs)
