# 0071. A free trial is the default provider

- Status: Accepted
- Date: 2026-12-26

Supersedes 0053. The free hour of transcription a month that record describes never shipped; the trial takes its place.

## Context and problem statement

A new install could not start a task. The default provider was xAI with no key, so the first thing Heads up said was that FSB needs an API key, and most people who try an extension do not have one. [0053](0053-fsb-hosted-voice-transcription.md) had already put one OpenRouter key on FSB's server for the mic alone, with a meter of its own, but only on this branch.

The owner asked for a trial that works out of the box: tasks on Nemotron 3.5 Lightning and voice on Whisper large v3 turbo, for 30 days or 1 US dollar of use, whichever comes first, described clearly where the keys are set. On 2026-12-26, with both models tried on a real key, the owner chose DeepSeek V4.1 Flash for the tasks instead.

## Considered options

1. One trial for tasks and voice on FSB's server, as the default provider of every install without a key, with one meter.
2. A trial for tasks beside the free hour of transcription, each with its own meter.
3. A trial that a person has to pick, with the old default kept.
4. A card that asks for consent before the first task on the trial.

## Decision outcome

Chosen option: 1, by the owner (2026-12-25). One meter is one thing to explain and one thing to show. Option 2 keeps two allowances that end at different times. Option 3 leaves a new install where it was, with a first task that cannot start. Option 4 puts a step in front of the first task; the owner chose to describe the trial in API Configuration, in onboarding and on the privacy page instead.

## Consequences

- **A provider like the others.** The trial is the provider `fsb` ([`fsb-trial.js`](../../extension/utils/fsb-trial.js)). Its endpoint on FSB's server has the shape of OpenRouter's and serves two models, DeepSeek V4.1 Flash for tasks and Whisper large v3 turbo for the mic, so the engine reaches it as it reaches a key's provider. Where a key would go it sends a random trial ID (`fsbTrialId`), made in the browser. The server keeps a hash of it and how much the trial has used.
- **The terms are the server's.** One trial is an amount of use or a number of days from its first call, whichever comes first, and all trials together stop at a monthly ceiling until the next month (UTC). The server's settings say how much; they start at 1 US dollar, 30 days and 100 US dollars. A network starts a few new trials a day. The extension shows the figures of the server's status reply, and those of the contract until it has one. No copy names a figure.
- **Who gets it.** A new install, and once per install an existing one with no key, no local model and no coding agent (`applyFsbTrialDefault` in `background.js`). A saved key keeps its provider, and the trial can be picked from the list at any time.
- **API Configuration says what it is.** FSB free trial is the first provider. While it is picked there is no key field, and a block says what the trial runs on, how long it lasts, what is left with a meter, and where a task's content goes, with a link to the privacy page ([control panel](../surfaces/control-panel.md)).
- **No card before the first task.** When the trial is used up or past its last day, Heads up says so before a task starts, with Open settings. A pause for the month, a network's full day and a server that is off are said by the task that met them, in the same card ([Heads up](../surfaces/heads-up.md)).
- **The mic runs on it too.** The trial is the mic's third engine after the user's OpenRouter and OpenAI keys, heard sentence by sentence like them, in Chrome and in Safari. Voice mode runs on it where no OpenRouter key can. The clip recorder, the free minutes and their notices are gone.
- **Onboarding lists it first.** The provider step opens on the trial with its terms and the way of the data, and its route has no key step ([onboarding](../surfaces/onboarding.md)).
- **What reaches FSB's server.** On the trial, the instructions, the page content a task needs and the audio of the mic pass through FSB's server to OpenRouter. The server stores and logs none of it: no prompt, no page, no audio, no transcript, no trial ID and no IP address. With a key of the user's own, nothing of this reaches FSB's server.
- **Only providers that keep nothing.** Many companies run DeepSeek V4.1 Flash, at prices that differ more than tenfold. The server asks OpenRouter only for those that keep nothing and train on nothing, for tasks and for the mic, and for tasks only for those that charge at most $1 per million tokens, input and output price together. OpenRouter takes the two apart, so the ceilings are $0.20 and $0.80.
- **Voice mode on a key of the user's own keeps its lock** on Nemotron 3.5 Lightning ([0058](0058-voice-mode-keeps-listening.md)). On the trial it uses the trial's model.
- **The website's assistant runs on it too**, by the owner (2026-12-26). Asked the same 17 questions five times each, DeepSeek V4.1 Flash answered 80 of 85 as the test expects and Nemotron 3.5 Lightning 67. [0067](0067-the-website-answers-questions.md) gave the assistant a model and a key of its own; it now takes the trial's, so one model and one key serve everything FSB pays for except Jev. Its switch, its limits and its own ceiling stay, so visitors to the website cannot use up the trials' month. It asks for the same kind of provider ([`concierge/config.js`](../../showcase/server/src/concierge/config.js)).
- **The Android app has it too**, by the owner (2026-12-26). Without an OpenRouter key, voice on the phone runs on the trial, with the same two models, limits and monthly ceiling, and an ID of its own, so a phone and a browser each have a trial. Settings has a row for it above OpenRouter, with a page that says what the trial is and what is left. Voice stays off until it is turned on, with a line under the switch that names the way through FSB's server. A connected account is never replaced by the trial, and after it is gone voice is off until it is turned on again. A phone on mobile data can share its address with strangers, so the few new trials a network may start in a day can be used up by them; the owner kept that number ([`FsbTrial.kt`](../../android/app/src/main/java/com/fullselfbrowsing/phone/autopilot/FsbTrial.kt)).
- **Off until it is switched on.** The server answers `disabled` until it has `TRIAL_ENABLED` and `TRIAL_API_KEY`. The panel then says the trial is not available right now, and a task says the same. The server has to be live before a build with this default ships.
- **Off in Enterprise mode.** Enterprise mode turns the autopilot off ([0069](0069-enterprise-mode-turns-the-autopilot-off.md)), and the trial with it: no task and no sound goes to FSB's server, and the trial's status is not asked.
- **Known limits.** There is no sign-in, so a reinstall starts a new trial; the stops are the new trials a network may start in a day and the monthly ceiling. A task on the trial sends no screenshots: the model could read them, but the trial and the privacy policy promise it. Words shown while a sentence is spoken are asked for more than once, so a spoken minute costs more than a minute of audio. A trial can pass its amount by one call.

## Evidence

[Control panel](../surfaces/control-panel.md) · [Heads up](../surfaces/heads-up.md) · [Onboarding](../surfaces/onboarding.md) · [`fsb-trial.js`](../../extension/utils/fsb-trial.js) `CONTRACT`, `view`, `applyRefusal`, `ensureId` · [`routes/trial.js`](../../showcase/server/src/routes/trial.js) · [`trial/contract.js`](../../showcase/server/src/trial/contract.js) · [`trial/ledger.js`](../../showcase/server/src/trial/ledger.js) · [`loop-provider.js`](../../extension/ai/loop-provider.js) `trialOver` · [`options.js`](../../extension/ui/options.js) `refreshFsbTrial`, `renderFsbTrial`, `renderSttQuota` · [`heads-up.js`](../../extension/ui/heads-up.js) `TRIAL_LINES` · [`voice-models.js`](../../extension/utils/voice-models.js) `route`, `continuous` · [`voice-session.js`](../../extension/utils/voice-session.js) `runsOn` · [`onboarding.js`](../../extension/ui/onboarding.js) `providerList`, `keepTrialChoice` · [fsb-trial.test.js](../../tests/fsb-trial.test.js) · [fsb-trial-panel.test.js](../../tests/fsb-trial-panel.test.js) · [fsb-trial-provider.test.js](../../tests/fsb-trial-provider.test.js) · [trial-gateway-router.test.js](../../tests/trial-gateway-router.test.js) · [server-trial-gateway-boot.test.js](../../tests/server-trial-gateway-boot.test.js) · [voice-session.test.js](../../tests/voice-session.test.js) · [onboarding-agent-provider-clicks.test.js](../../tests/onboarding-agent-provider-clicks.test.js)
