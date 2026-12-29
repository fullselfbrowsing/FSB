---
quick_id: 261216-hhy
status: complete
verification: human_needed
date: 2026-12-16
subsystem: android-shell
tags: [settings, licences, unpair, reconnect, approval-timeout, screenshots, recordings]
---

# Quick task 261216-hhy: the control panel's Settings tab in five groups

## For the owner

- Backup. Before this task, the vault prefs (`fsb-phone-vault.xml`) were the only prefs file excluded from cloud backup and phone-to-phone transfer. `phone-appearance`, `phone-usage`, `app-access` and `handset` were not, and still are not. The new `phone-settings` file is excluded from both, as you asked (answer 13). The rule was not widened to the other prefs files without your say. `allowBackup="false"` already limits what can leave the phone.
- Two choices promise more than the other caps allow. At most 30 recordings of up to 16 MiB each are kept, which is 480 MiB at most, so the 512 MB storage limit can never be reached. At most 30 sessions are kept, so "90 days" means up to 30 sessions for up to 90 days. The Settings hint (Task 2) says "At most 30 sessions are kept." No cap was raised.
- The approval gate outlived the server (pre-existing, fixed in Task 1b). The phone's approval prompt stayed open for 60 s, but the server stops waiting for a held phone action after 30 s (`vendor/fsb/mcp/src/tools/manual.ts`). An approval given between about 30 and 60 s still ran the action, after the agent had already been told the call timed out. Ordinary prompts now close at 10, 15 or 20 s, your choice in Settings, default 20 s, and never later than 20 s whatever is stored. Card-payment and capability prompts keep a fixed 40 s gate deadline. Their own 40 s and 35 s timers close them first, so an unanswered card approval still ends as `vault_timed_out`, not as a decline.
- The 2 s retry (pre-existing, not fixed). `BridgeClient.connect()` resets `backoffIndex` on every attempt, the scheduled retries included, so every retry after a drop waits 2 s; the 4, 8, 16 and 30 s steps never happen. It is recorded here only and needs its own quick task. Reconnect automatically (Task 1b) only switches retries on or off and does not change their timing.
- Landscape screenshots get sharper and cost more. The agent's capture was 720 px wide in every orientation, so a 2340 x 1080 landscape screen became 720 x 332. Screenshot detail now sets the short edge: at Standard the same screen becomes 1560 x 720, which reads better and costs more tokens. Portrait is unchanged (1080 x 2340 becomes 720 x 1560). Sharper (1080) is about twice the tokens only on models that read high-resolution images. Recording stills stay 720 px wide.
- Disconnected shows a grey header dot (Task 2). With Reconnect automatically off, a dropped binding reads "Disconnected" in the header and in the notification, and Overview says "Disconnected. Reconnect automatically is off." with a Reconnect button. The header's dot is grey for that state, not amber, because `ProductUi.kt` was left alone while Unit 4 (the Vault tab) also changes it. Giving Disconnected its own colour is a one-line change once both units have landed.
- The version line now sits inside the "Data and about" card, as its last line, not below the cards (Task 2). That keeps "at the end of Data and about, directly above the version line" a single place for the licences row Task 3 adds.
- Open-source licences lists more than the plan named (Task 3). The release build's dependency report shows that CameraX and ML Kit also bring in Guava, Dagger, Firebase components and encoders, Google data transport, kotlinx.serialization, atomicfu and several annotation libraries, one of them (the Checker Framework qualifiers) under MIT. They ship in the APK, so the list names them in one "Other libraries these use" entry with their versions. ML Kit's own notices, now in the app, carry the Checker Framework's MIT text.
- Kotlin Xml Builder's licence is the Apache License 2.0, but kotpass ships it as a slightly different file from Commons Lang's copy: a leading blank line, and `{}` rather than `[]` in the appendix's placeholders. It is kept byte for byte as its own text, `kotlin-xml-builder-LICENSE.txt`, so there are eight licence texts in the app, not seven.
- "MB" in Settings means MiB. The store counts 1024 x 1024 bytes, so the 128, 256 and 512 MB choices are MiB. `docs/phone-capabilities.md` keeps MiB and says so.

## Task 1a

The stores: `PhoneSettings`, HandsetState's waiting state and unpair counter, the recording and memory clears, the usage reset and Price as save, and the backup exclusion.

### Commits

| Commit | Subject |
| ------ | ------- |
| `da6ecd7` | feat(quick-261216-hhy): keep the phone's own settings in a phone-settings store that stays off backup, and let the shell know when the phone waits unpaired or was unpaired |
| `09a5695` | feat(quick-261216-hhy): let the recording limits change between sweeps, and add the clears behind Delete all recordings, Clear app memory, Reset usage metrics and Price as |

No trailers on either commit.

### Files

`P` = `android/app/src/main/java/com/fullselfbrowsing/phone`, `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`.

- Created: `$P/shell/PhoneSettings.kt`, `$T/shell/PhoneSettingsTest.kt`, `$T/shell/HandsetStateTest.kt`.
- Modified (`da6ecd7`): `$P/shell/HandsetState.kt`, `android/app/src/main/res/xml/backup_rules.xml`, `android/app/src/main/res/xml/data_extraction_rules.xml`, `$T/shell/PhoneDesignTest.kt`, `$T/BackupRulesTest.kt`.
- Modified (`09a5695`): `$P/record/RecordingStore.kt`, `$P/record/SessionRecording.kt`, `$P/record/SessionJournal.kt`, `$P/record/PackageMemory.kt`, `$P/record/UsageMeter.kt`, `$T/record/RecordingStoreTest.kt`, `$T/record/SessionRecordingTest.kt`, `$T/record/SessionJournalTest.kt`, `$T/record/PackageMemoryTest.kt`, `$T/record/UsageMeterTest.kt`.

The service, the bridge, the gate and every UI file are unchanged. The service still builds `RecordingStore(File(filesDir, RecordingStore.DIRECTORY))` with the default suppliers, and `PackageMemory(File(filesDir, "package-memory.tsv"))` and `File(filesDir, "phone-sessions.json")` by their literals. Task 1b wires them.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` passed. From `android/app/build/test-results/testDebugUnitTest`: 79 suites, 749 tests, 0 failures, 0 errors, 1 skipped. That is 2 new suites and 22 new tests:

| Suite | Tests | New |
| ----- | ----- | --- |
| shell.PhoneSettingsTest (new) | 7 | 7 |
| shell.HandsetStateTest (new) | 5 | 5 |
| shell.PhoneDesignTest | 5 | 0 (one assert added to the appearance pin) |
| BackupRulesTest | 3 | 0 (one entry added to the list) |
| record.RecordingStoreTest | 14 | 3 |
| record.SessionRecordingTest | 24 | 1 |
| record.SessionJournalTest | 14 | 2 |
| record.PackageMemoryTest | 6 | 1 |
| record.UsageMeterTest | 27 | 3 |

`PhoneSettingsTest.everyApprovalChoiceEndsBeforeTheServerStopsWaiting` reads `vendor/fsb/mcp/src/tools/manual.ts` through `fsb.repo.root`. It extracts the default after `? 150_000 : `, asserts it is 30000, and asserts each of 10, 15 and 20 s plus 5_500 ms (1 s to open, 1.5 s of foreground wait, `SettledWait.MAX_MS`) is at most that wait.

### Public names as committed

```kotlin
// shell/PhoneSettings.kt
internal data class PhoneSettings(
    val reconnect: Boolean = true,
    val retentionDays: Int = 30,
    val storageMb: Int = 256,
    val volumeKill: Boolean = true,
    val approvalSeconds: Int = 20,
    val screenshotPx: Int = 720,
) {
    val retentionMs: Long      // retentionDays * 86_400_000; 30 == RecordingStore.MAX_AGE_MS
    val storageBytes: Long     // storageMb * 1024 * 1024; 256 == RecordingStore.MAX_TOTAL_BYTES
    val approvalMs: Long       // approvalSeconds * 1000
    fun save(context: Context) // all six keys in one edit().apply()
    companion object {
        const val PREFS = "phone-settings"
        const val RECONNECT = "reconnect"
        const val RETENTION_DAYS = "retentionDays"
        const val STORAGE_MB = "storageMb"
        const val VOLUME_KILL = "volumeKill"
        const val APPROVAL_SECONDS = "approvalSeconds"
        const val SCREENSHOT_PX = "screenshotPx"
        val RETENTION_CHOICES = listOf(7, 30, 90)
        val STORAGE_CHOICES = listOf(128, 256, 512)
        val APPROVAL_CHOICES = listOf(10, 15, 20)
        val SCREENSHOT_CHOICES = listOf(720, 1080)
        fun prefs(context: Context): SharedPreferences   // getSharedPreferences(PREFS, MODE_PRIVATE), no applicationContext
        fun read(context: Context): PhoneSettings        // missing key or value outside its choices reads as the default
    }
}
@Composable internal fun phoneSettings(): PhoneSettings  // remembered value, re-read on any key by a listener in a DisposableEffect

// shell/HandsetState.kt (object HandsetState, added)
val waiting = MutableStateFlow(false)   // the binding dropped while Reconnect automatically is off; no retry is scheduled
val unpairs = MutableStateFlow(0L)      // moves on by one at every Unpair (amendment 16)
fun unpaired()                          // bound, reconnecting, unreachable, pairFailed, waiting = false;
                                        // bindingVersion += 1, unpairs += 1; no Context, no prefs write,
                                        // leaves stopped, agent and paused alone
// paired(c, label) and stop(c, reason) now also set waiting = false.

// record/RecordingStore.kt
internal class RecordingStore(
    root: File,
    now: () -> Long = System::currentTimeMillis,
    maxRecordingBytes: Long = MAX_RECORDING_BYTES,
    maxTotalBytes: () -> Long = { MAX_TOTAL_BYTES },
    maxRecordings: Int = MAX_RECORDINGS,
    maxAgeMs: () -> Long = { MAX_AGE_MS },
)                                                   // sweep() reads both suppliers once at its start
@Synchronized fun deleteAll(protect: Set<String>): Int  // every session-id directory not in protect; other entries stay

// record/SessionRecording.kt
fun deleteAll(): Int = synchronized(this) { store.deleteAll(unsaved.toSet()) }

// record/SessionJournal.kt
@Synchronized fun deleteAll(): Int   // 0 with no rows; else persists [] and, only if that worked, empties the rows
                                     // and returns the old count; active, openId and openedAt stay
companion: const val FILE = "phone-sessions.json"

// record/PackageMemory.kt
@Synchronized fun clear()           // entries = empty, visited cleared, deletes the file and "${file.name}.new"
companion: const val FILE = "package-memory.tsv"

// record/UsageMeter.kt
@Synchronized fun reset()           // clears the buckets, removes every store key matching KEY (d/<date>/<model>),
                                    // keeps PRICE_AS, priceAsModel, lastModel and pending; moves version on
companion: @Synchronized fun savePriceAs(context: Context, model: String?)
                                    // trims, blank is null; with UsageMeter.current set, calls setPriceAs only when it
                                    // differs from priceAs(); else reads getSharedPreferences(PREFS = "phone-usage")
                                    // directly and writes or removes PRICE_AS only when it differs
```

Backup: `<exclude domain="sharedpref" path="phone-settings.xml" />` is the last line of the single list in `backup_rules.xml`, and of both the `cloud-backup` and `device-transfer` sections of `data_extraction_rules.xml`. The comment there has the bullet "phone-settings.xml: this phone's own choices, which another phone should not inherit." `BackupRulesTest` lists `"sharedpref" to com.fullselfbrowsing.phone.shell.PhoneSettings.PREFS + ".xml"`, fully qualified, after `AuditLog.TEMP`.

### Deviations

- `UsageMeter.reset()` reads the store again to find every key that matches `KEY`. A day bucket the meter could not parse at load, such as `d/2026-13-45/gpt-5.5`, is removed too. The class kdoc ("after that the meter only writes") now says "until the owner resets it". `theStoreIsReadOnceWhenTheMeterIsBuilt` still passes, since it never resets.
- `HandsetStateTest` takes each flow's value when the test starts and puts it back in `@After`. It does not reset to the declared initial values, because `ShellScreenTest` moves `bindingVersion` in the same JVM.
- The server-margin test builds its 5_500 ms from `1_000 + 1_500 + SettledWait.MAX_MS` and pins the sum, so a change to the settle wait fails there.
- Verify gate base. The verify line diffs against `70da43f`, but the plan commit `49d6a75` sits between `70da43f` and Task 1a's commits. `49d6a75` only adds `261216-hhy-PLAN.md`, and it is the commit the hard rules name as the fallback base (`git log --format=%H -1 -- .../261216-hhy-PLAN.md`).
  - Run exactly as written, the line exits 1. Its one failing clause is the path allowlist: `git diff --name-only 70da43f..HEAD` lists `.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-PLAN.md`, which the allowlist does not name.
  - Every other clause passes on its own: the Gradle run, `tsc`, the result files, the greps, the subjects, the trailers, the forbidden words, emoji, the untouched files, the SUMMARY checks and a clean status.
  - The same line with `49d6a75` in place of `70da43f` exits 0.
  - Tasks 1b, 2 and 3 have the same allowlist clause, so they will hit the same failure on `70da43f`.

### Self-check

Passed. Commits `da6ecd7` and `09a5695` exist on `quick-261216-hhy`. The three new files exist. No commit deletes a tracked file. The worktree is clean except for this untracked SUMMARY.

## Task 1b

The plumbing: the bridge's reconnect switch, `reconnectNow` and `unbind`; the per-prompt approval gate with the card and capability deadline; the short-edge agent screenshot; the `Attached` holder for the volume chord; the service wiring with its settings listener; and `SettingsActions`.

### Commits

| Commit | Subject |
| ------ | ------- |
| `71c2a1d` | feat(quick-261216-hhy): let the bridge skip retries and dial or drop a binding on request, close ordinary approvals by 20 s while card and capability prompts keep 40 s, and size the agent's screenshot by its short edge |
| `93327f2` | feat(quick-261216-hhy): wire the phone's settings into the service, hold the volume chord only while it is on, and add Unpair, Reconnect, Delete all recordings, Clear app memory and Reset usage behind one SettingsActions entry point |

No trailers on either commit. No commit deletes a tracked file.

### Files

`P` = `android/app/src/main/java/com/fullselfbrowsing/phone`, `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`.

- `71c2a1d`, modified: `$P/bridge/BridgeClient.kt`, `$P/safety/ConfirmationGate.kt`, `$P/shell/ConfirmationActivity.kt` (the sheet's timer only), `$P/act/ScreenshotPolicy.kt`, `$P/act/ScreenshotGrab.kt`, `$T/bridge/BridgeClientTest.kt`, `$T/safety/ConfirmationGateTest.kt`. Created: `$T/act/ScreenshotPolicyTest.kt`.
- `93327f2`, created: `$P/indicator/Attached.kt`, `$P/shell/SettingsActions.kt`, `$T/indicator/AttachedTest.kt`, `$T/shell/SettingsActionsTest.kt`, `$T/shell/SettingsWiringTest.kt`. Modified: `$P/PhoneAccessibilityService.kt`, `$T/project/ShownWindowsTest.kt` (the pinned grab expression only).

No Task 1a test file was edited. `ControlPanel.kt`, `ConsentActivity.kt`, `AgentNotifier.kt`, `ShellScreen.kt`, `OverlayBadge.kt`, `vendor/fsb/mcp`, `build.gradle.kts` and every vault file are unchanged. The service's hunks sit at base lines 9, 49, 67, 94, 117-118, 144, 208, 236, 249, 344, 396, 407, 472-473, 659-660 and 881, each at least one unchanged line from Unit 4's 89, 600 and 1182; no import line was removed.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` passed, and the APK assembled. From `android/app/build/test-results/testDebugUnitTest`: 83 suites, 780 tests, 0 failures, 0 errors, 1 skipped. Against Task 1a's 79 suites and 749 tests, that is 4 new suites and 31 new tests:

| Suite | Tests | New |
| ----- | ----- | --- |
| shell.SettingsActionsTest (new) | 5 | 5 |
| shell.SettingsWiringTest (new) | 8 | 8 |
| act.ScreenshotPolicyTest (new) | 4 | 4 |
| indicator.AttachedTest (new) | 3 | 3 |
| bridge.BridgeClientTest | 32 | 7 |
| safety.ConfirmationGateTest | 9 | 4 |
| project.ShownWindowsTest | 7 | 0 (one pinned expression changed) |

- BridgeClientTest: with `autoReconnect = { false }` a drop schedules nothing, calls `onReconnectSkipped` once per drop, never counts toward a stall and leaves `isShutDown` false; with the default a retry is scheduled; a failed pairing with the switch off calls `onPairFailed` but not `onReconnectSkipped`; `reconnectNow()` dials the stored binding once, refuses while a socket is live, after `shutDown()`, and with no or a revoked secret; `unbind()` fires `onDisconnected` once across two calls, leaves `isShutDown` false, ignores the old socket's late close, cancels a waiting retry, and the same client then pairs (`openPair`, `device:paired`) and authenticates again.
- ConfirmationGateTest: an ordinary prompt closes as `TIMEOUT` at 20 s, at 10 s with `timeoutMs = { 10_000 }`, at 20 s with `{ 60_000 }`; an unreadable supplier gives 20 s and 0 gives 1 s; a change while a prompt is open moves nothing, either way; `use_payment_method` and `invoke_capability` are pending at 39 s and closed at `OWN_DEADLINE_MS` with the supplier at 10 s; `remainingMs()` counts down and is 0 with nothing pending.
- SettingsWiringTest reads `PhoneAccessibilityService.kt`, `SettingsActions.kt`, `VaultController.kt`, `CapabilityController.kt` and `vendor/fsb/mcp/src/tools/manual.ts` through `fsb.repo.root`. Beyond the plan's pins it also checks the order of `unpair()`'s eleven steps, the three `settingChanged` cases, that the holder applies before the listener registers and both come before the first `openAuth`, and that `SettingsActions.unpair` goes through `service.unpair()` or `KillSwitch.revoke(context.filesDir)` with no `disableSelf`.
- `node --test` was not run: no server file changed. `npx tsc --noEmit -p .` in `vendor/fsb/mcp` is part of the verify line.

### Public names as committed

```kotlin
// shell/SettingsActions.kt
internal object SettingsActions {
    fun unpair(context: Context)                    // main thread. Service on: service.unpair(). Off: KillSwitch.revoke(filesDir),
                                                    // delete PendingPair.FILE, HandsetState.unpaired()
    fun deleteAllRecordings(context: Context): Int  // off the main thread; the number of saved session rows removed.
                                                    // Off: SessionJournal(..FILE).deleteAll() + RecordingStore(..DIRECTORY).deleteAll(emptySet())
    fun clearAppMemory(context: Context)            // off the main thread. Off: PackageMemory(..FILE).clear()
    fun resetUsage(context: Context)                // off the main thread: UsageMeter.install(context).reset(), on or off
}

// PhoneAccessibilityService (all internal, on the instance)
internal fun unpair()                 // main thread: revoke secret, delete pending pair, cancelInFlight, bridge.unbind(),
                                      // closeSession(), runs/recentApps clear, HandsetState.unpaired(), badge, notification
internal fun reconnectNow()           // callable from the main thread: clears waiting, posts bridge.reconnectNow() to the
                                      // observation thread; when no dial starts, waiting = reconnecting
internal fun deleteAllSessions(): Int // stills.deleteAll(), then recorder.journal?.deleteAll() ?: 0
internal fun clearMemory()            // memory.clear() only
private fun settingChanged(key: String?) // VOLUME_KILL, RETENTION_DAYS / STORAGE_MB, RECONNECT; nothing else

// bridge/BridgeClient.kt
var autoReconnect: () -> Boolean = { true }   // read at every drop
var onReconnectSkipped: () -> Unit = {}       // only when a stored binding exists (reconnectAuth().ok)
internal val reconnectScheduled: Boolean      // reconnectTask?.isDone == false
@Synchronized fun reconnectNow(): Boolean     // false when terminated, a socket is live, or no valid binding
@Synchronized fun unbind()                    // never sets terminated, never touches the scheduler

// safety/ConfirmationGate.kt
companion: const val TIMEOUT_MS = 20_000L; const val OWN_DEADLINE_MS = 40_000L
           private val OWN_DEADLINE_TOOLS = setOf("use_payment_method", "invoke_capability")
var timeoutMs: () -> Long = { TIMEOUT_MS }    // read once in open(), clamped to 1_000..TIMEOUT_MS
fun remainingMs(): Long                       // 0 with nothing pending

// act/ScreenshotPolicy.kt
fun agentSize(width: Int, height: Int, shortEdge: Int): Pair<Int, Int>  // short side = shortEdge, never upscales
fun stillSize(width: Int, height: Int): Pair<Int, Int>                  // width 720, height as before

// act/ScreenshotGrab.kt
fun grab(service, quietly = null, mask = { CaptureMask.NONE }, shortEdge: Int = ScreenshotPolicy.WIDTH): String?

// indicator/Attached.kt
internal class Attached<T : Any>(attach: () -> T, release: (T) -> Unit) {
    var attached: T?; private set
    fun apply(on: Boolean)
}
```

Service wiring, as committed: `client.autoReconnect = { PhoneSettings.read(this).reconnect }`; `client.onReconnectSkipped = { HandsetState.waiting.value = HandsetState.bound.value; badge.refresh(); refreshNotification() }`; `HandsetState.waiting.value = false` in `onAuthSocketOpened` and after `HandsetState.paused.value = false` in `onServiceConnected`; `val app = applicationContext` then `supervisor.gate.timeoutMs = { PhoneSettings.read(app).approvalMs }` just above `supervisor.gate.onResolved`; `RecordingStore(File(filesDir, RecordingStore.DIRECTORY), maxTotalBytes = { PhoneSettings.read(this).storageBytes }, maxAgeMs = { PhoneSettings.read(this).retentionMs })`, split over lines; `SessionJournal.FILE` and `PackageMemory.FILE` in place of the literals; `private val volumeKill = Attached({ VolumeChord { stopAgent() }.attach(this) }, MediaSession::release)`; `volumeKill.apply(PhoneSettings.read(this).volumeKill)` then `PhoneSettings.prefs(this).registerOnSharedPreferenceChangeListener(settingsListener)` where the chord used to attach; `volumeKill.apply(false)` and the unregister in `onDestroy`.

### For Task 2

- Saving the draft is enough for the service. The settings listener sees each changed key: Volume down x3 attaches or releases the MediaSession, a retention or storage change sweeps at once, and Reconnect turned back on while `HandsetState.waiting` is true dials once. Task 2 needs no extra call for any of them.
- The Overview's Reconnect button can call `PhoneAccessibilityService.active?.reconnectNow()` straight from the main thread; it posts the dial itself. `Dispatchers.IO` also works.
- `SettingsActions.resetUsage`, `deleteAllRecordings` and `clearAppMemory` must run off the main thread (`UsageMeter.install` reads its store; `ShellScreenTest` forbids it in composition). `unpair` runs on the main thread.
- With the service on, `unpair()` already refreshes the notification and badge, and `HandsetState.unpaired()` moves `unpairs` and `bindingVersion` on by one. The `LaunchedEffect` in `ConsentActivity` that consumes `HandsetState.unpairs` is Task 2's (amendment 16).
- `HandsetState.waiting` is true only while bound and not retrying. The `waiting` parameters of `overviewStatus` (`ShellScreen.kt`) and `notificationState` (`AgentNotifier.kt`) are Task 2's. Until they land, the notification reads "Reconnecting to terminal" while nothing retries.
- `ConfirmationGate.TIMEOUT_MS` is now 20 s. `APPROVAL_HINT` must not claim one 30 s wait for every prompt (amendment 17): card and capability prompts keep 40 s.
- SettingsWiringTest pins `SettingsActions.unpair`'s body (`service.unpair()`, `KillSwitch.revoke(context.filesDir)`, no `disableSelf`, no `VaultFile`).

### Deviations

- [Rule 3] The service now imports `com.fullselfbrowsing.phone.record.SessionJournal` by name, which the plan's import list did not name, so `SessionJournal.FILE` can replace the literal. No import line was removed.
- `ConfirmationGate.open()` uses `runCatching { timeoutMs() }` rather than `runCatching(timeoutMs)`. Same meaning.
- `ScreenshotPolicy.stillSize` keeps today's float expression with its locals renamed (`scaledWidth`, not `width`), so it does not shadow the parameter. The sizes are unchanged; ScreenshotPolicyTest pins 720 x 332, 720 x 1560, 720 x 1536 and 720 x 1600.
- The `isShutDown` kdoc in `BridgeClient` said "the agent was stopped or the phone unpaired". Unpair now goes through `unbind()`, so it says "the agent was stopped, not a dropped socket or an Unpair". Doc only.
- `onReconnectSkipped` runs inside `runCatching`, and only when `reconnectAuth().ok`. A pairing socket that fails with the switch off has no binding to wait for and calls only `onPairFailed`; BridgeClientTest pins this.
- Tests added beyond the plan's list: `aFailedPairingWithReconnectOffHasNoBindingToWaitFor`, `unbindCancelsARetryThatWasWaiting`, the gate's unreadable-supplier and 1 s floor cases, extra screenshot sizes, and the extra SettingsWiringTest checks listed above.
- Verify base. Since `7565888` the path allowlist leaves `.planning` out, so Task 1a's failing clause no longer applies. Task 1b's `<verify>` line, run exactly as written with the literal `70da43f`, exited 0 (its Gradle run: 83 suites, 780 tests, 0 failures; `tsc` clean).

### Device checks (not run: no phone, no adb)

Task 3 carried these into the 261216-hhy section of `android/DEVICE-GAP.md` (checks 2, 3, 4, 7, 8 and 9 there).

- With Reconnect automatically off, drop the cable or Wi-Fi: the header and notification read Disconnected (after Task 2), nothing retries, and Reconnect dials once.
- Unpair while an agent session is live: the socket closes, the session's row is written as partial, FSB stays on in Accessibility, the vault, recordings and app memory stay, and a new code pairs on the same service without restarting it.
- Volume down x3 off: no MediaSession appears in `dumpsys media_session`, the Kill Switch button and the notification's Kill still stop the agent; on again attaches without restarting the service.
- An ordinary approval left unanswered closes at the chosen 10, 15 or 20 s, before the server's 30 s; a card approval left unanswered ends as `vault_timed_out` at 40 s.
- Landscape capture at Standard is 1560 x 720 and at Sharper 2340 x 1080 on an FHD+ screen; portrait at Standard stays 720 px wide; recording stills stay 720 px wide.
- A retention or storage change sweeps the recordings at once.

### Self-check

Passed. Commits `71c2a1d` and `93327f2` exist on `quick-261216-hhy`. The six new files exist. No commit deletes a tracked file. The worktree is clean except for this untracked SUMMARY.

## Task 2

The Settings tab: five groups in `SettingsTab.kt` with its words in `SettingsCopy.kt`; Disconnected in the header, the Overview and the notification; the Kill Switch caption and the Rules days line; and the routing that lands every Unpair on the pairing page.

### Commits

| Commit | Subject |
| ------ | ------- |
| `3da7cdd` | feat(quick-261216-hhy): grow the Settings tab into five groups with one draft and four confirmed actions, say Disconnected when nothing retries, follow the volume switch and the retention in the Kill Switch and Rules copy, and land every Unpair on the pairing page |

One commit: code and tests together. No trailer. No commit deletes a tracked file.

### Files

`P` = `android/app/src/main/java/com/fullselfbrowsing/phone`, `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`.

- Created: `$P/shell/SettingsTab.kt`, `$P/shell/SettingsCopy.kt`, `$T/shell/SettingsCopyTest.kt`.
- Modified: `$P/shell/ControlPanel.kt`, `$P/shell/OverviewCopy.kt`, `$P/shell/PlaybackCopy.kt`, `$P/shell/NotificationAsk.kt`, `$P/shell/ShellScreen.kt`, `$P/shell/ConsentActivity.kt`, `$P/indicator/AgentNotifier.kt`, `$T/shell/PhoneDesignTest.kt`, `$T/shell/RecordingPlayerTest.kt`, `$T/shell/ShellScreenTest.kt`, `$T/shell/NotificationAskTest.kt`, `$T/shell/OverviewCopyTest.kt`, `$T/indicator/IndicatorTest.kt`.

`ProductUi.kt`, `OverlayBadge.kt`, every `Vault*.kt`, `vault/*`, `PinBoxes.kt`, `AppIcons.kt`, `build.gradle.kts` and `vendor/fsb/mcp` are unchanged.

ControlPanel.kt, against `70da43f`: a line added after `val agent by` (:96); :115 `val saved = savedSettings()`; :139 the Header; :147-166 replaced by `SettingsTab(draft, binding, now) { draft = it }` inside the kept `else -> {` and `}`; the caption in `KillSwitchButton`; three lines added and :198 changed in the Overview's bound branch; :405; and `Toggle` made `internal` at :646. The import block, the signature, the Overview call and signature, the Save bar, the navigation lists, `SAVED_LOGINS`, `loadIcons`, `APP_ROWS` and `AppIcon` are untouched. ConsentActivity.kt has insertions only: after :146 and after :209.

Unit 4 check, read only: `git merge-tree --write-tree --name-only HEAD <unit 4>` exits 0 with no conflicting file, both against `6424c86` and against Unit 4's head at the time, `f27d81f`.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` passed, and the APK assembled. From `android/app/build/test-results/testDebugUnitTest`: 84 suites, 795 tests, 0 failures, 0 errors, 1 skipped. Against Task 1b's 83 suites and 780 tests, that is 1 new suite and 15 new tests:

| Suite | Tests | New |
| ----- | ----- | --- |
| shell.SettingsCopyTest (new) | 10 | 10 |
| shell.ShellScreenTest | 11 | 1 (and rows added to `theHeaderNamesTheBindingsState`, the Header pin updated) |
| shell.NotificationAskTest | 8 | 2 |
| shell.OverviewCopyTest | 11 | 1 |
| indicator.IndicatorTest | 18 | 1 (appended at the end of the class) |
| shell.PhoneDesignTest | 5 | 0 (the version pin now reads SettingsTab.kt) |
| shell.RecordingPlayerTest | 9 | 0 (the 30-day pin is now `PlaybackCopy.kept`) |

- SettingsCopyTest: `terminalName` (`3F2A9C1D-77aa-...` is `android-3f2a9c1d`, punctuation dropped first, 7 compact characters, null and 129 characters are `android-legacy`, 128 is kept); `transport` and `address` for null, `LOOPBACK`, `LOCALHOST`, `wss://192.168.1.20:7226` and a public address; `bindingExpires` against `OverviewCopy.bindingValue` and `bindingCaption` for 59 days, 5 hours, expired and no binding; `deletedRecordings` 0, 1 and 3; the four label functions; every `String` constant of `SettingsCopy` by reflection (55 found): not empty, no "!", a capital first, no emoji by code point; `GROUPS`; each confirm's goes-and-stays sentence; `SCREENSHOT_HINT`, `PRICE_AS_HINT`, and `APPROVAL_HINT` with no "30 s"; and a source pin on `SettingsTab.kt`: the five `Group(SettingsCopy.X)` in order with the version after them, no `readSecret` or `readFingerprint`, `ConnectionRow` and its monospace calls, `SettingsActions.unpair(context)`, the other three actions each called once and each inside `withContext(Dispatchers.IO) { ... }`, the notifications path, the `phone-usage` listener's key filter, `UsageMeter.install(` only inside `withContext(Dispatchers.IO) {`, and no clock of its own.
- ShellScreenTest's new method pins the four amendment-16 lines in `Shell()` in order, the draft and Settings branch in ControlPanel, the Overview's Disconnected and Reconnect, the caption choice, one "Enable agent notifications" left (in `PendingCard`), and `internal fun Toggle`.
- `node --test` was not run: no server file changed. `npx tsc --noEmit -p .` in `vendor/fsb/mcp` is part of the verify line and is clean.
- Task 2's `<verify>` line, run as written with the literal `70da43f`, exited 0.

### Strings as committed

- `SettingsCopy`: groups "Appearance", "Connection", "Sessions and storage", "Agent and safety", "Data and about"; "Theme", "Animated action highlights", "Tap ripples"; "Listed on the terminal as", "Paired over", "Address", "Binding expires", "No pairing is stored on this phone.", "USB cable", "Wi-Fi", "Reconnect automatically", "Off: after a drop, the phone waits until you tap Reconnect on Overview.", "Unpair this phone", "Unpair this phone?", "Unpair", "Phone unpaired"; `unpairBody(name)` as in the plan, the terminal sentence only with a name; "Record sessions", "Keep recordings for", "At most 30 sessions are kept.", "Storage limit", "The oldest recordings go first.", "Delete all recordings", "Delete all recordings?", the delete body as in the plan, "Delete all", "Nothing to delete", "Clear app memory", "Clear app memory?", the clear body as in the plan, "Clear", "App memory cleared"; "Volume down ×3 kills the agent", "Kill Switch and the notification’s Kill always work.", "Approval timeout", "An action you do not approve in time is refused. Card payments and capabilities keep their own limits.", "Screenshot detail", "Sharper costs about twice the tokens on models that read high-resolution images.", "Price as", "Each agent’s default model", "Applies to calls from now on.", "Loading models."; "Reset usage metrics", "Reset usage metrics?", the reset body as in the plan, "Reset", "Usage metrics reset", "Notifications", "Accessibility settings", "Cancel". `deletedRecordings`: "Nothing to delete", "Deleted 1 saved session", "Deleted N saved sessions". Labels "7 days", "128 MB", "10 s", "Standard (720 px)", "Sharper (1080 px)". `bindingExpires`: "until 14 Feb (59 d left)", "Expired" or "—".
- `OverviewCopy`: `DISCONNECTED` "Disconnected. Reconnect automatically is off.", `RECONNECT` "Reconnect", `KILL_SWITCH_CAPTION_NO_CHORD` "Stops the agent, ends the pairing and turns FSB off in Accessibility."
- `PlaybackCopy.kept(days)`: "Screenshots of each agent action are kept on this phone for N days. Turn off Record sessions in Settings to stop."
- Header and notification state: "Disconnected"; notification text "Disconnected. Kill stops the agent and turns FSB off."

### Public names as committed

```kotlin
// shell/SettingsTab.kt
internal data class SettingsDraft(val look: PhoneAppearance, val phone: PhoneSettings, val priceAs: String?) {
    fun save(context: Context)   // look.save, phone.save, UsageMeter.savePriceAs(context, priceAs)
}
@Composable internal fun savedSettings(): SettingsDraft   // appearance(), phoneSettings(), private savedPriceAs()
@Composable internal fun SettingsTab(draft: SettingsDraft, binding: Pair<Long?, Boolean>?, now: Long, change: (SettingsDraft) -> Unit)
@Composable private fun Group(title: String, content: @Composable ColumnScope.() -> Unit)   // Panel with a SemiBold title
@Composable private fun Hint(text: String)
@Composable private fun ConnectionRow(label: String, value: String, monospace: Boolean)
@Composable private fun Pick(label, hint, choices: List<Int>, selected: Int, name: (Int) -> String, select: (Int) -> Unit)
@Composable private fun DangerAction(label: String, title: String, body: String, confirm: String, run: () -> Unit)
@Composable private fun PriceAsRow(selected: String?, choose: (String?) -> Unit)
@Composable private fun PriceAsDialog(selected: String?, close: () -> Unit, choose: (String?) -> Unit)
@Composable private fun NotificationsRow()

// shell/SettingsCopy.kt
internal object SettingsCopy {   // every constant listed under "Strings as committed", plus
    val GROUPS: List<String>
    fun unpairBody(name: String?): String
    fun deletedRecordings(n: Int): String
    fun terminalName(deviceId: String?): String
    fun transport(dial: String?): String
    fun address(dial: String?): String
    fun bindingExpires(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String
    fun retentionLabel(days: Int): String; fun storageLabel(mb: Int): String
    fun approvalLabel(seconds: Int): String; fun screenshotLabel(px: Int): String
}

// shell/OverviewCopy.kt: DISCONNECTED, RECONNECT, KILL_SWITCH_CAPTION_NO_CHORD
// shell/PlaybackCopy.kt: fun kept(days: Int): String
// shell/NotificationAsk.kt: fun askFromSettings(sdk: Int, granted: Boolean, askedBefore: Boolean): Boolean
// shell/ShellScreen.kt: overviewStatus(bound, reconnecting, paused, pairedButOff = false, waiting = false)
// indicator/AgentNotifier.kt: notificationState(bound, reconnecting, paused, waiting = false)
// shell/ConsentActivity.kt: internal fun askForNotificationsFromSettings()
// shell/ControlPanel.kt: internal fun Toggle(label: String, checked: Boolean, change: (Boolean) -> Unit)
```

### For Task 3

- The version `Text("▽" + remember { ... })` is the last statement inside `Group(SettingsCopy.DATA) { ... }`, which is the last group, so it is also the last statement of `SettingsTab`. Insert `LicencesRow()` on its own line directly above `Text("▽"`, inside that group, after `Secondary(SettingsCopy.ACCESSIBILITY) { ... }`.
- PhoneDesignTest's version pin allows only closing braces between the version `Text`'s last line (`fontSize = 12.sp, color = colors.onSurfaceVariant)`) and the end of `SettingsTab`, and SettingsCopyTest wants the version after the last `Group(SettingsCopy.X)`. A row above the version keeps both true.
- SettingsCopyTest reads every static `String` field of `SettingsCopy` and wants it non-empty, with a capital first, no "!" and no emoji. A licences title kept in `OpenSourceLicences` is outside that check; one added to `SettingsCopy` must meet it.
- `SettingsTab.kt` must never contain the words `readSecret` or `readFingerprint`, in code or comments (the Task 2 verify line greps the whole file).

### Deviations

- The version line is inside the Data and about card, as its last line; before, it stood below the cards. Task 3's own step reads "at the end of the Data and about group, directly before the version Text", which is only one place if the version is in the group. Noted for the owner.
- The Connection rows wait for the token-store read, and `NO_PAIRING` waits for the panel's binding read, so a Wi-Fi binding never flashes as "USB cable" for a frame. With a secret and the read still in flight the group shows only the Reconnect switch for that frame.
- `askForNotificationsFromSettings()` wraps its fallback `startActivity` in `runCatching`, so a phone with no notification settings page cannot crash the ask.
- AgentNotifier's call wraps `HandsetState.waiting.value` onto its own line. The prefix through `HandsetState.paused.value,` is unchanged.
- `SettingsCopy` has constants beyond the plan's list: `USB`, `WIFI`, `NOTHING_TO_DELETE`, `LOADING_MODELS`, the confirm verbs as `UNPAIR_CONFIRM`, `DELETE_ALL_CONFIRM`, `CLEAR_MEMORY_CONFIRM` and `RESET_CONFIRM`, and a private `UNPAIR_BODY`. The server's naming literals (`android-`, `android-legacy`) are private file-level constants, outside the object, so the capital-first rule does not apply to them.
- `retentionLabel(1)` and `PlaybackCopy.kept(1)` say "1 day"; 1 is not offered, so this changes nothing today.
- Tests beyond the plan's list: the confirm bodies, a public address that is not Wi-Fi, `LOCALHOST`, the 128-character id, PhoneDesignTest's closing-braces check and ControlPanel's loss of the version, and NotificationAskTest's `notificationAnswered = false` between the flag and the open mark.
- The verify line does not prove the IndicatorTest and NotificationAskTest additions: it greps neither file. Only the full Gradle run covers them (it fails on any failing test), and the result files show they ran: IndicatorTest 18 tests, NotificationAskTest 8, 0 failures.

### Device checks (not run: no phone, no adb)

Task 3 carried these into the 261216-hhy section of `android/DEVICE-GAP.md` (checks 1 to 7, 10, 11 and 12 there).

- The Settings tab shows the five groups in order, the version line last inside Data and about, and the Save bar for every choice; Discard puts each back.
- The two Screenshot detail chips, "Standard (720 px)" and "Sharper (1080 px)", fit on one row on a 360 dp wide screen.
- With Reconnect automatically off, drop the cable or Wi-Fi: the header reads Disconnected with a grey dot, the notification reads "Disconnected. Kill stops the agent and turns FSB off.", Overview shows the Disconnected line and Reconnect, and Reconnect dials once.
- Unpair from Settings lands on the pairing page: while bound; after opening Rules from a request notification while bound; and with FSB turned off in Accessibility, from the panel opened on the pairing page. FSB stays on in Accessibility, and the same terminal pairs again with a new code.
- The Notifications switch on Android 13 or later, never asked: the permission dialog shows with FSB on and the agent is not stopped; agent requests are refused while it shows. Asked before: the switch opens the app's notification settings, and it reads right on return.
- Volume down ×3 off and saved: the Kill Switch caption drops its volume sentence. Retention 7 days and saved: the Rules Session playback line says 7 days.
- Price as: the dialog lists each agent's default first, then the priced models; a choice saved shows on the row with its id in monospace.
- Delete all recordings, Clear app memory and Reset usage metrics each ask once and show their toast.

### Self-check

Passed. Commit `3da7cdd` exists on `quick-261216-hhy`. `SettingsTab.kt`, `SettingsCopy.kt` and `SettingsCopyTest.kt` exist. No commit deletes a tracked file. The worktree is clean except for this untracked SUMMARY.

## Task 3

Licences and docs: the Open-source licences row, its list and viewer, the licence texts in the app with their provenance, the README's Settings section, the capabilities guide's limits, and the dated device-gap section.

### Commits

| Commit | Subject |
| ------ | ------- |
| `4cc1496` | feat(quick-261216-hhy): list every library the app ships under Settings, Open-source licences, with each licence text in the app, ML Kit's own notices included, and record where each text came from |
| `ff5becb` | docs(quick-261216-hhy): describe the five Settings groups in the README, say the volume kill can be turned off, name the Settings storage and retention limits in the capabilities guide, and log the Settings checks still to make on a phone |

No trailer on either commit. No commit deletes a tracked file.

### Files

`P` = `android/app/src/main/java/com/fullselfbrowsing/phone`, `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`, `A` = `android/app/src/main/assets/licenses`.

- Created (`4cc1496`): `$P/shell/OpenSourceLicences.kt`, `$P/shell/LicencesDialog.kt`, `$T/shell/LicencesTest.kt`, and eight texts in `$A`: `apache-2.0.txt`, `commons-lang-NOTICE.txt`, `kotlin-xml-builder-LICENSE.txt`, `mit-kotpass.txt`, `bouncycastle.txt`, `go-re2j.txt`, `mlkit-third-party-licenses.txt`, `ofl-1.1-poppins.txt`.
- Modified (`4cc1496`): `$P/shell/SettingsTab.kt`, one line, `LicencesRow()`, inserted directly above the version `Text("▽"`, inside `Group(SettingsCopy.DATA)`, after the Accessibility settings button; `design/fsb/PROVENANCE.md`, a `## Licence texts in the app` section appended at the end, no line removed.
- Modified (`ff5becb`): `README.md` (a Settings `<details>` block inserted after the `</details>` that closes "Inside the app", and the Kill switch bullet's qualifier; the only removed line is that bullet's old form), `docs/phone-capabilities.md` (the timeline row's limit cell and the Sessions paragraph's last sentence), `android/DEVICE-GAP.md` (a section appended at the end).

`build.gradle.kts`, `vendor/fsb/mcp`, `OverlayBadge.kt`, `ProductUi.kt`, every `Vault*.kt`, `vault/*`, `PinBoxes.kt`, `AppIcons.kt`, `res/drawable`, `design/fsb/fonts` and `design/fsb/icons` are unchanged. No Font Awesome file was added.

When Unit 4 lands, its README `## Credits` section and its PROVENANCE `## Vault icon` section stay, beside this task's README Settings block and `## Licence texts in the app` section. PROVENANCE and DEVICE-GAP are keep-both appends (amendment 18). The README hunks are separated from Unit 4's (the Vault bullet at :269, Credits before Guides) by unchanged lines. Once `res/drawable/ic_vault.xml` exists, the list shows the Font Awesome entry by itself, and `LicencesTest` expects it.

Unit 4 check, read only: `git merge-tree --write-tree --name-only HEAD 82b054e` (Unit 4's head at the time) conflicts in `android/DEVICE-GAP.md` and `design/fsb/PROVENANCE.md` only, the two expected keep-both appends. `README.md` and every source file merge by themselves.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` passed before the first commit, and the APK assembled with all eight texts under `assets/licenses/`. From `android/app/build/test-results/testDebugUnitTest`: 85 suites, 805 tests, 0 failures, 0 errors, 1 skipped. Against Task 2's 84 suites and 795 tests, that is 1 new suite and 10 new tests:

| Suite | Tests | New |
| ----- | ----- | --- |
| shell.LicencesTest (new) | 10 | 10 |

- `everyImplementationLineOfTheBuildFileIsListedAtItsVersion`: the `^\s*implementation\(` lines, with an optional `platform(`, all parse (12 coordinates; `junit` and `org.json` are not among them); each is in exactly one entry's `artifacts`, and that entry's `version` holds its version; every listed artifact is a build-file coordinate, at the build file's version.
- `theIndirectAndBundledLibrariesAreNamed`: the twelve names from the plan; kotpass's notice names its three bundles; Commons Lang lists its NOTICE and the Apache text; no name twice.
- `everyTextIsInTheAppAndEveryTextInTheAppIsNamed`: no missing text and no orphan.
- `thePoppinsAndMlKitTextsAreExactCopies`: Poppins byte-equal to `design/fsb/fonts/poppins-license.txt`; ML Kit's sha256.
- `fontAwesomeIsListedOnlyWithTheVaultGlyph`: in `all(true)`, not in `all(false)`, `all(false)` is `all(true)` without it, `all(File(root, ic_vault.xml).isFile)` holds it exactly when the file exists, and it names no text.
- `theProvenanceNamesEveryTextAndItsHash`: the section names every file in the folder, in backticks, with its sha256, and names `LicencesTest` and `android/app/build.gradle.kts`.
- `theDialogLooksTheGlyphUpByNameAndReadsTextsOffTheMainThread`: `getIdentifier("ic_vault", "drawable"`, no `R.drawable`, one `assets.open(`, inside a `withContext(Dispatchers.IO) {` block found by brace matching, inside `produceState`; the full-screen `DialogProperties` and the `LazyColumn`.
- `theSettingsTabOpensTheListDirectlyAboveTheVersion`: the line before `Text("▽"` is `LicencesRow()`, once, after `Group(SettingsCopy.DATA)`.
- `theWordsAreSentenceCaseWithNoEmojiOrExclamation`.
- `noTextCarriesAForbiddenNeedleOrEmoji`: reads the 12 needles out of `android/check-forbidden.mjs` (which itself scans only `.kt`, `.kts`, `.xml` and `.java`) and checks every text in the folder for them and for emoji.

A mutation check, reverted at once: listing OkHttp at 5.5.0 failed `LicencesTest` (1 of 10).

Task 3's `<verify>` line, run as written with the literal `70da43f` after both commits and this section, exited 0. Its Gradle run with `--rerun-tasks` (44 tasks executed) gave the same 85 suites, 805 tests, 0 failures, 0 errors, 1 skipped, with `LicencesTest` at 10; `npx tsc --noEmit -p .` in `vendor/fsb/mcp` was clean. `node --test` was not run: no server file changed. STATE.md and ROADMAP.md were not touched; the orchestrator commits the planning docs.

### Licence texts

| File | Source | SHA-256 |
| ---- | ------ | ------- |
| `apache-2.0.txt` | `keemobile/kotpass` tag `0.13.0`, `kotpass/src/main/java/org/apache/commons/lang3/LICENSE.txt` | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `commons-lang-NOTICE.txt` | same tag, `kotpass/src/main/java/org/apache/commons/lang3/NOTICE.txt` | `73c3dd73ad54910699e4e364345798d083a9126b9799663d4bdce8d7468b7f66` |
| `kotlin-xml-builder-LICENSE.txt` | same tag, `kotpass/src/main/kotlin/org/redundent/kotlin/xml/LICENSE.txt` | `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1` |
| `mit-kotpass.txt` | same tag, `LICENSE.txt` | `67d2dd2de476750a80d5f86d03a1f98195c59cc4e033f69f4cd8f79d5a59fb1e` |
| `bouncycastle.txt` | same tag, `Argon2Engine.kt` lines 2 to 20, comment markers and `<p>` tags removed | `176580c5c17bc7430aef245da0aba30825265150c87b8fe786da46f0c27a809b` |
| `go-re2j.txt` | `google/re2j` tag `re2j-1.9`, `LICENSE` | `26a6133577cc8e48d7c002ac4d4a554786e7c0e1732e10f2db205e5e494c411b` |
| `mlkit-third-party-licenses.txt` | `third_party_licenses.txt` in `barcode-scanning-17.3.0.aar`, Gradle cache, 1,147,454 bytes, byte for byte; it carries 8 Unicode replacement characters from the original | `e9b45ff61aa848676acbf17cc816b2bc3dbf9ae1b57b92ea4018bb0a44347614` |
| `ofl-1.1-poppins.txt` | `design/fsb/fonts/poppins-license.txt` | `6be04893d770899a015649c7aa3b582f871b272f8747a92b78b17c3e5c8b2573` |

Everything was fetched into a fresh `mktemp -d` folder and only the final texts were copied in. Each was scanned for the 12 `check-forbidden.mjs` needles, for emoji, and for any non-printable byte: none.

Kotlin Xml Builder: its text is the Apache License 2.0, but `cmp` found it differs from Commons Lang's copy (a leading blank line in Commons Lang's, and `{}` rather than `[]` in the appendix's placeholder lines). As the plan says for that case, it is its own asset, `kotlin-xml-builder-LICENSE.txt`, and its entry uses it.

### Dependency-report lines used

From `(cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath)`, JDK 17, line numbers in that report:

```
7:   +--- org.jetbrains.kotlin:kotlin-stdlib:2.2.10 -> 2.2.21
117: +--- org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0
615: +--- com.squareup.okio:okio:3.18.1
963: +--- com.squareup.okio:okio:3.15.0 -> 3.18.1 (*)
891: +--- com.google.android.gms:play-services-basement:18.4.0
895: +--- com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1
911: +--- com.google.android.gms:play-services-base:18.5.0
916: \--- com.google.android.gms:play-services-tasks:18.2.0
920: +--- com.google.android.odml:image:1.0.0-beta1
926: +--- com.google.mlkit:barcode-scanning-common:17.0.0
928: \--- com.google.mlkit:vision-common:17.0.0 -> 17.3.0
940: \--- com.google.mlkit:common:18.6.0 -> 18.11.0
954: \--- com.google.mlkit:vision-interfaces:16.3.0
146: +--- androidx.lifecycle:lifecycle-runtime:2.6.1 -> 2.10.0 (*)
188: +--- androidx.savedstate:savedstate:1.4.0 -> 1.5.0
48:  +--- androidx.annotation:annotation:1.8.1 -> 1.10.0
136: \--- androidx.collection:collection:1.0.0 -> 1.6.0 (*)
837: \--- androidx.media3:media3-common:1.9.0
763: +--- androidx.appcompat:appcompat:1.1.0 -> 1.6.1
798: +--- androidx.fragment:fragment:1.3.6
457: +--- androidx.window:window:1.5.0
841: +--- com.google.guava:guava:33.3.1-android
644: +--- com.google.dagger:dagger:2.59
845: +--- org.checkerframework:checker-qual:3.43.0
198: +--- org.jetbrains.kotlinx:kotlinx-serialization-core:1.7.3
630: +--- org.jetbrains.kotlinx:atomicfu:0.28.0
921: +--- com.google.firebase:firebase-components:16.1.0
901: +--- com.google.android.datatransport:transport-runtime:2.2.5 -> 2.2.6
645: +--- jakarta.inject:jakarta.inject-api:2.0.1
8:   \--- org.jetbrains:annotations:13.0 -> 23.0.0
60:  +--- org.jspecify:jspecify:1.0.0 -> 1.0.1
```

Licence names for the indirect libraries come from their POMs in the Gradle cache: ML Kit's are the ML Kit Terms of Service (including `play-services-mlkit-barcode-scanning`), Play services base, basement and tasks and the ODML image library are the Android Software Development Kit License, `checker-qual` is MIT, and the rest are Apache 2.0. Commons Lang 3.17.0 and Kotlin Xml Builder 1.9.3 are the versions kotpass's README names at tag `0.13.0`.

### Public names as committed

```kotlin
// shell/OpenSourceLicences.kt
internal data class Licence(
    val name: String, val version: String, val licence: String, val notice: String,
    val textAssets: List<String>, val artifacts: List<String>,
)   // version is "" for an entry that groups several libraries; their versions are in notice
internal object OpenSourceLicences {
    const val TITLE = "Open-source licences"
    const val DIRECTORY = "licenses"
    const val CLOSE = "Close"
    const val LOADING = "Loading."
    fun all(hasVaultGlyph: Boolean): List<Licence>
}
// shell/LicencesDialog.kt
@SuppressLint("DiscouragedApi") @Composable internal fun LicencesRow()
@Composable private fun LicencesList(entries: List<Licence>, close: () -> Unit, view: (String) -> Unit)
@Composable private fun LicenceText(name: String, close: () -> Unit)
```

`all(hasVaultGlyph)` order: Jetpack Compose; AndroidX Activity; AndroidX Core; CameraX; Other AndroidX libraries; OkHttp; Okio; Kotlin standard library; kotlinx.coroutines; RE2/J; ML Kit barcode scanning; Google Play services libraries ML Kit uses; Other libraries these use; kotpass; Bouncy Castle, in kotpass; Apache Commons Lang 3, in kotpass; Kotlin Xml Builder, in kotpass; Poppins; and, only with the glyph, Font Awesome Free, vault icon.

### Deviations

- [Rule 2] An entry the plan did not list, "Other libraries these use": Guava 33.3.1-android with failureaccess, Dagger 2.59, Jakarta Inject, javax.inject, Firebase components, annotations and encoders, Google data transport, kotlinx.serialization 1.7.3, atomicfu 0.28.0, JetBrains annotations, JSpecify, Error Prone, J2ObjC and AutoValue annotations, JSR 305 and the Checker Framework qualifiers 3.43.0. The dependency report shows them in the release runtime classpath (Guava and checker-qual through CameraX's Media3, Dagger and atomicfu through `camera-camera2-pipe`, kotlinx.serialization through SavedState, the Firebase and data-transport libraries through ML Kit). The release build does not shrink, so they ship, and a list of "every shipped component" without them would be untrue. Licence: Apache 2.0, and MIT for the Checker Framework qualifiers, whose text is among ML Kit's notices.
- The extra text `kotlin-xml-builder-LICENSE.txt`, the plan's own branch for a `cmp` mismatch. The verify loop names seven files; the path allowlist admits the eighth.
- The ML Kit entry's notice adds the versions of ML Kit common, vision common, vision interfaces, barcode scanning common and the bundled scanner between the plan's two sentences. The Play services entry also names the ODML image library, which is under the same licence.
- Grouped entries (Other AndroidX libraries, Google Play services, Other libraries, Bouncy Castle) have an empty `version`, and the list then shows the name alone.
- `CLOSE` and `LOADING` live in `OpenSourceLicences` beside `TITLE`, outside `SettingsCopy`'s reflection check; `LicencesTest` checks them the same way. `LicencesRow` carries `@SuppressLint("DiscouragedApi")` for `getIdentifier`, which is the plan's lookup. The viewer reads with `bufferedReader().use { it.readLines() }`, so the stream is closed, inside `runCatching`, so a missing text shows an empty page rather than crashing.
- `bouncycastle.txt`: the Javadoc `<p>` lines became blank lines with the comment markers; the words are unchanged. Recorded in PROVENANCE.
- README: "measured on the short edge" added after the screenshot sizes. `docs/phone-capabilities.md`: the limit cell keeps MiB, as the store counts, and says Settings labels these MB and means MiB, per the plan check.
- DEVICE-GAP holds the plan's 13 checks, with Task 1b's and Task 2's device checks merged into them (grey dot, the chips on a 360 dp phone, the live-session Unpair and re-pair without a restart, `dumpsys media_session`, the Kill Switch caption, the Rules days line, a storage-limit sweep, landscape at Sharper, stills at 720, the Price as dialog, each action's toast, requests refused while the notification ask shows), and a 14th from RESEARCH's list: the Accessibility settings button. Task 1b's and Task 2's SUMMARY sections now point to it; their lists were left in place.
- Tests beyond the plan's list: the words check, the needles-and-emoji check of every text, the hashes in PROVENANCE, and the exact-coordinate check of every listed artifact.

### Device checks (not run: no phone, no adb)

All in the 261216-hhy section of `android/DEVICE-GAP.md`, checks 1 to 14. This task's own: 13 (the list opens, each text opens full screen, and the ML Kit text scrolls to its end) and 14 (Accessibility settings).

### Self-check

Passed. Commits `4cc1496` and `ff5becb` exist on `quick-261216-hhy`. The three new source files and the eight texts exist. No commit deletes a tracked file. The worktree is clean except for this untracked SUMMARY.

## Review fixes

The review ran in two parallel slices on 2026-12-16, after the branch was rebased onto the landed Vault tab (quick task 261216-cvu). Slice A, the plumbing, found 0 critical, 3 warning and 11 info items. Slice B, the UI, copy and licences, found 0 critical, 6 warning and 11 info items. Two fixers ran in parallel: slice A in this worktree, slice B on branch quick-261216-hhy-fixb, whose 13 commits were cherry-picked on top without conflicts. Each review file ends with a "## Fixes" section, finding by finding.

- Slice A, 14 commits (2485303 to 6a7475a): every PhoneSettings read falls back to its default on a wrong stored type; a dropped link that is not retried ends the pill's session; an approved action that could no longer answer within the server's 30 s returns `approval_expired`, with a cutoff per action rather than one global value; Unpair closes the socket before clearing the secret and does its file work off the main thread; the bridge's thread stops on every stop; Reconnect's double tap and a retry queued before the switch went off are handled; execute-action frames naming use_payment_method or invoke_capability are refused before any prompt; Delete all removes rows before recordings and reports a journal failure as -1. Nothing was skipped.
- Slice B, 13 commits: the volume hint names the notification's Kill only while it can show; Price as is read off the main thread, and Save leaves it alone until read; the Unpair confirm has one text per case and appears only once the terminal name has loaded; the Public Suffix List OkHttp ships is listed under the Mozilla Public License 2.0, with `mpl-2.0.txt` from publicsuffix/list at 19e7f32 and its hash in PROVENANCE; the not-monospace test can now fail; the shell's routing decisions are a pure `PanelHold` with six behaviour tests; system settings pages open behind a guard; the screenshot chips read "Standard" and "Sharper". B-IN-04 (Allow on the permission dialog pauses the agent) is documented as a device check, not changed.
- The orchestrator applied the two changes slice A left for slice B's files: Save runs the draft's save off the main thread (ff09639), and a failed Delete all says "Could not delete the recordings" (4af32a8).
- `android/DEVICE-GAP.md`: the chip labels in check 1 now match, and checks 15 to 30 hold the phone-only checks from both slices.
- Combined tree: `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave 1019 tests, 0 failures, 0 errors, 1 skipped, and "forbidden scan clean (12 needles)". `vendor/` is unchanged by this quick task.
