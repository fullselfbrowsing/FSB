# 0086. Complimentary Credits have no time limit

- Status: Accepted
- Date: 2026-12-30

It changes a part of [0071](0071-a-free-trial-is-the-default-provider.md), how a trial ends, and one of [0084](0084-complimentary-credits-can-pause-for-a-day.md), what is said of a pause.

## Context and problem statement

[0071](0071-a-free-trial-is-the-default-provider.md) ended a trial after an amount of use or 30 days, whichever came first, so the apps said how many days were left and until when. [0084](0084-complimentary-credits-can-pause-for-a-day.md) had API Configuration say until when a pause lasts, with a time. Both are dates to read and to plan by, for something that is meant to need no thought. And the line about a pause took the place of what is left, so somebody with most of their credits could not see them.

The owner decided (2026-12-30): everyone gets one quota, and when it is used up, that is the end. While something is left, a pause is called temporary, without a date or a time.

## Considered options

1. No time limit, and a pause that names no time.
2. No time limit, and the date and time of a pause as before.
3. A longer time limit.

## Decision outcome

Chosen option: 1, by the owner. Option 2 keeps a date that is often wrong: the ceilings start again at midnight UTC and can be reached again within hours. Option 3 keeps the days in every text and still takes away what somebody has left.

## Consequences

- **Only use ends a trial.** The state and the reason "expired" are gone from the contract, the server and both apps, and with them the server's setting `TRIAL_DAYS`. The amount for each trial, the ceilings for the day and the month and the limits on new trials stay.
- **What is left is the whole line.** API Configuration, the mic's line and the Android app say how many percent are left, and nothing about days or about a trial that has not begun. On the Android page the bar has no line under it while there is nothing more to say.
- **A pause keeps what is left in view** and says "temporarily paused", then how to go on now. The same words are in Heads up, in a task's message, in the server's refusal and on the phone, whose row in Settings says "Temporarily paused" where it said "Not available". The clients still get the time a pause ends (`pausedUntil`, `resetsAt`) and use it to know when to ask again.
- **The terms say what comes after:** once the credits are used up, a key of one's own, or on the phone an OpenRouter account.
- **Released versions keep working.** Extension 1.1.0 refuses a status without a number of days, and then never learns what is left. The server keeps sending 30 days, with no end date, so nothing expires there or in Android 0.1.0. Until they are updated both still name the 30 days and say that the credits start with their first use, beside the right percentage.
- **A last day that an older version stored counts for nothing,** and neither does a trial it stored as expired.
- **Known limits.** A trial's row on the server is still deleted 400 days after its first call, as the privacy page says, so a trial that was used up can start again after that. A reinstall does the same at once, so the promise about the data was worth more. Credits that would have expired unused are now used some day, within the same ceilings, so pauses can come more often.

## Evidence

[Control panel](../surfaces/control-panel.md) · [Heads up](../surfaces/heads-up.md) · [Onboarding](../surfaces/onboarding.md) · [`trial/contract.js`](../../showcase/server/src/trial/contract.js) `STATES`, `STATUS_KEYS` · [`routes/trial.js`](../../showcase/server/src/routes/trial.js) `standing`, `RELEASED_DAYS`, `SENTENCES` · [`fsb-trial.js`](../../extension/utils/fsb-trial.js) `view` · [`options.js`](../../extension/ui/options.js) `fsbTrialLine`, `renderSttQuota` · [`heads-up.js`](../../extension/ui/heads-up.js) `TRIAL_LINES` · [`loop-provider.js`](../../extension/ai/loop-provider.js) · [`FsbTrial.kt`](../../android/app/src/main/java/com/fullselfbrowsing/phone/autopilot/FsbTrial.kt) `view` · [`TrialPage.kt`](../../android/app/src/main/java/com/fullselfbrowsing/phone/shell/TrialPage.kt) · [fsb-trial.test.js](../../tests/fsb-trial.test.js) · [fsb-trial-panel.test.js](../../tests/fsb-trial-panel.test.js) · [trial-gateway-router.test.js](../../tests/trial-gateway-router.test.js) · [`FsbTrialTest.kt`](../../android/app/src/test/java/com/fullselfbrowsing/phone/autopilot/FsbTrialTest.kt)
