---
phase: quick-261221-8yq
reviewed: 2026-12-21
depth: deep
reviewer: inline, no spawned agent
scope: git diff 6901cbb..e324785, without .planning
findings:
  critical: 0
  warning: 1
  info: 1
  total: 2
status: fixed
fix_commit: e273207
---

# Quick task 261221-8yq: code review

Every changed file was read against the approved plan and FSB's sources at `83c8ca67`.

## Findings

### WR-01: the beats would have carried the owner's "Price as" model. Fixed.

`UsageMeter.onCounted` passed the model the meter prices a call at. That model follows the owner's "Price as" choice, and for a client FSB does not know it is the last known client's model. Upstream has neither rule: `estimateMcpCost` takes the client's own default model, else none, which goes out as `unknown`. So one owner's choice, or the order two agents called in, would have changed the public model counts.

The hook now gets the client's default model or `unknown`. The meter's own days and costs still follow "Price as". `UsageMeterTest.priceAsIsNeverTheModelThatIsTold` holds it.

### IN-01: one comment line in `SettingsTab.kt` ran past the file's width. Fixed.

## Looked at and left

- **Locks.** The bridge's or the meter's lock is taken first, then the gate's, and nothing under the gate's takes another. No network runs under any of them.
- **A durable write under the gate's lock** can hold a caller for a few milliseconds, once a beat.
- **A switch saved while a POST is starting.** `active` is set before the last question is asked, so either the question says no or the flip finds the call and cancels it.
- **OkHttp sending a body twice.** A one-shot body stops its retry after a broken connection, a 408, a 421 and a 503 with `Retry-After: 0`.
- **A drop during a beat.** `disconnected()` clears `next`, so the running beat schedules nothing after it. The POST already started finishes.
- **An announcement that failed** waits for the next beat with a terminal, and is dropped after a day. The beat itself then counts the install.
- **`onDestroy` against a start still queued on the observation thread.** The next service instance puts its own listener over it.
