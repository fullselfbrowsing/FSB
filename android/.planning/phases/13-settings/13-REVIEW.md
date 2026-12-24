---
phase: 13-settings
reviewed: 2026-12-23T00:47:21Z
depth: deep
files_reviewed: 26
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionCard.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionTrace.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsStack.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsParts.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsMenu.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentPages.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencePages.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPalette.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentSettings.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellCopy.kt
findings:
  critical: 0
  warning: 2
  info: 7
  total: 9
status: issues_found
---

# Phase 13: Code Review Report

**Reviewed:** 2026-12-23T00:47:21Z
**Depth:** deep
**Files Reviewed:** 26
**Status:** issues_found

## Narrative Findings (AI reviewer)

### Summary

The review covered the 26 main Kotlin files the phase changed, diffed against `e72fc96`. It also traced the call chains these files depend on:

- **Bridge and service:** `PhoneAccessibilityService.watchRoundTrip`, the hub's `_holdDeviceCandidate`, `_authenticateDevice` and `_handlePhoneMessage`, and the LAN listener's first-frame check.
- **Stores and writes:** `PhoneSettings`, `PhoneAppearance`, `AgentSettings`, `TelemetryGate`, `DebugLog`, `SettingsActions`, `TokenStore`, `PanelCover`, `Languages` and `UsageMeter`.

Other checks:

- **Deleted files:** nothing still references `HelpScreen.kt`, `LicencesDialog.kt`, `PillPositionPicker.kt`, `SettingsDraft`, `savedSettings`, `helping`, or the removed Save words.
- **Strings:** all 14 `strings.xml` files hold exactly the same keys, and every key is still read. The new format strings keep their placeholders in every language.
- **Tests:** `BridgeClientTest` and the whole `shell` test package pass (`./gradlew --offline :app:testDebugUnitTest`).
- **What passed:** the ping and round-trip code keeps the lock order it documents, with no deadlock and no wait on the client's lock from the main thread. Pongs stay out of the meter, the debug log, telemetry and the badge, and nothing secret goes on the bridge, into logs or into telemetry. The saveable stack, the per-page saved state, the TalkBack roles, the confirms and the apply-at-once writes all match D-10, D-28, D-29 and D-30.

Two defects need fixing:

1. **WR-01.** Leaving Settings while a dial is still in its handshake can put an `mcp:ping` on the wire before `device:auth`. The hub then closes the socket as unauthenticated. This is new in this phase: before it, the first ping waited 25 s, longer than any handshake.
2. **WR-02.** The Nearby terminal page treats "binding not read yet" as "Not paired" and closes itself. After the activity is recreated with FSB off, the owner lands back on the home instead of the page they had open.

The Info items are smaller:

- comments that claim more than the code does;
- a lock that does not cover the agent's writes;
- a frame or two of wrong text before data loads;
- a stale round-trip race;
- internal wording in a notice the user sees;
- small naming and dead-state issues.

## Warnings

### WR-01: Leaving Settings during a handshake sends `mcp:ping` before `device:auth`, and the hub closes the socket

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:511`, `:629-636`, `:692-698`

**Issue:** `connect()` ends with `startPing(opened)`. That uses the default `initialDelay = pingMs`, so while Settings is watched the new socket's task runs every 2 000 ms, starting 2 s after the dial.

While the interval stays fast, `tick()` correctly sends nothing to a socket that has not opened (`if (fast) { if (!authed) return }`). The problem starts when the watch is released before the socket opens: the owner leaves the home or Nearby terminal, or backgrounds the app, while a dial is in progress (Reconnect, an automatic retry, or the service's first dial). Then:

1. `pingEvery(PING_MS)` sets `pingMs = 25 000` and posts `restartPing()`.
2. `restartPing()` returns at once at `val authed = authedPingSocket ?: return`. The 2 s task stays scheduled on the socket that is still in its handshake.
3. The next tick reads `pingMs` as slow and takes the slow branch. `webSocket !== socket` is false, so it calls `webSocket.send(mcp:ping)`.
4. OkHttp queues that frame. `initReaderAndWriter` flushes the queue before `listener.onOpen` runs, and `onOpen` is where `OkHttpDeviceSocket` sends the `device:auth` first frame (line 954). The ping therefore reaches the hub first.
5. Both hub paths require the first frame to be `device:auth` or `device:pair`:
   - USB, `bridge.ts`: `_authenticateDevice` calls `_closeDeviceUnauthenticated`, which sends close code 1008.
   - Wi-Fi, `lan-listener.ts`: `_reject` closes the socket.

**Effect:**

- **Reconnect automatically on:** the dial fails and counts toward `STALLED_AFTER`.
- **Reconnect automatically off:** the owner's own Reconnect tap ends back in Disconnected with no explanation.

It needs a handshake longer than 2 s, which happens on slow Wi-Fi or with SYN retransmits after a wake.

`theRateAfterTheHandshakeIsTheCurrentOne` checks only `pingPlan` after `onOpen`. It never runs a tick between `pingEvery(PING_MS)` and `onOpen`, so it misses this case.

**Fix:** never send on a socket whose `onOpen` has not run, whatever the interval. Also, put a socket still in its handshake back on the full slow delay when the watch ends:

```kotlin
/** The socket whose SocketEvents.onOpen ran (auth or pairing). Nothing is pinged before it. */
@Volatile private var openedSocket: WebSocket? = null

// in connect()'s SocketEvents.onOpen, first line:
openedSocket = webSocket

private fun tick(webSocket: WebSocket) {
    if (webSocket !== openedSocket) return          // never ahead of device:auth / device:pair
    val fast = pingMs < PING_MS
    ...
}

private fun restartPing() {
    synchronized(pingLock) {
        val authed = authedPingSocket
        if (authed != null) {
            stopPing(); startPing(authed, if (pingMs < PING_MS) 0 else pingMs); return
        }
        // A socket still in its handshake, or a pairing one: its first ping is a full interval away.
        val current = socket ?: return
        stopPing(); startPing(current, pingMs)
    }
}
```

Add a test:

1. `pingEvery(FAST_PING_MS)`
2. `openAuth(...)`
3. `pingEvery(PING_MS)`
4. `pingNow()`
5. Assert `pings() == 0` before `onOpen`.

### WR-02: Nearby terminal closes itself before the binding has been read (FSB off, after recreation or process restore)

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt:158`. Also involved: `ControlPanel.kt:65` and `:77`, and `ConnectionCard.kt:68-70`.

**Issue:** `TerminalPage` runs `LaunchedEffect(state) { if (state == CardState.NotPaired) back() }`. That state comes from `connectionCard(bound, reconnecting, waiting, pairedButOff)`, and `pairedButOff` needs the panel's `binding`. The panel reads `binding` off the main thread with `produceState(null, ...)`, so it is `null` on the first frames of every new `ControlPanel` composition.

With FSB off (`bound == false`, `serviceOn == false`), those first frames give `pairedButOff == false`, and the state is `NotPaired`. This happens whenever the activity is recreated: system dark mode, font scale or density changes, or a process-death restore. The saved stack correctly brings back `[Home, Terminal]` (D-29), and then the page pops itself on its first frame. The same applies when the service is enabled but has not reconnected yet after a process restore.

D-38's FSB-off Nearby terminal page, the place where the owner unpairs with FSB off, therefore cannot survive a configuration change. The home card also shows "No terminal / No pairing is stored on this phone. / Pair" for those frames.

**Fix:** do not treat "not read yet" as "not paired". For example, pass whether the binding is known, and close only once it is:

```kotlin
// SettingsHost: TerminalPage(..., binding = binding, ...)
LaunchedEffect(state, binding != null) {
    if (state == CardState.NotPaired && binding != null) back()
}
```

A cleaner fix is to give `connectionCard` an unknown or loading input, with `!bound && binding == null` meaning "unknown". The card then draws nothing state-specific until the read lands.

## Info

### IN-01: `SettingsWrites`' lock does not cover the agent's `settings` writes, and the KDoc says it does

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt:20-22, 29-51`. Also `AgentSettings.kt:36-49, 88`.

**Issue:** The KDoc says that because `AgentSettings` "writes the whole object from the service thread", the pages read fresh under one lock. The lock is private to `SettingsWrites`, though. `AgentSettings.write` is `@Synchronized` on its own instance and also saves the whole `PhoneAppearance` or `PhoneSettings`, which writes every key.

An interleaving can therefore drop an update. Say the owner turns off `usageReports` or `wakeForAgent` while the agent sets `screenshotPx`. The agent's save can put the old owner-only value back.

Today the private-surface gate makes this practically unreachable: `ConsentActivity.showing` refuses agent calls while the panel is in front, and the owner's write finishes within milliseconds of the tap. The protection is still accidental.

**Fix:** have `AgentSettings` write only the key it changes, for example `PhoneSettings.prefs(context).edit().putInt(SCREENSHOT_PX, v).apply()`, or route it through `SettingsWrites.phone`/`look`. Then reword the KDoc.

### IN-02: The home card shows the loopback address and "USB cable" before the binding record is read

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt:79-81, 88`. Also `SettingsCopy.kt:257-260`.

**Issue:** `stored` is a `produceState(null, ...)` inside `SettingsHost`, so it restarts at `null` each time the Settings tab is entered. Until the IO read returns, `SettingsTab` gets `dial = null`. `linkOver(null)` then shows `127.0.0.1:7225 · USB cable`, both on screen and in the card's TalkBack name, even for a Wi-Fi binding.

`TerminalPage` guards against exactly this (`read = deviceId != null`); the home card does not.

**Fix:** hoist the dial and device-id read into `ControlPanel` next to `binding`, so it survives tab switches. Alternatively, leave line 2 empty until `stored != null`.

### IN-03: A pong racing a reset can publish a stale round trip after a reconnect or Unpair

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:541-544`. Also `HandsetState.kt:113-125`.

**Issue:** `accept()` computes `ms` under `roundTripLock`, then calls `onRoundTrip(ms)` after releasing it. Meanwhile `resetRoundTrip()` can run on another thread, from `connect`, `unbind` or `scheduleReconnect`, and publish `null` in between. The late `onRoundTrip(ms)` then writes the old socket's `roundTrip` and appends a beat after the reset.

The card then shows the previous connection's ms on the new one until the next pong. The CAS loop in `HandsetState.answered` does not help, because `roundTrip` and `answers` are two flows.

**Fix:** carry the generation through. Capture `connectionGeneration` with `ms` under the lock, and drop the publish if it changed. Or publish both values from inside the lock region with a reset counter.

### IN-04: KDoc claims that do not hold

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:65-69`, and `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt:54-60`.

**Issue:**

- **`onRoundTrip`:** its KDoc says it is called "on the fsb-phone scheduler thread or OkHttp's reader thread". `resetRoundTrip()` also calls it from the main thread and the observation thread (`unbind`, `shutDown`, `reconnectNow` to `connect`), while holding the client's lock.
- **`settingsWrite`:** its KDoc says pages pass "the panel's scope". Every page passes its own `rememberCoroutineScope()`. That is safe only because of `NonCancellable`.

**Fix:** reword both comments so that later edits rely on accurate lock and thread facts. For example, say that `onRoundTrip` may be called under the client's lock and must not block or take it.

### IN-05: The licence notice the user sees says "from the owner's design"

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt:110-113`

**Issue:** The Font Awesome entry's notice reads "Icons by Fonticons, Inc.: the onboarding and Settings icons, from the owner's design...". "The owner" is the project's planning term. On the Open-source licences page it reads oddly to a user.

**Fix:** for example: "Icons by Fonticons, Inc., used in the onboarding and Settings$vault. https://fontawesome.com/license/free".

### IN-06: Export logs holds the Activity inside a non-cancellable IO copy

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt:191-200`

**Issue:** `ExportLogsRow` defines `app = context.applicationContext`, but the `NonCancellable` IO block still uses `context.contentResolver` and `DebugLog.of(context)`, both on the Activity. The Activity is held until the copy finishes. That contradicts the file's own rule ("Writes and actions hold the application's context"). This was carried over from the old `ExportLogs`.

**Fix:** use `app.contentResolver.openOutputStream(uri, "wt")` and `DebugLog.of(app)`.

### IN-07: Small naming and dead-state leftovers

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt:149, 178`, and `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:90`

**Issue:**

- **Search icon name:** the search field draws `R.drawable.ic_flask`, and its KDoc calls it "the magnifier". The drawable's path is in fact Font Awesome's magnifying glass, identical to `SettingsPriceAs.html`'s, so the picture is right but the name is misleading. Help's research post also uses it.
- **Unused scroll state:** `places` still makes a `rememberScrollState()` for "Settings", which nothing reads now that `SettingsHost` gives each page its own scroll.

**Fix:**

- Rename `ic_flask` to something like `ic_magnifier`, and update `PROVENANCE.md` and the parity tests.
- Build `places` from the tabs other than Settings.

---

_Reviewed: 2026-12-23T00:47:21Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
