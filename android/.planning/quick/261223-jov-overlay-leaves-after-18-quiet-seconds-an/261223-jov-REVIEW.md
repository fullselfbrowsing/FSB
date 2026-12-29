---
quick_id: 261223-jov
type: review
depth: deep
date: 2026-12-23
base: ef1cb16
findings:
  critical: 0
  warning: 2
  info: 5
status: fixed
---

# Review of quick task 261223-jov

The whole diff from `ef1cb16` was read, with every caller of the overlay, the protected session's ends, and what a paused,
held or capability call does to it. Every row of the plan's table was then run on the emulator.

## Warning

### WR-01: a phone switched off and on at once kept the overlay (fixed, dcfecad)

The screen-off receiver asks whether the screen is off, because a late report must not take the overlay from an agent
that is at work again. With 0.4 to 0.7 seconds between off and on, Android reports the screen off only once it is on, so
the receiver left the overlay, the phone was locked, and the unlock brought the old step back. It was seen with this
task's first build, and 4 times out of 4 with the build before the task. With the fix, never in 4.

The window event that hides the pill on the lock screen now sends the overlay away as well. That also covers a lock with
the screen on, such as Lockdown in the power menu. FSB's own wake is not touched by it: the agent's first action comes
after the unlock.

### WR-02: a capability could run without the pill and the glow (fixed, f44c471)

A capability asks the owner first, for up to 35 seconds, and its frame has no line for the pill, so nothing told the
overlay about it. With 60 seconds that was hardly seen. With 18 the overlay was gone while the phone did what the agent
had asked. A capability that ran now counts as the agent acting: it keeps the overlay up, or brings it back with the line
it had. An ordinary action held for approval always came back through its own line.

## Info

### IN-01: a pause could bring back a task whose minute was over (fixed, ef0e5d7)

`setPaused` moved the session's time without asking whether the session was over. After a sleep the receiver had missed,
the touch at the unlock would have shown the task before as "Paused".

### IN-02: the same two holes in the first draft of the rule (fixed before the first commit)

A read right after a long sleep revived the task before it, and a result's three seconds ran on the clock that stops while
the phone sleeps, so "Done" could show at a much later unlock. Both have tests.

### IN-03: a touch on a quiet phone pauses the agent without a sign on the screen (left)

Once the overlay has left, only the notification says "Agent paused". It has always been so with no task running.

### IN-04: the motion keeps its place while the overlay is away (left)

The sweep or orbit on the pill lasts a minute from the last call, as in the extension. A pill that comes back picks it up
in the middle. A task that followed another within a minute did the same before.

### IN-05: three additions moved to where the pixel branch does not touch (done, 3c9a65e)

A trial merge with `LakshmanTurlapati/smooth-pixels-onboarding` clashed on neighbouring lines in `PrivacyPainter.kt` and
`TouchToLockLayer.kt`. It now merges there by itself. `STATE.md` and `DEVICE-GAP.md` still clash, as they did before.
