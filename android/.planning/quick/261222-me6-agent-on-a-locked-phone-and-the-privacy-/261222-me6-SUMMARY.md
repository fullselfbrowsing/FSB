---
quick_id: 261222-me6
status: complete
date: 2026-12-22
commits:
  - 8875513
  - 5f69475
  - 9939e1a
  - d0d5620
  - b85b823
  - f71c240
  - 1ec5a16
  - 6841a2c
  - 8efec05
  - bcb1a48
  - 7b1ae5d
  - 393bb6c
---

# Quick Task 261222-me6: the agent on a locked phone, and the privacy screen

All six tasks are done. Tasks 1 to 5 merged on 2026-12-22 as `7b1ae5d`, after Phase 12. Task 6, the switch, followed once
Phase 13's Settings were in.

## What changed

- **The line and the tab.** An orange line around the screen rises into a tab that says "Agent is working", the agent's
  step and its time. It replaces the "Agent working, Touch to lock" pill, and the usual status pill stands down for it.
- **The privacy screen.** A dark cover of glowing pixels spells F, S and B in the design's own loop, over the phone's
  blur, and is opaque where there is no blur. A patch of light marks where the agent acts. With animations off it is a
  still F.
- **No glimpse of the app.** The phone locks first, and the layer comes down once the screen is dark. At the wake, the
  layer goes up before the wake screen leaves. Under the privacy screen the wake screen is opaque and the phone does not
  turn. Kill waits for the dark too, a second at most, after everything the agent could use is gone.
- **Screenshots.** Under the cover they are put together from the app's windows on Android 14 and later, and refused with
  the reason on 11 to 13. The cover is never cleared.
- **The setting.** `privacyScreen` is off by default, in effect only with `wakeForAgent`, and read-only to the agent.
- **The switch.** Privacy screen, with its note, is under Allow agent to wake phone on Agent and safety, in 14 languages.
  With waking off it is drawn off at 45% and cannot be pressed, and the stored choice is kept.
- **The notification** shows whole on the lock screen, so Kill is in reach there.

## Checks

- 1851 unit tests, no failure, with Phases 12 and 13 in. Before the merge, lint had six more warnings than the build before
  this task, none of a new kind, and the switch adds none. The forbidden scan, the repo boundary and
  `build-privacy-pixels.mjs --check` pass.
- An Android 15 emulator, with every path recorded and measured: see `android/DEVICE-GAP.md`.
- The review is in `261222-me6-REVIEW.md`: two leaks and two capture faults, all fixed.

## Not checked

- Nothing ran on the owner's S24. `android/DEVICE-GAP.md` lists what to look at there.
- No native speaker has read the 13 translations of "Agent is working", "Privacy screen" and its note.
