# 0069. Enterprise mode turns the autopilot off

- Status: Accepted
- Date: 2026-12-25

It adds the autopilot to what Enterprise mode controls. How each browser's build has the autopilot or not stays as [0051](0051-autopilot-back-on-in-chrome.md) and [0063](0063-safari-gets-the-autopilot.md) set it.

## Context and problem statement

Enterprise mode, one switch in the control panel or the Chrome policy `EnterpriseMode`, turned off usage reports, session replay and page recording. The autopilot came back in 1.1.0. It sends what is on a page to a model provider the employee chose, which is what an organization that sets the policy wants a say in. The owner asked for the switch to turn the autopilot off too.

Whether a browser has the autopilot was fixed when FSB was built. Enterprise mode can come and go while a task runs, a box is open and the microphone listens.

## Considered options

1. Check Enterprise mode at each place that starts or shows something of the autopilot.
2. Make the capabilities every such place already reads follow Enterprise mode.
3. A policy of its own for the autopilot.

## Decision outcome

Chosen option: 2. The gates for a build without the autopilot are there, are tested, and cover the worker, the bar, MCP and the control panel. A gate somebody adds later follows as well, which option 1 cannot promise. Option 3 is a second switch for the same wish. It can still come if an organization wants the autopilot without the reports.

## Consequences

- **`caps` is what counts now, `built` is what the build has.** `holdAutopilot` in [`platform-adapter.js`](../../extension/utils/platform-adapter.js) turns `builtInAI`, `delegation`, `runTask` and `voiceInput` off in `FsbPlatform.caps`. [`enterprise-mode.js`](../../extension/utils/enterprise-mode.js) calls it before it tells anyone of a change. So nothing may read `caps` once and keep it: the bar and the voice session get `canAsk` as a function.
- **What was running stops** (`fsbEndAutopilotWork` in [`background.js`](../../extension/background.js)), as active recordings do. Autopilot tasks, `run_task` included, end as the user's Stop ends them. A coding agent that cannot be reached is stopped when the bridge is back, and Stop on the page keeps working for it.
- **Nothing saved is touched.** Keys, provider, model and voice settings are locked in the control panel and read-only over MCP (`SETTING_ENTERPRISE_MODE`), and are back when Enterprise mode goes off.
- **A worker that has just started waits for the policy** before it starts a task or answers the icon. When the policy cannot be read, the autopilot is off, as the reports are.
- **Approvals stay.** A build without the autopilot starts an MCP client's replay without asking, because it cannot show a card. Enterprise mode must not take an approval away from the user, so replays read `built`: the card still comes up, and the icon shows one that waits.
- **The control panel follows while it is open.** It hides and greys out what a build without the autopilot does, in place, so unsaved edits stay. The provider is not asked for its models until the autopilot is back.
- **Onboarding** takes its MCP-only route in a browser whose policy is on.
- **Organizations that set the policy for 1.0.0** do not get the autopilot with 1.1.0. Chrome's 1.0.0 had none, so nothing they used goes away.
- **Safari** has the switch in the control panel. FSB has not been tried there with a managed policy.

## Evidence

[Control panel surface](../surfaces/control-panel.md) · [Heads up surface](../surfaces/heads-up.md) · [Enterprise policy and deployment](../../docs/LEGAL.md#enterprise-mode) · [`enterprise-mode.test.js`](../../tests/enterprise-mode.test.js) · [`chrome-mcp-only.test.js`](../../tests/chrome-mcp-only.test.js) · [`heads-up-controller.test.js`](../../tests/heads-up-controller.test.js) · [`voice-session.test.js`](../../tests/voice-session.test.js) · [`platform-adapter.test.js`](../../tests/platform-adapter.test.js)
