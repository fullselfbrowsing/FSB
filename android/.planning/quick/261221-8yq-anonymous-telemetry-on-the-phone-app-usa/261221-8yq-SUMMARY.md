---
quick_id: 261221-8yq
status: complete
date: 2026-12-21
commits:
  - 9db4510
  - e324785
  - e273207
---

# Quick Task 261221-8yq: anonymous telemetry on the phone app

The app sends the two anonymous reports FSB's extension sends in PR 212 (`83c8ca67`), to the same two addresses with the same payloads. No server file changed. Everything was done inline, with no spawned agents.

## What changed

| Part | Change |
|------|--------|
| `telemetry/` | A port of upstream's five files, one job a file, each naming what it ports |
| Usage | Token counts by agent and model, from `UsageMeter.onCounted`. Every 5 minutes plus up to 30 seconds, while a terminal is connected |
| Failures | Counts of failed calls in fixed labels, from `BridgeClient.onAnswered`, which passes the argument names and never their values |
| Install announcement | Once, 30 seconds after the service first starts, with or without a terminal |
| Settings | "Privacy and telemetry", with both switches on by default and a link to the policy. An agent can read both and change neither |
| Kept on the phone | `phone-telemetry.xml`, out of backup and phone transfer |

## Decisions the plan made without the owner

- Both switches are on by default, as upstream.
- They go through the Settings draft and Save bar, not write-on-tap.
- The `settings` tool reads both and changes neither.
- A failure batch goes back only when the request provably never left: `UnknownHostException`, `ConnectException` or `NoRouteToHostException`.
- No new dependency, permission, alarm, WorkManager job or push wake.

## Where it differs from the plan

- The heartbeat and the announcement say model `unknown`, which is what upstream puts on the wire, not null.
- The model is the client's own default, never the owner's "Price as" choice (review WR-01).
- There is no `reportingSince` key: a call is counted as it happens, so clearing the counts is enough.
- The Settings save applies a flip itself, for when FSB is off in Accessibility.
- A switch stored as another type reads as off.
- The announcement goes alone, because no terminal may be connected.
- `active_close_override` is left out: only a browser tab has it.
- `mcp:ping` is excluded from the failure counts.

## Open for the owner

- **Token direction.** `tokens_in` is what the model read, as the plan says. Upstream's recorder counts it the other way round: the request as in, the result as out. The public totals add the two, so they agree, but a split by direction would mix them. Swapping it is a small change.
- **Erasure.** FSB's policy asks for the install ID to erase an install's reports. The app shows the ID nowhere.
- **The policy** describes the extension only. Suggested wording is in the final message of this task. Nothing was pushed to FSB.

## Checks

1,481 tests, none failed, 1 skipped as before (1,406 before this task). Lint and the build are clean. 20 deliberate breaks each failed their test. Upstream's validators accept both payloads. The review found one bug in what was reported, fixed in `e273207`. Nothing ran on a phone and no real report was sent: see `261221-8yq-VERIFICATION.md`.
