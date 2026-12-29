# Android voice commands from the primary speaker

Development draft for [#250](https://github.com/fullselfbrowsing/FSB/issues/250). This proposal does not change the app yet.

When two people are in the room, only the enrolled speaker should be able to give commands. Matching a voice is a filter, not proof of identity. A recording or a synthetic voice can sound like the owner. Keep all existing device, pairing and action approvals.

## Enrollment and control

- Leave the feature off by default. Explain microphone use and obtain consent. Require device authentication to enroll, replace, delete or disable the single profile.
- Capture several prompted phrases locally, rejecting noisy or overlapping samples. Save only the derived speaker signature in app-private storage encrypted with a key protected by Android Keystore. Exclude it from backups, analytics and logs. Discard enrollment audio after processing.
- Support replacement and deletion. Deleting the profile stops voice control until the user enrolls again or explicitly turns off the restriction. Never silently switch to accepting everyone.

## Where to check the speaker

[VoiceHost.kt](../app/src/main/java/com/fullselfbrowsing/phone/voice/VoiceHost.kt) calls the transcriber for partial speech in `partial` and for final audio in `settle`. Checking only the final transcript would be too late.

1. In restricted mode, hold audio in bounded memory. Suppress partial requests and defer all pieces until the complete utterance has been checked locally. Reject overlong input rather than sending unchecked pieces.
2. Check the speaker across the utterance, including speaker changes. Discard mismatches, mixed voices, uncertain or insufficient speech, and verifier errors without transcription or command dispatch. Prompt locally for a longer phrase if necessary.
3. Send only verified audio through the normal transcription path. Verify each follow-up separately, including spoken confirmations. Invalidate queued work on stop, profile change or session end. Keep manual stop available regardless of speaker.

## Before marking ready

- [ ] Implement enrollment, protected storage, deletion and recovery. Confirm no raw enrollment recordings persist after cancellation or restart.
- [ ] Extend `VoiceHostTest` with fake verification and transcription. Assert zero partial and final requests and zero actions for rejected speech, including a speaker switch after a valid opening phrase.
- [ ] Test accepted commands, follow-ups, short replies, stale callbacks and unchanged behavior with the option off.
- [ ] Measure false accepts, false rejects and added latency on devices in quiet and noisy rooms. Test nearby speakers, TV audio and replayed owner speech. Document limitations and agree on release thresholds before enabling the feature.
