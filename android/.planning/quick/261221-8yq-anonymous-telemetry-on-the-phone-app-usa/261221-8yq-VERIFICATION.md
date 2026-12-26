---
phase: quick-261221-8yq
verified: 2026-12-21
verifier: inline, no spawned agent
status: human_needed
score: 6/6 must-have truths hold in code and tests; nothing was run on a phone
test_results:
  tests: 1481
  failures: 0
  skipped: 1   # LanInteropTest, as before
  baseline: 1406
lint: 84 results, 1 in the new package (ApplySharedPref on TelemetryStore.kt, where commit() is meant)
forbidden_scan: clean, 12 needles
assemble: BUILD SUCCESSFUL
deliberate_breaks: 20 of 20 failed the test named for them
---

# Quick task 261221-8yq: verification

| Must hold | How it is known |
|---|---|
| A beat posts at most one failure batch and one usage batch that upstream's validators accept | `TelemetryBeatTest`, the two `theFixtureIsWhatIsSent` tests, and the parity run below |
| With no terminal, only the announcement is sent | `aPhoneWithNoTerminalSchedulesOnlyTheAnnouncement`, `theInstallIsAnnouncedOnceAndAlone` |
| Nothing from before a flip, or from while it was off, is sent after it | `nothingCountedBeforeAFlipOrWhileOffIsSentAfterIt`, `aFlipJustBeforeThePostSendsNothing`, `aFlipMadeWhileTheServiceIsOffIsAppliedAtTheNextQuestionOrByTheSaveItself` |
| No package, label, ref, text, argument value or error message reaches a payload | `aRowTheSchemaRefusesIsNeverStored`, `nothingHereReadsTheScreenAnArgumentOrAnErrorsWords`, `anAnswerIsToldWithWhatWasAskedAndNeverWithTheArgumentsValues` |
| A failure batch is counted at most once | `theBatchHasLeftTheDiskBeforeThePost`, `aBatchComesBackOnlyWhenItNeverLeftThePhone`, `nothingIsSentTwiceAndNoRedirectIsFollowed` |
| The owner can turn both off, and an agent can read both and change neither | `thePrivacyGroupHasTheTwoReportingSwitchesAndThePolicy`, `AgentSettingsTest` |

## Parity with FSB at 83c8ca67

Run from `.context/tmp/8yq/parity`, which is not in git.

- The route's own `validateEvent` accepts all three events of `usage-batch.json`, each with exactly the ten fields, and refuses one with `attempts` added.
- The shared schema's `validateBatch` accepts the four rows of `failure-batch.json`.
- The label sets of `FailureSchema` and the 15 client labels are upstream's. Its sixteenth label differs only by an emoji, and letters-and-digits matching already covers it.
- The 12 wire verbs lead to upstream's families through upstream's own classifier.
- `node vendor/fsb/scripts/verify-failure-diagnostics-release.mjs`: "Failure diagnostics receiver and privacy disclosure are ready." Its body is deliberately invalid, so it counted nothing.

## Not checked

- Anything on a phone. The seven steps are in `android/DEVICE-GAP.md`, under "Anonymous telemetry". The S24 is checked only after asking the owner.
- A real report reaching the server. None was sent.
