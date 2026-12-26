# 14-01: what the spike found

Run on 2026-12-24 on the Android 15 emulator (`Medium_Phone_API_35`, no host audio), and against OpenRouter's public endpoints without an account.

| Question | Answer |
|---|---|
| Does a tap on the notification open the microphone with another app in front? | Yes. `dumpsys activity services` shows `VoiceService` in the foreground with the type `microphone`, Android shows its green sign, and `AudioRecord` gives frames of 20 ms. The emulator had no sound source, so the frames were silent and speech was fed in after the microphone (below) |
| And over the lock screen? | It asks for the unlock first, and starts from FSB's own screen |
| Do the endpoints and the default models exist? | Yes. `/models` lists `nvidia/nemotron-3.5-lightning` with tools and a window of 262,144, and `?output_modalities=transcription` lists `openai/whisper-large-v3-turbo` among 45. `/key`, `/chat/completions` and `/audio/transcriptions` answer an unknown key with 401 and `{"error":{"message","code"}}`, and `/auth/keys` a wrong code with 400, the forms the app reads |
| Do real words and a real tool call come back? | **Not checked.** That needs the owner's key. On the emulator a scripted stand-in answered in OpenRouter's format |
| The owner's S24 Ultra | **Not checked.** Its FSB is release-signed, so a test build needs the owner's word and the release key |

**How speech got in.** A debug-only source set outside the repository added a receiver that feeds a WAV to the voice in the microphone's place, in real time, and sent OpenRouter's address to a stand-in on the computer. Everything between the two is the app's own code. None of it is in the source tree or in a release build.
