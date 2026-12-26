# 0066. Safari's bar gets the mic, and the user's own key writes the words

- Status: Accepted
- Date: 2026-12-25

It carries out the second step of [0063](0063-safari-gets-the-autopilot.md), dictation and voice mode in Safari, and settles what that record left open.

## Context and problem statement

[0063](0063-safari-gets-the-autopilot.md) gave Safari the autopilot, put the microphone into FSB's Mac side, and left the mic in the bar for a second step. Three things were open:

- Chrome's voice host lives in its offscreen document and gets a port from the worker. Safari has no such document.
- Two of Chrome's engines do not fit a microphone outside the browser. FSB's hosted transcription takes a compressed clip, which Chrome records in a page, and the browser's speech recognition needs a page too.
- macOS asks for the microphone, not the browser. It asks when FSB first opens it and waits as long as the user takes, and a no is changed in System Settings, a place no card of Heads up names.

## Considered options

1. The same host in Safari's worker, with the engines that need only the sound: the user's own OpenRouter or OpenAI key. The other two follow when they can be fed.
2. Hold the mic back until FSB's hosted transcription works in Safari.
3. A voice host written for Safari.
4. The browser's speech recognition in a tab of FSB's own.

## Decision outcome

Chosen option: 1. The host needs nothing a page has once the sound comes from elsewhere, so one detector, one rule for the end of a sentence and one path to the engines serve both browsers. Someone with a key can speak in Safari now.

Option 2 keeps a working mic from them for the sake of an engine that is not built. Option 3 is a second detector to tune, when the first is not tuned yet. Option 4 needs a tab the user must not close, and Safari stops a microphone in a tab that is not in front.

## Consequences

- **The switch is on.** `SAFARI_VOICE_INPUT` in `platform-adapter.js` is `true`, on what the tests say: no Mac has run it yet. Set to `false`, Safari's bar has no mic and the three settings of the Voice Input card are greyed out, while the microphone row and its test stay in use.
- **One host, two homes.** `inWorker` in [`voice-host.js`](../../extension/offscreen/voice-host.js) builds the same host over the native microphone, and [`voice-session.js`](../../extension/utils/voice-session.js) reaches it through a pair of ports in the same worker (`connectHost`). The file answers a runtime port only where there is a document, so Safari's worker loads it without a listener of its own. The Safari build takes this one file out of the `offscreen/` folder it leaves out (`KEEP` in [`build-safari.mjs`](../../scripts/build-safari.mjs)).
- **Two engines in Safari.** `NATIVE_WITHOUT` in [`voice-models.js`](../../extension/utils/voice-models.js) names what a microphone outside the browser cannot feed: FSB transcription and the browser's recognition. `route()` leaves them out, and a saved choice of one reads as Automatic. The control panel's Transcription list does not show them in Safari, and the line under it names the two that work. Voice mode needs the OpenRouter key, as in Chrome.
- **No engine is a card.** With no key that can write the words, a press of the mic says what voice input in Safari needs, with Open settings. Chrome never gets there, because the browser's recognition ends its list.
- **macOS asks, and the host says so.** Where the microphone's owner asks the user as it opens, the host sends `asking` first, and the session stops its ten-second wait for the microphone. The question of macOS can stay open as long as the user needs.
- **Three cards for the Mac.** The microphone is off for FSB, with **Open System Settings**; FSB's Mac app did not answer; the microphone could not be opened. Chrome's cards for these causes speak of the browser's permission, which would send the user to the wrong place. The button is a new native message, `micSettings`. The card names the place as well, since nobody has seen yet whether Safari's helper may open it.
- **The worker stays loaded while the mic is open.** The detector runs there, so [`worker-awake.js`](../../extension/utils/worker-awake.js) watches for as long as the microphone is open, and counts the tab of the voice session as it counts a task's.
- **Early starts ask Safari about sound.** Voice mode does not start a task early while a tab plays sound. It asks for the tabs that are audible and now also reads each tab's own `audible`, so a browser that ignores the question does not stop every early start. Whether Safari reports sound is not known.
- **One listener.** The Mac's microphone has one listener at a time. A microphone test in the control panel during a voice session ends that session with the card for a microphone that went away.
- **Where the words go.** From the worker to the provider whose key the user saved, as in Chrome, and nowhere while the user is silent. FSB's server hears nothing from Safari. The App Privacy answers and the privacy page have to say so before a public release.
- **Open on a Mac:** whether the mic in the bar hears the user, whether Safari reports sound in a tab, and whether the button opens System Settings (V22 to V24 in [FSB for Safari](../../safari/README.md)).

## Evidence

[Heads up](../surfaces/heads-up.md) · [Control panel](../surfaces/control-panel.md) · [`voice-host.js`](../../extension/offscreen/voice-host.js) `inWorker` · [`voice-session.js`](../../extension/utils/voice-session.js) `connectHost`, `without`, `micCards` · [`voice-models.js`](../../extension/utils/voice-models.js) `NATIVE_WITHOUT`, `route` · [`native-mic.js`](../../extension/utils/native-mic.js) `settings` · [`background.js`](../../extension/background.js) `fsbVoiceHere` · [`heads-up.js`](../../extension/ui/heads-up.js) `VOICE`, `VOICE_DOES` · [`options.js`](../../extension/ui/options.js) `configureNativeVoiceInput` · [`MicCapture.swift`](../../safari/FSB/Shared/MicCapture.swift) `settingsURL` · [safari-voice.test.js](../../tests/safari-voice.test.js) · [voice-host.test.js](../../tests/voice-host.test.js) · [voice-session.test.js](../../tests/voice-session.test.js) · [voice-models.test.js](../../tests/voice-models.test.js) · [FSB for Safari](../../safari/README.md)
