---
quick_id: 261216-pn6
status: complete
verification: human_needed
date: 2026-12-16
subsystem: android-vault
tags: [vault, keystore, unlocked-device-key, one-time-update, fills, approval-sheet, tool-descriptions]
base: e65dc51
commits:
  - "f491291 feat(quick-261216-pn6): wrap the vault key with an unlocked-device key and move an existing vault to it once"
  - "fd55403 feat(quick-261216-pn6): run the Vault tab's operations with no fingerprint once the vault is updated, and offer the update in the tab"
  - "808c3ec feat(quick-261216-pn6): keep only Decline and the confirm button on the approval sheet"
  - "ff249f9 feat(quick-261216-pn6): word the vault update and screen-lock refusals with the owner's step in their reason"
  - "0ef7ad0 feat(quick-261216-pn6): fill logins with no prompt and cards after their sheet with no fingerprint, and remove the fill's prompt screen"
  - "2516940 feat(quick-261216-pn6): drop biometric from the phone tool descriptions"
  - "38ab802 docs(quick-261216-pn6): say the vault key works while the phone is unlocked and the PIN or fingerprint guards the Vault tab"
  - "f3f0368 docs(quick-261216-pn6): record the fills without a fingerprint and the one-time vault update in the device gap, with ten checks for a phone"
  - "97ba0ca docs(quick-261216-pn6): say in the vault comments that an updated vault needs no fingerprint and a vault not yet updated asks once per operation"
---

# Quick task 261216-pn6: fill like FSB, fingerprint only at the Vault tab, and the approval sheet without Stop

## For the owner

- The vault key now has two Keystore keys. The old one, `fsb.phone.vault.aes`, needs a fingerprint every time. The new one, `fsb.phone.vault.key`, needs none and works only while the phone is unlocked and has a screen lock (a PIN, pattern or password). The stored key carries a version field: `"v":2` means the new key wraps it, and no `"v"` means the old one does. The app reads the version from that field, never from which key happens to exist.
- A brand-new vault uses the new key from its first save. An existing vault moves to it once, behind one fingerprint, when you update it in the Vault tab. Until then the vault works as it does today. (The update card and its prompt come in Task 2.)
- The old key stays on the phone while any entry from the earlier, per-entry vault can still be read with it. It is deleted only once none is left. If deleting it fails, or the app stops before it runs, a later clean-up deletes it.
- If the update's save to disk fails, the old version-1 key is put back before the app reports the failure. Memory and disk then both show version 1, so nothing deletes the old key the vault still needs.
- Forgot PIN, Delete vault and Start a new vault also delete the new key. A new vault then makes and tests a fresh key on its first save, and never reuses one nothing tested.
- A phone with no screen lock gets no new key, and nothing falls back to a key that works while the phone is locked. The tab will say to set a screen lock.
- Agent fills still go through today's fingerprint path until Task 3 rewires them. The refusal for a vault that has not been updated (`vault_update_pending`) and the one for a phone with no screen lock (`vault_needs_screen_lock`) arrive in Task 3.
- Android 12 to 14 caveats, from Android's own documentation:
  - removing the screen lock deletes the new key, so an updated vault is lost with it;
  - unlocking with a Class 2 face unlock, which is the default face unlock on many phones, does not re-authorize the key, so fills fail until a PIN, pattern, password or fingerprint unlock.

  Android 15 and later fixed both. Your S24 Ultra is on Android 17.
- Below Android 13 (API 33), a Keystore "device locked" error that is not a `UserNotAuthenticatedException` reads as "unreadable", not "locked", because its code is not public there. Either way it never counts as a lost key, so a locked phone never offers "Start a new vault".
- (Task 2) The update card. If your vault is not yet updated, the unlocked Vault tab shows an orange card under "FSB asks for your PIN again..." called "Update the vault to work without a fingerprint", with an "Update vault" button.
  - The card opens its one fingerprint prompt by itself once per unlock, after the tab's own fingerprint prompt has closed.
  - If you cancel, the tab says "Not updated. The tab offers the update again.", and the prompt does not open by itself again until the next unlock. The button still opens it.
  - When the update succeeds the tab says "Vault updated. It works without a fingerprint now." and the card goes. Any error it cannot name reads "The vault could not be updated. Nothing changed."
  - With no screen lock, the card is replaced by one line: "Set a screen lock (a PIN, pattern or password) in Android settings to use the vault."
- (Task 2) The tab's operations on an updated vault. Show, Add, Edit, Delete, Import, Export and Load groups ask for no fingerprint once the tab is unlocked. Export still asks for your PIN first. On a vault not yet updated, each still asks for one fingerprint, as today, until you update.
- (Task 2) If an updated vault's key is lost (on Android 12 to 14, removing the screen lock deletes it), the recovery panel's title no longer blames a fingerprint enrollment. It reads "The vault's key is no longer on this phone, for example after its screen lock was removed."
- (Task 2) The approval sheet keeps only Decline and its confirm button (Allow, Send or Fill card). The small Stop in its corner is gone, so a tap on the sheet can no longer end the pairing. The Kill Switch, the notification's Kill and the volume chord still do. A card's sheet now reads "FSB fills the saved card on this phone. You decide whether to pay."
- (Task 3) Fills now work like FSB's extension. A login fills with no fingerprint. A card still opens its "Fill your card?" sheet, with the same 40 s and "Fill card" armed after 700 ms, and after you tap Fill card it fills with no fingerprint. The screen that showed "Waiting for biometric approval" is gone.
- (Task 3) A fill on a vault not yet updated answers `vault_update_pending`, and a fill on a phone with no screen lock answers `vault_needs_screen_lock`. Both answer before any sheet opens, so you never approve a card that then cannot fill. The server prints a vault code's reason and drops the phone's hint, so each reason ends with your step: "Ask the owner to open the Vault tab in the FSB app on the phone and follow what it shows." and "Ask the owner to set a screen lock, a PIN, pattern or password, in the phone's Android settings."
- (Task 3) A fill on a locked phone answers `vault_unavailable`, never a lost key. A lost, refused or missing key answers `vault_unreadable`, whose words send you to the Vault tab, where the recovery panel shows.
- (Task 3) Fills no longer send `vault_key_invalidated`: a vault with the old key answers `vault_update_pending` first. Its entry stays in the words table, with its enrollment words, for an older phone build that still sends it. `vault_not_unlocked` stays in the table for the same reason.
- (Task 3) Rebase conflicts to expect when this branch lands beside the other two:
  - `PhoneAccessibilityService.kt`'s touch block. j18 rewrites the `if` right above it, and Unit A removes the window-state stop right below it. Keep all three edits.
  - `AndroidManifest.xml`. j18 adds two activities right above the removed `VaultActivity` entry. Keep j18's two and drop the `VaultActivity` entry.
  - `ScreenOrientationTest` and `ScreenCaptureTest`. j18 edits both. Drop `VaultActivity` from their lists. The secure list becomes `VaultTab.kt` plus whatever j18 adds.
- (Task 4) The tool descriptions your agents read changed: `fill_credential` is now "Fill the foreground app’s login on the phone. The secret never leaves the phone." and `use_payment_method` ends "on the phone after the owner approves it there." Your Homebrew global install, which the seven MCP clients run, shows them only after its refresh (memory "owner-global-fsb-install"). Until then they still say "after biometric approval".
- (Task 4) CLAUDE.md's Secrets rule, and the same rule in `.planning/PROJECT.md`, is now D-09's sentence. CLAUDE.md's stack rows still describe the old key: the AndroidX biometric row ("Vault unlock"), the `androidx.biometric:biometric` row ("Biometric unlock of a Keystore key") and the Android Keystore row that names `setUserAuthenticationRequired`. D-09 changed only the Secrets rule, so they were left for your say. The biometric library is still used, by the tab's unlock, its switch, the one-time update and the legacy move.
- (Task 4) `android/DEVICE-GAP.md` has a new 261216-pn6 section at its end, with ten checks for a phone, none run. Unit A (261216-pn4) and j18 also append at the end of that file, so whichever lands second meets a conflict there. Keep every section, in landing order. The README edits are the two passages only (the `fill_credential` row and the Vault paragraph), apart from the lines Unit A and j18 change.
- (Task 4) After this lands, refresh the memory note `phone-vault-is-kdbx.md`. A fingerprint is now asked only in the Vault tab: its unlock, its switch, the one-time update and the legacy move's per-entry reads, plus each operation on a vault not yet updated. Logins fill with no prompt. Cards fill after their sheet with no fingerprint. The vault key works only while the phone is unlocked and has a screen lock.

## Task 1

The new key, the version field, the screen-lock gate, the rewrap with its ports, the sweep, and the minimal arms the tab's operations need to compile.

**Commit:** `f491291` `feat(quick-261216-pn6): wrap the vault key with an unlocked-device key and move an existing vault to it once` (code and tests together, no trailer).

**Files:**
- New: `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRewrap.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRewrapTest.kt`.
- Changed: `vault/VaultKeyWrap.kt` (rewritten), `vault/VaultStore.kt`, `vault/VaultSequence.kt`, `vault/VaultRecovery.kt` (KDoc only), `vault/PhoneVault.kt` (one line), `vault/VaultController.kt` (one line), `shell/VaultScreenOps.kt` (the minimal arms).
- Tests changed: `vault/VaultSafetyTest.kt`, `vault/VaultRecoveryTest.kt`, `vault/VaultTabKeyTest.kt`, `shell/VaultStatusTest.kt`, `shell/VaultTabSourceTest.kt`.

**Test counts** (from `android/app/build/test-results/testDebugUnitTest`, after the plan's verify line ran exactly as written with `--rerun-tasks`; `:app:assembleDebug` was green in the same run, and the forbidden scan was clean with 12 needles):
- 101 suites, 1038 tests, 0 failures, 0 errors, 1 skipped. The skip is the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`, which this task does not touch.
- Suites this task touched: VaultRewrapTest 18 (new), VaultSafetyTest 25, VaultRecoveryTest 8, VaultTabKeyTest 5, VaultStatusTest 5, VaultTabSourceTest 23, all passing. VaultSequenceTest 30 still passes unchanged.
- No node tests were run: Task 1 touches no server file.
- Verify line: pass (exit 0).

**Public names as committed** (all match the plan's `<interfaces>`):
- `vault/VaultRewrap.kt`: `internal enum class WrapKind { None, Biometric, Unlocked, Unknown }`; `NoScreenLockException`; `VaultKeyLostException`; `VaultKeyRefusedException(cause: Throwable? = null)`; `internal object VaultRewrap` with `kindOf(text: String?): WrapKind`, `sweepDue(kind: WrapKind, legacyLeft: Boolean): Boolean`, `interface Ports` (storedText, unwrapOld, createNew, wrapNew, unwrapNew, commitIfStill, legacyLeft, deleteOld), `enum class Result { Updated, NotPending, NoScreenLock, Refused, Failed }`, and `run(ports: Ports): Result`.
- `vault/VaultKeyWrap.kt`: private `BIOMETRIC_ALIAS = "fsb.phone.vault.aes"` and `UNLOCKED_ALIAS = "fsb.phone.vault.key"`; `WRAP_AAD` unchanged; `secure(context)`, `kind(prefs)`, `biometricKey()`, `unlockedKey(context, create)`, `wrapOperation(context)`, `unwrapOperation(context, prefs)`, `unwrapBlob(context, blob)`, `wrap(cipher, vaultKey)` (always `{"v":2,...}`), `unwrap(cipher, prefs)` (unchanged), `biometricInvalidated()`, `invalidated(prefs)`, `replaceUnlockedKey(context)`, `deleteUnlockedKey()`, `deleteBiometricKey()`. `key(create)` and `replaceKey()` are gone.
- `vault/VaultSequence.kt`: `VaultFailure { Unreadable, KeyRace, OpError, NoKey, UpdatePending, NoScreenLock, DeviceLocked, KeyLost, KeyRefused }`. `run` is unchanged.
- `vault/VaultStore.kt`: `KeyStep.Ready(cipher, wrapping, prompt)`, `KeyStep.Refused`, `KeyStep.Blocked(failure)`; top-level `internal fun commitWrappedKeyIfStill(prefs, old, blob)`; on `VaultStore`: `wrapKind(context)`, `screenLock(context)`, `operationCipher(context, write, allowPrompt)` (no default), `runUnprompted(context, write, op, done)`, `updateCipher(context)`, `updateKey(context, authenticated, done)`, `sweepOldKey(context)`. Private helpers: `classified`, `deviceLocked`, `legacyLeft`, `retireKeys` (was `replaceKey`), `sweepNow`, `rewrapPorts`. `run` is unchanged apart from its KDoc.
- `shell/VaultScreenOps.kt`: `operate` calls `operationCipher(activity, write, allowPrompt = true)`; `prompted` sends `KeyStep.Refused` to `stopped(VaultFailure.NoKey, verb)` and `KeyStep.Blocked` to `stopped(step.failure, verb)`; `stopped` has one sentence per `VaultFailure`. Nothing else in `operate` changed, so every tab operation still opens its prompt.

**How the security rules are met:**
- The unwrapped vault key exists only on the `fsb-vault` thread: inside `VaultSequence.run` for operations (`runUnprompted` computes the key step on that thread too), and inside `VaultRewrap.run` for the update. `VaultRewrap.run` zeroes the old key in its `finally`, and zeroes the check copy from `unwrapNew` before it answers. The round-trip probe in `unlockedKey` zeroes its throwaway arrays.
- Nothing is logged. No `Log.`, `println` or `printStackTrace` was added.
- `unlockedKey` checks `secure(context)` (`KeyguardManager.isDeviceSecure`) as its first statement. `classified` checks `screenLock` before any key work. `updateCipher` checks it first as well.
- The rewrap order is unwrap old, create new, wrap new, verify by unwrapping, one compare-and-set commit, zero, then delete the old alias only when `legacyLeft` is false. `commitWrappedKeyIfStill` puts `old` back when the blob's `commit()` answers false.
- Only `UserNotAuthenticatedException`, and on API 33+ an `InvalidKeyException` whose cause is an `android.security.KeyStoreException` with `numericErrorCode == ERROR_USER_AUTHENTICATION_REQUIRED`, map to `DeviceLocked`. Only `VaultKeyLostException`, `KeyPermanentlyInvalidatedException` and `UnrecoverableKeyException` map to `KeyLost`. Any other error is `Unreadable`. The version-2 probe in `invalidated(prefs)` calls `getKey` only and never builds a `Cipher`.

**Checks made beyond the plan's tests:**
- Mutation check: with the put-back line removed from `commitWrappedKeyIfStill`, `aCommitWhoseDiskWriteFailsPutsTheVersionOneBlobBack` fails. The line was then restored.
- `commitWrappedKeyIfStill` and `VaultKeyWrap.wrap` both load and run on the JVM, so neither fell back to a source pin.

### Deviations

1. **[Rule 3 - Blocking] `VaultSafetyTest.aStructureNestedTooDeepIsARefusalOnEveryParseAndEncodePathNotACrash` counted one `catch (_: StackOverflowError)` in `VaultStore.kt`.** The plan has `runUnprompted` copy `run`'s three catch arms, which makes the count 2. The pin now expects 2 and also checks that each of `run` and `runUnprompted` holds one. The file is in Task 1's list.
2. **[Rule 3 - Blocking] `JSONObject.keySet()` does not compile in unit tests.** The test compile classpath sees Android's `org.json` stub, which has no `keySet`. `VaultRewrapTest` reads the keys through `keys()` instead.
3. **Small additions within the plan's intent, not departures:**
   - `kindOf` reads Unlocked only for an integer `"v"` equal to 2. A string `"2"`, `2.5` and `null` are Unknown, because `optInt` would have read `2.5` as 2.
   - In `VaultRewrap.run`, a `storedText()` that throws gives Failed. A `wrapNew` that throws gives Refused, or NoScreenLock if it is a `NoScreenLockException`. A `commitIfStill` that throws counts as a failed commit and gives Failed.
   - `wrapOperation` throws `VaultKeyRefusedException` rather than using `!!` on `unlockedKey(context, create = true)`. That call cannot return null; if it ever did, the classifier would still read it as a refused key, not a crash.
   - `unwrapOperation` reads the stored text once, then picks the key and the IV from that same text.

### Notes for later tasks and the reviewer

- Between this commit and Task 2, a brand-new vault, which is now version 2, still opens one prompt per tab operation, over a key that needs none. Task 2 removes that prompt. Agent fills keep today's prompt path through `allowPrompt = true` until Task 3.
- As the plan specifies, an `UnrecoverableKeyException` from the Keystore reads as a lost key, and the tab then offers a new vault behind its confirmation dialog. The version-1 probe already reads it this way. If a vendor Keystore ever throws it for a passing failure, the owner would see the new-vault offer for a vault that is not actually lost.
- `VaultTab.kt` and `VaultCopy.kt` are unchanged. The update card, `StatusReaders.wrapKind` and `screenLock`, and the tab-load sweep are Task 2's.

## Self-Check: PASSED

- Commit `f491291` exists on `quick-261216-pn6`, with no trailer.
- `VaultRewrap.kt`, `VaultRewrapTest.kt` and this SUMMARY exist.
- The only uncommitted path is this SUMMARY, under `.planning`, and it is left for the orchestrator.

## Task 2

The tab with no prompt on version 2, the copy, the one-time update card, and the approval sheet without Stop.

**Commits** (code and tests together, no trailer):
- `fd55403` `feat(quick-261216-pn6): run the Vault tab's operations with no fingerprint once the vault is updated, and offer the update in the tab` (steps 1 to 3).
- `808c3ec` `feat(quick-261216-pn6): keep only Decline and the confirm button on the approval sheet` (step 4).

**Files:**
- `fd55403`: `shell/VaultScreenOps.kt`, `shell/VaultTab.kt`, `shell/VaultCopy.kt`; tests `vault/VaultSafetyTest.kt`, `vault/VaultRecoveryTest.kt`, `shell/VaultStatusTest.kt`, `shell/VaultTabSourceTest.kt`.
- `808c3ec`: `shell/ConfirmationActivity.kt`; test `safety/ConfirmationGateTest.kt`.

**Test counts:** these come from `android/app/build/test-results/testDebugUnitTest`, after the verify line ran with `--rerun-tasks`. `:app:assembleDebug` was green in the same run, and the forbidden scan was clean with 12 needles.
- 101 suites, 1041 tests, 0 failures, 0 errors, 1 skipped. That is Task 1's 1038 plus this task's three new tests. The skip is the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`.
- Suites this task touched: VaultSafetyTest 26, VaultRecoveryTest 8, VaultStatusTest 5, VaultTabSourceTest 24 and ConfirmationGateTest 10, all passing. VaultTabKeyTest 5, VaultSequenceTest 30 and VaultRewrapTest 18 still pass unchanged.
- Each commit was green on its own targeted classes before the next was made.
- No node tests were run: Task 2 touches no server file.
- Verify line: exit 1, and the only failing gate is `grep -qF 'private fun unprompted(' $P/shell/VaultScreenOps.kt`. See Deviation 1. The other 28 gates were checked one by one, and all pass. The whole line, rerun with only that needle changed to `private fun <T : Any> unprompted(`, passes (exit 0), with Gradle green.

**Public names as committed** (all match the plan's `<interfaces>`):
- `shell/VaultScreenOps.kt`: `fun updateKey(done: (String) -> Unit)`; private `unprompted(step: KeyStep.Ready, verb, op, finish)` and `promptUpdate(prepared: Result<Cipher?>, finish: (String) -> Unit)`. `operate` sends a `KeyStep.Ready` with `!prompt` to `unprompted` on main, with no gap wait. Everything else still goes `whenGapAllows(promptClosedAt) { prompted(...) }`. `stopped`'s NoScreenLock arm is `"This phone has no screen lock, so nothing was $verb. ${VaultCopy.NO_SCREEN_LOCK}"`. `LegacyMove.finish` calls `VaultStore.sweepOldKey(activity)` after `busy = false`.
- `shell/VaultTab.kt`: `VaultStatus` gains `wrapKind: WrapKind = WrapKind.None` and `screenLock: Boolean = true`. `StatusReaders` gains `wrapKind(): WrapKind` and `screenLock(): Boolean`, read through `VaultStore.wrapKind(context)` and `VaultStore.screenLock(context)`. `loadVaultStatus` falls back to the last status, or to None and true. New private `object UpdatePrompt { @Volatile var settled = -1 }` and private composable `KeyUpdate(status, ops, say, reload)`, called right after `Text(VaultCopy.UNLOCKED_HELPER, ...)`. New `LaunchedEffect(Unit) { VaultStore.sweepOldKey(context) }` beside `VaultLock.install`. `RecoveryPanel` shows `PANEL_TITLE_LOST` for `WrapKind.Unlocked`, and `PANEL_TITLE` otherwise.
- `shell/VaultCopy.kt`: `UPDATE_TITLE`, `UPDATE_BODY`, `UPDATE_BUTTON`, `UPDATE_CANCELLED`, `NO_SCREEN_LOCK`, `updateResult(result: VaultRewrap.Result)` and `Recovery.PANEL_TITLE_LOST`, with the plan's words exactly. `LOAD_GROUPS_BODY` and `MOVE_BODY` are reworded as the plan says.
- `shell/ConfirmationActivity.kt`: `ConfirmationSheet(packageName, payment, details, onConfirm, onDismiss)`. `onStop`, the `TextButton` and the `stopAgent` call are gone. The card line is the plan's sentence.

**Tests written:**
- VaultSafetyTest: new `anUpdatedVaultsTabOperationsOpenNoPrompt`. `theMoveStartsEachPromptOnlyAfterTheLastOneHasClosed` now pins `else whenGapAllows(promptClosedAt) { prompted(` inside `onMain {`, and the update's `onMain { whenGapAllows(promptClosedAt) { promptUpdate(`. Its callback counts go from 2 to 3. In `theServiceTreatsTheVaultTabAndAnOpenPickerAsAPrivateSurface`, the four VaultScreenOps counts go from 2 to 3. Its service lines are left for Task 3.
- VaultRecoveryTest `theWordsPointToANewVaultAndNeverToExportingNow`: the `vault_key_invalidated` asserts are kept (A-05). `PANEL_TITLE_LOST` names no fingerprint and sits inside `object Recovery`, so the no-export scan reads it. `PANEL_TITLE` keeps the enrollment words. `RecoveryPanel` switches the title on `WrapKind.Unlocked`.
- VaultStatusTest: the fake readers answer `wrapKind` Biometric and `screenLock` false, and `everything` names both. With every reader answering, the status has Biometric and false. With all of them failing and no last status, it has None and true. The tab's readers and loader lines are pinned.
- VaultTabSourceTest: new `theTabOffersTheOneTimeUpdateOncePerUnlock`, covering every item the plan lists.
- ConfirmationGateTest: new `theApprovalSheetOffersOnlyDeclineAndItsConfirm`. The sheet has no `stopAgent`, `onStop`, `TextButton(` or `"Stop"`, exactly 2 `\bButton\(`, `Text("Decline")`, the card sentence, no "biometric" in any case, and all three confirm labels. It also pins the 700 ms arm, that back is a decline, and that `ConsentActivity` still calls `stopAgent()`. Simulated against `e65dc51`'s sheet, the old file fails all four "gone" checks and the biometric check.

### Deviations

1. **A verify gate contradicts the plan's own action: `grep -qF 'private fun unprompted('`.**
   - The action has `unprompted` call `VaultStore.run(activity, step, step.cipher, op)` and map its outcome "as `prompted` does".
   - That makes it generic in `T`, since `op` is `(KeePassDatabase) -> OpResult<T>` and `OpResult<T>` is invariant. `prompted` is generic for the same reason, as `private fun <T : Any> prompted(`.
   - Kotlin puts a function's type parameters before its name, so the declaration reads `private fun <T : Any> unprompted(`. The literal needle cannot match a correct declaration.
   - A non-generic version would need unchecked casts, or a wrapper class only to satisfy the grep. Following the orchestrator's rule, I implemented the plan's intent and did not change the gate.
   - The gate is a presence check, not a security gate. The JVM test `anUpdatedVaultsTabOperationsOpenNoPrompt` pins what it was meant to show: `private fun <T : Any> unprompted(` holds no `authenticateVault`, no gap wait and no `promptOpened`, checks `closed` before `VaultStore.run(activity, step, step.cipher, op)`, and is reached from `operate` before the prompt branch.

Small additions within the plan's intent:
- `promptUpdate`'s catch, for a prompt that fails to open, finishes with "Biometric authorization is unavailable, so nothing was updated.", as `prompted`'s does. The plan named only its `shown()` call.
- `KeyUpdate` reads its condition as `val pending = status.wrapKind == WrapKind.Biometric && status.recovery != VaultRecovery.Step.OfferNewVault`, then `if (!pending) return`.
- KDocs reworded beyond the two ranges the plan named, all comment-only and within this task's files: `UnlockedState`, `RecoveryPanel`, `moveLegacy`, `prompted`, and the `promptClosedAt` companion field.

### Notes for later tasks and the reviewer

- Agent fills still use the prompt path (`allowPrompt = true` in `VaultController`) until Task 3. Until then, the card's line "agents fill logins with no prompt" describes Task 3's behaviour.
- The update card sits above the transfer branch, as the plan places it, so it also shows over an open Import or Export screen.
- The busy refusal still reads "A vault prompt is already open, so nothing was ...". On a version-2 vault the operation in flight has no prompt. The buttons are disabled while `ops.busy`, so the line shows only for two taps in one frame.
- `VaultCards.kt` and `VaultTransfer.kt` KDocs still say "one biometric". Those are Task 4's comment lines.
- `VaultActivity.kt` and the service's `vaultApproval` exemption are untouched, for Task 3.

### Self-check

- Commits `fd55403` and `808c3ec` exist on `quick-261216-pn6`. Neither has a trailer, and neither touches `.planning/`.
- Every file this task names exists, and all of them are committed. `git status` shows only this SUMMARY, untracked under `.planning`, left for the orchestrator.
- The committed paths since `e65dc51` are within Task 1's and Task 2's lists (gate 27). `OverlayBadge.kt`, `VaultLock.kt`, `VaultTabKey.kt`, `PhoneAccessibilityService.kt`, `ConsentActivity.kt`, `build.gradle.kts` and `vendor/fsb/mcp` are unchanged.
- No adb, no phone, and the app was not run.

## Task 3

Fills with no prompt, cards straight to `open()` after the sheet, the two new codes with the owner's step in their reason, `VaultActivity` removed, and the exemption trimmed.

**Commits** (code and tests together, no trailer), in the orchestrator's order, words first, so every commit is green:
- `ff249f9` `feat(quick-261216-pn6): word the vault update and screen-lock refusals with the owner's step in their reason` (steps 3 and 5).
- `0ef7ad0` `feat(quick-261216-pn6): fill logins with no prompt and cards after their sheet with no fingerprint, and remove the fill's prompt screen` (steps 1, 2 and 4).

**Files:**
- `ff249f9`: `act/ResultWords.kt`; tests `vault/VaultSafetyTest.kt` (the words check only), `vendor/fsb/mcp/test/phone-refusal-words.test.ts`, `vendor/fsb/mcp/test/phone-adapt.test.ts`.
- `0ef7ad0`: `vault/VaultController.kt`, `vault/VaultFillCheck.kt`, `shell/VaultActivity.kt` (deleted with `git rm`), `AndroidManifest.xml`, `PhoneAccessibilityService.kt`, `shell/VaultSurface.kt` (KDoc only); tests `vault/VaultSafetyTest.kt`, `vault/VaultSequenceTest.kt`, `shell/VaultTabSourceTest.kt`, `shell/ScreenCaptureTest.kt`, `ScreenOrientationTest.kt`, `shell/RulesLoadTest.kt`, `shell/SettingsWiringTest.kt`, `safety/AuditLogTest.kt`.
- The one deletion in `0ef7ad0` is `VaultActivity.kt`, as D-07 asks.

**Test counts:** these come from `android/app/build/test-results/testDebugUnitTest`, after the verify line ran exactly as written, with `--rerun-tasks`. The result files carry this run's timestamps, and the test task ran rather than reading as up to date. `:app:assembleDebug` was green in the same run, and the forbidden scan was clean with 12 needles.
- 101 suites, 1043 tests, 0 failures, 0 errors, 1 skipped. That is Task 2's 1041, plus this task's three new VaultSafetyTest tests, minus the deleted `vaultActivityKeepsOnlyItsAuthorizationMode`. The skip is the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`.
- Suites this task touched, all passing:

  | Suite | Tests |
  |-------|-------|
  | VaultSafetyTest | 29 (was 26) |
  | VaultTabSourceTest | 23 (was 24) |
  | VaultSequenceTest | 30 |
  | ScreenCaptureTest | 5 |
  | ScreenOrientationTest | 4 |
  | RulesLoadTest | 4 |
  | SettingsWiringTest | 10 |
  | AuditLogTest | 15 |

- Still passing unchanged: ResultWordsTest 13 (it checks the two new entries by its own rules), ConfirmationGateTest 10, VaultRewrapTest 18, VaultTabKeyTest 5, VaultStatusTest 5 and VaultRecoveryTest 8.
- Node: `node --import tsx --test test/*.test.ts` gave 46 suites and 462 tests: 462 passed, 0 failed. `npx tsc --noEmit -p .` was clean.
- Each commit was green on its own before the next was made:
  - `ff249f9`: ResultWordsTest and VaultSafetyTest, plus the two changed server test files (52 node tests, all passing).
  - `0ef7ad0`: the vault, shell, safety and act packages and ScreenOrientationTest, all passing.
- Verify line: pass (exit 0).

**Public names as committed** (all match the plan's `<interfaces>`):
- `vault/VaultFillCheck.kt`: `internal fun fillCode(failure: VaultFailure): String`. It maps UpdatePending to `vault_update_pending`, NoScreenLock to `vault_needs_screen_lock` and DeviceLocked to `vault_unavailable`. NoKey, KeyLost, KeyRefused, Unreadable, KeyRace and OpError map to `vault_unreadable`. `fillPromptDetail` is gone.
- `vault/VaultController.kt`:
  - `handle()` has two new lines right after the `vault_field_empty` refusal and before `val replyId`: `if (!VaultStore.screenLock(service)) return failure("vault_needs_screen_lock")`, then `if (VaultStore.wrapKind(service) == WrapKind.Biometric) return failure("vault_update_pending")`.
  - `begin()`'s login branch and `resolvePayment()`'s approved branch call `open(fill)`.
  - `private fun open(fill: Fill)` calls `VaultStore.runUnprompted(service, write = false, op = { db -> ... })`. Its `Outcome.Failed` arm is `return@runUnprompted finish(fill, fillCode(outcome.failure))`.
  - Gone: `showBiometrics`, `authenticate`, `activityClosed`, `Fill.cancel`, `Fill.startedBiometrics`, `Fill.finishedBiometrics`, `fill.cancel.cancel()`, the `"vault_not_unlocked" -> "not unlocked"` status, and the imports `Activity`, `Intent`, `CancellationSignal`, `KeyPermanentlyInvalidatedException`, `VaultActivity` and `Cipher`.
  - Untouched: `accessCode` and its KDoc, `handle()`'s access refusal, the audit, `FILL_TIMEOUT_MS = 40_000L`, `gate.open("use_payment_method"`, `SystemClock.elapsedRealtime() < fill.deadline`, and both `ConfirmationGate` wording lines.
- `act/ResultWords.kt`: `"vault_update_pending" to Words(...)` and `"vault_needs_screen_lock" to Words(...)`, right after `vault_key_invalidated` and before `vault_field_empty`, with the plan's sentences exactly. `vault_not_unlocked`, `vault_key_invalidated` and `vault_unavailable` are unchanged.
- `PhoneAccessibilityService.kt`: only the `val vaultApproval` line is deleted, the comment above `tabPrompt` is reworded, and the `if` reads `if (!tabPrompt && !localApproval) PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)`. `vault.busy` and `vaultSurfaceProtected()` stay.
- `AndroidManifest.xml`: the `VaultActivity` `<activity>` block and the blank line after it are removed, and nothing else.

**Tests written:**
- VaultSafetyTest:
  - `theUpdateAndScreenLockRefusalsEndWithTheOwnersStep` (new, in `ff249f9`): each reason ends with the owner's step, and both codes are in `ResultWords.codes`.
  - `theEmptyFieldRefusalAlwaysCarriesItsFieldNames`: pins `VaultStore.runUnprompted(service, write = false`, keeps the `write = true` check, and adds no `operationCipher(`.
  - `anEmptyNamedFieldIsRefusedBeforeTheSheet` (renamed): the order is field refusal, then `vault_needs_screen_lock`, then `vault_update_pending`, then `pending = fill`, then `main.post { begin(fill) }`. Each new refusal is sent once.
  - `theSheetNamesTheCardAsFsbsApprovalDoes` (renamed) and `theControllerNamesTheCardWithTheseHelpers`: every `fillPromptDetail` use is gone, and the `cardName` and `cardApprovalDetails` asserts are kept.
  - `aLoginFillsAndACardFillsAfterItsSheetWithNoPrompt` (new): checks every name the plan lists is absent, the card branch holds `gate.open("use_payment_method"` and no `open(fill)`, the login branch holds `open(fill)`, `consumeApproval` comes before `fill.approved = true` and `open(fill)`, the decline branch never opens, `open(fill)` appears exactly twice, and `open` runs through `runUnprompted` and `fillCode`.
  - `everyFillFailureAnswersAWordedCode` (new): `fillCode` for every `VaultFailure.entries` member against the mapping, each result in `ResultWords.codes`, and none `vault_key_invalidated`.
  - `theServiceTreatsTheVaultTabAndAnOpenPickerAsAPrivateSurface`: the new `if` pin and no `vaultApproval`. The `VaultSurface.visible && app == "com.android.systemui"` pin, the `tabPrompt` line pin and the `vaultSurfaceProtected` pin are kept.
- VaultSequenceTest: `shell/VaultActivity.kt` is dropped from the list that may not save.
- VaultTabSourceTest: `VaultActivity.kt` is dropped from the names, `vaultActivityKeepsOnlyItsAuthorizationMode` is deleted, and the class KDoc says the tab is the only vault screen.
- ScreenCaptureTest: `VaultActivity` is dropped from `containsAll`, the secure list is `listOf("VaultTab.kt")`, and the `VaultActivity` FLAG_SECURE lines are deleted.
- ScreenOrientationTest: `VaultActivity` is dropped from `containsAll`.
- RulesLoadTest: the `VaultActivity` read is deleted, the test is renamed `theServiceLoadsTheStoreOffTheMainThread`, and the forms comment no longer names `VaultActivity`.
- SettingsWiringTest `cardAndCapabilityPromptsOutlastTheirControllersTimers`: every pin is kept, and it adds no `authenticateVault` and `open(fill)`, with the comment that the 40 s counts the sheet and the file's open only.
- AuditLogTest: the fixture row is `"fill_credential", "ordinary", "auto", "vault_update_pending"`.
- Server `phone-refusal-words.test.ts`: new test "the vault update and screen-lock refusals carry the owner's step in their reason". For both codes it checks that the entry exists, that the formatted text has `Why: ${entry.why}` and `Next action: ` and is not the generic refusal, and that both the text and `entry.why` carry the step.
- Server `phone-adapt.test.ts`: a loop over the two codes beside the `vault_field_empty` loop. `mapFSBError` gives an error, and the tail JSON's `errorCode` is the code. It falls back to `text.includes(code)` when there is no tail.

**How the security rules are met:**
- A login fill makes no prompt: `begin` goes straight to `open(fill)`, and `open` runs `VaultStore.runUnprompted`, which computes the key step on the `fsb-vault` thread with `allowPrompt = false`.
- A card fill still opens the gate sheet with its 40 s own deadline and the 700 ms arm, both unchanged. `gate.consumeApproval("use_payment_method", ...)` and `live(fill)` come before `open(fill)`, and the fill then makes no prompt.
- A version-1 vault answers `vault_update_pending`, and a phone with no screen lock answers `vault_needs_screen_lock`, in `handle()` before the fill is held. No sheet opens and no key is touched. If either state changes between `handle()` and the vault thread, `runUnprompted` answers the same codes through `fillCode`.
- A locked phone answers `vault_unavailable` in two places: through `blocked()` and `live()`, as before, and through `DeviceLocked` from the vault thread's classifier.
- The unwrapped key stays on the vault thread inside `VaultSequence.run`, which zeroes it in its `finally`. The controller never holds a cipher or a key: the `Cipher` import is gone.
- No secret reaches the bridge or a log. The new words carry no value, and no `Log.`, `println` or `printStackTrace` was added.
- With `vaultApproval` gone, a touch in FSB's own app during a fill counts as the owner taking over. `tabPrompt` is as narrow as before, and the card sheet is still covered by `gateVisible`.

### Deviations

None. The plan was executed as written, in the orchestrator's commit order (words first).

Small additions within the plan's intent:
- The words check on JVM (`theUpdateAndScreenLockRefusalsEndWithTheOwnersStep`) landed in `ff249f9` with the words, not with the fills, so the first commit carries a JVM test of its own entries. The rest of VaultSafetyTest's Task 3 changes are in `0ef7ad0`.
- The comments added over the new `handle()` lines, `begin()`'s login branch and `resolvePayment()`'s `open(fill)` say why each answers or opens there. None names a word a gate scans for.
- `aLoginFillsAndACardFillsAfterItsSheetWithNoPrompt` also checks that the decline branch never opens and that `open(fill)` appears exactly twice.

### Notes for Task 4 and the reviewer

- These comments still name `VaultActivity`, all as history ("moved here from VaultActivity"): `VaultCopy.kt` :385 and :407, and `VaultScreenOps.kt` :32. They do not reference the class, and they are outside Task 3's files.
- `VaultSurface.kt`'s `prompting` KDoc still reads "One of the tab's own biometric prompts is open: the unlock's, the switch's, or an operation's." It is still true, but it does not name the update or the move. The plan scoped this task's reword to the object KDoc.
- `VaultBiometric.authenticateVault` stays. The tab's unlock, the update, the legacy move and a version-1 vault's operations still use it.
- `parity-tools.ts` still says "biometric" in two tool descriptions. That is Task 4's.

### Self-check: PASSED

- Commits `ff249f9` and `0ef7ad0` exist on `quick-261216-pn6`. Neither has a trailer, and neither touches `.planning/`.
- `VaultFillCheck.kt`, `ResultWords.kt` and both server test files exist. `shell/VaultActivity.kt` is gone, and so is its manifest entry.
- Since `e65dc51`, every committed path is within the verify line's list. `OverlayBadge.kt`, `VaultLock.kt`, `VaultTabKey.kt`, `ConsentActivity.kt`, `build.gradle.kts`, `vendor/fsb/mcp/src` and `vendor/fsb/mcp/package.json` are unchanged.
- Unit A's regions are unchanged:
  - in the controller, `handle()`'s head through the switches and the whole companion object, `accessCode` included, are byte-identical to `e65dc51`;
  - in the service, the window-state stop and the `no_go` lines are untouched (gate count 0).
- `git status` shows only the orchestrator's uncommitted PLAN edit and this untracked SUMMARY, both under `.planning` and left for the orchestrator.
- No adb, no phone, and the app was not run.

## Task 4

The phone tool descriptions without biometric, docs, records and stale comments.

**Commits** (no trailer, none touching `.planning/`):
- `2516940` `feat(quick-261216-pn6): drop biometric from the phone tool descriptions` (step 1, with its test).
- `38ab802` `docs(quick-261216-pn6): say the vault key works while the phone is unlocked and the PIN or fingerprint guards the Vault tab` (steps 2 and 4: CLAUDE.md and README).
- `f3f0368` `docs(quick-261216-pn6): record the fills without a fingerprint and the one-time vault update in the device gap, with ten checks for a phone` (step 5).
- `97ba0ca` `docs(quick-261216-pn6): say in the vault comments that an updated vault needs no fingerprint and a vault not yet updated asks once per operation` (step 6, plus Task 3's leftovers; see Deviation 1).

**Files:**
- `2516940`: `vendor/fsb/mcp/src/phone/parity-tools.ts` (the two descriptions only), `vendor/fsb/mcp/test/phone-surface.test.ts`.
- `38ab802`: `CLAUDE.md` (the Secrets bullet only: 1 line removed, 1 added), `README.md` (the two passages: 2 removed, 2 added).
- `f3f0368`: `android/DEVICE-GAP.md` (31 lines appended, 0 removed).
- `97ba0ca`, comment lines only: `vault/VaultLock.kt`, `vault/VaultTabKey.kt`, `vault/VaultEdit.kt`, `shell/VaultCards.kt`, `shell/VaultTransfer.kt`, and Task 3's leftovers `shell/VaultCopy.kt`, `shell/VaultScreenOps.kt`, `shell/VaultSurface.kt`.
- Edited and left uncommitted for the orchestrator: `.planning/PROJECT.md` (the Secrets bullet only: 1 removed, 1 added) and `.planning/REQUIREMENTS.md` (4 dated notes added and 1 row extended: 5 added, 1 removed). This SUMMARY and the orchestrator's PLAN edit are uncommitted too.

**Test counts:**
- JVM, from `android/app/build/test-results/testDebugUnitTest` after `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` (result files stamped 20:32 on 2026-12-16, this run): 101 suites, 1043 tests, 0 failures, 0 errors, 1 skipped. That is Task 3's count unchanged: Task 4 adds no JVM test, and the comment-only edits leave every source pin intact. The skip is the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`. `:app:assembleDebug` was green in the same run, and the forbidden scan was clean with 12 needles.
- Node: `node --import tsx --test test/*.test.ts` gave 46 suites and 463 tests: 463 passed, 0 failed. That is Task 3's 462 plus the new "no phone tool description promises a biometric prompt". `npx tsc --noEmit -p .` was clean. The local Node is v25.9.0.
- Verify line: pass (exit 0), run exactly as written, with the Gradle `--rerun-tasks` run (result files stamped 20:35, the same 101 suites and 1043 tests, 0 failures), the node suite (463 of 463) and `tsc`, after all four commits and with this section in place.

**Strings as committed:**
- `fill_credential`: `'Fill the foreground app’s login on the phone. The secret never leaves the phone.'`, with the curly apostrophe U+2019 kept.
- `use_payment_method`: `'Fill a saved card\'s number, and optionally its other fields, on the phone after the owner approves it there.'`
- The Secrets bullet in CLAUDE.md and `.planning/PROJECT.md`: "Raw secrets never traverse the WebSocket bridge. The vault key is wrapped by a Keystore key usable only while the phone is unlocked, and the PIN or fingerprint guards the Vault tab. The model sees ids and masked metadata only."
- README `fill_credential` row: "It fills while the phone is unlocked, with no prompt, and the secret never leaves the phone." The Vault paragraph's sentence is the plan's, word for word, and "Export .kdbx asks for the PIN again, never a fingerprint" is kept.

**Tests written:**
- `phone-surface.test.ts`: the canned phone refusal is `{ success: false, errorCode: 'vault_update_pending' }`, and the fill's result matches `/vault_update_pending/`. New test "no phone tool description promises a biometric prompt": `for (const tool of PHONE_TOOLS) assert.doesNotMatch(tool.description, /biometric/i, tool.name);`.

**Records:**
- REQUIREMENTS: one `  - 2026-12-16 note (quick 261216-pn6): ...` sub-bullet under each of RD-VAULT (no biometric for fills; the key `fsb.phone.vault.key` with an unlocked device required, no user authentication and a screen lock checked before every use; the PIN or fingerprint guards the tab; the one-time update and `vault_update_pending`; `vault_needs_screen_lock`), TOOL-A23 (no "not unlocked" from fills; a locked phone answers `vault_unavailable`), TOOL-A24 (fills with no prompt while the phone is unlocked, as FSB's extension does) and TOOL-A26 (no fingerprint after Fill card, and no Stop on the sheet). The out-of-scope row keeps every word and gains the plan's sentence. Nothing was deleted.
- DEVICE-GAP: the new section's paragraph, its "Superseded by this task" list (4ct: the two "Not checked" bullets and checks 3, 4 and 5, with check 6 now for a vault not yet updated; cvu: checks 9's save step, 12, 13 and 17 and the 3b paragraph's "behind one biometric", with checks 10 and 36 now for a vault not yet updated and check 4 covering the update prompt and the move), its "Not checked" list (RESEARCH A1 and A3, cvu A7, the Android 12 to 14 caveats, the below-API-33 lock reading) and the ten checks, numbered as the plan has them.

### Deviations

1. **Comment edits beyond the plan's step 6 list, at the orchestrator's direction.** Task 3's section left three comment items for Task 4, and the orchestrator asked for them: the `VaultActivity` history notes in `VaultCopy.kt` (two) and `VaultScreenOps.kt` (the class KDoc) now say the class was removed by this task, keeping where the code came from; and `VaultSurface.prompting`'s KDoc names the unlock, the switch, the one-time update, a legacy move and an operation on a vault not yet updated, and says a fill opens none. All three files are in the verify line's path list, and all three edits are comment lines only. The verify line's comment-only gate names the five planned files, so the same `ch` filter was run over these three by hand: no non-comment line changed.
2. **Small additions within the plan's intent:**
   - DEVICE-GAP's superseded list also names the cvu opening paragraph's "every value still needs one biometric" and the Task 2 paragraph's Show and Edit "behind one biometric", which checks 12 and 13 test. Its "Not checked" list opens with "Any phone", as the file's other sections do. Check 5 names the code a locked phone answers, `vault_unavailable`. A closing line names the tests that cover the section, in the file's style.
   - The comment rewording carries a dated mention, "(2026-12-16, quick task 261216-pn6)", where it says what changed, so the comments keep their history.
   - The README's new Vault sentence uses a straight apostrophe in "The vault's key", as the plan's sentence has it; the paragraph already mixes both.

### Notes for the reviewer

- `VaultTabSourceTest.kt`'s KDoc over `theExportChecksThePasswordThenThePinThenMakesTheFileBeforeThePicker` (about :591-592) still says the export "makes the file behind one biometric". That is true only for a vault not yet updated. It is a test file outside Task 4's list, so it was left.
- CLAUDE.md's stack rows are unchanged, as the plan says; the gate checks the Android Keystore row byte for byte.
- `docs/` is unchanged: RESEARCH found nothing there that names a per-use vault prompt.
- `vendor/fsb/mcp/src` changed only in `phone/parity-tools.ts`'s two descriptions. `errors.ts` and `package.json` are untouched.

### Self-check

Passed.
- Commits `2516940`, `38ab802`, `f3f0368` and `97ba0ca` exist on `quick-261216-pn6`. None has a trailer, none touches `.planning/`, and none deletes a tracked file.
- Since `e65dc51`, every committed path is within the verify line's list. `OverlayBadge.kt`, `build.gradle.kts`, `vendor/fsb/mcp/src/errors.ts` and `vendor/fsb/mcp/package.json` are unchanged, and Unit A's regions are untouched (gate counts 0).
- `git status` shows only `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md`, the orchestrator's PLAN edit and this untracked SUMMARY, all left for the orchestrator.
- No adb, no phone, and the app was not run.

## Review fixes

On 2026-12-16, after the deep review of both slices (REVIEW-A: 0 critical, 1 warning, 7 info; REVIEW-B: 0 critical, 3 warnings, 9 info), 17 commits on `quick-261216-pn6` fixed 19 of the 20 findings. One was skipped. The per-finding record is `261216-pn6-REVIEW-FIX.md`.

**What changed:**
- **Fills.** A fill now asks the vault thread, before any card sheet opens and before a login fill starts, whether the key could open the vault. It does not open it. It refuses with `vault_needs_screen_lock`, `vault_update_pending`, `vault_key_invalidated` (a vault not yet updated whose old key a new enrollment invalidated), `vault_unreadable` or `vault_unavailable`. A fill that stopped being live answers `vault_unavailable`, whatever the vault thread found. The `vault_unavailable` words name face unlock on some phones, and they ask for a PIN, pattern, password or fingerprint unlock. A call refused while a fill is in flight now names the fill (`ResultWords.VAULT_FILL`), not the FSB app's screen.
- **Key.** A version-2 key the Keystore will not hand out reads as unreadable, never as lost. A stored vault whose key went with a removed screen lock reads as lost. A first write proves its wrap opens before it commits it. A commit that throws puts version 1 back. Two writes to vault state moved onto `fsb-vault`. A stored version this build cannot read gets its own tab line, and no Import or Export.
- **Tab and sheet.** The approval sheet stays exempt from the touch pause until its window is gone. The update card's prompt settles the lock it returned in, so a prompt that stopped the screen does not reopen on every unlock. A prompt a lock cancelled says the screen closed. The busy sentence says another vault operation is still running.
- **Docs and tests.** The README qualifies "no fingerprint" for a vault not yet updated. DEVICE-GAP lists 4ct check 6's last clause as superseded and adds checks 11 to 17 for a phone. `VaultLock.kt` and `VaultTabKey.kt` restate the PIN hash's premise, in comments only. phone-adapt's tail assertion can now fail.

**Skipped: B IN-02**, the CLAUDE.md stack rows. CLAUDE.md is the binding instruction file, so the owner has to approve the change himself. The plan's own gate also checks the Keystore row byte for byte. REVIEW-FIX gives the proposed wording.

**Counts after the fixes:**
- Android: `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL, 101 suites, 1051 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`). The forbidden scan was clean with 12 needles.
- Server: `node --import tsx --test test/*.test.ts` passed 465 of 465 tests in 46 suites, and `npx tsc --noEmit -p .` was clean.

**Phone checks still to make:** DEVICE-GAP checks 11 to 17 of the 261216-pn6 section:
- a double tap on Fill card;
- Android 12 to 14 with the screen lock removed and set again;
- Class 2 face unlock on 13 and 14;
- a version-1 vault after a new enrollment;
- the One UI update prompt;
- a lock while the update prompt is open;
- a call during a login fill.

No adb, no phone, and the app was not run. REVIEW-FIX, this SUMMARY, the PLAN and STATE were not committed.

### Round 2

On 2026-12-16 a second review, `261216-pn6-REVIEW-2.md`, re-read the 17 fix commits. It found no blocker; it had 3 warnings, 4 info items and one overstated test. Seven commits followed, `9b81121` to `74a46a6`. REVIEW-FIX's "Round 2" part has the per-item record.

**Fixed:**
- **WR-01.** A vault not yet updated whose old key is gone, as after a removed screen lock, now counts as lost:
  - the tab offers "Start a new vault" and no update card;
  - a fill answers `vault_key_invalidated` before any sheet, whatever the screen lock, and never `vault_update_pending`;
  - the tab's operations call the key lost;
  - the panel's title names a removed screen lock beside a new enrollment.
- **WR-03.** The tab's operations stop on the lock generation they opened in, not only when Compose closes them. A prompt answered while the activity is stopped, after a lock in onStop or at screen-off, runs nothing and writes "The screen closed, so nothing was ...", never "Not updated..." or "Not unlocked...". A new pin fails on the old closed-only gates.
- **IN-01.** A first write's or the update's wrap that throws or fails its check drops the untested new key. This happens only while nothing stored is under it.
- **IN-02.** A first write's key commit that answers false or throws takes the key back out of memory.
- **IN-03, the cheap part.** The probe refuses a missing, empty or oversized vault file as `vault_unreadable` before any sheet.
- **IN-04.** The `vault_key_invalidated` and `vault_unreadable` reasons end with the owner's step. The JVM words test and the server refusal-words test assert it.
- **The overstated test.** The fake's drop alone now replaces a bad key, so "the next first write, on a fresh key, saves" is proved.

**Recorded, not changed:**
- **WR-02.** For the old key `fsb.phone.vault.aes`, a bare `UnrecoverableKeyException` still reads as invalidated, as 261216-cvu chose. This is a known limit from before this task. The delete stays behind the confirm dialog and a second check. DEVICE-GAP check 19 asks the owner to note it if it ever appears on the S24.
- **IN-03, the rest.** A file with damaged content, and an index that still lists a deleted card, cannot be seen without decrypting. Those fills still answer after the sheet.

**Counts after round 2:**
- Android: `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL, 101 suites, 1055 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`). The forbidden scan was clean.
- Server: `node --import tsx --test test/*.test.ts` passed 465 of 465 in 46 suites, and `npx tsc --noEmit -p .` was clean.

**Phone checks added:**
- DEVICE-GAP check 16 now also covers an operation's prompt.
- New check 18: a vault not yet updated, screen lock removed then set again.
- New check 19: the WR-02 note.

No adb, no phone, and the app was not run. REVIEW-FIX, this SUMMARY, the PLAN and STATE were not committed.
