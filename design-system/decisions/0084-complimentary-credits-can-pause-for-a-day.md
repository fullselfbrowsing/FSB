# 0084. Complimentary Credits can pause for a day

- Status: Accepted
- Date: 2026-12-29

It changes two parts of [0071](0071-a-free-trial-is-the-default-provider.md): when all trials pause, and how many new ones can start in a day.

## Context and problem statement

[0071](0071-a-free-trial-is-the-default-provider.md) gave all trials together one ceiling, for the month. A burst could use it up in a day and leave every trial paused for weeks. The only stop on new trials was a few a day for each network, and somebody with many addresses has many networks. The copy said "until next month", which a shorter pause would make untrue.

## Considered options

1. A ceiling for the day beside the month's, a number of new trials a day for all networks together, and a share of that number for one large IPv6 network.
2. The same without the share.
3. Counting every limit by the large IPv6 network.
4. A sign-in.

## Decision outcome

Chosen option: 1. With option 2, one customer could start every new trial of the day: networks are counted by IPv6 /56, and a customer is often given a whole /48, which holds 256 of them. In a test against a stand-in for the model, 500 calls of a few tokens each used up the day, and a new install elsewhere was refused until midnight. Option 3 would make a phone carrier's customers share a few places, since many of them are in one /48. Option 4 puts a step in front of the first task, which 0071 decided against.

## Consequences

- **Trials pause until the next day or the next month (UTC),** whichever ceiling was reached. The server's settings say how much; the day's starts at 10 US dollars.
- **The copy names a date with its time, or no time at all.** API Configuration says until when, from the time the server gives. A pause ends at midnight UTC, which in the Americas is still the day before, so a date alone would often name today. Heads up, a task's own message and the Android app say that the credits are paused at the moment. No line in the apps says "until next month"; the server's own refusal does, when it is the month's ceiling that was reached. Changed in part by [0086](0086-complimentary-credits-have-no-time-limit.md): a pause is called temporary, and no line names its end.
- **A day has a number of new trials** for all networks together, 500 at the start, and one IPv6 /48 may start a tenth of them. The few a day for one network stay as they were. Trials that have begun go on when the day is full.
- **A full day has one line of copy,** "on this network today", whichever limit was met. The refusals are a closed list that released versions know, and a new one would read there as credits that are not available. When the whole day is full the line is wrong about the network and right about tomorrow.
- **The key at OpenRouter gets a limit that resets daily,** high enough for the day's ceiling of the trials and that of the website's assistant together. When it is reached first, tasks are refused as paused while the status still calls the trial active.
- **Known limits.** The share is counted in memory, so a restart gives a network its share again; the day's number is stored. Somebody with ten /48 networks, or with fewer than two hundred IPv4 addresses, can still use a day up. The day's spending is counted while the server runs, and after a restart it starts from what the trials begun that day have used.

## Evidence

[Heads up](../surfaces/heads-up.md) · [Control panel](../surfaces/control-panel.md) · [`routes/trial.js`](../../showcase/server/src/routes/trial.js) `pauseOf`, `createNewcomers`, `NEWCOMER_SHARE` · [`trial/config.js`](../../showcase/server/src/trial/config.js) `DEFAULTS` · [`trial/ledger.js`](../../showcase/server/src/trial/ledger.js) `peekTrialId`, `holdForCall` · [`heads-up.js`](../../extension/ui/heads-up.js) `TRIAL_LINES` · [`loop-provider.js`](../../extension/ai/loop-provider.js) `trialOver` · [trial-gateway-router.test.js](../../tests/trial-gateway-router.test.js)
