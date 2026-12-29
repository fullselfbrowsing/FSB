---
phase: 261216-pn6-fill-like-fsb-fingerprint-only-at-the-va
slice: A (vault key, one-time update, storage)
reviewed: 2026-12-16T00:00:00Z
depth: deep
diff_base: e65dc51
files_reviewed: 14
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRewrap.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRecovery.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/PhoneVault.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultTabKey.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRewrapTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRecoveryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultTabKeyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
findings:
  critical: 0
  warning: 1
  info: 7
  total: 8
status: issues_found
---

# Quick task 261216-pn6, slice A: Code Review Report

**Reviewed:** 2026-12-16
**Depth:** deep
**Files Reviewed:** 14 (call chains traced into VaultController.kt, VaultFillCheck.kt, shell/VaultScreenOps.kt, shell/VaultTab.kt and shell/VaultCopy.kt)
**Status:** issues_found

## Summary

This review covers the new unlocked-device wrap key, the version field on the stored blob, the one-time rewrap, the sweep of the old alias, the error classifier, and their tests. Every call that reaches the key was traced, from each fill, each tab operation, the update, the legacy move, the first write, Forgot PIN, Delete vault and Start a new vault.

I found no blocker. What holds, checked step by step:

- **Never an always-usable key.**
  - `KeyGenParameterSpec.Builder` appears once in the vault code (`VaultKeyWrap.kt:67`), always with `setUnlockedDeviceRequired(true)` and no auth call. The only other builder is the tab's proof key in `VaultTabKey.kt`.
  - `isDeviceSecure` is checked at the start of `unlockedKey` (`VaultKeyWrap.kt:61`), which comes before every create, wrap and v2 unwrap.
  - It is also checked by `classified` (`VaultStore.kt:155`), `updateCipher` (`VaultStore.kt:251`) and the fill pre-check (`VaultController.kt:76`).
  - The v1 path skips the check. That path runs on the biometric key, which cannot exist without a secure lock.
- **Crash safety of the rewrap.**
  - Nothing is committed before the verify, and a failed commit puts v1 back in memory (`VaultStore.kt:44-49`). An interrupted `commit()` leaves either v1 or v2 on disk, never a torn blob, so no crash point loses the vault.
  - The sweep needs `kind` to be None or Unlocked, plus no readable legacy entry. So it cannot delete `fsb.phone.vault.aes` while memory says v1 or while readable legacy entries remain.
  - Memory and disk can disagree in one narrow case: the `clearState` commit fails during a wipe the owner confirmed. The vault file is deleted before that step, so the v1 blob left behind no longer protects any data.
  - Updates, fills, sweeps and resets are serialized on `fsb-vault`. Two updates resolve to NotPending.
- **Key lifetime.** Every unwrapped copy is zeroed in `finally` on `fsb-vault`: `VaultSequence.kt:212`, `VaultRewrap.kt:114` and `VaultRewrap.kt:131`. Only `Cipher` objects and `Result` values cross to main. Nothing in the vault package logs.
- **Locked phone.**
  - A locked phone never maps to KeyLost: `UserNotAuthenticatedException` and the API 33+ code both give DeviceLocked.
  - The recovery probe calls `getKey` only, and that works while the phone is locked.
  - Fills on a locked phone are refused by `blocked()` before they reach the Keystore.
- **Version field.** The `"v":2` check accepts only an integer 2. A missing `v` means v1, and anything else is Unknown, which nothing opens or sweeps.
- **Rules.**
  - No trailers in `git log e65dc51..HEAD`.
  - No emoji, no "data"+"Sync" and no QUERY_ALL_PACKAGES in added code. The only hits are context lines and rule text in planning docs.

The one warning is the question the executor raised. An `UnrecoverableKeyException` counts as a lost version-2 key, so a Keystore failure that is not a loss can lead the owner to the "Start a new vault" offer. The info items are smaller:

- two writes that run off the vault thread;
- dead-end wording for an unknown blob version;
- a first write whose wrap is never proved;
- a commit that is restored on `false` but not on a throw;
- a security comment that is now out of date;
- Android 12-14 wording;
- test gaps.

## Warnings

### WR-01: An UnrecoverableKeyException reads as a lost version-2 key and leads to the "Start a new vault" offer

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt:191-195`: the `invalidated(prefs)` Unlocked arm, `catch (_: UnrecoverableKeyException) { true }`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:166-167`: `classified` maps it to `VaultFailure.KeyLost`.
- Consumers:
  - `VaultStore.kt:195-199` (`recoveryStep`)
  - `VaultStore.kt:311` (`keyInvalidated`, the guard inside `startNew`)
  - `shell/VaultScreenOps.kt:425-426` ("You can start a new vault on this screen.")
  - `shell/VaultTab.kt:723`, `:818` and `:1050`

**Issue:** The v2 key asks for no user authentication, so no fingerprint enrollment can invalidate it. Its one documented loss is Android 12-14 deleting the alias with the screen lock. Research line 156 records this: "the alias goes, so `getKey` returns null".

In AOSP, `AndroidKeyStoreSpi.engineGetKey` already turns `KEY_NOT_FOUND` into `null`. It throws `UnrecoverableKeyException` ("Failed to obtain information about key") for every other keystore2 failure, and for a KPIE, which needs an auth-bound key. For this alias, then, an `UnrecoverableKeyException` is never a missing key. It is a Keystore failure, which A-04 and the classifier's own KDoc ("Any other Keystore error is Unreadable, never a lost key") say must not be read as lost. The code makes no distinction.

**Failure scenario:**
1. keystore2 answers `getKeyEntry` for `fsb.phone.vault.key` with a system error, for example a busy or restarting keystore daemon, or a vendor KeyMint fault.
2. The status load hits that error: `recoveryStep` gets `invalidated` = true, so the step is `OfferNewVault`.
3. The tab shows `PANEL_TITLE_LOST` ("The vault's key is no longer on this phone"). It hides Import and Export (`canTransfer`) and hides the update card.
4. If the error is still there when the owner taps "Delete and start new", `startNew` probes again, deletes the vault file, and `retireKeys` deletes the very alias that was only temporarily unreadable. The vault could have been opened again moments later.

The same classification shows up in two milder ways:
- A tab operation answers "The vault's key is no longer on this phone ... You can start a new vault on this screen." The panel comes from a separate probe, which may answer None, so the button the sentence names is not there.
- On a phone with no vault at all, the first write's `firstWriteCipher` retry (`VaultStore.kt:137`) hitting the same error twice gives the same lost-vault sentence for a vault that never existed.

The owner's confirmation dialog and the repeat probe keep this from being a blocker. Still, it is the exact case D-04 and A-04 set out to prevent: a healthy vault offered for deletion.

**Fix:**
- For the v2 key, treat only a missing alias, or a `KeyPermanentlyInvalidatedException` from `Cipher.init`, as lost. An `UnrecoverableKeyException` from `getKey` on that alias is Unreadable.
- Keep `UnrecoverableKeyException` as lost only for the v1 biometric key, where some keystores report an enrollment invalidation that way.
- Have `startNew` probe once more after a short delay before deleting anything.

```kotlin
// VaultKeyWrap.invalidated(prefs)
WrapKind.Unlocked -> try {
    keystore().getKey(UNLOCKED_ALIAS, null) == null   // KEY_NOT_FOUND only; AndroidKeyStoreSpi returns null for it
} catch (_: Exception) {
    false                                              // UnrecoverableKeyException included: a Keystore failure, not a loss
}

// VaultStore.classified: UnrecoverableKeyException is no longer KeyLost on the v2 path
} catch (_: UnrecoverableKeyException) {
    KeyStep.Blocked(VaultFailure.Unreadable)
}
```

Update the matching source pins in `VaultRewrapTest.kt:355` and `:403`, which currently fix `UnrecoverableKeyException` as KeyLost and true.

## Info

### IN-01: Two writes to vault state run on fsb-vault-screen, not on the vault thread the design relies on

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:38-43`: the KDoc says "Atomic: only the vault thread writes the vault's prefs".
- `VaultStore.kt:210-213`: `markLegacyLost`, called from `shell/VaultScreenOps.kt:275` on `fsb-vault-screen`.
- `VaultStore.kt:135-143`: the Wrap branch's `VaultKeyWrap.replaceUnlockedKey`, which deletes the Keystore alias at `VaultKeyWrap.kt:206-209`, reached from `VaultScreenOps.kt:80` on `fsb-vault-screen`.

**Issue:**
- `replaceUnlockedKey` is a destructive Keystore call. Its only guard is a `keyChoice` snapshot ("no key stored") taken on the screen thread. Meanwhile, a first write whose cipher was already built on K1 can still be queued on `fsb-vault`.
- `markLegacyLost` commits the whole in-memory prefs map from another thread, which contradicts the invariant `commitWrappedKeyIfStill` reasons from.

No realistic sequence reaches harm today. Busy-gating plus a run that starts within milliseconds closes the window, and a v2 blob that reaches disk early is still valid. The invariant is still written down as true when it is not.

**Fix:**
- Post `markLegacyLost` to `executor`.
- Build the Wrap-branch cipher on `fsb-vault`. Failing that, run `replaceUnlockedKey` as an executor task that first re-checks `!prefs.contains(VaultIndex.KEY)`.

### IN-02: A blob of an unknown version is a dead end that says the vault has no key

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:133` (Unknown gives `KeyStep.Refused`)
- `VaultKeyWrap.kt:199` (`WrapKind.Unknown -> false`, so no recovery panel)
- `shell/VaultScreenOps.kt:421` ("The vault file on this phone has no key")
- `VaultController.kt:77` (only Biometric is refused before the sheet)

**Issue:** Where a `"v"` other than 2, or a non-object, is stored:
- Every tab operation says the vault has no key.
- No recovery or update card appears; only Delete vault gets out.
- A card fill opens its sheet. After the owner approves, it fails with `vault_unreadable` (NoKey). That is the very thing A-07 meant to prevent.

A sideloaded downgrade, or a later build that writes v3, would produce this state.

**Fix:**
- In `handle()`, refuse before the sheet unless `wrapKind == WrapKind.Unlocked`, mapping None and Unknown to `vault_unreadable`.
- Give Unknown its own tab sentence, for example "This vault was saved by a newer FSB; update the app", in place of NoKey's.

### IN-03: A first write commits its wrapped key without proving it opens, and reuses an orphan alias that was never tested

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt:62`, where an existing alias is returned with no round trip, and `VaultSequence.kt:101-108`, where wrap, then `commitKeyIfAbsent` and the file write follow with no unwrap check.

**Issue:**
- The update proves its blob with `unwrapNew` (`VaultRewrap.kt:106`) before it commits. The first write does not.
- `roundTrips` runs only on a key made in that call. If the process dies between `generateKey()` and `roundTrips` (`VaultKeyWrap.kt:74-76`), the untested alias survives, and the next first write wraps under it and commits.
- If that key cannot decrypt, the new vault's first file sits under a key that cannot be unwrapped.

**Fix:** In the first-write branch, before `commitKeyIfAbsent`, unwrap the blob with `VaultKeyWrap.unwrapBlob` and compare it to `made`, zeroing the copy. Alternatively, run `roundTrips` on a reused alias whenever `create = true`.

### IN-04: The commit puts v1 back when commit() returns false, but not when it throws

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:44-49`

**Issue:** The KDoc's argument is that `commit()` changes memory before it writes the disk. A `RuntimeException` thrown from inside `commit()` after `commitToMemory` leaves memory on v2. `SharedPreferencesImpl.writeToFile` catches only `IOException` and `XmlPullParserException`. `VaultRewrap.run` maps the throw to Failed, but memory still reads v2 over a v1 file, and a sweep later in the same process would delete `fsb.phone.vault.aes`. The odds are very low, and the fix is one line.

**Fix:**
```kotlin
val ok = try { prefs.edit().putString(VaultIndex.KEY, blob).commit() } catch (e: Exception) { false }
if (ok) return true
runCatching { prefs.edit().putString(VaultIndex.KEY, old).commit() }
return false
```

### IN-05: The PIN's security premise is out of date now that the tab lock is the only gate in front of every value

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt:84-87`: "That is accepted only because the hash guards no data".
- `VaultTabKey.kt:24-25`: "neither the key nor the PIN ever stands between anyone and a secret".

**Issue:** After the update, Show and Export need only the tab's PIN or fingerprint on an unlocked phone. In practice the PIN now does stand between a person holding the unlocked phone and every password and card number. Both comments were edited in this task but still give the old reason for accepting a non-memory-hard PBKDF2. The risk is still acceptable on a different argument: reading app-private prefs needs root, and root on an unlocked phone can use `fsb.phone.vault.key` directly. That argument should be written down instead.

**Fix:** Restate both comments on the new premise. The tab lock is the UI gate to the values, its throttle is the online defence, and an offline crack of the hash needs root, which already defeats the unlocked-device key.

### IN-06: On Android 12-14 the wording misleads, and the pre-sheet check cannot see a key that will refuse

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:155` (NoScreenLock is checked before key loss)
- `VaultStore.kt:183-189` (DeviceLocked is recognised only on API 33+)
- `VaultController.kt:72-77` (the pre-sheet check reads prefs and the keyguard only)

**Issue:**
- **Screen lock removed (API 31-34).** Removing the screen lock has already deleted the v2 key. Fills still answer `vault_needs_screen_lock`, whose words promise "then try the fill again". The owner sets a lock and the fill then fails with `vault_unreadable`.
- **Class 2 face unlock (API 31-34).** After a face unlock the owner can approve a card sheet, and only then does the fill fail. On API 33-34 the answer is `vault_unavailable` ("the phone is locked"), on a phone that is unlocked. On API 31-32 it is `vault_unreadable` ("Do not retry").
- **Already documented.** DEVICE-GAP lists both platform facts, and none of these paths reaches KeyLost.

**Fix:**
- In `handle()`, when `wrapKind == Unlocked` and `!secure`, answer `vault_unreadable` if the alias is already gone (`getKey == null`).
- Consider an unwrap probe with no prompt before the card sheet, so a key that refuses is answered before the owner approves.

### IN-07: The tests pin the order well but leave the Keystore binding and some failure arms to source text

**Files:** `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRewrapTest.kt:49-113`, `:365-465` and `:467-488`

**Issue:**
- **The ports harness is real.** `FakeRewrap` drives the real `VaultRewrap.run`, and the order, the zeroing and the no-delete-on-failure cases are checked properly.
- **Some arms are untested.**
  - No case covers `storedText()` throwing, or `commitIfStill()` throwing. The latter is the IN-04 path.
  - `classified`, the `operationCipher` routing, `invalidated(prefs)` and the `rewrapPorts` binding are checked only as source strings. That matches what JUnit can run, but a refactor that keeps the strings and changes the behaviour still passes.
- **One test name overstates.** `theOldKeyIsSweptAfterEveryResetAndANewVaultNeverReusesTheUnlockedKey` checks only the success path. `resetVault` keeps the unlocked key when the wipe fails (`VaultStore.kt:347-350`), and the next first write reuses it (see IN-03).

**Fix:**
- Add `FakeRewrap` toggles for `storedThrows` and `commitThrows`, asserting Failed, the stored value unchanged and the key zeroed.
- Pull the classifier into a pure `classify(e: Exception, sdk: Int): VaultFailure` so its arms run under JUnit.
- Rename the reset test, or have it assert the failure path too.

---

_Reviewed: 2026-12-16_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
