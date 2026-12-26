# 0057. The mic comes back, inside the text box of Heads up

- Status: Accepted
- Date: 2026-12-24

It ends the pause in [0054](0054-heads-up-replaces-the-side-panel.md), which took voice input out with the side panel. It changes the default of [0053](0053-fsb-hosted-voice-transcription.md) from FSB's hosted transcription to the user's own key, where there is one.

## Context and problem statement

Heads up had no microphone. The owner's "Autopilot redesign" canvas now draws one in the text box (boards MicIn and MicInListen), and the owner asked for Whisper large v3 turbo as the speech model whenever a saved OpenRouter or OpenAI key can serve it.

A microphone needs a home, a speech engine and a place to show what it heard:

- A page can forbid the microphone to every frame on it, and a navigation ends the bar's frames.
- OpenAI's API does not offer Whisper large v3 turbo. OpenRouter does.
- Most people have neither key.

## Considered options

1. Listen in the extension's offscreen document. Take the engine from the saved keys, then FSB's hosted transcription, then the browser's own recognition.
2. Listen in the bar's frame on the page, with the same engines.
3. Keep FSB's hosted transcription as the default, with the user's own keys as a choice.

## Decision outcome

Chosen option: 1. The order of the engines is the owner's: a saved OpenRouter key, else a saved OpenAI key, else FSB's transcription, else the browser.

Option 2 stops at every navigation and on every page whose policy forbids the microphone, and Chrome would ask for the microphone once per site. Option 3 sends people who already pay for a better model through a metered service.

## Consequences

- **The mic sits in the frame**, at the end of the text box. The page cannot press it, and Tab reaches it from the box. While it listens it is a red stop square, `--fsb-ov-recording`, the one new token of the overlay family.
- **The words land in the box and nothing is sent.** The user reads them, edits them and presses Send. With the user's own key they show while the user speaks; FSB's hosted transcription and its one clip per press stay as [0053](0053-fsb-hosted-voice-transcription.md) has them, because that service is metered.
- **`sttProvider` takes `auto` too, and it is the default.** `background.js` `applyVoiceAutoDefault` switches a stored `fsb`, or nothing, once per install. Every Control Panel save wrote the old default, so a stored `fsb` does not show that anyone chose it. A stored `browser` or `whisper` was chosen and stays. `whisper` now means the user's own key at either service.
- **OpenAI's key uses OpenAI's own speech model**: the first of a short list in `utils/voice-models.js` that the account's model list names.
- **What each service lists is stored** (`fsbVoiceModels`), without the key. It is read when a key changes, when the Voice Input card opens with voice input on, and once a day.
- **A card says where the audio goes** before an engine's first use, whichever engine it is, and its button wakes after 400ms in plain sight, like every approval.
- **A refusal moves on to the next engine**, and the card says so. When the recorded words were lost it also says to press the mic again.
- **Nothing leaves the browser while the user is silent** with a key: a voice detector in the offscreen document decides what is speech. It goes by pitch, not by loudness alone: in the first live test breaths and small noises became words such as "Okay." and "Thank you.", which Whisper makes of a clip with no speech in it. A whisper has no pitch either, so it is not heard. What still gets through is dropped when Whisper itself doubts it, or when a short, faint clip holds one of its usual lines or a language the user does not speak.
- **The key stays inside the extension.** The worker hands it to the offscreen document for one session. The page and the bar's frames never get it.
- **Chrome gives the microphone to the extension, not to a site.** The first press opens `ui/microphone-permission.html` in a tab, once.
- **The side panel's speech files are gone**: `ui/speech-to-text.js` and `content/stt-recognition.js`.
- **Safari** has no text box, so it has no mic. Replaced by [0063](0063-safari-gets-the-autopilot.md): Safari has the text box, and its mic hears through FSB's Mac app.
- The privacy policy and the store listing describe the new data flow in a separate change, before a release with voice input.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [Control panel surface](../surfaces/control-panel.md) · [`voice-models.js`](../../extension/utils/voice-models.js) · [`voice-transcribe.js`](../../extension/utils/voice-transcribe.js) · [`voice-session.js`](../../extension/utils/voice-session.js) · [`voice-host.js`](../../extension/offscreen/voice-host.js) · [`background.js`](../../extension/background.js) `applyVoiceAutoDefault` · [voice-session.test.js](../../tests/voice-session.test.js) · [voice-host.test.js](../../tests/voice-host.test.js)
