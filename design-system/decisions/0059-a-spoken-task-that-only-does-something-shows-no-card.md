# 0059. In voice mode, a task that only does something ends without a card

- Status: Accepted
- Date: 2026-12-24

It builds on [0058](0058-voice-mode-keeps-listening.md), and it changes one rule of the [Heads up surface](../surfaces/heads-up.md): that every answer shows in a card.

## Context and problem statement

After the first live test of voice mode the owner asked for less on the page. "Open YouTube" and "open the first result" need no answer: the user sees the page change. A card that says "I opened YouTube" covers part of that page, and somebody who is talking has to reach for the mouse to close it.

## Considered options

1. The run answers with the one word "Done" when it was only asked to do something. The bar shows no card for that answer.
2. A second call to a model sorts each answer into "needs a card" or not.
3. No spoken task shows a card; answers are only in the history.

## Decision outcome

Chosen option: 1. The run knows best whether it was asked a question, the last reply gets shorter, and no call is added. Option 2 costs time and money after every task. Option 3 hides the answers people asked for.

## Consequences

- **One line in the rules of a spoken run** (`VOICE_RULES`): the summary is "Done" when the user only asked to do something and it is done, and the answer when they asked a question or for information.
- **The bar marks such a result `quiet`**, and `resultCard` gives it no card, whatever opens and closes on top of it. The pill says Done with the time, the tab's ring still shows, and the conversation has the answer.
- **Only the bare word counts.** If the model says more than that, its answer shows in a card.
- **Everything else shows its card as before**: a typed task, also while voice mode is on; a task that failed or was done in part; and one with text that came back to the box, since the card says why.
- **A quiet Done goes when voice mode does.** Without a card there is nothing on the page to close it with. For the same reason a task that ends after the mic is off shows its card. An open box keeps it until the box closes, so a follow-up can still be typed.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) `resultCard` · [`loop-context.js`](../../extension/ai/loop-context.js) `VOICE_RULES` · [heads-up-controller.test.js](../../tests/heads-up-controller.test.js) · [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js)
