# 0079. Visitors can talk to the website's assistant

- Status: Accepted
- Date: 2026-12-26

It replaces one rule of [0067](0067-the-website-answers-questions.md), "No microphone". It follows [0058](0058-voice-mode-keeps-listening.md), which made voice mode for Heads up.

## Context and problem statement

The assistant on the website took typed questions only. The owner asked for continuous voice, as in Heads up: press the mic once, talk, and go on talking until you end it. A website is a harder place for that. A visitor has installed nothing and agreed to nothing yet, FSB pays for what they say, and each browser opens a microphone in its own way.

## Considered options

1. The extension's own listener, built into the website as it is, with FSB's server between it and the speech model.
2. The browser's own speech recognition.
3. A mic that writes into the text box, and the visitor sends the words.

## Decision outcome

Option 1. The listener already tells a voice from a noise and the end of a sentence from a pause, and it has been in use in Chrome and Safari. Option 2 leaves it to each browser who gets to hear the visitor, and not every browser has it, so the card before the first use could not say where the audio goes. Option 3 is dictation, and the owner asked for a conversation.

## Consequences

- **A card comes before the microphone.** The first press of the mic in a visit says that the audio goes through FSB's server to OpenRouter and that the server keeps none of it, with Start listening and Not now. Only then does the browser ask. The answer is not stored, so the next visit asks again.
- **Every finished sentence is a question.** One that comes while an answer is on its way is added to it. "Stop", a goodbye, and a lone "okay" or "thank you" are settled in the browser, without the model.
- **The model that answers also says when a sentence was not meant for it** (`not_for_me`, a tool it has for spoken questions only), so there is no second call. Such a sentence leaves no trace in the chat. It does count against the visitor's questions of the day: it costs as much as a question, and that it was spoken is only what the page says.
- **The last answer stays until it is clear that a sentence was a question.** The question as it was understood then stands above the new answer, in `--fsb-ov-pill-said`, because a word can be heard wrong.
- **Answers are shown, not read aloud**, in one or two short sentences, as in Heads up ([0061](0061-a-spoken-task-answers-in-a-few-words.md)). While the mic is on, a screen reader is given the answers and not every step, which the mic would hear.
- **It ends** with the red square, a goodbye, five minutes of quiet, another tab in front, or a used-up limit. It also ends after eight sentences in a row that were meant for somebody else, or a television would go on spending with nobody asking. When it ends by itself, a card says why.
- **It looks like Heads up:** level bars, the words in the status line, the round button in `--fsb-ov-recording`. The pill keeps one size for as long as the mic is on.
- **A link still needs a press.** Nobody can open another website by saying so, least of all somebody else in the room.
- **It spends the assistant's budget**, under the same two ceilings. Even the shortest recording is billed as ten seconds, so each costs the same; a spoken question came to less than a tenth of a cent in tests. An address may send 100 recordings a minute and 500 a day. Its questions went from 8 a minute and 40 a day to 20 and 100, because somebody who talks asks more.
- **A change to `voice-host.js` or `voice-transcribe.js` changes the website too.** The container is given the files it needs of the extension by name, and [`concierge-assistant-contract.test.js`](../../tests/concierge-assistant-contract.test.js) fails when one is missing.
- **The website lets its own pages use the microphone** (`microphone=(self)`), and nobody else. Before, it was off for all.
- **The page brings the sound to 16 kHz itself** (`voice-frames.js`), because Firefox connects no microphone to an audio context of another rate.
- **English only**, like the rest of the bar.

## Evidence

[Showcase surface](../surfaces/showcase.md#assistant) · [`assistant-voice.ts`](../../showcase/angular/src/app/core/assistant/assistant-voice.ts) · [`voice-frames.js`](../../showcase/angular/public/voice-frames.js) · [`concierge.js`](../../showcase/server/src/routes/concierge.js) · [`concierge-assistant-server.test.js`](../../tests/concierge-assistant-server.test.js)
