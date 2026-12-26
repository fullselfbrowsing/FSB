# 0058. Voice mode keeps listening, and spoken words stand on the pill

- Status: Accepted
- Date: 2026-12-24

It builds on [0057](0057-the-mic-comes-back-inside-heads-up.md), and it adds one exception to [0009](0009-secret-input-in-extension-frame.md), which keeps typed text out of the page.

## Context and problem statement

The owner asked for a second way to use the mic: it stays on while FSB works, a task starts on the obvious part of a sentence before the sentence ends, corrections are spoken, and it goes on until the user says goodbye. Four boards and a motion loop of the "Autopilot redesign" canvas draw it: level bars on the pill, the user's words in its line while they speak, and "Got it. Only stovetop kettles" after them.

- Words have to come back while the user is still speaking, and the first step has to follow within moments. Few models are quick enough at both.
- The pill sits in the page. [0009](0009-secret-input-in-extension-frame.md) and DESIGN.md keep what the user types for FSB in an extension frame.
- An open microphone next to a model that acts can hear people who are not talking to it.

## Considered options

1. A setting of its own, off by default, locked to two models on OpenRouter. The spoken words are drawn on the pill.
2. The same, with whatever model the user has picked.
3. The same as 1, with the spoken words in an extension frame laid over the pill.

## Decision outcome

Chosen option: 1. The owner chose the lock: Whisper large v3 turbo for the words, and the paid Nemotron 3.5 Lightning for the tasks and for sorting what was said.

Option 2 makes the mode as slow as the slowest model anyone picks, and an early start only helps when the first step comes quickly. Option 3 keeps a frame alive on every page for one line of text, and every navigation would end it in the middle of a sentence.

## Consequences

- **The setting** is `voiceContinuous`, in the Voice Input card, off by default. The switch is greyed out, with a line that says why, unless voice input is on, an OpenRouter key is saved and OpenRouter offers both models (`FsbVoiceModels.continuous`). It keeps its value meanwhile. While the mode cannot run, a press of the mic dictates.
- **OpenAI's key does not carry it**, because neither model is on OpenAI's API.
- **A task that is typed keeps the user's own model.** The lock holds for spoken tasks only.
- **The spoken words are the exception to 0009.** They stand on the pill, at most the last 120 characters, from the moment they are heard until the sentence ends. The rule is there because a page hears every key pressed in it. It does not hear the microphone, and it cannot read the closed shadow root the content script made. They are hidden from screen readers, which would talk over the user. A password is typed in the vault's sheet, never spoken, and the first-use card says where the words go. Text that is typed stays in the frame.
- **Recordings leave the words out.** The lines that hold them have the class `words`, and `page-recorder.js` writes an ellipsis instead.
- **A task starts early only with nothing at work**, on three words that two transcripts agree on, and never while a tab in the same window plays sound. Until the sentence is complete such a task may look at the page and may not change it.
- **Each finished sentence is sorted** by one short call to the same model: a task, a correction, the next task, stop, goodbye, or not meant for FSB. With no answer in time it counts as a task or a correction, so nothing said to FSB is lost. A sentence of nothing but "okay", "thank you" or the like is ignored without that call, unless FSB's last answer ended in a question.
- **The log holds what the mic did**: how long and loud a sound was, how sure Whisper was, and what became of the sentence. It never holds a word of it.
- **What FSB took from a sentence is on the pill and read out** (`.pl-live`), because the user is not looking there while they speak.
- **It ends** with the red square, a goodbye, five minutes of quiet, its tab, its setting or its key.
- The three words, the time to sort and the pace of the transcripts were chosen before anything was measured in a live browser.
- Safari has no text box, so it has no voice mode. Replaced by [0063](0063-safari-gets-the-autopilot.md): voice mode comes to Safari after the microphone has been heard on a Mac.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [Overlays surface](../surfaces/overlays.md) · [Control panel surface](../surfaces/control-panel.md) · [`voice-session.js`](../../extension/utils/voice-session.js) · [`voice-models.js`](../../extension/utils/voice-models.js) `continuous` · [`visual-feedback.js`](../../extension/content/visual-feedback.js) `setVoice`, `setSaid` · [`page-recorder.js`](../../extension/content/page-recorder.js) · [voice-session.test.js](../../tests/voice-session.test.js) · [heads-up-bar.test.js](../../tests/heads-up-bar.test.js) · [page-recorder-content.test.js](../../tests/page-recorder-content.test.js)
