# FSB tool reference

The key parameters below are specific to each operation. Every manual navigation, element,
coordinate, script and sheet-write action also requires `client` and `visual_reason`;
it accepts optional `is_final`. Read, vault, watcher, capability, session and autopilot
tools have their own schemas. Use an explicit `tab_id` where supported when you own
several tabs. The switch operation spells it `tabId`.

For a manual action, inspect its `change_report` when available. A partial, empty or
truncated report calls for a fresh read. A ref such as `e12` from `get_page_snapshot` works
as the `selector` of clicks, typing and the other element actions, in DOM drag-and-drop and
in element screenshot mode. A ref names one node, so take a new snapshot after the page changes.
Refs from an outline (`format: "outline"`) keep naming the same node from one outline to the next.

Rows marked Native input send real keyboard or mouse events. They, and screenshots, need a
tab that renders: one that `open_tab` or `switch_tab` reported with `rendersInBackground: true`,
or one brought forward with `switch_tab` and `active: true`.

A JavaScript alert, confirm, prompt or "Leave site?" dialog holds its page until it is
answered. An action that opens one returns at once with it under `dialog` and in
`dialogs_opened`. While it is open, `press_key` with Enter accepts it, with Escape
dismisses it, and `insert_text` gives a prompt its reply before Enter. `close_tab` closes
the tab. Any other call that reaches the page fails at once with Page dialog.

In Safari no dialog stays open: FSB answers each as it opens, closing an alert and answering
a confirm or prompt with Cancel, and lists it under `dialogs` in the action's result. To
accept one, call `press_key` with Enter (after `insert_text` for a prompt's reply), then
repeat the action within a minute: FSB accepts the next dialog on that tab.

## Browsers and navigation

| Tool | Key parameters | When to use it |
|---|---|---|
| `list_browsers` | None | Find a connected browser/profile before choosing it. A Safari whose FSB is asleep or closed is listed under sleeping. A paired Android phone is listed too, with its own usage note. |
| `pair_phone` | `mode` | Show a single-use code that pairs an Android phone, only when the user asks. Show them the returned image. |
| `open_tab` | `url`, `active`, `wait_until`, `browser` | Open and claim a tab. Pass a URL. Background by default. Returns tabId, `status: "loading"` while the page is still loading, and rendersInBackground when FSB keeps the page drawing in the background. Answers once the page has loaded (`loaded: true`); an older extension answers when it starts to arrive, unless `wait_until` is `"load"`. |
| `list_tabs` | `browser` | Returns owned tabs as id, title and domain. Choosing a browser sets the route for later calls. Tabs an agent opened and left when its session ended are listed under orphanTabs. |
| `switch_tab` | `tabId`, `active` | Select an owned tab by tabId, or take over one listed under orphanTabs. Set active to true to focus the tab and its window. |
| `navigate` | `url`, `wait_until`, `tab_id` | Load a URL. Answers once the page has loaded (`loaded: true`), with `wait_until: "settle"` once it has also gone quiet, with `"commit"` when it starts to arrive; a page still loading at the limit answers `pending: true`. For download links check Downloads after ERR_ABORTED. |
| `search` | `query`, `tab_id` | Search the site or web. Inspect the resulting page. |
| `go_back` | `tab_id` | Go back in history and verify the destination. |
| `go_forward` | `tab_id` | Move forward in history. |
| `refresh` | `tab_id` | Reload the tab and re-read. |
| `close_tab` | `tab_id`, `allow_active` | Close a task tab after recording the outcome. An active tab needs explicit opt-in. Also closes a tab listed under orphanTabs, but no other tab you do not own. |

## Read and inspect

| Tool | Key parameters | When to use it |
|---|---|---|
| `read_page` | `full`, `scope`, `tab_id` | Read the main content on screen. `full: true` reads the whole page, `scope: "all"` adds navigation, header, footer and sidebars. Its `note` says what it left out. May dismiss cookie consent. |
| `get_text` | `selector`, `tab_id` | Read a section by CSS selector, or the live value of a plain input. |
| `get_attribute` | `selector`, `attribute`, `tab_id` | Read an HTML attribute, such as href. |
| `get_page_snapshot` | `format`, `find`, `within`, `diff`, `max_items`, `links`, `scope`, `tab_id` | Read a Markdown overview with interactive elements. `format: "outline"` is the short form: one line per element that can be acted on, main content only, with refs that stay the same between outlines. `find` lists the elements that match some words anywhere on the page, `within` one element's contents, `diff` what changed since the last outline. |
| `get_dom_snapshot` | `maxElements`, `tab_id` | Get visible elements with selectors and position. Later snapshots may be deltas. The element limit is not forwarded. |
| `execute_js` | `code`, `report`, `tab_id` | Run synchronous page code. Return a bounded result. `report: true` adds a `change_report`, for code that changes the page. Where CSP or Trusted Types forbid it, Chrome runs it through FSB's debugger on a tab you own outside Incognito; Safari and other tabs return EXECUTE_JS_BLOCKED_BY_CSP. |
| `capture_screenshot` | `mode`, `coordinate_space`, `x`, `y`, `width`, `height`, `selector`, `device_mode`, `viewport_width`, `viewport_height`, `device_scale_factor`, `orientation`, `wait_ms`, `include_fsb_overlays`, `tab_id` | Needs a tab that renders. Capture the viewport, page, an in-bounds region or an element. Element mode accepts CSS or a snapshot ref. |
| `get_site_guide` | `domain` | Reserved lookup. Returns a null guide for every domain. |

## Elements and forms

| Tool | Key parameters | When to use it |
|---|---|---|
| `click` | `selector`, `text`, `tab_id` | Use a CSS selector, a snapshot ref or unique text. Text takes the innermost visible case-insensitive substring match. Of several, a control comes before plain text, a whole label before part of one, then the first in view; what a dialog covers comes last. Pass the whole label. |
| `type_text` | `selector`, `text`, `clear_first`, `tab_id` | Type using a live CSS selector or a snapshot ref. Docs and code editors take native input. |
| `focus` | `selector`, `tab_id` | Give a field focus before a keyboard action. |
| `clear_input` | `selector`, `tab_id` | Clear an editable field and verify its live value. |
| `press_enter` | `selector`, `tab_id` | Send Enter to the target. There is no submit-button fallback, except in Safari, where Enter in a one-line field submits its form. |
| `press_key` | `key`, `ctrl`, `shift`, `alt`, `tab_id` | Native input. Send a key with optional Ctrl, Shift or Alt. In Safari, Enter in a one-line field submits its form, and Enter on a button or link clicks it. |
| `select_option` | `selector`, `value`, `tab_id` | Choose a native option by its value or visible text. The answer names the one chosen: its text in `selected`, its value in `value`. |
| `check_box` | `selector`, `tab_id` | Toggle a native checkbox. Inspect its current state before clicking. |
| `hover` | `selector`, `tab_id` | Native input. Move the pointer onto the element so CSS :hover applies. A warning in the result means it fell back to synthetic events. Verify the menu appeared. |
| `double_click` | `selector`, `tab_id` | Double-click the element selected by CSS. |
| `right_click` | `selector`, `tab_id` | Request a context menu for an element. |
| `select_text_range` | `selector`, `startOffset`, `endOffset`, `tab_id` | Select text within a DOM element by character offsets. |
| `set_attribute` | `selector`, `attribute`, `value`, `tab_id` | Set an HTML attribute. For typing, use the field interaction tool. |
| `insert_text` | `text`, `position`, `selector`, `tab_id` | Insert at the caret or target an editable field. Works in the background. |
| `upload_file` | `selector`, `file_path`, `tab_id` | Send a real local file to a file input by absolute path. |
| `drop_file` | `selector`, `fileName`, `fileContent`, `mimeType`, `tab_id` | Drop a synthetic file on a dropzone using supplied content. |
| `drag_drop` | `sourceSelector`, `targetSelector`, `steps`, `holdMs`, `stepDelayMs`, `tab_id` | Move between DOM elements. Source and target accept selectors or snapshot refs. |

## Viewport and coordinates

| Tool | Key parameters | When to use it |
|---|---|---|
| `scroll` | `direction`, `amount`, `tab_id` | Move the page one screen. Amount is ignored. |
| `scroll_to_top` | `tab_id` | Move to the top of the page. |
| `scroll_to_bottom` | `tab_id` | Reach the bottom or reveal lazy-loaded content. |
| `scroll_to_element` | `selector`, `tab_id` | Bring a CSS-selected element into view. |
| `click_at` | `x`, `y`, `shift`, `ctrl`, `alt`, `tab_id` | Native input. Click a point in viewport CSS pixels. |
| `double_click_at` | `x`, `y`, `shift`, `ctrl`, `alt`, `tab_id` | Native input. Double-click a point. |
| `click_and_hold` | `x`, `y`, `holdMs`, `tab_id` | Native input. Hold the mouse button at a point. |
| `drag` | `startX`, `startY`, `endX`, `endY`, `steps`, `stepDelayMs`, `shift`, `ctrl`, `alt`, `tab_id` | Native input. Drag between viewport points. |
| `drag_variable_speed` | `startX`, `startY`, `endX`, `endY`, `steps`, `minDelayMs`, `maxDelayMs`, `tab_id` | Native input. Drag with variable timing between steps. |
| `scroll_at` | `x`, `y`, `deltaY`, `deltaX`, `tab_id` | Native input. Wheel inside the target pane. |

## Sheets, vault and capabilities

| Tool | Key parameters | When to use it |
|---|---|---|
| `fill_sheet` | `startCell`, `csvData`, `sheetName`, `tab_id` | Write CSV at the specified starting cell, optionally on a named sheet. |
| `read_sheet` | `range`, `tab_id` | Read back an A1 range. |
| `list_credentials` | None | List saved login metadata. A locked vault requires an on-page unlock. |
| `fill_credential` | `credential_id`, `domain`, `tab_id`, `ref`, `username_ref` | Fill login fields or a saved one-time code for the actual site. The refs are for an Android phone only. |
| `list_payment_methods` | None | List non-secret card metadata. |
| `use_payment_method` | `payment_method_id`, `tab_id`, `ref`, `fields` | Request a card fill on an HTTPS checkout. The user chooses or approves on the page. `ref` and `fields` are for an Android phone only. |
| `search_capabilities` | `query`, `origin`, `tab_id`, `topN` | Find a catalog entry by intent. Inspect readiness and side effects. |
| `invoke_capability` | `slug`, `params`, `tab_id` | Invoke a ready slug on its matching origin with the advertised arguments. |
| `settings` | `key`, `value` | List settings, read a key, or make an authorized change. |

## Watchers

| Tool | Key parameters | When to use it |
|---|---|---|
| `trigger` | `selector`, `condition`, `trigger_id`, `detached`, `timeout_ms`, `safety_ceiling_ms`, `rearm_on_fire`, `watch`, `tab_id`, `target_tab_id`, `extract`, `attribute`, `attrName`, `poll_interval_ms`, `locale`, `decimal_separator` | Watch a selector and condition. Default blocks. Detached mode returns an ID. |
| `get_trigger_status` | `trigger_id`, `tab_id` | Read a watcher result, status and most recent event. |
| `list_triggers` | `status`, `include_terminal`, `tab_id` | Inspect active watchers and optionally include terminal states. |
| `stop_trigger` | `trigger_id`, `tab_id` | Cancel an armed watcher by ID. |

## Tasks, sessions and memory

| Tool | Key parameters | When to use it |
|---|---|---|
| `run_task` | `task`, `browser` | Delegate to autopilot on explicit request. Inspect status to determine the outcome. Refused with `capability_unavailable` where FSB runs MCP-only. |
| `get_task_status` | None | Inspect progress and the active session ID. |
| `stop_task` | None | Cancel this agent's autopilot task. |
| `complete_task` | `summary`, `tab_id` | Record a verified success before closing the task tab. Omit the session token. |
| `partial_task` | `summary`, `blocker`, `next_step`, `tab_id`, `reason` | Record the completed portion and the blocker before closing. |
| `fail_task` | `reason`, `tab_id` | Record the reason the task could not be completed. |
| `list_sessions` | `limit` | Find session IDs and summaries. |
| `get_session_detail` | `sessionId`, `format` | Inspect a session in structured or text format. |
| `get_session_replay` | `sessionId` | Read the verified, redacted replay manifest. |
| `replay_session` | `sessionId` | Request a replay. The user approves it in a card on the page; while FSB runs MCP-only it starts at once. Safari cannot replay and says so at once. |
| `get_logs` | `sessionId`, `count` | Read a bounded excerpt of session logs. |
| `search_memory` | `query`, `domain`, `type`, `topN` | Find relevant workflows from previous tasks. |
| `get_memory_stats` | None | Inspect memory usage and type totals. |
