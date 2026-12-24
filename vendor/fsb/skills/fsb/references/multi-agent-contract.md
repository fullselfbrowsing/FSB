# FSB multi-agent contract (current as of v1.0.0)

## Identity and ownership

FSB issues the identity for each MCP session in each browser. The server registers on
the caller's behalf. Omit agent_id and session tokens. If registration fails, reconnect
the host. AGENT_CAP_REACHED counts active agents. Release an idle session or ask the
user about the cap in FSB settings.

Start with `open_tab` and a normal URL. FSB owns that tab on behalf of your session.
Recovery tools can also claim an unowned normal tab via `switch_tab` or `navigate`.
Use an existing tab only when it is the user's intended target. Ownership is pinned to
a normal window. TAB_NOT_OWNED, TAB_OUT_OF_SCOPE and TAB_INCOGNITO_NOT_SUPPORTED mean
to use an owned tab in that normal window. Keep other agents' and the user's tabs intact.

When a session ends, FSB releases its agent. The tabs it opened stay open as orphans: any
agent sees them under orphanTabs in `list_tabs`, and may close one with `close_tab` or take
it over with `switch_tab` or `navigate`. Once the user brings an orphan forward or navigates
it, the tab is the user's again.

| Where | Tab identifier |
|---|---|
| Result of `open_tab`, input to `switch_tab` | `tabId` |
| Row returned by `list_tabs` | `id` (with domain and title) |
| Other tools that accept a target tab | `tab_id` |

## Selected tab and foreground

Opening or switching selects the session's target without necessarily foregrounding
it. A child tab opened by a link or script can inherit ownership and become selected.
After a click that opens a window, call `list_tabs`. Keep the explicit ID for each
tab. NO_OWNED_TAB calls for a new tab. AMBIGUOUS_TAB calls for an explicit ID.

A tab renders in the background while `open_tab` and `switch_tab` report
`rendersInBackground: true`; native input and capture then work where the tab is. Without
it, native input and capture need the active tab in the focused window. Tell the user before
bringing it forward. For example, in Codex with owned tab 42:

```json
{"tabId":42,"active":true,"client":"Codex","visual_reason":"Selecting the results for a screenshot"}
```

Pass those arguments to `switch_tab` immediately before capture or native input.
Close only tabs opened for this task. To close your own active task tab, set
`allow_active` to true. Record the outcome first.

## Several browsers or profiles

Use `list_browsers` to match the requested browser and profile. Copy its exact
`browser` key into `open_tab`, `list_tabs` or `run_task`. Subsequent calls stay
with that browser. Tab numbers can collide across profiles.

- AMBIGUOUS_TAB_BROWSER: call `list_tabs` with the intended browser, then retry.
- BROWSER_NOT_CONNECTED: reopen the named profile with FSB enabled. Check the reported
  refusal reason before changing pairing. Switching profiles can change the signed-in account.
  When Why says FSB in Safari is asleep or closed, the call already waited up to a minute
  for it: ask the user to click FSB in Safari's toolbar or load any page in Safari, then
  retry. Meanwhile `list_browsers` lists that Safari under sleeping.
- BROWSER_CHOICE_UNAVAILABLE: restart the MCP clients with the current server so the
  bridge owner supports browser routing. [Setup and pairing](setup.md)
