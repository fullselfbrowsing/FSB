---
quick_id: 261216-tr0
phase: quick-261216-tr0
plan: 01
status: incomplete  # review + verification passes and the on-device test are still pending
subsystem: android-session, android-vault, android-settings
tags: [keyguard, auto-unlock, pin, keystore, lockout, circuit-breaker, accessibility, protected-session]
requires:
  - quick: 261216-j18
    provides: "ProtectedSessionController + ports, WakeActivity, AutoLogin's clear-before-press discipline, PhoneSettings protected-session switches, TestPinRow"
provides:
  - "vault/LockPinVault.kt: no-auth AES-256/GCM Keystore key (alias fsb.phone.lockpin.aes), agent-invisible PIN storage under reserved key vault.lockpin, and the cross-wake circuit breaker under vault.lockpin.tripped"
  - "session/KeyguardUnlock.kt: the KeyguardUnlock port + KeyguardAttempt enum + KeyguardUnlock.OFF"
  - "session/KeyguardAutoUnlock.kt: the com.android.systemui bouncer node walker (clear-first, ACTION_CLICK then dispatchGesture, settle-before-confirm, PIN-free node dump)"
  - "session/AndroidKeyguardUnlock.kt: the silent PIN-holding port impl that trips the breaker on a failed submission"
  - "session/ProtectedSessionController.kt: keyguard wiring in AWAITING_AUTHENTICATION with a one-submission-per-wake guard and breaker trip at authentication_timeout"
  - "shell/LockPinRow.kt + the Let the agent unlock with the saved PIN toggle in SettingsTab/SettingsCopy"
  - "WakeActivity FLAG_KEEP_SCREEN_ON for the full auth wait (carry-over fix)"
affects: [on-device feasibility test on the S24 Ultra, any future vault/keystore work, README/docs capabilities]
tech-stack:
  added: []
  patterns:
    - "No-auth Keystore key (setUserAuthenticationRequired(false), no unlocked-device-required) separate from the vault's biometric key"
    - "Reserved dotted prefs keys (vault.lockpin, vault.lockpin.tripped) that VaultMigration.legacyKeys excludes, so they are agent-invisible by construction"
    - "A controller port behind an interface (KeyguardUnlock.OFF default) so existing tests are unchanged"
    - "Find-all-before-press + clear-first + one-submission-per-wake + cross-wake circuit breaker for hardware-lockout safety"
key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardUnlock.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidKeyguardUnlock.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/LockPinVaultTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/WakeActivity.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidProtectedSession.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/session/ProtectedSessionControllerTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneSettingsTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
decisions:
  - "The PIN-at-rest key uses setUserAuthenticationRequired(false) and omits the unlocked-device-required opt-in, so the wake path decrypts it with no one present (owner-approved deviation)"
  - "The PIN ciphertext and the breaker flag live under reserved prefs keys in fsb-phone-vault.xml, not as a kdbx entry (owner-confirm deviation from CONTEXT's VaultStore/VaultModel wording)"
  - "KeyguardAutoUnlock walks service.windows directly for com.android.systemui, never the agent's live-tree/gesture-sink/window-filter, which drop SystemUI"
  - "Both entry techniques (node ACTION_CLICK then a dedicated dispatchGesture tap) are implemented; the on-device test is the feasibility gate for which lands"
  - "UNAVAILABLE and SUBMITTED both stop attempting for the wake; the breaker trips at authentication_timeout whenever a submission decision stands (fail-closed, and UNAVAILABLE cannot occur in production because the port gates on enabled first)"
requirements-completed: [TR0-PIN-AT-REST, TR0-KEYGUARD-UNLOCK, TR0-SESSION-WIRING, TR0-SETTINGS, TR0-SECRECY, TR0-LOCKOUT-SAFETY, TR0-CIRCUIT-BREAKER, TR0-SCREEN-ON]
metrics:
  duration: 29min
  completed: 2026-12-17
---

# Quick task 261216-tr0: real lock-screen PIN auto-unlock, Summary

A protected agent session can now unlock the owner's own securely-locked Android phone by entering the real device PIN on the system `com.android.systemui` bouncer itself when it wakes the phone, behind a debug-only, off-by-default switch, with every lockout-safety and secrecy guarantee enforced and a cross-wake circuit breaker that bounds wrong attempts.

**Status: INCOMPLETE on purpose.** The deep code review + fixes and the verification pass run after this execution, and the on-device feasibility test on the owner's S24 Ultra is still pending (see On-device below). Do not mark complete until those land.

## For the owner

In a debug build, you can store your real phone PIN in Settings (Protected sessions, "Let the agent unlock with the saved PIN") and turn the switch on. When a protected session wakes your locked phone, FSB types your PIN on the lock screen for you and the held agent call runs — unattended. The agent never sees the PIN. If the saved PIN does not unlock the phone, FSB burns at most one attempt, then a circuit breaker turns auto-unlock off and tells you in Settings; save a corrected PIN to turn it back on. It is off unless you turn it on, and it does nothing in a release build.

## Performance

- **Tasks:** 3 of 3 (atomic commits)
- **Started:** 2026-12-17T04:06Z (plan HEAD c63f4bb)
- **Completed:** 2026-12-17T04:34Z
- **Duration:** ~29 min

## Task commits

1. **Task 1 — PIN at rest, port contract, switch flag** — `3e28478` (feat)
2. **Task 2 — enter the PIN on the bouncer + screen-on fix** — `5a22708` (feat)
3. **Task 3 — session wiring, Settings row, breaker, tests** — `38f9cd5` (feat)

No `Co-Authored-By` trailer on any commit (project CLAUDE.md).

## Test results

- `:app:testDebugUnitTest` (full suite): **1136 completed, 0 failed, 1 skipped.** `checkForbidden` scan clean (12 needles).
- `:app:assembleDebug`: the debug APK compiles.
- Per-task scoped runs: `LockPinVaultTest` 9/9; `KeyguardUnlockTest` 8/8; `ProtectedSessionControllerTest` all pass including the 6 new keyguard cases (wiring, one-shot lockout, UNAVAILABLE-stops, breaker-trip, never-submits, swipe-keyguard).
- Grep gates: `LockPinVault.kt` / `AndroidKeyguardUnlock.kt` name no `EnvelopeCodec` / `AuditLog` / `UsageMeter`; `AndroidKeyguardUnlock.kt` has no `Log.` / `println`.

## Lockout-safety and secrecy (how the hard rules are met)

- **Find-all-before-press:** every 0-9 digit node AND a clear node must be present before anything is pressed; a pattern/password screen (no numeric keypad) presses nothing and returns NOT_READY.
- **Clear-first:** the field is cleared before the first digit; any mid-sequence per-digit failure (ACTION_CLICK and the gesture both fail, or a gesture is cancelled by a real touch) clears the partial entry and returns NOT_READY without submitting.
- **One submission per wake:** `submittedThisWake` stops every further attempt once a full PIN is submitted; the controller throttles attempts to `FILL_RETRY_MS`.
- **Cross-wake breaker:** a wake that submitted a full PIN but never reached `isDeviceLocked()==false` trips `vault.lockpin.tripped`, which disables auto-unlock until a corrected PIN is saved (`store()` resets it). Verified at both `authentication_timeout` end points (the 20 s timeout and the screen-off-during-wait path).
- **Settle-before-confirm:** `isDeviceLocked` is re-read after a brief settle before a single confirm press; an auto-submit keypad needs none.
- **No-auth key:** dedicated alias `fsb.phone.lockpin.aes`, `setUserAuthenticationRequired(false)`, no unlocked-device-required opt-in, TEE-backed (no StrongBox).
- **Secrecy:** the PIN never crosses the WebSocket bridge, never appears in logcat, the session recording, the audit log, or the usage meter. `AndroidKeyguardUnlock` (the PIN holder) logs nothing; only `KeyguardAutoUnlock` emits a debug node dump, and its arguments carry node metadata only — the `KeyguardUnlockTest` extracts every `Log.` call and asserts none reference the PIN or an entered digit. No screenshot of the bouncer (FLAG_SECURE blocks it anyway). The PIN is agent-invisible by construction: `vault.lockpin` is a dotted, dash-free reserved key that `VaultMigration.legacyKeys` excludes, so `fillCheck`/`list_credentials` never surface it, and `fsb-phone-vault.xml` is already out of backup and device-transfer.

## Deviations from plan

### Owner-approved / owner-confirm (from the plan's `<deviations>`)

1. **No-auth Keystore key (owner-APPROVED).** The PIN-at-rest key uses `setUserAuthenticationRequired(false)` and deliberately omits the unlocked-device-required opt-in — a conscious, debug-only, opt-in deviation from CLAUDE.md's "Keystore plus biometric unlock on the phone" wording. The agent still never sees the PIN; the trade (anything driving the FSB process could unlock unattended) was explicitly accepted (CONTEXT TR0-PIN-AT-REST).
2. **Reserved-prefs PIN storage path (owner-CONFIRM).** CONTEXT's locked decision says "reuse the existing vault file (VaultStore/VaultModel)". The implementation instead stores the PIN ciphertext and the breaker flag under reserved prefs keys `vault.lockpin` / `vault.lockpin.tripped` in `fsb-phone-vault.xml`, not as a kdbx entry. This is sound and arguably more agent-invisible (never a kdbx entry/IndexEntry, never surfaced by fillCheck/list_credentials, and the prefs file already carries the same backup/transfer exclusions), but it is not the literal kdbx path — flagged here for the owner to confirm.

### Auto-fixed (Rule 1 — pre-existing tests the feature necessarily changed)

Three existing unit tests encoded invariants that this feature intentionally changes; updated and re-greened:

- **[Rule 1] PhoneSettingsTest.aSavedChoiceReadsBack** — added the new `autoUnlock` field + `AUTO_UNLOCK` key to the saved-key-set assertion (introduced by Task 1's `PhoneSettings.save`). Commit `38f9cd5`.
- **[Rule 1] ScreenCaptureTest.theVaultAndTheTestLockAreTheOnlyScreensTheOwnerCannotCapture** — `LockPinRow.kt` is a fourth source that uses `FLAG_SECURE` (the owner types a real PIN), so it was added to the expected list with add/clear assertions. Commit `38f9cd5`.
- **[Rule 1] SettingsCopyTest.theProtectedSessionsBlockShowsOnlyInDebugBuilds** — the ProtectedSessions block now has a fourth toggle and the device-PIN row, so the ordered steps list and the toggle count (3 to 4) were updated. Commit `38f9cd5`.

### Design note (within the plan, documented for the reviewer)

UNAVAILABLE and SUBMITTED both set `submittedThisWake` (stop attempting this wake), per the plan. The breaker therefore trips at `authentication_timeout` whenever that terminal decision stands. This is fail-closed and harmless in production: `tryKeyguardUnlock` gates on `keyguard.enabled` before calling `attempt()`, and the real `AndroidKeyguardUnlock` returns UNAVAILABLE only when `!enabled`, so UNAVAILABLE cannot reach the controller in production — it only appears in the scripted `FakeKeyguard` test.

## On-device (the owner's feasibility gate — still pending)

NOT run here (no app run, no install, no adb this execution). The owner must watch the FIRST real-bouncer run in person on the S24 Ultra (One UI 9, debug build): confirm the PIN entered, the phone unlocked, and no wrong attempt burned, before the feature is ever left to run unattended. The build-it-all plan means which entry technique lands (node `ACTION_CLICK` vs the `dispatchGesture` tap) is the on-device finding, surfaced by `KeyguardAutoUnlock`'s PIN-free node dump; One UI's exact bouncer node shape (clickable digit nodes, class/description/resource ids, the confirm key, settle timing) is confirmed on the device. If both techniques are rejected, the session falls back cleanly to the manual `authentication_timeout` path and the breaker bounds a second wake.

## Self-Check: PASSED

All seven created source/test files and the SUMMARY exist on disk, and all three task commits (`3e28478`, `5a22708`, `38f9cd5`) are in the branch history. (The plan `status` stays `incomplete`: code review, the verification pass, and the on-device test are still pending.)
