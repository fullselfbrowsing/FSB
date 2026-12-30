# 15-01 Summary: Whoever starts, up to the owner's phone

**Status:** built, tested on the computer, and tried by the owner on 2026-12-30: with short commands it never knew a voice and ignored nobody. 15-02 changes that, and its numbers replace the table below.

## The lock against 28 recorded meetings

`VoiceLock` as the app compiles it, replayed with a signature for each 1.5 s piece. Sentences of 1 s or more by one voice, close microphone / table microphone.

| | The user's refused | Others' stopped |
|---|---|---|
| Learnt from the user alone | 0.4 / 0.5% | 80 / 78% |
| Somebody else speaks before 3 s are learnt | 2.2 / 2.2% | 77 / 75% |

The plan expected 1.0 / 1.8% and 85 / 78%. Those were measured without cutting. Cutting saves commands that somebody talks over (15 / 23% lost instead of 35 / 40%) and costs a few points of what is stopped (D-12).

These are meetings, not commands to a phone, and the two bars were chosen on some of the same recordings.

## Where it differs from the approved plan

- What is left after a cut has to reach 0.35, not 0.30 (D-12).
- A sentence somebody else was cut out of teaches the lock nothing (D-13).
- A short word from anyone also goes through while the sentence before it is still being sorted, not only while a task works: that sentence may become the task.
- Without the model file the row "Listen to" is not there, instead of saying that the lock is not available.
- The front end's licence names ID R&D, Inc., as its file does, and not Palabra.
