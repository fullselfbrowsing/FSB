---
quick_id: 261223-jov
mode: quick
phase: quick-261223-jov
plan: 01
type: execute
wave: 1
depends_on: [261222-me6, 261223-30e]
autonomous: true
branch: LakshmanTurlapati/overlay-quiet-18s
---

# The overlay leaves after 18 quiet seconds, and at once when the phone locks

## Context

**Yes, the default is 60 seconds**, and it is set in two places:

- The pill and the orange glow stay for 60 s after the agent's last action.
- On a phone FSB unlocked itself, the orange line or the pixels stay until the phone locks again, 60 s after the agent's last call.

**Why you still see the overlay after an interruption.** A touch on the locked phone stops the agent and locks the phone, but the pill and glow are never told. They are only hidden while the lock screen is up, and their 60 s keep running. If you unlock in time, they come back with the old step although the agent is paused. It can even happen after more than 60 s, because their clock stands still while the phone sleeps.

**The better solution.** A shorter timer alone would only make this rarer. Instead, the overlay follows the agent: it goes the moment the phone locks or the agent is interrupted, and comes back only with the agent's next action. The 18 s then cover one case only: an agent that has gone quiet.

## What changes for you

| When | Today | After |
|---|---|---|
| The agent goes quiet | Pill and glow stay 60 s after its last action, and reading does not count | They leave 18 s after its last call, reads included. Its next action brings them back, and the timer carries on if that is within a minute |
| Someone interrupts the agent on the locked phone, then you unlock it | Pill and glow come back with the old step | Nothing on screen. The notification and Overview say the agent is paused and offer Resume agent, as now |
| The screen goes off or you lock the phone while the agent works | The same leftover | Nothing until the agent's next action |
| You touch the phone while the agent works on it, or the connection drops | "Paused" or "Reconnecting" stays up to 60 s | It leaves after 18 s |
| The agent goes quiet on a phone FSB unlocked | Pixels and tab keep going until the phone locks at 60 s | After 18 s the pixels hold still on the F and the tab drops its step |

## Your call: the phone itself still locks at 60 seconds

I left this one alone. The line or cover has to stay until the lock, because it hides the app and catches touches, so ending it at 18 s means locking the phone at 18 s.

In your past FSB chats on this project, 17 of 177 pauses between calls (about 1 in 10) lasted 18 to 60 s. Each of those would lock the phone mid-task, then cost about 2 s to wake it and type the PIN again, and usually a new snapshot.

If you want the lock at 18 s too, say so when you answer. It adds one constant, the "60 seconds" wording in 14 languages, and a sentence on the server that needs its own FSB pull request.

## Changes

Paths are under `android/app/src/main/java/com/fullselfbrowsing/phone/`.

1. **`indicator/VisualSession.kt`** holds the rule.
   - New `QUIET_MS = 18_000L`: how long the overlay stays after the agent's last sign of work. `DEATH_MS` stays 60 s, but now only says how long the task's timer lives. That matches the server's recording run, so session replay keeps its timer and its closing pill.
   - `lastTickAt` becomes the last sign of work: an action's start and end, any call seen by `noteActivity`, and a pause or resume. Calls made while paused do not count, so a paused agent that keeps trying cannot hold the pill up.
   - New `away` state, set after the quiet time and by a new `rest()`. While away, `view()` looks as if no session ran. Only an action (`tick`) or a result (`finish`, so "Done" still shows for 3 s) ends it.
   - The 60 s are measured on a second clock that also runs during sleep, so an old task's timer cannot turn up on a later task.
2. **`indicator/OverlayBadge.kt`**: `rest()` beside `endSession()`, and `elapsedRealtime` as that second clock.
3. **`session/AndroidProtectedSession.kt`**: this is the fix for the leftover.
   - `takeDown()` calls `badge.rest()` before `badge.lock(null)`. Every end of a locked-phone session goes through it, including a lock Android did not confirm.
   - The existing screen-off receiver calls it too, once it has read that the screen really is off. That covers your own power key and the screen timeout.
4. **`session/TouchToLockLayer.kt`, `session/PrivacyPainter.kt`**: when the step goes away, `PixelsView` fades to the still F it already has (`PrivacyGroup.still`, with `FloatTransition` and `CssMotion.mix`) and stops drawing frames. The next action starts the loop again.
5. **Tests**
   - `VisualSessionTest`: new cases for each rule above, and the ones that assume 60 s rewritten.
   - `IndicatorTest`: pins 18 s as the one timing that differs from the extension.
   - `ProtectedSessionWiringTest`: pins both `rest()` calls. Its check of the screen-off receiver allows the new line.
6. **Docs**: `docs/phone-capabilities.md`, `android/DEVICE-GAP.md`, and the overlay line in `CLAUDE.md`, which records 18 s as your choice.

No new words in the app, so no translations. No server change, so nothing for upstream FSB.

## How it runs

- As a `/gsd-quick` task, inline, in its own worktree under `.context/tmp`, because other chats share this workspace. It merges into the workspace branch once that tree is clean.
- Code with its tests first, then a deep code review with fixes, then the docs. No Co-Authored-By trailer. Nothing is pushed.
- The unmerged `smooth-pixels-onboarding` branch rewrote `PixelsView`. The parts I touch are the same there, and I will run the tests on a trial merge of the two.

## Verification

1. The new tests fail first, then pass: `(cd android && ./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug)`.
2. **Android 15 emulator**, on its own ports. Approving this plan is the go-ahead to run the app there.
   - Touch during a locked-phone session, then unlock within 10 s. Today's build should show the leftover; the new one shows no pill or glow, and the notification says "Agent paused".
   - Tap Resume agent: the pill is back with the next action.
   - Power key while the agent works on an unlocked phone, then unlock: nothing until its next action.
   - 18 s without a call: pill and glow leave. An action at about 30 s brings them back with the timer carrying on. Reads alone keep them up.
   - `complete_task` after more than 18 s: "Done" shows for 3 s, and the replay still ends with its pill.
   - Privacy screen on: the pixels stop on the F at 18 s, move again with the next action, and the phone locks at 60 s.
3. **Your S24:** I install nothing unless you ask. It runs a build of both branches, so it would need a combined build again.
