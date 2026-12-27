# Autopilot harness research

Working record for the rewrite of the autopilot agent loop.

| File | What it holds |
|---|---|
| `PLAN-STAGES-0-AND-1.md` | The plan for stages 0 and 1, as approved on 2026-11-16 |
| `DECISIONS.md` | The decisions the build follows, and the invariants they supersede |
| `STAGE-0-RESULTS.md` | What the scripted end-to-end run of today's loop found |
| `STAGE-1-RESULTS.md` | What was built for the new loop, how it was checked, what the review changed, and what is still unverified |
| `STAGE-2-RESULTS.md` | The new loop on real pages with a real model, and what those runs fixed |
| `BASELINE-PROTOCOL.md` | How to measure the old loop against the new one on real tasks |
| `STAGE-3-RESULTS.md` | That measurement: 28 tasks, three runs each on both loops, in real Chrome |
| `PLAN-PI-ENGINE.md` | The plan of 2026-12-16 to run the autopilot on pi's agent loop and add Sign in with OpenRouter |

## Source material still to be added

The plan for stages 0 and 1 names five inputs produced during the research phase. They were not in the workspace where those stages were built, so they are not in the repository yet:

- `reports/harness-audit.md`: the audit of today's loop
- `designs/unified.md`: the merged design
- `research_notes/`: ten research notes
- `prototype/`: the working prototype of the new loop and its scenario harness
- `spike/`: the spike that ran today's loop under a scripted model, with its 26 planted faults

Copy them into this folder under those names when they are located. Stages 0 and 1 were built from the plan text and the code, not ported from the prototype or the spike, so anything in those files that the plan did not restate has not been checked against the build.
