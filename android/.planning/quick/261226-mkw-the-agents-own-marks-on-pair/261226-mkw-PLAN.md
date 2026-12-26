---
quick_id: 261226-mkw
mode: quick
phase: quick-261226-mkw
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# The agents' own marks on Pair

The owner, 2026-12-26, on the pairing screen: "instead of thr agent text thingy.. use appropriate icon?" The agent bar has
two letters for each agent, as the design draws them: CC, CD, Cu. The browser's onboarding shows the agents' own marks.

1. `res/drawable/ic_mark_*.xml`: eight marks for nine agents, from the files the browser's onboarding uses. Claude Code and
   Claude Desktop share one.
2. `shell/OnboardingFlow.kt`: `AGENTS` holds a name and a mark for each agent.
3. `shell/OnboardingPair.kt`: the box draws the mark in `primary`, as the other tiles have their icons. The box, the roll and
   its glitch stay.
4. The records that say where the app differs from the design, and where each mark comes from.
