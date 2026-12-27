---
phase: 14-voice-autopilot
reviewed: 2026-12-24
depth: deep
files_reviewed: 49
findings:
  critical: 1
  warning: 6
  info: 4
  total: 11
status: fixed
---

# Phase 14: code review

All 49 Kotlin files the phase changed, against `fd5df1327`, with the calls they reach in the bridge, the supervisor, the vault, the capabilities, the overlay and the recorder. The reviewer was the agent that wrote the code, in one session, so an independent look is still worth having.

## Found and fixed

| # | Weight | What | Where |
|---|---|---|---|
| CR-01 | critical | Stop in the middle of a task ended the app: the thread for the phone's calls was shut down before the task had let go of it. The talk's threads now end after the last task | `TalkThreads` |
| WR-01 | warning | A question whose sheet was left with Home as it came up never ran out, for a terminal's agent too: its timer lived in the sheet's window. The service has one of its own now | `showGate` |
| WR-02 | warning | While such a question waited, the voice pill stayed away, and with it Stop | `ConfirmationActivity.left` |
| WR-03 | warning | The first step after the tap read the notifications, still closing, and they were in the session's first picture. A task waits for them to close | `uncover` |
| WR-04 | warning | Stop, then the waveform again and a task at once: the new task could be told that the phone was in use by the one still ending. It waits for up to 3 seconds | `Talk.take` |
| WR-05 | warning | A tap on the waveform did nothing when Android refused the microphone's service. The pill says so now | `VoiceService` |
| WR-06 | warning | A terminal whose agent called itself `fsb-voice` would have passed for the autopilot. While voice holds the phone every caller on the socket is refused | `DriverLease` |
| IN-01 | info | The approval sheet named the nearby terminal for a spoken task | `ConfirmationActivity` |
| IN-02 | info | After an unlock the old status pill showed the autopilot's closing report | `OverlayBadge` |

## Left as it is

| # | What | Why |
|---|---|---|
| IN-03 | A pill that says "Listening…" keeps the old language when the app's language is changed while voice is on, until its next line | Rare, and it mends itself |
| IN-04 | Without the notification permission there is no waveform, so voice cannot be started | The design puts the start there and nowhere else. The switch does not say so |

## Looked at and found right

- The autopilot's calls take the terminals' route: `runLocal` goes through the same `route` and `handle`, so the supervisor, the app rules, the approvals, the password mask and FSB's own screens hold. `VoiceWiringTest`, `LocalSessionTest` and `DriverLeaseTest` hold the joints.
- The key: sealed under its own Keystore key, usable only while the phone is unlocked, in no backup, shown by its last four characters, sent to `openrouter.ai` alone. OkHttp drops the header on a redirect to another host.
- The sign-in: PKCE, a port of the phone's own loopback, a random word in the address compared in constant time, one request answered, and a key that comes after Cancel is not kept.
- Nothing said is written: the logs of `autopilot/` and `voice/` hold numbers and fixed words only, and a test reads every such line.
- The microphone closes on Stop, on Kill, on the lock, after five quiet minutes, and with the service.
- PR 228 was read again at `be97b456b`. Its one commit since the port is about the extension's text box, which the phone does not have.
