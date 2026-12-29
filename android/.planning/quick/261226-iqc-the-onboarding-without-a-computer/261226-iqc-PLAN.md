---
quick_id: 261226-iqc
mode: quick
phase: quick-261226-iqc
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# The onboarding without a computer, and the trial without an amount

The owner, 2026-12-26, asked how the onboarding looks now that there is a free trial. The app's onboarding did not mention
it: it led to a computer to pair with, or to skipping the setup, although voice needs neither a computer nor a key since
quick task 261226-ahy. The owner agreed to a way for somebody without a computer, and added: "Don't mention details of
$1.00, just mention limited usage and how much is left in the 100%. And it would expire within 30 days. Keep it safe."

1. `autopilot/FsbTrial.kt`, `shell/TrialPage.kt`, `shell/SettingsCopy.kt`: the percentage that is left, rounded down and at
   least 1 while the trial can be used. The terms say that usage is limited and in how many days the trial expires. The
   text with the two amounts goes.
2. `shell/OnboardingFlow.kt`: the fourth step stays one place on the stage. It is Allow, or Voice once `noComputer()` was
   called on Pair. Going back to Pair and Skip setup forget it. Voice is left once voice and FSB are on.
3. `shell/OnboardingPair.kt`, `shell/OnboardingScreen.kt`: the link, and Voice drawn on Allow's plane before the flight to
   it, because an element that joins a flight late does not fly.
4. `shell/OnboardingVoice.kt`: the step. It asks the way the switch in Settings asks, through one shared function in
   `shell/OpenRouterPages.kt`, with where the words go in view.
5. `shell/OnboardingSteps.kt`: Done for this way. Access no longer says that nothing runs until you pair.
6. 12 new texts, and one reworded, in 14 languages. The guide, the records and decision 0071.

Not in this change: anything about how the server or a talk works, a text field for tasks, and the owner's pictures of the
onboarding, which do not have the step.
