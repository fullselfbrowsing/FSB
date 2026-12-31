# 0088. Voice can listen to one voice

- Status: Accepted
- Date: 2026-12-30

It adds to voice mode ([0058](0058-voice-mode-keeps-listening.md)) and the mic ([0057](0057-the-mic-comes-back-inside-heads-up.md)) in Chrome, and to voice on the phone.

## Context and problem statement

While the microphone is on, FSB takes words from whoever is near it. A video, a colleague or a child can start a task, change one or stop it, and what they say is sent to be written down. Issue [#250](https://github.com/fullselfbrowsing/FSB/issues/250) asks for the user's voice alone.

A small model can tell voices apart on the user's own device. It is often right and sometimes wrong, both ways, and a recording of a voice passes for the voice. So the questions were what FSB may promise, what happens when the model cannot tell, and what the user sees of a voice FSB ignores.

## Considered options

1. A lock: only the user's voice counts, and it can stand in for an approval.
2. A filter with one mode, for a voice the user saved before.
3. A filter with a choice of three, **Listen to**: everyone, whoever starts, or only me.

## Decision outcome

Chosen option: 3, by the owner. Option 1 promises more than any such model can keep. Option 2 asks everybody to read aloud first, for something that a first sentence can do in most rooms.

## Consequences

- **A filter, not a lock.** The texts say so, and that a recording of the voice can pass. No approval, no part of the vault and no consent rests on a voice.
- **Off until the user chooses.** Everyone is the choice of an install that never made one. Nothing is stored for it, so a later default can still reach those installs. Whether it is ever on by default waits for a look at the law on voiceprints.
- **Whoever starts** learns the voice of the first sentence, holds it in memory and forgets it with the talk. **Only me** needs 20 seconds of reading aloud and keeps 192 numbers, encrypted on the device, and no sound.
- **The two fail in opposite ways.** Where voices can't be told apart, Whoever starts hears everybody: to lose the user's own voice there is worse than to hear what is heard today. Only me hears nobody: whoever chose it asked for that. Both say "Can't tell voices apart".
- **A voice FSB ignores leaves the pill still.** No words, no level and no notice, as if nobody had spoken. A notice for each sentence of a television would never end. The price is that the user's own first words show about a second and a half later once a voice is known, and that somebody who is ignored by mistake gets no sign of it.
- **Anybody can say "stop".** A sound of under a second tells too little of who spoke. While a task works, or the user's last sentence may become one, it is written down all the same, and it can end the task and do nothing else.
- **"Listen to everyone" is a button on the way, in Whoever starts only.** It is over the box of the bar in Chrome and on the open pill on the phone. It holds for this talk and leaves the setting alone. In Only me nothing on the page lets more people in: that takes the Control Panel, or the app.
- **No fingerprint in Chrome, but one on the phone.** On the phone no other app reaches FSB's files, so the question guards something. In a browser, whoever sits at the open profile can clear the extension's storage or remove it, and can type a task anyway. A prompt there would look like protection it does not give. The setting says instead that anyone who uses the computer can turn it off.
- **Agents are kept out.** Neither the choice nor the voice is in the settings schema, so no tool reads or writes them. FSB's log names the verdict on a sentence; the phone's debug log, which no agent can read, also holds how alike two voices were. FSB's own pages take no agent's click, typing or file, and the autopilot no longer opens them.
- **A setting of its own, saved as it is made.** The choice and the voice are no part of Save in the Control Panel. The voice is read in on a page of its own, **Your voice**, because it needs quiet, a text to read and room for what is kept.
- **With the browser's own speech recognition nothing is compared:** it gives FSB no sound. Only me does not use it. Where the user picked it, FSB does not take their key or their credits in its place without their word: nobody is heard, the setting says so in red, and a press of the mic brings a card that leads to that choice. Voice mode has an engine of its own and goes on. Whoever starts does use it, and its note says so.
- **Not in Safari and not on the website yet.** Safari's microphone comes from the Mac app into the worker, where the model has not been tried. The website's assistant would have to load some fifteen megabytes for it.
- **It is in a build only with its model.** The licence of the weights is open, so the file is not in the repository. A build without it does not show the setting and works as before. Somebody who chose Only me in another build is told why nobody is heard, and can still delete the voice.
- **Known limits.** Two voices that are alike are told apart worse. With Whoever starts, a television that speaks first owns the talk until "Listen to everyone" or a new start. An agent can still pick the browser's speech recognition as the engine, and Whoever starts then compares nothing.

## Evidence

28 recorded meetings played to the app's own code, heard close to the mouth and from the middle of the table. The extension follows the same rules with the same numbers, and a test plays the same scores to both.

| Of 100 sentences | Whoever starts, after a first command of about a second | Only me |
|---|---|---|
| of the voice it listens to, ignored | 5 to 7 | 2 to 7 |
| of anybody else, ignored | 70 to 75 | 95 to 98 |

On a phone both modes worked for one person on one day: seven sentences of others were ignored, and the pill stood still in all of them. In Chrome no person has tried it with a microphone yet.

[Heads up](../surfaces/heads-up.md) · [Status pill](../surfaces/overlays.md) · [Control panel](../surfaces/control-panel.md) · [Voice and copy](../foundations/voice-and-copy.md) · [`voice-lock.js`](../../extension/offscreen/voice-lock.js) · [`voice-learner.js`](../../extension/offscreen/voice-learner.js) · [`voice-print-store.js`](../../extension/utils/voice-print-store.js) · [`your-voice.js`](../../extension/ui/your-voice.js) · [`voice-engine.cjs`](../../scripts/voice-engine.cjs) · [`LockedEar.kt`](../../android/app/src/main/java/com/fullselfbrowsing/phone/voice/LockedEar.kt) · [`YourVoicePage.kt`](../../android/app/src/main/java/com/fullselfbrowsing/phone/shell/YourVoicePage.kt) · [voice-lock-parity.test.js](../../tests/voice-lock-parity.test.js) · [the app's guide](../../android/docs/phone-capabilities.md#listen-to) and [how it works there](../../android/docs/primary-speaker.md) · [Privacy policy](https://full-selfbrowsing.com/privacy#listen-to)
