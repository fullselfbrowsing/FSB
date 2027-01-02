# Listening to one voice

For contributors. What the setting does for its user is in [phone-capabilities.md](phone-capabilities.md#listen-to). It comes from [#250](https://github.com/fullselfbrowsing/FSB/issues/250): with two people in the room, only one of them should be able to give commands.

It is a filter, not proof of who speaks. A recording or a synthetic voice can sound like the owner. So every approval, every rule for an app and the pairing work as they do without it, and nothing is authorized by a voice.

## How it works

- The microphone's sound is cut into pieces of 1.5 seconds, one every 0.75 seconds. A model on the phone turns each piece into 192 numbers, and two pieces of the same voice give numbers that are alike.
- **It is checked before anything is sent.** Partial text and final text are both asked for only what passed. A sentence that began with the owner's voice and goes on with another's loses that part.
- **Whoever starts** learns from the first sentence, keeps the voice in memory and forgets it with the talk. A sentence that came to nothing, such as the first words of a television, is taken back.
- **Only me** compares with a voice the owner saved. It learns nothing from what it hears.
- For a voice it does not know, the pill looks as if nobody spoke.

| | Whoever starts | Only me |
|---|---|---|
| The model gives no answer | everyone is heard, and the pill says so | nobody is heard, and the pill says so |
| The phone plays sound | everyone is heard, for a few seconds after it too | only the saved voice |
| A sound of under a second while a task runs or may be about to start | written down, and can only stop the task | the same |
| "Listen to everyone" on the pill | for the rest of the talk | not offered |

The Chrome extension has the same rules and the same numbers, except those for the phone's own sound. `VoiceLockParityTest` and `tests/voice-lock-parity.test.js` hold the two together, so change both.

## The saved voice

- The owner reads aloud until 20 seconds of their voice are heard, on both ways the app opens the microphone. The sound is dropped once it is compared. If two people were heard, nothing is saved.
- [VoiceLockStore.kt](../app/src/main/java/com/fullselfbrowsing/phone/voice/VoiceLockStore.kt) keeps the numbers and the choice in a preferences file of their own, sealed with a key of their own in the Android Keystore. The file is in no backup and in no transfer to another phone.
- The name of the model is kept with the numbers. After a change of the model the voice has to be read in again.
- Android asks for the fingerprint or the screen lock to save, replace or delete the voice, and to choose anything looser than **Only me**. A phone without a screen lock can't save one.
- An agent can neither read nor change the choice or the voice, and cannot act on FSB's page while it records.

## The model

It is ReDimNet2-B0, in a file of its own (`app/src/main/assets/redimnet2-b0-1500ms.tflite`) that is not in git. The code it comes from is MIT. Whether that covers the weights is [an open question](https://github.com/PalabraAI/redimnet2/issues/6). [convert.py](../scripts/voice-lock/convert.py) says how to make the file, and [fixtures.py](../scripts/voice-lock/fixtures.py) makes the numbers the tests compare with.

A build without the file has no **Listen to**, and voice hears everyone. A phone that still has **Only me** chosen from another build hears nobody, and Settings says why.

## How well it works

Measured on the computer, by playing 28 recorded meetings to the app's own code, once from a microphone near the mouth and once from the middle of the table:

| Of 100 sentences | Whoever starts, after one short command | Only me |
|---|---|---|
| of the voice it listens to, ignored | 5 to 7 | 2 to 7 |
| of anybody else, heard | 25 to 30 | 2 to 5 |

On a phone it was tried once so far, by one person, on a Galaxy S24 Ultra. The checks that are still open are in [DEVICE-GAP.md](../DEVICE-GAP.md#phase-15-the-voice-lock).

What it does badly:

- Two voices that are alike.
- A television that speaks first with **Whoever starts**: the talk is then the television's, until you tap **Listen to everyone** or start again.
- A very short command said straight into somebody else's words can be lost with them.
- When somebody else talks straight on, up to about a second of theirs can go along.
- Part of somebody else's sentence can pass while it is still being spoken, and is then sent, even if the whole sentence is ignored at its end. That was so in about 2 of 100.
