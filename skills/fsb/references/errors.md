# Diagnose a failed call

Read Detected, Why and Next action together. The label describes a layer; Why can
contain the underlying code and site-specific detail. An MCP input validation error
(-32602) happens before dispatch. Check required fields, JSON types and spelling;
`switch_tab` needs `tabId`, and manual actions need `visual_reason` and `client`.

## When execution is uncertain

**Action outcome unknown** with mayHaveExecuted true means FSB dispatched the action.
Wait if it may still be running. Read the same owned tab for a receipt, status or
changed value. For an unresponsive page, recover the tab with `navigate` or `close_tab`
first, then inspect the site's state. A missing receipt on a stalled page is inconclusive.
Repeat an irreversible action only after establishing it did not happen. If the evidence
is ambiguous, report that to the user and leave the action pending.

| Detected | Meaning and next action |
|---|---|
| Package / version parity | Package metadata and runtime disagree. Reinstall the MCP package or rebuild it. |
| Configuration | If the Autopilot model is missing, configure it only on builds with built-in Autopilot. MCP-only Chrome uses the calling client's model for browser tasks. |
| Bridge ownership | The local bridge has no usable owner. Check doctor and status for the owner and relay. |
| Bridge authorization | Check the browser's extension ID and its pairing. See [Setup](setup.md). |
| Extension attachment | Open the intended browser profile with FSB enabled and wait for attachment. |
| Healthy | Doctor found the connection ready. Continue with a read on an owned tab. |
| Browser window | Open a normal window in the connected profile. |
| Content script availability | Move to an injectable page or reload the owned tab and wait for readiness. |
| Page responsiveness | PAGE_UNRESPONSIVE means reads have hit their deadline. Check for dialogs, foreground the tab or recover it through navigation. |
| Action response deadline | ACTION_RESPONSE_TIMEOUT means work may still be running. Inspect its effect before retrying. |
| Action outcome unknown | Verify the actual state using the protocol above. |
| Tool routing | The direct route is unavailable. Read the recovery hint. For "No current window", open a normal window. |
| Tab unavailable | The tab or its window is gone, or the browser has no window open. Call `list_tabs` or `open_tab`. If there is no window, ask the user to open one. |
| File access | `upload_file` was refused because the browser's "Allow access to file URLs" setting is off for FSB. Ask the user to turn it on under the extension's details. A retry cannot work before that. |
| Tool failure | The tool met an error FSB has no name for. Why holds the browser's own message. Retry once, then report it. |
| Agent scope | Supply an owned tab, disambiguate multiple tabs, or bring the tab forward for native input as directed. For an agent cap, release an idle session. |
| Tab visibility | The element was not drawn because its tab is hidden. Bring the tab forward with `switch_tab` and `active: true`, then retry. Reading again does not change it. |
| Tab ownership | Choose an owned tab in the session's normal window. |
| Browser choice | Inspect `list_browsers` and choose the requested profile. See [Browser routing](multi-agent-contract.md). |
| Restricted page | Browser and extension pages block injection. Open a normal HTTP(S) site. |
| Page navigation | The URL did not load (or the browser downloaded it instead), the history step has no page to go to, or no tab is active. |
| Page state | The catch-all: a stale selector, an element that is not there, a CSP denial or any other refusal without a label of its own. Read Why before choosing a recovery. |
| Page dialog | A JavaScript alert, confirm, prompt or "Leave site?" dialog holds the page, and nothing else runs there until it is answered. `press_key` with Enter accepts it and with Escape dismisses it; `insert_text` gives a prompt its reply first. `close_tab` closes the tab instead. |
| Active tab guard | `close_tab` refused the tab in the foreground. Pass `allow_active: true` only when closing it is intended. |
| Capability | A capability call was refused. Why holds the RECIPE_ code; Next action names the site to open or the consent to ask for, or the DOM tools to continue with. |
| Visual session contract | Fix the client label or missing reason. Omit stale tokens. If autopilot owns the surface, wait for it or cancel your own task when appropriate. |
| Session lookup | Get a fresh ID from `list_sessions` or check the running task. |
| Settings | Read the setting with only its key and inspect its type and allowed values. |
| FSB vault | Follow the on-page prompt or the code in [Vault errors](vault-boundary.md). A declined fill ends that attempt. |
| FSB vault fill refused | Verify the origin and HTTPS, and check if a vault sheet or protected field is involved. Never provide secrets via typing. |
| Several saved logins match this site | Pick a candidate by metadata and pass its ID. Ask which one if the candidates are indistinguishable. |

## Codes in Why or the returned result

- INVALID_SCREENSHOT_ARGUMENTS or SCREENSHOT_REGION_OUT_OF_BOUNDS: check mode and
  CSS-pixel bounds. For a section, use element mode. SCREENSHOT_TARGET_NOT_FOUND:
  refresh its selector. SCREENSHOT_TOO_LARGE: narrow the region. SCREENSHOT_DEBUGGER_BUSY:
  resolve the debugger conflict. SCREENSHOT_CAPTURE_FAILED: inspect the target and,
  if it does not render in the background, bring it forward before a fresh capture.
  SCREENSHOT_PAGE_NOT_SCRIPTABLE: the page runs no script (a browser error page, a
  page in mid-navigation), so the selector was never tried. Take a viewport
  screenshot, or with `retryable: true` try again once the page has loaded. In
  Safari a viewport screenshot answers this too: navigate or wait first. A capture that succeeds with the warning SCREENSHOT_OVERLAYS_NOT_HIDDEN
  may show FSB's own overlays.
- An `execute_js` failure: Why is the script's own message or the browser's, and Next
  action tells the cases apart. A script that threw needs fixing. An error page, or a
  page that is not ready, needs `navigate` or a wait. If FSB got nothing back, or the
  page went away while the script was in it, the script may have run: read the page
  before running it again. For a disabled control, do what the page asks for first.
- A `type_text` failure that says the field did not take the text: the field kept the
  value it had. A date, time or number field takes only text in its own format. A success whose note says the page reformatted
  the text carries the value the field now holds.
- FOREIGN_EXTENSION_FRAME: another extension, often a password manager, has a frame of
  its own open on the page, so Chrome lets FSB take no screenshot and send no native
  input. Close it with `press_key` Escape or `focus` on another element, then retry.
- RECIPE_DOM_FALLBACK_PENDING, RECIPE_LEARN_PENDING or RECIPE_EXPIRED: continue with
  the site's UI. RECIPE_CONSENT_REQUIRED and RECIPE_CONSENT_MUTATING_REQUIRED: check
  origin and consent. Respect any denial. See [Capabilities](capabilities-and-watchers.md).
- SETTING_UNKNOWN_KEY: list the keys. SETTING_VALUE_INVALID: read the allowed values.
  SETTING_PROTECTED_KEY: leave it to the extension. SETTING_PROVIDER_NOT_READY: check
  the selected provider before changing its model.
- TRIGGER_SELECTOR_INVALID or TRIGGER_READ_FAILED: inspect the selector and live value.
  TRIGGER_CONDITION_INVALID: fix the condition. TRIGGER_TAB_WATCH_CONFLICT: inspect the
  existing watcher. TRIGGER_CAP_REACHED: retire finished work before arming more.
  REFRESH_POLL_INTERVAL_TOO_LOW: lengthen the interval. TRIGGER_NOT_FOUND: list watchers.
- `vault_locked`, `vault_sheet_open`, `credential_not_provided` and `payment_not_approved`
  have distinct recovery paths in the [vault reference](vault-boundary.md).
