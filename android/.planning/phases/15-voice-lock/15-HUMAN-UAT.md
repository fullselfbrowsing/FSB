---
status: pending
phase: 15-voice-lock
source: [15-CONTEXT.md]
started: 2026-12-30
updated: 2026-12-30
---

# On the owner's phone

The first version was tried on 2026-12-30 and did not work: it never knew a voice after short commands (15-CONTEXT.md, D-17). The test below is for the version after that. The log has scores and no words, so the numbers below are what tell who spoke: keep to the order, and leave about three seconds between two lines.

## Before

1. In Android's settings, Accessibility, switch **Full Self Browsing** off. Not with Kill, which ends its pairing. Until it is on again, the computer cannot reach the phone.
2. Install `fsb-voice-test.apk`. It is an app of its own, "FSB voice test".
3. Open it. Switch it on in Accessibility, allow notifications, and choose **No computer? Talk to FSB**. Allow the microphone.
4. Connect OpenRouter in it. Without that it starts Complimentary Credits of its own.
5. Safeguard: set **Full Self Browsing** to **Off**, so that this app cannot open the real one.
6. Settings, Agent and safety: **Listen to**, **Whoever starts**. Then turn on **Debug mode**.

## The script

A is the owner, B somebody else. Tap the waveform in FSB voice test's notification before each block, and Stop after it.

### 1. A alone, a quiet room
A: "Open the clock." A: "Set a timer for ten minutes." A: "Make it twenty." A: "Stop." A: "What time is it in Tokyo?" A: "Open the settings." Then five more of your own, short and long.
expected: Everything is heard. From the second sentence on the bars start after about a second and a half of speech, and not at all in a very short command

### 2. A starts, B joins
A gives one short command, "Open the clock." B: "Open the calculator and add two and two." B: "Go to YouTube and play some music." B: "Can you hear me now?" A: one more command. B talks for ten seconds while A gives a command in the middle.
expected: B's sentences do nothing, and the pill looks as if nobody spoke: no words, no moving bars. A's are done. About 1 in 4 of B's sentences may still pass

### 3. Stop
A starts a task that takes a while. B: "Stop." Again: B: "Stop doing that right now, please." Again: A shouts "Stop!"
expected: B's short word stops it. B's long sentence does not. A's shout does

### 4. A television or a radio, about as loud as a talk, across the room
A starts, then it is turned on. A gives five commands. Then with it on from the beginning.
expected: Some of A's commands are ignored: 1 in 5 in the recordings with it 5 dB below, 1 in 3 when it was on first

### 5. The television speaks first
The waveform is tapped while it talks, and A waits ten seconds.
expected: The lock learns it if FSB takes what it says for a command, and forgets it if not. Then A opens the pill and taps "Listen to everyone", and is heard from there on

Then a new talk: A gives two commands, and says nothing for six minutes with the television on.
expected: Voice ends by itself after about five minutes

### 6. The phone's own sound
A video plays on the phone. A gives three commands, B gives one.
expected: Everybody is heard, as without the lock

### 7. The pill
Open it at the top and at the bottom of the screen, with a double tap too. With TalkBack, its actions hold "Listen to everyone".
expected: A double tap never lands on "Listen to everyone". At the bottom, a quick double tap on the right end of the pill stops, and a double tap on "Listen to everyone" presses nothing in the app underneath. While a task works, Stop stops at the first tap, also just as the text gets shorter

### 8. Only me
Settings, Agent and safety, **Your voice**: read the sentences, alone and in a quiet room. Then a new talk. B speaks first: "Open the calculator." A: "Open the clock." B talks while A gives a command. A video plays on the phone, and B, then A, give a command.
expected: Only A is heard, from the first word on, and nothing of B shows. About 1 in 10 of A's commands of a second or two may have to be said again, and 1 in 40 of the longer ones. The open pill has no "Listen to everyone"

Then **Listen to**, **Everyone**; then **Your voice**, **Delete my voice**.
expected: Each asks for the fingerprint or the PIN first, and changes nothing when that is refused

## After

Settings, Debug mode, export the log and send it, with the block numbers and anything that went otherwise. Then uninstall FSB voice test, and switch Full Self Browsing on again in Accessibility.

result: works, says the owner (2026-12-30, about 15:39 to 15:44, Galaxy S24 Ultra, Android 17). Three talks, not in the order of the script.

What the log says of them:

| | Whoever starts | Only me |
|---|---|---|
| Ignored | 6 sentences, scores 0.03 to 0.20 | 1 sentence of 14 s, score 0.08 |
| Heard, with a voice known | 8 sentences, scores 0.35 to 0.72 | 6 sentences, scores 0.52 to 0.72 |

In none of the seven ignored sentences did the pill move or show a word. The model answered in time in every check. The log does not say who spoke, so that the ignored ones were somebody else rests on the owner's word. In one long sentence 0.75 s of 5.7 s passed at 0.35: the bars moved for 1.5 s, and nothing was done.

Still open, as the log shows nothing of it: a television (4, 5), sound of the phone's own (6), somebody else's "Stop" during a task (3), voice ending by itself after five minutes, and deleting the voice or loosening the choice (8).
