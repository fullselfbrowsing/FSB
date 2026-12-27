---
quick_id: 261225-mdm
status: incomplete  # not heard on a phone yet: an emulator has no echo
date: 2026-12-25
---

# Quick Task 261225-mdm: voice hears you over the phone's own sound

## What was wrong

FSB opened the microphone for speech (`VOICE_RECOGNITION`) and attached Android's echo canceller to it. On the S24 that
canceller does nothing there. Its log from the owner's talk says so:

- both effects answered `SET_CONFIG returned status: Invalid argument`;
- `checkandEnableECForTXStream_l: EC is disabled for usecase 2 of device 26`.

The phone's `audio_effects.xml` applies `aec` to `voice_communication` only. So the video came from the speaker into the
microphone, was taken for speech and written down. As it hardly pauses, what the user said was part of the same long
sentence. The extension asks Chrome for `echoCancellation: true`; the port lost what that does.

## What changed

- While the phone plays sound the microphone is opened for a call (`VOICE_COMMUNICATION`), where Android takes the phone's
  own sound out. Five seconds after the last sound it is opened for speech again. The change is a short gap in what is heard.
- With nothing playing, nothing changed. The way for speech stays there because on it Android lets an accessibility service
  listen while a camera records; on the way for a call it gives silence then (`AudioPolicyService::updateUidStates_l`).
- No other app loses the microphone to FSB: that rule leaves accessibility services out, and `setPrivacySensitive(false)`
  says it as well.
- A phone that refuses the other way keeps the one it had.
- Debug mode's log: `microphone call=<bool> canceller=<bool>` each time it opens, and `playing=<bool>` for a sentence.

## Not checked

- **How well it works.** That takes real sound on a phone. By-hand check 6 in `14-HUMAN-UAT.md` has it.
- How long the gap is when it changes.

If the video is still heard, the next step is to turn it down while voice is on. That makes every video quiet during a
talk, so it is the owner's choice.
