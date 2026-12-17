# Android capabilities

Use `search_capabilities` to find a capability for an installed Android package. The phone supports opening Wi-Fi and display settings and searching for a place in Google Maps when the named app resolves the intent. With Android shortcut-host access, it can also offer app shortcuts visible to that host. Each invocation asks for approval on the phone.

## Sharing a reply action

A cooperating Android app can offer the reply action for a conversation that its user selected. On Android 12 or later, the app starts the explicit `com.fullselfbrowsing.phone.shell.ReplyGrantActivity` component for an activity result, with action `com.fullselfbrowsing.phone.SHARE_REPLY_ACTION`. It passes these extras.

| Extra | Value |
| --- | --- |
| `reply_action` | A mutable broadcast PendingIntent created by the calling app, scoped to the selected conversation. Use a unique, one-use action and an explicit receiver. |
| `remote_input` | The free-form RemoteInput for that action. |
| `destination_label` | The conversation label shown to the user. |

The phone verifies the creator identity and asks the user whether to share the action. The grant expires after two minutes, ends with the paired connection, and is consumed when the phone dispatches it. A reply request shows the destination label and exact message for separate approval. The paired agent receives dispatch status. Regular third-party notification replies need a source app that implements this handoff.

## Session playback

The Sessions tab plays a recorded session back on the phone. Playback is look-only: it shows what the agent did and cannot tap, type or send anything.

While "Record sessions" is on in Settings, the phone keeps a still of the screen when a session's first action starts, about 900 ms after each action, and just before an action when the screen changed since the last still. Stills come from the accessibility screenshot capability the service already declares, so recording shows no permission prompt and does not use screen recording. The overlay's edge glow and highlight are cleared for the frame each still is taken from, and the status pill stays in the picture. The player draws the edge glow, the highlight and the tap ripple again over the stills at the display's frame rate.

| What is kept | Where | Limits |
| --- | --- | --- |
| WebP stills 720 px wide, stored once when identical to the previous one | App-private storage, one directory per session | 16 MiB or 200 actions per session |
| A timeline: display size, the time of each still, and per action the tool, the journal's sanitized summary, the package, and where the overlay marked the screen | The same directory | The storage limit set in Settings (256 MiB by default, or 128 or 512 MiB; Settings labels these MB and means MiB), 30 sessions, and the retention set in Settings (30 days by default, or 7 or 90), oldest removed first |

A still is replaced by a slate that names the reason whenever the phone would refuse a screenshot: a password or code on screen, an FSB screen open, the phone locked, an app set to Off or Ask, the recent apps screen or a window the phone could not read on screen, the agent paused, the size limit reached, or a capture that failed. (Before 2026-12-16 and quick task 261216-pn4 this reason named a blocked app; no app is blocked now.) Recordings of chat apps the agent drives stay on the phone with the rest.

Nothing in a recording leaves the phone. Recordings are excluded from backup and from phone-to-phone transfer. About a recording, `list_sessions` and `get_session_detail` say only whether it exists, how many stills it holds and its size. A phone has no `get_session_replay` or `replay_session`. The server lists both, because its tool list is also the browsers', and a call to either that goes to a phone is refused with `TOOL_NOT_ON_PHONE` and a hint that names `list_sessions`, `get_session_detail` and `get_logs`. Nothing is sent to the phone.

Each row in the Sessions tab has Watch, when a recording is kept, and Delete, which asks once and removes the row and its recording. Turning off "Record sessions" stops new recordings. Recordings already kept stay until they are deleted or reach the retention set in Settings (30 days by default). Settings also offers Delete all recordings, which keeps a session being recorded.
