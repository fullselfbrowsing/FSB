---
quick_id: 261227-wf5
status: incomplete  # run on the Android 15 emulator, not on a phone with Android 16 or later
date: 2026-12-27
commits:
  - 783eeb910
---

# Quick Task 261227-wf5: tell the agent when FSB cannot see what it taps

- **The note.** `click_at`, `double_click_at` and `click_and_hold` add a `note` when nothing changed and FSB lists no
  control and no text at the point. A list does not count: where the owner's agent had tapped, the page's two lists were all
  FSB had. There is no note when the screen after the tap may not be read.
- **The voice agent** reads the note in what it can do itself: it ends the task and says what the user should do, and a model
  that takes no images is not told to look at a picture.
- **`text_not_found`** says that FSB cannot see the text, and names `click_at` for what only a screenshot shows.
- **One word is not the plan's:** the note says "cannot tell if", not "whether". The voice agent leaves out advice with "tell
  whether" in it, because that is how the phone tells a terminal's agent to speak to the user.
- **Found on the way, and not changed:** on Android 15 the tap on a protected switch works, and Android then hides the whole
  page from FSB until it is opened again, also after the owner's own tap. The switch protects its root view each time its row
  is bound, and once the row is on screen its root view is the window's. FSB then answers as if its own app were in front,
  with nothing that says why. The guide and the skill now say what to do.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,362 run, none failed, 1 skipped |
| The unsigned release APK, as CI builds it | Builds |
| Six bugs put into the new code, one at a time | The tests noticed each |
| Server tests | 610 run, none failed |
| Plugin, vault, version, README and tool table checks | Passed |
| End to end on the Android 15 emulator, through this repository's server | 12 of 12. The note came for all three taps and in compact mode, on a hidden greyed-out switch, and not for a greyed-out one FSB lists |

**Not seen on a phone.** That Android 16 and later drop the tap, and what Samsung's Settings does, is left to check there:
`DEVICE-GAP.md`.
