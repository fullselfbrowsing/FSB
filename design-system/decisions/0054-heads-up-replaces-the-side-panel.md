# 0054. Heads up: the autopilot moves from the side panel onto the page

- Status: Accepted
- Date: 2026-12-21

It needs the pill at the bottom center, where [0050](0050-pill-starts-at-the-bottom-center.md) put it. It moves what [0051](0051-autopilot-back-on-in-chrome.md) and [0052](0052-composer-stays-live-during-a-pi-run.md) put in the side panel and the popup.

## Context and problem statement

One run showed in two places. The side panel held the task, the messages and the answer, while the page held the status pill for the same run. The side panel also took width from the page FSB works on, and it needed a fallback window (the popup) wherever Chrome could not open it. The owner's "Autopilot redesign" boards merge the two: click FSB, type in a bar at the bottom of the page, watch the pill work, steer or stop it there, and read the answer in a card above it.

The boards draw the text box and the answers on the page. Text typed into a page's own document reaches the page's listeners, a shadow root included ([0009](0009-secret-input-in-extension-frame.md)).

## Considered options

1. Remove the side panel and the popup. The status pill opens into the bar, and everything the panel did opens in cards above it. What the user types and reads sits in extension frames.
2. Keep the side panel for history, answers and approvals, and use the bar only to start and steer.
3. Keep both and let the user choose.

## Decision outcome

Chosen option: 1, by the owner. Options 2 and 3 keep two places for one run.

The surface is called "Heads up" in the code and the docs. It is a name, so it stays English in every locale. Its rules are in [Heads up](../surfaces/heads-up.md).

## Consequences

- **The page never sees the text.** The bar's buttons are in the pill's shadow root, now closed. The text box and the cards are two frames of `ui/heads-up.html`, which show nothing until the worker accepts a one-time token. Buttons take only real clicks.
- **The worker holds the state.** A page's frames die on every navigation, so the draft, the queue, the answer and the conversation live in `utils/heads-up-controller.js`, one entry per tab.
- **Pages Chrome keeps extensions off**, such as a new tab or the Web Store, have no bar. There the toolbar icon opens the control panel, so a task can no longer start from a new tab.
- **Bottom center is the pill's first position**, for outside agents too. It keeps the bar near the hand and leaves room for a card above it. [0050](0050-pill-starts-at-the-bottom-center.md) made the same change and moves saved positions there once; one chosen after that stays.
- **Stop is a round button beside the pill** in place of the 24px glyph inside it, one click away: press the pill, then Stop. An outside agent gets Stop only.
- **Typing goes first.** While the user types in the steer box, a call that needs the keyboard waits, for 60 seconds after the last key at most. Clicks and reads go on. The wait does not count against the run's time, unless an MCP client waits for that run.
- **The motion overshoots.** The buttons pop out from behind the pill with `cubic-bezier(0.3, 1.5, 0.5, 1)` and the card opens with `cubic-bezier(0.5, 0, 0.15, 1.22)`, the pill's own two curves from the owner's boards. This is the recorded exception to "no bounce, spring or scale-in" in [the motion foundation](../foundations/motion.md), for the status pill, the bar and its cards only. Under `prefers-reduced-motion` they change at once.
- **Vault prompts are on the page.** Autopilot asks in the credential sheet that MCP clients already use, with one new step to choose between saved logins. It fills the sign-in form and leaves the button to the model. An older MCP server's card approval opens the control panel.
- **One engine.** Every run takes messages. The loop built on pi (`extension/ai/agent-loop-pi.js`) is the only one: the older loop, which could not read a message mid-run, and the `fsbLoopEngine` switch left with the side panel, by the owner's decision.
- **Voice input is out for now.** Its code, settings and strings stay, and the settings card is hidden. The boards show no microphone. It came back inside the text box with [0057](0057-the-mic-comes-back-inside-heads-up.md).
- **Safari** keeps the MCP-only contract ([0029](0029-chrome-mcp-only-until-autopilot-returns.md)): the pill, its new place and the Stop button, and no text box. The Safari build leaves the two frames out. Replaced by [0063](0063-safari-gets-the-autopilot.md): Safari has the bar and ships both frames.
- **The toolbar icon learns the color scheme from fewer places.** The side panel and the popup used to pass the system's light or dark setting to the worker, which cannot read it. Only the Control Panel does now, so with System chosen the icon follows a switch of the system's setting while the Control Panel is open, or the next time it opens.
- **The `sidePanel` permission is gone.** Chrome keeps an install's "open the panel on icon click" setting across updates. Checked in Chrome 159 with that setting saved: once the manifest names no panel, a click on the icon opens the bar, on pages that were open before the update too.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [In-page overlays](../surfaces/overlays.md) · [Vault](../surfaces/vault.md) · [`heads-up.js` on the page](../../extension/content/heads-up.js) · [`heads-up.js` in the frames](../../extension/ui/heads-up.js) · [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) · the "Autopilot redesign" canvas in [sources.md](../sources.md)
