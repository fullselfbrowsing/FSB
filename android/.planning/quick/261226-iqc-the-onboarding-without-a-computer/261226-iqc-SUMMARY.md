---
quick_id: 261226-iqc
status: incomplete  # not run on a phone or an emulator
date: 2026-12-26
---

# Quick Task 261226-iqc: the onboarding without a computer, and the trial without an amount

## What changed

| Step | With a computer | Without one |
|---|---|---|
| Welcome, Access | As before | The same |
| Pair | Scan the code | "No computer? Talk to FSB" |
| Fourth | Allow | Voice: what it runs on, where the words go, how to stop it, "Turn on voice" |
| Done | Connection, Computer, Access, Paired until | Voice, Runs on, Access, Computer |

- **The button is the switch of Agent and safety.** It asks for the microphone first, and voice stays off when that is
  refused. It says "Continue" only once voice is on, and the step never moves on by itself.
- **With an OpenRouter account connected** the step names OpenRouter, and FSB's server is asked nothing. Without one it is
  asked how the trial stands while the step shows, as the trial's page in Settings asks it. A trial that cannot be used
  says why.
- **FSB switched off meanwhile** leads back to Access, as it does from Allow.
- **The trial names no amount of money.** Settings says "93% left", that usage is limited and that the trial expires within
  the server's number of days.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,352 run, none failed, 1 skipped |
| The unsigned release APK, as CI builds it | Builds |
| `check-readme.mjs`, `spike/check.mjs` | Passed |

**Not seen drawn.** The app was not run on a phone or an emulator. The by-hand checks are in `DEVICE-GAP.md`.
