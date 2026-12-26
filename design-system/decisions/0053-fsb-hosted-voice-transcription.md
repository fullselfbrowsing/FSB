# 0053. Voice input uses FSB's hosted transcription by default

- Status: Superseded by 0071
- Date: 2026-12-16

[0057](0057-the-mic-comes-back-inside-heads-up.md) made Automatic the default and moved the mic to Heads up. [0071](0071-a-free-trial-is-the-default-provider.md) then put the mic on the free trial, before the hosted service of this record had shipped: its free minutes, its clip recorder and its notices are gone.

## Context and problem statement

The side panel mic had two modes: the browser's own speech recognition, the default, and OpenAI Whisper on the user's own key. Most people have no OpenAI key, and the browser's recognition varies from browser to browser and sends the audio to the browser maker's service. FSB's server (`showcase/server`, on Fly) can hold one OpenRouter key and transcribe short clips with Whisper at a small cost per second, as long as each install's use is capped and the server can say no.

## Considered options

1. FSB transcription by default, with a free allowance per install each month and a monthly spend ceiling for the whole service. After the allowance, or whenever the server refuses, the mic uses the browser's recognition.
2. Keep the browser's recognition as the default and offer FSB transcription as an opt-in.
3. Ask everyone who wants better transcription for an OpenAI or OpenRouter key.

## Decision outcome

Chosen option: 1. It gives everyone Whisper-quality dictation without a key, and the fallback means a refusal never leaves the mic dead. Option 2 leaves most people on the weaker default, and option 3 puts a key in front of a feature that should just work.

## Consequences

- `sttProvider` takes `fsb`, `browser` or `whisper`, and `fsb` is the default. `background.js` `applyFsbTranscriptionDefault` switches a saved `browser`, or no value, to `fsb` once per install; `whisper` is kept. Voice input itself stays off by default.
- A random voice ID (`fsbVoiceId`) counts the allowance. It is separate from the telemetry install ID and from the usage-data opt-out. The server keeps a hash of it with the seconds used each month, and no audio, no transcript and no raw IP address.
- No clip leaves the browser before the side panel has said where recordings go: the first FSB recording waits for the first-use notice, and while no side panel takes it the mic uses the browser's recognition.
- Allowance notices are side panel system messages (`shell_voice_*`): the first use, the month's allowance used up, a pause until next month, the network's limit on new users for the day, and the fall back while the service is unavailable. A notice that follows a lost recording adds "Press the mic to dictate again", because the browser's recognition cannot transcribe a recorded clip.
- The client keeps the routing state (`fsbVoiceState`): a month block until the reset, a day block until the next UTC midnight, a cool-down of a few hours while the service is unavailable, and a short cool-down after three failures in a row. Picking FSB again in the Control Panel lifts a cool-down, never a month or day block.
- The allowance, the spend ceiling and the clip cap are server settings. The UI shows them only as the server reports them, in the Control Panel's minutes-left line; no copy names a figure.
- In the Control Panel, the Whisper switch in API Configuration becomes a three-way select in the Voice Input card, right after the voice switch.
- The service is off until the server has `STT_ENABLED` and `STT_API_KEY`. Until then the server refuses with `disabled` or the route does not exist, and the client reads both as unavailable, so the mic falls back.
- The privacy policy and the store listing describe the new data flow in a separate change.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [Control panel surface](../surfaces/control-panel.md) · [`fsb-trial.js`](../../extension/utils/fsb-trial.js) (the client that took the place of `fsb-transcription.js`) · [`voice-session.js`](../../extension/utils/voice-session.js) `press`, `accept` · [`options.js`](../../extension/ui/options.js) `renderSttQuota`, `clearFsbVoiceCooldown` · [`background.js`](../../extension/background.js) `applyFsbTranscriptionDefault` · [`routes/trial.js`](../../showcase/server/src/routes/trial.js) (the route that took the place of `routes/stt.js`) · [voice-session.test.js](../../tests/voice-session.test.js) · [trial-gateway-router.test.js](../../tests/trial-gateway-router.test.js)
