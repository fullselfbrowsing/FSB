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

In a debug build, you save your phone's PIN in the Vault tab, in its Lock screen PIN section, behind the tab's PIN or fingerprint. There it is one vault entry, hidden from agents. Then turn on "Let the agent unlock with the saved PIN" in Settings (Protected sessions), which now shows only the toggle and whether the PIN is saved. When a protected session wakes your locked phone, FSB types your PIN on the lock screen for you, from its one encrypted copy that works while the phone is locked, and the held agent call runs, unattended. The agent never sees the PIN. If the saved PIN does not unlock the phone, FSB burns at most one attempt, then a circuit breaker turns auto-unlock off and tells you in Settings; check the PIN and save it again in the Vault tab to turn it back on. If you change your phone's PIN, change it in the Vault tab too. It is off unless you turn it on, and it does nothing in a release build. (Changed on 2026-12-19 by plan 2: the PIN used to be saved in a Settings field.)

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

1. **No-auth Keystore key (owner-APPROVED), scoped to the locked-usable copy since 2026-12-19.** The key `fsb.phone.lockpin.aes` uses `setUserAuthenticationRequired(false)` and deliberately omits the unlocked-device-required opt-in — a conscious, debug-only, opt-in deviation from CLAUDE.md's "Keystore plus biometric unlock on the phone" wording. Since plan 2 it covers only the one locked-usable copy of the vault's Lock screen PIN entry (`vault.lockpin`), which the wake path reads while the phone is locked; the entry itself is in the `.kdbx` file under pn6's unlocked-device vault key, like every other secret. The agent still never sees the PIN; the trade (anything driving the FSB process could unlock unattended) was explicitly accepted (CONTEXT TR0-PIN-AT-REST, and R2 of the 2026-12-19 revision).
2. **Reserved-prefs PIN storage path (owner-CONFIRM). Withdrawn on 2026-12-19 by plan 2: the PIN is a hidden, marked .kdbx entry, and the prefs hold only its locked-usable copy.** The owner rejected this path (CONTEXT `<decisions_revision>` R1). The original note, kept for the record: CONTEXT's locked decision says "reuse the existing vault file (VaultStore/VaultModel)". The implementation instead stores the PIN ciphertext and the breaker flag under reserved prefs keys `vault.lockpin` / `vault.lockpin.tripped` in `fsb-phone-vault.xml`, not as a kdbx entry. This is sound and arguably more agent-invisible (never a kdbx entry/IndexEntry, never surfaced by fillCheck/list_credentials, and the prefs file already carries the same backup/transfer exclusions), but it is not the literal kdbx path — flagged here for the owner to confirm.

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

## Review fixes

Two deep review passes ran on this task: REVIEW-A (keyguard entry + lockout, 3 BLOCKER / 3 WARNING / 3 INFO) and REVIEW-B (crypto/storage/secrecy, 1 BLOCKER / 2 WARNING / 3 INFO). Every finding was resolved; none deferred. The guiding rule throughout: fail-closed — when in doubt, press nothing and/or trip the breaker, because tripping the breaker is fully recoverable (owner re-saves the PIN) while a burned attempt is not. Fixes landed in four atomic commits.

Commits:
- `b0d0867` — breaker trip-path + in-flight race (BL-01, BL-02; WR-01 window walk folded in)
- `f6e0b1e` — strict digit-node gating + landed verification (BL-03; WR-02-A matchers)
- `01b0d12` — PIN storage hygiene (WR-02-B/IN-02-A, IN-01-B, IN-02-B, IN-03-A)
- `10b3ee7` — gate composition test, strengthened leak-grep, attempt budget (WR-01-B/WR-03-A, IN-03-B, IN-01-A)

BLOCKERs:
- **BL-01 (A and B) — breaker escape paths — FIXED (`b0d0867`).** The trip is now a property of the common terminal path, not two call sites: `beginEnd()` computes a `failedSubmission` flag (a live `WAKING`/`AWAITING_AUTHENTICATION` wake that pressed a PIN, i.e. did NOT reach `ACTIVE`) carried on `Ending`, and `startEnd()` trips the breaker once, outside the lock, for every ending — timeout, screen-off, `interrupt()`, `connectionLost()`, and `stop()` (which bypasses `beginEnd`, so it trips inline). Reaching `ACTIVE` never trips: a successful unlock resets Android's failed-attempt counter, so the manual-unlock-after-failed-submit case does not accumulate (this follows the task's explicit "if it reached ACTIVE, do NOT trip" over review B's "recommended: yes", because the success resets the counter). The redundant trips in `step()` and `screenOff()` were removed.
- **BL-02 (A) — breaker race — FIXED (`b0d0867`).** The "attempted this wake" latch (`pinAttemptedThisWake`) is now set under the lock by a pre-press callback the port invokes the instant before the first real digit lands (after the clear, which does not count). A main-thread `screenOff()`/`stop()` racing the ~600 ms settle now sees the latch; if the wake already ended before the latch runs, the callback trips the breaker directly. Fail-closed: "about to press" always counts.
- **BL-03 (A) — digit selection + landed verification — FIXED (`f6e0b1e`), requires on-device confirmation.** (a) A digit is accepted ONLY from a node that is `isClickable`, whose `className == "android.widget.Button"` (NumPadKey), and whose trimmed description/text is exactly one ASCII digit; the clock, notifications and battery can no longer win a slot, and the full 0-9 set is required or nothing is pressed. The loose leading-digit and resource-id digit paths were removed. (b) Where the bouncer exposes entry progress to accessibility, the entry field is captured and read FRESH after each press; the count must grow by exactly one or the field is cleared and the attempt abandoned without submitting, and a non-empty field after the clear is abandoned before latching. Where no progress signal exists (a masked secure bouncer) the verified-node click and node-bounds gesture stand, and the PIN-free node dump (now including rejected candidates and the entry field) is the on-device step-0 final guard. `progressOf` returns a count only; the entered value is never returned or logged.

WARNINGs:
- **WR-01 (A) — attempt() returned on the first systemui window — FIXED (`b0d0867`).** The window loop now continues on `NOT_READY` and acts on the systemui window that actually holds the full keypad; only `SUBMITTED` stops it.
- **WR-02 (A) — loose isConfirm/isClear matchers — FIXED (`f6e0b1e`).** Confirm/clear are now exact word matches on a clickable node (or a known resource id), never a substring that could bind to the "Enter PIN" label or the field; the post-settle confirm is pressed only when a full-length entry is still present.
- **WR-03 (A) / WR-01 (B) — missing lockout + gate tests — FIXED (`b0d0867`, `10b3ee7`).** Added controller tests for submit-then-{connectionLost, interrupt, screenOff, stop} each tripping exactly once, the unlock path never tripping, and a tripped breaker entering no PIN. `AndroidKeyguardUnlock.enabled` was refactored to a pure `gate(debug, wakeForAgent, autoUnlock, has, tripped)` and all 32 combinations are table-tested, so dropping any conjunct fails the test.
- **WR-02 (B) / IN-02 (A) — PIN held as a String — FIXED (`01b0d12`).** `store()` takes a `CharArray` end-to-end; `LockPinRow` builds it from the field, zeroes it in a `finally`, and clears the Compose field immediately. The residual Compose-String limitation (its `OutlinedTextField` keeps a non-zeroable String until GC) is documented; the vault layer no longer keeps an extra copy.

INFOs:
- **IN-01 (B) — has() reported corrupt ciphertext as "Saved" — FIXED (`01b0d12`).** The context-level `has()` now probe-decrypts under the no-auth key and reports present-AND-valid; a corrupt or key-mismatched value reads as not set, so Settings never shows "Saved" for a dead PIN and the gate never enables on one. The presence-only prefs overload is kept.
- **IN-02 (B) — key creation not race-safe — FIXED (`01b0d12`).** The alias get-or-create is guarded by a lock with a re-check inside.
- **IN-03 (B) — leak-grep only matched "pin" — FIXED (`10b3ee7`).** Strengthened to also reject `node.text`, `contentDescription`, a `digit(s)`/`presses` variable, and indexed interpolation, while not flagging the PIN-free key-count metadata (`digitCount`).
- **IN-03 (A) — no max PIN length — FIXED (`01b0d12`).** `store()` validates `MIN_PIN..MAX_PIN` (4..16) and rejects non-digits; the field is capped at 16 and the Save gate uses the same range.
- **IN-01 (A) — attempt() can overshoot AUTH_WAIT — FIXED (`10b3ee7`).** `tryKeyguardUnlock` skips starting an attempt whose settle would land past the auth-wait deadline (`KEYGUARD_ATTEMPT_BUDGET_MS` headroom), so the wait times out cleanly.

No existing guard was weakened: clear-before-press, one-submission-per-wake, find-all-before-press, the secrecy greps, and the no-auth key parameters are all intact, and the keyguard port still defaults to `KeyguardUnlock.OFF` (j18 behaviour unchanged). BL-03's logic rests on the real One UI bouncer's node shapes, which a JVM cannot reproduce, so the strict gate and the landed read-back still require the owner's on-device step-0 observation (the PIN-free node dump) as the final confirmation.

### Review-fix verification

Run in the `quick-261216-tr0` worktree (no app run, no install, no adb):
- `:app:testDebugUnitTest` (full): BUILD SUCCESSFUL — 1151 tests, 0 failures, 0 errors, 1 skipped (the pre-existing, unrelated `LanInteropTest`). Affected classes: `LockPinVaultTest` 12/12, `KeyguardUnlockTest` 14/14, `ProtectedSessionControllerTest` 62/62.
- Forbidden-token scan (`node check-forbidden.mjs` and the `checkForbidden` gradle task): clean (12 needles), exit 0.
- `:app:assembleDebug`: BUILD SUCCESSFUL.
