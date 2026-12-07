# Capabilities, watchers and task history

## Use a site's API

Open an owned tab on the intended origin. Call `search_capabilities` with the task
intent and inspect the slug, parameter schema, side-effect class and readiness.
Supply the matching tab, slug and validated parameters to `invoke_capability`.

- t1-ready means a verified handler or recipe can run against the user's signed-in
  session on that origin. Check the returned result.
- t1-guarded-fail-closed means the advertised operation is guarded. T2 learn-pending
  and T3 discovery-pending describe catalog entries awaiting an implementation. For a
  pending capability, complete the authorized task using page tools.
- Default consent mode auto can execute writes immediately. Check the user authorized
  the actual action and target before invoking. RECIPE_CONSENT_REQUIRED and
  RECIPE_CONSENT_MUTATING_REQUIRED call for the site's or write's approval in FSB.
  Respect a denied, blocked or sensitive-unconfirmed result.

## Watch for a change

For example, pass this to `trigger` on owned tab 42:

```json
{"tab_id":42,"selector":"#availability","condition":{"kind":"changed"},"detached":true}
```

Use changed, equals, contains, regex, threshold, delta_percent or a compound condition
for the value you want. Extract the text or attribute that actually changes. For numeric
values choose the page's locale. A blocking watcher waits until a match or timeout and
can detach at its safety ceiling. Detached mode returns a watcher ID immediately.
Save it for `get_trigger_status` or `stop_trigger`; `list_triggers` can include terminal
states. A rearming watcher can fire more than once.

Live-observe listens for DOM mutations. Refresh-poll reloads its owned tab at intervals
and can discard edits. Use a dedicated tab for that mode. Keep the browser running and
the watched tab open for the life of the watcher. Leave it open for a requested ongoing
watch, or stop a temporary watcher when its work is done.

## Guides, spreadsheets and memory

Use `get_site_guide` with a domain or app-specific path such as docs.google.com/spreadsheets.
Inspect today's page before using a guide selector. CLI examples like "click e5" need
translation into MCP tool arguments with a live selector or unique visible text.

For a Sheet, address the starting cell in A1 notation and supply CSV data to
`fill_sheet`. Optional sheetName selects the sheet. Read back the range with
`read_sheet`. For previous workflows use `search_memory` with a query and optional
domain or memory type. Treat results as past observations. `get_memory_stats` reports
storage and type totals.

## Sessions, settings and autopilot

- Use `list_sessions` for a session ID, `get_session_detail` for action history and
  `get_logs` for a bounded troubleshooting excerpt. In-flight details can be partial.
- Inspect the verified manifest with `get_session_replay`. On an authorized replay,
  `replay_session` requests approval in the extension side panel. FSB recreates the
  recorded tabs after approval. While FSB runs MCP-only it has no side panel, so the
  replay starts at once and a step whose outcome is unclear stops it; follow it with
  `get_session_detail` and the returned `replaySessionId`.
- `settings` with no arguments lists settings. Pass just a key to inspect the allowed
  values. To apply an authorized change, pass key and value and verify the result.
  Credentials and protected endpoints are managed in the extension.
- `run_task` delegates to FSB's own autopilot. Use only on explicit delegation, with a
  provider and model configured. A browser running FSB MCP-only (Safari, and Chrome while
  the autopilot is off) answers `capability_unavailable`; use the direct tools then. It queues manual actions while it runs. Use
  `get_task_status` for progress and `stop_task` to cancel the caller's task.
  Inspect the returned status, summary and page outcome. A successful transport
  response can describe an incomplete task. After a disconnect inspect the last
  persisted state and actual page before starting another run.
