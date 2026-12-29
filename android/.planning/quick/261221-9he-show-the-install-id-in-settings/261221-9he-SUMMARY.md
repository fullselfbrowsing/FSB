---
quick_id: 261221-9he
status: complete
date: 2026-12-21
commits:
  - caba4f9
  - 88229f4
---

# Quick Task 261221-9he: the install ID in Settings, and the telemetry on the S24

The owner's answers to 261221-8yq: leave the token direction, show the install ID, check the S24. How an install's reports get erased, and the policy's wording, wait while the app is in beta.

## What changed

- **Install ID** in Settings, "Privacy and telemetry": the random ID, copied by a tap. It shows once there is one, whatever the switches say. Opening Settings never makes one, and the `settings` tool does not carry it.
- **A read counts as the client its agent last named** (`88229f4`). Found on the S24: `get_page_snapshot` and `complete_task` were counted under `unknown`, because only an action carries a client label and the hub did not know this chat's client name. FSB's extension remembers each agent's last label (`resolveMcpClientLabel`), and 261221-8yq had missed it. The phone now does the same, for each agent and each socket. The Overview's usage gets the same label.

## The S24, build caba4f9

| Seen | |
|---|---|
| Installed over the old build | The pairing held, and the phone was back on the hub about 14 seconds after the install began |
| First heartbeat, 06:51:21 | `events: 1`, status 200 |
| Install announcement, 06:51:49 | `events: 1`, status 200, sent once |
| A click on a ref that was gone | Stored as `browser_action`, `click`, `target_not_found`, `reference`, count 1, version 0.1.0, and nothing else |

At 06:54:44 the owner stopped the agent on the phone. That turned FSB off in Accessibility and dropped the pairing, so the checks ended there. The beat due by 06:56:50 did not go out. The counts from the test wait on the phone.

## Not checked

- A failure batch reaching the server, and token counts reaching it.
- The Settings screen: the switches, the new row and the policy link.
- The disconnect, airplane mode and `settings` tool steps. The hub on this Mac runs a build from before the tool reaches a phone.
- `88229f4` on a phone. It is not installed.

## Checks

1,483 tests, none failed, 1 skipped as before. Lint and the build are clean. Four deliberate breaks each failed their test.
