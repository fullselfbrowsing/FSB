---
phase: quick-261216-pn6
verified: 2026-12-17T03:31:54Z
status: human_needed
score: 8/8 must-have truths verified (9/9 artifacts, 8/8 key links)
overrides_applied: 0
head: 01773a8
base: e65dc51
human_verification:
  - test: "DEVICE-GAP 261216-pn6 check 1: open any approval sheet (a card fill, a Send, an Allow)"
    expected: "Only Decline and its confirm button (Allow, Send or Fill card); no Stop in the corner"
    why_human: "Compose rendering on a phone; the source pin proves the code, not the screen"
  - test: "Check 2: an agent calls fill_credential on an updated vault"
    expected: "The login fills with no fingerprint prompt and no extra screen"
    why_human: "Needs a phone, an AndroidKeyStore key and a logged-in third-party app"
  - test: "Check 3: an agent calls use_payment_method"
    expected: "\"Fill your card?\" shows, Fill card arms after 700 ms, and after the tap the card fills with no fingerprint"
    why_human: "Real sheet, real timing and a real Keystore unwrap"
  - test: "Check 4: open the Vault tab on a vault saved before this build (version 1)"
    expected: "One prompt titled \"Update the vault to work without a fingerprint\" opens by itself; after it, no fingerprint again. Dismissing it leaves the update card, whose Update vault works"
    why_human: "BiometricPrompt and the rewrap run only against AndroidKeyStore"
  - test: "Check 5: lock the phone, then ask for a fill"
    expected: "The fill refuses with vault_unavailable, and the tab never offers Start a new vault"
    why_human: "Keystore DEVICE_LOCKED behaviour needs a phone"
  - test: "Check 6: after the update, enroll a new fingerprint"
    expected: "Fills and tab operations keep working; only the tab's own fingerprint unlock turns off"
    why_human: "Enrollment invalidation is a platform behaviour"
  - test: "Check 7: with legacy per-entry entries left before the update, run the move"
    expected: "One fingerprint per entry and none to save; fsb.phone.vault.aes is deleted only after the move"
    why_human: "Needs a phone holding an earlier-vault install"
  - test: "Check 8: remove the screen lock"
    expected: "The tab says to set a screen lock, and fills answer vault_needs_screen_lock (or vault_unreadable on Android 12 to 14 once the key is gone)"
    why_human: "KeyguardManager.isDeviceSecure and key deletion are platform behaviour"
  - test: "Check 9: after the update, run Export, Show, Add, Edit, Delete, Import and Load groups"
    expected: "Export asks for the PIN and no fingerprint; the others ask for nothing"
    why_human: "UI flow on a phone"
  - test: "Check 10: touch the update prompt during a live agent session"
    expected: "The agent is not paused"
    why_human: "Accessibility touch events over System UI"
  - test: "Check 11: double tap Fill card during a live session"
    expected: "The card fills and the agent is not paused"
    why_human: "Window exit timing of the sheet"
  - test: "Check 12: Android 12 to 14, updated vault, remove then set the screen lock"
    expected: "Fills answer vault_unreadable before any sheet; the tab offers Start a new vault with neutral words and no screen-lock line"
    why_human: "Android 12 to 14 only"
  - test: "Check 13: Android 13 or 14, updated vault, Class 2 face unlock only"
    expected: "A fill answers vault_unavailable before any sheet, and fills after a PIN, pattern, password or fingerprint unlock"
    why_human: "Device with Class 2 face unlock"
  - test: "Check 14: vault not yet updated, enroll a new fingerprint"
    expected: "A fill answers vault_key_invalidated before any sheet"
    why_human: "Enrollment invalidation on a phone"
  - test: "Check 15: One UI, update prompt stops the control panel (RESEARCH A7)"
    expected: "Dismiss and unlock again: the prompt does not reopen by itself; the card's button opens it"
    why_human: "Samsung One UI only"
  - test: "Check 16: turn the screen off while the update prompt is open"
    expected: "The Locked tab says \"The screen closed, so nothing was updated.\""
    why_human: "Lifecycle on a phone"
  - test: "Check 17: send another call while a login fill is in flight"
    expected: "It is refused with words that name the vault fill, not the FSB app's screen"
    why_human: "Live bridge and a live fill"
---

# Quick task 261216-pn6: fill like FSB, fingerprint only at the Vault tab, and the approval sheet without Stop. Verification report

**Goal:** fill like FSB's extension. The fingerprint is asked only at the Vault tab (its PIN or optional fingerprint unlock, and the one-time update). Logins fill with no prompt. Cards keep the "Fill your card?" sheet with its 40 s deadline and 700 ms arm, then fill with no fingerprint. The approval sheet keeps only Decline and Allow. The vault key is wrapped by a Keystore key usable only while the phone is unlocked (`setUnlockedDeviceRequired`, gated by `isDeviceSecure`). An existing vault is updated once behind one fingerprint. `vault_update_pending` and `vault_needs_screen_lock` answer before any sheet opens. Export keeps its PIN-again step.

**Verified:** 2026-12-17T03:31:54Z, against HEAD `01773a8` in `/private/tmp/fsb-261216-pn6` (branch `quick-261216-pn6`, base `e65dc51`)
**Status:** human_needed. Every truth holds in code and in the test runs. The 17 phone checks in DEVICE-GAP were not run, because no device or adb is allowed.
**Re-verification:** No. This is the first verification.

## Goal achievement

### Observable truths

| # | Truth (PLAN must_haves) | Status | Evidence at HEAD |
|---|---|---|---|
| 1 | A version-2 vault's `fill_credential` fills with no prompt and no VaultActivity, and the audit row records consent "auto" | VERIFIED | `VaultController.begin()`: the login branch calls `open(fill)` (:121). `open` calls `VaultStore.runUnprompted(service, write = false` (:154), and that computes `operationCipher(app, write, allowPrompt = false)` on `fsb-vault` (VaultStore :514). The controller has no `authenticateVault`, `startActivity`, `CancellationSignal` or `Cipher` import. `audit()` gives "auto" when the fill is neither waiting nor approved (:279). `shell/VaultActivity.kt` and its manifest block are deleted. |
| 2 | Card: the sheet with its 40 s and 700 ms; after Fill card it fills with no fingerprint; the new card line; `confirmation_pending` and the audit's approved or declined unchanged | VERIFIED | `begin()` calls `gate.open("use_payment_method", ...)` (:113). `resolvePayment()` runs `consumeApproval` and `live(fill)`, then `fill.approved = true; open(fill)` (:128-131). `ConfirmationGate.kt` is unchanged (`OWN_DEADLINE_MS = 40_000L`). The sheet keeps `armAt = ... + 700` and `delay(700); armed = true`. The card line is "FSB fills the saved card on this phone. You decide whether to pay." Audit consent is still approved, declined, timeout or cancelled. |
| 3 | The approval sheet has exactly Decline and its confirm button, no Stop, and never calls `stopAgent`; Kill Switch, notification Kill and volume chord unchanged | VERIFIED | `ConfirmationActivity.kt` has 2 `Button(` calls, no `TextButton`, no `onStop` and no `stopAgent`. The only `stopAgent` line removed in the whole diff is the sheet's. `ConsentActivity.kt` is unchanged. The service diff touches only the touch block and the new words hook. Pinned by `ConfirmationGateTest.theApprovalSheetOffersOnlyDeclineAndItsConfirm`. |
| 4 | A version-1 vault answers `vault_update_pending`, and no screen lock answers `vault_needs_screen_lock`, before any card sheet; each reason ends with the owner's step; the server test asserts both | VERIFIED (review fix changed the mechanism, intent kept) | `handle()` holds the fill and starts `VaultStore.probeFill`. `begin()`, the only place a sheet opens, runs only when the probe returns null (:92-94). `probeCode` (VaultFillCheck) maps Biometric with no lock to `vault_needs_screen_lock` and otherwise to `vault_update_pending`. One exception: a version-1 key that a new enrollment invalidated answers `vault_key_invalidated` (review IN-08). Both reasons end with the exact owner step. `phone-refusal-words.test.ts` asserts the step in `entry.why` and in the formatted text. Node passes. |
| 5 | The one-time update: one prompt titled "Update the vault to work without a fingerprint" opens by itself on the first unlock; the order unwrap, create, wrap, verify, CAS commit, zero; the old alias kept while readable legacy entries remain, with a sweep later; a failed commit puts v1 back; a throwing legacy count still gives Updated; a dismissal leaves the card | VERIFIED | `VaultRewrap.run` follows that order, zeroes the key in `finally` and zeroes the check copy in `opensTo`. It calls `deleteOld` only when `!legacyLeft`, and `legacyLeft` defaults to true on a throw. `commitWrappedKeyIfStill` puts `old` back on false or a throw. `KeyUpdate` (VaultTab) opens `ops.updateKey {` from `LaunchedEffect(ops)` once per lock generation, and shows while `wrapKind == Biometric`. The sweep runs at tab load, after a move, after reset, and in `retireKeys`. JVM tests: `theUpdateWritesTheNewWrapBeforeTheOldKeyGoes`, `theOldKeyStaysWhileALegacyEntryNeedsItOrTheCountFails`, `aCommitWhoseDiskWriteFailsPutsTheVersionOneBlobBack`, `aCommitThatThrowsAfterMemoryChangedPutsTheVersionOneBlobBack`. |
| 6 | On a version-2 vault the tab's Show, Add, Edit, Delete, Import, Export and Load groups open no fingerprint, and Export still asks for the PIN first; the PIN, the fingerprint unlock and the legacy move prompts are unchanged; version 1 keeps per-operation prompts | VERIFIED | Every tab operation goes through `ops.operate` (VaultCards, VaultTab, VaultTransfer). `operate` sends `Ready && !prompt` to `unprompted`, which never calls `authenticateVault`. Version 1 still goes to `prompted`. Export runs `VaultLock.check` (PIN) before `exportWith`. `VaultLock.kt` and `VaultTabKey.kt` changed in comment lines only. The tab unlock prompt (VaultTab :689) and the move's per-entry prompts are unchanged. |
| 7 | A new vault is wrapped by `fsb.phone.vault.key` from its first write: AES-GCM-256, `setUnlockedDeviceRequired(true)`, no auth, made and used only while `isDeviceSecure()`, a fresh key round-tripped first, otherwise the tab says to set a screen lock, and no fallback | VERIFIED | `VaultKeyWrap.unlockedKey`: its first statement is `if (!secure(context)) throw NoScreenLockException()`. The file has one `KeyGenParameterSpec.Builder(UNLOCKED_ALIAS` with GCM, no padding, 256 and `.setUnlockedDeviceRequired(true)`, and no `setUserAuthentication` or StrongBox anywhere. `roundTrips(made)` runs, and on failure the code deletes the alias and throws. The Wrap branch uses `wrapOperation`, so a first write is version 2. A first write also proves its wrap opens before commit (review IN-03). With no screen lock, the tab shows `VaultCopy.NO_SCREEN_LOCK`. |
| 8 | A locked phone answers `vault_unavailable` and never offers a new vault; only Keystore lock errors map to DeviceLocked (UserNotAuthenticatedException, API 33+ ERROR_USER_AUTHENTICATION_REQUIRED); other errors are unreadable; only a gone v2 key offers a new vault, with neutral words; Forgot PIN, Delete vault and Start a new vault delete the unlocked key | VERIFIED (review fix made it stricter) | `keyFailure()` maps `UserNotAuthenticatedException` to DeviceLocked. It maps `InvalidKeyException` to DeviceLocked only when `deviceLocked()` finds API 33+ and an `android.security.KeyStoreException` cause carrying `ERROR_USER_AUTHENTICATION_REQUIRED`. Everything else is Unreadable. After review WR-01, `UnrecoverableKeyException` on v2 is Unreadable, not lost. `unlockedKeyGone()` uses `getKey` only. `blocked()` and `live()` refuse a locked phone with `vault_unavailable`. `PANEL_TITLE_LOST` does not name a fingerprint. `resetVault` and `retireKeys` call `deleteUnlockedKey()`. |

**Score:** 8/8 truths verified.

### Required artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `vault/VaultRewrap.kt` | WrapKind, kindOf, sweepDue, Ports, Result, run, pure | VERIFIED | 134 lines with no `android.` import. Used by VaultStore (`VaultRewrap.run(rewrapPorts(`, `sweepDue`, `kindOf`). |
| `vault/VaultKeyWrap.kt` | both aliases, the unlocked spec, the gate, the versioned wrap, the probe | VERIFIED | `setUnlockedDeviceRequired(true)`, `isDeviceSecure`, `.put("v", 2)`, `unlockedKeyGone`. |
| `vault/VaultStore.kt` | operationCipher(allowPrompt, no default), runUnprompted, updateCipher, updateKey, sweepOldKey, KeyStep.Blocked, commitWrappedKeyIfStill | VERIFIED | All present. The plan has no default gate (`allowPrompt: Boolean =`), and it is absent. `probeFill` was added by a review fix. |
| `shell/VaultScreenOps.kt` | no prompt on v2; updateKey behind one prompt | VERIFIED | `private fun <T : Any> unprompted(` (the orchestrator's corrected grep matches). `fun updateKey(` and `VaultStore.updateKey(activity, authenticated)` are present. |
| `shell/VaultTab.kt` | update card, screen-lock line, StatusReaders.wrapKind and screenLock, tab-load sweep | VERIFIED | `KeyUpdate`, `VaultCopy.UPDATE_TITLE`, `ops.updateKey {`, `VaultStore.sweepOldKey(context)`. |
| `vault/VaultController.kt` | fills with no prompt; pre-sheet refusals | VERIFIED | `VaultStore.runUnprompted(service, write = false`. The pre-sheet refusals now run through `probeFill` (see truth 4). |
| `act/ResultWords.kt` | words for both codes | VERIFIED | `"vault_update_pending" to Words(` and `"vault_needs_screen_lock" to Words(`. |
| `shell/ConfirmationActivity.kt` | Decline and confirm only | VERIFIED | It has the card sentence and two Buttons. |
| `test/.../vault/VaultRewrapTest.kt` | order, kindOf, sweepDue, spec and gate pins | VERIFIED | 22 tests, all passing. |

`gsd-sdk query verify.artifacts`: 9/9 passed.

### Key link verification

| From | To | Via | Status |
|---|---|---|---|
| VaultController.kt | VaultStore.runUnprompted | `open(fill)` from `begin()` (login) and `resolvePayment()` after `consumeApproval` (card) | WIRED |
| VaultStore.kt | operationCipher | `operationCipher(app, write, allowPrompt = false)` inside `executor.execute` | WIRED |
| VaultTab.kt | VaultScreenOps.updateKey | `ops.updateKey {` in `KeyUpdate`, from `LaunchedEffect(ops)` and the button | WIRED |
| VaultScreenOps.kt | VaultStore.updateKey | `VaultStore.updateKey(activity, authenticated)` in `promptUpdate` | WIRED |
| VaultStore.kt | VaultRewrap.run | `VaultRewrap.run(rewrapPorts(` in `updateKey` | WIRED |
| VaultStore.kt | commitWrappedKeyIfStill | `rewrapPorts.commitIfStill` | WIRED |
| VaultKeyWrap.kt | KeyguardManager.isDeviceSecure | `secure(context)`, the first statement of `unlockedKey` | WIRED |
| ResultWords.kt | phone-refusal-words.test.ts | the test reads the table and asserts each step | WIRED |

`gsd-sdk query verify.key-links` reported 2/8. The six misses are the tool's own fault: it doubles the backslashes in the YAML patterns, so it reads `VaultStore\\.runUnprompted\\(` and reports "Invalid regex" or "not found". Each pattern, run as the plan intends with `grep -E`, matches exactly once. The links are wired.

### Data-flow trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| VaultTab `KeyUpdate` | `status.wrapKind`, `status.screenLock` | `statusReaders` returns `VaultStore.wrapKind(context)` (the prefs blob through `kindOf`) and `VaultStore.screenLock(context)` (`isDeviceSecure`) | Yes | FLOWING |
| VaultController `open` | `FillValues` | `runUnprompted` runs `VaultSequence.run` over the opened KDBX file | Yes | FLOWING |
| Fill refusal code | probe code | `probeFill` reads wrapKind, screenLock and `biometricInvalidated`, and runs `operationCipher` on `fsb-vault` | Yes | FLOWING |

### Behavioral spot-checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Android unit suite and assemble | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` (JDK 17) | BUILD SUCCESSFUL, 44 tasks run. 101 suites, 1051 tests, 0 failures, 0 errors, 1 skipped (the existing `LanInteropTest`). Result files are stamped 03:28Z, from this run. | PASS |
| Forbidden scan | `node check-forbidden.mjs` (also a dependency of the test task) | "forbidden scan clean (12 needles)" | PASS |
| Server tests | `node --import tsx --test test/*.test.ts` | 46 suites, 465 tests, 465 pass, 0 fail (Node v25.9.0) | PASS |
| Server types | `npx tsc --noEmit -p .` | exit 0 | PASS |
| Suites this task touched | test-results XML | VaultRewrapTest 22, VaultSafetyTest 30, VaultSequenceTest 32, VaultTabSourceTest 23, ResultWordsTest 14, ConfirmationGateTest 10, SettingsWiringTest 10, AuditLogTest 15, VaultRecoveryTest 8, VaultTabKeyTest 5, VaultStatusTest 5, all with 0 failures | PASS |

### Probe execution

Step 7c skipped. The task declares no `probe-*.sh`, and none is part of its verification.

### Rule scans over `git diff e65dc51..HEAD`

| Rule | Result |
|---|---|
| No added "data"+"Sync" | 0 hits, in the whole diff and outside `.planning` |
| No added QUERY_ALL_PACKAGES | 0 outside `.planning`. Inside it, 3 hits, all rule text in CONTEXT, PLAN and RESEARCH ("No QUERY_ALL_PACKAGES"), not a use. |
| No emoji | 0 in the diff and 0 in the uncommitted task docs |
| No commit trailers | 0 Co-Authored-By and an empty `%(trailers:only)` over all 28 commits. Every subject matches `(feat|fix|test|docs)(quick-261216-pn6): ` |
| `OverlayBadge.kt` unchanged | `git diff --quiet` passes, both committed and in the working tree |
| Secrets rule equals CONTEXT D-09 | Line 19 of `CLAUDE.md` and line 75 of `.planning/PROJECT.md` are both, byte for byte: "- **Secrets**: Raw secrets never traverse the WebSocket bridge. The vault key is wrapped by a Keystore key usable only while the phone is unlocked, and the PIN or fingerprint guards the Vault tab. The model sees ids and masked metadata only." Each file has 1 line removed and 1 added. |
| Also untouched | `build.gradle.kts`, `vendor/fsb/mcp/src/errors.ts`, `vendor/fsb/mcp/package.json`, `ConsentActivity.kt`, `ConfirmationGate.kt` |
| Unit A regions | The service's window-state stop and `no_go` lines, the controller's `accessCode`/`noteRefusal`, and `appAllowed`: 0 changed lines |
| Hard-rule greps | No `negative`/`USE_PIN` in ScreenOps or Controller. No `VaultLock`/`VaultTabKey` in the six store files. No forbidden calls or names in the shell `Vault*.kt` files |
| Debt markers | No TBD, FIXME, XXX, TODO, HACK or PLACEHOLDER on any added line. No `Log.`, `println` or `printStackTrace` added |

### Requirements coverage

| ID | Description (CONTEXT) | Status | Evidence |
|---|---|---|---|
| D-01 | Sheet keeps Decline and Allow, no Stop, source test | SATISFIED | Truth 3 |
| D-02 | Biometrics only at the tab's door; Export keeps its PIN | SATISFIED | Truths 1, 2 and 6 |
| D-03 | New unlocked-device key, no fallback, new vault on it | SATISFIED | Truth 7 |
| D-04 | One-time move behind one fingerprint, card offers it again, `vault_update_pending` | SATISFIED | Truths 4 and 5 |
| D-05 | Logins fill silently, consent "auto" | SATISFIED | Truth 1 |
| D-06 | Cards ask on the sheet, then fill with no fingerprint | SATISFIED | Truth 2 |
| D-07 | VaultActivity, its manifest entry and its pins removed | SATISFIED | The file is deleted, the manifest block is gone, and only history comments and negative test asserts still name it |
| D-08 | `vaultApproval` removed, `tabPrompt` kept | SATISFIED | Service touch block |
| D-09 | Words and records | SATISFIED | parity-tools has no "biometric" (and a test checks every description), plus the Secrets rule, the REQUIREMENTS notes, the README passages and the DEVICE-GAP section |
| D-10 | Listed tests updated, new tests | SATISFIED | All named suites changed and pass. The new tests exist: key spec, rewrap order, login and card with no prompt, pre-sheet codes, sheet with no Stop |
| A-01 | Old alias outlives readable legacy entries; idempotent sweep | SATISFIED | Truth 5 |
| A-02 | `"v":2` field and the step order on ports | SATISFIED | Truth 5 and `kindOf` |
| A-03 | `isDeviceSecure` before create, update and every unwrap; `vault_needs_screen_lock`; tab sentence | SATISFIED | Truths 4 and 7 |
| A-04 | A locked phone is not a lost key | SATISFIED | Truth 8 |
| A-05 | Neutral v2 recovery words; v1 enrollment words kept | SATISFIED | `PANEL_TITLE_LOST`, and `vault_key_invalidated` kept |
| A-06 | Explicit update only; v1 tab operations keep their prompt | SATISFIED | `operate` never rewraps |
| A-07 | v1 answers before any card sheet | SATISFIED | `probeFill` runs before `begin()` |

No orphaned requirements. All 17 IDs appear in the PLAN's `requirements` field.

### Plan gates a review fix changed on purpose (judged against intent)

| Gate or literal | Changed by | Judgement |
|---|---|---|
| `grep -qF 'return failure("vault_update_pending")'` (and the screen-lock twin) in VaultController | `409214e` (B WR-02) moved both refusals into the vault-thread `probeFill`. `VaultSafetyTest` now asserts that the old lines are absent. | Intent kept and widened. Both still answer before any sheet, and so do a lost or unknown-version key and a Class 2 face unlock. |
| "answers vault_update_pending to every fill" | `409214e` (B IN-08): a v1 key invalidated by a new enrollment answers `vault_key_invalidated` | Intent kept. The update cannot run over an invalidated key, so the old words were wrong for that case. |
| "Only a missing or unrecoverable fsb.phone.vault.key ... offers a new vault" | `79c4426` (A WR-01): `UnrecoverableKeyException` on v2 is Unreadable | Stricter than the literal. It serves A-04 better, since a Keystore failure never offers a vault for deletion. |
| `grep -qF 'Export .kdbx asks for the PIN again, never a fingerprint' README.md` | `8825584` (B IN-01) reworded it to "with no fingerprint once the vault is updated" | Intent kept. Export still asks for the PIN, and the old sentence was false on a v1 vault. |
| Task 4 committed-path allow-list | `BridgeClient.kt` and `ResultWordsTest.kt` (B IN-06, the `VAULT_FILL` words) and `VaultImportTest.kt` (A IN-03, a new `VaultPorts` member) | Acceptable. Each is a review fix with its own test. |
| DEVICE-GAP "ten checks" | `50ac0b4` added checks 11 to 17 | Acceptable. It is an append, with 0 lines deleted. |

### Anti-patterns and notes

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| `act/ResultWords.kt` | `vault_unavailable` entry | The plan said "Do not touch vault_unavailable's words (Unit A's area)". Review fix `409214e` reworded them (face unlock, and PIN, pattern, password or fingerprint). | Info | No effect on the goal. When Unit A (261216-pn4) lands, expect a rebase conflict on this entry, and keep both intents. |
| `vault/VaultStore.kt` | ~:757 | The `VaultEntryRules` object KDoc was reworded (`e8f1f9a`). `appAllowed` and its KDoc are untouched. | Info | It sits next to Unit A's region, so a possible rebase conflict. |
| `CLAUDE.md` | :69, :161 | B IN-02 was skipped. The stack rows still name `setUserAuthenticationRequired` and `BiometricPrompt.CryptoObject` for the vault key. | Info (not counted as a gap) | Outside D-09's scope, by the orchestrator's instruction. REVIEW-FIX has the proposed wording for the owner. |
| SUMMARY frontmatter | `commits:` | It lists only the 9 task commits, not the 17 review-fix commits. | Info | Bookkeeping only. All 17 hashes in REVIEW-FIX exist on the branch. |
| `PhoneAccessibilityService.kt` | `privateSurfaceWords` | During a card sheet a refused call gets VAULT_FILL words; it had OWN_SCREEN words before. The code is still `confirmation_pending`. | Info | The KDoc says this is intended. Truth 2 (the `confirmation_pending` code) holds. |

No blocker anti-patterns.

### Human verification required

These are the 17 checks in the 261216-pn6 section of `android/DEVICE-GAP.md`. None was run: there was no phone, no emulator and no adb, by rule. Checks 1 to 5 also cover the owner plan's Verification 3 items for Unit B.

1. **Check 1, sheet buttons.** Open any approval sheet. It shows only Decline and its confirm button, with no Stop.
2. **Check 2, silent login fill.** On an updated vault, `fill_credential` fills with no prompt.
3. **Check 3, card fill.** `use_payment_method` shows "Fill your card?", Fill card arms after 700 ms, and the card then fills with no fingerprint.
4. **Check 4, one-time update.** A version-1 vault asks once in the tab, "Update the vault to work without a fingerprint", then never again. Dismissing it leaves the card, and its Update vault button works.
5. **Check 5, locked phone.** A fill on a locked phone answers `vault_unavailable`, with no new-vault offer.
6. **Check 6, new enrollment after the update.** Fills and tab operations are unaffected. Only the tab's own fingerprint unlock turns off.
7. **Check 7, legacy move.** One fingerprint per entry and none to save. The old key goes only after the move.
8. **Check 8, no screen lock.** The tab says to set one, and fills answer `vault_needs_screen_lock`.
9. **Check 9, tab operations after the update.** Export asks for the PIN only. Show, Add, Edit, Delete, Import and Load groups ask for nothing.
10. **Check 10.** A touch on the update prompt during a live session does not pause the agent.
11. **Check 11.** A double tap on Fill card fills the card and does not pause the agent.
12. **Check 12, Android 12 to 14.** Remove the screen lock and set it again. Fills answer `vault_unreadable` before any sheet, and the tab offers Start a new vault with neutral words.
13. **Check 13, Class 2 face unlock on Android 13 or 14.** A fill answers `vault_unavailable` before any sheet.
14. **Check 14, v1 vault after a new enrollment.** A fill answers `vault_key_invalidated` before any sheet.
15. **Check 15, One UI.** If the update prompt stops the control panel (RESEARCH A7), it does not reopen by itself on the next unlock.
16. **Check 16, screen off during the update prompt.** The tab says "The screen closed, so nothing was updated."
17. **Check 17, a call during a login fill.** It is refused with words that name the vault fill.

### Gaps summary

No gaps. Every must-have truth, artifact and key link holds at HEAD `01773a8`. Neither the SUMMARY nor REVIEW-FIX was taken as evidence: each was checked against the code and the test runs.

- **Fill path.** It now has no prompt anywhere. The controller holds no cipher, and `VaultActivity` is gone.
- **Approval sheet.** It is down to two buttons.
- **Key layer.** It uses the unlocked-device key behind `isDeviceSecure`, with a crash-safe, tested one-time update.
- **Tests.** Gradle (1051 tests) and node (465 tests) pass with 0 failures, and `tsc` is clean.

The review fixes knowingly changed six plan literals. Each one keeps or tightens the goal's intent, so none is a gap. The status is `human_needed` only because the 17 phone checks above cannot run without a device.

---

_Verified: 2026-12-17T03:31:54Z_
_Verifier: Claude (gsd-verifier)_

## Addendum after review round 2 (orchestrator, 2026-12-16)

This verification ran at `01773a8`. After it, the re-review (REVIEW-2) was fixed in `9b81121`..`74a46a6`:
- a version-1 vault whose old key is missing counts as lost;
- a tab prompt answered after the tab locked runs nothing;
- an untested new key is dropped when its wrap fails;
- a first write's failed key commit is taken back out of memory;
- the pre-sheet check refuses a missing, empty or oversized file;
- the `vault_key_invalidated` and `vault_unreadable` reasons end with the owner's step.

These fixes tighten the must-haves and remove none of them. The fixer ran both full suites at `74a46a6`: Gradle 101 suites, 1055 tests, 0 failures, 1 skipped; the server 465/465, with `tsc` clean. The orchestrator re-runs both suites on the combined tree before landing. DEVICE-GAP checks 18 and 19 cover the new behaviour on a phone.

WR-02 is recorded and not fixed: a bare `UnrecoverableKeyException` on the old biometric key still counts as invalidated, as 261216-cvu chose. The status stays human_needed.

### Combined tree after the rebase onto 261216-pn4 (orchestrator, 2026-12-16)

- The rebase conflicted only in `android/DEVICE-GAP.md` (both sections kept, pn4 first) and in `act/ResultWords.kt`'s `vault_unavailable` entry (pn4's face-unlock clause and pn6's ending on the owner's step, merged into one reason).
- `b01f14d` removed the vault's dead `no_go` mapping: `VaultController.accessCode` now returns `AppAccess.answer(app)` as it is.
- At `b01f14d`: `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` passed with 105 suites, 1098 tests, 0 failures, 1 skipped (`LanInteropTest`), and a clean forbidden scan. `node --import tsx --test test/*.test.ts` passed 466/466 and `npx tsc --noEmit -p .` is clean.
- Across `e65dc51..b01f14d` no commit carries a trailer, no added line holds the forbidden foreground-service word or adds QUERY_ALL_PACKAGES outside rule text, and `OverlayBadge.kt` is untouched.
