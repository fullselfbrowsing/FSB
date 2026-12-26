---
quick_id: 261216-cvu
status: complete
verification: human_needed
date: 2026-12-16
subsystem: android-shell
tags: [vault, kdbx, pin, biometric, import, export, accessibility]
---

# Quick task 261216-cvu: give the vault its own tab with FSB's icon, PIN lock, forms, groups, import and export

## Task 1

Lock, surface, icon and the tab shell. VaultActivity's settings mode moved into the Vault tab. Gate base `27f507e`; branch `quick-261216-cvu`.

### Commits

| Commit | Message | Files |
|---|---|---|
| `7ad8a3a` | feat(quick-261216-cvu): add the vault tab's pin lock with fsb's throttle, the picker hold, the screen-off lock and the vault surface count | `vault/VaultLock.kt` (new), `shell/VaultSurface.kt` (new), `vault/VaultRecovery.kt`, `res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`, `BackupRulesTest.kt`, `vault/VaultLockTest.kt` (new) |
| `76aa095` | feat(quick-261216-cvu): give the vault its own tab under fsb's vault icon, with the status card, setup, locked and unlocked states, and move the vault settings screen into it | `res/drawable/ic_vault.xml` (new), `design/fsb/icons/fontawesome-LICENSE.txt` (new, byte copy), `design/fsb/PROVENANCE.md`, `README.md`, `vault/VaultIndex.kt`, `vault/VaultStore.kt`, `shell/VaultTab.kt` (new), `shell/VaultScreenOps.kt` (new), `shell/VaultCopy.kt` (new), `shell/PinBoxes.kt` (new), `shell/VaultActivity.kt`, `shell/ControlPanel.kt`, `shell/ConsentActivity.kt`, `shell/ProductUi.kt`, `PhoneAccessibilityService.kt`, and the tests `shell/VaultTabSourceTest.kt` (new), `shell/ScreenCaptureTest.kt`, `shell/RulesLoadTest.kt`, `shell/ShellScreenTest.kt`, `vault/VaultSafetyTest.kt`, `vault/VaultIndexTest.kt`, `vault/VaultRecoveryTest.kt`, `vault/VaultSequenceTest.kt` |
| `6c9f6ee` | docs(quick-261216-cvu): log the vault tab's lock, capture block and recovery checks still to make on a phone | `android/DEVICE-GAP.md` |

No trailer on any commit. Nothing under `vendor/` changed. No new dependency. `OverlayBadge.kt` is untouched.

### Tests

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: BUILD SUCCESSFUL, 44 of 44 tasks executed. 79 suites, 752 tests, 1 skipped, 0 failures, 0 errors. The baseline at `c850695` was 77 suites, 727 tests, 1 skipped.
- The plan's targeted run: VaultLockTest 16, VaultTabSourceTest 6, ScreenCaptureTest 5, BackupRulesTest 3, VaultSafetyTest 23, VaultIndexTest 9, VaultRecoveryTest 7, VaultSequenceTest 29, RulesLoadTest 3, ShellScreenTest 10, BrandFoldParityTest 17. All pass.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: exit 0.
- Gates: no forbidden foreground-type word, no all-packages permission and no emoji in `git diff 27f507e` outside `.planning`. Only `VaultActivity.kt` and `VaultTab.kt` name `LayoutParams.FLAG_SECURE`. `visibleScreens` is gone. `fsb-phone-vault-lock.xml` is excluded twice in `data_extraction_rules.xml` and once in `backup_rules.xml`.
- New compiler warnings: three deprecations in `PinBoxes.kt`, for the value-based `BasicTextField` and `PasswordVisualTransformation`. The plan names that `BasicTextField`. The transformation stays because Compose fills the field's accessibility text from it, so the semantics hold bullets, not digits.

### Public names as committed (for Tasks 2, 3a and 3b)

`vault/VaultLock.kt`, package `com.fullselfbrowsing.phone.vault`:

```kotlin
internal enum class LockState { Checking, NotSetUp, Locked, Unlocked }
internal sealed interface PinResult {
    data object Ok; data class Wrong(val attemptsLeft: Int, val retryAfterMs: Long); data class Wait(val retryAfterMs: Long)
    data object BadLength; data object NotSetUp; data object Failed
}
internal object PinThrottle {
    const val FREE_ATTEMPTS = 5; const val BASE_DELAY_MS = 30_000L; const val MAX_DELAY_MS = 900_000L
    fun delayAfter(failures: Int): Long
    fun retryAfter(failures: Int, lockedUntil: Long, now: Long): Long
    fun attemptsLeft(failures: Int): Int
}
internal class VaultLockStore(prefs: SharedPreferences, now: () -> Long, derive: (CharArray, ByteArray, Int) -> ByteArray,
    iterations: () -> Int, random: SecureRandom) {
    fun isSet(): Boolean; fun length(): Int; fun set(pin: CharArray): Boolean; fun verify(pin: CharArray): PinResult
    fun change(current: CharArray, next: CharArray): PinResult; fun clear(): Boolean; fun waitMs(): Long
    companion object { VERSION = "v"; SALT = "salt"; HASH = "hash"; ITERATIONS = "iterations"; LENGTH = "length"
        FAILURES = "failures"; LOCKED_UNTIL = "lockedUntil"; SALT_BYTES = 16 }
}
internal class LockSession {
    fun holdForPicker(now: Long); fun releaseHold(); fun leave(now: Long): Boolean; fun cameBack(now: Long): Boolean
    fun screenOff(): Boolean; fun pickerOpen(now: Long): Boolean
    companion object { const val HOLD_START_MS = 10_000L; const val HOLD_MS = 300_000L }
}
internal object VaultLock {
    const val PREFS = "fsb-phone-vault-lock"; val LENGTHS = listOf(6, 8)
    const val MIN_ITERATIONS = 100_000; const val MAX_ITERATIONS = 2_000_000
    val state: StateFlow<LockState>                 // starts at Checking
    @Volatile var generation: Int                   // private set; moves on every lock, leave-lock, screen-off and forget
    fun install(context: Context)                   // blocking, call off main; Checking -> NotSetUp or Locked, once
    fun setUp(context: Context, pin: CharArray, done: (Boolean) -> Unit)
    fun unlock(context: Context, pin: CharArray, done: (PinResult) -> Unit)
    fun check(context: Context, pin: CharArray, done: (PinResult) -> Unit)   // counted, leaves the state alone
    fun change(context: Context, current: CharArray, next: CharArray, done: (PinResult) -> Unit)
    fun lock()
    fun forget(context: Context, done: (Boolean) -> Unit)
    fun holdForPicker(now: Long)                    // only while Unlocked AND the screen-off receiver is registered
    fun releaseHold()
    fun leave(now: Long); fun cameBack(now: Long); fun screenOff()
    fun pickerOpen(now: Long): Boolean
    fun pinLength(context: Context): Int            // reads prefs, off main
    fun pbkdf2(pin: CharArray, salt: ByteArray, iterations: Int): ByteArray
    fun calibrate(sampleMs: Long): Int
}
```

Every `done` runs on the main thread. Every CharArray handed to VaultLock is zeroed. Times for `holdForPicker`, `leave`, `cameBack` and `pickerOpen` are `SystemClock.elapsedRealtime()`.

`shell/VaultSurface.kt`:

```kotlin
internal object VaultSurface {
    @Volatile internal var clock: () -> Long            // SystemClock.elapsedRealtime()
    @Volatile internal var pickerOpen: (Long) -> Boolean // VaultLock::pickerOpen
    fun enter(); fun leave()                            // leave never goes below 0
    val visible: Boolean                                // count > 0 || pickerOpen(clock())
}
```

`shell/VaultScreenOps.kt`:

```kotlin
internal class VaultScreenOps(private val activity: ComponentActivity) {
    var busy: Boolean            // Compose state; operate and moveLegacy set it and clear it themselves
    var closed: Boolean          // private set
    fun close()                  // closed = true, cancels the prompt in flight
    fun <T : Any> operate(prompt: String, detail: String, verb: String, write: Boolean,
        op: (KeePassDatabase) -> OpResult<T>, done: (T?, String?) -> Unit)
    fun moveLegacy(done: (String) -> Unit)
    fun afterPromptCloses(next: () -> Unit)
    companion object { fun entriesWord(count: Int): String }
}
```

`shell/VaultCopy.kt`: `internal object VaultCopy` holds every string the tab shows, as `const val` or small functions: `wait(seconds: Long)`, `allDigits(count: Int)`, `wrongPin(count: Int)`, `resetBody(count: Int)`, `deleteVaultBody(count: Int)`, `lastBackup(date: String)`, `loginDeleteBody(title: String)`, `legacyLost(count)`, `moveTitle(count)` and `moveButton(count)`. Constants used so far include `TITLE`, `BETA`, `INTRO`, `CARD_TITLE`, `CHECKING`, `NO_VAULT`, `LOCKED`, `UNLOCKED`, the `PILL_*` labels, `CHOOSE_LENGTH`, `SIX_DIGITS`, `EIGHT_DIGITS`, `ENTER_PIN`, `CONFIRM_PIN`, `SET_UP`, `CREATING`, `VAULT_CREATED`, `PINS_DIFFER`, `UNLOCK_LABEL`, `UNLOCK`, `UNLOCKING`, `VAULT_UNLOCKED`, `FORGOT`, `RESET_TITLE`, `RESET_CONFIRM`, `VAULT_RESET`, `LOCK`, `VAULT_LOCKED`, `CHANGE_PIN`, `CURRENT_PIN`, `NEW_PIN`, `PIN_CHANGED`, `DELETE_VAULT`, `VAULT_DELETED`, `NO_BACKUP`, `AGENTS_*`, `SWITCH_LOGINS`, `SWITCH_CARDS`, `ITEMS`, `NO_ENTRIES`, `SHOW_MORE`, `NO_USERNAME`, `HIDDEN_FROM_AGENTS`, `NO_APP`, `REMOVE` ("Delete"), `DELETE_PROMPT`, `LOGIN_DELETED`, `CARD_DELETED`, `CARD_DELETE_BODY`, `CONFLICT`, `GONE`, `NOT_SAVED`, `FAILED`, `DONE` and `CANCEL`. The nested `object Recovery` holds `PANEL_TITLE`, `PANEL_BODY`, `START`, `NEW_VAULT_TITLE`, `NEW_VAULT_BODY`, `NEW_VAULT_CONFIRM`, `STARTED` and `START_FAILED`. None of them mentions export, .kdbx or restore.

`shell/PinBoxes.kt`: `@Composable internal fun PinBoxes(label: String, length: Int, value: String, onValueChange: (String) -> Unit, enabled: Boolean = true, onFull: (String) -> Unit = {})`.

`shell/ProductUi.kt`: `@Composable internal fun successHue(): Color`.

`shell/VaultTab.kt`:

```kotlin
internal data class VaultStatus(val entries: List<IndexEntry>, val total: Int, val legacy: Int, val recovery: VaultRecovery.Step,
    val legacyLost: Boolean, val switches: VaultSwitches, val denied: Set<String>, val backupAt: Long, val pinLength: Int)
internal fun loadVaultStatus(context: Context): VaultStatus   // off main; holds the pinned VaultStore.index(context).ownerEntries()
@Composable internal fun VaultTab()
// private, edited by name in later tasks:
private const val ENTRY_ROWS = 30
@Composable private fun StatusCard(lock: LockState)
@Composable private fun SetupState(status: VaultStatus?, say: (String) -> Unit, reload: () -> Unit)
@Composable private fun LockedState(status: VaultStatus, say: (String) -> Unit, reload: () -> Unit)
@Composable private fun UnlockedState(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit)
@Composable private fun ChangePinPanel(currentLength: Int, say: (String) -> Unit, close: () -> Unit, reload: () -> Unit)
@Composable private fun AgentSwitches(saved: VaultSwitches, say: (String) -> Unit)
@Composable private fun BackupLine(backupAt: Long)
@Composable private fun RecoveryPanel(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit)
@Composable private fun LegacyMoveRow(status: VaultStatus, ops: VaultScreenOps, reload: () -> Unit)
@Composable private fun EntrySection(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit)
// helpers: secondsLeft(until: Long): Long, PinRow(...), LengthChoice(...), SwitchRow(...), wipeVault(context, success, done), detailOf(entry)
```

`say` sets the one status line under the card, and `reload` bumps the `version` key that reloads `VaultStatus` on IO. The status also reloads whenever the lock state changes.

Vault data:

- `VaultIndex(val digest: String, val entries: List<IndexEntry>, val total: Int = 0)`. `build` sets `total = views.size`. `toJson` writes `"total"`, and `fromJson` reads it with `optInt` (default 0). `v` stays 1.
- `VaultIndex.BACKUP_AT = "vault.backup.at"` and `VaultIndex.BACKUP_CHANGES = "vault.backup.changes"`.
- `VaultRecovery.WipePorts { deleteFile(); clearState(); removeLegacy() }` and `VaultRecovery.reset(ports: WipePorts): Boolean`.
- `VaultStore.resetVault(context: Context, done: (Boolean) -> Unit)` and `VaultStore.setSwitches(context: Context, switches: VaultSwitches, done: (Boolean) -> Unit)`. Both run on `fsb-vault`, and their done runs on main. `resetPorts().clearState()` now removes both backup keys too.

Navigation: `ControlPanel(scan: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0, pairingStatus: String = "")` now holds `val openVault = { tab = "Vault" }` and `"Vault" -> VaultTab()`. `Overview(..., scan, openVault, stop)`.

### Decisions and notes

- **Calibration on the build machine** (JDK 17.0.15, PBKDF2WithHmacSHA256): 20,000 iterations took 17 to 21 ms after warm-up, which calibrates to 238,095 to 294,117 iterations. A full derivation then took 212 to 258 ms. On a phone, the sample runs once per set or change, cold, and the 100,000 floor holds whatever it measures.
- **The add form is gone until Task 2.** The tab lists entries, with Delete, and nothing else. There is no Logins/Cards switch, no search, and no Add login or Add card.
- **New phone copy strings:**
  - intro "Logins and cards FSB can fill for you. Encrypted on this phone, in the KeePass format.";
  - Setup helper "Your PIN locks this tab. FSB asks for it each time you come back to the app.";
  - existing entries "Your saved logins and cards stay. The PIN only locks this tab.";
  - Locked helper "Unlock to view, edit or save logins and cards.";
  - Unlocked helper "FSB asks for your PIN again after you leave the app, or press Lock.";
  - What agents see: "Over MCP", "Titles, usernames, apps; card brand, last four, name and expiry.", "Never a password, code or card number.";
  - resetBody and deleteVaultBody as the plan gives them, with the count;
  - the switches "Let the agent use saved logins" and "Let the agent use saved cards".
  - Every other string is FSB's own, from vault-page.js and control_panel.html at 83b9b3ba, or VaultActivity's own, moved unchanged.
- **PINs pass through Strings.** Each PIN row holds its digits in a plain `remember { mutableStateOf("") }`, never a saveable one. The String is cleared after each submit, and its `toCharArray()` copy goes to VaultLock, which zeroes it. The String itself cannot be zeroed and stays in memory until it is collected.
- **Configuration changes (amendment 13, accepted).** The screens are portrait, so rotation no longer drops input. Dark mode, font size, language and split-screen changes still recreate ConsentActivity. They drop a half-typed PIN, and the tab stays as it was, since `onStop` skips the lock on a configuration change.
- **Owner questions:**
  - The section title keeps FSB's "Beta" badge. That was the owner's call, and FSB shows it.
  - The agent is refused (`confirmation_pending`) while a vault file picker the tab opened is in front, for up to 5 minutes. A screen-off ends that window.

### Deviations

1. **[Rule 2] Fail closed on the picker hold.** `VaultLock.holdForPicker` holds only while the screen-off receiver is registered. If registration ever failed, a picker departure would lock as usual, rather than stay unlocked with nothing to catch a screen-off. `holdForPicker` is `@Synchronized`.
2. **[Rule 2] A lock during a derivation wins.** `setUp` and `unlock` record `generation` when they start. If the tab locked or the app was left while PBKDF2 ran, an `Ok` does not unlock: `setUp` leaves the new PIN stored and the tab Locked. The Locked screen says "Vault unlocked" only when the state really is Unlocked.
3. **[Rule 2] `forget` on a failed prefs clear** locks and bumps the generation, but stays out of NotSetUp, so a stored PIN is never shown as not set up. The tab then reports FSB's failed copy.
4. **Stricter PIN checks.**
   - `verify` treats a right-length PIN holding a non-digit as BadLength, which is not counted. PinBoxes already filters to digits, so this never shows.
   - `change` refuses a new PIN that is not 6 or 8 digits before it counts a try with the current one.
5. **PinBoxes width.** Eight boxes at 44 dp, with gaps, do not fit a 360 to 412 dp phone. Each box keeps the 44 by 52 shape at most and shrinks to share the row. A 3 dp focus ring, orange at 14%, sits around the active box when the field has focus. The tap handler that focuses the field and shows the keyboard is a `pointerInput`, not a clickable, so it adds no second semantics node.
6. **`VaultScreenOps.busy`** is set and cleared by `operate` and `moveLegacy` themselves, so the tab reads `ops.busy` and does not track it separately.
7. **`loadVaultStatus` reads the index twice.** Once is the literal `VaultStore.index(context).ownerEntries()` that VaultIndexTest pins, and once is for `.total`. `total = max(index.total, entries.size)` covers a commit landing between the two reads.
8. **The status card's glyph** is drawn at 18 by 16 dp, the drawable's own size and ratio, in the 32 dp orange box, rather than squeezed into a 16 dp square.
9. **Moved rows.**
   - EntrySection rows keep VaultActivity's app line, now "No app" in FSB's chip wording.
   - "Hidden from the agent" became FSB's "Hidden from agents".
   - A login with no username shows FSB's "No username".
   - The delete prompt is now "Delete from phone vault", with the verb "deleted", to match FSB's Delete. VaultActivity said "Remove" and "removed".
10. **`VaultCopy.Recovery`** also holds the two results of starting a new vault ("A new, empty vault is ready." and "The new vault could not be started. Try again."), moved unchanged from VaultActivity. They are recovery-only and mention no export.
11. **`data_extraction_rules.xml`'s header comment** names the lock prefs as "the fsb-phone-vault-lock prefs", without ".xml", so the plan's gate count of exactly 2 still matches the two excludes.
12. **VaultTabSourceTest's scan** covers every `shell/Vault*.kt` (VaultActivity and VaultSurface included) and `PinBoxes.kt`. Tasks 2 and 3b's new `Vault*.kt` files are checked automatically.
13. **A wait already in force is not shown before the first try.** `VaultLockStore.waitMs()` exists, but VaultLock does not expose it and VaultStatus has no field for it. The first try during a wait returns `Wait` without a derivation, and the countdown starts then. `PinRow`'s boxes and Unlock Vault are disabled while it runs.

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. The checks are logged as not run in `android/DEVICE-GAP.md` under "On 2026-12-16, quick task 261216-cvu gave the vault its own tab ...":

1. The tab and its dialogs are black in a screenshot and in a recording, and the other tabs are not.
2. Leaving the app locks the tab.
3. A screen-off locks the tab, including while a vault picker is open.
4. A biometric prompt does not stop ConsentActivity (RESEARCH A7).
5. Lock, or a screen-off, during a prompt or a legacy move cancels it, and no new prompt appears.
6. The icon's size and tint.
7. TalkBack reads one PIN field, and "Digit N of M" for each box.
8. Forgot PIN and Delete vault leave a Not set up tab, with no entries and no legacy row.
9. The legacy move still works from the tab.
10. After a new fingerprint enrollment, the recovery panel and Start a new vault work from the tab.

### For Task 2

- **EntrySection.** `EntrySection(status, ops, say, reload)` in `VaultTab.kt` is the body to replace. Today it lists `status.entries` (the index's `ownerEntries()`), the first `ENTRY_ROWS` (30) plus Show more, with Delete through `ops.operate(..., write = true, op = VaultOps.delete(entry.id))`. `detailOf` and `ENTRY_ROWS` are private in `VaultTab.kt`.
- **Save rule.** VaultActivity no longer loads `AppAccess`, so nothing in the tab does yet. `VaultEntryRules.appAllowed` reads `AppAccess.answer`, which follows the fixed no-go list until the store loads. The forms should load it off main, as Rules does: `produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }`.
- **Source scans.** VaultTabSourceTest fails any `shell/Vault*.kt` or `PinBoxes.kt` that contains `rememberSaveable`, `SelectionContainer`, `Clipboard`, `SecureOff`, `LazyColumn`, `Log.`, `println`, `printStackTrace` or `AuditLog`, comments included. VaultSequenceTest's no-`.remove(` list holds `VaultTab.kt`, `VaultScreenOps.kt`, `PinBoxes.kt` and `VaultCopy.kt`; the plan has Task 2 add `VaultForms.kt` and `VaultCards.kt`.
- **Pins to keep.** VaultIndexTest needs at least one literal `VaultStore.index(context).ownerEntries()` in `VaultTab.kt`, and no `VaultStore.index(...).entries` in any `shell/Vault*.kt`. VaultRecoveryTest needs exactly one `VaultStore.startNewVault(` across `shell/*.kt`, inside `RecoveryPanel`'s `AlertDialog`.
- **What VaultStatus already loads.** `VaultStatus.denied` is loaded, for "Groups agents can use". `VaultStatus.switches` feeds `AgentSwitches`.
- **Lock and prompts.** `ops` is a new `VaultScreenOps` each time the tab unlocks, and the old one closes on lock. A Show or Edit flow should take `ops` as a parameter and check `ops.closed` or `VaultLock.state` before showing a revealed value. A revealed value kept in a composable inside `UnlockedState` is dropped when the tab locks, because `UnlockedState` leaves the composition.
- **Icons.** `loadIcons`, `APP_ROWS` and `AppIcon` are still private in `ControlPanel.kt`; Task 2 moves them to `shell/AppIcons.kt`. `ENTRY_ROWS` in `VaultTab.kt` is private, so it does not clash.

## Task 2

Forms, credential rows, Edit, Show and groups. Gate base `27f507e`; branch `quick-261216-cvu`. Paths below are under `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `test:` (`android/app/src/test/java/com/fullselfbrowsing/phone/`) or `res/` (`android/app/src/main/res/`).

### Commits

| Commit | Message | Files |
|---|---|---|
| `d1a14dc` | feat(quick-261216-cvu): index the vault's groups and edit times, edit entries in place with fsb's history, port fsb's login and card form rules and group ticks, and store the denied groups | `vault/VaultEdit.kt` (new), `vault/VaultGroups.kt` (new), `vault/VaultIndex.kt`, `vault/VaultModel.kt`, `vault/VaultSequence.kt`, `vault/VaultStore.kt`, `shell/VaultCopy.kt`, and the tests `test:vault/VaultEditTest.kt` (new), `test:vault/VaultEntryRulesTest.kt` (new), `test:vault/VaultGroupsTest.kt` (new), `test:vault/VaultIndexTest.kt`, `test:vault/VaultSequenceTest.kt`, `test:shell/VaultTabSourceTest.kt` |
| `7d7cbcc` | feat(quick-261216-cvu): add fsb's login and card forms with the app picker and group select, credential rows with show for ten seconds, edit and delete, and groups agents can use to the vault tab | `shell/AppIcons.kt` (new), `shell/VaultForms.kt` (new), `shell/VaultCards.kt` (new), `shell/VaultTab.kt`, `shell/ControlPanel.kt`, `res/drawable/ic_eye.xml` (new), `res/drawable/ic_eye_off.xml` (new), and the tests `test:shell/RulesLoadTest.kt`, `test:shell/VaultTabSourceTest.kt`, `test:vault/VaultSequenceTest.kt` |
| `cecc5ed` | docs(quick-261216-cvu): describe the vault tab's forms, rows, show, edit and groups, and log their checks still to make on a phone | `README.md`, `android/DEVICE-GAP.md` |
| `7c8cda7` | fix(quick-261216-cvu): reload the vault tab's status after show and edit read the file, so a rebuilt index reaches the list | `shell/VaultCards.kt` |

No trailer on any commit, and every subject matches `(feat|fix|test|docs)(quick-261216-cvu): `. No file was deleted. Nothing under `vendor/` or `.planning/` was committed. No new dependency: `app/build.gradle.kts` and the version catalog are unchanged. `OverlayBadge.kt`, `AndroidManifest.xml` and `ScreenOrientationTest.kt` are unchanged since `27f507e`.

### Tests

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` at `7c8cda7`: BUILD SUCCESSFUL, 44 of 44 tasks executed. 82 suites, 787 tests, 1 skipped, 0 failures, 0 errors. Task 1 ended at 79 suites and 752 tests.
- Suites the plan names, from that run: VaultEditTest 10 (new), VaultEntryRulesTest 14 (new), VaultGroupsTest 4 (new), VaultIndexTest 11 (was 9), VaultSequenceTest 29 (one removed, one added), VaultTabSourceTest 10 (was 6), RulesLoadTest 4 (was 3). Also green: BrandFoldParityTest 17, ScreenOrientationTest 4, ScreenCaptureTest 5, VaultSafetyTest 23, VaultLockTest 16, VaultRecoveryTest 7, ShellScreenTest 10, BackupRulesTest 3.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: exit 0.
- `check-forbidden` (run by the build): "forbidden scan clean (12 needles)".
- The plan's Task 2 greps all hold:
  - `VaultIndex.groupsOf(` is in VaultSequence;
  - `object GroupTicks`, the FSB "Enter a password or another field" line, `delay(10_000)`, `fun CardForm(` and `internal suspend fun loadIcons(` are where the plan puts them;
  - ControlPanel has no `fun loadIcons(`;
  - VaultEdit names neither `modifyEntry(` nor `removeGroup(`;
  - only `VaultActivity.kt` and `VaultTab.kt` name `LayoutParams.FLAG_SECURE`;
  - outside `.planning`, the diff from `27f507e` has no foreground-type word, no all-packages permission and no emoji.
- None of the banned names, comments included, is in any `shell/Vault*.kt`, `PinBoxes.kt` or `AppIcons.kt`: `rememberSaveable`, `SelectionContainer`, `Clipboard`, `SecureOff`, `LazyColumn`, `LazyRow`, `Log.`, `println`, `printStackTrace`, `AuditLog` or `.remove(`. Nothing imports `com.fullselfbrowsing.phone.record.*` with a wildcard.
- New compiler warnings: deprecations of `PasswordVisualTransformation` and `VisualTransformation` in `VaultForms.kt`, the same trade as PinBoxes. The transformation keeps bullets, not the value, in the field's semantics. `FlowRow` compiled with no opt-in.

### Public names as committed (for Tasks 3a and 3b)

`vault/VaultIndex.kt`:

```kotlin
internal data class IndexGroup(val id: String, val name: String, val parentId: String?, val depth: Int,
    val binned: Boolean, val save: Boolean, val entries: Int)
internal data class IndexEntry(..., val modified: Long = 0L)          // epoch ms, whole seconds; 0 when unknown
internal data class VaultIndex(val digest: String, val entries: List<IndexEntry>, val total: Int = 0,
    val groups: List<IndexGroup> = emptyList()) {
    companion object {
        fun build(views: List<EntryView>, digest: String, groups: List<IndexGroup> = emptyList()): VaultIndex
        fun groupsOf(db: KeePassDatabase): List<IndexGroup>
    }
}
```

- `groupsOf` returns the root first, then each group before its subgroups. Each `id` is FSB's `hexId` and each name is clipped to `MAX_NAME_LENGTH`.
- `binned` marks the Recycle Bin and everything inside it. `save` marks `findSaveGroup`'s group. `entries` is the group's own entry count.
- In the JSON, groups are objects with the keys `id`, `name`, `parent` (left out for the root), `depth`, `bin`, `save` and `entries`.
- Both `groups` and each entry's `modified` are optional on read, so the index stays v1.

`vault/VaultModel.kt` (object `VaultModel`):

```kotlin
internal data class EntryView(..., val modified: Long = 0L)
fun modifiedOf(entry: Entry): Long          // lastModificationTime.epochSecond * 1000, or 0
fun recycleBinOf(db: KeePassDatabase): UUID?
fun viewOf(entry: Entry, chain: List<Group>, groupIds: List<String> = chain.map { hexId(it.uuid) },
    path: String = chain.drop(1).joinToString("/") { it.name }, binned: Boolean): EntryView
```

`vault/VaultSequence.kt`:

- An index is stale when the file's digest differs, or when it has no groups.
- With no vault file, only a non-EMPTY index is stale, and the rebuild passes `emptyList()` for groups, so it stays EMPTY.
- A change build passes `VaultIndex.groupsOf(changed)`.

`vault/VaultGroups.kt`:

```kotlin
internal object GroupTicks {           // on: group id -> ticked; a missing id reads as ticked
    fun reachable(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean
    fun reachableAll(groups: List<IndexGroup>, on: Map<String, Boolean>): Map<String, Boolean>
    fun disabled(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean
    fun allowed(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean   // root: its own tick only
    fun deniedFrom(groups: List<IndexGroup>, on: Map<String, Boolean>): Set<String>
    fun ticksOf(groups: List<IndexGroup>, denied: Set<String>): Map<String, Boolean>
}
```

`vault/VaultEdit.kt`:

```kotlin
internal data class EntryDraft(val id: String, val kind: VaultKind, val apps: List<String>, val title: String,
    val username: String, val notes: String, val groupId: String, val nickname: String = "", val holder: String = "",
    val expiryMonth: String = "", val expiryYear: String = "", val billingName: String = "",
    val addressLine1: String = "", val addressLine2: String = "", val city: String = "", val stateRegion: String = "",
    val postalCode: String = "", val country: String = "", val cardBrand: String = "", val last4: String = "",
    val hasCvv: Boolean = false, val modified: Long = 0L)        // toString lists field names only
internal enum class EditResult { Updated, Gone, Conflict }
internal class Found<out T>(val value: T?)                         // toString is "Found"
internal object VaultEdits {
    fun usableGroup(db: KeePassDatabase, id: String): UUID?        // a group outside the Recycle Bin, or null
    fun draftOf(db: KeePassDatabase, id: String): EntryDraft?      // no password, number or code
    fun edit(db: KeePassDatabase, id: String, login: LoginInput?, card: CardInput?, groupId: String?,
        expectedModified: Long?): Pair<EditResult, KeePassDatabase?>   // exactly one of login and card
    fun secretOf(db: KeePassDatabase, id: String): String?         // the password, or the card number
}
```

How `edit` works:

- A wrong kind, or an entry that is missing or in the bin, is Gone.
- A stale `expectedModified`, or a target group that is missing or in the bin, is Conflict.
- Otherwise it pushes the old copy, with its own history emptied, into the entry's history, keeping the last `historyMaxItems`.
- It then writes the fields and replaces the entry in place through `modifyGroup` on its parent. If the group changed, it calls `moveEntry`.
- It never calls `modifyEntry` or `removeGroup`.

`vault/VaultStore.kt`:

```kotlin
object VaultStore { fun setDenied(context: Context, ids: Set<String>, done: (Boolean) -> Unit) }
// Runs on the vault executor. It keeps only GROUP_ID ids, sorted, and answers false over MAX_DENIED.
// It commit()s JSON under VaultIndex.DENIED, then posts done on main.
object VaultOps {
    fun addLogin(input: LoginInput, groupId: String? = null): (KeePassDatabase) -> OpResult<String>
    fun addCard(input: CardInput, groupId: String? = null): (KeePassDatabase) -> OpResult<String>
    // A missing or binned group throws VaultInvalid("group"); null takes the save group, as before.
    fun draft(id: String): (KeePassDatabase) -> OpResult<Found<EntryDraft>>
    fun edit(id: String, login: LoginInput?, card: CardInput?, groupId: String?, expectedModified: Long?):
        (KeePassDatabase) -> OpResult<EditResult>                    // changed only when Updated
    fun reveal(id: String): (KeePassDatabase) -> OpResult<Found<String>>
}
internal sealed interface FormCheck<out T> {
    data class Ok<T>(val value: T) : FormCheck<T>
    data class Refused(val message: String) : FormCheck<Nothing>
}
object VaultEntryRules {   // appAllowed and MAX_PASSWORD_LENGTH unchanged; login(...) and card(...) are gone
    fun loginForm(app: String, title: String, username: String, password: String, notes: String, label: String?,
        draft: EntryDraft?): FormCheck<LoginInput>
    fun cardForm(app: String, nickname: String, holder: String, number: String, month: String, year: String,
        cvv: String, billingName: String, addressLine1: String, addressLine2: String, city: String,
        stateRegion: String, postalCode: String, country: String, draft: EntryDraft?, today: YearMonth): FormCheck<CardInput>
    fun isFutureExpiry(month: String, year: String, today: YearMonth): Boolean
}
```

`shell/AppIcons.kt` (moved from ControlPanel, otherwise unchanged, plus two new):

```kotlin
internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)
internal const val APP_ROWS = 30
@Composable internal fun AppIcon(icon: ImageBitmap?)
@Composable internal fun EntryIcon(icon: ImageBitmap?, letter: String)       // 40 dp, letter tile when icon is null
@Composable internal fun appLabels(packages: List<String>): Map<String, String>   // read on IO
```

`shell/VaultForms.kt`:

```kotlin
@Composable internal fun LoginForm(draft: EntryDraft?, groups: List<IndexGroup>, busy: Boolean, error: String,
    onSave: (FormCheck.Ok<LoginInput>, String?) -> Unit, onCancel: () -> Unit)     // String? = chosen group id
@Composable internal fun CardForm(draft: EntryDraft?, groups: List<IndexGroup>, busy: Boolean, error: String,
    onSave: (FormCheck.Ok<CardInput>, String?) -> Unit, onCancel: () -> Unit)
internal const val MAX_INDENT = 6
```

`shell/VaultCards.kt`:

```kotlin
internal fun brandLabel(brand: String): String
internal fun groupName(group: IndexGroup, root: Boolean): String
internal fun entryMatches(entry: IndexEntry, labels: Map<String, String>, query: String): Boolean
@Composable internal fun BrandPill(label: String)
@Composable internal fun EntryList(status: VaultStatus, ops: VaultScreenOps, kind: VaultKind, onKind: (VaultKind) -> Unit,
    say: (String) -> Unit, reload: () -> Unit, onAdd: (VaultKind) -> Unit, onEdit: (EntryDraft) -> Unit)
@Composable internal fun GroupsScreen(groups: List<IndexGroup>, denied: Set<String>, hasEntries: Boolean,
    ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit, onDone: () -> Unit)
```

`shell/VaultTab.kt`:

- `VaultStatus` gains `val groups: List<IndexGroup> = emptyList()` as its last field, read from `VaultStore.index(context).groups`.
- The private `sealed interface EntryMode { List; AddLogin; AddCard; Edit(draft); Groups }` replaces `ENTRY_ROWS` and `detailOf`.
- `EntrySection(status, ops, mode, setMode, say, reload)` shows EntryList, a form or GroupsScreen.

`shell/VaultCopy.kt` gains the list, form, show, edit, app picker and groups words listed in the plan. They sit outside `object Recovery`, with `cardLine(last4, expiry)`, `numberKept(last4)` and `groupEntries(count)`.

### Decisions and notes

1. **Show.** One value at a time, held in plain `remember` state for 10 seconds.
   - It is dropped on Lock (`LaunchedEffect(lock)`), when the list leaves the composition, and when `VaultLock.generation` changes or `ops.closed` turns true.
   - A value read while the tab locked, or locked and opened again, is never shown.
   - It is a plain `Text` with no selection.
2. **Edit takes two operations.** The first reads the draft with `write = false`, which needs one biometric. The form then opens through `ops.afterPromptCloses`, and only if the generation is unchanged. Saving is a second operation with `write = true`, which needs another biometric. The draft never holds the password, the number or the code. A blank password or number keeps the stored one ("Leave blank to keep ...").
3. **Conflicts** use `modified`, the entry's last edit time cut to whole seconds, as FSB's `secondsOf` does. If the entry changed after the form opened, the edit says FSB's conflict sentence and does not write.
4. **App access** is loaded in the forms, off main, with the exact Rules line `produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }`. Save stays disabled until it has loaded, so the save rule never falls back to the fixed no-go list. RulesLoadTest pins this.
5. **The app picker** is an `AlertDialog` over `AppCatalog().query`, filtered by `appAllowed` once access has loaded. It has search, icons, the first `APP_ROWS` and Show more. Dialogs and dropdowns keep the default `SecureFlagPolicy.Inherit`, so they inherit the tab's capture block.
6. **Group select** lists the unbinned groups, indented by depth up to `MAX_INDENT`, with the root read as "Top level". If the file has no save group yet, a new entry is offered "FSB", and the save creates it. The default is the draft's group, then the save group, then that "FSB" choice.
7. **Groups agents can use** ports FSB's tree.
   - Unticking a group disables its subgroups.
   - The root follows only its own tick.
   - Save checks `MAX_DENIED` first (`TOO_MANY_GROUPS_OFF`), then calls `setDenied`. Saving does not need a biometric; it is a pref, not the file.
   - An index written before this task has no groups. GroupsScreen then shows "Load groups", which runs one read operation (`{ OpResult(Unit) }`, `write = false`) so that VaultSequence rebuilds the index with groups.
8. **Every finished operation reloads the status**, reads included, because a read can rebuild a stale index. `produceState` keeps its value across the reload, so an open form and a shown value survive it.
9. **Rows** show FSB's chips with `FlowRow`: the group, "Hidden from agents" and "No app". "Hidden from agents" shows for an entry hidden on its own or inside a denied group, as FSB's `hiddenFromAgents: !agentMayUse(view, denied)` does (`extension/vault/vault-service.js` at `83b9b3ba`). Search matches the title, the username and the app's label, or its package when no label is known. The list shows the first 30 rows plus Show more.

### Deviations

1. **`LoginForm` and `CardForm` take `busy` and `error`.** The plan listed only the draft, groups and callbacks. The tab owns the operation, so the form needs its state and its refusal sentence.
2. **`GroupsScreen` also takes `hasEntries`, `ops`, `say` and `reload`**, for the empty state and the Load groups operation.
3. **`EntryList`'s parameters** are `(status, ops, kind, onKind, say, reload, onAdd, onEdit)`. The kind is held by EntrySection, so it survives a form round trip.
4. **`Found<T>`** wraps read results (`draft`, `reveal`), because `VaultScreenOps.operate` needs `T : Any` and a gone entry is null.
5. **A stale rebuild with no vault file leaves groups empty**, so VaultSequenceTest's "index left without its file is emptied" still gives `VaultIndex.EMPTY`, and nothing is committed again.
6. **`VaultEntryRules` imports `shell.VaultCopy`** for FSB's refusal sentences, rather than a second copy of them in `vault/`.
7. **Card text fields** (nickname, holder and the billing fields) are capped at 200 characters with no control characters. FSB has no cap. Anything else is refused as not saved, the same rule logins have.
8. **New drawables** `ic_eye.xml` and `ic_eye_off.xml`. They are original stroked paths, not Font Awesome, so there is no new provenance entry.
9. **Only the selected kind's Add button is shown** (Add Login on Logins, Add Card on Cards), as in FSB's vault page.
10. **"Hidden from agents" uses the existing `StatusBadge`**, not a new chip style.
11. **Show and Edit's reads reload the status** (commit `7c8cda7`), applying the plan's "every finished operation reloads" to reads too.
12. **`GroupTicks.reachableAll` and `ticksOf`** were added for the tree's rendering and its first state. Task 3b's preview can use them.
13. **`appLabels`** was added to `AppIcons.kt`, so that search matches app names and not only packages.
14. **VaultSequenceTest** lost `theSettingsScreenKeepsTheEarlierVaultsRules`, which pinned `VaultEntryRules.login` and `card`, and the unused `SHOP`. The form rules it covered now have their own suite in VaultEntryRulesTest.

### Owner questions

1. **Edit asks for two biometrics,** one to read the entry into the form and one to save. That follows "one biometric per operation". Should a single prompt cover both? That would need a held-open operation, which the vault path does not have today.
2. **A new card also needs an app.** Amendment 12 says so for logins. On the phone a card with no app is never offered either, so the card form asks for one too. Is that right, or should a card be allowed with no app?
3. **Each Show costs one prompt,** including a second Show of the same entry within the 10 seconds after it cleared.
4. **"Load groups"** costs one biometric on a vault saved before this task. The alternative is to wait for the next save or show to rebuild the index.

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. The checks are logged as not run in `android/DEVICE-GAP.md`, in the 261216-cvu section, as checks 11 to 17:

11. A login and a card with every field filled show only metadata to an agent's `list_credentials` and `list_payment_methods`.
12. Show password and Show card number each ask for one biometric and show the value for 10 seconds. The value clears sooner on leaving the tab, on Lock Vault and on a screen-off, and it cannot be selected or copied.
13. Edit asks for one biometric to open the form and one to save. The entry keeps its place in the list, and in KeePassXC after an export, with the old copy in its history.
14. The app picker shows launcher apps with icons, searches them and shows 30 at a time. A no-go app left Off is missing from it. Rows show the app's icon or a letter tile.
15. Unticking a group hides its entries, and those of its subgroups, from both list tools. "Not in a group" hides only the root's own entries. The hidden rows say "Hidden from agents".
16. The group and month dropdowns, and the app picker, are black in a screenshot.
17. On a vault saved before this task, Load groups asks for one biometric and then lists the groups.

### For Tasks 3a and 3b

- **Where things sit in `UnlockedState`.** The order is:
  1. the helper text;
  2. `Secondary(VaultCopy.GROUPS)`, which opens `EntryMode.Groups`;
  3. the Lock and Change PIN row;
  4. Delete vault;
  5. the agents panel and `AgentSwitches`;
  6. `BackupLine`, `RecoveryPanel` and `LegacyMoveRow`;
  7. `EntrySection`.
  Import and Export can sit beside the Groups button. Gate them on `recovery != OfferNewVault` as the plan says.
- **What the tab already loads.** `VaultStatus.groups` is loaded from the index. `GroupTicks.ticksOf(status.groups, status.denied)` gives the current ticks, and `GroupTicks.allowed` and `deniedFrom` serve the import preview.
- **Storing group choices.** `VaultStore.setDenied(context, ids, done)` stores the denied set for Replace, or for the preview's choices. It drops any id that is not `GROUP_ID`, sorts the rest, and answers false over `MAX_DENIED`.
- **Groups after an import.** An import that writes the file through VaultSequence rebuilds the index with groups, because the change build calls `groupsOf(changed)`.
- **The no-`.remove(` list.** `VaultTransfer.kt` is not yet in VaultSequenceTest's list; Task 3b adds it. VaultTabSourceTest already scans every `shell/Vault*.kt`.
- **Forms during an import.** `EntryMode` is private to `VaultTab.kt`. An import panel opened while a form is open should set the mode back to `EntryMode.List`, or render outside `EntrySection`.
- **`AppIcons.kt`** holds `loadIcons`, `APP_ROWS`, `AppIcon`, `EntryIcon` and `appLabels`. ControlPanel uses them from there (same package).

## Task 2b

Six-digit PIN only (amendment 17) and an optional fingerprint unlock of the tab (amendment 18). Gate base `27f507e`; branch `quick-261216-cvu`. Paths below are under `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `test:` (`android/app/src/test/java/com/fullselfbrowsing/phone/`).

### Commits

| Commit | Message | Files |
|---|---|---|
| `5cc64f1` | feat(quick-261216-cvu): keep the vault pin to six digits and let the owner unlock the tab with a strong fingerprint, proved through a keystore key that protects nothing | `vault/VaultLock.kt`, `vault/VaultTabKey.kt` (new), `vault/VaultBiometric.kt`, `shell/VaultTab.kt`, `shell/VaultCopy.kt`, `shell/PinBoxes.kt`, and the tests `test:vault/VaultLockTest.kt`, `test:vault/VaultTabKeyTest.kt` (new), `test:shell/VaultTabSourceTest.kt` |
| `d4587d1` | docs(quick-261216-cvu): say the vault pin is six digits with an optional fingerprint unlock, and log the fingerprint checks still to make on a phone | `README.md`, `android/DEVICE-GAP.md` |
| `490f796` | fix(quick-261216-cvu): read the fingerprint setting again before the locked tab opens its prompt, so a switch just turned off never prompts | `shell/VaultTab.kt`, `test:shell/VaultTabSourceTest.kt` |

No trailer on any commit. No file was deleted. Nothing under `vendor/` or `.planning/` was committed. No new dependency. `OverlayBadge.kt`, `AndroidManifest.xml`, `VaultStore.kt`, `VaultRecovery.kt` and `VaultKeyWrap.kt` are unchanged by this task.

### Tests

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` at `490f796`: BUILD SUCCESSFUL, 44 of 44 tasks executed. 83 suites, 800 tests, 1 skipped, 0 failures, 0 errors. Task 2 ended at 82 suites and 787 tests.
- The task's three suites: VaultLockTest 20 (was 16), VaultTabKeyTest 5 (new), VaultTabSourceTest 14 (was 10). Also green in the same run: ScreenOrientationTest 4, BackupRulesTest 3, VaultRecoveryTest 7, VaultSafetyTest 23, VaultSequenceTest 29, ScreenCaptureTest 5, BrandFoldParityTest 17.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: exit 0.
- `check-forbidden` (run by the build): "forbidden scan clean (12 needles)".
- The task's `<verify>` line, run exactly as written: exit 0.
- No new compiler warning. PinBoxes keeps its three deprecation warnings from Task 1.

What the new tests hold:

- VaultLockTest: 6 digits is set and verified; 5, 7 and 8 digits are BadLength for `set`, `verify` and `change`, not counted and never derived (the fake derive counts calls); a stored verifier of another length stays set and refuses every PIN; the BIOMETRIC default is false, it needs a stored PIN, Change PIN keeps it, and `clear` (what `forget` runs) removes it; `clearThrottle` ends the wait and the count. On a fake `ContextWrapper` over the memory prefs, the real `VaultLock` singleton: `unlockByBiometric` refuses an earlier generation, unlocks the same generation while a wrong-PIN wait is in force, clears FAILURES and LOCKED_UNTIL on the lock's thread, refuses from Unlocked, and refuses a spent generation after the next lock; `setBiometric` and `forget` write the prefs on the lock's thread.
- VaultTabKeyTest (source pins): the alias, AES-GCM-256, encrypt only, `setUserAuthenticationRequired(true)`, `setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)`, `setInvalidatedByBiometricEnrollment(true)`, `KeyPermanentlyInvalidatedException` caught in `cipher()` and `invalidated()`, the 16-byte token zeroed after the proof, no `SharedPreferences`, `putString`, `Base64` or file in the file, its own thread; neither VaultLock, VaultKeyWrap, VaultStore, VaultSequence, VaultFile nor VaultController names `VaultTabKey`; `authenticateVault`'s negative defaults to "Cancel" and the other callers pass none.
- VaultTabSourceTest: no `EIGHT_DIGITS`, `CHOOSE_LENGTH`, `SIX_DIGITS`, `LengthChoice`, `LENGTHS`, "6 or 8" or "8 digits" in any `shell/Vault*.kt` or `PinBoxes.kt`; every `PinBoxes(` call in `shell/*.kt` passes `VaultLock.LENGTH`; LockedState composes `FingerprintUnlock`, which passes `negative = VaultCopy.USE_PIN`, reads the generation and the setting before the prompt, and calls `VaultTabKey.proved(` before `VaultLock.unlockByBiometric(`; the prompt waits for PromptGap and checks the generation first; Lock Vault settles its own generation; the switch's on path calls `VaultTabKey.proved(` before `VaultLock.setBiometric(context, true)`; Change PIN has no fingerprint path; Forgot PIN, Delete vault and Start a new vault delete the tab key; the owner's copy. VaultLock.kt's banned names gained `KeyGenParameterSpec`, `VaultTabKey`, `BiometricPrompt` and `authenticateVault`.

### Public names as committed (for Tasks 3a and 3b)

`vault/VaultLock.kt`:

```kotlin
internal sealed interface PinResult { ...; data object BadLength }   // now: not 6 digits, or not the stored length
internal class VaultLockStore(...) {
    fun length(): Int            // the stored length while a complete verifier is stored, else 0 (only 6 is ever stored)
    fun set(pin: CharArray): Boolean               // 6 digits only
    fun verify(pin: CharArray): PinResult          // BadLength for anything but 6 digits, before any derivation, uncounted
    fun change(current: CharArray, next: CharArray): PinResult   // next must be 6 digits, checked first
    fun clear(): Boolean                           // PIN, throttle and BIOMETRIC
    fun clearThrottle(): Boolean                   // FAILURES and LOCKED_UNTIL
    fun biometric(): Boolean                       // default false
    fun setBiometric(on: Boolean): Boolean         // on needs isSet(); off removes the pref
    companion object { ...; const val BIOMETRIC = "biometric" }
}
internal object VaultLock {
    const val PREFS = "fsb-phone-vault-lock"
    const val LENGTH = 6                           // replaces val LENGTHS = listOf(6, 8), which is gone
    fun unlockByBiometric(context: Context, startedGeneration: Int): Boolean   // main thread; true when it unlocked
    fun biometricOn(context: Context): Boolean     // reads prefs: not on main
    fun setBiometric(context: Context, on: Boolean, done: (Boolean) -> Unit)   // lock thread; done on main
    // unchanged: state, generation, install, setUp, unlock, check, change, lock, forget, holdForPicker, releaseHold,
    // leave, cameBack, screenOff, pickerOpen, pinLength (now 6 or 0), pbkdf2, calibrate
}
```

`vault/VaultTabKey.kt` (new):

```kotlin
internal object VaultTabKey {
    const val ALIAS = "fsb.phone.vault.tab"
    val thread: CoroutineDispatcher                // the key's one thread; every Keystore call runs on it
    fun available(context: Context): Boolean       // canAuthenticate(BIOMETRIC_STRONG) == BIOMETRIC_SUCCESS
    fun create()                                   // deletes any old key, then generates; throws with no strong biometric
    fun delete()
    fun deleteLater()                              // delete() queued on thread
    fun cipher(): Cipher?                          // ENCRYPT_MODE; null when missing or invalidated
    fun invalidated(): Boolean
    fun proved(cipher: Cipher): Boolean            // doFinal on a fixed 16-byte token, output zeroed
}
```

`vault/VaultBiometric.kt`:

```kotlin
internal fun authenticateVault(activity: Activity, title: String, detail: String, cipher: Cipher,
    cancellation: CancellationSignal, negative: String = "Cancel", done: (Cipher?) -> Unit)
```

`shell/PinBoxes.kt`: the signature is unchanged, `PinBoxes(label: String, length: Int, value: String, onValueChange: (String) -> Unit, enabled: Boolean = true, onFull: (String) -> Unit = {})`. Every call passes `VaultLock.LENGTH`.

`shell/VaultCopy.kt`: `CHOOSE_LENGTH`, `SIX_DIGITS` and `EIGHT_DIGITS` are gone. New: `BIOMETRIC_SWITCH` ("Unlock with fingerprint or face"), `BIOMETRIC_HELP`, `BIOMETRIC_UNAVAILABLE`, `BIOMETRIC_ENABLE_TITLE`, `BIOMETRIC_ENABLE_DETAIL`, `BIOMETRIC_ON`, `BIOMETRIC_OFF`, `BIOMETRIC_NOT_ON`, `BIOMETRIC_UNLOCK` ("Unlock with fingerprint"), `BIOMETRIC_UNLOCK_TITLE`, `USE_PIN` ("Use PIN"), `BIOMETRIC_CHANGED` and `BIOMETRIC_NOT_NOW`. `allDigits(VaultLock.LENGTH)` reads "Enter all 6 digits".

`shell/VaultTab.kt`:

```kotlin
internal data class VaultStatus(..., val groups: List<IndexGroup> = emptyList(),
    val biometric: Boolean = false, val biometricAvailable: Boolean = false)   // both read in loadVaultStatus, on IO
// private, changed:
@Composable private fun PinRow(label: String, value: String, enabled: Boolean, onFull: (String) -> Unit = {}, change: (String) -> Unit)
@Composable private fun ChangePinPanel(say: (String) -> Unit, close: () -> Unit, reload: () -> Unit)   // currentLength gone
// private, new:
private object TabPrompt { @Volatile var settled: Int; @Volatile var closedAt: Long }
private sealed interface KeyPrompt { Authorized(cipher); Cancelled; Changed; NotNow; Stale }
@Composable private fun FingerprintUnlock(say: (String) -> Unit, reload: () -> Unit)
@Composable private fun FingerprintSwitch(status: VaultStatus, say: (String) -> Unit, reload: () -> Unit)
private suspend fun tabKeyPrompt(activity: ComponentActivity, started: Int, expected: LockState, since: Long, fresh: Boolean,
    title: String, detail: String, negative: String): KeyPrompt
private suspend fun prompt(activity: ComponentActivity, title: String, detail: String, cipher: Cipher, negative: String): Cipher?
private suspend fun awaitPromptGap(activity: ComponentActivity, since: Long)
// LengthChoice is gone.
```

`UnlockedState`'s order is now: the helper; Groups agents can use; the Lock and Change PIN row; ChangePinPanel when open; `FingerprintSwitch` (only `if (status.pinLength > 0)`); Delete vault; the agents panel and `AgentSwitches`; `BackupLine`, `RecoveryPanel` and `LegacyMoveRow`; `EntrySection`. `LockedState` shows `FingerprintUnlock(say, reload)` after Unlock Vault and before Forgot PIN, only `if (status.biometric)`.

### Decisions and notes

1. **How the lock reacts.** The Locked tab opens the prompt by itself on `ON_RESUME` when `VaultLock.generation != TabPrompt.settled`, after PromptGap (window focus and 400 ms, or 2 s). Opening sets `settled` to that generation, so a cancel, or an error, is remembered until the next lock moves the generation. Every lock moves it: leaving the app, a screen-off and process start each open it once. The button opens it at any time, a PIN wait included.
2. **The proof.** The tab reads `VaultLock.generation` before the key work, checks it again (and the state) just before the prompt opens, and unlocks only when `VaultTabKey.proved(cipher)` is true and `unlockByBiometric(context, started)` accepts the same generation from Locked. Before each unlock prompt it also re-reads the setting off main (`490f796`), so a switch just turned off never prompts.
3. **Off main.** Every Keystore call (create, delete, cipher, invalidated) runs on `VaultTabKey.thread`, one thread, in order, so a delete queued after a cancel cannot overtake a later create. `available` and `biometricOn` are read in `loadVaultStatus`, on IO. The prompt itself opens on main.
4. **Changed key.** `invalidated()`, or a missing key, gives `KeyPrompt.Changed`: the setting goes off, the key is deleted, and the tab says `BIOMETRIC_CHANGED`. No prompt opens.
5. **Turning it on** needs the generation unchanged and the tab still Unlocked when the proof arrives. A cancel, a failure, a lock (the composition's scope is cancelled, which cancels the prompt) or a failed write deletes the new key and leaves the switch off. The enable prompt's other button stays "Cancel".
6. **Resets.** Forgot PIN and Delete vault: `resetVault`, then `forget` (which clears the whole lock prefs, BIOMETRIC included), then `VaultTabKey.deleteLater()`. Start a new vault: `startNewVault`, then `setBiometric(false)` and `deleteLater()`; the PIN stays, as before.
7. **Six boxes at full size.** PinBoxes now draws its 3 dp focus ring outside the box with `drawBehind`, so it takes no room. Six 44 by 52 dp boxes and their 6 dp gaps take 294 dp, which the tab body has on a 360 dp phone (312 dp after the panel's 24 dp padding). Inside the Change PIN panel (280 dp there) the shrink guard still applies.

### Deviations

1. **`unlockByBiometric(context, startedGeneration): Boolean`.** The plan wrote `unlockByBiometric(startedGeneration: Int)`. The unlock needs a Context to register the screen-off receiver, as a PIN unlock does, so that a screen-off still locks, and to clear the throttle in the lock prefs. It returns whether it unlocked.
2. **Start a new vault does not run `forget`.** The plan's step 3 says Forgot PIN, Delete vault and Start a new vault all reach `forget`. In the committed code only the first two do; Start a new vault keeps the PIN. Amendment 18 asks only that it delete the tab key and the setting, so it now calls `VaultLock.setBiometric(context, false)` and `VaultTabKey.deleteLater()`, and still keeps the PIN.
3. **The tab key is deleted from the tab, not in VaultStore's ports.** All tab-key work stays on VaultTabKey's one thread, in order. `VaultStore.kt` and `VaultRecovery.kt` are unchanged, and no vault-file class names `VaultTabKey`.
4. **VaultTabKey has `thread` and `deleteLater()`** beyond the plan's list, for the off-main rule.
5. **A stored verifier of another length** counts as set and refuses every PIN (fail closed), rather than reading as not set up. None can exist; this only decides what a stray one would do. `verify` also refuses any PIN that is not 6 digits, whatever is stored.
6. **Lock Vault pressed by hand does not open the prompt by itself** for that lock (`TabPrompt.settled = VaultLock.generation` right after `VaultLock.lock()`). The amendment says it opens each time the tab becomes Locked and visible; opening an unlock prompt the moment the owner presses Lock would undo the press. "Unlock with fingerprint" still opens it. Every other lock opens it once. Owner question 1.
7. **The remembered cancel is process-wide** (`TabPrompt`), so switching to another tab and back within one lock does not reopen it.
8. **A missing key is treated as a changed one**, with the same sentence. Removing the screen lock deletes keys like this one. `UnrecoverableKeyException` from `getKey`, which some devices throw for an invalidated key, also counts as invalidated.
9. **More copy than the plan named:** `BIOMETRIC_HELP` ("Your PIN still works, and FSB still asks for it to change the PIN or export."), `BIOMETRIC_ENABLE_DETAIL`, `BIOMETRIC_ON`, `BIOMETRIC_OFF`, `BIOMETRIC_NOT_ON`, `BIOMETRIC_UNLOCK_TITLE` ("Unlock the vault", with "FSB vault" as its subtitle) and `BIOMETRIC_NOT_NOW`.
10. **PinBoxes' ring** is drawn rather than padded (note 7), so the boxes really are 44 by 52 dp on a 360 dp phone, as amendment 17 says.
11. **`PinRow` lost its length parameter** and always passes `VaultLock.LENGTH`, as do all three PIN screens.
12. **Docs.** The README's existing "6 or 8 digit PIN" sentence became "6-digit", with one sentence added about fingerprint unlock. In DEVICE-GAP, the cvu intro's "6 or 8 digit" became "6-digit", and a Task 2b paragraph and checks 18 to 26 were appended: the plan's seven, plus resets and the box size.

### Owner questions

1. Pressing Lock Vault does not open the fingerprint prompt by itself (deviation 6). Should it?
2. The switch reads "Unlock with fingerprint or face", as amendment 18 words it. On the S24 Ultra only the fingerprint is offered, because Samsung's face unlock is Class 2. A Pixel 8 or later would also offer its Class 3 face unlock.
3. Each return to the app is a lock, so the prompt opens by itself every time the owner comes back to the Locked tab. That follows the amendment.

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. The checks are logged as not run in `android/DEVICE-GAP.md`, in the 261216-cvu section, as checks 18 to 26:

18. Turning the switch on asks for one fingerprint, and only a fingerprint read through to the end turns it on. Cancel leaves it off.
19. With the switch on, leaving the app or a screen-off, then coming back to the Locked tab, opens the prompt once by itself, and a fingerprint unlocks. Lock Vault does not open it. The prompt does not stop the control panel (RESEARCH A7).
20. Use PIN closes the prompt, and the PIN boxes take the PIN.
21. After a cancel, the prompt does not open by itself again until the next lock. Unlock with fingerprint still opens it, also during a wrong-PIN wait.
22. Adding a fingerprint in Android settings turns the switch off with the changed copy, and no prompt opens.
23. A phone with no fingerprint enrolled shows the switch disabled with "Set up a fingerprint in Android settings to use this."
24. On the S24 Ultra the prompt offers the fingerprint only, never Samsung's Class 2 face unlock.
25. After Forgot PIN, Delete vault or Start a new vault, the switch is off, and turning it on asks again.
26. On a 360 dp phone the six boxes keep 44 by 52 dp on Setup and Locked; in Change PIN they shrink a little.

### For Tasks 3a and 3b

- **Export still asks for the PIN.** Amendment 18 keeps the PIN required for Export. Use `PinBoxes(label, VaultLock.LENGTH, ...)` and `VaultLock.check(context, pin, done)`, with `VaultCopy.allDigits(VaultLock.LENGTH)` for a short PIN. Never accept a fingerprint unlock in place of it: do not call `unlockByBiometric`, `FingerprintUnlock` or `tabKeyPrompt` from the export path. Export's own biometric goes through `VaultScreenOps.operate` as before.
- **VaultTabSourceTest's PinBoxes scan** reads every `PinBoxes(` call in `shell/*.kt` with `PinBoxes\(([^)]*)\)` and wants `VaultLock.LENGTH` in what it captures. Pass the label as a plain constant (no call with parentheses before the length), and the length as `VaultLock.LENGTH`.
- **VaultTabKeyTest** fails if `VaultScreenOps.kt` or `VaultController.kt` names `negative` or `USE_PIN`: the vault's own prompts keep "Cancel".
- **`VaultLock.LENGTHS` is gone**; `VaultLock.pinLength(context)` and `VaultStatus.pinLength` remain and read 6 or 0.
- **Picker hold.** Returning from a file picker inside the hold is not a lock, so the generation does not move and no fingerprint prompt opens.
- **RecoveryPanel** now holds a comment and two calls for amendment 18; it names no export word, so VaultRecoveryTest's scan still passes. Keep it that way when 3b rewrites the recovery copy.
- **Nothing for 3a** beyond the two new `VaultStatus` fields, which have defaults.

## Task 3a

KeePass import core: the stream guard, the runner, the preview, and Merge and Replace. It adds no UI. It ran in the parallel worktree `/private/tmp/fsb-261216-cvu-3a`, on branch `quick-261216-cvu-3a` from `cd4cb1a`, at the same time as Task 2b. No file on Task 2b's list was touched.

### Commits

| Commit | Subject |
|---|---|
| `5cd3fca` | feat(quick-261216-cvu): guard every kdbx decode, open imports on their own thread, preview them, and merge or replace them into the vault with the group choices stored by the same run |
| `96b933c` | test(quick-261216-cvu): check the import's guard, runner order, preview counts, merge and replace, and the group choices stored in the vault's run |

Files:

- New: `vault/VaultImport.kt` and `test/.../vault/VaultImportTest.kt`.
- Changed: `vault/KdbxHeaderCheck.kt`, `vault/VaultFile.kt`, `vault/VaultSequence.kt` and `vault/VaultStore.kt` (additions only, nothing moved or reformatted).
- Changed tests: `KdbxHeaderCheckTest.kt`, `VaultSafetyTest.kt` and `VaultSequenceTest.kt` (its fake ports gained the two new port methods).

The first commit includes the `VaultSafetyTest` pin and the fake-ports update, so each commit compiles and passes on its own.

### Tests

- `VaultImportTest`: 34 tests, new.
- `KdbxHeaderCheckTest`: 9 tests, one new (`compressedIsTheHeadersGzipFlag`).
- `VaultSafetyTest`: 23 tests. `theVaultFileIsDecodedOnlyAfterItsHeaderIsChecked` now pins the guarded call text, and checks that `decode`'s default decoder reads through `StreamGuard.standard()`.
- `VaultFileTest`: 11 tests, unchanged, and green through the guarded default decoder.
- `VaultSequenceTest`: 29 tests, unchanged in count.
- Full suite, `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: 83 classes, 822 tests, 0 failures, 0 errors, and 1 skipped. The skipped test is the existing `LanInteropTest`. The forbidden scan was clean (12 needles), and the debug APK built.

### Public names as committed (for Task 3b)

All are `internal`, in package `com.fullselfbrowsing.phone.vault`, in `VaultImport.kt` unless another file is named.

Reading:

- `fun readCapped(stream: InputStream, max: Long): ByteArray`. Reading one byte past `max` gives `VaultUnreadable("too_large")`. Every buffer it grew through is zeroed, and the stream is not closed. Read a database with `KdbxHeaderCheck.Limits.MAX_FILE_BYTES` and a key file with `MAX_KEY_FILE_BYTES`, off the main thread.

The runner:

- `enum class ImportStage { Idle, Checking, NeedsConsent, Opening, Reading, Preview, Failed }`
- `object ImportRunner`:
  - `const val TOO_MANY_ITEMS = "too_many_items"` and `const val FAILED = "failed"`.
  - `val stage: StateFlow<ImportStage>`.
  - `@Volatile var failure: String?` (private set). It is set while `stage` is `Failed`, to one of:
    - a `VaultUnreadable` reason: `too_large`, `not_kdbx`, `version`, `corrupt`, `cipher`, `kdf`, `kdf_limits`, `kdf_lanes`, `argon2_version`, `bad_key` or `key_file`;
    - `TOO_MANY_ITEMS`;
    - `FAILED`.
  - `@Volatile var estimate: Long` (private set): the key derivation's estimate in milliseconds, while `stage` is `NeedsConsent`.
  - `fun open(bytes: ByteArray, password: CharArray, keyFile: ByteArray?, own: () -> OwnVault)`. It takes ownership of all three arrays and zeroes each one, whatever the outcome. `own` runs on the import thread; pass `{ OwnVault.load(appContext) }`.
  - `fun proceed()`: Continue over the estimate.
  - `fun cancel()`, and `fun finish()`, which is the same as cancel. Call `finish()` after the import's `VaultStore.run` answers Done.
  - `fun opened(): Opened?`. This is the holder. It returns null, and cancels, once `VaultLock.generation` has moved since the file opened.
  - Test hooks, not for the UI: `execute`, `sampler`, `guardOf`, `lockGeneration` and `forgetSample()`.
- `class Opened(val source: KeePassDatabase, val preview: Preview, val lockGeneration: Int)`.
- `data class OwnVault(val index: VaultIndex, val denied: Set<String>, val switches: VaultSwitches, val launchables: List<Launchable>)`, with `companion fun load(context: Context): OwnVault`. `load` is blocking.
- `const val KDF_BUDGET_MS = 120_000L`, `data class KdfSample(val aesPairNanos: Double, val argon2MsPerMiB: Double)`, `fun estimateMs(info: HeaderInfo, sample: KdfSample, retry: Boolean = false): Long` and `fun measureKdfSample(): KdfSample`.

The guard:

- `class StreamGuard(val maxInflated: Long, val maxXml: Long, val onDecrypted: () -> Unit = {})`, with:
  - `parser()` and `ciphers(info: HeaderInfo)`;
  - `companion fun standard(onDecrypted: () -> Unit = {})`, which caps the inflated payload at min(128 MiB, maxMemory / 4) and the XML at min(64 MiB, maxMemory / 8);
  - `scanKeyFile(bytes)` and `checkXml(bytes, reason)`.
- `VaultFile.decodeGuarded(bytes: ByteArray, credentials: Credentials, guard: StreamGuard): KeePassDatabase` (VaultFile.kt). It is `decode(own = false)` with the guard's parser and ciphers.
- `HeaderInfo.compressed: Boolean` (KdbxHeaderCheck.kt). It is the header's GZip flag and defaults to false.

The preview:

- `data class Usable(val logins: Int, val cards: Int, val rootLogins: Int = 0, val rootCards: Int = 0)`.
- `data class GroupCount(val group: IndexGroup, val logins: Int, val cards: Int)`. `logins` and `cards` count the agent-usable entries directly in the group. `group.entries` counts every entry directly in it.
- `data class TurnsOn(val logins: Boolean, val cards: Boolean)`: which switches are off now.
- `data class AppSuggestion(val id: String, val kind: VaultKind, val title: String, val app: String, val label: String)`.
- `enum class ImportMode { Merge, Replace }`.
- `data class Preview(...)`, with these fields:
  - `logins`, `cards`, `other`, `hidden`, `noApp`, `recycleBin`, `total` and `existing`;
  - `vaultEmpty`;
  - `groups: List<GroupCount>`, root first and the Recycle Bin left out;
  - `fileRootId` and `ownRootId`;
  - `ownRootEntries` and `ownUsable: Usable`;
  - `ownDenied: Set<String>`, which is in the file's ids;
  - `turnsOnPossible: TurnsOn`;
  - `suggestions: List<AppSuggestion>`.
- `Preview.MAX_PREVIEW_IDS = 200_000`, and `Preview.of(source, own, allowed = VaultEntryRules::appAllowed)`.
- `fun usableAfter(preview: Preview, mode: ImportMode, on: Map<String, Boolean>): Usable`. `on` is keyed by the file's group ids, and an id missing from it counts as ticked.
- `fun deniedAfter(mode: ImportMode, current: Set<String>, shown: Set<String>, unticked: Set<String>, fileRootId: String, ownRootId: String): Set<String>`.
- `data class ImportChoices(val denied: Set<String>, val turnOn: VaultSwitches?)`, with `fun refusal(): String?`. It returns `VaultCopy.TOO_MANY_GROUPS_OFF` over `VaultStore.MAX_DENIED`, else null.
- `fun suggestApps(entries: List<EntryView>, launchables: List<Launchable>, allowed: (String) -> Boolean = VaultEntryRules::appAllowed): List<AppSuggestion>`.

Merge and Replace:

- `data class ImportStats(val added: Int, val updated: Int, val unchanged: Int, val moved: Int = 0, val inRecycleBin: Int = 0, val skippedRecycleBin: Int = 0, val groupsAdded: Int = 0, val total: Int = 0, val mapped: Int = 0)`.
- `object ImportMerge`, with:
  - `emptied(own)`;
  - `merge(target, source, appMap = emptyMap(), allowed = VaultEntryRules::appAllowed): Pair<KeePassDatabase, ImportStats>`;
  - `rootRenamed(denied, source, merged)`.
- `VaultOps.merge(source: KeePassDatabase, appMap: Map<String, String>, choices: ImportChoices): (KeePassDatabase) -> OpResult<ImportStats>` (VaultStore.kt). `appMap` maps an entry id to a package.
- `VaultOps.replace(source: KeePassDatabase, appMap: Map<String, String>, choices: ImportChoices): (KeePassDatabase) -> OpResult<ImportStats>` (VaultStore.kt).

The run:

- `OpResult.choices: ImportChoices? = null` (VaultSequence.kt).
- `VaultPorts.readDenied(): Set<String>` and `VaultPorts.commitChoices(denied: Set<String>, switches: VaultSwitches?): Boolean` (VaultSequence.kt, implemented in `VaultStore.ports`).

### Decisions and notes

1. **Where the choices are written.** The import's group choices and switches are written by `VaultSequence.run`, inside the same `VaultStore.run`. The steps are:
   1. after the op, the stored denied set is read;
   2. the stricter union of that set and `choices.denied` is committed, before the file is written. If that commit fails, the outcome is `OpError` and nothing is written;
   3. the file is written;
   4. the exact `choices.denied`, plus `turnOn` when it is not null, is committed in one prefs commit, before the index;
   5. a failed write puts the earlier set back.

   A process death at any point leaves no unticked group open to agents. That is plan-check W-N1, and it matches FSB's "turned off first".
2. **Root ids.** `VaultOps.merge` and `replace` run `ImportMerge.rootRenamed` on the choices before handing them on. `deniedAfter` already renames the file's root when `ownRootId` is known. When the phone has no vault file yet, `ownRootId` is "", and the rename happens in the op, to the root the import actually wrote.
3. **Replace.** `ImportMerge.emptied` keeps the vault's root UUID and name, its meta, its header and its key. It drops the entries, groups, attachments and deletion records. The source is then merged in. Replace leaves the legacy per-entry store alone.
4. **The merge.** It is iterative everywhere, so a deep file cannot exhaust the stack. It never calls `modifyEntry` or `removeGroup`.
   - Matching: entries and groups are matched by UUID. The newer copy wins, compared in whole seconds. The older copy goes into history unless a copy with its time is already there, and history is trimmed to the vault's `historyMaxItems`.
   - Moves: an entry that the file moved more recently follows the file's `locationChanged`, and the old parent is recorded in `previousParentGroup`.
   - Groups: a newer file group gives its data to the vault's group, except at the root.
   - Recycle Bin: the file's bin is skipped, and its entries are counted in `skippedRecycleBin`.
   - Meta: custom icons and custom data the vault lacks are added, except `FSB_*` keys.
   - Attachments: every referenced attachment the vault lacks is copied with `modifyBinaries`.
5. **Ticked apps.** They are applied after the merge, through `writeLogin` or `writeCard`. Each goes only to an entry that names no app yet, sits outside the vault's Recycle Bin, and whose package passes `appAllowed`.
6. **Measured KDF samples on the build machine.** The machine is an Apple M3 Pro (arm64) running JDK 17.0.15 (Homebrew).
   - Warm runs: 132 to 138 ns per AES-KDF round, and 0.77 to 1.06 ms per MiB-pass of Argon2d.
   - The first cold run: 205 ns per AES-KDF round and 8.0 ms per MiB-pass. That cold first run is why `measureKdfSample` times each measurement twice and keeps the faster.
   - At warm rates, KeePassXC's default 1,000,000 AES rounds estimate at about 135 ms. `fsb-export.kdbx` (Argon2d, 64 MiB, 2 iterations) estimates at about 100 to 135 ms. FSB's ceiling (Argon2, 1 GiB, 100 iterations) estimates at about 80 to 110 s.
7. **A kotpass quirk.** For KDBX 3, kotpass builds a "stream start bytes do not match" error and never throws it (`Decoder.kt`, `decryptRawContent`). A wrong key on a KDBX 3 file still came back as `bad_key` in the tests, through the cipher's own failure.

### Deviations

1. **[Rule 2] `VaultSequence.kt` and `VaultSequenceTest.kt` changed. Neither is on Task 3a's file list.**
   - The plan wants the choices written "immediately after the file commit, inside the same `VaultStore.run`". `VaultStore.run` only hands its ports to `VaultSequence.run`, so the write lives there. It uses two new port methods and `OpResult.choices`, and adds no code to `VaultStore.run`.
   - The stricter set is also written before the file. Without that, a process death between the file write and the choices commit would leave a newly imported group, unticked, open to agents.
   - "If the file commit fails, the choices are not written" holds because the earlier set is put back. If putting it back also fails, the stricter set stays.
   - If the exact commit after a good write fails, the stricter set stays. A group the owner re-ticked then stays off, and the run still answers Done.
2. **The XML guard goes further than the plan.**
   - It refuses a document that starts as UTF-16, UTF-32 or EBCDIC even without a byte-order mark. These are the XML specification's Appendix F starts; a parser would read such a file in that encoding, where the ASCII DOCTYPE scan sees nothing.
   - It refuses an `<?xml` declaration that has no `?>` within 1024 bytes.
3. **The key-file scan skips 32-byte and 64-byte key files.** kotpass reads those as raw bytes or hex and never parses them as XML. Any other key file is scanned like the database's XML. An HTML file that starts with `<!DOCTYPE` and is used as a key file is therefore refused as `key_file`.
4. **`onDecrypted` fires after a cipher has decrypted the payload.** The stage then moves from Opening to Reading. An out-of-memory error before that point is `kdf_limits`, and one after it is `too_large`. With a key file and no password, two tries run; the stage follows the try that is running.
5. **Counting differences from FSB's preview.**
   - `Preview.noApp` counts logins and cards with no app; FSB's noWebsite counts logins only. On the phone, a card with no app is never offered either.
   - `Preview.existing` counts logins and cards only, because the index lists nothing else.
   - `Preview.ownUsable` leaves out vault entries that the file also holds, so the "agents can use" line after a merge does not count them twice.
6. **`ImportStats` has more fields than `(added, updated, unchanged)`.** It adds `moved`, `inRecycleBin`, `skippedRecycleBin`, `groupsAdded`, `total` and `mapped`, as FSB's mergeInto reports them.
7. **`VaultOps.merge` and `replace` check the limit themselves.** They throw `VaultInvalid("groups")` inside the op when `choices.refusal()` is not null. This backs up the caller's check, which comes first: the run answers `OpError` with nothing written, and no choice is committed.
8. **`VaultFile.decode` keeps a wrapped guard refusal's reason.** It now maps the first `VaultUnreadable` in an error's cause chain, walking at most 16 causes, to that reason. Before, any such error became `corrupt`. The walk covers a guard refusal that kotpass wraps on its way out.
9. **`measureKdfSample` runs each measurement twice and keeps the faster run.** See note 6.
10. **The verify line was run with one change.** It names `/private/tmp/fsb-261216-cvu`, which is Task 2b's worktree and was off limits, so `/private/tmp/fsb-261216-cvu-3a` replaced it. The rest of the line was unchanged.

### Left for after the rebase

Nothing that Task 3a's plan text asked for touches a Task 2b file. One thing to check after the rebase:

- `ImportRunner.lockGeneration` defaults to reading `VaultLock.generation`. Task 2b changes `VaultLock.kt`, so it must still expose `generation: Int`, `@Volatile`, increasing on every lock. If it is renamed, this default must follow.

### Owner questions

1. **App suggestions start unticked.** The preview offers a launcher app only when exactly one allowed app matches, by its label or by the website's name inside its package. The owner ticks each suggestion to apply it. Is unticked by default right?
2. **Replace leaves legacy entries alone.** Entries still in the phone's older per-entry store are not deleted by Replace; the move picks them up later as before. Should Replace remove them too?
3. **Device KDF timings are unmeasured.** The 120-second budget is checked against a sample taken on the phone itself, but no phone timing has been recorded. The build machine's numbers are in note 6. A phone could be 5 to 20 times slower.
4. **The import password passes through a String.** `ImportRunner.open` takes a `CharArray` and zeroes it. Task 3b's text field will hold the password in Compose state as a `String`, which cannot be zeroed.
5. **A failed final choices commit.** It leaves the stricter set, so a re-ticked group stays off and the import still says done (deviation 1). Is that acceptable, or should the import say something?

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. Every check in this task runs on the JVM: the guard, the runner, the merge and the choices order. The phone-side checks still owed are:

- the KDF timing sample on a real phone;
- the 120-second consent prompt;
- opening a large file under the phone's heap caps.

These belong to Task 3b's device checks, where the import screen exists. Task 3a did not edit `android/DEVICE-GAP.md`, which is on Task 2b's list.

### For Task 3b

- **Reading the files.** Read the database and the key file through `contentResolver.openInputStream(uri)` with `readCapped`, off the main thread. Hand the arrays to `ImportRunner.open`. Do not keep copies; the runner zeroes what it was given.
- **Following the runner.** Watch `ImportRunner.stage`.
  - `NeedsConsent` shows `ImportRunner.estimate` in milliseconds, with Continue (`proceed()`) and Cancel (`cancel()`).
  - `Failed` maps `ImportRunner.failure` to FSB's copy. That includes `too_many_items`, which is FSB's tooManyItems, and `failed`.
  - `Preview` reads `ImportRunner.opened()`. Read it again after a recreate; a null result means the tab locked or the import was dropped.
- **The tick tree.** It is `preview.groups`, root first, with the Recycle Bin left out. `GroupTicks.allowed(preview.groups.map { it.group }, on, id)` and `deniedFrom` work on it. Start the ticks from `preview.ownDenied`, which is in the file's ids, with the root read from the vault's root.
- **Starting the import.** Build `ImportChoices(deniedAfter(mode, current, shown, unticked, preview.fileRootId, preview.ownRootId), turnOn)`.
  - `current` is the stored denied set, for example `VaultStore.denied(context)`.
  - `shown` is every id in `preview.groups`.
  - `turnOn` is null to leave the switches as they are.
  - Check `choices.refusal()` before starting, and show it instead of running.
  - Then run `VaultStore.run(context, ready, cipher, VaultOps.merge(opened.source, appMap, choices))`, or `VaultOps.replace(...)`, and call `ImportRunner.finish()` on Done.
  - Do not call `setDenied` or `setSwitches` for an import; the run stores both.
- **The "agents can use" line.** `usableAfter(preview, mode, on)`. In Replace it counts the file only.
- **Holding secrets.** `Opened.source` holds the file's secrets in memory until `finish()` or `cancel()`. Call one of them whenever the import screen is left for good.
- **VaultSequence changed in Task 3a.** Task 3b's `BACKUP_CHANGES` count, in `VaultStore.run` or in VaultSequence, sits next to the new choices block in `VaultSequence.run`. VaultSequenceTest's `FakePorts` now has `readDenied` and `commitChoices`.

Note (orchestrator): Task 3a ran in a parallel worktree on `quick-261216-cvu-3a` from `cd4cb1a`, alongside Task 2b. Its commits `5cd3fca` and `96b933c` were cherry-picked onto `quick-261216-cvu` after Task 2b as `7360499` and `129106f`, with no conflicts.

## Task 3b

Export, the import and export screens, the backup line and nudge, and the recovery panel's copy. Run directly in `/private/tmp/fsb-261216-cvu` on `quick-261216-cvu`, after `129106f`.

### Commits

| Commit | Subject |
|---|---|
| `525b97d` | feat(quick-261216-cvu): export the vault as a kdbx file and add the import and export screens, the backup nudge and the recovery panel's pointer to an earlier export |
| `6424c86` | docs(quick-261216-cvu): say the vault imports and exports kdbx files through the system picker, and log the import, export and backup checks still to make on a phone |

Neither commit has a trailer.

Files:

- New:
  - `vault/VaultExport.kt`;
  - `shell/VaultTransfer.kt`;
  - `test/.../vault/VaultExportTest.kt`.
- Changed:
  - `vault/VaultStore.kt`: the change count, `recordBackup` and `VaultOps.export`;
  - `shell/VaultTab.kt`;
  - `shell/VaultCopy.kt`.
- Changed tests: `VaultRecoveryTest.kt`, `VaultSequenceTest.kt` and `VaultTabSourceTest.kt`.
- Docs: `README.md` and `android/DEVICE-GAP.md`, checks 27 to 36.

The code and its tests are in one commit, so the commit compiles and passes on its own.

### Tests

- `VaultExportTest`: 9 tests, all new. They cover:
  - the passphrase's shape, and 1,000 distinct samples;
  - the low five bits of each byte, and that the bytes are zeroed;
  - the file name;
  - the calibration table;
  - one timed iteration on the build machine;
  - the needsBackup table;
  - the export's file: KDBX 4.0, AES, Argon2d at 64 MiB, 2 lanes, the given iterations and 0x13, no deletions, no `FSB_*` keys, every Password protected (history copies included), the same ids, and the vault's own copy unchanged; a wrong password does not open it;
  - the refusals for a short password and for iterations out of range;
  - `phone-export-cvu.kdbx` for FSB's engine.
- `VaultRecoveryTest`: 8 tests, one new (`importExportAndTheNudgeShowOnlyWhileTheKeyStillOpensTheVault`). Task 1's block-scoped Recovery check and the `export ... now` ban still pass with the new strings.
- `VaultSequenceTest`: 30 tests, one new (`aRunThatChangedTheFileCountsOneChangeSinceTheLastExport`, a source pin on `run`, `countChange`, `recordBackup` and `VaultOps.export`). `shell/VaultTransfer.kt` and `vault/VaultExport.kt` joined the no-`.remove(` list.
- `VaultTabSourceTest`: 17 tests, three new. They check:
  - both `OpenDocument()` launchers and `arrayOf("*/*")`, and `CreateDocument("application/octet-stream")`;
  - each of `databasePicker.launch(`, `keyFilePicker.launch(` and `exportPicker.launch(` comes after `VaultLock.holdForPicker(SystemClock.elapsedRealtime())`, with no brace closing the hold's block and nothing else launching between them;
  - each launch's `catch` releases the hold, and each answer releases it first and drops a stale generation;
  - `openOutputStream(uri, "wt")`, `deleteDocument` when nothing was written, and the wipe in `finally`;
  - the keep-screen-on effect and its four stages;
  - the export's order: password, then PIN, then calibrate, operate, hold and launch;
  - no fingerprint names in `ExportPanel`;
  - the passphrase in `mono`;
  - the Replace confirm and the refusal before the run.

  `VaultTransfer.kt` is now in the forbidden-name scan's required list.
- Full suite, `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: BUILD SUCCESSFUL. 85 classes, 849 tests, 0 failures, 0 errors and 1 skipped. The skipped test is the existing `LanInteropTest` assumption. The debug APK built.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp` exited 0.

### FSB's engine check

From the worktree root, `node .../read-export.cjs .../fsbvault android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase'` printed:

```
4.0 argon2d aes
{"kind":"login","agentVisible":true,"group":"FSB"}
{"kind":"card","agentVisible":true,"group":"FSB"}
```

FSB's own engine opens a file that the phone's `VaultExport.write` made (2 iterations), and reads one login and one card, both agent-visible. This ran on the build machine, not a phone.

### Calibrated export iterations on the build machine

The machine is an Apple M3 Pro running JDK 17.0.15. `measureOneIteration` times one encode of an empty database at Argon2d, 64 MiB, 2 lanes and 1 iteration.

- The four-class run, with a cold JVM: 110 ms, so 9 iterations.
- The full `--rerun-tasks` suite, with a warmer JVM: 62 ms, so 16 iterations.

Both are written to `android/app/build/vault-check/export-calibration.txt` by `oneIterationIsTimedOnThisMachine`. A phone is likely slower, and the floor of 2 applies.

### Public names as committed

In package `com.fullselfbrowsing.phone.vault`, `VaultExport.kt`, all `internal`:

- `const val MIN_EXPORT_PASSWORD_LENGTH = 14`;
- `fun generatePassphrase(random: SecureRandom = SecureRandom()): String`;
- `fun exportFileName(date: LocalDate): String`;
- `object ExportKdf`: `MEMORY_BYTES`, `PARALLELISM`, `TARGET_MS`, `MIN_ITERATIONS`, `MAX_ITERATIONS`, `VERSION` and `SALT_BYTES`;
- `fun calibrateIterations(oneIterationMs: Long): Int`;
- `fun measureOneIteration(random: SecureRandom = SecureRandom()): Long`;
- `class ExportFile(val bytes: ByteArray, val entries: Int)`, with `wipe()`. `toString` is `ExportFile(size=N)`;
- `object VaultExport { fun write(own: KeePassDatabase, password: String, iterations: Int, random: SecureRandom = SecureRandom(), now: Instant = Instant.now()): ExportFile }`. It throws `VaultInvalid("password")` or `VaultInvalid("iterations")`, and `VaultUnreadable("version")` or `VaultUnreadable("verify")`;
- `const val BACKUP_AFTER_CHANGES = 10` and `const val BACKUP_AFTER_MS` (30 days);
- `object BackupNudge { @Volatile var armed: Boolean }`;
- `fun needsBackup(nudge: Boolean, lastAt: Long, changes: Int, items: Int, now: Long): Boolean`.

`VaultStore.kt`:

- `VaultStore.recordBackup(context: Context, at: Long, done: (Boolean) -> Unit)`;
- `VaultOps.export(password: String, iterations: Int): (KeePassDatabase) -> OpResult<ExportFile>`, with `changed = null`;
- `VaultStore.run` now counts a Done run whose op changed the file into `BACKUP_CHANGES`, through the private `countChange`, on the vault thread before `done`.

In package `com.fullselfbrowsing.phone.shell`:

- `VaultTransfer.kt`:
  - `@Composable internal fun ImportPanel(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit, close: () -> Unit)`;
  - `@Composable internal fun ExportPanel(ops: VaultScreenOps, exportPicker: ActivityResultLauncher<String>, close: () -> Unit)`;
  - `@Composable internal fun rememberExportPicker(say: (String) -> Unit, saved: () -> Unit): ActivityResultLauncher<String>`;
  - private: `ImportSession`, `ExportHolder`, `ExportWriter`, `ImportPreview`, `ModeRow`, `ChoiceRow`, `SecretInput`, `readAndOpen`, `read`, `displayName`, `TRANSFER_ROWS` and `NO_PICK`.
- `VaultTab.kt`:
  - `VaultStatus.backupChanges: Int = 0`, the last field, read in `loadVaultStatus`;
  - `private enum class Transfer { Import, Export }`, held in `VaultTab` above the lock branch, which any lock clears;
  - `SetupState(status, say, reload, onImport)`;
  - `UnlockedState(status, ops, transfer, setTransfer, exportPicker, say, reload)`;
  - `BackupLine(backupAt, nudge, export)`.
- `VaultCopy.kt`: the new strings are listed below. `Recovery.PANEL_BODY` changed.

### New phone copy

These are new sentences, not FSB's:

- **The usable line:** `usableAfter(logins, cards)` gives "After this import, agents can use $logins logins and $cards cards."
- **The Replace confirm:**
  - Title: "Replace vault".
  - Button: "Replace".
  - Body, from `replaceBody(count, legacy)`: "Replace your vault? Entries that will be deleted from this phone: $count." It adds " Saved entries from the earlier vault stay, ready to move." only when the earlier vault still holds entries. `$count` is the status `total`.
- **The over-budget question:**
  - `slowOpen(minutes)`: "Opening this database will take about $minutes minutes on this phone." `minutes` is the estimate rounded up.
  - `SLOW_CANCEL`: "Cancel stops waiting. The phone still finishes the work in the background, then discards it."
  - The buttons are Cancel and Continue.
- **The recovery panel:** "Start a new vault to save entries again, then import a .kdbx file you exported earlier, if you have one. The saved entries in the locked vault are deleted."
- **Also new for the phone:**
  - "Reading the database...";
  - "Merge into your vault", with "Keeps your entries. Where both hold an entry, FSB keeps the newer copy and the older one in its history.";
  - "Replace your vault", with "Deletes the entries in your vault, then brings in the file's.";
  - "Apps for entries without one", with "Tick an app to let FSB fill that entry in it.", and each row reads "$title: $app";
  - "Untitled entry";
  - "Not in a group, here or in your vault", the root row in a merge;
  - the two biometric prompt titles, "Import into phone vault" and "Export from phone vault".
- **Adapted from FSB's:**
  - exportDone is "Saved $file. Entries in it: $count.", without "your downloads";
  - the no-app line, "Without an app: $count. FSB fills them once you choose one.", from importNoWebsite;
  - "Agents can see the title, app and username of every login you import."

### Decisions and notes

1. **Secrets in Strings.** The export passphrase (generated or the owner's own, with its confirm), the import's database password, and every PIN (Setup, Locked, Change PIN and the export's) pass through `String`s in plain `remember` Compose state until the flow submits or closes.
   - The CharArray copies handed to `VaultLock` and `ImportRunner` are zeroed.
   - The Strings cannot be zeroed. None of them goes into `rememberSaveable`, prefs, an Intent, the clipboard or a log.
2. **Picker lifetime.**
   - The export's save picker is registered in `VaultTab`, above the lock branch. A document the picker made after the tab locked still reaches `ExportHolder.take`, which zeroes the stale bytes, and `ExportWriter` deletes the document.
   - The import's two pickers live inside `ImportPanel`. `OpenDocument` creates nothing, so a dropped answer needs no cleanup.
   - The import reads the URIs only when Open is pressed, so key-file bytes never sit in memory while the owner types.
3. **Processes, not compositions.** `ImportSession` drops a file read that finishes after the screen closed. `ExportWriter` writes on its own thread (`fsb-vault-export`), so a closed screen never leaves a half-written file it did not delete.
4. **Twofish copy.** The runner's `cipher` refusal does not say which cipher. The screen reads the header with `KdbxHeaderCheck.inspect`, so FSB's Twofish sentence can show.
5. **Turning switches on.** An import turns on "Agents can use logins" or "cards" only when that switch is off and the import leaves agents something of that kind to use, as the turnsOn line says. This goes through `ImportChoices.turnOn`, stored by the run, never `setSwitches`.
6. **The nudge flag.** It is armed after Set Up Vault, from either button, and when an import answers Done. It is cleared only once `recordBackup` has committed. A cancelled save picker records nothing.
7. **Where the preview differs from FSB's.** FSB's preview has no Replace; it merges, or adopts the file into an empty vault.
   - The phone hides "Already in your vault" in Replace, which deletes those entries.
   - The phone always says importBinSkipped. Task 3a's merge skips the file's Recycle Bin even into an empty vault, where FSB keeps it and says importBinKept.
8. **Calibration timing.** The calibration runs after the PIN check and before the biometric, on `Dispatchers.IO`. It is one measurement, as the plan says. A cold first run reads slower, which gives fewer iterations, never fewer than 2.

### Deviations

1. **[Plan text] The Replace confirm's legacy sentence is conditional.** The plan gives it as fixed text. It is shown only when `status.legacy > 0`; otherwise it would describe entries that do not exist.
2. **[Rule 2] Cancelling the first database pick closes the import screen.** Without a file there is nothing on the screen to act on.
3. **[Rule 2] The export's Cancel stays enabled while busy.** Cancelling during calibration or the biometric drops the result. The `alive`, `ops.closed` and generation checks zero the bytes, and no picker opens.
4. **New phone copy beyond the plan's three sentences.** This is the list under "Also new for the phone" above. All of it is outside `VaultCopy.Recovery`.
5. **`VaultOps.export` is in `VaultStore.kt`.** `VaultOps` is an object there. The file is on the plan's list.
6. **`vault/VaultExport.kt` also joined VaultSequenceTest's no-`.remove(` list,** beside `shell/VaultTransfer.kt`.
7. **The calibration result goes to a file.** `VaultExportTest` writes `export-calibration.txt` to the build directory for this SUMMARY. It is not read by any code.

### Owner questions

1. **Secrets in Strings.** The passphrase, the import password and the PINs sit in Compose `String` state until the flow closes (note 1). Accept, or move the text fields to a zeroable buffer? That would be a larger change to every PIN row.
2. **The calibration measures once.** On a phone, a cold first measurement may roughly halve the iterations, as the build machine showed (9 against 16). Task 3a's `measureKdfSample` times twice and keeps the faster. Should the export do the same, at the cost of one more 64 MiB pass before the biometric?
3. **The Replace confirm without legacy entries** drops the "earlier vault" sentence (deviation 1). Is that right?
4. **The import turns switches on by itself** when it adds the first usable logins or cards (note 5), as FSB's turnsOn line says. Should the owner confirm that separately?

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. FSB's engine check ran on the build machine only. DEVICE-GAP checks 27 to 36 list what is still owed:

- importing FSB's export and KeePassXC files, with and without a key file;
- the KDF times and the over-120-s question;
- the screen staying on;
- the picker hold, and a screen-off during a picker;
- the agent refused during a picker;
- KeePassDX and FSB opening an export, and the FSB-vault name in the picker (RESEARCH A9);
- a failed write leaving no file;
- the nudge appearing and clearing;
- Import, Export and the nudge hidden after a new enrollment.

### Verify line

The task's `<verify>` line was run exactly as written, after both commits and with this section in place. It exited 0.

- Both Gradle invocations said BUILD SUCCESSFUL, and the forbidden scan was clean (12 needles).
- tsc exited 0.
- `read-export.txt` begins `4.0 argon2d aes` and holds two JSON lines.
- Every grep gate and git gate passed.

## Review fixes A and B

The deep review's slices A (lock, PIN, fingerprint, surface, tab shell) and B (list, forms, groups, edit) were fixed in 30 commits, from `ac6d56b` to `82b054e`, each `fix(quick-261216-cvu): ...` with no trailer.
- Each finding's commit, or the reason it was skipped, is in the "Fixes" sections appended to REVIEW-A.md and REVIEW-B.md.
- Slice C's files were not touched, and `lockNow` is unchanged.
- In `VaultStore.kt`, only `setDenied` and `VaultEntryRules` changed.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL, with the forbidden scan clean (12 needles).
- **Unit tests.** 882 tests: 0 failures, 0 errors, 1 skipped. The baseline was 849.
- **APK.** The debug APK was built.
- **Intermediate commits.** Not every one is green. `VaultTabKeyTest` failed from `ac6d56b` until `12fea37`, and one `VaultIndexTest` pin failed from `ac6d56b` until `1f9d604`.

### For the owner

- **TalkBack and shown values.** TalkBack can no longer read a shown value aloud (B-CR-01). This is a deliberate security choice. A shown password or card number has its semantics replaced by "Password shown" or "Card number shown", so no accessibility service and no `uiautomator dump` reads it.
- **The forms' eye.** It works the same way (B-WR-01). The field stays a password field, and the eye draws the typed value on a separate line that TalkBack hears only as "Password shown", "Card number shown" or "Security code shown". Copy and Cut are never offered on these fields.
- **Autofill residual.** The legacy password field still takes part in Android autofill as any password field does. An autofill service can save what is typed there. This was not changed.
- **The PIN throttle after a reboot.** The throttle is timed in elapsed realtime within one boot (A-WR-01). After a reboot the full current wait starts again from the first look. A wait written by an earlier build, as a wall-clock `lockedUntil`, is ignored and restarted in full, and that key is removed on the next throttle write.
- **Keystore errors on the vault key.** An `UnrecoverableKeyException` from the keystore now reads as an invalidated vault key (A-CR-01). On a phone whose keystore throws it for a passing error, the tab could offer Start a new vault. `startNew` runs the same probe again behind the owner's confirm, so it goes ahead only if the error is still there at that moment.
- **Status read failures.** The tab's status never crashes the app now. A status reader that fails keeps the last status's value, or a default that keeps Forgot PIN and Delete vault reachable. The tab then says "FSB could not read all of this vault's status, so some of this tab may be out of date."
- **Delete confirm counts.** When the index is missing beside the vault file, the Forgot PIN and Delete vault confirms say "all saved entries" instead of a count (A-IN-10).
- **The agent's pause latch.** A touch on the tab's own fingerprint prompt no longer trips it (A-IN-03). The exemption holds only for systemui, only while one of the tab's prompts is open, and only over a visible vault screen.
- **Group modification times.** Edits, moves and new entries no longer stamp group modification times (B-WR-03). A group renamed in KeePassXC survives the next merge either way.
- **Groups agents can use.** It now saves only the ticks the owner changed, applied to the stored set (B-WR-02).
- **Removed name.** `VaultTabKey.invalidated()` was removed, because nothing calls it now (A-IN-06). This departs from Task 2b's public names.

### Skipped

- **A-IN-07, the picker hold on a departure.** The service would read IME, systemui or document-provider windows over the picker as departures. It would lock the tab and drop an open import, and telling the two apart needs a device. T-cvu-05 accepts the bounded hold.
- **B-IN-03, VaultCopy in the vault package.** This is a layering-only refactor. It would touch slice C's `VaultImport.kt`, and it is recorded as deviation 6.
- **B-IN-06, the expectedGroupId conflict check.** This part only. It would change `VaultOps.edit` in `VaultStore.kt`, outside the parts this pass was cleared to change. The other half, sending the group only when it changed, is fixed. The path is not reachable today.

### Device checks to add

These are logged here and were not run, since no phone or adb was used.
- **TalkBack.** It reads "Password shown" for a shown value and for the forms' eye line.
- **`uiautomator dump`.** It shows no value while one is shown.
- **The tab's prompts.** A touch on any of them does not pause a running agent session.
- **The auto-prompt.** It does not loop on a phone whose prompt stops the activity (RESEARCH A7).
- **A wrong PIN after a reboot.** It waits the full current wait.

_The slice C fixes below were made on branch quick-261216-cvu-fixc (based on 6424c86) and cherry-picked onto quick-261216-cvu after the A and B fixes. The combined tree ran 908 tests, 0 failures, 1 skipped._

## Review fixes C

These are the fixes for code-review slice C, covering import, export and transfer (`261216-cvu-REVIEW-C.md`). They ran in a parallel worktree on `quick-261216-cvu-fixc`, from `6424c86`, alongside the fixer for slices A and B.

- All 22 findings are fixed, and none were skipped.
- Each finding is in REVIEW-C.md's "## Fixes" section, with its commit.

### Commits

Commits are listed oldest first. None has a trailer.

| Commit | Findings |
|---|---|
| `9fb7e14` | C-CR-01: XML depth cap for the database and key files, 16 MiB vault threads, stack overflows caught |
| `7159539` | C-WR-01, C-IN-07, C-IN-12: a lock or screen-off cancels the import and zeroes what it holds at once |
| `c86da0f` | C-WR-02: the screen stays on only while the file opens |
| `316842f` | C-WR-06: "finishes in the background" only while the KDF runs, and a waiting line |
| `826d709` | C-WR-03: an import turns a switch on only once per vault |
| `1c8242d` | C-WR-04: an import that changes nothing writes nothing |
| `ddaf781` | C-WR-05, C-IN-10, part of C-IN-14: item and XML estimates before the parse, and the file counted against Argon2's allowance |
| `9d95595` | C-WR-07: a KDBX 3 stream-start mismatch is a wrong key |
| `8658a90` | Owner question 2 of Task 3b, part of C-IN-14: the export sample is timed twice |
| `629ee1a` | C-IN-01: the export file name uses ASCII digits |
| `a92a6e5` | C-IN-02: one zeroed buffer for the password's encoding |
| `61e486d` | C-IN-03: key files read as KeePass reads them |
| `5df54fc` | C-IN-04: the "contents too large" reason and copy |
| `0142b41` | C-IN-05: an export subtracts its changes instead of zeroing the count |
| `a318761` | C-IN-06: the 1024-character export password limit |
| `e726a3e` | C-IN-08: a pending transfer is dropped when transfer is not offered |
| `f7315da` | C-IN-09: Replace clears the meta's Recycle Bin |
| `3955269` | C-IN-11: the refusal counts the stored and the new denied groups together |
| `cba067b` | C-IN-13: the decode-name pin |
| `28b1414` | C-IN-14: a KDBX 3 attachment comes through a merge |

Each commit carries its code and its tests, so each one compiles and passes on its own.

Files touched:

- Main:
  - `vault/VaultImport.kt`;
  - `vault/KdbxHeaderCheck.kt`;
  - `vault/VaultFile.kt`;
  - `vault/VaultSequence.kt`;
  - `vault/VaultExport.kt`;
  - `vault/VaultStore.kt`: merge, replace, the choices commit, the backup counter, and the `fsb-vault` thread and `run` catch;
  - `vault/VaultLock.kt`: one hunk;
  - `shell/VaultTransfer.kt`;
  - `shell/VaultTab.kt`: two lines.
- Tests:
  - `VaultImportTest.kt`;
  - `VaultExportTest.kt`;
  - `KdbxHeaderCheckTest.kt`;
  - `VaultSafetyTest.kt`;
  - `VaultSequenceTest.kt`;
  - `VaultTabSourceTest.kt`.

### Public names added or changed

All are `internal` unless noted.

- **`VaultImport.kt`:**
  - `VAULT_THREAD_STACK_BYTES`, which is 16 MiB. Both `fsb-vault-import` and `fsb-vault` use it.
  - `StreamGuard.MAX_DEPTH`, which is 256.
  - The constructor now takes `maxItems` and `base`.
  - `StreamGuard.forImport()` and `forImport(heap)`.
  - A `standard(heap)` overload.
  - `checkXml(bytes, reason, maxItems)`.
  - `StreamGuard.keyFileMaterial(bytes)`.
- **`ImportRunner`:**
  - `behind: StateFlow<Boolean>`.
  - `CONTENT_TOO_LARGE`, which is `"content_too_large"`.
  - `opened()` is now a pure read.
  - The default `guardOf` is now `forImport`.
- **`OwnVault`:** new fields `loginsMark` and `cardsMark`.
- **`ImportChoices`:** `(denied, turnOn: TurnOnOnce? = null, stored: Set<String> = emptySet())`. `refusal()` checks `stored + denied`.
- **`TurnOnOnce`:**
  - `TurnOnOnce(root, logins, cards, heldLogins, heldCards)`.
  - `writes(stored)` and `TurnOnOnce.of(own, merged, denied)`.
  - `LOGINS_MARK`, which is `vault.agent.logins.auto`.
  - `CARDS_MARK`, which is `vault.agent.cards.auto`.
  - Its `toString` names no root.
- **`ImportStats.changedVault`.**
- **`ImportMerge`:**
  - `unchanged(own, merged)`.
  - `emptied(own, now)`, which now keeps the root's data.
- **`KdbxHeaderCheck`:**
  - `HeaderInfo.streamStartBytes`, recorded for KDBX 3 only.
  - `argon2Allowance(fileBytes, maxMemory)`. This is now the default for `check` and for `VaultFile.decode(..., maxArgon2Bytes)`.
- **`VaultLock.onLock(listener)`.** This is public, like the rest of `VaultLock`'s API.
- **`VaultExport.kt`:**
  - `MAX_EXPORT_PASSWORD_LENGTH`, which is 1024.
  - `ExportKdf.SAMPLE_RUNS`, which is 2.
  - `fastest(runs, timeOnce)`.
  - `sampleKdf(random)`.
  - `changesLeft(now, exported)`.
- **`VaultStore.kt`:**
  - `VaultStore.backupChanges(context)`.
  - `recordBackup(context, at, exported, done)`.
  - `VaultPorts.commitChoices(denied, turnOn)`.
- **`VaultTransfer.kt`:**
  - `importFailure(reason, twofish)`.
  - `ExportHolder.hold(made, at, changes)` and `take`, which now returns `Pair<ExportFile, Int>?`. Both are private.

### New phone copy

There are two new sentences. Both are private constants in `VaultTransfer.kt`, not `VaultCopy.kt`, because `VaultCopy.kt` was outside this fix's files:

- `WAITING_FOR_EARLIER`: "Waiting for the previous file to finish opening..."
- `CONTENT_TOO_LARGE`: "This database's contents are too large to open on this phone."

`SLOW_CANCEL` is unchanged. It now shows under Opening and Reading, not under the consent question.

### Decisions and notes

1. **Key files (C-IN-03) go further than the review asked.** The review suggested a hash fallback. The fix reads key files as KeePass and kdbxweb do:
   - 32 bytes are used raw.
   - 64 hex bytes are decoded.
   - 64 bytes that are not hex are hashed.
   - XML that passes the scan is parsed.
   - XML that carries a DTD is hashed, as KeePass does after refusing the DTD.
   - Anything else is hashed.

   UTF-32 and UTF-16 that opens with markup are still refused, as is XML nested past the cap.
2. **What "already on" means in C-WR-03.** A kind the vault already held agent-visible entries of is marked, and its switch is left as it is. That matches FSB, which marks a kind on the save that left usable entries of it. Group choices are not counted, so the rule errs toward leaving a switch off. The marks hold the root id, so a reset vault, with a new root, starts unmarked. The reset path does not remove them.
3. **Replace keeps the root (C-WR-04).** `emptied` keeps the root's own fields, so Replace with the vault's own export is a no-op. It still clears the Recycle Bin the meta names (C-IN-09).
4. **The change count (C-IN-05).** The count is read on IO before the export op runs. A change made between that read and the op counts twice, so the nudge comes early. No change is ever lost.
5. **Transfer dropped when not offered (C-IN-08).** This is a `LaunchedEffect(canTransfer)` in `UnlockedState`, not the edit at line 205 that the review named. It also covers a recovery that starts after setup.

### Owner questions, answered

- **Question 2 of Task 3b, about calibration:** the export now times its sample twice and keeps the faster run.
- **Question 4 of Task 3b, about switches:** an import turns a switch on only the first time for this vault, as FSB does. A later off sticks.

Still open:

- questions 1 and 3 of Task 3b;
- Task 3a's questions.

### Device checks

None was run. No phone or emulator was used, and `adb` was not run. DEVICE-GAP checks 27 to 36 still apply. These checks were added by the fixes and are also still owed:

- the import stops at once when the phone locks or the screen goes off during a derivation;
- the screen stays on during Checking, Opening and Reading, and not at the consent question;
- the waiting line appears when a second file is opened behind a slow one;
- a 244-level nested database opens on a phone's 16 MiB thread;
- the two-run export sample's timing on a phone.

### Tests

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` ended with BUILD SUCCESSFUL, and the debug APK built.

- Totals: 875 tests across 85 classes, 0 failures, 0 errors.
- One skip, the existing `LanInteropTest` assumption.
- Before the fixes there were 849 tests.

| Class | Before | After |
|---|---|---|
| VaultImportTest | 34 | 52 |
| VaultExportTest | 9 | 11 |
| KdbxHeaderCheckTest | 9 | 10 |
| VaultSafetyTest | 23 | 24 |
| VaultTabSourceTest | 17 | 21 |

VaultSequenceTest stays at 30; two of its lines changed. The forbidden scan was clean (12 needles). The diff from `6424c86` has no non-ASCII line, and it adds no forbidden UI call. The `VaultLock.kt` hunk names no key or cipher type.

### Calibration and FSB's engine check

`export-calibration.txt` reads `one-iteration-ms=45 iterations=22`. That is the faster of two runs, on the same Apple M3 Pro, in the full `--rerun-tasks` suite.

From the worktree root, `node .../read-export.cjs .../fsbvault android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase'` exited 0 and printed:

```
4.0 argon2d aes
{"kind":"login","agentVisible":true,"group":"FSB"}
{"kind":"card","agentVisible":true,"group":"FSB"}
```
