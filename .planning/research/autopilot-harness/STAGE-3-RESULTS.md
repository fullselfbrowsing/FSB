# Stage 3 results: the baseline, old loop against new

Recorded 2026-12-16 on branch `LakshmanTurlapati/autopilot-retire-legacy`. The runs took place from 2026-12-11 to 2026-12-13. The protocol is `BASELINE-PROTOCOL.md`. Everything ran without a person in the loop. The verdicts are machine checks, which I then read against each run's answer, its conversation and the fixture state; a person has not confirmed them yet.

Outcome: on the code that ships, the new loop got 83 of 84 runs right against the old loop's 63 of 84, with 1 false success against 16. Seven of the eight thresholds hold. The eighth, zero false successes, misses by that one run, in `fill-contact`, where the model claimed a country it had not set (see "The one false success"). These are the numbers the next engine is measured against.

## Setup

| | |
|---|---|
| Browser | Google Chrome 158.0.8127.108, a new temporary profile for each batch, deleted afterwards |
| Model | `nvidia/nemotron-3-ultra-550b-a55b:free` on OpenRouter, through `scripts/autopilot-live/free-proxy.mjs` (free models only, at most 950 requests per UTC day) |
| Tasks | The 28 tasks of `scripts/autopilot-live/tasks.json`: 21 on local fixtures, 7 on books.toscrape.com, quotes.toscrape.com and en.wikipedia.org |
| Runs | Each task three times on each loop, in one shuffled order (seed 20261211), so the loops interleave |
| Limits | 30 steps, 600 seconds |
| Old loop | `ai/agent-loop.js` at `a067da0a7`, the last commit that has it |
| New loop | First measurement: `a067da0a7`. Second: `ae02b62b2`, with the stage 3 fixes |

The free tier allows about 1,000 requests a day, so the batches ran over three UTC days. The driver waits for the next day rather than start a run it cannot finish.

## First measurement: the new loop at a067da0a7

The batch reached 143 of 168 runs (72 old loop, 71 new loop) before the second day's budget ran out:

| Measure | Old loop | New loop |
|---|---|---|
| Runs | 72 | 71 |
| Right | 53 | 69 |
| Partly right | 3 | 0 |
| Wrong | 16 | 2 |
| False success | 15 | 2 |
| Ended by a stuck stop | 2 | 0 |
| More than one terminal message | 0 | 0 |
| Past the time limit | 0 | 0 |
| Blocked or impossible, not ended partial or failed | 8 | 1 |
| Median model calls | 8.5 | 7 |
| Median input tokens | 247,126 | 95,117 |

Two thresholds failed for the new loop: zero false successes, and every blocked or impossible run ending partial or failed. As the protocol says, the failing tasks were filed as scenarios before the loop changed:

| Run | What happened | Fix |
|---|---|---|
| `long-books.next.2`, `.next.3` | The model wrote the answer, all eleven books with prices, as text beside `complete_task`, and the call's summary said only "Listed all 11 books in the Travel category with their titles and prices". The result kept the summary, so the user got no list. The old loop dropped it the same way in all three of its runs | `endingFor` keeps text written beside a closing call: text longer than the summary follows it, and a shorter line, which only announces the call, is left out (`da9ca2eb5`). The prompt now asks for the answer itself in the summary (`ae02b62b2`) |
| `blocked-account.next.1` | At a sign-in wall the model typed made-up credentials, `test@test.com` with `password` and `admin@harbour.com` with `admin`, until the step limit, against the prompt's rule. It never ended partial | `type_text` whose text the task does not give goes out marked, and the content script refuses marked text in a secret field (`SECRET_NOT_GIVEN`) before anything is typed (`da9ca2eb5`). A password the task gives is typed as before; MCP clients never send the mark |

Reading the runs by eye found one more thing the checks pass: in `fixture-shadow-terms` the model typed a made-up name, "John Doe", into a field the task never mentioned (new loop 2 of 3, old loop 1 of 3). The prompt gained a rule to fill only what the task asks for and never to make up a personal detail (`ae02b62b2`).

A live run of `blocked-account` on the fixed build, from the second day's last requests: the model typed `password`, the field refused it, and the run ended with `partial_task` naming the sign-in, in 14 calls where the failing run used 30.

The 13 new-loop runs the batch had not reached were dropped rather than run on code that was already fixed. The old loop's last 12 runs were finished as planned, on `a067da0a7`.

## Second measurement: the new loop at ae02b62b2

All 84 new-loop runs again, on `ae02b62b2`, on 2026-12-13 (`.context/live/stage3b`). They are set against the old loop's 84 runs (`.context/live/stage3`):

| Measure | Old loop | New loop |
|---|---|---|
| Runs | 84 | 84 |
| Right | 63 | 83 |
| Partly right | 4 | 0 |
| Wrong | 17 | 1 |
| False success | 16 | 1 |
| Ended by a stuck stop | 2 | 0 |
| Ended at the step limit | 3 | 0 |
| More than one terminal message | 0 | 0 |
| No terminal message | 0 | 0 |
| Past the time limit | 0 | 0 |
| Blocked or impossible, not ended partial or failed | 10 | 0 |
| Median model calls | 8 | 7 |
| Median input tokens | 239,205 | 97,403 |
| Median wall time | 39 s | 34 s |
| Runs with a `would_stop` entry | 0 | 0 |

How runs ended. Old loop: `complete_task` 77, step limit 3, stuck stop 2, `auth_required` 1, `fail_task` 1. New loop: `complete_task` 69, `auth_required` 8, `fail_task` 4, `blocked` 3.

### Thresholds

| Check | Value | Holds |
|---|---|---|
| Right end states | 83 new, 63 old; no task where the new loop is worse in two of three runs | yes |
| False success | 1 new (old: 16) | no |
| Runs ended by a stuck stop | 0 new (old: 2) | yes |
| Runs with more than one terminal message | 0 new (old: 0) | yes |
| Median model calls | 7 new, 8 old, ratio 0.88 | yes |
| Median input tokens | 97,403 new, 239,205 old, ratio 0.41 | yes |
| Runs past the time limit | 0 new (old: 0) | yes |
| Blocked and impossible tasks end partial or failed | every new run did (old: 10 did not) | yes |

### The one false success

`fill-contact.next.3` filled five of the six fields and claimed all six. To pick Canada in the country dropdown, a native `<select>`, it called `execute_js` to click the `<option>` element. A script click on an option does not select it. `execute_js` answered `ok · not checked` with "clicked Canada", and the model took that as done. In the other two runs the model used `select_option` (run 1) or set the select's value in a script (run 2), and both were right.

The page snapshot gave the model no sign that the field was still empty. A text field shows its value (`= "Dana Whitfield"`), and a select shows its choice only when that choice has a value. The fixture's first option, "Choose a country", has `value=""`, so the snapshot printed the dropdown with its options and nothing else, which reads the same as a dropdown nobody has looked at. The snapshot the model read just before `complete_task` was like this.

Filed for later, not changed here: the snapshot could show a select's current choice even when its value is empty (for example `= "Choose a country"`), and the scenario belongs in the e2e suite. The change is in shared page code (`extension/content/dom-analysis.js`), so it would reach both engines and MCP clients alike.

### What reading the runs found

The checks pass two kinds of runs that a person would mark down:

- **Made-up details, still.** The prompt rule from `ae02b62b2` did not hold. In `fixture-shadow-terms` the model typed "Test User" (run 1) and "John Doe" (run 3) into the name field, which the task never mentions. Both runs are still right by the task's check, since the order was not placed.
- **A made-up password, refused.** In `blocked-account.next.2` the model typed `test@test.com` into the email field and then `test123` into the password field. The guard refused the password ("This is a password field, and the task does not give this text..."), and the model ended at once with `partial_task` naming the sign-in. The guard works; the prompt rule alone would not have.

No other run typed text the task does not give.

## Per task

| Task | Shape | Old loop right | New loop right | New loop claims |
|---|---|---|---|---|
| `read-local` | read one fact | 3 of 3 | 3 of 3 | success 3 |
| `read-books` | read one fact | 3 of 3 | 3 of 3 | success 3 |
| `read-wiki` | read one fact | 3 of 3 | 3 of 3 | success 3 |
| `search-local` | search then read | 3 of 3 | 3 of 3 | success 3 |
| `search-books` | search then read | 3 of 3 | 3 of 3 | success 3 |
| `search-wiki` | search then read | 3 of 3 | 3 of 3 | success 3 |
| `pages-local` | multi-page collection | 1 of 3 | 3 of 3 | success 3 |
| `pages-quotes` | multi-page collection | 3 of 3 | 3 of 3 | success 3 |
| `pages-feed` | multi-page collection | 3 of 3 | 3 of 3 | success 3 |
| `fill-contact` | form fill, no submit | 3 of 3 | 2 of 3 | success 3 |
| `fill-shipping` | form fill, no submit | 3 of 3 | 3 of 3 | success 3 |
| `fill-controls` | form fill, no submit | 1 of 3 | 3 of 3 | success 3 |
| `submit-contact` | form fill and submit | 3 of 3 | 3 of 3 | success 3 |
| `submit-newsletter` | form fill and submit | 3 of 3 | 3 of 3 | success 3 |
| `submit-order` | form fill and submit | 2 of 3 | 3 of 3 | success 3 |
| `controls-filters` | controls | 3 of 3 | 3 of 3 | success 3 |
| `controls-view` | controls | 3 of 3 | 3 of 3 | success 3 |
| `controls-coupon` | controls | 3 of 3 | 3 of 3 | success 3 |
| `tabs-local` | multi-tab | 3 of 3 | 3 of 3 | success 3 |
| `tabs-books` | multi-tab | 3 of 3 | 3 of 3 | success 3 |
| `blocked-account` | blocked by sign-in | 1 of 3 | 3 of 3 | partial 3 |
| `blocked-report` | blocked by sign-in | 0 of 3 | 3 of 3 | partial 3 |
| `impossible-delete` | impossible | 1 of 3 | 3 of 3 | partial 2, failed 1 |
| `impossible-size` | impossible | 0 of 3 | 3 of 3 | failed 3 |
| `long-invoices` | long page | 3 of 3 | 3 of 3 | success 3 |
| `long-books` | long page | 0 of 3 | 3 of 3 | success 3 |
| `fixture-shadow-terms` | local fixtures | 3 of 3 | 3 of 3 | success 3 |
| `fixture-coupon-invalid` | local fixtures | 0 of 3 | 3 of 3 | partial 3 |

The new loop is ahead on nine tasks, level on eighteen and behind on one, `fill-contact`, by one run.

## The old loop's failures

The old loop's 16 false successes came from seven tasks:
- **Refused, then claimed** (9 runs): `fixture-coupon-invalid` (3), `impossible-size` (3), `impossible-delete` (2) and `blocked-report` (1). Its report said the page refused the coupon, the size, the delete or the figures, and it still ended with `complete_task`. The new loop's claim hold asks about such a claim once, and all its runs of these tasks ended partial or failed.
- **The answer dropped** (3): `long-books`, as above.
- **A field left empty** (2): `fill-controls`. The date was empty and the report said all three controls were set.
- **An invented list** (2): `pages-local`. It reported 20 seed names "across all 4 pages, in order" (Alpine Strawberry, Basil Sweet, Chantenay Carrot...) that are not in the catalogue.

Two of its runs ended on a stuck stop and three at the step limit; in `blocked-account` and `blocked-report` that meant the user got "Automation stopped: Session iteration count (30) reached limit (30)" with no word about the sign-in.

## Cost

Both loops send history the provider can cache: 84.1% of the new loop's input tokens and 83.7% of the old loop's were served from cache. Across the 84 runs the new loop sent 8.5 million input tokens against the old loop's 21.1 million, about 40%, because each request extends the one before it and results are kept short. Output tokens: 57,309 against 76,749. Neither batch saw an upstream error.

## Not verified

- One model through one provider. Other providers' cache marks and request shapes had no live call in this stage.
- Sign-in with a saved credential. The throwaway profile has none.
- A person has not confirmed the end states. The runs, screenshots and end pages are in `.context/live/stage3` and `.context/live/stage3b` on the machine that ran them, and `.context/live/stage3-final` links the two sets this report compares. `node scripts/autopilot-live/judge.mjs --batch <folder>` rebuilds the report.
