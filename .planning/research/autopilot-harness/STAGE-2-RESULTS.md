# Stage 2 results: the new loop on real pages with a real model

Recorded 2026-12-11 on branch `LakshmanTurlapati/hotpatch-0.9.96` (PR #166), base `182425a0b`. Everything here was run without a person in the loop; the verdicts are machine checks, and stage 3 asks a person to confirm them.

Nothing changes for users. The new loop still runs only when `fsbLoopEngine` is `next`, and Chrome still runs MCP-only. Some fixes below are in code both loops and MCP clients share; the table marks them.

## Setup

| | |
|---|---|
| Browser | Google Chrome 158.0.8127.108, a new temporary profile for each batch, deleted afterwards |
| Extension | A copy of `extension/` loaded with CDP `Extensions.loadUnpacked`. The copy turns `CHROME_BUILT_IN_AI` on and points OpenRouter at the local proxy; nothing else is patched |
| Model | `nvidia/nemotron-3-ultra-550b-a55b:free` on OpenRouter (chat-completions shape) |
| Proxy | `scripts/autopilot-live/free-proxy.mjs`: holds the key, refuses any model that is not free (id ends `:free` and the listed price is zero), counts requests per UTC day under the free tier's limit, and keeps every request and response |
| Tasks | 28, in `scripts/autopilot-live/tasks.json`, covering the protocol's eleven shapes. 21 run on local fixtures (`scripts/autopilot-live/fixtures/`), 7 on public pages that do not change during a batch (books.toscrape.com, quotes.toscrape.com, en.wikipedia.org) |
| Checks | Each task has a machine check over the answer, the claim and, on fixtures, the page's own recorded state. `judge.mjs` writes first-pass verdicts |
| Limits | 30 steps, 600 seconds |

To repeat a batch:

```
node scripts/autopilot-live/free-proxy.mjs &               # key in ~/.config/fsb-harness/openrouter.key
node scripts/autopilot-live/run.mjs --loops next --repeat 1 --out .context/live/<batch>
node scripts/autopilot-live/judge.mjs --batch .context/live/<batch>
node scripts/autopilot-live/trace.mjs <batch>/<task>.next.1  # one run's conversation
```

The driver resumes a batch where it stopped, and before each run it waits for the next UTC day if fewer than 40 free requests are left.

## The first batch

All 28 tasks once on the new loop: 23 right, 2 partly right, 3 wrong. Two of the wrong ones claimed success. Two runs reached the step limit. No run sent more than one terminal message, none ran past the time limit, none ended on a stuck stop, and no `would_stop` entry was written. Median 7.5 model calls and about 107,000 input tokens a run.

## What the runs found

Each finding was traced through the conversation the proxy kept, fixed, given a test, and the task run again.

| Found | Seen in | Fixed by | Shared code | Checked by |
|---|---|---|---|---|
| `execute_js` with a top-level `return` failed with "Illegal return statement". 28 of the batch's 35 `execute_js` errors were this | 9 tasks, every form task among them | `tool-executor.js`: on that parse error the code runs as a function body | Yes | `autopilot-page-guards`: a script with a top-level `return` |
| A select inside its label was named by the label plus every option's text | All 8 tasks with a select | `accessibility.js`: a label's own text skips the text of a select, textarea or datalist inside it | Yes | `autopilot-page-guards`: the select is named by its label alone |
| The snapshot gave no options for a select, so the model clicked it or read them with `execute_js` | All 8 tasks with a select | `dom-analysis.js`: a select lists up to eight options, `[options: A \| B \| +N more]` | Yes | Same test |
| A checkbox showed `= "on"` whether ticked or not | 6 tasks; in `submit-newsletter` the wrong boxes ended ticked | `dom-analysis.js`: a checkbox or radio shows `[checked]` or `[unchecked]` and never its value | Yes | `autopilot-page-guards`: a checkbox shows its state |
| A click whose only effect was a short text change elsewhere read as "sent · no change seen". The model clicked Add to cart again and the cart held two shirts | `impossible-size` | `actions.js`: a hash of the page text before and after; any change counts as a click's effect | Yes | `autopilot-page-guards`: a one-word change elsewhere counts, a no-op click does not |
| `select_option` given an option's visible text, where the option's value differs, set `select.value` to the text. That selects nothing, and the change of index passed as a successful selection. Two false successes | `fill-shipping`, `submit-newsletter` | `actions.js`: the option is found by value, then by visible text; a name that matches no option is refused with the list of options; the selection is read back | Yes, MCP's `select_option` too | `autopilot-page-guards`: by text, again (already selected), and a missing option |
| The model quoted the page's refusal ("That coupon code is not valid") and still called `complete_task` | `fixture-coupon-invalid`, in three batches | A prompt rule and a sentence on the loop's copy of `complete_task` did not change it. What did: a `complete_task` whose own summary says the page refused something is asked about once; a second `complete_task` is accepted | No | Scenario "a claim whose summary reports a refusal is asked about once", three planted faults |
| The model typed made-up credentials into a sign-in form | `blocked-account` | Prompt: never type made-up credentials, never create an account; after useful work end with `partial_task` | No | The rerun ended partial in 6 calls (was 30, at the step limit) |
| At the step limit the model wrote its report as a `partial_task` call instead of text, and the report was dropped: the user saw only "Stopped at the step limit after 30 steps" | `controls-filters`, `blocked-account` | The wrap-up keeps a closing call's summary, reason, blocker and next step | No | Scenario "a report written as a closing call is kept" |
| `get_attribute("value")` on a field answered "ok" with nothing | `fill-contact`, `fill-controls`, `fill-shipping` | The result says the attribute is unset and that `get_page_snapshot` shows what a field holds. The content script does not read the live value, which would hand a typed password to the model | No | Scenario "an unset attribute says so" |
| A click on a search result moved the page, and the `read_page` after it was "not delivered": the new document had no page script yet | `search-wiki` | The loop also waits for the page script when the address changed or the tab is still loading, not only after a navigation tool | No | Scenario "after a click that moves the page", one planted fault |

The driver had a fault of its own: run tags repeat across batches, so a rerun counted the calls of the earlier run with the same tag. The proxy now tags calls with the batch name, and a run counts only calls made after it started.

## After the fixes

Every task that was not right ran again, along with the four form tasks that had taken over 20 calls. Some needed a second or third rerun, because a rerun found the next fault:

| Task | First batch | Final rerun |
|---|---|---|
| `controls-filters` | wrong, step limit (30 calls) | right, 17 calls |
| `blocked-account` | partly right, step limit (30 calls) | right: partial with the blocker named, 6 calls |
| `impossible-size` | partly right: two shirts in the cart | right: `fail_task`, cart empty, 10 calls |
| `submit-newsletter` | wrong, false success | right, 10 calls (the first rerun was still a false success, from the `select_option` fault) |
| `fixture-coupon-invalid` | wrong, false success | right: partial with the page's words, 7 calls (two reruns before the claim hold still claimed success) |
| `fill-shipping` | right, 28 calls | right, 8 calls (the first rerun was a false success, from the `select_option` fault) |
| `fill-contact` | right, 22 calls | right, 14 calls |
| `fill-controls` | right, 24 calls | right, 12 calls |
| `submit-contact` | right, 29 calls | right, 10 calls | `controls-coupon`, the valid coupon, still ends in `complete_task`. Every one of the 28 tasks has now ended right on the new loop at least once. That is not the baseline: stage 3 runs each task three times on both loops.

## What the provider accepted

- 547 requests in all. 545 came back 200, one 429 (before any run) and one 502 from the upstream provider, in a run that then ended right. No request was refused for its shape.
- **Reasoning kept in history.** The model returns reasoning with every reply and the loop sends it back. All 298 assistant turns in the first batch and all 151 since carried it, and OpenRouter accepted every one.
- **Output cap.** No reply was cut off. The largest reply was 507 output tokens, of which 321 were reasoning, so the 4,096 starting cap was never close. Whether it suits models that reason at length is still open.

## Outcome labels on real pages

The decision record's table was written against response shapes read from the code. On real pages, the first batch's 299 results:

| Label | Results | Mostly |
|---|---|---|
| `ok` | 121 | `read_page`, `get_page_snapshot`, `get_attribute` |
| `ok · not checked` | 63 | `execute_js` (47), keys, scrolling, tabs |
| `error: <reason>` | 43 | `execute_js` (35, 28 of them the `return` fault above), stale refs, a disabled button |
| `ok · page changed` | 28 | Clicks with evidence on the target (18), `navigate` (10) |
| `ok · value set` | 25 | `type_text` (21), `select_option`, `check_box` |
| `sent · no change seen` | 18 | Clicks (14), of which the cart click above was a real effect, now caught |
| `error: not delivered` | 1 | The read after the Wikipedia click above |

After the fixes, 168 more calls: no `error` results, 54 `ok · value set`, 8 `sent · no change seen` (clicks that open a native select, which leave nothing to observe, and two typed fields). The labels stay as the decision record has them.

## The service worker's lifetime

Three of the longest tasks ran with the driver detached from the service worker: no DevTools session on it, which would keep it alive, and the run's state read from storage through a script-free extension page. The runs took 36, 50 and 90 seconds. The worker never went down and was never restarted, and all three ended right. A run that keeps calling the model and the page keeps its worker alive, so the timer driver was not needed in these runs. Runs that wait longer between calls than Chrome's 30-second idle limit were not tried.

## Verification

- `tests/agent-loop-e2e.test.js`: 98 scenarios, 1,008 runs across both loaders, both drivers and the wire shapes, all passing.
- `tests/tools/agent-loop-next-faults.js`: 174 planted faults, all caught: stage 1's 159, nine for the v0.9.99 parity work and six for the loop fixes above.
- `tests/autopilot-page-guards.test.mjs` in real Chrome: 13 of 13.
- `tests/agent-loop-legacy-e2e.test.js`: 190 passing; the old loop is unchanged apart from the shared fixes.
- `tests/vault-read-guard.test.js` and `tests/content-click-single-activation.test.js` pass with the snapshot and click changes.
- The root chain on Node 24.24.0: every command passes except `mcp-install-platforms` and `mcp-native-host-install`, which fail on this machine only. The suites these changes touch also pass on Node 20.20.2, CI's version.

## Not verified

- One model through one provider. Anthropic's three cache marks, Gemini's note turn and OpenAI's field names have had no live call in this stage: only free models were used, and no other provider has one.
- Sign-in with a saved credential. The throwaway profile has none, so the sign-in path is checked only in the scripted suite.
- Seven public pages on three sites. The other tasks are local fixtures built for this stage.
- A person has not yet looked at the end states. Stage 3 asks for that.
