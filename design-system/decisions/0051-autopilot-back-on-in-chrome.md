# 0051. The rewritten autopilot is back on in Chrome

- Status: Accepted
- Date: 2026-12-11

Supersedes 0029. Its gates stay, and Safari keeps the MCP-only contract it describes. Since [0054](0054-heads-up-replaces-the-side-panel.md) the autopilot lives on the page: wherever this record says side panel or popup, read the Heads up bar and its cards. Since [0063](0063-safari-gets-the-autopilot.md) Safari has the autopilot too, behind a switch of its own; what this record says about Safari held until then.

## Context and problem statement

Decision 0029 switched Chrome to MCP-only while the autopilot was rewritten. The rewrite is done: the new loop (`extension/ai/agent-loop-next.js` and its three modules, itself replaced by `agent-loop-pi.js` in [0054](0054-heads-up-replaces-the-side-panel.md)) replaced the old one, which is deleted, and on real pages it got 83 of 84 runs right against the old loop's 63, with one false success against 16. It met seven of the eight comparison thresholds and missed zero false successes by that one run (`.planning/research/autopilot-harness/STAGE-3-RESULTS.md`). People should meet the autopilot again in the side panel, the popup chat and `run_task`.

## Considered options

1. Undo 0029 the way it said to: `CHROME_BUILT_IN_AI` back to true, `side_panel` back in the manifest. Every gate stays, so Safari keeps its MCP-only contract and the switch can go off again with the same two edits.
2. Remove the gates along with the switch.
3. Keep Chrome MCP-only and offer the autopilot behind a setting.

## Decision outcome

Chosen option: 1. The gates are the Safari build's contract and cost nothing while the switch is on. Option 2 would fork the two builds again. Option 3 is the half-on state 0029 rejected.

## Consequences

- Clicking FSB in the toolbar opens the side panel again; the worker sets open-on-click on every start, as it turned it off under 0029.
- The Control Panel shows API Configuration again, and the autopilot settings are editable again in the panel and through the MCP `settings` tool.
- `run_task`, delegation and provider calls work again in Chrome. Safari still answers `capability_unavailable`.
- Onboarding goes back to its full flow in Chrome.
- `replay_session` asks in the side panel's approval card again, and a step whose outcome is unclear offers Retry and Skip there.
- An MCP server older than 0.95.0 asks for card fills in the side panel again.
- New memories come from autopilot runs again.
- To switch Chrome back to MCP-only, set `CHROME_BUILT_IN_AI` to false and remove `side_panel` from the manifest.

## Evidence

[Decision 0029](0029-chrome-mcp-only-until-autopilot-returns.md) · [Heads up surface](../surfaces/heads-up.md) · [Control panel surface](../surfaces/control-panel.md) · [Onboarding surface](../surfaces/onboarding.md) · [chrome-mcp-only.test.js](../../tests/chrome-mcp-only.test.js) · [platform-adapter.js](../../extension/utils/platform-adapter.js)
