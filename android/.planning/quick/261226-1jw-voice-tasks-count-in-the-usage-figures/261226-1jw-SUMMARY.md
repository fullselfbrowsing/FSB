---
quick_id: 261226-1jw
status: incomplete  # no voice task has been counted on a phone yet, and no receipt has met the real server
date: 2026-12-26
---

# Quick Task 261226-1jw: voice tasks count in the usage figures and the reports

## What was wrong

The meter behind the Overview hangs on the socket's frames, and so do the reports. A voice task sends no frame: its
calls go straight to the bridge. So its calls, tokens and cost appeared nowhere, by decision D-14 of Phase 14. The only
place to see what voice cost was OpenRouter's activity page.

## What changed

| What | On the Overview | In the anonymous reports |
|---|---|---|
| A reply of the model, the summary and the report at a limit included | Tokens and price | In the task's total |
| The call that sorts what was heard | Tokens and price | No |
| A sentence written down by the voice model | Its price, and tokens where that model is paid by the token | No |
| An action on the phone | One request, and whether it worked | No |
| A task, however it ended | - | One receipt |

- **The price is what OpenRouter billed**, read from each reply. With a provider's own key at OpenRouter, `cost` is only
  OpenRouter's fee, so what the provider takes is added. No table prices voice, and Price as changes nothing of it.
- **Voice has a bucket of its own** beside the agents' models. The success rate, the graph, the 30 days and Reset work on
  it as on the others. The five-minute beats do not carry it, or the tokens would count twice.
- **The receipt** is the one the extension's autopilot sends, to the same address: a random id, the minute the task
  ended, the client `Autopilot`, the tokens and how many of them the provider had cached. It says "measured" when every
  request named its numbers, and "estimated" when one broke off. No model, no price, no app, not a word.
- **It waits for a terminal.** With none connected the phone sends nothing, so the receipt stays in the app's private
  storage until the next beat, for seven days at the most, which is as long as the server takes it. A beat sends 25, and
  200 can wait. Sent twice, its id keeps it from counting twice.
- **The switch is "Send anonymous usage data".** While it is off no receipt is made, and turning it off or on throws
  away what waits.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,310: none failed, 1 skipped as always |
| The server's own rules on the receipts the app writes (`tests/server-session-tokens.test.js`) | Passed: both forms are taken, and each counts once |
| README check, the website's translation, sitemap and assistant checks | Passed |
| The unsigned release APK, as CI builds it | Builds, 73 MB as before |

**Not run anywhere: a voice task on a phone.** The numbers in the tests are written in OpenRouter's format, not received
from it. The first by-hand check in `DEVICE-GAP.md` compares the Overview with OpenRouter's own list.

## Left as it is

- Voice's token totals look large. The model reads the whole conversation again at every step, and OpenRouter counts it
  each time, what came from the cache included.
- The Overview has no line that says how much of it was voice.
- Failure diagnostics cover connected agents only.
- What voice used before this build is not known to the phone.
