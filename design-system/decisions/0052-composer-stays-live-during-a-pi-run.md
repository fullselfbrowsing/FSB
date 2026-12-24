# 0052. The composer stays live while a pi run works

- Status: Accepted
- Date: 2026-12-16

Since [0054](0054-heads-up-replaces-the-side-panel.md) the composer is the text box in the Heads up bar, and only the pi engine runs. What the record says about messages, the queue and unread text still holds there; `utils/heads-up-controller.js` keeps them.

## Context and problem statement

The side panel locked its composer for the whole of a run: `setRunningState` disabled `#sendBtn` and Enter did nothing, so a correction had to wait until the run ended or was stopped. The pi engine (`extension/ai/agent-loop-pi.js`, chosen by the `fsbLoopEngine` setting) can take a message while it works: it hands the message to the model after the calls in progress, and it can run a follow-up as the next task. The next loop (`extension/ai/agent-loop-next.js`) cannot. `sidepanel.html` and `sidepanel.css` are hash-pinned, so the change has to live in `sidepanel.js` and the locale catalogs.

## Considered options

1. Keep the composer live for a pi run only. Enter sends the text to the running task, and Alt+Enter (Option+Enter on a Mac) queues it as the next task. A hint in the empty composer says so, and a system line confirms each message. The start reply's `steerable` flag says which runs take messages.
2. Add a separate "message the task" control beside Stop.
3. Keep the lock: a message typed during a run waits in the composer.

## Decision outcome

Chosen option: 1. People already type in the composer, so it needs no new control and neither pinned file changes. The next loop keeps the lock because it cannot read a message mid-run.

## Consequences

- During a pi run, `#sendBtn` stays enabled while the composer has text. It stays locked as before for a next-loop run, for a tab another agent owns and while a hand-off holds the composer.
- A message that reaches a run just after it ended is not lost: it becomes a queued follow-up. So does one sent while the run is closing or writing its report, when the model could no longer act on it.
- A message the run took is read before the run ends: a closing call (`complete_task`, `partial_task`, `fail_task`) made before the model has read it is answered "not accepted yet", and the message follows. pi's loop ends a closing turn without reading its queue, so without this hold the message was dropped while the panel said it was sent.
- A message the run took but never read, because the run failed or was closed first, comes back with the terminal message (`unread`). It goes back in the composer, in front of any draft, once its tab is on screen, and it never runs on its own: the task it was written for is over.
- After a Stop the run sends no terminal message of its own, so `background.js` takes its unread messages (`FsbPiLoop.takeUnread`) for the stop's terminal message. The stop reply can set the tab idle before that message arrives, so the side panel still takes them for a run it started (`_keepLateUnreadMessages`). A new chat leaves the old run's messages behind.
- A message sent while the task works can carry text for a password field, and so can an earlier task in the conversation the run carries on. The password guard (`loop-tools.js` dispatch) accepts that text as well as the task's.
- A queued follow-up runs when the task ends, once its own tab is on screen. A draft in the composer is never overwritten: the follow-up goes back in front of it. Stop puts the follow-up back in the composer. Since 2026-12-24, by the owner, only a finished task is followed by it. After a failed, cut-off or partial one it goes back in the box as after a Stop: it was written for the page the task should have left, and "then submit it" must not run on a half-filled form.
- The hint is the composer's `data-placeholder`, with a `data-i18n-attr` key so it follows a language change. Six new `shell_*` keys, in all ten locales.
- The running reply's words replace the text of the existing status line in place (`statusUpdate` with `stream: true`). Nothing is added to the list of completed actions, in the side panel or in the popup, which adopts a running session too.
- `background.js` takes `steerAutomation` only from an extension page: `sender.id` is FSB's own and there is no `sender.tab`.
- No new control, so no new target size. The composer's 36px buttons stay as they are (see the side panel's known issues).
- The pi engine is the only loop since [0054](0054-heads-up-replaces-the-side-panel.md), so every run takes messages, and the setting and the start reply's `steerable` are gone.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · `sidepanel.js` `_composerTakesMessages`, `_sendWhileRunning`, `_runQueuedFollowUp`, `_returnQueuedFollowUp`, `_keepUnreadMessages`, `_returnUnreadMessages`, `_keepLateUnreadMessages`, `_setComposerHint`, the `statusUpdate` case · `popup.js` the `statusUpdate` case · [`background.js`](../../extension/background.js) `case 'steerAutomation'` and `handleStopAutomation` · [`agent-loop-pi.js`](../../extension/ai/agent-loop-pi.js) `steer`, `takeUnread`, `beforeCall`, `stream` · [`loop-tools.js`](../../extension/ai/loop-tools.js) `dispatch` · [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js) · [the plan](../../.planning/research/autopilot-harness/PLAN-PI-ENGINE.md)
