---
quick_id: 261226-ahy
status: incomplete  # not run on a phone or an emulator, and the server is live only once pull request 228 is merged
date: 2026-12-26
---

# Quick Task 261226-ahy: voice on the phone without a key

## What changed

| | No key | OpenRouter connected |
|---|---|---|
| Works on the phone | DeepSeek V4.1 Flash | The owner's choice, as before |
| Writes down what is said | Whisper Large V3 Turbo | The owner's choice, as before |
| Goes to | FSB's server, and from there to OpenRouter | OpenRouter |
| Pictures of the screen | Never | If the model takes them, as before |
| Counted on the Overview | Tokens and steps, no price | Tokens, steps and price, as before |

- **Voice is off until it is turned on**, on the trial too, with a line under the switch that says where the words and the
  screens go. After Disconnect, or when the phone has lost the key, voice is off until it is turned on again. A voice
  that was on for the trial goes on with a key.
- **The trial's end is said, not hidden.** The waveform stays. A tap on it says that the trial is used up or has ended, and
  what to do. A month that is used up, a network that began too many trials today and a server that is off have a line
  each.
- **Its figures are the server's.** The row and the page show what is left, of how much, and the days. Until the server
  has said anything they show the contract's figures.
- **Its id** is random and made with the first talk on the trial. It is not the install ID, is in no report, no log and no
  backup, and goes with the app's data.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,336: none failed, 1 skipped as always |
| The unsigned release APK, as CI builds it | Builds |
| The phone's requests in the server's test (`tests/trial-gateway-router.test.js`) | 282 passed |
| **The app's own code with the real models**, through the trial server on a computer | Passed, see below |

With the real models, on 2026-12-26: "Turn on dark mode in the settings" on a scripted phone took 11 calls of about 0.7
seconds each, for a tenth of a cent. The same history without its reasoning, as after a trim, was taken too. An answer of
7,855 tokens came whole after 45 seconds. A recording of 2.7 seconds came back word for word after 0.5 seconds. The trial's
meter said $0.002877, and so did OpenRouter's bill.

**Not run anywhere: the app on a phone.** The by-hand checks are in `DEVICE-GAP.md`. They need the server to be live, which
it is once pull request 228 is merged.

## Known limits

- The prompts and tools were tuned on Nemotron 3.5 Lightning. How well DeepSeek V4.1 Flash works a real phone is not known.
- Phones on mobile data can share an address with strangers. The day's few new trials of a network can be used up by them.
  The pill then says to try another network, or tomorrow.
- A sentence is sent again about every 0.7 seconds while it is spoken, so a spoken minute costs more than a minute of sound.
- There is no sign-in, so a phone whose app data was cleared begins a new trial.
