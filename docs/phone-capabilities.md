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

While "Record sessions" is on in Settings, the phone keeps a still of the screen when a session's first action starts, about 900 ms after each action, and just before an action when the screen changed since the last still. Stills come from the accessibility screenshot capability the service already declares, so recording shows no permission prompt and does not use screen recording. FSB's overlay is cleared for the frame each still is taken from. The player draws it again over the stills at the display's frame rate: the edge glow, the highlight, the tap ripple and the status pill. The pill shows its line for each action, and at the end how the session ended if it was still up then. Recordings made before 2026-12-21 and quick task 261221-84k did not keep the pill, so they play without one.

| What is kept | Where | Limits |
| --- | --- | --- |
| WebP stills 720 px wide, stored once when identical to the previous one | App-private storage, one directory per session | 16 MiB or 200 actions per session |
| A timeline: display size, the time of each still, and per action the tool, the journal's sanitized summary, the package, where the overlay marked the screen, and the status pill: the client's name, its line and its timer | The same directory | The storage limit set in Settings (256 MiB by default, or 128 or 512 MiB; Settings labels these MB and means MiB), 30 sessions, and the retention set in Settings (30 days by default, or 7 or 90), oldest removed first |

The pill's line is the agent's own `visual_reason`. Before it is kept, text in quote marks, vault values and text the agent typed in a password or code field are blanked, and so are numbers of four digits or more in a line that names a code. The other words stay as the agent wrote them.

A still is replaced by a slate that names the reason whenever the phone would refuse a screenshot: a password or code on screen, an FSB screen open, the phone locked, an app set to Off or Ask, the recent apps screen or a window the phone could not read on screen, the agent paused, the size limit reached, or a capture that failed. (Before 2026-12-16 and quick task 261216-pn4 this reason named a blocked app; no app is blocked now.) Recordings of chat apps the agent drives stay on the phone with the rest.

Nothing in a recording leaves the phone. Recordings are excluded from backup and from phone-to-phone transfer. About a recording, `list_sessions` and `get_session_detail` say only whether it exists, how many stills it holds and its size. A phone has no `get_session_replay` or `replay_session`. The server lists both, because its tool list is also the browsers', and a call to either that goes to a phone is refused with `TOOL_NOT_ON_PHONE` and a hint that names `list_sessions`, `get_session_detail` and `get_logs`. Nothing is sent to the phone.

Each row in the Sessions tab has Watch, when a recording is kept, and Delete, which asks once and removes the row and its recording. Turning off "Record sessions" stops new recordings. Recordings already kept stay until they are deleted or reach the retention set in Settings (30 days by default). Settings also offers Delete all recordings, which keeps a session being recorded.

## The FSB app and its settings

The agent cannot open the FSB app: `open_tab`, `navigate` and `switch_tab` on it answer `own_app`. It reads and taps nothing in it either. With the app in front every call answers `confirmation_pending`, with one exception. When only the control panel shows and nobody has touched it for 15 seconds, the calls that leave it go through: `press_key` with `home`, `open_tab`, `navigate`, `switch_tab`, `close_tab` and `list_tabs`. Before the 15 seconds are up they answer that the owner is using the app. An approval sheet, an open Vault tab, a picker or prompt of the vault, pairing, a permission question and a running capability hold every call. Resume agent sends the app to the background.

`settings` works on a phone as it does in a browser. With no arguments it returns every setting and names the read-only ones. With `key` it returns one setting, its type and what it takes. With `key` and `value` it sets one.

| Setting | Values | Agent may change it |
|---|---|---|
| `theme` | `System`, `Dark`, `Light` | Yes |
| `pillPosition` | `top`, `bottom` | Yes |
| `highlights`, `ripples` | `true`, `false` | Yes |
| `screenshotPx` | `720`, `1080` | Yes |
| `recording`, `reconnect`, `volumeKill` | `true`, `false` | No |
| `retentionDays`, `storageMb`, `approvalSeconds` | The choices in Settings | No |
| `wakeForAgent`, `autoUnlock`, `autoLogin`, `testLock` | `true`, `false`; always `false` in a release build | No |
| `usageReports`, `failureReports` | `true`, `false`; nothing is sent while `usageReports` is `false` | No |
| `appRules` | The default, and each app whose rule is another one | No |

A read-only key answers `SETTING_READ_ONLY`, an unknown one `SETTING_UNKNOWN_KEY`, and a value that does not fit `SETTING_VALUE_INVALID` with the allowed values. The PIN, the vault and the pairing secret are no settings, so no answer holds them. While the agent is paused it can read settings and not change them.

## How the browser's tools act on a phone

An element is named by its ref from the snapshot, such as `e5`. A CSS selector answers `selector_not_ref`, a call that names no element `invalid_arguments`, and a ref whose element is gone `refStale`.

| Tool | On a phone |
|---|---|
| `click` with `text` | Presses the element the text names in the current screen. A whole name wins over part of one, and a control over plain text. "Follow" never presses "Unfollow". No match answers `text_not_found`. Several answer `text_ambiguous` with their refs, and nothing is pressed. |
| `select_option` | Opens the field's list and presses the option whose text is `value`. With no such option it closes the list and answers `option_not_found` with the options it saw. An option that needs your approval, such as "Delete", is not pressed: the answer gives its ref for a `click`, which asks you. |
| `right_click` | A long press, longer than the phone's own Touch and hold delay. |
| `scroll_to_top`, `scroll_to_bottom` | Move the list for up to 3 seconds. The answer says whether the end was reached, or that the list stopped while it still says there is more. The agent can call again to go on. |
| `drag`, `drag_variable_speed`, `drag_drop` | A point on the edge of the screen, where Android reads Back, Home or the notification shade, answers `edge_gesture` with the range that is clear. A drag between two refs starts inside the element and off the edge. |
| `capture_screenshot` | `region` and `element` return that part of the screen, in screen pixels. A phone has no `full_page` and emulates no other device: those return the screen, with a warning in the result. |
| `navigate`, `open_tab` with a web address | `navigate` reuses the browser tab it opened before, and `open_tab` opens a new one. Each agent has a tab of its own. A browser that ignores the request opens a tab each time. |

A click by text is decided as a click on the element it names, so a "Send" reached this way asks for your approval like any other.

## One agent at a time

The first call that acts on the phone, such as a tap, a launch or a fill, gives the phone to its agent. Until that agent sends `complete_task`, `partial_task` or `fail_task`, sends nothing for two minutes, or the connection drops, every call from another agent answers `phone_in_use`, reads included. `list_browsers` and `list_tabs` still work for everyone. Reading a screen never takes the phone. A listing the server sends without an agent's name, such as `list_credentials` or `get_logs`, reads nothing on the screen and is answered as usual.

## Protected sessions

Protected sessions are in debug builds only. A release build shows none of this in Settings and reads every switch below as off, so a call on a locked phone stops the agent and removes its pairing, as it always has.

Settings, under Agent and safety, has a Protected sessions block with four switches, all off by default: Allow agent to wake phone, Test lock screen, Enable Auto-Login and Let the agent unlock with the saved PIN. They are saved with the Save bar like the rest of Settings. With Allow agent to wake phone off, nothing in this section happens.

With it on and the phone asleep or locked, `open_tab`, `navigate`, `switch_tab`, `get_page_snapshot`, `read_page`, `get_dom_snapshot`, `capture_screenshot` and `get_text` wake the phone. FSB turns the screen on and asks Android to dismiss the lock screen. A swipe lock goes away by itself. A PIN, pattern or password lock shows Android's own prompt, and you have 20 seconds to unlock. FSB types into that prompt only with Let the agent unlock with the saved PIN on, and only a PIN (see auto-unlock below). The call waits for the unlock and then runs on a fresh screen: every ref from before the lock is stale, so `get_text` on an old ref answers that the ref is stale. If nobody unlocks within 20 seconds, FSB locks the phone again and the call is answered with `status: "locked"` and `reason: "authentication_timeout"`, with no Resume needed.

No other call wakes the phone. On an asleep or locked phone, a call that acts on a ref (`click`, `type_text`, `scroll` and the others), `go_back`, or a call that needs you on the phone (`fill_credential`, `use_payment_method`, a capability) is answered `phone_asleep`, and so are `list_tabs`, triggers, memory reads and site guides while the phone is locked. The agent is not stopped. While the phone is waking, or locking again after a session, every other call is answered `phone_waking`. Connection checks always pass. An awake, unlocked phone never starts a protected session and behaves as before.

While the agent works on the unlocked phone, a full-screen layer reading "Agent working · Touch to lock" covers the screen and keeps it on. The layer is in no snapshot, no screenshot (with or without `include_fsb_overlays`) and no recording still. The agent acts through accessibility node actions only. FSB locks the phone, checks that the lock took, and stops the session as an interruption when:

- someone touches the screen (`unexpected_touch`);
- a call needs your approval (`approval_required`), before any approval sheet opens;
- the connection to the computer drops (`connection_lost`);
- another agent, or the same agent on a new connection, sends a call (`another_agent`). While the session's agent holds the phone (see [One agent at a time](#one-agent-at-a-time)) another agent's call is refused before the session sees it, and its `list_tabs` is answered, so neither ends the session. So does a call that reads the screen, acts on it, needs your approval or ends a task and names no agent at all, such as a read of the `browser://dom/snapshot` resource. A listing that names no agent, such as `get_logs` or a vault list, reads nothing on the screen and is answered as usual;
- the layer cannot stay on the screen (`protection_unavailable`);
- the screen turns off while the agent works, by the power key or otherwise (`screen_off`). While FSB still waits for your unlock, the screen turning off ends the wait instead, as `authentication_timeout`, with no Resume needed;
- FSB restarts while it still owes the phone a lock (`service_restart`). It locks the phone before it takes any call.

A call that needs a raw touch gesture, such as `click_at` or a drag, is refused with `gesture_blocked`. Nothing is sent, and the session goes on. `scroll` with an amount uses the list's own scroll action instead: the exact amount where the list takes one (Android 15 and later), else one page for each screen height of it, at most 10, and the result says it went by pages. (Before 2026-12-21 and quick task 261221-5vr such a call ended the session as `gesture_required` and locked the phone. An end stored by an older build is still reported under that name.)

`complete_task`, `partial_task` and `fail_task` end the session cleanly, as `task_complete` or `task_failed`, and so do 60 seconds without a call, or a new task from the same agent, as `idle_timeout`. A clean end locks the phone and checks the lock the same way, and needs no Resume. A task end's result keeps its own status and adds the session's fields under `protected_session`.

An interrupted call is answered as a failure whose JSON holds fixed keys only:

```json
{
  "status": "interrupted",
  "reason": "unexpected_touch",
  "device_locked": true,
  "resume_required": true
}
```

`lock_error: "lock_not_confirmed"` is added when FSB could not confirm the lock. When no call from that agent is waiting, the phone sends the server one `device:interruption` frame with the same keys plus `at` and `agent`. The server accepts it only from the phone's authenticated connection and answers that agent's next call to the phone with it, once. The phone also keeps the interruption and sends it again after it reconnects. Only `status: "interrupted"` is kept and sent again; a clean end is reported once, on the call that ends it.

After an interruption, every call but the connection checks gets the same answer until you unlock the phone and tap Resume agent on the control panel's Overview, which is the only control there while it shows. Turning Allow agent to wake phone off does not clear an interruption, and neither does a restart: calls are still answered with it until you tap Resume agent. If you tap Resume agent before the agent's next call, the server can still answer that one call with the old interruption, from the copy the phone sent it; the call after it reaches the phone. Kill Switch, the volume chord and Unpair work as before and come first: a stop during a session locks the phone once.

A lock counts as confirmed when the screen is off or the lock screen is up, and, on a phone with a secure lock, Android reports the phone locked. On a phone with no lock screen, `device_locked` means the screen is off. With Extend Unlock (Smart Lock) or a trusted watch the phone can stay unlocked after FSB asks it to lock, and the result then reads `lock_not_confirmed`. A lock that is not confirmed reads `device_locked: false`, holds every call until Resume agent, and turns a task end into a failure.

With Test lock screen on, FSB shows its own PIN screen, titled Test lock screen, after each wake, once the phone's own lock is out of the way. It takes a six-digit test PIN that FSB makes with `SecureRandom` the first time Settings is saved with Test lock screen on, and keeps after that. Settings shows the PIN only behind Show test PIN. It is not your phone's PIN, it never leaves the phone, and it is not in the vault. With Enable Auto-Login on, FSB presses the test PIN's keys and Unlock on that screen by itself, through the keys' accessibility nodes, and tries again every half second until the screen takes the PIN; then the session goes on. With Auto-Login off, nothing fills it: you type the PIN within the same 20 seconds, or the call ends as `authentication_timeout`. Auto-Login never fills the phone's real lock screen. Because the test lock screen comes after the phone's own lock, the phone is already unlocked while it waits, and the touch-to-lock layer is not up yet: Home or Recents leaves the test lock, and a touch is not an interruption. For up to those 20 seconds the phone is unlocked with no layer; then FSB locks it again as `authentication_timeout`.

With Let the agent unlock with the saved PIN on, FSB enters your phone's own PIN on Android's real lock screen itself, so the held call runs with nobody at the phone. This is auto-unlock, from quick task 261216-tr0:

- It is in debug builds only and off by default, and it works only with Allow agent to wake phone on.
- The PIN lives in the Vault tab, behind the tab's PIN or fingerprint, as a Lock screen PIN entry hidden from agents. The form takes it twice and saves only two equal entries of 4 to 16 digits. `list_credentials` never lists the entry, `fill_credential` never fills it, and the PIN never crosses the bridge.
- The vault file opens only while the phone is unlocked, so FSB keeps one encrypted copy of the PIN that works while the phone is locked, and only while the switch is on. Turning the switch off removes that copy at once. A phone with no secure screen lock has its copy removed too, and a copy an older build wrote is dropped.
- Only your own action writes or re-arms the copy: saving the PIN in the Vault tab, turning the switch on, or Use it anyway after a failed unlock. An import, an edit made in a desktop KeePass app, a fill or any other vault operation only keeps a copy that already matches the vault, or removes it. Settings and the Vault tab both say when a saved PIN is not in use yet, and why.
- FSB enters the PIN at most once per wake. It finds every digit key and a clear key before it presses anything, clears the field first, and presses nothing at all on a pattern or password lock.
- If the PIN it entered does not unlock the phone, a circuit breaker turns auto-unlock off. Saving a different PIN in the Vault tab turns it back on. Saving the same PIN again asks you to check it against the lock screen first, and only Use it anyway turns it back on.
- If you change your phone's PIN, change it in the Vault tab too. Until you do, the next unlock fails once and auto-unlock turns off; unlock with your PIN rather than your fingerprint after that.

The first run on a real phone is meant to be watched. The checks, and what was not tested, are in the tr0 section of [DEVICE-GAP.md](../android/DEVICE-GAP.md).

No still is kept while the phone wakes, waits for the unlock or locks again, or while the test lock screen is up. The test lock screen and the shown test PIN are FLAG_SECURE, so neither is in a screenshot or a recents card. No touch position, lock-screen content or PIN digit reaches the agent, a log line, a recording, the audit log or the usage meter. FSB's log names the session's state and reason only.
