---
phase: 261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic
slice: A (lock, PIN, fingerprint unlock, surface, tab shell)
reviewed: 2026-12-16T19:58:30Z
depth: deep
base: 27f507e
head: 6424c86
files_reviewed: 25
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultTabKey.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultBiometric.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRecovery.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/res/drawable/ic_vault.xml
  - android/app/src/main/res/xml/backup_rules.xml
  - android/app/src/main/res/xml/data_extraction_rules.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultLockTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultTabKeyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesLoadTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRecoveryTest.kt
findings:
  critical: 1
  warning: 3
  info: 10
  total: 14
status: issues_found
---

# Quick task 261216-cvu, slice A: Code Review Report

**Reviewed:** 2026-12-16T19:58:30Z
**Depth:** deep (cross-file: VaultStore, VaultKeyWrap, VaultController, PhoneVault, BridgeClient and VaultTransfer read only where the slice calls into them)
**Files Reviewed:** 25
**Status:** issues_found

Paths below are relative to `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `test/` (`android/app/src/test/java/com/fullselfbrowsing/phone/`) or `res/`.

## Summary

The slice covers the Vault tab's lock and PIN (`VaultLock`), the fingerprint unlock (`VaultTabKey`, `FingerprintUnlock`, `FingerprintSwitch`), the capture block and surface count, the moved operations (`VaultScreenOps`), the tab shell, VaultActivity's reduction to AUTH_ID, and the backup exclusions.

What holds up under tracing:
- **PIN derivation.** PBKDF2-HMAC-SHA256 with a 16-byte SecureRandom salt and a 256-bit output, calibrated to 250 ms within 100,000 to 2,000,000 iterations. The comparison is `MessageDigest.isEqual`.
- **The 6-digit rule.** It is enforced before any derivation, and a refusal is not counted. Each try is committed with `commit()` before the derivation runs, so it survives process death.
- **The PIN derives no key.** `VaultLock.kt` names no key class.
- **The tab key.** It is AES-GCM, encrypt only, per-use `AUTH_BIOMETRIC_STRONG`, and invalidated by a new enrollment.
- **The fingerprint proof.** It is a released cipher that passes `doFinal`, and `unlockByBiometric` re-checks the generation and the Locked state.
- **The capture block and surface count.** FLAG_SECURE and the VaultSurface counter are paired correctly across configuration changes. The counter cannot go negative, and the `counted` flag keeps it from staying high.
- **The screen-off receiver.** It is registered on the application context only while Unlocked, and unregistered on every other state.
- **Resets.** Forgot PIN and Delete vault delete the file, its temp file, the wrapped key, the index, the denied groups, the switches, the backup record and the legacy entries with their mark. Then they delete the lock prefs, BIOMETRIC included, and the tab key. Start a new vault turns the setting off and deletes the tab key. Both confirms count `total + legacy`.
- **VaultActivity.** It finishes before any content when AUTH_ID is absent.
- **Project gates.** No emoji, no forbidden foreground-type word, no all-packages permission, OverlayBadge untouched, and no trailer on any commit in `27f507e..HEAD`.
- **Tests.** The nine slice suites pass: 95 tests, 0 failures, rerun on this review.

What does not:
- **A crash.** The tab's status load is not exception-safe. A keystore error on the vault key crashes the app every time the Vault tab is shown. That includes the post-enrollment state, where the tab is the only recovery path (A-CR-01).
- **The throttle.** It runs on the wall clock, so moving the clock defeats it (A-WR-01).
- **Untested guards.** The guards against a PIN result arriving after a lock are not tested at all (A-WR-02).
- **Main-thread work.** Keystore and disk work runs on the main thread in the operations the tab drives (A-WR-03).

The rest are robustness and UX defects in the prompt chain, the hold, the PIN boxes and the status line.

## Narrative Findings (AI reviewer)

### Critical Issues

#### A-CR-01: The Vault tab crashes the app whenever a status reader throws, and a keystore error on the vault key is enough

**File:**
- `shell/VaultTab.kt:107-125` (`loadVaultStatus`, the `recoveryStep` call at :114)
- `shell/VaultTab.kt:180-182` (`produceState`)
- the call into `vault/VaultStore.kt:97-101`, then `vault/VaultKeyWrap.kt:57`

**Issue:**
- `loadVaultStatus` has no exception handling, and it runs inside `produceState`. An exception there leaves a Compose effect coroutine with no handler, so it reaches the main thread's uncaught-exception handler and kills the process.
- `VaultStore.recoveryStep` calls `VaultKeyWrap.invalidated()`, which calls `keystore().getKey(KEY_ALIAS, null)` outside its own try at VaultKeyWrap.kt:57.
- AndroidKeyStore's `getKey` can throw `UnrecoverableKeyException`. It can do so for a key whose auth binding was invalidated: the keystore maps KEY_PERMANENTLY_INVALIDATED to it in `engineGetKey`. It can also do so for any other keystore error ("Failed to obtain information about key").
- This slice already treats that exception as a real invalidation signal for its own key: `VaultTabKey.cipher()` at :89-90, `VaultTabKey.invalidated()` at :103-104, and Task 2b deviation 8 ("UnrecoverableKeyException from getKey, which some devices throw for an invalidated key").

**Failure scenario:**
1. The owner changes or removes and re-adds the screen lock, or enrolls a new fingerprint, on a build whose keystore reports the invalidated `fsb.phone.vault.aes` from `getKey`.
2. Opening the Vault tab throws in `loadVaultStatus`, and the app crashes. So does every `reload()`, and every lock-state change while the tab is composed. The `produceState` is keyed on `lock`, so a screen-off or a leave is enough.
3. It crashes again on every visit.

That is the 4ct WR-04 state, the one in which the tab is the only screen offering Start a new vault, Forgot PIN and Delete vault. The owner's recovery path is unreachable short of clearing the app's data.

The defect predates this task: 4ct's VaultActivity called `recoveryStep` unguarded in a `remember`. This task carries it into a primary navigation destination, which now reloads it on every lock change.

**Fix:**
1. In `VaultKeyWrap.invalidated()`, handle `getKey` as VaultTabKey does, so that `recoveryStep` and `startNew`'s ports agree:
```kotlin
val key = try {
    keystore().getKey(KEY_ALIAS, null) as? SecretKey
} catch (_: UnrecoverableKeyException) {
    return true
} catch (_: Exception) {
    return false
} ?: return false
```
2. Make the tab's loader total, so no reader can take the process down:
```kotlin
val status by produceState<VaultStatus?>(null, version, lock) {
    value = try {
        withContext(Dispatchers.IO) { loadVaultStatus(context) }
    } catch (stop: CancellationException) {
        throw stop
    } catch (_: Exception) {
        value // keep the last status; the tab can say VaultCopy.FAILED
    }
}
```
3. Add a test that a throwing reader does not escape. For example, inject the loader into the composable's helper, or pin the try in VaultTabSourceTest. Add a VaultKeyWrap source pin that `getKey` sits inside the try.

### Warnings

#### A-WR-01: The PIN throttle runs on the wall clock, so moving the clock defeats it

**File:**
- `vault/VaultLock.kt:55-56` (`retryAfter`)
- `vault/VaultLock.kt:132-137` and `:145` (`verify`)
- `vault/VaultLock.kt:559` (`System::currentTimeMillis`)

**Issue:** `lockedUntil` is a wall-clock time, and the wait is `max(0, min(lockedUntil - now, delayAfter(failures)))`. That bounds a clock set back after a try, which is what the test `theThrottleIsFsbs` checks. It does nothing against:
- a clock set forward;
- a try made while the clock is set back, followed by a restore.

**Failure scenario:**
1. After ten wrong PINs, every try costs a 15-minute wait.
2. Someone holding the unlocked phone turns automatic time off, then sets the time 15 minutes ahead before each try. `lockedUntil - now` goes negative, `retryAfter` returns 0, and the next PIN is derived at once.
3. Each guess now costs one clock change instead of up to 15 minutes. Scripted (ADB `input text` plus a shell time change where the build allows it), the 10^6 space falls in days rather than decades.

What the PIN still guards after that:
- titles, usernames, apps, and the card brand, last four, holder and expiry;
- Change PIN, Delete vault, and Import with Replace;
- the agent switches and Groups agents can use.

Each secret still needs a biometric, which keeps this a Warning. T-cvu-02 claims only the set-back bound, and nothing tests a forward clock.

**Fix:** Keep the wall clock only for the bound across a reboot. Within one boot, use `SystemClock.elapsedRealtime()`, which the owner cannot set.
1. With each counted try, commit `lockedUntilElapsed` and the boot count (`Settings.Global.BOOT_COUNT`).
2. On the same boot, the wait is `(lockedUntilElapsed - elapsedNow).coerceIn(0, delayAfter(failures))`.
3. On a new boot, restart the full `delayAfter(failures)` from the first try after the reboot: commit the new deadline and return `Wait`.

Then add tests for a clock set forward and for a changed boot count.

#### A-WR-02: The tests do not prove the lock's generation guards or its receiver

**File:**
- `test/vault/VaultLockTest.kt:288-346`
- `test/shell/VaultTabSourceTest.kt:101-117`
- `vault/VaultLock.kt:385`, `:399`, `:496`, `:577-579`

**Issue:**
- **The two lock guards are untested.** The rule that a PIN result arriving after a lock, a leave or a screen-off must not unlock rests on `unlock()`'s `generation == started && mutableState.value == LockState.Locked` (:399) and on `setUp()`'s Locked-on-race branch (:385). No test reads or exercises either one:
  - The only VaultLock runtime test notes that the main looper never runs in a JVM test. Every `main.post` body, these two guards included, is therefore dead code under test.
  - VaultTabSourceTest pins other VaultLock.kt expressions, but not these.
  - Deleting `generation == started` from :399 leaves every suite green.
- **The receiver is untested.** The same test builds its context as `ContextWrapper(null)`. So `ContextCompat.registerReceiver` throws inside the `runCatching` at :577-579, and `registered` stays null. That leaves three things untested, and the test would still pass if registration never happened in production:
  - that the screen-off receiver is registered exactly while Unlocked;
  - that it is unregistered on every lock;
  - that `holdForPicker` refuses without a receiver (:496).
- **The test is brittle.** It moves the process-wide `VaultLock` singleton without restoring it. It works only because no other test class moves the lock: `install` is a no-op once anything leaves the state at NotSetUp.

**Fix:**
1. Give VaultLock injectable seams, and make them synchronous in tests:
   - `internal var post: (Runnable) -> Unit = { main.post(it) }`;
   - `internal var register: (Context, BroadcastReceiver) -> Boolean` and `unregister`;
   - `internal fun resetForTest()`.
2. Add these tests:
   - an Ok `unlock` whose try started before a `screenOff()` leaves the state Locked;
   - an Ok `setUp` that started before a `leave()` ends Locked;
   - `register` runs once on Unlocked, and `unregister` runs once on `lock()`;
   - `holdForPicker` is ignored when `register` fails, so a later `leave()` locks.
3. Restore the singleton in `@After`.

#### A-WR-03: Keystore and disk work on the main thread in the operations the tab drives

**File:**
- `shell/VaultScreenOps.kt:62`, `:94-95`, `:104`, `:109`, `:125`, `:129`
- `shell/VaultTab.kt:461` and `:758`
- `vault/VaultTabKey.kt:28-29` and `:119-124`

**Issue:**
- **`operate`** calls `VaultStore.operationCipher` on the main thread. That covers a prefs read, a `File.exists`, and `VaultKeyWrap.unwrapOperation`: a keystore2 `getKey` plus a `Cipher.init`, which are binder calls into the TEE.
- **`moveLegacy`** runs all of this on the main thread:
  - `PhoneVault.entries()`, which reads and parses every prefs value, before and after the move;
  - `decryptOperation`, a keystore call, for each entry;
  - `getApplicationInfo` for each app;
  - after an invalidated key, `VaultStore.markLegacyLost`, which ends in a synchronous `commit()` to disk.
- **`proved()`.** `FingerprintUnlock` and `FingerprintSwitch` call `VaultTabKey.proved()` on the main thread. That is a keystore `doFinal`, which contradicts VaultTabKey's own contract (:28-29): "Every call that reaches the Keystore runs on this object's one thread".

**Failure scenario:** Each Show, Edit, Delete, Save, Load groups or Move press blocks the UI thread for these keystore round trips. They take tens to hundreds of milliseconds on TEE or StrongBox phones, and longer while keystore2 is serving the agent's fill. The result is jank, StrictMode disk-write violations, and an ANR risk on a slow TEE. The code moved unchanged from 4ct's VaultActivity, but it is now on the control panel's main surface.

**Fix:**
- Resolve the KeyStep on the vault executor and post it back, for example a `VaultStore.prepare(context, write) { step -> ... }` that runs `operationCipher` inside `executor.execute`. Then prompt on main.
- Load the legacy list and the app labels with `withContext(Dispatchers.IO)` before the first prompt.
- Move `markLegacyLost` onto the vault executor.
- In the tab, run `withContext(VaultTabKey.thread) { VaultTabKey.proved(cipher) }`.

### Info

#### A-IN-01: `operate` neither refuses while busy nor re-checks `closed` after the prompt

**File:** `shell/VaultScreenOps.kt:58-80`

**Issue:**
- **No busy guard.** A second `operate` while one is in flight replaces `cancel` at :69. From then on `close()` can cancel only the newest prompt: the first stays up after the tab locks, and if the owner then authenticates, its operation runs. The callers gate on `ops.busy`, but that takes effect only on the next frame.
- **No `closed` check after the prompt.** The callback at :71-79 calls `VaultStore.run` without checking `closed`. A success already queued on the main executor when `close()` ran still writes after the lock, for example on a screen-off at the moment of the touch. VaultCards re-checks `ops.closed` for Show and Edit, but Delete, Save, Import and the move's write do not.

**Fix:**
- At the top: `if (closed || busy) return done(null, "...")`. `moveLegacy.write()` already clears `busy` first.
- In the callback, before `VaultStore.run`: `if (closed) return@authenticateVault finish(null, "The screen closed, so nothing was $verb.")`.

#### A-IN-02: The tab-key prompts and the vault's operation prompts share neither busy nor PromptGap

**File:**
- `shell/VaultTab.kt:409-413`, `:752`, `:796`
- `shell/VaultScreenOps.kt:35`

**Issue:**
- `FingerprintSwitch` stays enabled while `ops.busy` (:796).
- `TabPrompt.closedAt` records tab-key prompts only. So turning the switch on right after a Show or Save prompt succeeds opens a second BiometricPrompt with no gap: `awaitPromptGap(since = closedAt)` returns at once. PromptGap exists for exactly that case.
- An operation prompt can also start while the switch is still creating its key.
- On phones that fail a prompt opened while another is closing, turning the switch on fails ("Fingerprint unlock was not turned on"), and the new key is deleted.

**Fix:**
- Disable the switch while `ops.busy`.
- Mark `ops` busy, or a shared flag, during `turnOn`.
- Keep one shared "last prompt closed" time that both VaultScreenOps and `tabKeyPrompt` update.

#### A-IN-03: The tab's own prompts trip the agent's pause latch, and VaultSurface's KDoc says the opposite

**File:**
- `PhoneAccessibilityService.kt:600`
- `shell/VaultSurface.kt:8-13`

**Issue:**
- The systemui exemption is `vault.busy && (... VaultSurface.visible && app == "com.android.systemui")`. `vault.busy` is `VaultController.pending != null`, which is set only during an agent fill.
- A touch on any of the tab's own prompts therefore reaches `PhoneEventWiring.onAccessibilityEvent`. That covers the fingerprint unlock that now opens by itself on every return, the switch, and Show, Save and Delete. The handler cancels gestures in flight and trips the pause latch, and the agent stays paused until the owner resumes it.
- VaultSurface's KDoc says that while it is visible the service "lets a touch on the biometric prompt through".
- The old settings screen had the same gap. The auto-prompt makes it routine.

**Fix:** Correct the KDoc, or also exempt a systemui touch while `VaultSurface.visible && ConsentActivity.showing`. In that state the owner is on FSB's own screen and the agent is already refused.

#### A-IN-04: The fingerprint auto-prompt has no guard against a departure it causes, and can be skipped

**File:** `shell/VaultTab.kt:448-452` and `:480-489`

**Issue:**
- **A possible loop.** Every `lockNow()` moves the generation, and the auto-open fires on any ON_RESUME where `generation != settled`. RESEARCH A7 (DEVICE-GAP check 4) is still unverified. If a prompt ever stops ConsentActivity:
  1. the stop moves the generation;
  2. the success is refused as stale;
  3. the return opens the prompt again.

  "Use PIN" re-prompts in the same way, so the owner never reaches the PIN boxes.
- **A missed prompt.** Suppose the owner leaves and comes back while a cancelled prompt's callback is still pending (`prompting == true`). Then `open()` returns early, and no prompt opens by itself for that lock.

**Fix:**
- For the loop, either:
  - when a stop happens while a tab prompt is showing, settle the generation that stop creates; or
  - cap the automatic opens, for example once per 10 s.
- For the missed prompt: in `open()`'s `finally`, if `VaultLock.generation != TabPrompt.settled` and the lifecycle is at least RESUMED, open again.

#### A-IN-05: A released cipher that fails the proof does nothing and says nothing

**File:** `shell/VaultTab.kt:460-463`

**Issue:** When `Authorized` comes back but `VaultTabKey.proved()` is false, for example because the keystore refused the auth token, the tab stays Locked with no message. The owner touched the sensor and nothing visibly happened.

**Fix:** Say `VaultCopy.BIOMETRIC_NOT_NOW` when `proved` is false. Keep silence only for a stale generation.

#### A-IN-06: Keystore operations begun and abandoned

**File:**
- `vault/VaultTabKey.kt:100-116`
- `shell/VaultTab.kt:517` and `:526`
- `vault/VaultKeyWrap.kt:59`, reached from `shell/VaultTab.kt:114`

**Issue:**
- `VaultTabKey.invalidated()` begins an ENCRYPT operation only to see whether `init` throws, and never finishes or aborts it.
- `tabKeyPrompt` then begins a second operation through `cipher()`. The Stale return at :526 drops that one too.
- `loadVaultStatus` does the same to the vault key through `VaultKeyWrap.invalidated()` on every reload and every lock change.

Each operation stays open in keystore2 until its Cipher is garbage-collected. That is harmless at this rate, but it wastes operation slots on TEEs with small limits.

**Fix:** Drop the `invalidated()` probe in `tabKeyPrompt`. `cipher()` already returns null for both a missing key and an invalidated one, which gives the same `Changed` outcome. Keep `invalidated()` only where no cipher is needed.

#### A-IN-07: The picker hold outlives a departure from the picker

**File:** `vault/VaultLock.kt:273-290` (`LockSession.leave` and `cameBack`)

**Issue:**
- Once a hold is consumed, nothing notices the owner leaving the picker for another app.
- The tab stays Unlocked in memory. A return to FSB within HOLD_MS (5 min), from any entry point, shows it Unlocked with no PIN.
- That window is bounded by HOLD_MS and by any screen-off, so the unlock is not lasting, and T-cvu-05 accepts it. It is noted because the service already sees every window change and could end the hold.

**Fix:** While `pickerOpen` holds, have the service call a new `VaultLock.leftPicker()` when the foreground package becomes anything other than FSB or the documents package that came up after the hold. Record that package from the first window change after the hold.

#### A-IN-08: The status line outlives the state it describes

**File:** `shell/VaultTab.kt:183-185` and `:201`

**Issue:** A PIN or fingerprint unlock says "Vault unlocked". That line stays under the status card after a leave or a screen-off locks the tab, so the owner comes back to a Locked pill above "Vault unlocked".

**Fix:**
- Store the message with the generation it was said in, and show it only while `VaultLock.generation` still matches.
- Lock Vault says `VAULT_LOCKED` after `lock()` has moved the generation, so its message still shows.

#### A-IN-09: Pasting into a part-filled row submits a wrong PIN

**File:**
- `shell/PinBoxes.kt:53-54` (KDoc) and `:76-79`
- `shell/VaultTab.kt:358`

**Issue:**
- The KDoc says a pasted PIN "replaces the row from the first box".
- The filter actually appends the paste to the digits already there, then cuts to six.
- Pasting 654321 into a Locked row holding "12" gives "126543", which fires `onFull` and spends a counted try.

**Fix:** When a change inserts more than one character, keep only the inserted digits, for example `raw.removePrefix(value)` when `raw` starts with `value`. Otherwise, correct the KDoc.

#### A-IN-10: The reset counts come from the plaintext index only

**File:** `shell/VaultTab.kt:108-113`, `:370`, `:637`

**Issue:**
- `total` is `max(index.total, entries.size)`.
- The index can be missing or stale while the file exists. For example, an index commit fails after a write, and VaultSequence rebuilds it only on the next operation.
- In that case the Forgot PIN and Delete vault confirms understate how many entries are deleted, down to "Entries that will be deleted from this phone: 0".

**Fix:** When the index is `VaultIndex.EMPTY` but `VaultFile.NAME` exists, show the count as unknown, for example "all saved entries", rather than 0.

## Checked and found sound (no finding)

- **PBKDF2.**
  - The salt is 16 bytes from SecureRandom, and the output is 256 bits.
  - The iterations are calibrated from a 20,000-iteration sample to 250 ms, clamped to 100,000..2,000,000.
  - The derivation runs on `fsb-vault-lock`, never on main.
- **Comparison and zeroing.**
  - The hash comparison is `MessageDigest.isEqual` (constant time).
  - Every CharArray handed in, every derived array and every salt copy is zeroed in `finally`.
  - `PBEKeySpec.clearPassword()` runs.
- **The throttle.**
  - The schedule is 5 free tries, then 30 s doubling to 15 min.
  - Each try is committed with `commit()` before the derivation runs.
  - A throwing derivation restores the count, and a `Wait` derives nothing.
  - The counts persist across process death and reboot. The wall-clock caveat is A-WR-01.
- **The 6-digit rule.**
  - `set`, `verify` and `change` refuse any other length, and non-ASCII digits, as BadLength, uncounted and underived.
  - Setup offers no length choice, and every `PinBoxes(` call passes `VaultLock.LENGTH`.
- **The tab key.**
  - The PIN never derives or protects a key.
  - The tab key is AES-GCM-256, encrypt only, `setUserAuthenticationRequired(true)`, `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG)` and `setInvalidatedByBiometricEnrollment(true)`. The prompt allows BIOMETRIC_STRONG only.
  - A new enrollment, or the removal of every fingerprint, leads to Changed: the setting goes off, the key is deleted, and the owner's copy shows.
  - Turning the switch on stores the setting only after `proved()` succeeds, the generation is unchanged and the state is still Unlocked.
- **Generation races.**
  - `unlockByBiometric` and `unlock` re-check the generation and the Locked state.
  - A lock, a leave or a screen-off always moves the generation.
  - A cancel, a failure or a lock during the switch's enable deletes the new key.
- **The picker hold.**
  - A hold is taken only while Unlocked and only with the screen-off receiver registered.
  - It is consumed by one stop within 10 s, and it expires 5 min after the departure.
  - A screen-off, Lock Vault or forget clears it, and a clock read earlier than the departure locks.
- **The screen-off receiver.**
  - It is registered on the application context, at most once, only while Unlocked.
  - It is unregistered on every other state, inside `runCatching`. Nothing leaks.
- **The capture block and the surface count.**
  - FLAG_SECURE is added in a `DisposableEffect(activity)` and cleared on dispose.
  - A configuration change disposes the old composition and adds the flag to the new window in its first composition.
  - Dialogs inherit the flag, and nothing names `SecureOff`.
  - The VaultSurface count is paired through the `counted` flag, so it cannot go negative or stay high.
  - VaultActivity's `finish()` in `onCreate` happens before `onStart`, so it never enters.
- **The service.** `vaultSurfaceProtected()` reads `VaultSurface.visible`, which feeds `deviceUiVisible()` and `privateSurfaceVisible`, so the bridge answers `confirmation_pending` while the tab shows and while a vault picker is open.
- **The prompt chain.**
  - `closed` is checked at the top of `operate`, in `moveLegacy`'s `next`, and in `afterPromptCloses`.
  - PromptGap gates each prompt that follows a success.
  - Locking closes the old `VaultScreenOps` and cancels its prompt.
- **Resets.**
  - Forgot PIN and Delete vault delete the file and its temp file; the wrapped key, the index, the denied groups, the switches and the backup record; the legacy entries and `LEGACY_LOST`; then the lock prefs, BIOMETRIC included, and the tab key.
  - Start a new vault turns the setting off and deletes the tab key, and keeps the PIN.
  - Both confirms count `total + legacy`, the Recycle Bin included.
  - The order is pinned by `VaultRecovery.reset`.
- **VaultActivity.** It keeps only AUTH_ID, and finishes before `setContent` when AUTH_ID is absent. It is not exported.
- **Secrets.**
  - Nothing secret reaches Log, AuditLog, a snapshot, the index or `rememberSaveable`. PIN boxes expose bullets to accessibility.
  - `KeyPrompt.Authorized.toString()` names no value.
  - PIN Strings in plain `remember` are a recorded residual.
- **Backup.** `fsb-phone-vault-lock.xml` is excluded in `backup_rules.xml` and in both sections of `data_extraction_rules.xml`, which BackupRulesTest pins.
- **The icon.** `ic_vault.xml`'s path is byte-identical to the vendored SVG, whose SHA-256 is `cb94e16c...1188`, with viewport 576 by 512.
- **Project rules.** No emoji, no forbidden foreground-type word, no all-packages permission, `OverlayBadge.kt` untouched, and no trailer in `git log 27f507e..HEAD`.

---

_Reviewed: 2026-12-16T19:58:30Z_
_Reviewer: Claude (gsd-code-reviewer), slice A_
_Depth: deep_

## Fixes

Applied on 2026-12-16 on branch `quick-261216-cvu`, in the worktree `/private/tmp/fsb-261216-cvu`, after `6424c86`. Every commit is `fix(quick-261216-cvu): ...` with no trailer. Slice C's files were not touched. `lockNow` in `VaultLock.kt` is unchanged.

| Finding | Result | Commits |
|---------|--------|---------|
| A-CR-01 | Fixed | `ac6d56b`, `12fea37`, `1f9d604` |
| A-WR-01 | Fixed | `cae3465` |
| A-WR-02 | Fixed | `bde42ec` |
| A-WR-03 | Fixed | `71e554d` |
| A-IN-01 | Fixed (with B-IN-08) | `a494eea` |
| A-IN-02 | Fixed | `b3cd351` |
| A-IN-03 | Fixed with the exemption | `27a188b` |
| A-IN-04 | Fixed | `205fb3b` |
| A-IN-05 | Fixed | `a934eea` |
| A-IN-06 | Fixed for the tab key; the vault key's probe stays | `4cfe522` |
| A-IN-07 | Skipped | none |
| A-IN-08 | Fixed | `91ac496` |
| A-IN-09 | Fixed | `a91fcbe` |
| A-IN-10 | Fixed | `b3decf2` |

### A-CR-01 (fixed)

**`ac6d56b`.** The vault key's probe and the status loader.
- `VaultKeyWrap.invalidated()` wraps `getKey`. It treats `UnrecoverableKeyException` as invalidated and any other failure as not invalidated, so it never throws. `VaultScreenOps.operate` reads `UnrecoverableKeyException` the same way.
- The tab now loads through `StatusReaders` and a total `loadVaultStatus(readers, last)`. A reader that throws keeps the last status's value. With no last status it uses a default that keeps Forgot PIN and Delete vault on screen. The tab then shows `VaultCopy.STATUS_UNREADABLE`.
- `produceState` also catches anything around the loader and keeps the last status. `CancellationException` is rethrown.
- `VaultStatusTest` drives the loader through throwing readers and pins the try around `getKey`.

**`12fea37`.** Rewords a KDoc so `VaultKeyWrap.kt` no longer names the tab key, which the key-separation check requires.

**`1f9d604`.** Moves `VaultIndexTest`'s owner-entries pin onto the status readers.

`ac6d56b` broke both of those checks. `VaultTabKeyTest` failed from `ac6d56b` until `12fea37`, and the `VaultIndexTest` pin failed from `ac6d56b` until `1f9d604`. The intermediate commits are therefore not all green; the head is.

### A-WR-01 (fixed, `cae3465`)

- **The clock.** The wait is now timed in `SystemClock.elapsedRealtime()` together with `Settings.Global.BOOT_COUNT`, as `waitFrom` and `waitBoot`. Each is committed before the derivation.
- **The wait.** Within one boot it is `(from + delay - now).coerceIn(0, delay)`.
- **When the wait restarts.** The full current wait restarts from the first look after a reboot. It also restarts on any other mark it cannot trust: a missing mark, an unknown boot, a clock that reads earlier than the mark, or a `lockedUntil` left by an earlier build. The restart is committed.
- **The legacy key.** The old `lockedUntil` is never read, and it is removed on the next throttle write.
- **Tests.** VaultLock.kt is source-checked to read no wall clock. Tests with injected clocks cover a clock set forward, a reboot, and an earlier build's mark.

### A-WR-02 (fixed, `bde42ec`)

- **Seams.** VaultLock has a main-thread poster, register and unregister calls, and a `resetForTest()`, all of which tests can set.
- **The lock guards.** These tests now run the posted results inline:
  - a right PIN that arrives after a screen-off or a leave does not unlock;
  - a set-up that finishes after a leave stores the PIN and ends Locked.
- **The receiver.** It is registered exactly while Unlocked. A hold is refused without it, so the next departure locks.
- **Clean-up.** Every test resets the singleton in `@Before` and `@After`.

### A-WR-03 (fixed, `71e554d`)

- **`operate`.** `VaultStore.operationCipher` runs on a single `fsb-vault-screen` thread. The prompt opens back on main, and only while the screen is still open.
- **The move.** These all run on that thread: the earlier vault's reads (`PhoneVault`, `entries()`, `decryptOperation`, `use`), `markLegacyLost`, the app labels, and the count of entries left.
- **`VaultTabKey.proved()`.** It runs in `withContext(VaultTabKey.thread)` for both the unlock and the switch.
- **Pins.** Source pins in VaultSafetyTest and VaultTabSourceTest.

### A-IN-01 (fixed, `a494eea`)

- `operate` and `moveLegacy` refuse while `busy`, before they touch `busy` or the cancel signal.
- A success that lands after `close()` reads and writes nothing. This covers `operate`'s callback before `VaultStore.run`, and the move's callback before it decrypts.
- The card handlers read `ops.busy` and `cooling` when tapped, not the value captured at composition.

### A-IN-02 (fixed, `b3cd351`)

- **One prompt clock.** `VaultScreenOps.promptClosedAt` is the time for every tab prompt: the operations', the move's, and the tab key's. It replaces `TabPrompt.closedAt`.
- **The gap.** Each operation and move prompt waits for PromptGap after that time.
- **The switch.** It is disabled while `ops.busy`. Its prompt holds the operations' busy through `ops.claim()` and `release()`.

### A-IN-03 (fixed with the exemption, `27a188b`)

- **The rule.** `VaultSurface.prompting` counts the tab's own open prompts: the unlock, the switch, Show, Save, Delete, Load groups, Import, Export and the move.
- **The service.** The service lets a touch on `com.android.systemui` through only when `VaultSurface.prompting && VaultSurface.visible`. That is as narrow as the agent fill's exemption: systemui only, over a visible vault screen that already refuses the agent, and only while a prompt the vault asked for is open.
- **The count.** Each prompt's end is idempotent. The last vault screen leaving resets the count, so a callback that never came cannot keep the exemption alive.
- **The KDoc.** VaultSurface's KDoc now says what the service does.

### A-IN-04 (fixed, `205fb3b`)

- **The loop.** A prompt that showed while the generation moved now settles the new generation. A stop the prompt itself causes (RESEARCH A7) therefore cannot reopen it in a loop, and "Use PIN" reaches the PIN boxes.
- **What does not settle.** A Stale, which never showed a prompt, settles nothing.
- **The missed prompt.** When a return skipped its prompt because one was still in flight, that prompt opens once the earlier one ends, provided the tab is still Locked and RESUMED.

### A-IN-05 (fixed, `a934eea`)

An Authorized whose proof fails says `BIOMETRIC_NOT_NOW`. Only a success for a lock that has passed is silent.

### A-IN-06 (fixed for the tab key, `4cfe522`)

- `tabKeyPrompt` no longer calls the `invalidated()` probe. `cipher()` already returns null for a missing or invalidated key.
- `VaultTabKey.invalidated()` had no other caller, so it was removed. This departs from the plan's public-name list.
- `VaultKeyWrap.invalidated()` stays for the status loader. That probe needs no cipher, and kotpass and the JCA give no way to abort an operation. The review calls it harmless at that rate.

### A-IN-07 (skipped)

The fix would need the service to end the picker hold on a window change it reads as a departure. These would read as departures:
- the IME;
- systemui;
- the documents UI's own helper windows;
- a permission dialog over the picker.

Each would lock the tab and drop an open import, which is a behaviour change in slice C's flow. Telling a real departure apart needs a device. T-cvu-05 accepts the hold as bounded by `HOLD_MS` and by any screen-off.

### A-IN-08 (fixed, `91ac496`)

- **The rule.** Each line under the status card carries the lock generation it was said in, and shows only while that generation holds.
- **Lock Vault.** It still says Vault locked, because it speaks after `lock()` moves the generation.
- **A leave while already Locked.** That changes no state, so an ON_START observer drops the stale line on return.

### A-IN-09 (fixed, `a91fcbe`)

- `pinInput(value, raw, length)` keeps only what a multi-character insert at the end added. Pasting 654321 into "12" now gives 654321, not 126543.
- Typing, deleting and a paste over a selection behave as before.
- Covered by `PinInputTest`.

### A-IN-10 (fixed, `b3decf2`)

- **The flag.** `VaultStatus.countUnknown` is true when the index was never written (no digest) and the vault file exists, through a new `hasFile` reader. It is also true when the index could not be read and there is no last status.
- **The confirms.** Forgot PIN's and Delete vault's confirms then say "Entries that will be deleted from this phone: all saved entries."
- **Not covered.** An index that is stale but present is not detected, because that would mean hashing the file on every load.

### Final test run

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL in 34 s, with the forbidden scan clean (12 needles).
- **Unit tests.** 882 tests in 91 classes: 0 failures, 0 errors, 1 skipped. The baseline before these fixes was 849 tests, 0 failures, 1 skipped.
- **APK.** `app-debug.apk` was built.

Nothing was run on a phone, and adb was not used.
