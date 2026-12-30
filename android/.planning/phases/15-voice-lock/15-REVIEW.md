---
phase: 15-voice-lock
reviewed: 2026-12-30
depth: deep
status: fixed
---

# Phase 15: code review

Six reviewers who had not written the code, one each for the ear, the model, the talk, the pill, the words and the tests, and then a second look at every finding by somebody who tried to refute it. Several findings were reported by two or three of them. The code was run on a computer, with a made-up model and made-up voices: nothing here was seen on a phone.

## Found and fixed

| # | Weight | What | Where |
|---|---|---|---|
| CR-01 | important | A television that never pauses kept the microphone open for good: its next sentence begins before the one before is judged, and the time that sentence gave back was lost. It goes to the sentence at hand now | `VoiceHost.quiet` |
| CR-02 | important | After a television was cut off, up to 2.5 s of it counted as a short word, was sent and could stop the task | `VoiceHost.begin` |
| CR-03 | important | Docked at the bottom, the second tap of a quick double tap on Stop was lost, or a slower press turned the lock off instead. What a press is on is decided as the finger comes down | `VoicePillShape.zone` |
| CR-04 | important | The note under "Whoever starts" promised that other voices are ignored, and left out that nobody is while the phone plays sound or before the voice is learnt | `settings_listen_starter_note` |
| WR-01 | minor | A command begun just before a television was cut off was heard twice, the first time as half a command. The sentence ends where the judging ended now (D-14). The reviewers' fix, taking off the last 1.5 s, let more of the television through | `VoiceHost.finishUnder` |
| WR-02 | minor | A model too slow for a television that never pauses was never counted as failed, and its questions piled up | `LockedEar` |
| WR-03 | minor | "Whoever starts", chosen in a build with the model, made every talk of a build without it say that the lock fails, with no row to change it | `VoiceAutopilot.tells` |
| WR-04 | minor | A sentence ignored during a task covered that task's answer, and a lock that failed took reading time from one | `VoiceFaces.notice` |
| WR-05 | minor | A short "stop" was dropped while the command before it was still being sorted, and the task then began | `VoiceSession.sortingNow` |
| WR-06 | minor | "Listen to everyone" jumped under the finger when the number of lines changed, a double tap on it pressed the app underneath, and a longer answer was drawn over it | `VoicePillPainter` |
| WR-07 | minor | "Voice lock isn't working" named a thing that is nowhere else in the app. It says "Can't tell voices apart" now | `voice_unlocked` |
| WR-08 | minor | Translations: a German label that read as "stop", "voice not recognized" for a stranger in three languages, notes that kept the voice "until the voice ends", and choices in Hebrew and Japanese that did not fit their label | `values-*/strings.xml` |
| WR-09 | minor | `-PvoiceTest=false` built the test app, and the test app's first screen named the real one | `build.gradle.kts`, `OnboardingSteps` |
| WR-10 | minor | Found while the fixes were measured: the pieces beside a cut taught the lock the television's voice too, a little with each command (D-13) | `LockedEar` |
| WR-11 | minor | Seventeen gaps in the tests: planted faults that nothing noticed, among them the lock left out of the talk. The made-up transcriber found words in a clip without any sound, so that "everybody is heard" could not fail | `LockedEarTest` and the others |

## The second look, at the fixes

Four other reviewers went over the fixes above, one of them by planting faults, and again somebody tried to refute what they found. Everything held.

| # | Weight | What | Where |
|---|---|---|---|
| CR-05 | important | CR-01 was half fixed: one cough or jingle every few minutes threw away the time without the user, and the television kept the microphone open after all | `VoiceHost.finish` |
| CR-06 | important | Whether a press is on Stop was still decided as the finger went up, while the pill's width was changing. About half of quick double taps in some places folded the pill instead of stopping, and a tap beside Stop could stop everything. As old as Phase 14 | `VoicePillPainter.grab` |
| WR-12 | minor | A moment of the phone's sound, or a voice learnt a little too late, let a television's whole sentence through, for as long as it talked (D-15) | `LockedEar.Part` |
| WR-13 | minor | The second tap of two on "Listen to everyone" still pressed the app underneath at the row's ends, and everywhere with animations off | `VoicePillPainter.resting` |
| WR-14 | minor | "Didn't recognize that voice" could stand in place of the user's own command while that was being sorted | `VoiceAutopilot` |
| WR-15 | minor | A sentence that ended with the 26 s cut was logged as a failed lock, and one with a television after it as somebody else's | `VoiceHost`, `LockedEar` |
| WR-16 | minor | Two Chinese texts that read as "cannot make out the sound", and one as "stop working" | `values-zh-*/strings.xml` |
| WR-17 | minor | Eight more gaps in the tests, and eight lines in comments and documents that were not true | tests, `DEVICE-GAP.md`, `ROADMAP.md` |

## The third look, at the fixes of the second

Three reviewers, one each for the ear, the pill and the words, and again somebody who tried to refute what they found. Of eight findings one was refuted, and two were the same. Before that, 18 faults were planted one at a time in the code of the second look: 15 were noticed, two showed a missing test (now there), and one changes nothing a user could notice. Of 13 planted in and around the code below, each was noticed.

| # | Weight | What | Where |
|---|---|---|---|
| WR-18 | minor | WR-13 was fixed for the row only. An open pill whose line gets shorter still drew Stop for about 0.2 s where it took no touch, so that a tap on it went to the app underneath. It keeps its room for a moment whenever it gets smaller now, and there only the place where Stop was does something | `PillRoom`, `VoicePillPainter.room` |
| WR-19 | minor | "Didn't recognize that voice" stood for its 2 s although the user had begun their next command | `VoiceFaces.hearing` |
| WR-20 | minor | An ignored sentence, or a cough, took the user's command off the pill while that was being sorted, as if it had been lost | `VoiceSession.onFinal` |

## The fourth look: one command is enough, and a still pill (15-02, first half)

Three reviewers, one each for the lock, the pill and the tests, and again somebody who tried to refute what they found. One finding of 20 was refuted: that the pill stays still for a user the lock takes for somebody else is as decided.

| # | Weight | What | Where |
|---|---|---|---|
| CR-07 | important | What a later sentence taught stayed when the first one was taken back: a television's voice was then kept for the whole talk. Nothing grows on a voice that is not sorted yet | `VoiceLock.heard` |
| CR-08 | important | The user's command after a television's first words was judged against the television, for good, although that voice was taken back a moment later. The verdict waits for the sorting now (D-18) | `LockedEar.parked` |
| WR-21 | minor | The pill moved, and words were sent, for somebody half alike who talked on after the user (D-20) | `LockedEar.Part.passed` |
| WR-22 | minor | Whoever began to speak before the first command was learnt was heard to the end of the part (D-19) | `LockedEar.Part.voice` |
| WR-23 | minor | The phone test's script, the design page and the plans still described the old look; leftovers of it in the code; and four gaps in the tests, among them the log over USB | documents, tests |

## Only me (15-02, second half)

Three reviewers, one each for the lock, the owner's page and prompts, and the words in 14 languages, and somebody who tried to refute each finding. Of 39 findings three were refuted, all about wording, and several were the same. What holds is fixed.

| # | Weight | What | Where |
|---|---|---|---|
| CR-09 | important | Somebody who talked straight on after the owner was carried by the owner's score, sent, and acted on: a second or more of their words in 1 of 3 such sentences (D-25) | `VoiceLock.judge` |
| CR-10 | important | The menu decided from what it showed whether to ask for the fingerprint. A page that was older than the setting loosened "Only me" without asking | `VoiceLockStore.loosens`, `VoiceLockChoice` |
| CR-11 | important | A recording had no end: a phone that was put down kept the screen and the microphone on, and saved whoever spoke 20 s near it as its owner | `VoiceLearner.QUIET_MS` |
| CR-12 | important | With a screen reader on, the reader's own voice was learnt with the owner's, or instead of it | `VoiceRecording.heed` |
| WR-24 | minor | Recording could begin behind another app, where nothing ended it. It begins only on a page in front, and no agent acts until then | `confirmOwner`, `begin` |
| WR-25 | minor | Whoever read without a pause was never heard on the second way the microphone opens | `VoiceLearner.reading` |
| WR-26 | minor | A television without a pause kept the microphone open for good where nobody could be judged | `LockedEar.Sentence.blind` |
| WR-27 | minor | A part that could not be judged was left out, and the rest of the sentence was acted on (D-21) | `VoiceHost.Sentence.unsure` |
| WR-28 | minor | Choosing Only me did nothing about whoever was being heard, for as long as they made no pause (D-26) | `LockedEar.shuts` |
| WR-29 | minor | A Keystore that failed once made the whole talk deaf, and Settings said "Not saved", with no way to delete what was there | `VoiceAutopilot.saved`, `SavedVoice` |
| WR-30 | minor | "Can't tell voices apart" went with the task its sentence had begun, and could come up after voice was off | `VoiceFaces.dropped`, `LockedEar.closed` |
| WR-31 | minor | A touch on the prompt with a screen reader on paused the agent, as if the owner had taken over | `tabPrompt` |
| WR-32 | minor | The page: the bar scrolled out of view; a microphone taken by another app, a phone without the model and a refusal for good all gave the wrong advice; deleting did not say that everyone is heard now; large type | `YourVoicePage` |
| WR-33 | minor | The note under the choice said that everyone else is ignored. It says now that somebody else gets through now and then. That note is new in all 14 languages, and ten more texts in five of them are corrected, among them an Arabic button that read "Audio recording" | `values*/strings.xml` |
| WR-34 | minor | Gaps in the tests: nine planted faults that nothing noticed, and three rules only the source could show | tests |

## The fixes for Only me (15-02, a sixth look)

Three reviewers looked at the last batch of fixes alone, and three others tried to refute what they found. Of ten findings one was refuted (agents are not held off while Android asks for the microphone: D-24), and two were each found twice. All are minor, and what holds is fixed.

| # | Weight | What | Where |
|---|---|---|---|
| WR-35 | minor | WR-27 was half fixed. A long sentence was dropped for a part that could not be judged, and by its end nothing said why any more | `VoiceHost.explain` |
| WR-36 | minor | WR-26 was half fixed. Once the user had been heard, a television that talked on after the model failed kept the microphone open for good, and the bars moved for it | `VoiceHost.speaking`, `LockedEar.Sentence.lost` |
| WR-37 | minor | Choosing Only me while a television had talked for five minutes ended voice at that moment | `VoiceHost.speaking` |
| WR-38 | minor | Choosing Only me while a stranger's sentence still waited for its verdict let that sentence in | `VoiceLock.wipe` |
| WR-39 | minor | The page "Your voice" asks for an unlock where the voice cannot be read, and did not look again after it | `YourVoicePage` |
| WR-40 | minor | That text did not say which unlock helps: on Android 12 to 14 the key stays shut after some kinds of face unlock. It names the PIN, pattern or password now, and recording again only after that | `settings_voice_unreadable` in 14 languages |
| WR-41 | minor | WR-32 was half fixed. A recording whose microphone another app kept to the end still asked for a quieter room | `VoiceRecording` |
| WR-42 | minor | A test that could not fail: it cleared the record from which the rig tells that the bars move | `LockedEarTest` |

Two of the first ideas for a fix were wrong, and the second reviewer said why. Ending a lost sentence at the next cut would have acted on the rest of it (D-21), and holding agents off while Android asks for the microphone could have held them off for good.

115 faults are planted one by one in copies of the lock's files, and the tests notice each of them. That says nothing of the microphone, the page on a real screen and the model's speed on a phone.

## Left as it is

| What | Why |
|---|---|
| A short command right after a television, just before the 26 s cut, can be lost | Measured: it is lost about as often anywhere else in a television's sentence. The two ways tried only moved the places (`DEVICE-GAP.md`) |
| A command begun in the last 0.8 s before voice ends by itself is lost | It takes five minutes of a television without a pause and without a word from the user. A way to end it later was tried: it made the moment shorter and did not remove it |
| The user's own short "Stop!" that the lock takes for a stranger's does nothing if the model that sorts it gives no answer within 2.5 s | As decided: without an answer nobody knows whether a stranger said it. Stop on the pill always works |
| A first command that nobody could write down teaches the lock nothing, and the next one has to | It may as well have been a noise. What the lock keeps has to be a voice that said something |
| A sentence that already waits behind "Goodbye" can crash the app if it is taken for a task | As old as Phase 14 and not made by the lock. To be fixed in a change of its own (`VoiceSession.settle` does not ask whether the talk is over) |
