# Quick Task 261221-8yq: Anonymous telemetry on the phone app - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning. The owner approved the plan before this task started, so nothing was left to ask.

<domain>
## Task Boundary

The app reports the same basic anonymous telemetry the extension in FSB PR 212 does (`83c8ca67`): usage beats to `/api/telemetry/events` and failure diagnostics to `/api/telemetry/failures/v1` on `full-selfbrowsing.com`.

Not ported: task token receipts (`/api/telemetry/tasks/v1`), Enterprise mode, Global Privacy Control, the `/optout` and `/forget` calls, and any change to FSB's server or privacy page.
</domain>

<decisions>
## Decisions

### The owner's, 2026-12-21
- **Receiver:** the same two endpoints, unchanged, with the same payloads. No FSB server change. A phone counts as one more FSB install.
- **Idle beat:** only while a terminal is connected. A phone with no terminal attached sends nothing, apart from the one install announcement.

### The plan's own, to say in the summary
- Both switches are on by default, as upstream.
- They go through the Settings draft and Save bar, not upstream's write-on-tap.
- Both are readable and owner-only in the `settings` tool.
- A failure batch goes back after a POST only on `UnknownHostException`, `ConnectException` or `NoRouteToHostException`.
- No new dependency, permission, alarm, WorkManager job or push wake.

### Made while planning, each a change to the approved plan
- **Heartbeat model is `unknown`, not null.** Upstream passes null in and `_normalizeModel` puts `unknown` on the wire. The payloads are to be the same, so the wire value wins.
- **No `reportingSince` key.** Upstream needs it to skip rows of a log it reads later. The phone counts a call as it happens, so a cleared count is enough.
- **Save asks the gate too.** The service's listener misses a flip made while FSB is off in Accessibility, and off then on would look like no change at all. The Settings save runs in the same process, so it applies the flip itself.
- **A switch stored as another type reads as off.** Upstream reads a malformed opt-out as opted out. Every other phone setting reads as its default.
- **The announcement goes alone.** Upstream flushes the whole queue after it. The phone may have no terminal connected, and then nothing else may be sent.
- **`TelemetryPost.post` takes one more argument,** the question whether the POST may still go, asked once the call can be cancelled. It closes the gap between the last check and the send.
</decisions>

<canonical_refs>
## Canonical References

- `.context/attachments/JRkTsA/plan.md`, the approved plan (not in git)
- FSB `83c8ca67`: `extension/utils/install-identity.js`, `telemetry-collector.js`, `failure-classifier.js`, `failure-diagnostics.js`, `extension/shared/failure-diagnostics-schema.js`, `showcase/server/src/routes/telemetry.js`, `failure-diagnostics.js`
</canonical_refs>
