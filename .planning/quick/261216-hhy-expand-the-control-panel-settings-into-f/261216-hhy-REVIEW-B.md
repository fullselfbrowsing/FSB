---
phase: quick-261216-hhy
slice: B (Settings UI, licences, docs)
reviewed: 2026-12-16T21:05:00Z
depth: deep
files_reviewed: 31
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PlaybackCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencesDialog.kt
  - android/app/src/main/assets/licenses/apache-2.0.txt
  - android/app/src/main/assets/licenses/bouncycastle.txt
  - android/app/src/main/assets/licenses/commons-lang-NOTICE.txt
  - android/app/src/main/assets/licenses/go-re2j.txt
  - android/app/src/main/assets/licenses/kotlin-xml-builder-LICENSE.txt
  - android/app/src/main/assets/licenses/mit-kotpass.txt
  - android/app/src/main/assets/licenses/mlkit-third-party-licenses.txt
  - android/app/src/main/assets/licenses/ofl-1.1-poppins.txt
  - design/fsb/PROVENANCE.md
  - README.md
  - docs/phone-capabilities.md
  - android/DEVICE-GAP.md
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OverviewCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RecordingPlayerTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneDesignTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt
findings:
  critical: 0
  warning: 6
  info: 11
  total: 17
status: issues_found
---

# Quick task 261216-hhy, slice B: Code Review Report

**Reviewed:** 2026-12-16T21:05:00Z
**Depth:** deep
**Files reviewed:** 31
**Status:** issues_found
**Scope:** `git diff 70da43f..HEAD -- . ':!.planning'`, limited to slice B: the Settings UI, the licences and the docs. Slice A (the stores, the bridge, the gate, the service and `SettingsActions`) was traced only where slice B calls into it.

## Summary

Slice B matches D-01 in order and content:
- Appearance; Connection; Sessions and storage; Agent and safety; Data and about.
- The licences row comes directly before the version line, which is the last statement of the Data and about group.

Other things that hold:
- Every choice goes through the single `SettingsDraft` and the Save bar, which is unchanged.
- The four actions each ask once in an `AlertDialog`. Three of them run inside `withContext(Dispatchers.IO)`, and Unpair runs on the main thread, as the plan says.
- The `unpairs` routing in `ConsentActivity.Shell()` holds in each case:
  - Unpair while bound;
  - Unpair after a Rules request;
  - Unpair with FSB off;
  - a config change (`rememberSaveable`);
  - process death, where the re-sync without routing is correct.
- `LaunchedEffect(bound)` does not drop a Rules request's tab. While the panel stays the current screen, `ControlPanel` stays composed.
- The Overview's Reconnect button appears only on `reconnecting && waiting`. `waiting` is set only by `onReconnectSkipped`, and `reconnectNow()` clears it before it dials.

Licence checks:
- I checked the licence texts byte by byte where provenance claims a copy:
  - The ML Kit sha256 matches `unzip -p barcode-scanning-17.3.0.aar third_party_licenses.txt`.
  - The two Apache copies differ exactly as described.
  - The kotpass jar does carry `org.apache.commons.lang3`, `org.redundent.kotlin.xml` and the BC-derived engines.
- `:app:dependencies --configuration releaseRuntimeClasspath` (run offline) agrees with every version named in `OpenSourceLicences.kt`.
- `getIdentifier("ic_vault", "drawable", ...)` lists Font Awesome only when the glyph exists.

Project rules:
- The diff has no `"data""Sync"`, no `"QUERY_""ALL_""PACKAGES"`, no emoji (wider ranges also scanned) and no commit trailers.

Unit 4 overlap (read only):
- `git merge-tree --write-tree --name-only HEAD quick-261216-cvu` (Unit 4 at `82b054e`) conflicts only in `android/DEVICE-GAP.md` and `design/fsb/PROVENANCE.md`. Both are the expected keep-both appends.
- `ControlPanel.kt`, `ConsentActivity.kt`, `README.md`, `ShellScreenTest.kt` and the backup files merge by themselves.
- I extracted the merged tree into a temp directory and resolved the two conflicts keep-both there, never in either worktree. On it, `:app:testDebugUnitTest` passed: 960 tests, 0 failures, 1 skipped. `LicencesTest` passed there with `ic_vault.xml` present, so the Font Awesome entry appears.
- No name clashes: `Toggle` (now `internal`) is the only `Toggle` in the merged `shell` package, and none of `SettingsTab.kt`'s private helpers collide with Unit 4's files.

Tests:
- The eight slice-B test classes pass with `--rerun`: SettingsCopyTest 10, ShellScreenTest 11, NotificationAskTest 8, OverviewCopyTest 11, IndicatorTest 18, RecordingPlayerTest 9, PhoneDesignTest 5, LicencesTest 10.

The defects fall into four groups:
- copy that misstates a safety path (B-WR-01) and the Unpair outcome (B-WR-03);
- a main-thread read of the usage store that the codebase forbids elsewhere, and that a test now requires (B-WR-02);
- a shipped MPL-2.0 data file missing from the licence list (B-WR-04);
- tests that cannot fail, or that pin text in place of behaviour (B-WR-05, B-WR-06).

No Critical issues were found in slice B.

## Warnings

### B-WR-01: The Volume down x3 hint promises that the notification's Kill "always" works, but it does not show when notifications are off, and the same tab turns them off

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt:94`, shown at `SettingsTab.kt:185-186`

**Issue:** `VOLUME_HINT = "Kill Switch and the notification's Kill always work."` sits under the switch that removes the hardware kill chord. The notification's Kill action is not always available:
- On Android 13 and later with `POST_NOTIFICATIONS` denied, a foreground service's notification is not shown in the notification drawer; it appears only in the Task Manager.
- With app notifications turned off in system settings, or the "Agent" channel blocked, the action is gone. Turning notifications off is one tap away, in this tab's own Notifications switch.
- `NotificationsRow` reads `areNotificationsEnabled()`, which ignores a blocked "Agent" channel. The switch can therefore read On while no Kill action is posted.

With Volume down x3 off and notifications off, the only kill path left is opening the app and tapping Kill Switch. The hint tells the owner otherwise. Threat T-hhy-05 says the owner should not be told about a path that does not exist, and this hint does exactly that.

**Fix:** Make the hint follow the real state, or word it conditionally:
```kotlin
const val VOLUME_HINT = "Kill Switch on Overview always works. Kill in the notification works while notifications are on."
```
Better still, when the draft has `volumeKill = false` and notifications (or the Agent channel, via `getNotificationChannel(CHANNEL).importance != IMPORTANCE_NONE`) are off, show a warning-hue line under the switch, so the owner does not save a state where only the in-app Kill Switch remains without knowing it.

### B-WR-02: `savedPriceAs()` reads the `phone-usage` store on the main thread in composition, and a test now requires it

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt:87-99`, called from `ControlPanel.kt:117` (`savedSettings()`) on every panel open, on any tab. Pinned by `SettingsCopyTest.kt:199`.

**Issue:**
- `remember(context) { context.getSharedPreferences(UsageMeter.PREFS, ...) }` followed by `storedPriceAs(prefs)` calls `getString` during the first composition. If no one in the process has loaded `phone-usage.xml`, which is the case when FSB is off in Accessibility, `getString` blocks the main thread until the whole file is read and parsed.
- That file holds every `d/<date>/<model>` usage bucket. It is the same store the codebase deliberately keeps off the main thread:
  - `ControlPanel.kt:209`: "The meter reads its prefs and prunes when it installs, so that happens off the main thread";
  - `ShellScreenTest.kt:149` forbids `remember { UsageMeter.install(`.
- The Overview's IO install cannot help, because `savedSettings()` runs in the first composition, before any `produceState` starts.
- `SettingsCopyTest` claims to keep "the main thread out of it", but it asserts that this exact main-thread `getSharedPreferences(UsageMeter.PREFS, ...)` call is present.
- A smaller, related read: `phoneSettings()` reads the tiny `phone-settings.xml` the same way. That mirrors `appearance()` and is acceptable.

**Fix:** Load the stored model off the main thread, and keep the Save bar from treating the load as an edit:
```kotlin
@Composable
private fun savedPriceAs(): Pair<Boolean, String?> {          // loaded, value
    val context = LocalContext.current
    var state by remember { mutableStateOf(false to (UsageMeter.current?.priceAs())) }
    LaunchedEffect(Unit) {
        val prefs = withContext(Dispatchers.IO) {
            context.getSharedPreferences(UsageMeter.PREFS, Context.MODE_PRIVATE).also { it.getString(UsageMeter.PRICE_AS, null) }
        }
        state = true to storedPriceAs(prefs)
        // register the filtered listener here, unregister in a DisposableEffect keyed on prefs
    }
    return state
}
```
Then disable the Price as row until the value has loaded. Replace the `SettingsCopyTest` pin with one that asserts no `getSharedPreferences(UsageMeter.PREFS` call outside a `withContext(Dispatchers.IO)` block. The brace-matching `blocks()` helper in `LicencesTest` already does this kind of check.

### B-WR-03: The Unpair confirm misstates what happens in the FSB-off case that amendment 16 requires, and drops the terminal hint while the binding is still loading

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt:54-64`; `SettingsTab.kt:138, 152-158`

**Issue:** D-04 is binding: "Each action's confirm states exactly what is deleted and what stays." Two problems:
1. With FSB off in Accessibility and a binding still stored, Unpair is offered (`paired` only checks that a secret exists) and goes through `SettingsActions.unpair`'s file-only path. The body still says "This phone forgets its pairing and disconnects from the terminal. Accessibility stays on." Nothing is connected, and Accessibility is off, not "on". DEVICE-GAP check 3 tests this exact case, so the owner will read the false sentence.
2. `name` is `stored?.let { terminalName(it.second) }`, and `stored` is filled by a `produceState` on IO. The Unpair button is shown as soon as `paired` is true, which can be before `stored` lands. Until then `unpairBody(null)` drops the `pair --phone --forget <name>` sentence, which answer 4 requires.

**Fix:**
```kotlin
// SettingsCopy
private const val UNPAIR_BODY = "This phone forgets its pairing and ends any connection to the terminal. FSB's " +
    "Accessibility setting is not changed. Your recordings, saved logins and app memory stay on this phone. " +
    "To use the agent again, scan a new code."
// SettingsTab
if (paired && stored != null) { DangerAction(..., SettingsCopy.unpairBody(name), ...) }
```
Also add a `SettingsCopyTest` assertion that the body makes no claim about Accessibility being "on".

### B-WR-04: OkHttp's Public Suffix List (MPL 2.0) ships in the APK and is not in the Open-source licences list

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt:51-52`

**Issue:**
- `com.squareup.okhttp3:okhttp-android:5.5.1` packages `assets/PublicSuffixDatabase.list` (132,737 bytes). It is present in `app-debug.apk` beside `assets/licenses/`.
- That data is the Public Suffix List, published under the Mozilla Public License 2.0. MPL 2.0 section 3 requires recipients to be told it is MPL-governed and where to get a copy.
- The OkHttp entry names only Apache 2.0 and "Square, Inc.", and no other entry mentions the list.
- The task's requirement is that the list match "everything else that ships". `LicencesTest` cannot catch this, because it compares only against `build.gradle.kts` coordinates. An MPL 2.0 text does exist in the app, inside ML Kit's notices for Eigen, but nothing points the reader to it for this file.

**Fix:** Add an entry next to OkHttp and state where the text is:
```kotlin
add(Licence("Public Suffix List, in OkHttp", "", "Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/",
    "Mozilla Foundation and contributors. The list OkHttp ships as PublicSuffixDatabase.list; its source is " +
        "https://publicsuffix.org/list/.", listOf("mpl-2.0.txt"), emptyList()))
```
Ship `mpl-2.0.txt` (record its source and sha256 in PROVENANCE), or name the ML Kit file that already contains the MPL 2.0 text. To guard the class of bug, add a `LicencesTest` case that lists the `assets/` entries of each runtime AAR in the Gradle cache. A cheaper option: keep a checked-in allowlist of the non-code files the APK contains (`PublicSuffixDatabase.list`, `mlkit_barcode_models/*.tflite`, the `lib/*/*.so` names), and fail when a new one appears.

### B-WR-05: SettingsCopyTest's check that "Paired over" and "Binding expires" are not monospace can never fail (mutation-proven)

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt:179-183`

**Issue:**
```kotlin
val call = tab.substringAfter("ConnectionRow(SettingsCopy.$label,").substringBefore("monospace")
assertFalse(label, call.contains("monospace = true"))
```
`substringBefore("monospace")` strips the word the assertion looks for, so `call` can never contain `"monospace = true"`. I proved it on a temp copy of the merged tree: changing `SettingsTab.kt:142` to `ConnectionRow(SettingsCopy.PAIRED_OVER, SettingsCopy.transport(dial), monospace = true)` leaves `SettingsCopyTest` green. Amendment 19 (monospace only for the name and the address) is half unguarded.

**Fix:**
```kotlin
val call = tab.substringAfter("ConnectionRow(SettingsCopy.$label,").substringBefore("\n                    ConnectionRow(")
    .substringBefore("\n                }")
assertTrue(label, call.contains("monospace = false"))
assertFalse(label, call.contains("monospace = true"))
```
Alternatively, end the slice at the call's closing parenthesis with a small paren matcher, as `LicencesTest.blocks()` does for braces.

### B-WR-06: The amendment-16 routing and the new `LaunchedEffect(bound)` are proven only by source-text pins

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt:220-260`; also `IndicatorTest.kt:386-390`

**Issue:**
- Every assertion in `everyUnpairLandsOnThePairingPageAndTheSettingsTabSitsInThePanel` is a `contains` or `indexOf` on `ConsentActivity.kt` and `ControlPanel.kt`. No routing behaviour runs.
- The guarantees the owner was promised have no executing test:
  - each Unpair lands on the pairing page, whether bound, after a Rules request, or with FSB off;
  - a restored `unpairsSeen` greater than a restarted counter does not route;
  - `LaunchedEffect(rulesRequest)` and `LaunchedEffect(bound)` resolve to `panel = false` on a first composition that is both bound and Rules-requested;
  - a panel opened before pairing is let go once the phone binds.
- The pins check the order of statements in the source, not the order or effect at runtime.
- `IndicatorTest` adds a pin that depends on exact whitespace (`",\n                HandsetState.waiting.value)"`): a reformat fails it, and a semantic change that keeps the text passes.

**Fix:** Pull the shell's panel decisions into a pure reducer beside `shellScreen()`, test it with sequences, and keep only a one-line pin that `Shell()` calls it:
```kotlin
internal data class PanelState(val panel: Boolean, val unpairsSeen: Long)
internal fun onUnpairs(s: PanelState, unpairs: Long) =
    PanelState(if (unpairs > s.unpairsSeen) false else s.panel, unpairs)
internal fun onBound(s: PanelState, bound: Boolean) = if (bound) s.copy(panel = false) else s
internal fun onRulesRequest(s: PanelState, request: Int) = if (request > 0) s.copy(panel = true) else s
```
Test cases:
- Rules request, then Unpair, gives Pairing;
- FSB off: open the panel, then Unpair, gives Pairing;
- restored seen=5 with a new process counter at 0: no routing, and seen becomes 0, so the next Unpair routes;
- bound plus a Rules request on first composition gives Panel.

In `IndicatorTest`, assert with a whitespace-insensitive regex instead.

## Info

### B-IN-01: An action's outcome toast is lost if the Settings tab leaves composition before the IO finishes

**File:** `SettingsTab.kt:116, 170-200`

**Issue:** The three IO actions launch in `rememberCoroutineScope()`. Switching tabs, or any configuration change (theme, font scale, locale; the activity is portrait-locked but not otherwise), cancels the scope. The blocking body still finishes, but `withContext` then throws `CancellationException`, and `toast(...)` never runs. With the service on, `deleteAllSessions()` takes the recording lock and can wait behind a sweep, so the window is not instant. D-02 asks that the outcome be shown.

**Fix:** Run the block under `withContext(NonCancellable + Dispatchers.IO)` and post the toast with `context.applicationContext`, or launch from an activity-scoped `lifecycleScope`.

### B-IN-02: "Nothing to delete" can follow a delete that removed recordings

**File:** `SettingsTab.kt:170-173` (copy in `SettingsCopy.kt:86-90`)

**Issue:** The toast counts journal rows only. `deleteAllSessions()` returns `recorder.journal?.deleteAll() ?: 0` after `stills.deleteAll()`. Recordings with no row, or a null journal, are deleted but reported as "Nothing to delete".

**Fix:** Return the larger of the rows removed and the recording directories removed. `RecordingStore.deleteAll` already returns its count; slice A owns that return value.

### B-IN-03: The overlay pill still says "Reconnecting to terminal" while nothing retries

**File:** `indicator/VisualSession.kt:254, 343` (read through `OverlayBadge.kt:252`)

**Issue:** With Reconnect automatically off, the header and the notification say Disconnected (answer 8). The on-screen pill over the driven app shows "Reconnecting to terminal" until the session grace ends. `OverlayBadge.kt` is off-limits (D-08), but `VisualSession` is not. Answer 8 named only the header and the notification, so this is a gap in the plan, not a deviation from it.

**Fix:** In a follow-up, pass `HandsetState.waiting` into `VisualSession` and show "Disconnected" with the same tone.

### B-IN-04: With FSB on, tapping Allow on the Settings tab's permission dialog pauses the agent

**File:** `SettingsTab.kt:350-352`; `PhoneAccessibilityService.kt:625-630`

**Issue:** Only `ConsentActivity`'s own window counts as a local touch. The permission controller is a different package, so the owner's tap on Allow trips `pauseLatch`. The agent is not stopped (the exemption works), but it is left paused. DEVICE-GAP check 12 says only "the agent is not stopped".

**Fix:** Add "the agent is paused, and Resume agent continues it" to DEVICE-GAP check 12, or treat a touch on a `.permissioncontroller` window as local while `awaitingNotificationPermission` is true.

### B-IN-05: Opening the system settings pages is not guarded against a missing activity

**File:** `SettingsTab.kt:203-205, 353-354`

**Issue:** `startActivity(ACTION_APP_NOTIFICATION_SETTINGS)` and `startActivity(ACTION_ACCESSIBILITY_SETTINGS)` throw `ActivityNotFoundException` on a stripped build, which crashes the app process and the accessibility service with it. `askForNotificationsFromSettings()` wraps its own fallback in `runCatching` for this exact reason (SUMMARY, Task 2 deviations), and the main path does not.

**Fix:** Wrap both in `runCatching { ... }` and toast on failure.

### B-IN-06: NotificationAsk's class kdoc still says the ask happens only while the service is off

**File:** `NotificationAsk.kt:3-18`

**Issue:** The first paragraph ("only while FSB's accessibility service is off") now describes only `due()`. `askFromSettings()` runs with the service on.

**Fix:** Add one sentence to the class kdoc naming the second path and the exemption that covers it.

### B-IN-07: The indirect library versions in the licence list are typed by hand and checked by nothing

**File:** `OpenSourceLicences.kt:38-74`; `LicencesTest.kt:32-55`

**Issue:** `LicencesTest` checks only the 12 direct `implementation` coordinates. The values below are hand-copied from a one-off dependency report and will go stale silently on any bump:
- the BOM's "UI 1.13.0, Material 3 1.5.0";
- Okio 3.18.1, stdlib 2.2.21 and coroutines 1.9.0;
- the "Other AndroidX libraries" and "Other libraries these use" version strings;
- the Play services versions.

The versions are correct today: I re-ran the report offline and every one agrees.

**Fix:** Have a small Gradle task write `releaseRuntimeClasspath`'s resolved `group:artifact:version` list to `build/`. Then have `LicencesTest` assert that every version named in an entry is in it, and that every resolved group is covered by some entry.

### B-IN-08: The two Screenshot detail chips do not fit a 360 dp screen at font scale 1.1 or above

**File:** `SettingsTab.kt:189-190`; `Choice` at `ControlPanel.kt:625-629`

**Issue:** `Choice` is a non-wrapping `Row`. The space inside the panel is 360 - 48 - 32 - 2 = 278 dp. "Standard (720 px)" plus "Sharper (1080 px)" in labelLarge measures about 271 dp at scale 1.0 and about 294 dp at 1.1, so the second chip is squeezed, and its label wraps or is cut. DEVICE-GAP check 1 lists this as a device check.

**Fix:** Label the chips "Standard" and "Sharper" and move "720 px" and "1080 px, short edge" into the hint, or let `Choice` use `FlowRow`.

### B-IN-09: The storage limit's labels and hint leave out two facts the SUMMARY tells the owner

**File:** `SettingsCopy.kt:69-71, 150`

**Issue:**
- "512 MB" cannot be reached: 30 recordings of at most 16 MiB each is 480 MiB.
- "MB" means MiB.

`STORAGE_HINT` ("The oldest recordings go first.") says neither. The SUMMARY's "For the owner" bullet says "The Settings hint says so", but only `KEEP_HINT` mentions the 30-session cap.

**Fix:** Change the hint to "The oldest recordings go first. At most 30 sessions of up to 16 MiB are kept, so 512 MB is never reached." Or correct the SUMMARY bullet.

### B-IN-10: README wording

**File:** `README.md:279, 282`

**Issue:**
- "...and the model usage is priced as." is not a sentence.
- "Choices wait for Save." does not cover the Notifications switch, which acts at once (`SettingsTab.kt:334-338`).

**Fix:** Use "and Price as, the model that usage is priced at." Use "Choices wait for Save; the Notifications switch opens Android's own setting at once."

### B-IN-11: The Unpair confirm writes files on the main thread and can wait on the recording lock

**File:** `SettingsTab.kt:153-158` (the body is slice A's `PhoneAccessibilityService.unpair()`)

**Issue:** On the main thread, Unpair does the following:
- `KillSwitch.revoke` reads and rewrites the token file;
- it deletes the pending pair;
- `closeSession()` writes the journal and the memory TSV and finishes the stills session, which needs `SessionRecording`'s lock.

A Delete all recordings still running on IO holds that lock while it deletes up to 30 directories, so an Unpair tapped right after it blocks the UI thread. An `IOException` from `writeText` would also crash the process, and the service with it. Both follow the existing Kill Switch pattern, and the plan chose the main thread.

**Fix:** A slice A decision. Run the file work on the observation handler and post `HandsetState.unpaired()` back to the main thread, or at least `runCatching` the revoke.

---

_Reviewed: 2026-12-16T21:05:00Z_
_Reviewer: Claude (gsd-code-reviewer), slice B_
_Depth: deep_
