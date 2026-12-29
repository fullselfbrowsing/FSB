---
phase: quick-261216-hhy
slice: A (plumbing behind the settings)
reviewed: 2026-12-16T21:08:06Z
depth: deep
base: 70da43f
head: ff5becb
files_reviewed: 33
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsActions.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotGrab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/Attached.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/RecordingStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionRecording.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionJournal.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/PackageMemory.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt
  - android/app/src/main/res/xml/backup_rules.xml
  - android/app/src/main/res/xml/data_extraction_rules.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneSettingsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWiringTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsActionsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneDesignTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/ConfirmationGateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ScreenshotPolicyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/AttachedTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/RecordingStoreTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/SessionRecordingTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/SessionJournalTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/PackageMemoryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/UsageMeterTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ShownWindowsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt
findings:
  critical: 0
  warning: 3
  info: 11
  total: 14
status: issues_found
---

# Quick task 261216-hhy: Code review, slice A (plumbing)

**Reviewed:** 2026-12-16T21:08:06Z
**Depth:** deep (cross-file: service hooks, bridge, gate, controllers, recorder, server `manual.ts`, Unit 4 merge)
**Files reviewed:** 33 (17 source and resource files, 16 test files)
**Status:** issues_found

Path shorthand: `P` = `android/app/src/main/java/com/fullselfbrowsing/phone`, `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`.

## Summary

Slice A holds up on the points that matter most. There is no Critical finding:

- **Unpair** never turns FSB off in Accessibility and never deletes the vault, the recordings, app memory or usage.
- **`unbind()`** keeps the client usable for the next pairing.
- **The `unpairs` counter** moves once per Unpair.
- **The approval gate** captures and clamps its window per prompt.
- **Screenshots** use the short edge, and stills are unchanged.
- **The record stores** protect the live take and the open session.

Three Warnings remain:

1. With Reconnect automatically off, the on-screen agent pill keeps saying "Reconnecting to terminal", while the header and notification say Disconnected.
2. An approved held action has no deadline against the server's 30 s wait. The new 20 s gate narrows the old bug but does not close it.
3. `PhoneSettings.read` crashes on a stored value of the wrong type. Its kdoc and threat T-hhy-08 promise that such a value falls back to the default.

The eleven Info items are narrow races and lifecycle gaps, wrong documentation, and tests that pass without proving what their names claim.

Commands run (read-only for source):
- `./gradlew :app:testDebugUnitTest --rerun` on the 15 suites of this slice: 159 tests, 0 failures. The suites are PhoneSettingsTest 7, HandsetStateTest 5, SettingsWiringTest 8, SettingsActionsTest 5, BridgeClientTest 32, ConfirmationGateTest 9, ScreenshotPolicyTest 4, AttachedTest 3, RecordingStoreTest 14, SessionRecordingTest 24, SessionJournalTest 14, PackageMemoryTest 6, UsageMeterTest 27, ShownWindowsTest 7 and BackupRulesTest 3. The check-forbidden scan was clean.
- `git merge-tree --write-tree --name-only HEAD quick-261216-cvu` (Unit 4 at `64e0d37`): conflicts only in `android/DEVICE-GAP.md` and `design/fsb/PROVENANCE.md`, the expected keep-both appends, which belong to slice B. `PhoneAccessibilityService.kt`, both backup XMLs and `BackupRulesTest.kt` merge by themselves. The merged service keeps `volumeKill`, `settingsListener`, `SessionJournal.FILE`, the `PhoneSettings` import and Unit 4's `VaultSurface` lines side by side. The merged `BackupRulesTest` lists both `VaultLock.PREFS` and `PhoneSettings.PREFS`.
- Rule gates on `git diff 70da43f..HEAD` and `git log 70da43f..HEAD`:
  - the forbidden foreground-type word and the all-packages query permission: 0 hits;
  - no emoji in added lines or in commit messages;
  - `OverlayBadge.kt` untouched;
  - no trailers;
  - every subject matches `(feat|fix|test|docs)(quick-261216-hhy): `.

## Warnings

### A-WR-01: With Reconnect off, the agent pill says "Reconnecting to terminal" while nothing retries

**File:** `$P/PhoneAccessibilityService.kt:253-257` (with `:275-276`; read by `$P/indicator/OverlayBadge.kt:252` and `$P/indicator/VisualSession.kt:254`)

**Issue:** After a drop, `onDisconnected` sets `HandsetState.reconnecting = bound` (true). With Reconnect automatically off, `onReconnectSkipped` sets `waiting = true` and calls `badge.refresh()`. But `OverlayBadge.refresh()` passes only `HandsetState.reconnecting` to `session.setReconnecting(...)`. The pill then shows `RECONNECTING_TEXT` ("Reconnecting to terminal") with the WAITING tone, and it does not fold (`VisualSession.kt:313`), until the visual session dies 60 s after its last tick (`DEATH_MS`).

Meanwhile the header and the notification say "Disconnected" (answer 8). The pill is the indicator the owner watches while an agent acts, and for up to a minute it claims a retry that will never happen. The owner may wait instead of tapping Reconnect. `OverlayBadge.kt` is off-limits, so the fix must come from the service.

**Fix:** Nothing can continue on a binding that nobody retries, so end the pill's session when the skip leaves the phone waiting:

```kotlin
client.onReconnectSkipped = {
    HandsetState.waiting.value = HandsetState.bound.value
    // Nothing retries: the pill must not keep saying "Reconnecting to terminal" (answer 8).
    if (HandsetState.waiting.value) badge.endSession()
    badge.refresh()
    refreshNotification()
}
```

Pin it in `SettingsWiringTest.aSocketThatOpensAndAStartingServiceClearTheWait`. Once Unit 4 has landed and `OverlayBadge.kt` may change, a cleaner follow-up is for `refresh()` to show a Disconnected state from `HandsetState.waiting`.

### A-WR-02: An approved held action is not bounded by the server's 30 s wait, so the 30-60 s bug is narrowed, not closed

**File:** `$P/PhoneAccessibilityService.kt:450-463` (with `:209-214` and the gate's margin pins in `$T/shell/PhoneSettingsTest.kt:86-99` and `$T/shell/SettingsWiringTest.kt:132-141`)

**Issue:** The 20 s window only bounds when the owner may answer. After an approval at 19.9 s, the approved branch does the following, and nothing compares elapsed time with the server's deadline:
- waits for the request lock (`bridge.serializeRequest`), which an in-flight snapshot may hold;
- then up to 1.5 s for the foreground to leave FSB (`:455`);
- then runs `dispatchAction`: the gesture, its verification and the settle wait of up to 3 s;
- only then calls `sendResult`.

RESEARCH.md's own budget says "plus the action", but both margin tests assume the action takes 0 ms: `1_000 + 1_500 + SettledWait.MAX_MS` is 5.5 s. That leaves 4.5 s for the lock wait, the gesture, delivery and the 700 ms arm delay. A slow action pushes the send past 30 s:
- a launch that waits for its app;
- a multi-step drag (`ActionExecutor.kt:194` allows up to 20 steps);
- a lock held by a long read.

The action then runs on the phone after the agent was told "timed out after 30000ms". That is the exact failure answer 1 set out to remove. An agent that retries then sends the message or purchase twice.

**Fix:** Stamp the held frame's arrival and refuse to start an approved action that can no longer answer in time:

```kotlin
private data class PendingAction(
    val raw: String, val generation: Long, val targetPackage: String?, val effect: Effect? = null,
    val arrivedAt: Long = SystemClock.elapsedRealtime(),
)
// in the approved branch, before dispatchAction:
val late = SystemClock.elapsedRealtime() - pending.arrivedAt > HELD_START_BUDGET_MS  // e.g. 30_000 - SettledWait.MAX_MS - 2_000
val ready = !late && approvedAction === pending && !locked() && ...
val result = if (ready) dispatchAction(pending.raw, pending.generation)
    else HandleResult(false, if (late) "approval_expired" else "confirmation_target_changed")
```

`approval_expired` already has agent words in `ResultWords.kt`. In the margin tests, read the foreground wait from the service source (`SystemClock.elapsedRealtime() + 1500`) rather than hard-coding `1_500L`, so a longer wait fails them.

### A-WR-03: `PhoneSettings.read` throws on a stored value of the wrong type, and the service reads it on its start path and in the socket's close callback

**File:** `$P/shell/PhoneSettings.kt:68-79` (callers: `$P/PhoneAccessibilityService.kt:252`, `:419`, `:499`, `:126-127`, `:917-919`)

**Issue:** The kdoc says "A value outside its choices, a hand edit or an older build's, reads as the default". Threat T-hhy-08 says a crafted prefs file is harmless. But Android's `SharedPreferencesImpl.getInt` and `getBoolean` cast the stored object (`(Integer) mMap.get(key)`). A hand edit or a later build that stores `approvalSeconds` or `screenshotPx` as a string, or `reconnect` as an int, throws `ClassCastException`. The call sites then fail like this:

- **`onServiceConnected`, at `volumeKill.apply(PhoneSettings.read(this).volumeKill)` (`:499`):** the accessibility service crashes on every start, before the first connect.
- **`client.autoReconnect`, on the OkHttp close callback under the bridge's lock (`:252`):** this is an uncaught crash on every drop.
- **The capture sink (`:419`) and the recording sweep (`:126-127`):** they crash on the request thread and the still worker.

Only the gate's read is guarded (`ConfirmationGate.kt:72`, `runCatching`). The guard shows the authors meant a failed read to be survivable everywhere.

**Fix:** Make each typed read total:

```kotlin
private inline fun <T> SharedPreferences.orDefault(fallback: T, read: SharedPreferences.() -> T): T =
    runCatching { read() }.getOrDefault(fallback)

fun read(context: Context): PhoneSettings = with(prefs(context)) {
    val d = PhoneSettings()
    PhoneSettings(
        reconnect = orDefault(d.reconnect) { getBoolean(RECONNECT, d.reconnect) },
        retentionDays = orDefault(d.retentionDays) { getInt(RETENTION_DAYS, d.retentionDays) }
            .takeIf { it in RETENTION_CHOICES } ?: d.retentionDays,
        // ... the same for the other four keys
    )
}
```

Add a `PhoneSettingsTest` case that stores `putString(APPROVAL_SECONDS, "20")` and `putInt(RECONNECT, 1)` through `MemoryPrefs`, and expects the defaults.

## Info

### A-IN-01: Unpair revokes the secret before it unbinds, so a pairing that completes in between keeps a fresh secret on disk

**File:** `$P/PhoneAccessibilityService.kt:929-933`

**Issue:** `KillSwitch.revoke(filesDir)` runs outside the bridge's lock, before `bridge.unbind()`. If a pairing socket's `device:paired` frame is handled in that gap, its `withSession(generation) { store.write(...); onPaired(); openAuth(...) }` writes a new secret after the revoke. `unbind()` then closes the socket and `HandsetState.unpaired()` shows the phone as unpaired, but a valid binding stays in `fsb-device-session`. The next service start dials it without the owner knowing (`onServiceConnected` :508-520). The window is about one pairing round trip.

**Fix:** Call `bridge.unbind()` first. It bumps `connectionGeneration` under the lock, so a `device:paired` in flight fails `withSession` and writes nothing, and a queued retry sees the new generation. Then call `KillSwitch.revoke(filesDir)`. Update the step order pinned in `SettingsWiringTest.unpairStripsTheSecretAndKeepsFsbOnAndEverythingElse`.

### A-IN-02: Unpair closes the session outside the request lock and without `selfDisabled`, unlike Kill and the grace expiry

**File:** `$P/PhoneAccessibilityService.kt:932-934` (compare `:183-189` and `:1257-1264`)

**Issue:** The grace expiry closes the session under `bridge.serializeRequest` "so it never interleaves with an action". `stopAgent` sets `selfDisabled`, which makes `onDispatched` skip `journal.record` and `stills.afterAction`. `unpair()` does neither.

An action dispatched just before `cancelInFlight()` can still run its `onDispatched` after `closeSession()`. Its `journal.record` then appends to `active` with no `openId`. Its `stills.afterAction(oldId, ...)` re-opens a take under the finished id, and `store.writer(oldId)` deletes the recording just written.

Today this is safe only because the Settings screen is FSB's own ConsentActivity. `deviceUiVisible()` refuses every agent frame while it shows, so no action is in flight when Unpair is tapped. That is an implicit dependency.

**Fix:** Post the close the way the grace expiry does: `observationHandler.post { bridge.serializeRequest { closeSession() } }`. A plain `serializeRequest` on the main thread could wait on a capture that needs the main thread. Or add a source pin stating that Unpair relies on `ConsentActivity.showing` being part of `deviceUiVisible()`.

### A-IN-03: Kill or service destroy after Unpair never shuts the bridge's scheduler thread

**File:** `$P/bridge/BridgeClient.kt:448-450` and `:463-467`

**Issue:** `unbind()` sets `socket = null`. `shutDown()` calls `scheduler.shutdownNow()` only inside `socket?.let { ... }`. After Unpair, a Kill (or turning FSB off in Accessibility, through `onDestroy`) without a new pairing leaves the `fsb-phone` scheduler's core thread alive for the life of the process. Each such service lifetime leaks one idle daemon thread. `BridgeClientTest.unbindCancelsARetryThatWasWaiting` leaves one behind in its own `finally`.

**Fix:** Track whether the lazy executor exists and shut it down regardless of the socket:

```kotlin
private val schedulerLazy = lazy { Executors.newSingleThreadScheduledExecutor { ... } }
private val scheduler by schedulerLazy
// shutDown():
socket?.let { socket = null; it.cancel() }
if (schedulerLazy.isInitialized()) scheduler.shutdownNow()
```

### A-IN-04: The Reconnect button's failure branch sets `waiting` from `reconnecting`, which is also true while a dial is in flight or when no binding can be dialled

**File:** `$P/PhoneAccessibilityService.kt:952-956`

**Issue:** `HandsetState.waiting.value = HandsetState.reconnecting.value` gives the wrong state in two cases:

- **A double tap.** The first tap starts a dial, so the socket is live and `reconnecting` is still true. The second tap's `bridge.reconnectNow()` returns false and puts `waiting` back to true. Overview shows "Disconnected" and the Reconnect button again while the dial is in progress.
- **An expired or forgotten binding.** `reconnectAuth()` fails or `forgetDisallowed()` deletes the binding. `reconnecting` stays true, so the Reconnect button stays up and never works.

This contradicts SUMMARY Task 1b's "`HandsetState.waiting` is true only while bound and not retrying".

**Fix:** Leave `waiting` alone when a dial is live. Clear it when there is nothing to dial:

```kotlin
if (!bridge.reconnectNow()) {
    if (bridge.dropped) HandsetState.waiting.value = HandsetState.bound.value && bridge.reconnectAuth().ok
    refreshNotification()
}
```

### A-IN-05: Turning Reconnect automatically off does not cancel a retry that is already queued

**File:** `$P/PhoneAccessibilityService.kt:919`, `$P/bridge/BridgeClient.kt:379-405`

**Issue:** `settingChanged(RECONNECT)` acts only when the switch turns on. A retry scheduled before the switch turned off still dials once, within 2 s given the backoff bug. If that dial succeeds, the phone reconnects automatically after the owner turned automatic reconnection off. The kdoc ("Read at every drop") is accurate, but must-have truth 4 ("a dropped socket is not retried") is not quite.

**Fix:** Add `BridgeClient.cancelRetry()`. It cancels `reconnectTask` and, when `dropped && reconnectAuth().ok`, calls `onReconnectSkipped()`. Call it from `settingChanged` when RECONNECT reads false.

### A-IN-06: The `onReconnectSkipped` kdoc says a pairing socket never calls it, but a failed re-pair over a stored binding does

**File:** `$P/bridge/BridgeClient.kt:53` and `:387`

**Issue:** `scheduleReconnect` does not know which socket dropped. When a pairing socket fails while a valid stored binding exists (a re-pair while bound), `reconnectAuth().ok` is true and `onReconnectSkipped()` runs. The phone then waits on the old binding. That behaviour is reasonable, but the kdoc says otherwise. `aFailedPairingWithReconnectOffHasNoBindingToWaitFor` tests only the case with no binding.

**Fix:** Reword the kdoc to "called whenever a drop leaves a stored binding undialled, including a failed re-pair". Add a BridgeClientTest case for a re-pair over a stored binding with the switch off.

### A-IN-07: The 40 s own deadline is chosen by tool name, not by the caller that owns the timer

**File:** `$P/safety/ConfirmationGate.kt:69-73` and `:169`

**Issue:** Any `gate.open(tool, ...)` whose tool is `use_payment_method` or `invoke_capability` gets 40 s, including one reached through `SafetySupervisor.decide` from a generic `mcp:execute-action` frame carrying that tool name. Such a prompt has no controller timer, and the server waits only 30 s for it, which brings back the outlived-wait bug for that frame. The server does not send these names as execute-action verbs today, so this cannot be reached. It is a fragile coupling.

**Fix:** Let the two controllers ask for the long window explicitly, with `open(..., windowMs = OWN_DEADLINE_MS)`, or carry it on `PhoneAction`. Alternatively, refuse execute-action frames whose `tool` is in `OWN_DEADLINE_TOOLS`.

### A-IN-08: Delete all recordings deletes the recordings before the rows, so a failed journal write reports "Nothing to delete" after every recording is gone

**File:** `$P/PhoneAccessibilityService.kt:964-967`, `$P/record/SessionJournal.kt:97-103`

**Issue:** `stills.deleteAll()` runs first. If `persist(emptyList())` then fails (an IO error, or the 3 MB guard), `journal.deleteAll()` returns 0. The toast says "Nothing to delete", but all saved recordings are already gone and every row now points at nothing.

A session that finishes between the two calls has a second problem. Its new row is deleted, while its recording, protected in `unsaved` at the time, survives until the next sweep. The next sweep removes it.

**Fix:** Delete the rows first. Then call `stills.deleteAll()` only when the journal reports success (return `-1`, or throw, on a write failure so the UI can say it failed). Finish with `stills.sweep { recorder.journal?.ids().orEmpty() }` to collect any take that finished in between.

### A-IN-09: Settings work that the main thread does, or waits for, includes multi-megabyte writes

**File:** `$P/shell/SettingsActions.kt:28-37`, `$P/PhoneAccessibilityService.kt:929-942`, `$P/record/UsageMeter.kt:452-464`, `$P/shell/PhoneSettings.kt:84-86`

**Issue:** `SettingsActions.unpair` is main-thread by contract.
- `service.unpair()` → `closeSession()` → `recorder.close` persists the journal (up to 3 MB).
- `memory.finish` persists `package-memory.tsv` (up to 8 MB).
- `KillSwitch.revoke` reads and writes the session file.

All of this runs on the main thread inside the confirm dialog's click. Kill does the same today, so this is the existing pattern, not a regression.

`UsageMeter.savePriceAs` runs from `SettingsDraft.save` on the main thread. With no meter installed it reads the `phone-usage` prefs there. It also takes the companion lock, which `install()` holds on the observation thread while it reads the pricing asset and the store.

`phoneSettings()` reads prefs in `remember` during composition, as `appearance()` does.

**Fix:** Post `closeSession()` to the observation thread (see A-IN-02). Document `savePriceAs` as IO-thread and call it from `withContext(Dispatchers.IO)` in Task 2's save.

### A-IN-10: Several tests pass without proving what their names or comments claim

**Files and lines:**
- `$T/shell/SettingsActionsTest.kt:154-169`
- `$T/shell/PhoneSettingsTest.kt:94`
- `$T/shell/SettingsWiringTest.kt:44-56` and `:138`
- `$T/shell/HandsetStateTest.kt:43-45`

**Issue:**
- `resetUsageZeroesTheCountsAndKeepsPriceAs` asserts `assertEquals(before, files())` to prove reset "touches no file". The meter under test sits on an in-memory `MemoryPrefs`, so no file could change. Its `meter.priceAs()` check reads the in-memory field, which `reset()` never touches. UsageMeterTest's `store.map.keys` check is the real proof.
- Both margin tests build `1_000L + 1_500L + SettledWait.MAX_MS` from literals. Only the settle wait is tied to code. Raising the service's foreground wait (`PhoneAccessibilityService.kt:455`) to 5 s would still pass. Neither counts the action's own time (see A-WR-02).
- `theListenerIsRegisteredOnceTheHolderAppliesAndUnregisteredOnDestroy` never counts the registrations, so "once" is not checked.
- `nothingIsWaitingAtFirst` asserts a snapshot of the process-wide flow taken when the test instance was built. Other classes call `paired()`, `stop()` and `unpaired()` without restoring `waiting`, so this does not pin the declared initial value.

**Fix:**
- Drop the file assertion, or back the meter with a file-backed store.
- Parse the `+ 1500` from the service source.
- Count `registerOnSharedPreferenceChangeListener(settingsListener)` occurrences with `assertEquals(1, ...)`.
- Assert the initial value with a fresh reflection read of the declaration, or delete the test.

### A-IN-11: Wiring the slice depends on is not pinned: grab and still sizes, and the service-side actions

**File:** `$P/act/ScreenshotGrab.kt:41` and `:86`; `$P/PhoneAccessibilityService.kt:914-967`

**Issue:**
- **Screenshot sizes.** No test checks that `grab` scales with `agentSize` and `still` with `stillSize`. ScreenshotPolicyTest covers only the pure functions, and ScreenCaptureTest's `ScreenshotGrab.kt` pin does not mention either. If the two were swapped, every test would pass, while recordings changed to the short-edge size and landscape agent captures went back to 720 x 332.
- **Service-side actions.** `unpair()`, `deleteAllSessions()`, `reconnectNow()` and `settingChanged()` have text pins only. The "exactly one `unpairs` move" property is proven only on the offline path. A second `HandsetState.unpaired()` call in the service's `unpair()` would still pass `SettingsWiringTest`, which checks only order with `indexOf`.

**Fix:**
- Add a source pin on `ScreenshotGrab.kt`. The `grab` body must contain `ScreenshotPolicy.agentSize(w, h, shortEdge)`, and the `still` body must contain `ScreenshotPolicy::stillSize`.
- In SettingsWiringTest, assert `unpair.split("HandsetState.unpaired()").size - 1 == 1`.

## Verified and found sound

- **Unpair (D-05, amendment 16, answer 12).**
  - `unpair()` (`:929-942`) calls none of `disableSelf`, `stopSelf`, `stopForeground`, `shutDown` or `stills.halt`, and touches no vault, recording, memory or usage store. `KillSwitch.revoke(filesDir)` uses its no-op default.
  - `unbind()` never sets `terminated` and never touches the scheduler. It cancels a queued retry and bumps the generation under the lock, so a retry already running, a late `onOpen` and the old socket's `onClosed` all fall through.
  - `endSession()` fires once. `onDisconnected` cancels an open prompt and clears `approvedAction`.
  - `closeSession()` cancels the grace timer that `onDisconnected` just started, and writes the row as partial.
  - `HandsetState.unpaired()` runs once per Unpair on both paths.
  - Re-pairing on the same client works (BridgeClientTest).
- **Reconnect off (answers 10 and 11).**
  - The service-start dial and the post-pairing dial call `openAuth` directly and never consult `autoReconnect`.
  - `reconnectNow()` is synchronized, refuses while a socket is live, and goes through `connect()`, which cancels `reconnectTask`. A queued retry also re-checks the generation, so there is no double dial.
  - The skip path counts no stall and does not change `backoffIndex` or `connect()`, so the 2 s retry bug is no worse.
- **The gate (answer 1, amendment 17).**
  - `windowMs` is captured in `open()` and clamped to 1-20 s, with the supplier guarded.
  - `use_payment_method` and `invoke_capability` get 40 s. `VaultController` (40 s from before `begin`) and `CapabilityController` (35 s after `open`) fire first.
  - `ConfirmationActivity` posts at `remainingMs()`, which also fixes recreation after a rotation.
  - A timeout reaches the agent as `confirmation_denied`. ResultWords covers "did not answer before the approval closed". A card stays `vault_timed_out`.
  - The supplier holds the application context.
- **Screenshot (answer 6).**
  - `agentSize` sets the short edge and never upscales. Landscape at 720 gives 1560 x 720.
  - `stillSize` matches the old float expression byte for byte. The masks map on both axes (`ShownWindows.pixels`).
  - UsageMeter prices images from the JPEG's own bounds.
  - The LAN listener's 16 MiB frame cap holds a 1080 short-edge JPEG.
- **Volume chord.**
  - The holder attaches only on `true`, releases with `MediaSession::release`, and is used only on the main thread.
  - The Kill Switch, the notification's Kill and `onStartCommand` call `stopAgent()` directly.
  - The listener is a strongly held field, registered after the AP check, unregistered in `onDestroy`, and guarded by `active === this && !selfDisabled`. Unchanged values do not notify, so a Save that changes only the theme re-runs nothing.
- **Record stores.**
  - Both limits are read at the top of every sweep.
  - `SessionRecording.deleteAll` holds the sweep's lock and protects `unsaved`, which covers the live take and a finishing one. The lock order (recorder, then store) matches `open()` and `sweepNow()`.
  - `SessionJournal.deleteAll` leaves `openId` and `active` alone, and the 30-row cap is unchanged.
  - `PackageMemory.clear` drops `visited`, so the session in progress writes nothing older.
  - `UsageMeter.reset` removes only `KEY` matches and keeps `PRICE_AS`.
  - `savePriceAs` changes only the model used for later calls. Existing buckets keep their model.
- **Backup.** `phone-settings.xml` is excluded in `backup_rules.xml` and in both sections of `data_extraction_rules.xml`, and the merged tree keeps Unit 4's `fsb-phone-vault-lock.xml` beside it.

---

_Reviewed: 2026-12-16T21:08:06Z_
_Reviewer: Claude (gsd-code-reviewer), slice A_
_Depth: deep_

## Fixes

Applied by the slice A fixer in `/private/tmp/fsb-261216-hhy` (branch `quick-261216-hhy`). The work is on top of `fd6cec9`, with one commit per finding or per tightly coupled pair. No commit has a trailer. `indicator/OverlayBadge.kt`, `vault/*`, `shell/Vault*.kt`, `PinBoxes.kt`, `vendor/fsb/mcp` and every slice B file are untouched.

### Warnings

- **A-WR-03: fixed in `2485303`.**
  - Every `PhoneSettings.read` value goes through `orDefault(default) { get... }`. That catches any `RuntimeException`, `ClassCastException` included, and only then applies the choice-list check.
  - `PhoneSettingsTest.aStoredValueOfAnotherTypeReadsAsTheDefaultForEveryKey` stores a wrong type for each of the six keys and then for all of them at once. It uses a strict prefs wrapper that throws `ClassCastException` as Android's does.
  - The test fails on the old `PhoneSettings.kt`.

- **A-WR-01 (also B-IN-03): fixed in `10c0238`.**
  - The `onReconnectSkipped` hook ends the pill's session with `badge.endSession()` when `waiting` turns true, before `badge.refresh()`. The pill then leaves instead of saying "Reconnecting to terminal".
  - `OverlayBadge.kt` is not edited. The order is pinned in `SettingsWiringTest`.

- **A-WR-02: fixed in `e81bff8`.**
  - **Arrival time.** `BridgeClient.accept` stamps `requestArrivedAt` with `SystemClock.elapsedRealtime` (the service passes that clock) when the frame reaches the phone, before it waits for the request lock. Each `PendingAction` carries that `arrivedAt`.
  - **Refusal.** On approval, the service refuses to start the action once `HeldStart.late(arrivedAt, now, raw)` is true. It refuses with the existing `approval_expired` and never enters the foreground wait. The server is unchanged.
  - **Server waits, read from the code.**
    - `mcp:execute-action` gets 30 s. That is the `manual.ts` default, which `adaptForPhone` keeps.
    - `fill_sheet` and `read_sheet` get 150 s, but they are in `HIDDEN_PHONE_TOOLS`.
    - `use_payment_method` travels as its own `mcp:use-payment-method` frame (42 s server wait). `VaultController` already ends it at 40 s from `begin`.
    - `invoke_capability` travels as `mcp:capabilities-invoke` (40 s server wait). `CapabilityController` already ends it at 35 s and returns `approval_expired`.
    - Only execute-action frames are held, so the held path's cutoff is taken against 30 s. A-IN-07 below keeps the two own-wait names out of that path.
  - **Cutoff.** `HeldStart.cutoffMs(raw)` is `30 s - (1.5 s foreground wait + the action's longest run + SettledWait.MAX_MS 3 s + 1 s margin)`. `ActionExecutor.longestRunMs` reads every term from the gesture constants:
    - drag move, still tail and the badge's 150 ms input wait;
    - `GESTURE_GRACE_MS`;
    - `ScrollPaths.MAX_SWIPES`;
    - `EDGE_STEPS` and `EDGE_PAUSE_MS`;
    - caller-chosen lengths at their caps: hold `MAX_HOLD_MS` 10 s, and variable drag `MAX_VARIABLE_STEPS` 20 steps.
  - **Resulting cutoffs:**
    - tap, type and every other one-gesture action: 23.28 s;
    - variable-speed drag: 22.58 s;
    - scroll: 16.8 s;
    - click and hold: 13.85 s;
    - scroll to top or bottom: 6.6 s.
  - **Why per action.** The cutoff is per action, not one global value. A single cutoff taken from the longest action would refuse every approval after 6.6 s, a third of the default 20 s window, even for a tap. Per action, every approval-window choice still runs a tap.
  - **Margin tests.** Both margin tests now count the action's own longest run and read `HeldStart.FOREGROUND_WAIT_MS` and `SERVER_WAIT_MS`. `HeldStartTest` pins three things:
    - the 30 s parse from `manual.ts`;
    - `adaptForPhone` keeping upstream's timeout;
    - each constant against its source: the service's `+ HeldStart.FOREGROUND_WAIT_MS`, the sink's wait, the executor's clamps, `OverlayBadge`'s `INPUT_WAIT_MS` and the settle wait.

### Info

- **A-IN-01: fixed in `88066d1`.** Unpair calls `bridge.unbind()` before `KillSwitch.revoke`, so a `device:paired` in flight fails `withSession` and writes nothing. `BridgeClientTest.aPairingThatLandsAfterUnbindWritesNoSecret` covers it, and the step order is pinned.

- **A-IN-02, the Unpair part of A-IN-09, and B-IN-11: fixed in `94c91d1`.**
  - **Service path.** `unpair()` cancels the gesture in flight on the caller's thread. It posts everything else to the observation handler: `unbind`, revoke, pending delete, then `closeSession()`, `runs.clear()` and `recentApps.clear()` under `bridge.serializeRequest` as the grace expiry does, then `HandsetState.unpaired()` and the badge and notification refresh. A fresh thread is used if the handler does not exist yet.
  - **Revoke failure.** A revoke that throws deletes the whole session file, so no binding outlives Unpair.
  - **Offline path.** `SettingsActions.unpair` does its file work through `SettingsActions.offMain`, a thread by default. The call site's signature is unchanged.
  - **selfDisabled.** `selfDisabled` is not set: D-05 keeps Unpair off the Kill path, and the request lock is what keeps an action from interleaving.
  - **`HandsetState.unpaired()`.** It runs on the worker rather than being posted back to main. The flows are `MutableStateFlow` and the shell collects them.

- **A-IN-03: fixed in `7881636`.** The scheduler is a tracked lazy. `shutDown()` shuts it down whether or not a socket is left, and `connect()` on a stopped client returns without dialling. `BridgeClientTest` covers a stop after Unpair through `schedulerStopped`.

- **A-IN-04: fixed in `d57172e`.** A refused Reconnect tap changes `waiting` only when the socket has dropped. It then sets `waiting` to `bound && bridge.reconnectAuth().ok`, so a double tap leaves a live dial alone and a binding that cannot be dialled stops offering the button.

- **A-IN-05: fixed in `6d9fd21`.**
  - `BridgeClient.cancelRetry()` cancels a queued retry. When a stored binding can still be dialled, it calls `onReconnectSkipped`.
  - `settingChanged(RECONNECT)` posts it when the switch reads off.
  - A queued retry also reads `autoReconnect()` again before it dials, which closes the race with a retry already running.

- **A-IN-06: fixed in `6e3d026`.** The kdoc now says the hook runs for:
  - its own socket's drop;
  - a failed re-pair over a stored binding;
  - `cancelRetry`.

  A failed first pairing never calls it. `aFailedRePairOverAStoredBindingWithReconnectOffWaitsOnThatBinding` covers the re-pair case.

- **A-IN-07: fixed in `9b550ee`.**
  - The fix takes the reviewer's alternative: `SafetySupervisor.decide` refuses an `mcp:execute-action` frame whose tool is in `ConfirmationGate.OWN_DEADLINE_TOOLS` with `not-ready`, before any prompt opens. `not-ready` is the code the executor gives an unknown verb.
  - The explicit opt-in would have meant editing `vault/VaultController.kt`, which D-03 forbids. The own frames are unchanged.

- **A-IN-08 and B-IN-02: fixed in `559c3ca`.**
  - **Order.** Rows go first in both paths, then recordings.
  - **What is kept.** `SessionRecording.deleteAll(journalIds)` keeps a recording whose session still has a row. The ids are read under the recorder's lock. A take leaves `unsaved` under that lock only after its row was written, so a session that ends meanwhile keeps its row and its recording together. No journal method takes the recorder's lock, so the new recorder-then-journal nesting has no cycle.
  - **Failed write.** `SessionJournal.deleteAll` returns -1 when the file cannot be written. The rows then stay, and so do their recordings.
  - **Count.** Both paths return -1, or the larger of rows and recordings removed. Recordings with no row, or a missing journal, now count, so the toast no longer says "Nothing to delete" after recordings went.
  - **No final sweep.** The suggested final `stills.sweep` is not added. A take whose row went while it was still being written is collected by the sweep its own `finish` runs.

- **A-IN-09: fixed in `94c91d1` (Unpair) and `1c1d15b` (`savePriceAs` kdoc).**
  - The `savePriceAs` kdoc now says it is called off the main thread. Its call site is slice B's; see below.
  - The composition read in `phoneSettings()` is the same pattern as `appearance()`, which is a cached prefs read, and is left as it is.

- **A-IN-10: fixed in `e81bff8` (both margin tests) and `6f51ece`.**
  - **Reset test.** `resetUsageZeroesTheCountsAndKeepsPriceAs` holds the meter's store. It asserts there are `d/` buckets before the reset and none after, that only `PRICE_AS` stays, and that a fresh meter over the same store prices as before. The files check stays, with a comment that says what it proves.
  - **Listener test.** It counts `.registerOn...` and `.unregisterOn...(settingsListener)` over the whole service, once each.
  - **`nothingIsWaitingAtFirst`.** It now reads the declaration `val waiting = MutableStateFlow(false)`.

- **A-IN-11: fixed in `6a7475a`.**
  - `SettingsWiringTest.theAgentsPictureAndTheRecordingsStillEachUseTheirOwnSize` pins two things: `grab` uses `ScreenshotPolicy.agentSize(w, h, shortEdge)` on both of its sends, and `still` uses `ScreenshotPolicy::stillSize`. It fails when `grab` is switched to the still size.
  - The unpair test asserts exactly one `HandsetState.unpaired()`.

### Skipped

None.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` at `6a7475a` gave BUILD SUCCESSFUL:

- 100 suites, 1008 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`, as before);
- forbidden scan clean (12 needles);
- `app-debug.apk` built.

`vendor/fsb/mcp` is not touched, so the node suite was not run.

### Needs slice B files

1. **`shell/ControlPanel.kt`, the Save button at about line 156 (A-IN-09).** Run the draft's save off the main thread. This keeps `UsageMeter.savePriceAs(context, priceAs)` in `SettingsTab.kt`, which `SettingsCopyTest` pins. Then:
   - Shared-preference listeners still run on the main thread.
   - The "Unsaved changes" row follows once the listeners report.
   - `Dispatchers`, `launch` and `withContext` are already imported there, and so is `rememberCoroutineScope`, which lines 291 and 445 use.

   Beside `val context = LocalContext.current` in `ControlPanel(...)`, add:
   ```kotlin
   val scope = rememberCoroutineScope()
   ```
   and replace
   ```kotlin
   Button({ draft.save(context); Toast.makeText(context, "Settings saved", Toast.LENGTH_SHORT).show() }) { Text("Save") }
   ```
   with
   ```kotlin
   Button({
       val saving = draft
       scope.launch {
           withContext(Dispatchers.IO) { saving.save(context) }
           Toast.makeText(context, "Settings saved", Toast.LENGTH_SHORT).show()
       }
   }) { Text("Save") }
   ```
2. **`shell/SettingsCopy.kt`, `deletedRecordings` (A-IN-08, optional).** `-1` now means the journal could not be written. The current `n <= 0 -> NOTHING_TO_DELETE` still shows "Nothing to delete" for it, which is what it said before, so nothing breaks. To say what happened, add `const val DELETE_FAILED = "Could not delete the recordings"`, then:
   - map `n < 0 -> DELETE_FAILED` and `n == 0 -> NOTHING_TO_DELETE`;
   - in `SettingsCopyTest.deleteAllSaysHowManySavedSessionsWent`, add `assertEquals("Could not delete the recordings", SettingsCopy.deletedRecordings(-1))`.

### Device checks

1. Turn Reconnect automatically off and drop the link during an agent session (pull the cable or stop the server). The pill over the driven app goes away instead of saying "Reconnecting to terminal", and the header and notification say Disconnected.
2. Turn Reconnect automatically on and drop the link, then turn the switch off before the retry fires (within about 2 s). The phone does not reconnect by itself, and Overview shows Disconnected with the Reconnect button.
3. With the link dropped and the switch off, tap Reconnect twice quickly. Overview does not flash back to Disconnected while the dial is under way. With an expired binding, the Reconnect button goes away instead of staying up and doing nothing.
4. Unpair from Settings with FSB on. The tap does not hitch the screen, the app lands on the pairing page, and `fsb-device-session` holds no `secret=` line. Repeat with FSB off in Accessibility.
5. Unpair, then Kill or turn FSB off. No `fsb-phone` thread remains in the app's process.
6. Set the approval window to 20 s, and have the agent tap something that asks for approval. Approve at about 18 s: the tap runs and the agent gets its result before the server's 30 s. An approved click and hold of 10 s approved after about 14 s comes back as `approval_expired` and does not run.
7. Delete all recordings with saved sessions present: the toast counts them. With only recordings that no session row lists, the toast gives their count instead of "Nothing to delete".

_Fixed: 2026-12-16_
_Fixer: Claude (gsd-code-fixer), slice A_
