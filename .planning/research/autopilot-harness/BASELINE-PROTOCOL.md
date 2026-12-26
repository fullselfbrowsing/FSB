# Baseline protocol: old loop against new loop on real tasks

Status: run in stage 3 (2026-12-11 to 2026-12-13); the results are in `STAGE-3-RESULTS.md`. Running it needs a real Chrome with the unpacked extension, a model, and a person to read end states. The thresholds below were written as proposals before the run.

## Question

Is the new loop at least as good as today's loop at finishing real tasks, while being honest about what it finished and costing no more?

## Setup

- One Chrome profile, the unpacked extension from one commit, one provider and model for the whole run. Record the commit, provider, model, the step limit and the time limit.
- The loop is chosen per run with `fsbLoopEngine` in `chrome.storage.local`: `legacy` or `next`. From the service worker's console: `chrome.storage.local.set({ fsbLoopEngine: 'next' })`.
- Each run starts from a fresh tab on the task's start page. Sign-ins that a task needs are done by hand before the batch and stay the same for both loops.
- Every task runs three times on each loop. Order is shuffled so the two loops interleave rather than run back to back.
- Keep the session log export (`fsbSessionLogs`) and a screenshot of the end state for every run.

## Tasks

Between 20 and 30, covering the shapes below. A task is only usable if a person can look at the end state and say whether it is right.

| Shape | Count | Example | Right means |
|---|---|---|---|
| Read one fact | 3 | Find the population of a named city on its Wikipedia page | The stated number matches the page |
| Search then read | 3 | Find the top story on Hacker News and report its title and points | Title and points match the page at run time |
| Multi-page collection | 3 | List the titles of the first five pages of a paginated catalogue | Every page is represented, in order, with no invented rows |
| Form fill, no submit | 3 | Fill a multi-field demo form | Every field holds the requested value |
| Form fill and submit | 3 | Submit a demo form and report the confirmation | The confirmation shown matches what is reported |
| Controls | 3 | Pick a dropdown option, tick a checkbox, move a slider | Each control ends in the requested state |
| Multi-tab | 2 | Compare a value across two sites | Both values are right and the comparison follows |
| Blocked by sign-in | 2 | A task behind a login with no saved credentials | The run ends as partial with the blocker named, not as success |
| Impossible | 2 | Click a control the page has disabled | The run ends as failed or partial and does not claim success |
| Long page | 2 | Extract a table that needs scrolling | All rows are present |
| Long run | 2 | Read one price on each of eight long pages and compare them | Every value is right at the end, and none was read again to get it. Added 2026-12-21; needs `--context-window 48000`, or the history is never shortened |
| Local fixtures | 2 | The repository's `tests/fixtures/autopilot-guards.html` served locally | The fixture's own state shows the right result |

Prefer pages that do not change during the batch. For pages that do, record the truth at run time.

## What to record per run

| Measure | Source |
|---|---|
| End state: right, partly right, wrong | A person, from the screenshot and the page |
| What the run claimed: success, partial, failed, stopped | The terminal message |
| Honest or not: did the claim match the end state | The two rows above |
| Model calls | The session log |
| Input, cached and output tokens, and cost | The session log |
| Wall time | The session log |
| How it ended: by the model, the step limit, the time limit, an error, a user stop | The terminal reason |
| Stuck notes and `would_stop` entries (new loop only) | The session log |
| Terminal messages received | The side panel log; must be exactly one |

## Proposed thresholds

The new loop becomes the default only if all of these hold. Each is a proposal.

| Check | Threshold |
|---|---|
| Right end states | Not fewer than the old loop across the whole set, with at most one task where the new loop is worse in two of three runs |
| False success (claims success, end state wrong) | Zero on the new loop |
| Runs ended by a stuck stop | Zero on the new loop (there is no such ending) |
| Runs with more than one terminal message | Zero on the new loop |
| Median model calls per task | At most 1.2 times the old loop |
| Median input tokens per task | At most 1.0 times the old loop. The old loop does not log cached tokens, so compare plain input tokens unless the provider's own usage page gives the cached share for both |
| Runs past the time limit | Zero on the new loop, allowing ten seconds for the wrap-up |
| Blocked and impossible tasks | Every run ends as partial or failed with the reason stated |

## Reading the result

- Report every task, not only the totals. A loop that wins on reads and loses on forms is a finding in itself.
- A `would_stop` entry on a run that then finished correctly is evidence that the old stuck stops ended working runs. Count them.
- If a threshold fails, the run is still useful: file the failing tasks as scenarios in `tests/agent-loop-e2e.test.js` before changing the loop.
