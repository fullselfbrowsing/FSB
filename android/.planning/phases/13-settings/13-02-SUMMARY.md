---
phase: 13-settings
plan: 02
subsystem: phone-app
tags: [kotlin, okhttp, websocket, round-trip, concurrency, junit4]

# Dependency graph
requires:
  - phase: 11-redesign
    provides: "shell/HandsetState.kt (the process-wide flows the screens read), bridge/BridgeClient.kt's ping on the fsb-phone scheduler and its injected clock"
provides:
  - "BridgeClient.onRoundTrip: (Long?) -> Unit, the round trip in ms of each answered timed ping, or null on a reset"
  - "BridgeClient.pingEvery(ms), FAST_PING_MS = 2_000L, and the one-in-flight timer (inFlight, sentAt) with its PING_MS timeout"
  - "BridgeClient test seam: autoPing = false, pingNow(), PingPlan and pingPlan"
  - "HandsetState.roundTrip, HandsetState.answers (last 8 answer times on elapsedRealtime, oldest first) and HandsetState.answered(ms, at)"
  - "PhoneAccessibilityService.watchRoundTrip(): AutoCloseable, the watcher count that switches the ping to 2 s and back to 25 s"
affects: [13-06, 13-07]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The ping path never takes the client's lock: a volatile copy of the authed socket, a pingLock for the task and a roundTripLock for the timer, each taken alone and only ever under the client's lock, never the other way round"
    - "A test seam (autoPing = false) records the scheduling plan instead of scheduling, so timing tests drive every tick on their own clock"
    - "A flow appended from two threads changes in one step with MutableStateFlow.compareAndSet, which needs no new import"

key-files:
  created:
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RoundTripStateTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt

key-decisions:
  - "Accepted risk T-13-08c: the hub's mcp:pong carries no id and the server is not changed (D-15), so a pong that arrives after its ping was cleared as lost (past PING_MS) pairs once with the next timed ping, and that one value reads low. It needs a 25 s round trip, which the hub's own 90 s liveness is already close to treating as a dead phone; the value is display-only"
  - "The pong's ms is read with clock() inside roundTripLock, not from accept's earlier arrivedAt, so a tick that marks a new ping between the two can never produce a negative value"
  - "shutDown resets the round trip right after terminated = true, before stopPing, so a restartPing still queued on the fsb-phone thread finds no authed socket and schedules nothing"
  - "PingPlan is nested in BridgeClient (BridgeClient.PingPlan), keeping the package namespace clean"
  - "The service's watcher count and idempotent close use java.util.concurrent.atomic by full name, so the service's import block, which Phase 12's 12-07 and 12-08 may edit, is untouched (D-01)"
  - "While the rate is fast, a pairing socket gets no ping at all (Pitfall 1). A pairing ends within its 60 s code, inside the hub's 90 s liveness"
  - "At the slow rate every ping is timed when nothing waits, so HandsetState.roundTrip refreshes every 25 s even when no screen watches it"

patterns-established:
  - "RoundTripStateTest.theServiceTellsOnlyHandsetState: the onRoundTrip block in the service names HandsetState.answered and none of debugLog, telemetry, badge or refreshNotification"
  - "RoundTripStateTest.theNewStateSitsAfterDismiss: HandsetState's new members stay below dismiss (D-01 merge rule)"

requirements-completed: []

# Metrics
duration: 7min
completed: 2026-12-22
---

# Phase 13 Plan 02: The measured round trip and the fast ping Summary

**The bridge now times one of its own `mcp:ping` frames at a time and takes the first `mcp:pong` after it as the answer, as D-15 says. Each answer goes to `HandsetState`, however long it took. While a screen holds `watchRoundTrip()` the bridge pings every 2 s, and the first fast ping goes at once. Nothing on the ping path takes the client's lock, and the server is not changed.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-22T20:48:09Z
- **Completed:** 2026-12-22T20:55:32Z
- **Tasks:** 2
- **Files modified:** 5 (4 modified, 1 created)

## Accomplishments
- **The timer (`BridgeClient`):**
  - One timed ping is in flight at a time, guarded by `roundTripLock`. It is marked before `send` and cleared if the send fails or throws.
  - The first pong after it publishes `clock() - sentAt` through `onRoundTrip`.
  - A pong with nothing in flight is ignored.
  - A ping unanswered after `PING_MS` counts as lost, and the next tick times a new one.
  - The pong still goes no further than the unchanged early return, so it is never metered, journalled or routed.
- **The interval:**
  - `pingEvery(ms)` stores the rate and posts `restartPing()` to the fsb-phone thread. It does this only when that thread already exists, so an idle client still never starts it.
  - Neither `pingEvery`, `tick` nor `restartPing` takes the client's lock.
  - Fast ticks go only to `authedPingSocket`. That is the socket's copy, set beside `authOpenGeneration` and cleared everywhere `authedSocket()` stops returning it.
  - Every handshake restarts the ping at the rate current at that moment.
- **Resets:** a new connection, a drop (`scheduleReconnect`, `endSession`), an Unpair and a stop each forget the ping in flight and publish null. There are five call sites plus the definition.
- **`HandsetState`:**
  - `roundTrip` holds the latest ms, or null.
  - `answers` holds the last 8 answer times on `elapsedRealtime`, oldest first.
  - `answered(ms, at)` sets both, or clears both on null.
  - All three sit below `dismiss`.
- **The service:**
  - `client.onRoundTrip` feeds `HandsetState.answered` and nothing else.
  - `watchRoundTrip()` counts its holders: going from 0 to 1 calls `pingEvery(FAST_PING_MS)`, and going from 1 to 0 calls `pingEvery(PING_MS)`. Closing it twice counts once.
- **Tests:**
  - Thirteen new `BridgeClientTest` cases and the `FAST_PING_MS` pin.
  - Five `RoundTripStateTest` cases.
  - The whole unit suite passes: 1697 tests, 0 failures, and the 1 test that is skipped on purpose (LanInteropTest).
- `git diff --stat -- vendor` is empty. The vendored server is unchanged (D-15).

## Task Commits

1. **Task 1: BridgeClient times one ping at a time, pings fast on request, and publishes the round trip** - `3b361be` (feat)
2. **Task 2: HandsetState carries the round trip, and the service wires it and counts watchers** - `5b2c326` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`:
  - `onRoundTrip`, the `autoPing` seam, `PingPlan`/`pingPlan`, `pingLock`, `roundTripLock`, `inFlight`/`sentAt`, `pingMs` and `authedPingSocket`;
  - `tick`, `pingNow`, `pingEvery`, `restartPing` and `resetRoundTrip`;
  - the pong branch in `accept`, the handshake restart in `onOpen`, and `FAST_PING_MS`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt`:
  - the `PingSocket`/`PingSockets` fakes, the `PingRig` and `pingTest` helpers, and the thirteen tests;
  - the arrival test now passes `clock = { ... }` by name.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt`: `roundTrip`, `answers` and `answered`, below `dismiss`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`: the `onRoundTrip` line beside `onAuthSocketOpened`, and the watcher count with `watchRoundTrip()` after `reconnectNow()`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RoundTripStateTest.kt`: new test class.

## Decisions Made
- **Accepted risk T-13-08c, a pong later than `PING_MS`:**
  - The pong carries no id, and the server is not changed.
  - So a pong that arrives after its ping was cleared as lost pairs once with the next timed ping, and that single value reads low.
  - This needs a round trip of 25 s or more, which the hub's 90 s liveness is already close to treating as a dead phone.
  - The value is display-only and changes no behaviour.
- **The pong reads the clock inside `roundTripLock`:** this way a ping marked between the frame's arrival and the lock can never produce a negative value.
- **`shutDown` resets first:** the reset comes right after `terminated = true` and before `stopPing()`. A `restartPing` still queued on the fsb-phone thread then finds no authed socket.
- **No new imports in the service:** the atomics are named in full, so the import block stays untouched for Phase 12's merges (D-01).
- **The pairing socket while fast:** it gets no ping at all (Pitfall 1). A pairing ends within its 60 s code, inside the hub's 90 s liveness.
- **The slow rate is timed too:** every slow ping is timed whenever nothing is waiting, so `roundTrip` refreshes every 25 s even when no screen watches it. The 2 s rate only makes it live.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Correctness] `answered` appends in one atomic step**
- **Found during:** Task 2
- **Issue:** `onRoundTrip(ms)` runs on OkHttp's reader thread, and `onRoundTrip(null)` runs on the fsb-phone thread or under the client's lock. A plain read-modify-write of `answers` could lose a reset or an answer.
- **Fix:** the append is a `compareAndSet` loop on the `MutableStateFlow`. I first used `update {}`, but that needed an import above `dismiss`, which would break the D-01 rule that HandsetState's diff shows additions only below `dismiss`. `compareAndSet` needs no import.
- **Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt`
- **Commit:** `5b2c326`

**One check beyond the plan's list:** `watchingSwitchesTheIntervalAtTheEdges` also pins the counter's `incrementAndGet() == 1` and `decrementAndGet() == 0` edges, not only that an `AtomicInteger` is there.

Everything else was done as written.

## Issues Encountered
- **A known display-only window:** the plan calls `onRoundTrip` outside the round trip's lock, both for a pong and for a reset. So a pong taken just before a reset can publish its value just after the reset's null. The old connection's last ms would then show until the next answer or reset. It changes no behaviour. 13-07's planned `cardLines` shows the ms only while Bound, so a Reconnecting or Disconnected card will not draw it.
- **Verification:** both verify commands passed the first time.

## Threat Flags
None. No new endpoint, auth path, file access or message type was added. The fast ping is the existing `mcp:ping` frame, sent only to the authenticated socket.

## Known Stubs
None. Nothing on screen reads the new flows yet: 13-06 (the trace) reads `answers`, and 13-07 (the card) reads `roundTrip` and holds `watchRoundTrip()`.

## Next Phase Readiness
- 13-06 can draw beats from `HandsetState.answers`. The values are on `SystemClock.elapsedRealtime`, the clock the trace's step uses.
- 13-07's `WatchRoundTrip()` can call `PhoneAccessibilityService.activeState.value?.watchRoundTrip()` inside a `LifecycleStartEffect`, and close it in `onStopOrDispose`.

## Self-Check: PASSED
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/RoundTripStateTest.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt (contains FAST_PING_MS = 2_000L)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt (contains fun answered()
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt (contains fun watchRoundTrip(): AutoCloseable)
- FOUND: commit 3b361be
- FOUND: commit 5b2c326

---
*Phase: 13-settings*
*Completed: 2026-12-22*
