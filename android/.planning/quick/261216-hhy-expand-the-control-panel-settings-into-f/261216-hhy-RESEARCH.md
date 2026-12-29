# Quick task 261216-hhy: expand the control panel's Settings tab - Research

**Researched:** 2026-12-16
**Domain:** Android Compose settings screen, plus the phone service, bridge, recording and metering plumbing each setting reaches
**Confidence:** HIGH. Every claim about this repo was read at base `7616e81` in `/private/tmp/fsb-261216-hhy`, and every claim about Unit 4 was read in `/private/tmp/fsb-261216-cvu` at `490f796`. Licence facts come from the Gradle cache and from kotpass's own repo at tag `0.13.0`.

Paths are relative to `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `android/`, `vendor/`, `docs/` or `design/`. Line numbers are at `7616e81`.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01. Groups and items, in this order.** These come from the approved plan.
  1. **Appearance.** The existing controls, unchanged in behaviour: Theme, Pill position, Animated highlights, Tap ripples, and any other control the tab has today.
  2. **Connection.**
     - Paired terminal and its address, in monospace.
     - "Binding expires": the date and the days left, using the same source as the Overview Binding tile (`TokenStore.readExpiresAt()`).
     - "Reconnect automatically", on by default. When it is off, `BridgeClient` does not retry with backoff after a drop, and Overview shows a "Reconnect" button.
     - "Unpair this phone". It strips the stored secret, shuts the bridge, and marks the phone unbound. Accessibility stays on. The app routes to the pairing page, since it is no longer bound.
  3. **Sessions and storage.**
     - Record sessions.
     - Keep recordings for 7, 30 or 90 days. This replaces `RecordingStore.MAX_AGE_MS`, and the Rules tab copy shows N days.
     - Storage limit: 128, 256 or 512 MB.
     - Delete all recordings.
     - Clear app memory.
  4. **Agent and safety.**
     - "Volume down x3 kills the agent", on by default. When it is off, the service creates no `MediaSession`. The Kill Switch button and the notification's Kill action are unaffected.
     - Approval timeout. Offer only values that fit within the server's wait for a held phone action. That wait is 30 s by default at `vendor/fsb/mcp/src/tools/manual.ts:185`. Check whether the phone path overrides it. If today's 60 s approval gate already outlives the server's wait, record that as a pre-existing finding, and offer only values the server waits for.
     - Screenshot detail: two sizes, the current default and a larger one ("costs about twice the tokens"). Research what size the capture uses now and what "720 or 1080 px" should mean (short edge or long edge), and keep the Overview meter's token maths true for both.
     - "Price as": the model used to price usage. `UsageMeter` already has the hook (`PRICE_AS`, `priceAs()`, and the list of every priced model). The default is "Each agent's default model", FSB's mapping. Unknown models still cost $0.
  5. **Data and about.**
     - Reset usage metrics.
     - Notifications On/Off. If the permission was never asked, ask; otherwise open the app's notification settings. Reuse Unit 1's `NotificationAsk` exemption, so the permission screen never stops the agent.
     - Accessibility settings.
     - Open-source licences: OkHttp, AndroidX, CameraX, ML Kit barcode scanning, Kotlin, kotpass (with Okio, and any bundled library kotpass carries), Poppins (OFL), and the Font Awesome Free 6.6.0 vault glyph (CC BY 4.0).
     - The centred version line, which Unit 1 added. Keep it as the last line.
- **D-02. Storage and saving.** A new `PhoneSettings` object, with prefs `phone-settings`, sits beside the unchanged `PhoneAppearance`. Every choice goes through the existing draft and Save bar, as the tab works today and as FSB's control panel saves its settings form. The actions (Unpair, Delete all recordings, Clear app memory, Reset usage metrics) run at once after a confirm dialog, and their outcome is shown. The `phone-settings` prefs file is excluded from cloud backup and device transfer, as the other app prefs are; follow what `BackupRulesTest` expects.
- **D-03. Unit 4 is in flight.** The Vault tab (quick task 261216-cvu) is being built in other worktrees. It changes `shell/ControlPanel.kt`'s tab list, moves the icon helpers into `shell/AppIcons.kt`, and adds the vault files. To keep the later rebase small:
  - put the new Settings UI in a new file, `shell/SettingsTab.kt`;
  - in `ControlPanel.kt`, change only the Settings tab's call site and remove the old settings body;
  - leave the vault's own settings (PIN, fingerprint unlock, the agent switches, groups) in the Vault tab, not here;
  - do not touch any `shell/Vault*.kt`, `vault/*` or `PinBoxes.kt`.
- **D-04. Copy.** Short, sentence case, no emoji, FSB's control-panel wording where FSB has the same setting, and phone wording otherwise. Each action's confirm states exactly what is deleted and what stays.
- **D-05. Safety.**
  - Unpair never disables the accessibility service, and never deletes the vault or the recordings.
  - Clear app memory never touches the vault, the pairing or the recordings.
  - Delete all recordings never touches the session list the agent is recording right now in a way that crashes it; research how `RecordingStore` handles a live session.
- **D-06. Tests.**
  - JUnit beside the code: `PhoneSettings` defaults and round trip, the retention and storage-limit choices reaching `RecordingStore`, reconnect off skipping the backoff in `BridgeClient`, Volume down off creating no `MediaSession`, and Price as reaching `UsageMeter`.
  - Update `PhoneDesignTest` (it pins `PhoneSettings` defaults per the approved plan), `RecordingPlayerTest` (N days), and `BackupRulesTest`.
  - Add a `node --test` only if a server file changes.
- **D-07. Docs.** Add a README paragraph listing the Settings groups. In `android/DEVICE-GAP.md`, add a dated section with the checks still to make on a phone.
- **D-08. Rules.**
  - Commit messages: `feat|fix|test|docs(quick-261216-hhy): <plain sentence>`.
  - No Co-Authored-By or any other trailer.
  - Never write the substring made of "data" followed by "Sync". No emoji. No QUERY_ALL_PACKAGES.
  - Do not touch `indicator/OverlayBadge.kt`.
  - Never `git add -A`.
  - Nothing is run on a phone, and no adb.
  - Gradle can report the test task as up to date when only files the tests read from the repo change. Use `--rerun-tasks` for any run you rely on.
- **D-09. Size.** Three self-contained tasks, each run by its own fresh executor. The research suggests the split.

### Claude's Discretion

CONTEXT.md has no Discretion section. Where the decisions are silent, this research makes a recommendation and marks it. The main ones:
- the approval-timeout values;
- what "720 / 1080 px" measures;
- whether Delete all recordings also removes the journal rows;
- how the ML Kit notices are carried;
- the exact copy.

### Deferred Ideas (OUT OF SCOPE)

CONTEXT.md has no Deferred section. By D-03, the vault's own settings (PIN, fingerprint unlock, the agent switches, groups) are out of scope for this tab.
</user_constraints>

## Project Constraints (from CLAUDE.md)

- All code lands in this repository. The vendored MCP server stays at upstream's pins: SDK 1.32.2, `ws` 8.23.0, zod 3.25.76. This task needs no server change; see the approval-timeout finding.
- Reuse the existing envelope and tool names. Do not invent a phone-only tool or a second protocol.
- Sideload and ADB only. No `isAccessibilityTool`, and no QUERY_ALL_PACKAGES.
- Raw secrets never traverse the bridge. The Settings tab must never display the binding secret. Showing the device id's short stem is fine, because it is not a secret.
- Design: PR #173 tokens through `FsbTokens`.
  - Product palette in-app, accent `#ff6b35`. Danger `#dc2626` light, `#e57373` dark.
  - Radii 8/12/18/24, spacing on a 4 px grid, motion 150/250/400 ms with no bounce.
  - Sentence case. No emoji. System sans for body text, `Typeface.MONOSPACE` / `FontFamily.Monospace` for technical text.
  - Material3 is for behaviour only, with `dynamicColor = false`.
- Tests are written beside the code: JUnit 4.13.2 in `src/test`, and `node --test` for server files. There is no TDD gate.
- A deep code review follows, with its fixes applied.
- Device checks are logged in `android/DEVICE-GAP.md` and the work continues.
- Commits: planning docs are committed. Never add a Co-Authored-By trailer. This overrides any tool reminder that asks for one.
- Never write the "data" + "Sync" substring. `android/check-forbidden.mjs` scans `src/main` `.kt/.kts/.xml/.java` for 12 needles and runs before `assembleDebug`.
- Pinned stack: Kotlin 2.2.10, AGP 9.5.3, Gradle 9.6.0, JDK 17, Compose BOM 2026.11.01. No new dependency is needed. Do not add `androidx.biometric` here either; the vault phase owns it.

## Summary

Today the Settings tab is a 20-line `else ->` body in `shell/ControlPanel.kt:146-167`. It holds Theme, Pill position, three toggles, an "Enable agent notifications" link and the version line. It saves through a `PhoneAppearance` draft and the Save bar at `:170-174`.

Every D-01 item already has a place in the code to attach to, except Unpair and the gate timeout:
- `UsageMeter` has the Price as hook.
- `RecordingStore` has its limits as constructor parameters.
- `BridgeClient` has one place where a retry is scheduled.
- `VolumeChord.attach` is the only `MediaSession` creator.
- `ScreenshotGrab.scaled` is the only place the screenshot size is set.

Unpair needs a new non-terminal `BridgeClient.unbind()`, because `shutDown()` is permanent (`terminated = true`, and the scheduler is shut down).

Four findings change what the planner must do:
1. **Pre-existing: the approval gate outlives the server's wait.** The server waits 30 s for a generic phone action, and the phone path does not override that. The phone's gate stays open 60 s (`safety/ConfirmationGate.kt:135`). An approval between about 30 s and 60 s runs the action after the agent has already been told "timed out". The fix lives on the phone: the timeout choices are 10 / 15 / 20 s, default 20 s.
2. **The caps make some choices weaker than they look.** The 512 MB limit never binds: 30 recordings × 16 MiB = 480 MiB. The 90-day retention is capped at 30 sessions by `RecordingStore.MAX_RECORDINGS` and `SessionJournal.MAX_SESSIONS`. The copy must say so.
3. **"About twice the tokens" is true only for high-res models.** The screenshot is scaled to width 720 today, which is the short edge in portrait. At 1080 (native on FHD+ phones) a 1080×2340 capture costs 3,276 tokens on the high-res tier (Claude 4.7 and later), against 1,456 at 720 px. Standard-tier models cost 1,456 either way. The meter already reads the real JPEG size, so it stays true with no change.
4. **D-02's backup sentence is inaccurate.** `phone-appearance`, `phone-usage`, `app-access` and `handset` are *not* excluded today. `phone-settings` should be excluded anyway, as D-02 asks. The app also has `allowBackup="false"`.

**Primary recommendation:** Split the work into three tasks:
1. Plumbing and stores, with their JUnit tests.
2. `SettingsTab.kt` and the small edits in ControlPanel and ConsentActivity.
3. Licences and docs.

In `ControlPanel.kt`, keep the `else -> {` line and the save bar textually unchanged, so the rebase on Unit 4 merges cleanly.

## Architectural Responsibility Map

| Capability | Primary tier | Secondary tier | Rationale |
|------------|-------------|----------------|-----------|
| Settings form, draft, Save bar, confirms | Phone UI (`ConsentActivity` Compose, `shell/SettingsTab.kt`) | Phone storage (prefs) | The draft lives in composition; Save writes the prefs |
| Persisted choices | Phone storage (`phone-settings` prefs, `PhoneSettings`) | Phone storage (`phone-usage` prefs for Price as) | One process: the service and the activity read the same prefs |
| Reconnect policy, Unpair, Reconnect now | Phone service (`BridgeClient` inside `PhoneAccessibilityService`) | Phone storage (`fsb-device-session`) | The socket lives in the accessibility service |
| Retention and storage limits, Delete all | Phone service (`RecordingStore`, `SessionRecording`, `SessionJournal`) | Phone storage (`files/recordings`, `phone-sessions.json`) | The live take is protected in the service |
| Clear app memory | Phone service (`PackageMemory`) | Phone storage (`package-memory.tsv`) | The service holds the in-memory copy |
| Volume down x3 | Phone service (`MediaSession` from `VolumeChord`) | - | Only the service creates it |
| Approval timeout | Phone service (`ConfirmationGate.process`) | Phone UI (`ConfirmationActivity` timer) | The gate refuses late answers |
| Screenshot detail | Phone service (`ScreenshotGrab.grab`) | Phone storage (meter reads the JPEG size) | Capture happens in the service |
| Price as, Reset usage | Phone storage (`UsageMeter`, `phone-usage`) | Phone UI (meter on Overview) | The meter is process-wide |
| Server wait for held actions | MCP server (`vendor/fsb/mcp`) | - | Unchanged. The phone adapts to it |

## Standard Stack

### Core (all already in `android/app/build.gradle.kts`; nothing new)

| Library | Version | Purpose here | Why |
|---------|---------|--------------|-----|
| Compose BOM / material3 | 2026.11.01 | `AlertDialog`, `Switch`, `TextButton`, `NavigationBar` behaviour | Already the shell's UI. Colours come from `FsbTokens` via `ProductUi.kt` |
| activity-compose | 1.13.0 | `LocalActivity`, `rememberLauncherForActivityResult` if needed | Already present |
| core-ktx | 1.19.1 | `edit {}` on prefs | Already present |
| OkHttp | 5.5.1 | `BridgeClient` socket (unchanged API) | Already the bridge |
| JUnit | 4.13.2 | Tests beside the code | Project rule |
| org.json | 20240303 (test only) | JSON in tests | Already present |

### Alternatives considered

| Instead of | Could use | Tradeoff |
|------------|-----------|----------|
| Hand-written licence list in Kotlin | Google `oss-licenses-plugin` / `play-services-oss-licenses` | Adds a Play Services runtime library and a Gradle plugin outside the pinned stack. The list is about 12 entries; a test keeps it in step with `build.gradle.kts`. Rejected. |
| Hand-written licence list | `com.mikepenz.aboutlibraries` | A new dependency and plugin outside the pinned stack. Rejected for the same reason. |
| Jetpack DataStore for `phone-settings` | SharedPreferences | Every other prefs file here is SharedPreferences, and the tests use `MemoryPrefs`. DataStore would be a new dependency. Rejected. |

**Installation:** none.

## Package Legitimacy Audit

This task installs no external package, so slopcheck was not run.

| Package | Registry | Age | Downloads | Source repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| (none) | - | - | - | - | - | No install |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Findings by D-01 item

### 1. Appearance (unchanged behaviour)

- **What it touches.** `shell/ControlPanel.kt:146-167` holds the whole Settings body:
  - Theme `Choice` and `PillPositionPicker` (:147-152);
  - the "Animated action highlights", "Tap ripples" and "Record sessions" toggles (:153-157);
  - "Enable agent notifications" (:158-163);
  - the version line (:164-166).
- **Storage.** `shell/PhoneAppearance.kt` holds `data class PhoneAppearance(theme="System", pillPosition="top", highlights=true, ripples=true, recording=true)`, in prefs `phone-appearance`. The `appearance()` composable listens for pref changes.
- **Who reads it.**
  - The service: `PhoneAccessibilityService.kt:771` and `:853`, for `recording`.
  - `OverlayBadge`. Do not touch it.
  - `ConfirmationActivity:109`, `ConsentActivity:125`, `ProductUi:47` and `RecordingPlayer:212`.
- **Change.** Move these controls into `SettingsTab.kt` under an "Appearance" header, with the same labels and draft fields.
  - "Record sessions" moves to the Sessions and storage group but stays stored in `PhoneAppearance.recording`. Its readers are unchanged, and `PhoneDesignTest:28` keeps pinning `PhoneAppearance("System","top",true,true,true)`.
  - The old "Enable agent notifications" link is replaced by item 5's Notifications switch.
  - `PendingCard`'s own "Enable agent notifications" button in the Rules tab stays.
- **FSB wording, from `control_panel.html` at pin `83b9b3ba`.**
  - "Theme", hint "System follows your operating system appearance."
  - "Pill position".
  - "Animated Action Highlights", which in sentence case is the existing "Animated action highlights".
  - FSB groups its advanced settings under sub-headers: Appearance, Execution & Limits, Automation Behavior, Privacy & Developer, Consent & Audit. Phone headers in the same style fit.

### 2. Connection

**What is stored.** `bridge/TokenStore.kt` reads `fsb-device-session` (`KillSwitch.SESSION_FILE`) with:
- `readSecret()`;
- `readDeviceId()`;
- `readExpiresAt()`;
- `readDial()` (the URL the phone dials);
- `readPurpose()`;
- `readFingerprint()` (Wi-Fi only).

No terminal name is stored. `HandsetState.agent` is always `ConsentCopy.agentLabel` ("Nearby terminal").

**Paired terminal and address.**
- Show `HandsetState.agent`, then the transport derived from `readDial()`:
  - `ws://127.0.0.1:7225` means "USB cable" (adb reverse);
  - `wss://<lan>:7227` means "Same Wi-Fi".
- Show the URL itself in monospace.
- Read it off the main thread, keyed on `HandsetState.bindingVersion`.
- Optional (Open question 4): show the name the terminal lists the phone under in `list_browsers`. It is `android-` plus the first 8 characters of the compacted device id: lowercase, `[a-z0-9]` only. The server's `browserKeyStems` grows the stem to 12/16/24 characters on a collision, so label it "usually".

**Binding expires.**
- Reuse `OverviewCopy.bindingValue(expiresAt, hasSecret, now)` ("59 d", "5 h", "Expired", "-") and `OverviewCopy.bindingCaption(...)` ("until 14 Feb") at `shell/OverviewCopy.kt:63-74`.
- ControlPanel already has `binding: Pair<Long?, Boolean>?` (:102-104) and the single panel clock `now` (:107). Pass both into `SettingsTab`.
- `ShellScreenTest:197` pins "one clock for the panel": exactly 2 `System.currentTimeMillis()` before `private fun Sessions(`. A second clock in `SettingsTab.kt` would not break that count, but passing `now` keeps the rule.

**Reconnect automatically (default on).**
- **Today.** `bridge/BridgeClient.kt`:
  - `backoffMs = [2000, 4000, 8000, 16000, 30000]` (:83).
  - On a close, `onClosed` (:273-281) calls `endSession()` and then `scheduleReconnect()` (:370-389). That sets `dropped`, stops the ping, counts `failedReconnects`, calls `onReconnectStalled` at `STALLED_AFTER = 5`, and schedules `openAuth` after the backoff, guarded by generation, `terminated` and `reconnectAuth().ok`.
- **Change.**
  - Add `var autoReconnect: () -> Boolean = { true }` and `var onReconnectSkipped: () -> Unit = {}`.
  - In `scheduleReconnect()`, right after `stopPing()`, add `if (!autoReconnect()) { reconnectTask?.cancel(false); reconnectTask = null; onReconnectSkipped(); return }`. Place it before `failedReconnects += 1`, so a skipped retry neither counts toward the stall nor sets `unreachable`.
  - Add `internal val reconnectScheduled: Boolean get() = reconnectTask?.isDone == false`, so tests need no sleep.
  - Add `@Synchronized fun reconnectNow(): Boolean`. It returns false when terminated, not dropped, or `!reconnectAuth().ok`. Otherwise it reads the device id, secret and purpose the way the scheduled task does, then calls `openAuth`.
  - A failed manual attempt goes through `onClosed`, then `scheduleReconnect`, then the skip again, so the Reconnect button simply comes back.
- **Wiring.** In the service's `val bridge by lazy` (:210-285):
  - `client.autoReconnect = { PhoneSettings.read(this).reconnect }`.
  - `client.onReconnectSkipped = { HandsetState.waiting.value = true; refreshNotification() }`.
  - Clear `waiting` in `onAuthSocketOpened`, in `HandsetState.paired`, in `stop` and in the new `unpaired`.
- **Overview.**
  - Inside `Overview`, collect `HandsetState.waiting`. This avoids changing its signature, which Unit 4 changes.
  - When `reconnecting && waiting`, show `OverviewCopy.DISCONNECTED` ("Disconnected. Reconnect automatically is off.") and `Primary("Reconnect")`. The button calls `PhoneAccessibilityService.active?.reconnectNow()` on `Dispatchers.IO`.
  - `overviewStatus` (`shell/ShellScreen.kt:29`) gains `waiting: Boolean = false`, returning "Disconnected" before "Reconnecting".
  - `notificationState` (`indicator/AgentNotifier.kt:17`) gains the same default parameter. Without it, the notification would claim "Reconnecting to terminal" while nothing retries.
- **Scope.** This applies only to retries after a drop. The first connect at service start (`onServiceConnected`, `reconnectAuth` then `openAuth`) still runs; see Open question 10.
- **Pre-existing, not for this task.** `connect()` sets `backoffIndex = 0` (:287) on every attempt, including the scheduled retries. Every retry therefore waits 2 s, and the 4 / 8 / 16 / 30 s steps never happen. `BridgeClientTest:107` pins only the list. Record it in the summary as a finding. Do not change it here.

**Unpair this phone.**
- **Why not the existing calls.**
  - `KillSwitch.revoke(filesDir, disableSelf)` (`indicator/KillSwitch.kt:19-29`) strips only the `secret=` line and keeps `deviceId`, `expiresAt`, `dial`, `purpose` and `fp`.
  - `stopAgent()` (service :1159-1180) is the Kill path. It sets `selfDisabled` and calls `stills.halt()` (permanent for the instance), `bridge.shutDown()` (permanent), `disableSelf()` and `stopSelf()`. Unpair must use none of these.
- **New `BridgeClient.unbind()` (synchronized).**
  - Cancel `reconnectTask` and `stopPing()`.
  - If `socket != null && !dropped`, call `endSession()` once.
  - Set `dropped = true`, `connectionGeneration += 1`, take `socket` and set it null, then `close(1000, "unpaired")` on the old socket.
  - Reset `failedReconnects = 0` and `backoffIndex = 0`.
  - Do not set `terminated` and do not shut the scheduler down, so a later pairing scan works on the same client.
  - `onClosed` returns early because `webSocket !== socket`, so no retry is scheduled.
- **New service method `unpair()`**, placed right after `deleteSession` (:877-880), away from Unit 4's hunks at ~:600 and ~:1182:
  1. `KillSwitch.revoke(filesDir)`, with no `disableSelf`.
  2. `File(filesDir, PendingPair.FILE).delete()`.
  3. `gestureSink.cancelInFlight()`.
  4. `bridge.unbind()`. Its `endSession`, through `onDisconnected`, already cancels the gate, disconnects the vault and capabilities, and closes or graces the session.
  5. `closeSession()`, `runs.clear()`, `recentApps.clear()`.
  6. `HandsetState.unpaired(this)`.
  7. `badge.endSession()` and `badge.refresh()`. These are calls into OverlayBadge; its file is not edited.
  8. `refreshNotification()`. The notification shows "Waiting for pairing".
- **Never** touch `selfDisabled`, `disableSelf`, `stopSelf`, `stopForeground`, `stills.halt`, the recordings, the vault or app memory.
- **With the service off,** `SettingsTab` does the revoke, the pending-file delete and `HandsetState.unpaired` itself.
- **New `HandsetState.unpaired(c)`.** Sets `bound`, `reconnecting`, `unreachable`, `pairFailed` and `waiting` false, and `bindingVersion += 1`. It does not write `stopped` and does not call `.clear()`; `NotificationAskTest` forbids `.clear()`.
- **Routing.**
  - `ConsentActivity.Shell()` keeps `var panel by rememberSaveable` (:140). `shellScreen(stopped, qr, bound, panel)` (`ShellScreen.kt:11-16`) shows the panel when `bound || panel`.
  - If the owner opened the panel before pairing, `panel` is still true, and Unpair would land on the unpaired panel, not the pairing page.
  - Add one line after :146: `LaunchedEffect(bound) { if (bound) panel = false }`. It is a no-op while bound, and it makes the next unbound frame the pairing page.
  - Leave the `ControlPanel(...)` call at :164 alone; Unit 4 rewrites it.
- **The server side.** The terminal keeps the binding and lists the phone under `otherDevices` as `not_connected` until `node vendor/fsb/mcp/build/index.js pair --phone --forget <name>` (`docs/android-distribution.md:119,159,163`). The phone cannot authenticate without the secret, so this is cosmetic. Say it in the confirm text (Open question 4).

### 3. Sessions and storage

**Record sessions.** Keep `PhoneAppearance.recording` and only move the toggle. FSB's wording is "Record pages for video playback"; keep the phone's "Record sessions", which the Rules copy refers to.

**Keep recordings for 7 / 30 / 90 days, and Storage limit 128 / 256 / 512 MB.**
- **Today.** `record/RecordingStore.kt:21-28` is the constructor `(root, now, maxRecordingBytes = 16 MiB, maxTotalBytes = 256 MiB, maxRecordings = 30, maxAgeMs = 30 d)`, with the constants at :140-150.
  - The service builds one store at :118 and shares it between `stills` (`SessionRecording`, :124) and `deleteSession`.
  - `sweep(keep, protect)` (:64) runs at service connect (:386, `stills.sweep { journal ids }`) and after each finished take (`SessionRecording.kt:168`).
  - `sweep` deletes, in order: unprotected directories with no journal row; directories with no timeline; directories older than `maxAgeMs` by `timeline.lastModified`. Then it deletes the oldest until the size and count limits hold. Live (protected) takes count toward the limits but are never deleted.
- **Change.** Make `maxTotalBytes` and `maxAgeMs` suppliers: `() -> Long = { MAX_TOTAL_BYTES }` and `{ MAX_AGE_MS }`. Keep the constants as the defaults. The service passes `{ PhoneSettings.read(this).storageBytes }` and `{ PhoneSettings.read(this).retentionMs }`.
  - `RecordingStoreTest.store()` builds `RecordingStore(root(), { time }, recording, total, count, age)`, which becomes `{ total }` and `{ age }`. That is a one-line edit.
  - `theLimitsAreTheOnesTheOwnerApproved` keeps pinning the constants.
  - `SessionRecordingTest` passes only the first three arguments and is unaffected.
- **Apply at once.** When either value changes, the service sweeps (`stills.sweep { recorder.journal?.ids().orEmpty() }`), so a lower limit takes effect without waiting for the next take.
- **Caps that bind regardless.**
  - `SessionJournal` keeps only the last 30 rows (`MAX_SESSIONS`), and `RecordingStore` keeps at most 30 recordings. So 90 days means "up to 30 sessions, for up to 90 days".
  - 30 × 16 MiB = 480 MiB < 512 MiB, so the 512 MB choice cannot bind with today's per-recording cap.
  - Copy: "At most 30 sessions are kept." The planner should not raise `MAX_RECORDINGS` without the owner.
- **Rules copy** (`ControlPanel.kt:405`).
  - Replace the literal with `PlaybackCopy.kept(days)` in `shell/PlaybackCopy.kt`. It returns "Screenshots of each agent action are kept on this phone for N days. Turn off Record sessions in Settings to stop."
  - `Rules()` reads `phoneSettings().retentionDays`.
  - `RecordingPlayerTest:75` changes to assert `PlaybackCopy.kept(30)` equals the old sentence, `kept(7)` and `kept(90)`, and that ControlPanel contains `PlaybackCopy.kept(`.
- **Docs.** Update `docs/phone-capabilities.md:26` ("256 MiB, 30 sessions and 30 days") and `:32` ("reach 30 days").

**Delete all recordings.**
- **The live session.** `record/SessionRecording.kt` keeps the current `Take` and a `unsaved` set (:54) of live ids that a sweep must protect (`sweepNow`, :190-193, holds `synchronized(this)` while it picks and deletes).
  - If a live take's directory were deleted, its `Writer.writeBytes` would throw `IOException`, `add` would return null and write a misleading LIMIT slate, and `save` would fail. There is no crash, but the live recording would be silently lost.
- **Change.**
  - `RecordingStore.deleteAll(protect: Set<String>): Int` (`@Synchronized`) deletes every recording directory not in `protect` and returns the count.
  - `SessionRecording.deleteAll(): Int` runs `synchronized(this) { store.deleteAll(unsaved.toSet()) }` on the same worker the sweep uses, or directly, since it is synchronized.
  - `SessionJournal.deleteAll()` clears the stored `records` and persists, keeping `active` and `openId`. The running session then still saves its row when it finishes.
  - Service `deleteAllSessions(): Int` calls both, after `deleteSession`.
  - **With the service off,** the Sessions tab already says "Turn FSB on in Accessibility to list recorded sessions." Delete all then works on the files directly: `RecordingStore(File(filesDir, "recordings")).deleteAll(emptySet())` and `SessionJournal(File(filesDir, "phone-sessions.json")).deleteAll()`. No take can be live then.
- **Rows too.** Delete all also removes the journal rows, mirroring the per-row Delete at :877-880, which removes both (Open question 2).

**Clear app memory.**
- **Today.** `record/PackageMemory.kt` is at `filesDir/package-memory.tsv` (service :144), with a `.new` temp file and `MAX_ENTRIES` 500. The agent reads it through `search_memory` (`mcp:search-memory`) and `get_memory_stats` (`mcp:get-memory`), service :1064-1071.
- **Change.** Add `const val FILE = "package-memory.tsv"` and `@Synchronized fun clear()`, which clears `visited` and `entries` and deletes the file and its `.new`. The service's `clearMemory()` calls it.
  - With the service off, delete the two files directly.
  - `PackageGuides` is static and stays.
  - D-05: clearing never touches `fsb-device-session`, the vault files or `recordings`.

### 4. Agent and safety

**Volume down x3 kills the agent (default on).**
- **Today.**
  - `indicator/VolumeChord.kt`: `attach(context)` creates `MediaSession(context, "fsb-agent")`, sets PLAYING and active, and `note()` counts 3 presses within 800 ms.
  - The service attaches unconditionally at :472-473 and releases in `onDestroy` (:659-660).
- **Change.**
  - Add a small pure holder, for example `internal class Attached<T : Any>(private val attach: () -> T, private val release: (T) -> Unit) { fun apply(on: Boolean) }`. It attaches once when on, releases when off, and never attaches twice.
  - The service builds it with `{ VolumeChord { stopAgent() }.attach(this) }` and `{ it.release() }`, and calls `apply(PhoneSettings.read(this).volumeKill)` at :472 and on every settings change. `onDestroy` calls `apply(false)`.
  - The test (IndicatorTest, or a new `VolumeKillTest`) counts attach calls: off attaches 0 times; on, on attaches once; on then off releases once.
- **Settings change.** The service registers an `OnSharedPreferenceChangeListener` on `phone-settings` in `onServiceConnected` and unregisters it in `onDestroy`.
  - Keep the listener in a **field**. SharedPreferences holds listeners weakly.
  - The listener re-applies the Volume holder and sweeps when a storage choice changed.
- **Copy.** `OverviewCopy.KILL_SWITCH_CAPTION` ("... Volume down ×3 does the same.") is pinned by `ShellScreenTest:113` (KillSwitchButton must contain that constant) and by `OverviewCopyTest:150`.
  - Keep the constant.
  - Add `KILL_SWITCH_CAPTION_NO_CHORD` without that sentence, chosen inside `KillSwitchButton` with `if (phoneSettings().volumeKill) OverviewCopy.KILL_SWITCH_CAPTION else OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD`. The button text then still contains the pinned constant.
  - README:295 needs "(unless turned off in Settings)".
  - ShellScreenTest's "gone" list forbids `"Vol − ×3"` in ControlPanel.kt only; the new label lives in SettingsTab.kt.

**Approval timeout: the pre-existing finding.**
- **Server.**
  - `vendor/fsb/mcp/src/tools/manual.ts:185` reads `const timeout = LONG_TIMEOUT_TOOLS.has(toolName) ? 150_000 : 30_000;`, with 150 s only for `fill_sheet` and `read_sheet`.
  - `agent-bridge.ts:398-402` passes that timeout to `phoneHook`.
  - `phone/adapt.ts:262-263` passes it unchanged for `mcp:execute-action`.
  - `bridge.ts:853` defaults `sendAndWait` to 30 s.
  - **There is no phone override.** [VERIFIED: codebase read]
  - Tools with their own waits are already safe: `fill_credential` and `use_payment_method` wait 42 s on the server (`parity-tools.ts`) against `VaultController.FILL_TIMEOUT_MS = 40_000`, and `invoke_capability` waits 40 s against `CapabilityController.APPROVAL_MS = 35_000`.
- **Phone.**
  - `safety/ConfirmationGate.kt:135` sets `TIMEOUT_MS = 60_000L`, used by `isPending` (:33), `refresh` (:37) and `close` (:73).
  - `shell/ConfirmationActivity.kt:57` closes the sheet after `TIMEOUT_MS`.
- **Effect.** A held generic action approved between about 30 s and 60 s:
  1. still runs on the phone;
  2. after the agent was already told "timed out after 30000ms";
  3. sends a result nobody waits for;
  4. while an agent retry in that window gets `confirmation_pending`.
  This is a real safety and UX defect today, independent of this task. Record it in the SUMMARY as pre-existing.
- **Margin.** Under 1 s passes between the server's send and the gate opening. After approval, up to 1.5 s of foreground wait, plus the action, plus `SettledWait.MAX_MS` 3 s, must fit before 30 s. 30 − 1 − 1.5 − 3 leaves about 24 s for the owner.
- **Recommended choices.** 10 / 15 / 20 s, default 20 s (Open question 1). Changing the default from 60 s to 20 s is a behaviour change the owner should confirm.
- **Change.**
  - `ConfirmationGate` gains `var timeoutMs: () -> Long = { TIMEOUT_MS }`.
  - `open()` captures the value into a per-prompt `openTimeout`, so a Save during an open prompt does not move its deadline.
  - `isPending`, `refresh` and `close` use `openTimeout`.
  - Add `fun remainingMs(): Long`.
  - `ConfirmationActivity:57` uses `gate.remainingMs()`.
  - The service sets `ConfirmationGate.process.timeoutMs = { PhoneSettings.read(this).approvalMs }`.
  - Change `TIMEOUT_MS` to `20_000L`, the new default and fallback. `ConfirmationGateTest` uses the constant, so its tests follow; add a test that a supplier value is captured at open.
- The server stays unchanged, so no `node --test` is needed.

**Screenshot detail (720 or 1080).**
- **Today.** `act/ScreenshotPolicy.WIDTH = 720` (:4). `act/ScreenshotGrab.scaled()` (:148-164) scales to **width** 720, keeping the aspect ratio, for both:
  - the agent capture (`grab`, JPEG q70);
  - the recording stills (`still`, WebP q60).
  It also upscales a narrower screen.
  - Portrait width is the short edge. Landscape 2340×1080 becomes 720×332 today, which is a blurry capture.
  - Tap coordinates use real screen pixels (`viewport()`), never screenshot pixels, so the scale never affects taps.
- **Meaning.** Treat "720 / 1080" as the **short edge**, and never upscale: `target = min(short, setting)`, scale both edges by `target / short`.
  - Portrait is unchanged at 720.
  - Landscape becomes 1560×720 instead of 720×332. That is a fix, and it costs more tokens in landscape. Say so in the device gap.
  - 1080 equals native resolution on FHD+ phones such as the S24 Ultra's default FHD+ mode. [ASSUMED for that device's current display mode]
- **Only the agent capture** takes the setting. Thread `width` through `grab(..., shortEdge: Int = ScreenshotPolicy.WIDTH)`, then `send`, then `scaled`. The service's `perception.captureSink` (:392-396) passes `PhoneSettings.read(this).screenshotPx`. Stills stay at 720 to keep recordings under their 16 MiB cap.
- **Token maths (meter unchanged).**
  - `UsageMeter` reads the real JPEG size (`jpegBounds`) and applies `VisionTokens.resized` per tier, so it stays true for both sizes.
  - 720×1560: 1,456 tokens on both tiers.
  - 1080×2340: 3,276 tokens on the high-res tier (39×84 patches), 1,456 on the standard tier, which resizes it down.
  - The plan's 1600 / 2400-tall examples: 1,508 / 1,456 and 3,354 / 1,456.
  - So "costs about twice the tokens" (2.2×) holds for high-res models (Claude 4.7 and later, `tierFor`) and is false for standard-tier models. Copy: "Sharper. Costs about twice the tokens on models that read high-res images."

**Price as.**
- **Today.** `record/UsageMeter.kt`:
  - `PREFS = "phone-usage"`, `PRICE_AS = "priceAs"` (:400).
  - `priceAs()` (:353) and `setPriceAs(model?)` (:357-362) trim, remove on blank and bump `changes`.
  - The constructor loads `priceAsModel` from the store (:283).
  - `knownPriceAs()` (:364) uses it only when `pricing.rate(it) != null`. Unknown models fall through to the client default, or `UNKNOWN` at $0.
  - Pricing is applied **at count time**: buckets are keyed by the model in effect. History is not repriced.
  - `pricing.models()` returns 37 models (30 asset + 7 supplement), too many for chips: use a dialog with a radio list. `OverviewCopy.modelName(id)` gives the display names.
  - `UsageMeter.install(context)` must run off the main thread (:420-424), and `ShellScreenTest` forbids `remember { UsageMeter.install(`.
- **Change.**
  - The draft carries `priceAs: String?`. `savedSettings()` reads the `priceAs` key straight from `phone-usage` prefs, with a listener filtered to `key == PRICE_AS`, because the meter updates that file on every request.
  - Save calls `UsageMeter.current?.setPriceAs(x)`. If the meter is not installed yet, Save writes the prefs key, and the meter loads it at install.
  - The dialog installs the meter on `Dispatchers.IO` to list the models.
  - The first row is "Each agent's default model" (null).
  - The hint: "Applies to calls from now on. A model with no price costs $0."
  - Test: `UsageMeterTest` already covers `setPriceAs`. Add a test that a draft save reaches `priceAs()` and the next `inbound` is priced at that model.

### 5. Data and about

**Reset usage metrics.** No reset exists today.
- Add `@Synchronized fun reset()` to `UsageMeter`. It removes every `d/<date>/<model>` key and the in-memory buckets, pending and `lastModel`. It keeps `PRICE_AS` and bumps `changes`, so Overview recomposes.
- `UsageStore` already has `remove(keys)`.
- Test: counts go to zero, `priceAs()` survives, and `version` moves.
- FSB's wording is "Clear Analytics Data". Confirm in phone wording.

**Notifications On/Off.**
- **Today.** `shell/NotificationAsk.kt`: `PREFS = "handset"`, `ASKED_KEY = "notificationsAsked"` (:22), `OPEN_MS` 10 min (:25), `due(...)` (:27) and `open(...)` (:34).
- `ConsentActivity.askForNotificationsIfDue()` (:192-209) is heavily pinned by `NotificationAskTest`. The flag is written, then `notificationAskOpenedAt`, then the launch, all inside that function.
- The service reads `ConsentActivity.awaitingNotificationPermission` (:609, :1187) to exempt the permission controller from the no-go stop.
- **Change.** Add a new `internal fun askForNotificationsFromSettings()` to ConsentActivity, leaving the pinned function untouched. It:
  1. writes `ASKED_KEY`;
  2. sets `notificationAnswered = false` and `notificationAskOpenedAt = SystemClock.elapsedRealtime()`;
  3. launches `notificationAsk` in try/catch, resetting `openedAt` on failure.
- **Decision.** A pure function `NotificationAsk.fromSettings(sdk, granted, askedBefore): Ask|OpenSettings`:
  - ask when `sdk >= 33 && !granted && !askedBefore`;
  - otherwise open `Settings.ACTION_APP_NOTIFICATION_SETTINGS` with `EXTRA_APP_PACKAGE`.
- `SettingsTab` gets the activity through `LocalActivity.current as? ConsentActivity`.
- The switch shows `areNotificationsEnabled()`, re-read on `ON_RESUME`. It is **not** part of the draft, because it acts at once.
- The Settings app (`com.android.settings`) is not on the no-go list, so opening it does not stop the agent. [VERIFIED: codebase grep of `NoGoList`]

**Accessibility settings.** `Secondary("Accessibility settings")` opens `Settings.ACTION_ACCESSIBILITY_SETTINGS`. Turning the service off there is the owner's choice. The Kill path is separate.

**Open-source licences.** See the licence inventory below. Show them in an `AlertDialog` with a scrollable list. Each row has the name, version, licence and copyright, and tapping a row shows the licence text from `assets/licenses/`.

**Version line.** Move the exact `Text("▽" + remember { ...versionName... }, ...)` (:164-166) to the end of `SettingsTab`. `PhoneDesignTest.theVersionIsCentredWithNoSpaceAfterTheGlyph` (:42-50) reads ControlPanel.kt: repoint it to `SettingsTab.kt`, and assert ControlPanel no longer contains it.

## Licence inventory (from `android/app/build.gradle.kts` and the Gradle cache)

| Component | Version | Licence | Copyright / notice | Source |
|-----------|---------|---------|--------------------|--------|
| Kotlin stdlib | 2.2.21 resolved | Apache 2.0 | JetBrains s.r.o. and Kotlin Programming Language contributors | build resolution noted in CLAUDE.md |
| AndroidX (Compose BOM 2026.11.01: ui, material3; activity-compose 1.13.0; core-ktx 1.19.1; lifecycle etc. transitively) | as listed | Apache 2.0 | The Android Open Source Project | POMs |
| CameraX camera2 / lifecycle / view | 1.7.0 | Apache 2.0 | The Android Open Source Project | POMs |
| kotlinx-coroutines (transitive, used by the shell) | resolved | Apache 2.0 | JetBrains s.r.o. | [ASSUMED version; read from the dependency report at execution] |
| OkHttp | 5.5.1 | Apache 2.0 | Square, Inc. | POM |
| Okio | 3.18.1 | Apache 2.0 | Square, Inc. | POM |
| **RE2/J** `com.google.re2j:re2j` | 1.9 | Go licence (BSD-3-Clause style) | The Go Authors | build.gradle.kts. **Missing from D-01's list** |
| ML Kit barcode scanning (bundled) | 17.3.0 | ML Kit Terms of Service (https://developers.google.com/ml-kit/terms) | Google LLC. Its AAR ships `third_party_licenses.txt/.json` covering 98 libraries (TensorFlow, OpenCV, Protocol Buffers, zlib and others). They are not merged into the APK | Gradle cache AAR |
| play-services-basement and friends (ML Kit transitive) | 18.4.0 etc. | Android Software Development Kit License / ML Kit terms | Google LLC | POM |
| kotpass | 0.13.0 | MIT | "Copyright (c) 2021 Denis T." | gh, tag 0.13.0 |
| - Bouncy Castle ports bundled in kotpass (Argon2Engine, Blake2bDigest, ChaCha, Salsa20, Twofish) | 2021 | Bouncy Castle Licence (MIT style) | "Copyright (c) 2000-2021 The Legion Of The Bouncy Castle Inc." | gh, tag 0.13.0 |
| - Apache Commons Lang (`org.apache.commons.lang3`, unrelocated) | 3.17.0 | Apache 2.0, with NOTICE | "Apache Commons Lang Copyright 2001-2024 The Apache Software Foundation" | kotpass jar |
| - Kotlin Xml Builder (`org.redundent.kotlin.xml`, unrelocated) | 1.9.3 | Apache 2.0 | redundent | kotpass jar |
| Poppins 100 and 900 | as vendored | SIL OFL 1.1 | "Copyright 2020 The Poppins Project Authors" (`design/fsb/fonts/poppins-license.txt`) | repo |
| Font Awesome Free 6.6.0 vault glyph | 6.6.0 | CC BY 4.0 (icons) | Fonticons, Inc. | Arrives with Unit 4 (`res/drawable/ic_vault.xml`, `design/fsb/icons/fontawesome-LICENSE.txt`). **Not present in Unit 5's base** |

**Test-only, not listed:** JUnit 4.13.2 and org.json 20240303. They are not shipped.

**Implementation.**
- `shell/OpenSourceLicences.kt` holds a pure `data class Licence(name, version, licence, notice, textAsset)` list.
- `app/src/main/assets/licenses/`:
  - `apache-2.0.txt`;
  - `mit-kotpass.txt`;
  - `bouncycastle.txt`;
  - `go-re2j.txt`;
  - `ofl-1.1-poppins.txt`, copied from the vendored file;
  - `cc-by-4.0-notice.txt`;
  - `commons-lang-NOTICE.txt`;
  - optionally `mlkit-third-party-licenses.txt` (Open question 3).
- `LicencesTest`:
  1. every `implementation("group:artifact:version")` in `build.gradle.kts` has an entry with the same version;
  2. the kotpass entry names its three bundles;
  3. every `textAsset` exists under `src/main/assets/licenses/`;
  4. the Font Awesome entry exists only when `res/drawable/ic_vault.xml` exists. That keeps the test true before and after Unit 4 lands.

## Pre-existing findings to record

1. **The approval gate outlives the server's wait** (above). Severity: high, because an approved action runs after the agent gave up. It is fixed by the new 10 / 15 / 20 s choices.
2. **The reconnect backoff never grows.** `connect()` resets `backoffIndex` on every attempt, so every retry waits 2 s. Severity: low. It is not fixed here.
3. **D-02's backup premise.** Only `fsb-phone-vault.xml` is excluded among the prefs today. `phone-appearance`, `phone-usage`, `app-access` and `handset` are not. `allowBackup="false"` limits the impact. Unit 5 excludes `phone-settings` and does not widen the rule unasked.
4. **Landscape screenshots are 720 px wide today** (720×332 on a 2340×1080 screen). The short-edge rule fixes this for the agent capture.

## Architecture Patterns

### Data flow

```
Owner taps a control
   |
   v
SettingsTab (Compose)  --edits-->  SettingsDraft (in ControlPanel's `draft` state)
   |                                   |
   | action (Unpair / Delete all /     | Save bar: draft.save(context)
   | Clear memory / Reset usage)       v
   | after AlertDialog confirm     phone-appearance prefs  +  phone-settings prefs  +  phone-usage priceAs
   v                                   |
PhoneAccessibilityService.active? -----+--> service OnSharedPreferenceChangeListener (strong field)
   |  (Dispatchers.IO)                 |       -> VolumeChord holder apply(on)
   |                                   |       -> stills.sweep (retention / storage changed)
   |  service off: act on files        |
   |  directly (revoke, delete dirs)   +--> read at use time:
   v                                          BridgeClient.autoReconnect()        (after a drop)
BridgeClient.unbind / reconnectNow            RecordingStore.maxAgeMs()/maxTotalBytes()  (each sweep)
SessionRecording.deleteAll(protect live)      ConfirmationGate.timeoutMs()         (captured at open)
SessionJournal.deleteAll (keep open row)      ScreenshotGrab.grab(shortEdge)       (each capture)
PackageMemory.clear / UsageMeter.reset        UsageMeter priceAs                   (each count)
   |
   v
HandsetState flows (bound, waiting, bindingVersion) --> Header, Overview, notification, ConsentActivity routing
```

### Recommended file layout (new and changed)

```
shell/PhoneSettings.kt      # NEW: data class, prefs "phone-settings", read() sanitises, save(), phoneSettings() composable
shell/SettingsTab.kt        # NEW: groups, SettingsDraft + savedSettings(), dialogs, licences dialog, version line last
shell/SettingsCopy.kt       # NEW (or inside SettingsTab): every label, hint, confirm and toast
shell/OpenSourceLicences.kt # NEW (task 3): the pure licence list
src/main/assets/licenses/   # NEW (task 3): licence texts
shell/ControlPanel.kt       # line 115, lines 147-166, Header line 139, one collect, Overview Reconnect, KillSwitch caption, Rules :405
shell/ConsentActivity.kt    # one LaunchedEffect after :146, one new method after askForNotificationsIfDue
shell/HandsetState.kt       # waiting flow, unpaired()
shell/ShellScreen.kt        # overviewStatus(waiting)
shell/OverviewCopy.kt       # DISCONNECTED, KILL_SWITCH_CAPTION_NO_CHORD
shell/PlaybackCopy.kt       # kept(days)
shell/NotificationAsk.kt    # fromSettings() pure decision
bridge/BridgeClient.kt      # autoReconnect, onReconnectSkipped, unbind, reconnectNow, reconnectScheduled
record/RecordingStore.kt    # suppliers, deleteAll
record/SessionRecording.kt  # deleteAll
record/SessionJournal.kt    # deleteAll
record/PackageMemory.kt     # FILE, clear
record/UsageMeter.kt        # reset
safety/ConfirmationGate.kt  # per-prompt timeout, remainingMs, TIMEOUT_MS 20_000
shell/ConfirmationActivity.kt # :57 uses remainingMs
act/ScreenshotGrab.kt       # shortEdge param, no upscale
indicator/VolumeChord.kt    # holder (or a new indicator/Attached.kt)
indicator/AgentNotifier.kt  # notificationState(waiting)
PhoneAccessibilityService.kt # wiring in bridge lazy, :118, :392, :472, onDestroy; new methods after :880
res/xml/backup_rules.xml, data_extraction_rules.xml  # phone-settings.xml exclude at the section ends
```

### Pattern 1: one draft over several stores, with the save bar unchanged

**What:** `SettingsDraft(look: PhoneAppearance, phone: PhoneSettings, priceAs: String?)` with `fun save(context: Context)`, and a `@Composable fun savedSettings(): SettingsDraft` that combines `appearance()`, `phoneSettings()` and a filtered `phone-usage` listener.

**Why:** ControlPanel's lines 116 and 170-174 (`remember(saved)`, `draft != saved`, `draft = saved`, `draft.save(context)`) then compile unchanged, and the only edit is line 115 (`val saved = savedSettings()`). The data class `equals` drives the Save bar, and `remember(saved)` resets the draft only when a stored value really changes.

```kotlin
// ControlPanel.kt, the only lines that change in the Settings path
val saved = savedSettings()                       // was: appearance()
...
else -> {                                         // unchanged line: keeps Unit 4's "Vault" insertion merge-clean
    SettingsTab(draft, binding, now) { draft = it }
}                                                 // unchanged closing line
```

### Pattern 2: settings read at use time, plus one listener for the side effects

The service reads `PhoneSettings.read(this)` where it acts. SharedPreferences caches in memory after the first load, so this is cheap. A single listener on `phone-settings`, held in a field, handles the two settings that need an action on change: the Volume holder, and the sweep.

```kotlin
// PhoneAccessibilityService, beside the other fields
private val settingsListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    when (key) {
        PhoneSettings.VOLUME_KILL -> volumeKill.apply(PhoneSettings.read(this).volumeKill)
        PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB -> stills.sweep { recorder.journal?.ids().orEmpty() }
    }
}
```

### Pattern 3: sanitising read

`PhoneSettings.read` maps any stored value outside the offered choices to the default, for example a hand-edited `retentionDays=5` reads as 30. The offered lists are constants, and `PhoneDesignTest` pins the defaults: `PhoneSettings(reconnect=true, retentionDays=30, storageMb=256, volumeKill=true, approvalSeconds=20, screenshotPx=720)`.

### Anti-patterns to avoid

- **Calling `bridge.shutDown()` or `stopAgent()` for Unpair.** Both are terminal: the bridge can never reconnect, stills are halted for good, and the service disables itself.
- **Editing ControlPanel's `else -> {` line or the save-bar lines.** These lines sit next to Unit 4's `"Vault" -> VaultTab()` insertion and would turn a clean merge into a conflict.
- **Changing `Overview`'s signature** to pass `waiting`. Unit 4 rewrites that signature; collect the flow inside instead.
- **Editing `askForNotificationsIfDue()`.** `NotificationAskTest` pins its exact order.
- **A prefs listener held only by a lambda local.** SharedPreferences keeps a weak reference, so the listener is collected and stops firing.
- **`UsageMeter.install` in composition.** It reads the store and the pricing asset. `ShellScreenTest` forbids it.
- **Deleting the live take's directory.** Always pass `unsaved` as `protect`.
- **Repricing history on a Price as change.** The meter prices at count time; keep that.

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---------|-------------|-------------|-----|
| Binding countdown text | New date maths | `OverviewCopy.bindingValue` / `bindingCaption` | Already reviewed (IN-01, IN-03); matches the Overview tile |
| Pair-state routing | A new nav flag | `shellScreen()` plus one `LaunchedEffect(bound)` | The router is pinned by `ShellScreenTest` |
| Permission-ask exemption | A second exemption flag | `ConsentActivity.awaitingNotificationPermission` via `notificationAskOpenedAt` | The service already exempts the permission controller on it |
| Secret removal | File rewrite code | `KillSwitch.revoke(filesDir)` with no `disableSelf` | Keeps `deviceId`, `expiresAt` and `dial` for the Connection rows |
| Live-take protection | A new lock | `SessionRecording`'s `unsaved` under `synchronized(this)` | The same guard the sweep uses |
| Vision token cost | New maths for 1080 | `VisionTokens.resized` / `jpegBounds` in `UsageMeter` | Already reads the real JPEG size |
| Choice chips, toggles, panels, buttons | New styled widgets | `Choice` (internal, ControlPanel:639), `Panel`, `Primary`, `Secondary` (ProductUi) | Token-correct. `Toggle` (:646) is private: copy it into SettingsTab, or make it internal (a 1-word edit far from Unit 4's hunks) |

**Key insight:** each setting already has exactly one choke point. The work is threading a supplier into it, not building a mechanism.

## Unit 4 conflict map

Unit 4 is in `/private/tmp/fsb-261216-cvu`, committed through `490f796`, with uncommitted vault edits in `-cvu-3a`. Both are read only.

| File | Unit 4 changes | Unit 5 must |
|------|----------------|-------------|
| `shell/ControlPanel.kt` | Imports (drops `clip`, `asImageBitmap`, `toBitmap`). Signature drops `vault`, adds `openVault` (:88-90). Overview call and signature (:142-143, :191-193). Inserts `"Vault" -> VaultTab()` before `else -> {`. Nav lists (:176-177). SAVED_LOGINS line (:226). Removes `loadIcons`, `APP_ROWS`, `AppIcon` | Change line 115, lines 147-166 (keep :146 `else -> {` and :167 `}`), line 139 (Header), one collect line near :98-112, lines inside Overview's bound branch near :200-216, `KillSwitchButton` body (:64-71), line 405. Do **not** touch :88, :142-143, :176-177, :191-193, :226, or the icon helpers |
| `shell/ConsentActivity.kt` | `VaultLock` import, drops `val vault` (:143), ControlPanel call (:164), `onStart`/`onStop` lines | Insert `LaunchedEffect(bound)` after :146 (separated from :143 by unchanged lines). Add the new method after :209 |
| `PhoneAccessibilityService.kt` | Import near :89, lines ~:600 and ~:1182 | Import after :94. Wiring at :118, the bridge lazy (:210-285), :392-396, :472-473, :659-660. New methods after :880 |
| `res/xml/backup_rules.xml`, `data_extraction_rules.xml`, `BackupRulesTest` | Vault-lock lines | Append at the **end** of each section, and the test entry after `AuditLog.TEMP` |
| `shell/ShellScreenTest.kt` | Pins at :91-93 and :127-131 | Header pin at :124 (unchanged lines between, so a clean merge expected) |
| `README.md` | :268 Vault bullet, a "Credits" section before Guides ("Unit 5 moves it to the licences screen") | Add the Settings `<details>` after :272 and the :295 qualifier. **Keep Unit 4's Credits**; adding the licences screen does not delete it |
| `android/DEVICE-GAP.md` | Appends a section at EOF | Append at EOF. Expect a trivial keep-both conflict |
| `shell/ProductUi.kt` | Adds `successHue` | Do not touch |
| `shell/Vault*.kt`, `vault/*`, `PinBoxes.kt`, `AppIcons.kt` | New | Do not touch (D-03) |

Whichever unit lands second rebases. Expect at most these trivial conflicts: DEVICE-GAP EOF, and possibly README.

## Proposed three-task split (D-09)

### Task 1: settings store and service plumbing, with tests

- **Files.**
  - `shell/PhoneSettings.kt` (new).
  - `bridge/BridgeClient.kt`.
  - `record/RecordingStore.kt`, `record/SessionRecording.kt`, `record/SessionJournal.kt`, `record/PackageMemory.kt`, `record/UsageMeter.kt`.
  - `safety/ConfirmationGate.kt` and `shell/ConfirmationActivity.kt` (:57 only).
  - `act/ScreenshotGrab.kt`.
  - `indicator/VolumeChord.kt` or a new `indicator/Attached.kt`.
  - `indicator/AgentNotifier.kt`.
  - `shell/HandsetState.kt`, `shell/ShellScreen.kt` (`overviewStatus`).
  - `PhoneAccessibilityService.kt` (wiring, and `unpair` / `reconnectNow` / `deleteAllSessions` / `clearMemory` after `deleteSession`).
  - Both backup XMLs.
- **Tests.**
  - New `PhoneSettingsTest`: defaults, round trip over `MemoryPrefs`, sanitising.
  - `BridgeClientTest`: reconnect off means no task scheduled, `onReconnectSkipped` called once, and no socket opened. `unbind` keeps the client usable and lets `openAuth` open a new socket. `reconnectNow` refuses with no secret.
  - `RecordingStoreTest`: supplier limits, a changed supplier honoured on the next sweep, `deleteAll` sparing `protect`.
  - `SessionRecordingTest`: `deleteAll` keeps the live take, which then saves.
  - `SessionJournal` test: `deleteAll` keeps the open row.
  - `PackageMemoryTest`: `clear`.
  - `UsageMeterTest`: `reset` keeps `priceAs`; Price as reaches the next count.
  - `ConfirmationGateTest`: per-prompt capture and `remainingMs`.
  - `IndicatorTest`: volume holder off attaches 0 times; notification `waiting` row.
  - `ShellScreenTest`: `overviewStatus` waiting row.
  - `BackupRulesTest`: the entry.
  - `PhoneDesignTest`: `PhoneSettings` defaults.
  - A screenshot short-edge pure function test, for example `ScreenshotPolicy.target(w, h, shortEdge)`: portrait, landscape, no upscale.
- **No UI** except the `ConfirmationActivity:57` timer.

### Task 2: the Settings tab and its call sites

- **Files.**
  - `shell/SettingsTab.kt` (new): the five groups, `SettingsDraft`, `savedSettings()`, confirm dialogs, Price as dialog, Notifications switch, Accessibility link, version line last.
  - `shell/SettingsCopy.kt` (new) or the copy inside an object.
  - `shell/ControlPanel.kt`: :115, :147-166, :139, one collect, Overview Reconnect, KillSwitch caption variant, :405.
  - `shell/OverviewCopy.kt`: `DISCONNECTED`, `KILL_SWITCH_CAPTION_NO_CHORD`.
  - `shell/PlaybackCopy.kt`: `kept(days)`.
  - `shell/NotificationAsk.kt`: `fromSettings`.
  - `shell/ConsentActivity.kt`: `LaunchedEffect(bound)`, `askForNotificationsFromSettings()`.
- **Tests.**
  - New `SettingsCopyTest`: sentence case, no emoji, each confirm names what is deleted and what stays, group order as in D-01.
  - A source pin that SettingsTab's groups appear in D-01 order and the version line is last.
  - `PhoneDesignTest` repointed to SettingsTab.kt for the version line.
  - `RecordingPlayerTest` with N days.
  - `ShellScreenTest`: Header pin with `waiting`; the KillSwitch button still contains `OverviewCopy.KILL_SWITCH_CAPTION`.
  - `NotificationAskTest`: add `fromSettings` cases; the existing pins stay.
- **Depends on** task 1's APIs.

### Task 3: licences and docs

- **Files.**
  - `shell/OpenSourceLicences.kt` (new).
  - `src/main/assets/licenses/*` (new).
  - The licences dialog hook in `SettingsTab.kt`: a single row that opens it.
  - `README.md`: a Settings paragraph listing the five groups, and the Kill switch qualifier at :295.
  - `docs/phone-capabilities.md`: :26 and :32.
  - `android/DEVICE-GAP.md`: a dated 2026-12-16 section.
- **Tests.** New `LicencesTest`, as described under the licence inventory.
- **Device-gap checks to list.**
  1. Unpair while bound lands on the pairing page with Accessibility still on.
  2. Reconnect off after a cable pull shows Disconnected and Reconnect, and Reconnect works.
  3. With Volume x3 off, no media session appears in the system media controls, and the chord does nothing.
  4. A 20 s approval timeout refuses the action and the agent sees `timed out` once.
  5. Screenshot 1080 in portrait and landscape.
  6. Delete all recordings during a live take keeps that take.
  7. The notification switch asks once, then opens settings.
  8. The Accessibility settings link.
  9. The licences dialog scrolls.

## Common Pitfalls

### Pitfall 1: Unpair through the Kill path
**What goes wrong:** the service disables itself, the bridge is terminated, and stills are halted for good.
**How to avoid:** a dedicated `unbind()` plus `unpair()`. A test asserts that the client accepts `openAuth` after `unbind`.
**Warning signs:** `isShutDown` true after Unpair; RejectedExecutionException from `startPing`.

### Pitfall 2: the gate deadline moves mid-prompt
**What goes wrong:** a Save during an open approval changes `isPending` for that prompt.
**How to avoid:** capture the timeout at `open()`.

### Pitfall 3: Delete all deletes the live take
**What goes wrong:** the IOException path writes a LIMIT slate and the take is lost.
**How to avoid:** `protect = unsaved`, under the same lock as the sweep.

### Pitfall 4: the prefs listener is collected
**What goes wrong:** the Volume toggle stops applying after a GC.
**How to avoid:** keep the listener in a service field, register it in `onServiceConnected`, and unregister it in `onDestroy`.

### Pitfall 5: the draft resets on every usage write
**What goes wrong:** reading `phone-usage` with an unfiltered listener recomposes on every request. Equality keeps the draft, but it churns.
**How to avoid:** filter on `key == UsageMeter.PRICE_AS`.

### Pitfall 6: "512 MB" and "90 days" promise more than the caps allow
**How to avoid:** a hint under the choices: "At most 30 sessions are kept." Do not raise caps silently.

### Pitfall 7: the panel stays after Unpair
**What goes wrong:** `rememberSaveable panel` was true.
**How to avoid:** `LaunchedEffect(bound) { if (bound) panel = false }`.

### Pitfall 8: Gradle reports up to date
**What goes wrong:** source-pin tests read repo files that are not task inputs.
**How to avoid:** use `--rerun-tasks` (D-08).

### Pitfall 9: forbidden needles
**What goes wrong:** `check-forbidden.mjs` fails the build on 12 needles in `src/main`, including the "data" + "Sync" substring and MediaProjection. `MediaSession` is fine.
**How to avoid:** never write those words in code, comments or XML.

### Pitfall 10: the Toggle helper is private
**How to avoid:** copy it into SettingsTab, or make it `internal` in ControlPanel (:646, far from Unit 4's hunks).

## Code Examples

### `PhoneSettings` (shape)

```kotlin
internal data class PhoneSettings(
    val reconnect: Boolean = true,
    val retentionDays: Int = 30,
    val storageMb: Int = 256,
    val volumeKill: Boolean = true,
    val approvalSeconds: Int = 20,
    val screenshotPx: Int = 720,
) {
    val retentionMs get() = retentionDays * 24L * 60 * 60 * 1000
    val storageBytes get() = storageMb * 1024L * 1024
    val approvalMs get() = approvalSeconds * 1000L
    fun save(context: Context) = prefs(context).edit()
        .putBoolean(RECONNECT, reconnect).putInt(RETENTION_DAYS, retentionDays).putInt(STORAGE_MB, storageMb)
        .putBoolean(VOLUME_KILL, volumeKill).putInt(APPROVAL_SECONDS, approvalSeconds).putInt(SCREENSHOT_PX, screenshotPx)
        .apply()
    companion object {
        const val PREFS = "phone-settings"
        val RETENTION_CHOICES = listOf(7, 30, 90)
        val STORAGE_CHOICES = listOf(128, 256, 512)
        val APPROVAL_CHOICES = listOf(10, 15, 20)
        val SCREENSHOT_CHOICES = listOf(720, 1080)
        // keys ...
        fun prefs(c: Context): SharedPreferences = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        fun read(c: Context): PhoneSettings = with(prefs(c)) {
            val d = PhoneSettings()
            PhoneSettings(
                getBoolean(RECONNECT, d.reconnect),
                getInt(RETENTION_DAYS, d.retentionDays).takeIf { it in RETENTION_CHOICES } ?: d.retentionDays,
                getInt(STORAGE_MB, d.storageMb).takeIf { it in STORAGE_CHOICES } ?: d.storageMb,
                getBoolean(VOLUME_KILL, d.volumeKill),
                getInt(APPROVAL_SECONDS, d.approvalSeconds).takeIf { it in APPROVAL_CHOICES } ?: d.approvalSeconds,
                getInt(SCREENSHOT_PX, d.screenshotPx).takeIf { it in SCREENSHOT_CHOICES } ?: d.screenshotPx,
            )
        }
    }
}
```

### Reconnect skip in `BridgeClient.scheduleReconnect`

```kotlin
private fun scheduleReconnect() {
    dropped = true
    stopPing()
    if (!autoReconnect()) {           // Settings: Reconnect automatically is off
        reconnectTask?.cancel(false)
        reconnectTask = null
        onReconnectSkipped()
        return
    }
    failedReconnects += 1
    // ... unchanged ...
}
```

### Short-edge target (pure, testable)

```kotlin
/** The scaled size: the short edge at most [shortEdge], never larger than the screen. */
fun target(width: Int, height: Int, shortEdge: Int): Pair<Int, Int> {
    val short = minOf(width, height).coerceAtLeast(1)
    if (short <= shortEdge) return width to height
    val f = shortEdge.toFloat() / short
    return (width * f).toInt().coerceAtLeast(1) to (height * f).toInt().coerceAtLeast(1)
}
```

### Suggested copy (D-04; FSB wording where FSB has it)

| Item | Label | Hint / confirm |
|------|-------|----------------|
| Group headers | Appearance / Connection / Sessions and storage / Agent and safety / Data and about | - |
| Reconnect | Reconnect automatically | "Off: after a drop, the phone waits until you tap Reconnect on Overview." |
| Unpair | Unpair this phone | Title "Unpair this phone?" Body: "This phone forgets its pairing and disconnects from the terminal. Accessibility stays on. Your recordings, saved logins and app memory stay on this phone. To use the agent again, scan a new code." Optional line: "The terminal lists this phone as android-xxxxxxxx until you run pair --phone --forget." Buttons "Unpair" / "Cancel". Toast "Phone unpaired" |
| Retention | Keep recordings for: 7 days / 30 days / 90 days | "At most 30 sessions are kept." (FSB: "MCP replay retention (days)") |
| Storage | Storage limit: 128 MB / 256 MB / 512 MB | "The oldest recordings go first." |
| Delete all | Delete all recordings | "Delete all recordings? Every saved session and its screenshots are deleted from this phone. A session being recorded right now, your pairing, saved logins and app memory stay. This cannot be undone." Toast "Deleted N recordings" (FSB: "...delete ALL session history? This cannot be undone.") |
| Memory | Clear app memory | "Clear app memory? The agent forgets what it learned about apps on this phone. Your recordings, pairing and saved logins stay. This cannot be undone." Toast "App memory cleared" |
| Volume | Volume down ×3 kills the agent | "Kill Switch and the notification's Kill always work." |
| Approval | Approval timeout: 10 s / 15 s / 20 s | "An action you do not approve in time is refused. The terminal waits 30 s." |
| Screenshot | Screenshot detail: Standard (720 px) / Sharper (1080 px) | "Sharper costs about twice the tokens on models that read high-res images." |
| Price as | Price as | Row value "Each agent's default model" or the display name. Hint: "Applies to calls from now on. A model with no price costs $0." |
| Reset | Reset usage metrics | "Reset usage metrics? Token, cost and request counts on Overview go back to zero. Price as, recordings and app memory stay. This cannot be undone." Toast "Usage metrics reset" (FSB: "Clear Analytics Data") |
| Notifications | Notifications | Switch. Off asks or opens the system page |
| Accessibility | Accessibility settings | Opens the system page |
| Licences | Open-source licences | Dialog |
| Save bar | Unsaved changes / Discard / Save | Unchanged ("Settings saved") |

## State of the Art

| Old approach | Current approach | When changed | Impact |
|--------------|------------------|--------------|--------|
| A fixed `RecordingStore.MAX_AGE_MS` of 30 days | A supplier from `PhoneSettings` | This task | The Rules copy reads N days |
| A fixed 60 s gate | A per-prompt 10 / 15 / 20 s | This task | Removes the late-approval window |
| Width-720 scaling | Short-edge 720 / 1080, no upscale | This task | Landscape captures stop being 332 px tall |

**Deprecated / outdated:** the Settings body in `ControlPanel.kt:147-166` moves to `SettingsTab.kt`.

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|-------|---------|---------------|
| A1 | The owner accepts a 20 s default approval timeout, replacing 60 s | Agent and safety | Owner wants longer: then the server's phone wait must rise, which is a server change plus a `node --test` |
| A2 | 1080 px short edge equals native resolution on the owner's S24 Ultra in its current display mode | Screenshot | If the phone runs at QHD+, 1080 is still a downscale; the maths are unchanged |
| A3 | The kotlinx-coroutines version and other transitive AndroidX artifacts are read from the dependency report at execution | Licences | A missing entry is caught by the review, not by `LicencesTest`, which checks only direct `implementation(...)` lines |
| A4 | Unit 4 lands before Unit 5's rebase | Unit 4 conflict map | If Unit 5 lands first, Unit 4 rebases over these same hunks; the conflict map is symmetric |

## Open Questions (with recommendations)

1. **Approval timeout values and default.** Recommendation: 10 / 15 / 20 s, default 20 s, server unchanged. Record the 60 s gate as a pre-existing finding.
2. **Does Delete all recordings also delete the session rows?** Recommendation: yes, mirroring the per-row Delete, never the live session's row or take.
3. **ML Kit's third-party notices.** Recommendation: commit `third_party_licenses.txt` from the 17.3.0 AAR into `assets/licenses/` with a provenance line, and link the ML Kit terms. The alternative is a link only, which is smaller but leaves the 98 notices off the phone.
4. **Show `android-xxxxxxxx` in Connection, and the `--forget` hint in the Unpair confirm?** Recommendation: yes, labelled "Shown to the terminal as". Compute it with the server's rule (`android-` + the first 8 of the compact device id) and accept that a collision can lengthen it.
5. **Should a Price as change reprice history?** Recommendation: no. Keep count-time pricing, with the hint "Applies to calls from now on."
6. **Screenshot size semantics.** Recommendation: short edge, no upscale, agent capture only. Stills stay at 720 width.
7. **Licences beyond D-01's list.** Recommendation: add RE2/J (Go licence), kotlinx-coroutines and the transitive AndroidX and Play Services basement entries. Name kotpass's three bundles: Bouncy Castle, Commons Lang 3.17.0 with its NOTICE, Kotlin Xml Builder 1.9.3.
8. **Wording when disconnected with Reconnect off.** Recommendation: Header "Disconnected"; notification "Disconnected. Tap Reconnect in FSB."; Overview text "Disconnected. Reconnect automatically is off."
9. **Unit 4 ordering and the Font Awesome credit.** Recommendation: expect Unit 4 first. Unit 5 adds no Font Awesome asset, and its licence entry appears only when `ic_vault.xml` exists, which `LicencesTest` enforces.
10. **Does Reconnect off also skip the first connect at service start?** Recommendation: no. It applies only to retries after a drop, so turning the phone or the service on still connects.
11. **Fix the 2 s backoff reset now?** Recommendation: no. Record it as a pre-existing finding for a separate quick task.

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| JDK 17 | Gradle build | yes | 17.0.15 Homebrew. `JAVA_HOME` unset; `/usr/libexec/java_home` defaults to 20. Earlier tasks built with 17 on `PATH` | `JAVA_HOME=$(/usr/libexec/java_home -v 17)` |
| Gradle wrapper | Build | yes | 9.6.0 (`gradle-wrapper.properties`) | - |
| Android SDK | Build | yes | `ANDROID_HOME=~/Library/Android/sdk`; platforms 36 and 37.2; build-tools 36.0.0 | - |
| `local.properties` | Build | absent in the worktree | - | `ANDROID_HOME` is set, which AGP accepts |
| Node | `check-forbidden.mjs` (runs before `assembleDebug`) | yes (used by earlier tasks) | 24.x | - |
| A phone, adb | Device checks | not used (D-08) | - | Log in DEVICE-GAP |

**Missing dependencies with no fallback:** none.

## Validation Architecture

### Test framework

| Property | Value |
|----------|-------|
| Framework | JUnit 4.13.2 (AGP unit tests, `unitTests.isReturnDefaultValues = true`) |
| Config file | `android/app/build.gradle.kts` (`testOptions`); repo files read through `System.getProperty("fsb.repo.root")` |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.PhoneSettingsTest' --rerun-tasks` |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` (runs `check-forbidden.mjs`) |

### Requirements to tests

| Decision | Behaviour | Type | Automated command | File exists? |
|----------|-----------|------|-------------------|--------------|
| D-02 / D-06 | `PhoneSettings` defaults, round trip, sanitising | unit | `--tests '*PhoneSettingsTest'` | No: Wave 0 (task 1) |
| D-06 | `PhoneDesignTest` pins the defaults; the version line in SettingsTab | unit / source pin | `--tests '*PhoneDesignTest'` | Yes (update) |
| D-01.2 / D-06 | Reconnect off schedules nothing; `unbind` keeps the client usable; `reconnectNow` guards | unit | `--tests '*BridgeClientTest'` | Yes (extend) |
| D-01.3 / D-06 | Retention and storage suppliers reach the sweep; `deleteAll` spares the live take | unit | `--tests '*RecordingStoreTest' --tests '*SessionRecordingTest'` | Yes (extend) |
| D-01.3 / D-05 | The journal's `deleteAll` keeps the open row; `PackageMemory.clear` | unit | `--tests '*SessionJournal*' --tests '*PackageMemoryTest'` | Check at execution; add if absent |
| D-01.4 / D-06 | Volume off attaches no `MediaSession` | unit | `--tests '*IndicatorTest'` | Yes (extend) |
| D-01.4 | Gate timeout captured at open; `remainingMs` | unit | `--tests '*ConfirmationGateTest'` | Yes (extend) |
| D-01.4 | Short-edge target, no upscale | unit | `--tests '*ScreenshotPolicyTest'` or `*PerceptionTest` | No: Wave 0 |
| D-01.4 / D-06 | Price as reaches the next count; `reset` keeps Price as | unit | `--tests '*UsageMeterTest'` | Yes (extend) |
| D-01.3 / D-06 | The Rules copy shows N days | unit / source pin | `--tests '*RecordingPlayerTest'` | Yes (update :75) |
| D-02 / D-06 | `phone-settings.xml` excluded from both rule files | unit | `--tests '*BackupRulesTest'` | Yes (extend) |
| D-01.5 | The Notifications decision | unit | `--tests '*NotificationAskTest'` | Yes (extend only) |
| D-01 / D-04 | Group order, copy rules, confirms name what goes and what stays | unit / source pin | `--tests '*SettingsCopyTest'` | No: Wave 0 (task 2) |
| D-01.5 | The licence list matches `build.gradle.kts`; the assets exist | unit | `--tests '*LicencesTest'` | No: Wave 0 (task 3) |
| D-01.2 | Header and notification "Disconnected" rows | unit | `--tests '*ShellScreenTest' --tests '*IndicatorTest'` | Yes (extend) |
| Device behaviour | Unpair routing, volume chord, approval timing, landscape capture | manual | DEVICE-GAP | Logged (D-08: no phone) |

### Sampling rate

- **Per task commit:** the targeted `--tests` filters above, with `--rerun-tasks`.
- **Per task end:** `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`.
- **Gate:** the full suite is green, and `check-forbidden` prints "forbidden scan clean (12 needles)".

### Wave 0 gaps

- [ ] `src/test/.../shell/PhoneSettingsTest.kt`: D-02, D-06.
- [ ] A short-edge test (new `act/ScreenshotPolicyTest.kt`, or extend `PerceptionTest`).
- [ ] `src/test/.../shell/SettingsCopyTest.kt`: D-01, D-04.
- [ ] `src/test/.../shell/LicencesTest.kt`: D-01.5.
- [ ] No framework install is needed.

## Security Domain

### Applicable ASVS categories

| ASVS category | Applies | Standard control |
|---------------|---------|------------------|
| V2 Authentication | yes | Unpair removes the binding secret with `KillSwitch.revoke`. The secret is never displayed, logged or sent |
| V3 Session management | yes | `unbind()` ends the socket, bumps the generation (late frames are ignored) and cancels retries. Reconnect off means no silent re-auth |
| V4 Access control | yes | The approval gate refuses late answers; the per-prompt timeout stays within the server's wait |
| V5 Input validation | yes | `PhoneSettings.read` maps unknown stored values to defaults. Price as is accepted only if priced (`knownPriceAs`) |
| V6 Cryptography | no | No new crypto. The vault is untouched |
| V8 Data protection | yes | Delete all and Clear memory remove on-device data. `phone-settings` is excluded from backup and transfer. Nothing secret is stored in it |

### Known threat patterns

| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| An approval after the server timed out runs an unseen action | Tampering / Repudiation | Gate timeout ≤ 20 s, captured per prompt |
| A stale socket frame after Unpair is acted on | Spoofing | `connectionGeneration++` and `socket = null` in `unbind`; `onMessage` checks `webSocket === socket` |
| The Unpair UI leaks the secret | Information disclosure | Show only the dial URL and the device-id stem; never `readSecret()` contents |
| The permission screen trips the no-go stop | Denial of service | Reuse `notificationAskOpenedAt` / `awaitingNotificationPermission` |
| Delete all races a live take | Tampering (data integrity) | `protect = unsaved` under `SessionRecording`'s lock |
| Settings restored from a backup onto another phone | Information disclosure | `phone-settings.xml` excluded in both rule files |

## Sources

### Primary (HIGH confidence)

- This repo at `7616e81` in `/private/tmp/fsb-261216-hhy`:
  - `shell/ControlPanel.kt`, `ConsentActivity.kt`, `ShellScreen.kt`, `HandsetState.kt`, `NotificationAsk.kt`, `OverviewCopy.kt`, `PhoneAppearance.kt`, `PlaybackCopy.kt`, `ConfirmationActivity.kt`;
  - `bridge/BridgeClient.kt`, `TokenStore.kt`, `PendingPair.kt`;
  - `indicator/KillSwitch.kt`, `VolumeChord.kt`, `AgentNotifier.kt`;
  - `record/RecordingStore.kt`, `SessionRecording.kt`, `SessionJournal.kt`, `PackageMemory.kt`, `UsageMeter.kt`;
  - `safety/ConfirmationGate.kt`;
  - `act/ScreenshotGrab.kt`, `ScreenshotPolicy.kt`;
  - `PhoneAccessibilityService.kt`;
  - `res/xml/backup_rules.xml`, `data_extraction_rules.xml`;
  - `android/app/build.gradle.kts`, `android/check-forbidden.mjs`;
  - the tests named above.
- `vendor/fsb/mcp/src/tools/manual.ts:185`, `agent-bridge.ts:398-402`, `phone/adapt.ts:262-263`, `bridge.ts:853`, `parity-tools.ts`, `capability-tools.ts`, at pin `83b9b3ba`.
- Unit 4 at `/private/tmp/fsb-261216-cvu` `490f796` (`git diff 7616e81`), read only.
- kotpass at tag `0.13.0` via `gh api` (LICENSE, bundled sources), and the kotpass 0.13.0 jar in the Gradle cache (`org.apache.commons.lang3`, `org.redundent.kotlin.xml`).
- The ML Kit barcode-scanning 17.3.0 AAR and POM in the Gradle cache (`third_party_licenses.txt/.json`, licence "ML Kit Terms of Service").
- FSB `extension/ui/control_panel.html` and `options.js` at pin `83b9b3ba`, for wording.

### Secondary (MEDIUM confidence)

- The vision token figures computed with the repo's own `VisionTokens` rules (patch counts as stated).

### Tertiary (LOW confidence)

- None.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. No new dependency; versions read from `build.gradle.kts`.
- Architecture: HIGH. Every choke point read with line numbers; the Unit 4 diff read.
- Pitfalls: HIGH. Derived from the code paths, for example `shutDown` being terminal and the live-take IOException path.
- Licences: MEDIUM-HIGH. Direct dependencies and kotpass bundles verified; transitive versions to be read at execution (A3).

**Research date:** 2026-12-16
**Valid until:** Unit 4 merges, or 2026-12-23, whichever is first. Line numbers move with Unit 4.
