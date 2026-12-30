# FSB for Android: voice and API design

Open `index.html` to see every screen. Click one to open it live.

- `App screens/`: the 26 screens added or changed in "FSB for Android · PR #1 UI"
- `Continuous voice/`: all 17 screens of "FSB for Android · Continuous voice"
- `Pictures/`: each screen as a PNG at 2x

Each screen is an editable `.dc.html` file. `canvas.json` holds the layout. Links to screens that did not change do nothing here.

## Behavior

**API (Agent and safety)**
- OpenRouter only, by browser sign-in or API key.
- Not in the design, asked for by the owner on 2026-12-26: without a key, voice runs on the FSB free trial. A row "Complimentary Credits" stands above OpenRouter with the percentage that is left, and opens a page of its own. No amount of money is named.
- Model: `nvidia/nemotron-3.5-lightning` is recommended and the default.
- Voice model: `openai/whisper-large-v3-turbo` is recommended and the default.
- Both model rows and the Voice mode switch are dimmed until OpenRouter is connected.
- Changed on 2026-12-26, with the trial: the switch works without a key. The model rows show the trial's two models and stay dimmed.
- Speech-to-text models are not in OpenRouter's default list. Request them with `?output_modalities=transcription`. The extension's discovery filter drops IDs containing "whisper", so do not reuse it here.
- The key field says "Kept on this phone", so store the key locally.

**Voice mode**
- One switch, "Enable continuous voice mode", off by default.
- Not in the design, added by the owner on 2026-12-25: a line under the switch says that speech and screen content go to OpenRouter. On the trial it says that they go through FSB's server.
- When it is on, the notification shows the waveform button before Kill in every state that has no Resume button.
- "Waiting to pair" reads "FSB is ready" when it is on.
- Not in the design, asked for by the owner on 2026-12-25: so does every other line that says no terminal is connected.

**Continuous voice**
- Tapping the waveform closes the notifications and starts autopilot with voice on the phone. No pairing is needed.
- The compact pill shows the current step. Your words replace that line, in quotes and light orange, while you speak.
- Tapping the pill turns the waveform into Stop. Tapping it again, or anywhere else, turns it back.
- While autopilot runs, the notification says "Autopilot on" and its waveform button is Stop.
- One Stop ends both the task and the voice. After a task finishes, it keeps listening until Stop.
- There is no text input, steer, history or settings on the pill.
- Not in the design, agreed with the owner on 2026-12-30: while voice listens only to whoever started it, the open pill has one more row, "Listen to everyone". With a saved voice it has not: one tap would let everybody in. It lies on the side the pill grows to, and holds until voice ends.
- Not in the design either (owner, 2026-12-30): for a voice FSB does not know, the pill looks as if nobody spoke. No words, no notice, and the bars keep still. Once it knows a voice, the bars and the words of its owner wait until about a second and a half of the sentence is judged. "Can't tell voices apart" stands where "Listening…" would when the lock cannot do its work.
- The pill follows the app's existing "Pill position" setting (default: Top) and can be dragged to either edge. At the top, it hides while the notifications are open.

## Not designed yet
- Android's microphone permission prompt on first use.
- What happens if a paired agent is already working when the waveform is tapped.
