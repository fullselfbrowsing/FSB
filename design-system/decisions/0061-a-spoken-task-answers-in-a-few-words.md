# 0061. A spoken task answers in a few words, and once

- Status: Accepted
- Date: 2026-12-24

It builds on [0059](0059-a-spoken-task-that-only-does-something-shows-no-card.md).

## Context and problem statement

In the owner's second live test of voice mode the answers were too long. "Open chess.com" ended with 58 words on the links of that page. A question about deals on a wishlist got 159 words: a summary, then the same four offers again as a list. "Alright, thank you very well." became a task of its own, which summed up the one before. The tool that ends a task asks for "a summary of what was accomplished", and FSB showed the text beside that call below its summary.

## Considered options

1. Rules for the length of an answer, closing tools that ask for less in a spoken task, and the closing call alone in the card.
2. Cut a long answer in the card, with a button for the rest.
3. A second call to a model that shortens each answer.

## Decision outcome

Chosen option: 1. The model that writes the answer can make it short at no cost. Option 2 hides the end of an answer that was not written to be cut, and somebody who is talking has to press a button for it. Option 3 adds time and money to every task.

## Consequences

- **A question gets one or two short sentences, the answer first.** Several things asked for get one short line each. How FSB found it, what else is on the page and what the user said stay out (`VOICE_RULES`, `SPOKEN_TEXT`).
- **"Done" is still all a task says that only did something**, and so is the answer to words that ask for nothing.
- **The card shows the closing call and no text beside it.** That text can be the answer itself, so when it is longer than the summary the model is asked once to put the answer there (`besideHold`). This costs one short call, and only when the model breaks the rule. Whatever it closes with then is shown.
- **Thanks in a whole sentence start nothing.** More of them are known without a model, and the model that sorts the rest is told.
- **"Got it" stands alone** when there is nothing to add. It was "Got it. Adjusting the plan". With what FSB understood, "Got it. Only stovetop kettles", it stays: that shows whether FSB heard right. A typed correction has the same line.
- **Typed tasks and MCP clients keep their answers** as they were. Somebody who types is looking at the box and may want the detail.
- **The length is a rule for the model, not a limit in code.** A model can still write more.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [`loop-context.js`](../../extension/ai/loop-context.js) `VOICE_RULES`, `besideHold`, `endingFor` · [`loop-tools.js`](../../extension/ai/loop-tools.js) `SPOKEN_TEXT` · [`voice-transcribe.js`](../../extension/utils/voice-transcribe.js) `FILLERS` · [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js) · [voice-session.test.js](../../tests/voice-session.test.js)
