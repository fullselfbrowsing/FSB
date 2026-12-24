---
phase: quick-261216-tr0
plan: 02
slice: A (correctness of the locked-usable PIN copy)
reviewed: 2026-12-20T02:51:34Z
depth: deep
diff: f4962f4..HEAD (cada50c, 1fbae49, e93dacb), .planning excluded
files_reviewed: 17
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/DevicePinEntry.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidKeyguardUnlock.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/LockPinVaultTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/DevicePinEntryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultImportTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt
findings:
  critical: 1
  warning: 8
  info: 7
  total: 16
status: issues_found
---

# Quick task 261216-tr0, plan 2, slice A: Code Review Report (the locked-usable PIN copy)

**Reviewed:** 2026-12-20T02:51:34Z
**Depth:** deep (the hook traced from `VaultStore.run`/`runUnprompted` through `VaultSequence.run`, `VaultFile.save`, `ports.syncDevicePin`, `LockPinVault.sync`, and out to the unchanged wake path)
**Files Reviewed:** 17
**Status:** issues_found

Read-only review. No source was modified, gradle was not run, and no phone, emulator or adb was used.

## Summary

The core of the design holds up under tracing:

- `LockPinVault.sync` fails closed. A key or encode that throws removes the copy. So does a commit that answers false. It compares with `MessageDigest.isEqual`, and it zeroes its byte copy.
- `pinOf` uses a PIN only when exactly one live marked entry holds 4 to 16 ASCII digits. Binned, duplicate and invalid entries clear the copy.
- `held` changes from `opened` to `changed` only after `writeFile` returns.
- Only `VaultOps.saveDevicePin` sets `devicePinSaved`, and nothing on the agent side reaches it. The only `VaultStore.run`/`runUnprompted` callers are the tab and the read-only fill.
- The breaker reset shares one commit with the copy.
- `DeviceLocked` never clears the copy.
- The app is single-process, so the wake path and the reconcile share one `SharedPreferences` instance.

The defects are about **when** the copy is written compared with the file, and about the paths that **arm** a PIN the owner never confirmed:

1. **CR-01 (BLOCKER).** The copy is reconciled last. That happens after the file has already been renamed into place, and after the unrelated fsync'd commits that follow. Nothing invalidates the copy before the write. A process death in that window leaves the copy holding the pre-write PIN. That is either a wrong attempt on the real One UI keyguard, or an unlock after the owner deleted the entry to stop auto-unlock.
2. **WR-01.** `VaultFile.save` can throw after the rename. The hook then reconciles from the old database while the file holds the new one.
3. **WR-02, WR-03, WR-04.** An import can arm digits the owner never entered on this phone. The form takes the PIN once, hidden, with no confirmation. Re-saving the same digits that just failed resets the breaker. Each of these spends one more real attempt.
4. **WR-05.** FSB sees the phone with no secure lock (`NoScreenLock`) and still keeps the copy. That observation is the one cheap signal that the lock-screen PIN is about to change.

The breaker bounds every stale-copy path found here to one wrong attempt per owner save. None of them yields an unbounded loop toward the 13-attempt factory reset. But this is a real keyguard with an irreversible failure mode. CR-01 is the one stale path that FSB itself causes and could avoid cheaply, so it is classed as a blocker.

## Critical Issues

### CR-01: The copy is reconciled after the file is replaced and after unrelated commits, with no write-ahead invalidation, so a process death leaves a stale or revoked PIN armed

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:216-265` (also `VaultFile.kt:194-196`, `VaultStore.kt:424-437`, `VaultRecovery.kt:93-96`)

**Issue:** Inside one run, the order is:

1. `ports.writeFile` → `VaultFile.save` → `temp.renameTo(NAME)`. The file now holds the new PIN, or no PIN at all.
2. `keep(choices)`, which is a prefs commit for imports.
3. `commitIndex`, a prefs commit with fsync. Its payload is the whole index JSON.
4. `removeLegacy`, which may be many commits.
5. `return`, then `finally`, then `sync(ports, held, ownerSaved)`. This step loads the Keystore key, decrypts and encrypts, and does one more fsync'd commit.

Before step 1, nothing touches the copy. Any process death between step 1 and the sync's commit leaves the vault file and the copy disagreeing. Plausible causes:

- an uncaught exception on any other thread of this prototype (the main thread, the accessibility service);
- `adb install -r` of the next debug build while a vault run is in flight;
- the battery dying or a power loss;
- the low-memory killer.

The window is one or two fsync'd commits plus Keystore work, on the order of 10 to 100 ms. It grows with an import or a legacy move. The `finally` block does not cover it, because a process death skips `finally`.

**Concrete failure scenarios:**

- *Owner changes the PIN.* The phone's PIN was changed to P2, so the copy still holds the old P1. The owner saves P2 in the Vault tab. The file is renamed with P2, and the process dies before the sync commits. On restart the copy is P1 and the breaker is untripped. The next protected-session wake types P1 on One UI's bouncer, which is one real failed attempt. The copy is repaired only at the next vault open, which cannot happen while the phone is locked.
- *Owner deletes the entry to stop auto-unlock.* `DEVICE_PIN_DELETE_BODY` promises: "FSB stops unlocking the phone for the agent until you add it again." The file is rewritten without the entry, and the process dies before the sync. The copy still holds the correct PIN, so the next wake **unlocks the phone** against the owner's explicit revocation.
- *Delete vault and Forgot PIN* have the same ordering. `VaultRecovery.reset` runs `deleteFile()` first and `clearState()` second, and the copy is removed only in `clearState`. A death between the two keeps the copy armed after the owner deleted the vault.

**Fix:** Invalidate the copy before the file can change, and write it as soon as the file has changed. Each step is its own commit, so the copy is always either equal to the file or absent:

```kotlin
// VaultPorts (VaultSequence.kt): pure name, never "lockpin"
/** Before a write that changes the Lock screen PIN entry: drop the locked-usable copy. Never throws. */
fun dropDevicePinBefore(opened: KeePassDatabase, changed: KeePassDatabase)

// VaultSequence.run, in the `changed != null` branch:
quietly { ports.dropDevicePinBefore(opened, changed) }      // swallow like sync()
val written = try { ports.writeFile(changed, unlocked, copies) } catch (...) { ... }
held = changed
ownerSaved = answer.devicePinSaved
sync(ports, changed, ownerSaved); synced = true                // BEFORE keep / commitIndex / removeLegacy
...
} finally {
    if (!synced) held?.let { sync(ports, it, ownerSaved) }     // read runs and failed writes, as today
    key?.fill(0); copies.close()
}

// VaultStore.ports
override fun dropDevicePinBefore(opened: KeePassDatabase, changed: KeePassDatabase) {
    val a = runCatching { DevicePinEntry.pinFor(BuildConfig.DEBUG, VaultFile.views(opened)) }.getOrNull()
    val b = runCatching { DevicePinEntry.pinFor(BuildConfig.DEBUG, VaultFile.views(changed)) }.getOrNull()
    try { if (a == null || b == null || !a.contentEquals(b)) LockPinVault.clear(context) }
    finally { a?.fill('\u0000'); b?.fill('\u0000') }
}
```

For `VaultRecovery.reset` and `startNew`, remove `LockPinVault.LOCKPIN` in its own commit **before** `deleteFile()`, and keep it in `clearState` as well. Update the source pins to match:

- `LockPinVaultTest.theCopyHasOneWriterReachedOnlyFromTheRunsReconcile` counts exactly one `LockPinVault.clear(` code line and pins the exact `finally` lines. Both need updating.
- Add a VaultSequenceTest in which `writeFile` replaces the file and then the test aborts before the `finally`. One way is to simulate it with a port that records the order of `dropDevicePinBefore`, `writeFile` and `syncDevicePin`. It should assert the order drop, then write, then sync.

## Warnings

### WR-01: `VaultFile.save` can throw after the rename, so the hook reconciles from the old database while the file holds the new one

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:194-196`, consumed at `VaultSequence.kt:217-233`

**Issue:** The `VaultPorts.writeFile` contract (VaultSequence.kt:33-37) says it throws only when the old file stays, and plan 2's hook depends on that: on a throw, `held` stays `opened`. But `save` runs `placed = true; return digest(written)` **after** `renameTo` succeeded. `digest` calls `MessageDigest.getInstance` and 32 `"%02x".format` allocations. That runs right after `encode`, `readBytes` and `verify` have filled the heap, so an `OutOfMemoryError` there is possible. `VaultSequence.run` catches `OutOfMemoryError` and `StackOverflowError` from `writeFile` and returns `Failed(OpError)`.

The result:

- the file holds `changed`, but the copy is reconciled from `opened`. That is the old PIN after a change, or a deleted PIN that is still armed;
- `ownerSaved` is dropped;
- the tab tells the owner the save failed.

This contradicts SUMMARY-2's claim that "held is the opened database until a write returns, then the written one" in the way that matters, because the write did happen.

**Fix:** Compute everything that can throw before the rename:

```kotlin
val written = temp.readBytes()
verify(written, key, copies, db)
val sum = digest(written)
if (!temp.renameTo(File(dir, NAME))) throw IOException("the vault file could not be renamed into place")
placed = true
return sum
```

With CR-01's write-ahead drop in place, a throw after the rename can then only leave no copy, never a wrong one.

### WR-02: An import, or a desktop-edited entry, arms digits the owner never entered on this phone, with the breaker left as it was

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:122-131`; the path is `VaultStore.merge`/`replace` → `VaultSequence.run` → `syncDevicePin`

**Issue:** `sync` writes any changed valid PIN (`if (!same) edit.putString(...)`) whatever `ownerSaved` says. With the breaker untripped (the normal state), each of these silently re-arms auto-unlock with a PIN that was never typed or confirmed on this phone:

- an Import with Replace of another phone's export;
- a Merge in which the incoming copy of the same-UUID entry is newer (`ImportMerge.mergeEntry`, VaultImport.kt:1631-1643), for example after a desktop KeePassXC edit;
- the owner deleting one of two marked entries.

Settings still reads "Saved" with no warning line. The next wake spends a real attempt. P-12 and DEVICE-GAP check 9 accept this as "a stale copy handled as in check 6". But it is exactly the "guessed copy" class, and FSB can detect it at no cost: `same == false && !ownerSaved`.

**Fix:** This keeps R2's letter, since the copy is still updated from the file. A copy whose digits were changed by anything but the owner's own tab save is kept but not armed:

```kotlin
if (!same) edit.putString(LOCKPIN, encode(secret, plain))
if (!same && !ownerSaved && hadCopy) edit.putBoolean(TRIPPED, true)   // armed only by the owner's save
if (reset) edit.remove(TRIPPED)
```

The wake gate in `session/` already reads `TRIPPED`, so it stays byte-identical. Give Settings its own line for this state ("Changed by an import. Check it, then save it in the Vault tab."). Decide with the owner whether a first copy from an import, with `hadCopy == false`, should also wait for a tab save. P-11's migration already expects one.

### WR-03: The Lock screen PIN form takes the PIN once, masked, with no confirmation, and its save resets the breaker

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt:263-286`; `VaultTab.kt:1235-1240`

**Issue:** `DevicePinForm` has one `SecretField`, hidden by default, and Save sends it straight to `saveDevicePin`. Because that is the owner's save, `sync` arms the copy and **removes `TRIPPED`** in the same commit.

A typo is not noticed until a wake types it on the real bouncer. That costs one real attempt and trips the breaker. The owner's fix is another single-entry save, which resets the breaker again, so each typo costs one more attempt. The owner can check with Show only after the copy is already armed. Every OS PIN-setting flow asks for the PIN twice for this reason, and here a wrong value has an irreversible cost.

**Fix:** Add a second `SecretField` ("Enter it again") and refuse the save unless both values are equal. Keep the existing `devicePinForm` rule on the first field. Zero both values in `onDispose` and after the save, as the form already does for one.

### WR-04: Re-saving the digits that just failed resets the breaker, which buys another wrong attempt with no new information

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:122-128`; asserted as intended by `LockPinVaultTest.kt:163-169`

**Issue:** `reset = ownerSaved && contains(TRIPPED)` applies even when `same` is true. The breaker trips only after the copy's digits were submitted and the phone did not unlock. If the owner re-saves those same digits, auto-unlock comes back on, and the next wake types the identical value. The owner may have been prompted by "Turned off after a failed unlock... save it in the Vault tab", may believe the PIN is right, or may be repeating a typo through WR-03's single field. `LOCK_PIN_DISABLED` asks the owner to check, but nothing in code stops this. One legitimate reason to re-save the same digits is a bouncer quirk (a swallowed digit) that tripped on a correct PIN. That case deserves an explicit owner acknowledgement rather than a silent reset.

**Fix:** In `sync`, when `same && ownerSaved && TRIPPED`, return a distinct result and keep `TRIPPED`, rather than resetting. The tab then asks: "This is the PIN that failed last time. Save it anyway?" Only that confirmed save passes a new `ownerConfirmedSame` flag through `OpResult`. Update `LockPinVaultTest.onlyTheOwnersSaveWithAValidPinResetsTheBreaker` to match.

### WR-05: FSB sees the phone with no secure lock and still keeps the copy, which leaves the Android 15+ "lock removed, then re-added" stale path open

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:99` (`lostKeyForgetsCopy`), `:232` (`classified`), `VaultFillCheck.kt:142` (`vault_needs_screen_lock`)

**Issue:** When the owner removes the screen lock, `KeyguardManager.isDeviceSecure` is false. On Android 15 and later the vault key survives, so every vault key step answers `Blocked(NoScreenLock)` and every v1 probe answers `vault_needs_screen_lock`. Neither clears the copy, because only `KeyLost` and `vault_key_invalidated` do. When the owner sets a lock again with a different PIN, the copy is stale. DEVICE-GAP check 11 accepts this as one failed attempt.

A phone with no secure lock has no lock-screen PIN, so the copy cannot be right by then. And `isDeviceSecure == false` can never be a locked phone. `secure()` throws instead of answering false on a binder failure, and `runUnprompted` maps that throw to `OpError`. Clearing on this observation is therefore always safe. It is not complete, because FSB may never open the vault while the lock is off. But it is free, and it closes the common case where a fill or a tab visit happens in between.

**Fix:**

```kotlin
internal fun lostKeyForgetsCopy(step: KeyStep): Boolean = step is KeyStep.Blocked &&
    (step.failure == VaultFailure.KeyLost || step.failure == VaultFailure.NoScreenLock)
internal fun lostFillForgetsCopy(code: String?): Boolean =
    code == "vault_key_invalidated" || code == "vault_needs_screen_lock"
```

A stronger detector is a sentinel AndroidKeyStore key, created when the copy is written, with `setUserAuthenticationRequired(true)`. Android irreversibly invalidates such a key when the secure lock screen is disabled or reset. The wake path, or the gate's `has`, can then refuse a copy whose sentinel throws `KeyPermanentlyInvalidatedException`. That catches lock removal even when FSB never observed the no-lock window. Update `LockPinVaultTest.onlyALostKeyClearsTheCopy` to match.

### WR-06: Clears are deferred and can be reordered against reconciles, which contradicts the "every write of the copy stays on that one thread, in order" claim

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:271-274` (`forgetDevicePin`), `:606-612` (`reconcileDevicePin`), `:216`, `:641`

**Issue:** There are two related problems.

1. `forgetDevicePin` always uses `executor.execute`, even when it is already running on the fsb-vault thread, as it is inside `runUnprompted`'s key step and inside `probeFill`. The clear therefore runs after **every task already queued**. In the meantime the wake path, which reads the copy directly and not through the executor, still sees the copy that the decision said to drop.
2. `reconcileDevicePin` makes its NoKey decision on the vault thread. It then posts `done` to **main**, and only from main enqueues the clear. A tab save queued in between is the owner's first write, creating the vault with the PIN, and it runs before the clear. The clear then wipes the copy the owner just saved.

Both outcomes here are fail-safe: the copy ends up absent, never wrong. But the owner then sees "Not saved" right after saving. The KDoc's "so it never overlaps a reconcile" is not true as the code is ordered, and a later edit that adds a write after a deferred clear could invert the outcome.

**Fix:**

```kotlin
private fun forgetDevicePin(context: Context) {
    val app = context.applicationContext
    if (Thread.currentThread() === vaultThread) runCatching { LockPinVault.clear(app) }
    else runCatching { executor.execute { runCatching { LockPinVault.clear(app) } } }
}
```

For `reconcileDevicePin`, decide and clear inside the executor task. Either run the key step and the NoKey check in one `executor.execute` block, or add a `runUnprompted` variant whose `onVaultThread(outcome)` hook runs before `main.post`.

### WR-07: Every run now decrypts every secret in the vault into immutable Strings, twice, to find one PIN, so zeroing the PIN copy is cosmetic

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:188`, `VaultStore.kt:739`, `DevicePinEntry.kt:64-70`

**Issue:** The stale check (`DevicePinEntry.indexListsMarked(stored, VaultFile.views(opened))`) and `syncDevicePin` (`VaultFile.views(db)`) each call `VaultModel.viewsOf`. Through `textOf`, that decrypts every protected field of every entry (all passwords and card numbers) into new `String`s. Before plan 2, Show, Export, Load groups and other runs did not all do this. Now every run does it twice, and so does the new unlock-time open on every tab unlock.

`pinOf` then copies the PIN out of `fields[PASSWORD]`, an immutable String, and `ports.syncDevicePin` zeroes that `CharArray` while the source String stays on the heap with all the other secrets. That weakens the plaintext-hygiene argument behind TR0-SECRECY and the vault's own "stays inside the vault's code" rule.

**Fix:** Add a targeted reader to `DevicePinEntry` that walks `db.content.group` with the same Recycle Bin rule as `viewsOf`. It should test `entry.customData[DEVICE_PIN]` without decrypting anything, and decrypt only the single marked entry's Password. If kotpass's `EncryptedValue` binary accessor is used, the bytes can be zeroed. `markedIds`/`indexListsMarked` need only uuids and customData. Use these readers in the stale check and in `syncDevicePin`.

### WR-08: The tests check the happy-path ordering, but not the properties the copy's safety rests on

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt:589-768`, `VaultImportTest.kt:1284`, `LockPinVaultTest.kt:256-276, 321-390`

**Issue:**

- **No ordering-under-crash property.** No test asserts that the copy is invalidated before the file changes (CR-01). `FakePorts.writeFails` always throws *before* writing, so the throw-after-rename case (WR-01) is never exercised.
- **The VaultStore glue is only source-pinned.** No behavioural test shows that `ports.syncDevicePin` passes `ownerSaved` through to `LockPinVault.sync`. None shows that `reconcileDevicePin`'s NoKey path actually clears, or that `clearState` removes the copy. The assertions are `contains`/`indexOf` checks on source text.
- **Imports never reach the copy.** `ChoicePorts.syncDevicePin` is a no-op (VaultImportTest.kt:1284). Nothing covers:
  - a Merge of the phone's own export, with the same UUID, keeping one entry and the same copy;
  - a Merge of another phone's entry giving two, so the copy is cleared;
  - a Replace changing the copy while `TRIPPED` stays set.
- **`FirstCommitFails` never runs with `ownerSaved = true`.** In that case Android's in-memory `TRIPPED` removal survives while the copy is removed. That is probably fine, but nothing pins it.
- **The breaker race is not tested.** No test covers a concurrent `tripBreaker` against an owner save (IN-06).

**Fix:** Add the CR-01 order test, a `writeFile` fake that renames and then throws (WR-01), a `ChoicePorts` that records syncs plus the three import cases above, and a `FirstCommitFails` run with `ownerSaved = true` that asserts the resulting `TRIPPED` and `LOCKPIN` state.

## Info

### IN-01: On a version-1 vault, a plan-1 Settings copy is never dropped by the unlock-time open

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:606-612`

**Issue:** `reconcileDevicePin` answers `UpdatePending` on a version-1 vault and leaves the copy alone, and fills never open a v1 vault unprompted. A copy typed into plan 1's Settings field therefore persists, with no entry behind it, until the owner runs a prompted tab operation. Settings reads "Saved" while the tab shows no Lock screen PIN, which goes against R2 ("No entry: copy cleared") and P-11's migration story.

**Fix:** Add a one-time migration marker, for example `vault.lockpin.v = 2`, written by the first plan-2 reconcile or at startup. A copy that predates it is cleared unconditionally.

### IN-02: Settings hides the tripped state once the copy is gone

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt:189-193`

**Issue:** `lockPinLine(saved = false, tripped = true)` answers only "Add your lock screen PIN in the Vault tab." After a failed unlock followed by a fail-closed removal (I-d, or a transient Keystore error), the tab still lists the entry while Settings tells the owner to add it, and does not say that auto-unlock was turned off.

**Fix:** When `tripped`, show the breaker line whatever `saved` says.

### IN-03: `resetBreaker(prefs)` is an unguarded breaker reset with no production caller and no pin against new ones

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:186`

**Issue:** The function is `internal` to the module. Any future caller in the vault package would bypass the rule that only the owner's save resets the breaker. The one-writer pins cover `putString(LOCKPIN` but not `remove(TRIPPED)`.

**Fix:** Move it to test scope, or add a source pin that main has zero `resetBreaker(` callers and exactly one `remove(TRIPPED)` code line, in `sync`.

### IN-04: An import merge, or a desktop edit, puts earlier PINs into the entry's history, which the export then carries

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt:1631-1643`

**Issue:** P-07 writes the entry with an empty history so that "no earlier PIN stays in the file". `ImportMerge.mergeEntry` pushes the older copy into history, and KeePassXC's own edits do the same. The tab's save clears it again, but only on the next owner save.

**Fix:** Drop `history` for marked entries in `mergeEntry`, or on any write in the reconcile.

### IN-05: The tab's wording does not match the copy's state

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt:113-115`, `VaultTab.kt:1172`

**Issue:** There are two mismatches.

- The section shows "Saved" for every live marked entry, including one whose value is invalid, for example an imported "12ab". Settings reads "Not saved" because the copy is cleared.
- An Add that hits `Conflict` says "This item changed since you opened it. Open it again.", which does not describe "a Lock screen PIN already exists".

**Fix:** Carry a per-id validity bit in the index next to the id, never the value, and add a dedicated `DEVICE_PIN_EXISTS` sentence for the Conflict case.

### IN-06: A breaker trip can be erased by a concurrent owner save without trace

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:124-129` and `session/AndroidKeyguardUnlock.kt:42-44`

**Issue:** `tripBreaker` runs on the service thread. A run that had already unwrapped the key can finish while the phone locks. If a wake then types the old copy, fails and trips the breaker between the owner's file write and `sync`'s commit, the `remove(TRIPPED)` in that commit erases the trip. The new copy is the owner's fresh save, so this is mostly benign. The window is tiny, and CR-01's earlier sync narrows it further.

**Fix:** Optionally record a trip counter instead of a boolean, and reset only the count that was observed before the save.

### IN-07: The PIN field silently rewrites what was typed or pasted

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt:275`

**Issue:** `typed.filter { it in '0'..'9' }.take(16)` on a masked field turns a pasted "1234 5678", or a 17-digit value, into a different PIN with no message. Combined with WR-03, the owner cannot notice the change.

**Fix:** Keep the raw input and let `devicePinForm` refuse it with `DEVICE_PIN_RULE`, or show a sentence when characters are dropped.

---

_Reviewed: 2026-12-20T02:51:34Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
