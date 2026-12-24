---
phase: 11-redesign
plan: 10
subsystem: phone-app
one_liner: The agent notification is one line with a red Kill, and the parts shown over other apps match the design.
completed: 2026-12-21
---

# Plan 11-10 summary

- The agent notification is one line: its state and a red Kill button, in Android's own colours and frame. Words as drawn: Agent connected, Agent paused, Reconnecting, Agent disconnected, Waiting to pair. The row no longer turns red as a whole.
- Android opens out the notification at the top of the shade by itself, and Android 15 builds that view without Kill unless the app gives one. The opened view is the same line, with Android's own Kill action under it as the backup the plan names.
- The owner's own stop posts one line, "You stopped the agent". Any other stop keeps its reason.
- The agent notification and each app request stand in groups of their own. Android otherwise stacked them, and the stack hid Kill, Grant and Deny.
- The pill no longer comes back over FSB's own screens while Android draws them again for a new theme. Each screen asks again as it closes, so the pill returns over the next app.
- Share a reply sits on the app's own background. Its words were black on dark grey, in the app and in the design's copy of it.
- The approval sheet covers the system bars, which Android had painted black over the app behind.
- The pill and the approval sheets otherwise already matched. Nothing about the pill's motion changed.

Checked on the emulator, dark and light: the pill's thinking, folded, two-line, done, partly done and failed states, the notification connected, paused and reconnecting, a request beside it, Kill tapped in the shade (the agent stopped, FSB went off, the request went away), the stopped notice, an approval sheet declined, a theme change with the pill up, and Share a reply with made-up details.

Not checked: the notification on Samsung's shade and on the lock screen, the pill at the bottom with a sheet, Share a reply opened by another app, and TalkBack on the Kill button.

Seen and left alone: Google Clock's opened alarm shows "Google Assistant Routine" beside "Delete", which FSB's screen check takes for orders to an agent, so it stops the agent there.
