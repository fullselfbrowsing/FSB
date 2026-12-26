# Phase 14: Voice autopilot - Context

**Gathered:** 2026-12-24
**Status:** Ready for execution
**Source:** the plan the owner approved on 2026-12-24, their design "FSB Android voice and API design" (17 voice screens, 26 changed app screens), and FSB PR 228 at `d8a081ef4`

## Boundary

The phone gets FSB's autopilot, started and steered by voice only. There is no text input for it anywhere on the phone. It is the continuous voice mode of PR 228, rebuilt in Kotlin: that code is JavaScript for a Chrome extension.

This reverses "there is no autopilot on the app" (owner, 2026-12-15) for the voice autopilot only. `run_task`, `stop_task` and `get_task_status` stay refused on every phone.

Not in this phase: dictation, FSB's hosted transcription, browser recognition, OpenAI keys, any provider but OpenRouter, a history of tasks, and a text box.

## Decisions

### The owner's
- **D-01** The engine is Kotlin, not pi's JavaScript in an embedded engine.
- **D-02** While a terminal agent holds the phone, the notification has no waveform button, only Kill. The button is back when that agent's lease ends.
- **D-03** Android's microphone prompt comes when "Enable continuous voice mode" is turned on in Settings. A refusal leaves the switch off. A tap on the waveform never opens a dialog. Since 2026-12-26 "Turn on voice" in the onboarding asks the same way (D-18).
- **D-04** The design's behaviour rules are the contract (`design/voice/README.md`): one Stop ends the task and the voice; after a task it listens on; the words on the pill are in quotes and light orange; no pairing is needed.

### Taken here, each the smallest step that keeps an existing rule
- **D-05 One way in.** The autopilot's calls are the envelopes a terminal sends, and go through `BridgeClient.handle`. The driver lease, the app rules, the approval sheet, the password mask, the injection guard, the recorder and the pill apply unchanged. No tool has a second path.
- **D-06 A session of its own.** The bridge gets one local session beside the socket's: its own generation, so a dropped or missing terminal is no "lost pairing" for the autopilot, and an answer that waited for the owner's approval comes back to it. The socket's rules do not change.
- **D-07 The lock ends it.** Locking the phone stops the task and the voice. A tap on the waveform over the lock screen does nothing but ask for the unlock, as Resume agent does. The autopilot never wakes or unlocks a phone: with "Allow agent to wake phone" on, a stranger could otherwise tap the waveform on a locked phone and speak it open.
- **D-08** The screen stays on while the autopilot listens or works.
- **D-09 The key** is wrapped by a Keystore key of its own that works only while the phone is unlocked, as the vault's is. On a phone with no screen lock the same key is made without that condition, or the feature would not exist there. The key goes to OpenRouter and nowhere else, never to a log, a recording, a backup or the agent.
- **D-10 Words.** What was spoken is shown on the pill and sent to OpenRouter. It is not logged, not recorded, and not kept after the voice ends (decision 0058).
- **D-11 Tools.** The names and schemas are generated from `extension/ai/tool-definitions.js` and `mcp/src/phone/`, and a test fails when they drift. The voice autopilot is offered what a terminal is, less what only a waiting client can use: triggers, sessions and logs, memory, the raw DOM, and the visual session calls.
- **D-12** `settings` is read only for the autopilot. What it hears may be a video.
- **D-13** With sound playing (`AudioManager.isMusicActive`), nothing starts before the sentence is over, as PR 228 does while a tab is audible.
- **D-14** The usage graph, Price as and telemetry go on counting terminal agents only. Replaced on 2026-12-26 by the owner (quick task 261226-1jw): the usage figures count voice too, at the price OpenRouter bills, and each voice task's token total goes into the anonymous reports, sent when a terminal connects. Price as still has no say in voice, and failure diagnostics still cover terminal agents only.
- **D-15** Everything new sits in files of its own where it can: PRs 233, 234 and 236 change `BridgeClient`, the service and the pill at the same time.
- **D-16 Said in the app** (owner, 2026-12-25, after the first tries on the S24): under the Voice mode switch a line says that, while voice is on, what is said and the content of the screens go to OpenRouter. It is always there, before the switch is first turned on too. The design has no such line.
- **D-17 The free trial** (owner, 2026-12-26, quick task 261226-ahy): without a key, voice runs on the FSB free trial of FSB's extension (repository decision 0071), on DeepSeek V4.1 Flash and Whisper Large V3 Turbo through FSB's server. This adds a second way for D-09 and D-10, and only where no key is stored: a key that fails or has no credit is said so, and the trial does not step in. The switch remembers which of the two it was turned on for, so that nobody's words change their way without a new yes. The design has neither the row nor the page. Later the same day the owner named it "Complimentary Credits" for people (code and records keep "trial"), and chose that no amount of money is shown: what is left is a percentage, usage is limited, and the trial expires within the server's number of days.
- **D-18 Set up without a computer** (owner, 2026-12-26, quick task 261226-iqc): on the onboarding's Pair step "No computer? Talk to FSB" turns the fourth step from Allow into Voice. It says what voice runs on, where the words go and how to stop it before its button turns on the switch of Agent and safety. The step is left once voice is on, and going back to Pair forgets the choice. The owner's design of the onboarding does not have the step.

## What each plan does

| Plan | What | Depends on |
|---|---|---|
| 14-01 | Spike: the microphone from the notification, a clip as words, a tool call from Nemotron | - |
| 14-02 | Voice: detector, agreement, silence rules, sorting, the session's state machine, as pure Kotlin with PR 228's scenarios | - |
| 14-03 | Engine: the tool table, the prompts, the loop, OpenRouter's chat, as pure Kotlin with a scripted model | - |
| 14-04 | The bridge's local session, and the service that joins voice, engine and phone | 14-01 to 14-03 |
| 14-05 | OpenRouter in Settings: key, models, switch, 14 languages | 14-03 |
| 14-06 | The notification's button and the pill | 14-04 |
| 14-07 | Docs, privacy text, checks on the emulator and the S24, deep review and its fixes | all |

## Open until the spike says
- Whether the notification's button may open the microphone on Android 14 and later. Fallback: the accessibility service holds it.
- How long words take to come back, and whether OpenRouter's sign-in accepts an address this app can receive. The key field works either way, so sign-in may follow.

Both live calls need the owner's own OpenRouter key.
