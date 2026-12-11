# 0029. Chrome runs MCP-only until the rewritten autopilot ships

- Status: Superseded by 0034
- Date: 2026-12-04

## Context and problem statement

FSB's built-in autopilot is the extension's own agent loop. People reach it from the side panel or the popup chat, and agents reach it through the MCP `run_task` tool. It is being rewritten, and until the new version lands it should not be what people meet first. The Safari build already works without it: an MCP client drives the browser through the direct tools, and clicking FSB in the toolbar opens the Control Panel. Chrome should work the same way for now, and switching the autopilot back on should be a small, deliberate change.

## Considered options

1. One capability, `FsbPlatform.caps.builtInAI` from `extension/utils/platform-adapter.js`, set off for Chrome by a single constant. Every gate uses the same check as the Safari build, and the manifest drops `side_panel`.
2. A hidden switch in storage that turns the side panel and autopilot back on at runtime.
3. Remove the side panel, popup and autopilot code from the build.

## Decision outcome

Chosen option: 1. It is the Safari build's contract, so both browsers read the same gates and the Safari branch merges with little friction. One constant and one manifest entry bring the autopilot back. Option 2 leaves a half-on state for users and for support. Option 3 would have to be undone when the autopilot returns.

## Consequences

- Clicking FSB in the toolbar focuses the Control Panel tab, or opens one in that window. Chrome remembers each install's "open the side panel on icon click" setting across updates, so the worker turns it off on every start. That is why the manifest keeps the `sidePanel` permission. It also keeps `offscreen`, because the Lattice host seals and verifies session recordings for replay.
- The Control Panel hides API Configuration, and links to it open the Dashboard. The settings only the autopilot reads (iterations, element limit, DOM optimization, viewport priority, side panel progress, voice input, memory auto-analyze) stay visible but disabled, and the MCP `settings` tool lists them as read-only.
- `run_task`, delegation and every provider call answer `capability_unavailable`, with advice to use the direct tools.
- Onboarding runs welcome, MCP, pin, done. Chrome keeps the Pin step, because the toolbar icon is now the way in.
- `replay_session` starts at once, with the scopes the side panel's approval card granted. An agent with the direct tools could run every recorded step itself, so the card added no protection here. A step whose outcome is unclear stops the replay, since Retry and Skip were offered only in the side panel.
- A card fill from an MCP server older than 0.95.0 (no `vaultProtocol` 2) is approved in a dialog in the Control Panel, as in the Safari build. Newer servers already ask on the page.
- New memories come only from autopilot runs, so the Memory list keeps what it holds but does not grow.
- To switch the autopilot back on, set `CHROME_BUILT_IN_AI` to true, restore `side_panel` in the manifest, and mark this record superseded.

## Evidence

[Side panel surface](../surfaces/side-panel.md) · [Popup surface](../surfaces/popup.md) · [Control panel surface](../surfaces/control-panel.md) · [Onboarding surface](../surfaces/onboarding.md) · [chrome-mcp-only.test.js](../../tests/chrome-mcp-only.test.js) · [platform-adapter.js](../../extension/utils/platform-adapter.js)
