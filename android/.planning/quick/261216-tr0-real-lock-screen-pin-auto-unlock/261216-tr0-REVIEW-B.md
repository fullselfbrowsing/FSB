---
phase: 261216-tr0 (SLICE B — PIN storage/crypto, secrecy, agent-invisibility, settings)
reviewed: 2026-12-16T23:05:00Z
depth: deep
files_reviewed: 17
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidKeyguardUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidProtectedSession.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/WakeActivity.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/LockPinVaultTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/session/ProtectedSessionControllerTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneSettingsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
findings:
  blocker: 1
  critical: 1
  warning: 2
  info: 3
  total: 6
status: issues_found
---

# Phase 261216-tr0 SLICE B: Code Review Report

**Reviewed:** 2026-12-16T23:05:00Z
**Depth:** deep
**Files Reviewed:** 17
**Status:** issues_found

## Summary

This slice stores the owner's real device PIN at rest and feeds it to the system
lock-screen bouncer. I reviewed it adversarially against the five secrecy bars
(bridge envelope, logcat, session recording, audit log, usage meter), the
agent-invisibility contract, no-auth Keystore correctness, storage/backup
exclusion, settings gating, and test rigor. I traced the PIN from the Compose
input field through `LockPinVault` into `AndroidKeyguardUnlock` /
`KeyguardAutoUnlock`, and cross-checked every consumer of the `fsb-phone-vault`
prefs file and every agent-facing vault surface.

**The secrecy and invisibility work is solid and well-tested.** I could not find
any path where the plaintext PIN reaches the bridge, logcat, the recording, the
audit log, or the usage meter:

- `LockPinVault` and `AndroidKeyguardUnlock` name no logger/bridge/audit/meter
  (enforced by greps in `LockPinVaultTest` and `KeyguardUnlockTest`);
  `KeyguardAutoUnlock`'s debug dump logs node class/role/bounds only — the
  digit→position mapping and the PIN itself are never logged.
- The decrypted plaintext is zeroed: `use()` fills both the byte array and the
  derived `CharArray` in a `finally`; `store()` zeroes its byte array in a
  `finally`.
- Agent-invisibility holds by construction: the PIN lives under the dotted,
  dash-free reserved keys `vault.lockpin` / `vault.lockpin.tripped` in
  `fsb-phone-vault` prefs, which `VaultMigration.legacyKeys` (dashed-UUID only)
  never returns; the only `store.all.keys` enumeration (`PhoneVault.entries`)
  filters through it, and every agent vault tool reads the kdbx, not the prefs.
  `KeyguardUnlockTest.onlyThePinFilesNameTheLockPinVault` proves tree-wide that
  only the three PIN files name it.
- No-auth key is correct: dedicated alias `fsb.phone.lockpin.aes` (distinct from
  `VaultKeyWrap`'s `fsb.phone.vault.aes`), AES-256/GCM, `TAG_BITS=128`,
  `setUserAuthenticationRequired(false)`, and `setUnlockedDeviceRequired` is
  correctly absent; fresh random IV per encrypt (stored), AAD
  `fsb.phone.lockpin\nv1` used consistently on encrypt/decrypt and distinct from
  `WRAP_AAD` and entry AADs.
- Storage reuses the already-excluded `fsb-phone-vault.xml` (no new file);
  `backup_rules.xml` and `data_extraction_rules.xml` exclude it from both cloud
  backup and device transfer; `store()` resets the breaker.
- Settings gating is triple-locked (`BuildConfig.DEBUG` in `PhoneSettings.read`,
  in `AndroidKeyguardUnlock.enabled`, and in `KeyguardAutoUnlock.attempt`), and
  the PIN entry row carries `FLAG_SECURE` (tested in `ScreenCaptureTest`).

The one serious problem is **not** leakage — it is the **circuit breaker's
coverage**, which is the sole guard against the permanent factory-reset lockout
the code itself calls "the whole point." It only trips on two of the several ways
a wake can end, so repeated wrong auto-submissions can accumulate across wakes.
That is a data-loss (device wipe) risk and is filed as a BLOCKER. Two WARNINGs and
three INFOs follow.

## Blocker Issues

### BL-01: Circuit breaker fails to trip when a wake with a submitted-but-failed PIN ends via connection loss, interruption, stop, or manual unlock — wrong attempts accumulate toward the factory-reset lockout

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt:614-634` (trip wiring), `:403-421` (`screenOff`), `:370-421` / `:679-695` (`interrupt`/`beginEnd`), `:506-532` (`stop`), `:555-606` (`step`/`activate` manual-unlock path)

**Issue:**
The breaker exists to bound wrong attempts across wakes so the device never
reaches One UI's 13th-attempt permanent, factory-reset lock (see the comment in
`KeyguardAutoUnlock.kt:30-34`). But the trip is wired into exactly **two** end
paths:

1. `step()` auth-wait timeout → `tripBreakerIfSubmitted(wake)` (`:547`), and
2. `screenOff()` during `AWAITING_AUTHENTICATION` → `trip = submittedThisWake` (`:413`).

Every **other** way the auth wait can end while `submittedThisWake == true` and
the phone is still locked does **not** trip the breaker:

- `connectionLost()` → `interrupt(CONNECTION_LOST)` → `beginEnd(...)` ends an
  `AWAITING_AUTHENTICATION` wake (`beginEnd` handles `WAKING`/
  `AWAITING_AUTHENTICATION`/`ACTIVE`) and never calls `keyguard.submissionFailed()`.
- `stop()` moves `AWAITING_AUTHENTICATION → STOPPED` without checking
  `submittedThisWake`.
- A manual unlock by the owner within the 20 s window makes `unlocked == true`,
  so `activate()` runs and the wake "succeeds" even though the auto-submitted
  PIN was wrong and already consumed a system attempt.

**Concrete failure scenario (device wipe):** The owner saves a *mistyped* PIN and
leaves auto-unlock on (both plausible — the field is a masked input with only a
≥4-digit gate). A WAKE call wakes the securely-locked phone. Auto-unlock submits
the wrong PIN once (`submittedThisWake = true`, phone stays locked, one real
attempt consumed). Before the 20 s timeout the Wi-Fi/USB socket blips →
`connectionLost()` → the wake ends as an interruption, **breaker not tripped**.
The agent reconnects, issues another WAKE, and the cycle repeats. After 13 such
wakes the phone factory-resets — total data loss — with the breaker never having
engaged. The owner-manual-unlock variant accumulates the same way.

`ProtectedSessionControllerTest` confirms the gap by omission: it tests
SUBMITTED-unlocks (no trip), SUBMITTED-never-unlocks-**times-out** (trips once),
never-submits (no trip), but has **no** case for a submitted-and-failed wake that
ends via `connectionLost`/`stop`/manual-unlock.

**Fix:**
Make the breaker trip on *any* terminal exit of a wake that submitted a PIN which
never unlocked, not just the two current paths. Centralize it in `beginEnd`
(and the `stop()` path), e.g.:

```kotlin
// Under the lock, when a live session is about to end:
private fun beginEnd(reason: Reason, extra: Owing?): Ending? {
    if (current != State.WAKING && current != State.AWAITING_AUTHENTICATION &&
        current != State.ACTIVE) return null
    // tr0: a wake that submitted a full PIN and never unlocked must trip the
    // breaker however it ends — timeout, screen-off, connection loss, stop, or
    // an interruption — so wrong attempts cannot accumulate across wakes.
    val failedSubmission = (current == State.WAKING ||
        current == State.AWAITING_AUTHENTICATION) && submittedThisWake
    // ... existing owing/epoch bookkeeping ...
    return Ending(++epoch, reason, agent, owing, idle).also {
        // trip outside the lock in startEnd, carried on the Ending
    }
}
```

Carry a `failedSubmission` flag on `Ending` and call `keyguard.submissionFailed()`
once in `startEnd(...)` (outside the lock, like `tripBreakerIfSubmitted`), then
delete the now-redundant trip in `step()`/`screenOff()` or leave them idempotent.
Decide deliberately whether a manual unlock after a known-failed auto-submit
should also trip (recommended: yes — the wrong attempt was already spent). Add
`ProtectedSessionControllerTest` cases for: submitted-then-connectionLost,
submitted-then-stop, and submitted-then-owner-unlocks, each asserting exactly one
`submissionFailures`.

## Warnings

### WR-01: The real gating of real-PIN entry (`debug && wakeForAgent && autoUnlock && has && !breakerTripped`) is untested — the controller tests bypass it with `FakeKeyguard`

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidKeyguardUnlock.kt:18-27`

**Issue:**
`AndroidKeyguardUnlock.enabled` is the single composition that decides whether
FSB will type the owner's real PIN onto the system bouncer. Every controller test
injects `FakeKeyguard`, so this exact boolean is never exercised. A future edit
that drops the `settings.autoUnlock` conjunct (leaving only `wakeForAgent`) would
silently make FSB enter the real PIN whenever "Allow agent to wake phone" is on —
exactly the behavior the owner opted out of — and no test would fail. The
`enabled`/`attempt`/`submissionFailed` contract and the breaker read all live here.

**Fix:**
Add a focused unit test for the gating. It can be a source-discipline test in the
`KeyguardUnlockTest` idiom (assert `enabled`'s body contains each of
`BuildConfig.DEBUG`, `settings.wakeForAgent`, `settings.autoUnlock`,
`LockPinVault.has(service)`, `!LockPinVault.breakerTripped(service)` and that
`attempt()` short-circuits on `!enabled`), or better, refactor the predicate to a
pure function `fun gate(debug, wake, autoUnlock, has, tripped): Boolean` and
table-test all 32 combinations, asserting it is true only when all five hold.

### WR-02: The real PIN is held as a Kotlin `String` in Compose state and passed as `String` into `store()`; only the derived `ByteArray` is zeroed, so the PIN lingers on the heap

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt:61,86,91`; `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:50-51,82-92`

**Issue:**
The decrypt path is careful — `use()` hands out a `CharArray` and zeroes it. The
store path is asymmetric: `entry` is a `mutableStateOf("")` `String`, captured as
`val pin = entry`, then `LockPinVault.store(context, pin: String)` does
`pin.toByteArray(...)`. Only that byte array is cleared; the `String` (and every
intermediate `String` produced per keystroke by `onValueChange`, and Compose's
retained state) is immutable and cannot be zeroed, so the plaintext PIN survives
in the heap until GC. This widens the window for a heap/memory-dump exposure of a
secret the rest of the feature goes to lengths to protect, and it is inconsistent
with the `CharArray` discipline used everywhere else (decrypt, `VaultLock.digits`,
`AutoLogin`).

**Fix:**
Carry the PIN as a `CharArray` end-to-end on the store side and zero it after use:
change `store(context, pin: CharArray)` and `store(prefs, key, pin: CharArray)` to
encode from the char array (`CharArray → ByteArray(US_ASCII)`), zero the char
array in a `finally`, and have the caller build it from the field and clear it
after Save. If the Compose `OutlinedTextField` `String` is unavoidable, at minimum
overwrite nothing is possible on the `String`, so document the residual limitation
and keep the array-based `store` so the only long-lived copy is the one Compose
owns, not an extra one in the vault layer.

## Info

### IN-01: `has()` reports "stored" for an undecryptable value, so a corrupt PIN shows "Saved", enables auto-unlock, and silently never works

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:94-95`

**Issue:**
`has()` returns true whenever the `LOCKPIN` key is non-null, without checking that
it decrypts. If the stored ciphertext is corrupt or the key was replaced (e.g.,
Keystore reset), Settings shows "Saved", `AndroidKeyguardUnlock.enabled` is true,
and each wake runs `use()` → `null` → `NOT_READY` forever (falls back to manual at
timeout). It is not a lockout risk (NOT_READY presses nothing, so no attempt is
consumed), but it is a confusing "saved but dead" state with no signal to the owner.

**Fix:**
Either treat an undecryptable value as not-set (attempt a decrypt in `has()`
behind the no-auth key and return false on failure), or surface a distinct
"re-save your PIN" hint when `has()` is true but a probe decrypt fails. Keep it
cheap — the key is no-auth so a probe does not prompt.

### IN-02: `key(create = true)` is not race-safe — concurrent stores could orphan a ciphertext

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt:150-171`

**Issue:**
Two concurrent `store()` calls can both see `getKey == null` and both
`generateKey()`, so a ciphertext written under the first key becomes undecryptable
(reads as "no PIN") after the second overwrites the alias. Not reachable today —
Save runs on a single `NonCancellable` coroutine per click — and it mirrors the
accepted pattern in `VaultKeyWrap.key`, so this is a latent note, not a live bug.

**Fix:**
If ever called off the UI's single path, guard key creation with a lock or catch
the "alias already exists" race and re-fetch. Otherwise leave a comment noting the
single-writer assumption.

### IN-03: The logcat leak-guard in `KeyguardUnlockTest` only matches the literal word `pin`

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt:66-80,131-132`

**Issue:**
`theDiagnosticsAreNodeMetadataWithNoDigitOrPin` asserts no `Log.*` call contains
`\bpin\b`. The current code is clean, but this guard would not catch a regression
that logged a digit under a different name (e.g., `node.text`, `presses.size`, or
a `digit` variable). Given PIN-in-logcat is a named BLOCKER-class risk for this
feature, the guard is thinner than the stakes.

**Fix:**
Strengthen the grep to also reject `node.text`, `contentDescription`,
`describe()` output of digit values, and any single-digit interpolation inside a
`Log.*` call within the digit-pressing region; or assert the whitelist of tokens a
diagnostic line may contain (class, role literal, bounds, clickable, enabled)
rather than blacklisting one word.

---

_Reviewed: 2026-12-16T23:05:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
