---
phase: quick-261216-tr0
verified: 2026-12-17T05:27:13Z
status: human_needed
score: 9/9 must-have truths verified in code + tests (1 needs on-device confirmation of the real bouncer)
overrides_applied: 0
test_results:
  suite: ":app:testDebugUnitTest"
  tests: 1151
  failures: 0
  errors: 0
  skipped: 1   # pre-existing, unrelated bridge/LanInteropTest
  gradle_exit: 0
  reran: true  # --rerun-tasks, XML regenerated at verification time (not cached)
  keyguard_classes:
    LockPinVaultTest: 12/12
    KeyguardUnlockTest: 14/14
    ProtectedSessionControllerTest: 62/62
forbidden_scan:
  command: "node check-forbidden.mjs / :app:checkForbidden"
  needles: 12
  result: clean
  exit: 0
assemble:
  command: ":app:assembleDebug"
  result: BUILD SUCCESSFUL
  exit: 0
  apk: android/app/build/outputs/apk/debug/app-debug.apk
human_verification:
  - test: "On-device step-0: owner observes the FIRST real-bouncer run on the S24 Ultra (One UI 9, debug build)."
    expected: "FSB enters the saved PIN on com.android.systemui, the phone unlocks (isDeviceLocked()==false), the held call runs, and NO wrong attempt is burned. The PIN-free node dump (FsbKeyguardUnlock) shows which entry technique landed and the real digit/clear/confirm/entry node shapes."
    why_human: "BL-03's strict digit gating (clickable android.widget.Button, exactly one ASCII digit) and the landed-digit read-back rest on One UI's real bouncer node shapes, which a JVM cannot reproduce. Both ACTION_CLICK and dispatchGesture are implemented; which lands is the on-device finding. A wrong attempt on One UI is irreversible (13th = factory reset), so the owner must watch the first run before it is ever left unattended."
  - test: "Owner-CONFIRM deviation: PIN ciphertext + breaker flag stored under reserved prefs keys (vault.lockpin / vault.lockpin.tripped) in fsb-phone-vault.xml, NOT as a kdbx entry."
    expected: "Owner confirms the reserved-prefs storage path is acceptable in place of CONTEXT's VaultStore/VaultModel kdbx wording. (The security intent — agent-invisible, no-auth-key-encrypted, out of backup/transfer — is met either way; this is a storage-shape decision, already flagged in the SUMMARY.)"
    why_human: "A planned-but-unconfirmed deviation; it satisfies every secrecy truth but is not the literal kdbx path. Needs an owner yes/no, not a code fix."
---

# Quick task 261216-tr0: real lock-screen PIN auto-unlock — Verification Report

**Goal:** Let a protected agent session unlock the owner's own securely-locked Android phone by typing the real device PIN on the `com.android.systemui` bouncer when it wakes the phone — debug-only, opt-in, off by default — while every hardware-lockout-safety and secrecy guarantee holds (One UI's 13th wrong attempt is a permanent factory-reset lock).

**Verified:** 2026-12-17T05:27:13Z
**Status:** human_needed (all nine code invariants PASS; the only open items are the on-device step-0 and the owner-confirm storage-shape deviation — no code invariant fails)
**Re-verification:** No — initial verification
**Scope:** `git diff 67de568..HEAD` excluding `.planning` (j18's HEAD is the stacking base; j18 not re-verified).

## Build / test / scan numbers (run at verification time, not from SUMMARY)

| Check | Command | Result |
| ----- | ------- | ------ |
| Unit suite | `:app:testDebugUnitTest --rerun-tasks` | **1151 tests, 0 failures, 0 errors, 1 skipped**, exit 0 (XML regenerated 23:25:29) |
| — skipped | — | `bridge.LanInteropTest` — pre-existing, unrelated to tr0 |
| — tr0 classes | — | `LockPinVaultTest` 12/12, `KeyguardUnlockTest` 14/14, `ProtectedSessionControllerTest` 62/62 |
| Forbidden-token scan | `node check-forbidden.mjs` | **clean (12 needles)**, exit 0 |
| Debug build | `:app:assembleDebug` | **BUILD SUCCESSFUL**, exit 0, `app-debug.apk` produced (~72 MB) |

SUMMARY's "Review-fix verification" numbers (1151 / 0 / 1, LockPinVaultTest 12, KeyguardUnlockTest 14, ProtectedSessionControllerTest 62) **reproduced exactly** by independent re-run.

## Invariant verification (the hard safety/secrecy rules)

### Lockout safety

| # | Invariant | Status | Evidence |
| --- | --- | --- | --- |
| 1 | At most ONE full submission per wake; `pinAttemptedThisWake` latched BEFORE first digit, cross-thread visible | ✓ PASS | `KeyguardAutoUnlock.enter()` calls `onAttempt()` AFTER the clear + baseline check, BEFORE the digit loop. Controller latches `pinAttemptedThisWake=true` in that callback under `lock` (line 656), and `tryKeyguardUnlock` guards `if (submittedThisWake \|\| pinAttemptedThisWake) return` (643). All six accesses (221/229/305-306/530/643/656/662/714) are under `synchronized(lock)` → visibility holds. Test `atMostOnePinIsSubmittedPerWakeAndTheKeypadIsRetriedUntilItIsReady`. |
| 2 | Breaker trips on EVERY terminal non-unlock exit after an attempt (timeout, screenOff, interrupt, connectionLost, stop) via centralized beginEnd/startEnd; does NOT trip when wake reached ACTIVE | ✓ PASS | `beginEnd()` computes `failedSubmission = (current==WAKING\|\|AWAITING) && pinAttemptedThisWake` (714); `startEnd()` trips once outside the lock (736). `interrupt`→`beginEnd/startEnd`; `connectionLost`→`interrupt`; `screenOff`/timeout `end()`→`beginEnd/startEnd`; `stop()` trips inline (530/543) since it bypasses beginEnd. ACTIVE excluded (a successful unlock resets Android's counter). Tests cover each ending: `...NeverUnlocksTrips`, `...ConnectionLossTrips`, `...InterruptTrips`, `...ScreenOffTrips`, `...StopTrips`, plus `aSubmittedPinThatUnlockedNeverTripsTheBreaker` and `aWakeThatNeverSubmitsDoesNotTripTheBreaker`. |
| 3 | Clear-before-press: all ten digits AND a clear node found before pressing; field cleared before first digit; mid-sequence failure clears + returns NOT_READY without submitting | ✓ PASS | `enter()`: `if (!keypad.hasAllDigits() \|\| clear == null) return NOT_READY` → `clearEntry(clear, MAX_ENTRY)` → baseline==0 guard → `onAttempt()` → digit loop with `if (!press(...)) { clearEntry(clear, entered); return NOT_READY }`. SUBMITTED/confirm are after the loop. Tests `everyKeyIsFoundAndTheFieldClearedBeforeAnyDigitIsPressed`, `aMidSequenceFailureClearsThePartialEntryAndSubmitsNothing`, `aPressThatDoesNotAdvanceTheEntryIsAbandonedNotSubmitted`. |
| 4 | Digit nodes gated to isClickable + android.widget.Button + exactly one ASCII digit (clock/notifications excluded); non-PIN keypad → no-op | ✓ PASS | `Keypad.find`: `val digit = if (clickable && cls == BUTTON) digitOf(desc, text) else null`, `BUTTON="android.widget.Button"`, `digitOf` returns a char only when trimmed source is length-1 in `'0'..'9'`. `hasAllDigits()` requires the full 0-9 set or `enter()` returns NOT_READY (pattern/password keypad presses nothing). Loose leading-digit / resource-id digit paths removed. Test `aDigitIsAcceptedOnlyFromAClickableButtonLabelledExactlyOneDigit`. |
| 5 | enabled = BuildConfig.DEBUG && wakeForAgent && autoUnlock && LockPinVault.has && !tripped; keyguard port defaults OFF | ✓ PASS | `AndroidKeyguardUnlock.gate(debug, wakeForAgent, autoUnlock, has, tripped) = debug && wakeForAgent && autoUnlock && has && !tripped`, pure; 32-combo table test `theRealPinGateIsTrueOnlyWhenEveryGuardHolds`. Controller param `keyguard: KeyguardUnlock = KeyguardUnlock.OFF` (j18 unchanged). Settings read gated on `debug &&` (PhoneSettings.read) → off in release. Test `theSettingsSwitchDefaultsOffAndReadsOffInRelease`. |

### Secrecy / crypto

| # | Invariant | Status | Evidence |
| --- | --- | --- | --- |
| 6 | PIN never reaches bridge/logcat/recording/audit/usage; plaintext zeroed on encrypt AND decrypt; AndroidKeyguardUnlock logs nothing; node dump PIN-free | ✓ PASS | `AndroidKeyguardUnlock.kt` and `LockPinVault.kt` contain **no** `Log.`/`println`/`EnvelopeCodec`/bridge/`AuditLog`/`UsageMeter`/`takeScreenshot` (confirmed by grep + tests). `KeyguardAutoUnlock` emits 3 `Log.d` node-metadata calls (window type/pkg, key COUNT, and per-node `cls/role/bounds/clickable/enabled/kept` shapes) — never a digit, entered text, or PIN; `progressOf` returns a count only. Plaintext zeroed: `encode` (finally `plain.fill(0)`), `store` (finally), `use` (finally zeroes both `plain` and `digits`), `has`. `LockPinRow` carries a CharArray, zeroes it in finally, draws under FLAG_SECURE. Tests `thePinHolderIsSilentAndDrivesTheVaultAndTheWalker`, `theDiagnosticsAreNodeMetadataWithNoDigitOrPin` (leak-grep rejects pin/digits/presses/.text/contentDescription/[index] in every form). |
| 7 | Agent-invisibility: vault.lockpin / vault.lockpin.tripped unreachable by fillCheck / list_credentials (dotted keys excluded by VaultMigration.legacyKeys; not kdbx views) | ✓ PASS | `VaultMigration.LEGACY_KEY = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")`; `legacyKeys` filters by full UUID match. Dotted, dash-free `vault.lockpin`/`vault.lockpin.tripped` cannot match → never counted. `PhoneVault.entries` = `legacyKeys(store.all.keys).mapNotNull {...}`, so the reserved keys are never surfaced as entries/IndexEntry → never read by fillCheck or listed by list_credentials. Test `theReservedKeysAreInvisibleToTheAgentVault` (also asserts VaultFillCheck/VaultIndex/VaultModel never name `lockpin`). |
| 8 | No-auth key: alias fsb.phone.lockpin.aes, AES-256/GCM, setUserAuthenticationRequired(false), setUnlockedDeviceRequired NOT set, fresh IV, consistent AAD, race-safe creation | ✓ PASS | `KEY_ALIAS="fsb.phone.lockpin.aes"`, `KeyGenParameterSpec` BLOCK_MODE_GCM + PADDING_NONE + keySize 256 + `setUserAuthenticationRequired(false)`; no `setUnlockedDeviceRequired` anywhere (grep + test assertFalse). Fresh GCM IV per encrypt (uses `cipher.iv`; test asserts two encodes of the same PIN differ). AAD `PIN_AAD` constant applied on both encode and decode, distinct from `VaultKeyWrap.WRAP_AAD`. Get-or-create guarded by `synchronized(keyLock)` with inner re-check (IN-02). Tampered byte → AEADBadTagException (test). Tests `theCodecRoundTripsAsciiDigitsAndHidesThem`, `aTamperedByteFailsToDecrypt...`, `keyGetOrCreateIsSynchronized`, `theLockPinFileWritesNothingDownAndUsesANoAuthKey`, `hasReportsPresentAndValid...`, `storeValidatesTheLengthAndDigits`. |

### Carry-over fix

| # | Invariant | Status | Evidence |
| --- | --- | --- | --- |
| 9 | Screen stays on for the full auth wait (bouncer does not self-dim and cancel a pending manual unlock) | ✓ PASS | `WakeActivity` adds `FLAG_KEEP_SCREEN_ON` on create and `clearFlags(...)` on destroy. Test `theWakeScreenStaysOnForTheFullAuthWait`. |

## Observable Truths (PLAN must_haves)

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Woken securely-locked phone is unlocked by FSB entering the PIN on the system bouncer; the held call then runs | ✓ VERIFIED (wiring) · NEEDS-DEVICE (real bouncer) | Controller drives `keyguard.attempt{}` only when secure+still-locked (585), activates on unlock; `FakeKeyguard(SUBMITTED, unlocksOnSubmit=true)` → State.ACTIVE and the held call replays (`withAutoUnlockOn...TheCallRuns`). The actual One UI bouncer node entry is step-0 (human). |
| 2 | Field cleared/verified empty before any digit; no clear path → NOT_READY, nothing pressed; mid-sequence failure clears partial + submits nothing | ✓ VERIFIED | Invariant 3 above. |
| 3 | At most one full correct-length PIN per wake; non-PIN lock / absent keypad presses nothing | ✓ VERIFIED | Invariants 1, 4 above. |
| 4 | After a submitted PIN that never unlocked, a persisted breaker disables auto-unlock until owner re-enables | ✓ VERIFIED | Invariant 2 + `LockPinVault.tripBreaker/breakerTripped`; `store()` resets it. Tests `theCircuitBreakerTripsReadsAndResets`, `storingACorrectedPinReEnablesAutoUnlock`, `aTrippedBreakerStopsTheNextWakeFromAttempting`. |
| 5 | A failed/impossible/absent auto-unlock falls back to the manual authentication_timeout path, no wrong attempts burned, no retry storm | ✓ VERIFIED | NOT_READY retries on `FILL_RETRY_MS` throttle; SUBMITTED/UNAVAILABLE set `submittedThisWake`; `KEYGUARD_ATTEMPT_BUDGET_MS` headroom prevents overshooting AUTH_WAIT. Tests `unavailableStopsAttempting...AuthenticationTimeout`, `aWakeThatNeverSubmits...`. |
| 6 | PIN stored under a dedicated no-auth Keystore key; never returned by fillCheck, never listed by list_credentials, never crosses the bridge | ✓ VERIFIED | Invariants 7, 8 above. |
| 7 | PIN never on the WebSocket envelope, logcat, recording, audit log, usage meter; diagnostics carry node metadata only | ✓ VERIFIED | Invariant 6 above. |
| 8 | Switch off by default, reads off in a release build, effective only when wakeForAgent is on | ✓ VERIFIED | Invariant 5; `AUTO_UNLOCK_HINT` states the wakeForAgent dependency; enabled gate ANDs both. |
| 9 | Screen stays on for the full 20 s auth wait | ✓ VERIFIED | Invariant 9 above. |

**Score:** 9/9 truths verified in code + tests. Truth 1's real-bouncer interaction is the single on-device confirmation that remains (step-0).

## Required Artifacts

| Artifact | Status | Details |
| -------- | ------ | ------- |
| `vault/LockPinVault.kt` | ✓ VERIFIED | 217 LOC (≥70). No-auth AES-256/GCM key `fsb.phone.lockpin.aes`, reserved-key storage, breaker. `setUserAuthenticationRequired(false)` present. |
| `session/KeyguardUnlock.kt` | ✓ VERIFIED | Port interface + `KeyguardAttempt` enum + `KeyguardUnlock.OFF`; `enabled`/`attempt(onAttempt)`/`submissionFailed()`. |
| `session/KeyguardAutoUnlock.kt` | ✓ VERIFIED | 391 LOC (≥90). `com.android.systemui` direct `service.windows` walk; clear-first, ACTION_CLICK→dispatchGesture, partial cleanup, settle-before-confirm, PIN-free dump. |
| `session/AndroidKeyguardUnlock.kt` | ✓ VERIFIED | Port impl; reads switch+breaker, `LockPinVault.use`, trips breaker; no `Log.`. |
| `test/.../LockPinVaultTest.kt` | ✓ VERIFIED | 12 tests pass. |
| `test/.../KeyguardUnlockTest.kt` | ✓ VERIFIED | 14 tests pass. |
| `test/.../ProtectedSessionControllerTest.kt` | ✓ VERIFIED | 62 tests pass incl. FakeKeyguard wiring/lockout/breaker cases. |

## Key Link Verification

| From | To | Via | Status |
| ---- | -- | --- | ------ |
| KeyguardAutoUnlock.kt | com.android.systemui bouncer | `service.windows` (direct getWindows) | ✓ WIRED (KeyguardUnlockTest asserts no liveTree/PlatformGestureSink/WindowFilter) |
| ProtectedSessionController (AWAITING) | keyguard.attempt() | `tryKeyguardUnlock` gated by submitted/pinAttempted | ✓ WIRED (650) |
| ProtectedSessionController (auth_timeout) | keyguard.submissionFailed() | centralized beginEnd/startEnd + stop inline | ✓ WIRED (543/659/736) |
| AndroidKeyguardUnlock.kt | LockPinVault.use → KeyguardAutoUnlock.attempt | decrypt on-device, zero after; gated on !tripped | ✓ WIRED (34) |
| AndroidProtectedSession.kt | ProtectedSessionController(keyguard=AndroidKeyguardUnlock(service)) | constructor wiring | ✓ WIRED (148) — real production session |
| unlock-success gate | KeyguardManager.isDeviceLocked()==false | Device.deviceLocked() poll + settle re-read | ✓ WIRED (583/585 + enter() settle) |

## Requirements Coverage

| Requirement | Status | Evidence |
| ----------- | ------ | -------- |
| TR0-PIN-AT-REST | ✓ SATISFIED | Invariant 8, LockPinVault + tests |
| TR0-KEYGUARD-UNLOCK | ✓ SATISFIED (code) / NEEDS-DEVICE (real bouncer shapes) | KeyguardAutoUnlock + source-discipline tests; step-0 confirms live nodes |
| TR0-SESSION-WIRING | ✓ SATISFIED | tryKeyguardUnlock + FakeKeyguard controller tests |
| TR0-SETTINGS | ✓ SATISFIED | AUTO_UNLOCK toggle + LockPinRow in debug-only ProtectedSessions block; off by default |
| TR0-SECRECY | ✓ SATISFIED | Invariants 6, 7 |
| TR0-LOCKOUT-SAFETY | ✓ SATISFIED | Invariants 1, 3, 4 |
| TR0-CIRCUIT-BREAKER | ✓ SATISFIED | Invariant 2 |
| TR0-SCREEN-ON | ✓ SATISFIED | Invariant 9 |

## Anti-Patterns Found

None. No `TODO`/`FIXME`/`XXX`/`HACK`/`TBD`/`PLACEHOLDER`/"not yet implemented" in any changed `src/main` file. No stub returns in the new session/vault/shell files. The "residual Compose String" limitation in `LockPinRow` is documented and is a platform constraint, not debt. The three `Log.d` calls in `KeyguardAutoUnlock` are PIN-free node metadata (guarded by a test).

## Deviations (recorded in SUMMARY)

1. **`setUserAuthenticationRequired(false)` — owner-APPROVED.** A conscious, debug-only deviation from CLAUDE.md's "Keystore plus biometric" so the wake path decrypts with no one present. The agent still never sees the PIN. Not a code failure; no override needed (the PLAN artifact literally requires this string).
2. **Reserved-prefs `vault.lockpin` storage vs kdbx — owner-CONFIRM.** Deviates from CONTEXT's VaultStore/VaultModel wording; stores ciphertext + breaker flag under reserved prefs keys instead of a kdbx entry. Every secrecy truth is still met (agent-invisible, no-auth-key-encrypted, out of backup/transfer). Surfaced below for an owner yes/no — it is a storage-shape decision, not a defect.

## Human Verification Required

1. **On-device step-0 (the feasibility gate).** Owner watches the FIRST real-bouncer run on the S24 Ultra (One UI 9, debug): confirm the PIN entered, the phone unlocked, the held call ran, and NO wrong attempt was burned. The PIN-free `FsbKeyguardUnlock` node dump reveals which entry technique landed and the real digit/clear/confirm/entry node shapes. This is unverifiable on a JVM (BL-03's strict gate + landed read-back depend on live One UI nodes) and is irreversible if wrong, so it is a genuine human gate.
2. **Owner-confirm the reserved-prefs storage path** (deviation 2 above).

## Gaps Summary

No code-level gap. All nine lockout-safety and secrecy invariants hold in the source and are exercised by passing tests; the full suite (1151/0/1, exit 0), the forbidden scan (clean, 12 needles), and the debug build all pass on independent re-run. The two remaining items are (a) the owner's on-device step-0 observation of the real bouncer, which no JVM can stand in for, and (b) the owner-confirm sign-off on reserved-prefs storage. Status is therefore **human_needed**, not issues_found — the executor's own `status: incomplete` (review + verification + on-device pending) is consistent with this: review and verification are now done; only the on-device gate and the owner-confirm remain.

---

_Verified: 2026-12-17T05:27:13Z_
_Verifier: Claude (gsd-verifier)_
