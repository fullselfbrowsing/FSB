# Phase 15: Voice lock - Context

**Gathered:** 2026-12-30
**Status:** Both modes built. The first phone test failed (D-17). In the second, on 2026-12-30, both worked on the owner's Galaxy S24 Ultra (`15-HUMAN-UAT.md`). What it did not hold is in `DEVICE-GAP.md`
**Source:** [issue 250](https://github.com/fullselfbrowsing/FSB/issues/250), the owner's two ideas and three answers of 2026-12-30, and the plan they approved that day. `docs/primary-speaker.md` (PR 251) is the contributor's earlier plan; it is rewritten in stage 2

## Boundary

While voice is on, any voice near the phone can start, change or stop a task, and its speech is sent to be written down. The lock ignores voices that are not the one the talk belongs to. It is a filter and no proof of who speaks: a recording passes, and the taps for sending, buying and deleting stay as they are.

Stage 1 is **Whoever starts**: the voice that starts a talk, learnt from its first command and forgotten when the talk ends. Stage 2 is **Only me**, a saved voice. The documents, the website and the default come after both.

Not in this phase: proof against recordings, a wake word, the browser extension's voice mode.

## Decisions

### The owner's
- **D-01** Two modes on one engine: a saved voice behind a switch, and a voice that lasts for one talk and is on by default later.
- **D-02** LiteRT is added. It is the app's only way to run the speaker model.
- **D-03** The first build has the lock off. It is on by default for everyone after the owner's phone test and a look at voiceprint law.
- **D-04** Anyone can say "stop". That holds for a sound of under 1 s while a task works, or while the sentence before it is still being sorted and may become one. A longer sentence from somebody else is ignored.

### Taken here
- **D-05 LiteRT 1.4.2, not 2.x.** 2.5.0 is built with Kotlin 2.4, which the app's Kotlin 2.2.10 cannot read.
- **D-06 The model file is not in git.** Its repository is MIT, but whether that covers the weights is [unanswered](https://github.com/PalabraAI/redimnet2/issues/6), and this repository is public. `scripts/voice-lock/` makes the file. A build without it has no "Listen to" row.
- **D-07 Pieces, not sentences.** About 4 in 10 sentences with several people around hold more than one voice, so 1.5 s pieces are judged every 0.75 s, and what is clearly somebody else is cut out.
- **D-08 In Whoever starts a lock that fails lets everybody through** and says so ("Can't tell voices apart"). Losing the user's own voice is worse than hearing a stranger as today. After three checks in a row without an answer it is off for the talk. A sentence is one check, and a long one is one every 26 s, or a television that never pauses would never be counted.
- **D-09 In Whoever starts nobody is ignored while the phone plays sound.** The microphone then opens on another path, on which nothing is measured.
- **D-10 "Listen to everyone" stands on the open pill,** in Whoever starts only. It turns the lock off for the talk and leaves the setting alone. The design has no settings on the pill; this is the owner's exception (`design/voice/README.md`).
- **D-11 The setting has a prefs file of its own,** written only when somebody chooses. An agent can neither read nor change it, and a later default reaches everyone who never chose.
- **D-12 What is left after a cut has to reach 0.35.** The approved plan had 0.30 there. Replayed over the 28 meetings with cutting on, 0.30 stopped 77% and 75% of other people's sentences (close and table microphone) and 0.35 stops 79% and 78%, for 2 to 4 more in 100 of the user's talked-over sentences lost.
- **D-13 A sentence with a cut teaches nothing.** The pieces beside a cut hold both voices. In a test with made-up voices, twelve commands spoken into a television were enough for the lock to take the television for the user. In the 28 meetings the rule changes no number by more than 1 in 100.
- **D-14 A sentence that is cut off ends where the judging ended.** What came after that belongs to the next sentence alone. With the last 1.5 s in both, a command begun just then was heard twice, first as half a command. If the voice it was compared with is taken back and all of it is heard after all (D-18), the next sentence leaves out what both hold. It is never the first one that is shortened: whoever stops just then begins no next sentence. What was not judged yet is lost in that case, with a slow model up to 0.9 s.
- **D-15 Each part of a sentence is judged for itself.** A television's sentence can last for minutes. Whether the phone plays sound, and which voice is known, is asked anew for each part of at most 26 s, and only parts that teach count as learnt.

### After the first phone test (2026-12-30)

It did not work: other voices still showed on the pill and were written down. The lock waited for 3 s of a voice, "Open the clock" holds about one, and each talk starts from nothing, so it almost certainly never acted. The meetings had hidden that, as people speak in longer sentences there.

- **D-16 For a voice FSB does not know the pill looks as if nobody spoke** (owner). No words, no notice, no bars, and nothing is written down. The price: once a voice is known, its own bars and words wait until its first 1.5 s are judged too. In a very short command the bars never move, and its words show once it is over. The grey bars and "Didn't recognize that voice" are gone.
- **D-17 One command is enough.** A sentence with 0.6 s of voice teaches. Until 3 s are learnt the bar is 0.20, as so little of a voice says little. Replayed with first commands of 0.6 to 1.3 s (close / table microphone), the user's sentences are ignored in 4 / 7% and other people's stopped in 74 / 69%; the old rule stopped 62 / 59% there.
- **D-18 It teaches when it ends, not when it is sorted,** because whoever speaks next must be told from the first one. It is taken back if the sentence comes to nothing: a television's first words, or a noise. Until then a verdict against somebody waits, for they may be the user and the voice the television's. So does one that cuts a part out of a sentence: with a slow connection the television's words were heard and the user's, in the same sentence, were cut out. No answer from the model is no reason to take it back.
- **D-19 A part that began before a voice was known takes it up** once it is, and one whose voice was taken back ignores nobody. Until then it stays the same for the whole part. This replaces the second half of D-15.
- **D-20 What shows while somebody still speaks has to reach 0.35.** With the final bars 21 in 100 of other people's longer sentences flashed up for a moment and were then ignored; so it is 2 in 100.

### Only me

- **D-21 Here a lock that fails lets nobody through,** and says so with the same words. It also ignores others while the phone plays sound, has no "Listen to everyone" on the pill, and learns nothing. Every sentence needs 0.40, whatever its length. Anyone's short "stop" still works (D-04). If one part of a long sentence cannot be judged, all of the sentence is dropped: what is left could say something else, without a "but don't send it" at its end. The pill stays still from then on and says why once more at the end. After five minutes without a pause such a sentence ends, as it can only be a television's.
- **D-22 The voice comes from 20 s of reading,** half of it on each way the microphone opens ([`Microphone`](../../../app/src/main/java/com/fullselfbrowsing/phone/voice/Microphone.kt)), from 192 numbers, and no sound is kept. From 10 s its owner was ignored a third to a half more often. If the pieces fall into two groups that are less than 0.55 alike, and the smaller has 15% of them or more, two people were heard and it is refused: that finds 95 to 97 in 100 of such recordings and refuses 1 in 100 good ones, also where half was heard by another microphone. It ends with nothing saved after a minute without more of the voice, and after three in all: whoever talks near a phone that was put down is not its owner. What a screen reader says meanwhile is left out.
- **D-23 Fingerprint or PIN** to save, replace or delete the voice, and to choose anything looser than what is kept, whatever the page shows. Without a screen lock no voice can be saved, since whoever finds the phone could save theirs. It is sealed under a key of its own in the Keystore, in the file of D-11, with the name of the model that made it.
- **D-24 Agents are held off FSB's page only while it records** and while the prompt is open. Whoever has just saved their voice tries it from that page, and a spoken task must be able to leave it.
- **D-25 In Only me each stretch of a sentence has to be alike,** not only the whole of it: two pieces in a row or more, each below 0.40 and together below 0.35, are cut out. Whoever talks straight on after the owner was carried by the owner's score before. Of what others say in the owner's sentences 6 to 7 in 100 seconds are sent with that, and 18 to 19 without. The owner loses a part of 1 more in 100 sentences. Cutting everything below 0.40 would save 1 more second in 100 and cost the owner twice as many holes.
- **D-26 Choosing Only me ends the sentence that is being heard,** within half a second, and nothing comes of it. What was heard until then does not count as time without the user, or the choice could end voice. A verdict that still waits stands: whoever was ignored a moment before is not let in by it. Every other change of the choice counts from the next sentence on. A television's sentence may have no end, and Settings already says that nobody else is heard.

### After the review of the pull request (2026-12-31)

- **D-27 At the 26 s cut nobody is whoever would not be heard at the end.** That was asked with the bar for what shows (D-20), so a voice between 0.20 and 0.35 was ended there as nobody's and heard all the same: one sentence became two commands, with about a second in both. It is one sentence now, whoever speaks. The price: a television that is half alike and never pauses is one sentence until it pauses, as it is with Everyone.
