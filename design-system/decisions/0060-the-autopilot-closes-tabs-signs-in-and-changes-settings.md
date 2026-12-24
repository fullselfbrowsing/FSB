# 0060. The autopilot closes tabs, signs in with saved logins and changes settings

- Status: Accepted
- Date: 2026-12-24

It changes rules 4 and 9 of the [Vault page](../surfaces/vault.md), and adds a rule on tabs to the [Heads up surface](../surfaces/heads-up.md).

## Context and problem statement

Three things an outside agent could do over MCP, the autopilot could not: close a tab, use a saved login when it needs one, and read or change FSB's settings. Nobody had written down why. "Close my other tabs", "sign in with my work account" and "turn on debug mode" ended with the autopilot saying that it could not.

The owner asked for all three, with one limit named: FSB keeps the autopilot from closing the tab it works in.

## Considered options

1. Give the tools, with the limits in code.
2. Give the tools, and ask the user in a card before each use.
3. Leave them to outside agents.

## Decision outcome

Chosen option: 1. The user has asked for the task, so a card that asks again is a second question about the same thing. What must not happen is refused in code, whatever the model or a page says. The vault still asks on the page where it always did: for the PIN, for one of several logins, and before a card is used.

The owner made two choices:

- **Tabs: this window only.** Another window may hold another task, or something private.
- **Logins: only while Enable Auto-Login is on.** The switch already says whether FSB may sign in.

## Consequences

- **`close_tab`** takes a list of tabs in the task's window, new tabs and the browser's own pages included. Four stay open whatever is asked: the tab the task works in, the tab the user is looking at, a tab another task or an outside agent uses, and any tab in another window. A page that asks "Leave site?" keeps its tab until the user answers. The prompt leaves the user's own tabs alone unless the task asks, and pinned ones unless it names them. The list of tabs shows the whole window, marked with what can only be closed.
- **`list_credentials` and `fill_credential`** reach the vault. The list holds the logins of the current site only, so signing in on one site does not send the user names of all the others to the AI provider. A fill takes one step at a time, the email, the password or a saved code, with one account through all of them.
- **One limit for both ways of signing in.** The step FSB takes by itself before a model turn and the model's own fill type a password, a PIN, a memorable word or a security answer on one page twice at most, all of them counted together, so a wrong one does not lock the account. A one-time code does not count. Where the user said no, neither asks again.
- **`settings`** goes through the routes MCP clients use. The schema decides: no API key or endpoint, nothing that turns Auto-Login or saved cards on, and nothing Enterprise mode holds. What a task read when it started counts from the next task.
- **A task an outside agent started** (`run_task`) closes only that agent's tabs, and reads settings without changing them. An agent that may not write settings cannot do it through the autopilot.
- **Nothing here runs on half a sentence.** In voice mode a tab closes, a login fills and a setting changes only once the user has finished speaking.
- **A replay leaves them out.** It never closes tabs again and never changes a setting.
- The model reads a new result, `ok · done`, for what FSB did itself and saw done.
- Adding, editing, deleting and exporting what is in the vault stays with the user.

## Evidence

[Vault](../surfaces/vault.md) · [Heads up](../surfaces/heads-up.md) · [`loop-tools.js`](../../extension/ai/loop-tools.js) `closeTabs`, `settingsCall` · [`tool-executor.js`](../../extension/ai/tool-executor.js) `executeVaultToolForAutopilot` · [`background.js`](../../extension/background.js) `fsbAutopilotSignIns` · [`mcp-tool-dispatcher.js`](../../extension/ws/mcp-tool-dispatcher.js) `fsbWriteSetting` · [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js) · [vault-autopilot-login.test.js](../../tests/vault-autopilot-login.test.js) · [mcp-settings-route.test.js](../../tests/mcp-settings-route.test.js)
