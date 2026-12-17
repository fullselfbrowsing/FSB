# Quick task 261216-pn6: Fill like FSB - Research

**Researched:** 2026-12-16
**Domain:** Android Keystore key wrapping (unlocked-device-required key), vault fill flow, approval sheet, tests and docs
**Confidence:** HIGH for the code map and the Keystore rules on Android 15+. MEDIUM for Android 11 to 14 edge cases.
**Base:** worktree `/private/tmp/fsb-261216-pn6` at `e65dc51`. Every file:line below is at that commit.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01. The approval sheet keeps only Decline and Allow.**
  - Remove the Stop `TextButton` and the `onStop` parameter from `ConfirmationActivity`.
  - The sheet never calls `stopAgent`.
  - Kill Switch, the notification's Kill and the volume chord are unchanged.
  - Add a source test that the sheet has exactly Decline and its confirm button, and never calls `stopAgent`.
- **D-02. Biometrics only at the Vault tab's door.**
  - The tab keeps its 6-digit PIN and its optional fingerprint unlock. `VaultLock.kt` and `VaultTabKey.kt` do not change in behaviour.
  - Inside the unlocked tab, Show, Add, Edit, Delete, Import and Export need no further fingerprint.
  - Export still asks for the PIN again, as FSB does. If Export does not ask for the PIN today, research FSB's export and match it.
  - Agent fills never show a fingerprint.
- **D-03. The new vault key wrap.**
  - Add a second wrapping key in `vault/VaultKeyWrap.kt`: AES-GCM-256, `setUnlockedDeviceRequired(true)`, no user authentication, alias `fsb.phone.vault.key`.
    - The alias equals today's `WRAP_AAD` prefix text. That does not matter, but keep the AAD as it is, so a wrapped key still cannot pass for an entry.
  - It works only while the phone is unlocked. A new fingerprint enrollment no longer loses the vault.
  - If the device refuses that flag, refuse with clear words in the tab, for example when there is no secure lock screen. Never fall back to an always-usable key without the owner's say.
  - `VaultStore.operationCipher` and `VaultSequence` (about :81-207) unwrap with it, with no prompt.
  - The unwrapped vault key is still zeroed after each run.
  - Values still never leave the phone, and the model still sees ids and masked metadata only.
  - A brand-new vault is wrapped by the new key from the start.
- **D-04. The one-time move.**
  - An existing vault whose key is wrapped by `fsb.phone.vault.aes` is rewrapped under `fsb.phone.vault.key` behind one fingerprint, the next time the owner opens (unlocks) the Vault tab.
  - The prompt says "Update the vault to work without a fingerprint".
  - After the new wrap is committed, delete the old alias. Write the new wrap before deleting the old one, so a crash in between never loses the vault.
  - If the owner dismisses the prompt, the tab works as today until they update, and the tab offers the update again. Exact UI is Claude's discretion; keep it to one small row or card in FSB's product style.
  - Until the move, agent fills refuse with a new code, `vault_update_pending`. Its words tell the agent to ask the owner to open the Vault tab on the phone once.
    - Add the code to `act/ResultWords.kt`.
    - The server's `phone-refusal-words` test must cover it, which may need a server words entry. Check how the other vault codes are listed there.
  - If the old key is already invalidated by a new enrollment, the existing "Start a new vault" and import path stays.
- **D-05. Logins fill silently.**
  - In `vault/VaultController.kt`, `begin()` goes straight to `open()`.
  - `showBiometrics`, `authenticate()` and the `VaultActivity` launch go.
  - The audit row still records a login's consent as "auto".
- **D-06. Cards ask on the sheet, then fill with no fingerprint.**
  - Keep the gate sheet, its 40 s own deadline (`ConfirmationGate.OWN_DEADLINE_MS`) and "Fill card" armed after 700 ms (`VaultController.kt` about :106-135).
  - On approval, call `open()` directly.
  - The sheet's line becomes "FSB fills the saved card on this phone. You decide whether to pay." The words "after biometric approval" go.
  - `confirmation_pending` while a card sheet is open, and the audit's "approved" or "declined", stay.
- **D-07. `shell/VaultActivity.kt`.** If nothing uses it once fills stop calling it, remove it, its manifest entry and its pins. The pins include `ScreenOrientationTest`, `ScreenCaptureTest`, and the private-surface lines of `VaultSafetyTest`.
- **D-08. The service's prompt exemptions.**
  - `PhoneAccessibilityService.kt` (about :640-648) exempts the vault's fingerprint prompt over System UI from the touch pause: `vaultApproval` uses `vault.busy`, and `tabPrompt` uses `VaultSurface.prompting`.
  - Keep the exemption for any prompt that still exists: the tab's unlock and the one-time move.
  - Remove only what fills no longer need.
  - Do not touch the window-state stop just below it. Unit A removes that.
- **D-09. Words and records.**
  - `vendor/fsb/mcp/src/phone/parity-tools.ts` :53 and :73 drop "biometric".
  - The Secrets rule, in `CLAUDE.md` :19 and `.planning/PROJECT.md` :75, becomes: "Raw secrets never traverse the WebSocket bridge. The vault key is wrapped by a Keystore key usable only while the phone is unlocked, and the PIN or fingerprint guards the Vault tab. The model sees ids and masked metadata only."
  - `.planning/REQUIREMENTS.md` RD-VAULT :102, TOOL-A24 :188 and the :241 row each get a dated note. Do not delete their history.
  - README :225 and :269.
  - `android/DEVICE-GAP.md`: a new dated section for this task, listing the phone checks from the plan's Verification 3 that belong to this unit.
  - Line numbers are from e65dc51 and may have moved. Find each passage by its words.
- **D-10. Tests.**
  - Update `VaultSafetyTest`, `VaultSequenceTest`, `VaultTabKeyTest`, `VaultTabSourceTest`, `ConfirmationGateTest`, `SettingsWiringTest` and `AuditLogTest`, plus any other test that pins the old prompts.
  - Update the server's `phone-adapt`, `phone-surface` and `phone-refusal-words` tests.
  - New tests:
    - The new key spec has `setUnlockedDeviceRequired(true)` and no user authentication. A source test is fine where the Keystore cannot run under JUnit.
    - The move rewraps once and deletes the old alias, and the new wrap is written before the old alias goes.
    - A login fill makes no prompt call.
    - A card fill opens the gate and then makes no prompt call.
    - `vault_update_pending` is answered before the move.
    - The sheet has no Stop.

### Claude's Discretion

- How the one-time move appears in the tab, within D-04.
- Whether `VaultBiometric.kt` keeps a role. The move and the tab's fingerprint unlock may still need it; otherwise trim it.
- How to keep the in-memory window of the unwrapped key as short as today's.

### Deferred / out of scope

- Unit A (`261216-pn4`, every app Auto out of the box) is built at the same time in `/private/tmp/fsb-261216-pn4`. "Do not do Unit A's work here."
- `vault/VaultEntryRules.kt` `appAllowed` (it lives in `VaultStore.kt:481-482`): "Do not touch that function here."
- The window-state stop and the `no_go` branches of `PhoneAccessibilityService.kt` belong to Unit A.

### Rules for every commit (from CONTEXT.md)

`feat|fix|test|docs(quick-261216-pn6): <plain sentence>`. No trailer of any kind. Never the substring "data" followed by "Sync". No emoji. No QUERY_ALL_PACKAGES. Do not touch `indicator/OverlayBadge.kt`. Stage named paths only. Nothing runs on a phone. Use `--rerun-tasks` for any Gradle run you rely on.
</user_constraints>

## Project Constraints (from CLAUDE.md)

- Secrets never traverse the WebSocket bridge. The model sees ids and masked metadata only. This task rewrites that rule's wording (D-09), not its substance.
- Reuse the existing envelope, codes table and tool names. No second protocol. The new code goes into the existing `ResultWords` table.
- Tests sit beside the code. JUnit 4 under Gradle, `node --test` for the server. No TDD gate, no Jest or Vitest.
- Sideload only. No `isAccessibilityTool`. Do not touch `vendor/fsb/mcp/src/errors.ts`: it is upstream code, and the owner diffs the vendored tree back.
- No emoji. Planning docs are committed. No Co-Authored-By trailer.

## Summary

FSB's extension fills a matching login silently while the vault is unlocked. It asks only for a card, with "Fill card" armed after 700 ms. Its Export asks for the PIN again. The phone already does that PIN step: `VaultTransfer.kt` `submit` calls `VaultLock.check`, then the export makes its file behind one more biometric. That biometric is the only thing to remove from Export.

The new key fits the Keystore. A key made with `setUnlockedDeviceRequired(true)` and no user authentication:

- works from any process while the user is unlocked. The check is per user, not per app or foreground state;
- is not touched by a new fingerprint enrollment, since enrollment invalidates only keys that require user authentication.

The one real hazard is the platform's own warning about Android 12 to 14:

- with no secure lock screen, such keys cannot be generated or used;
- removing the lock screen deletes them;
- a Class 2 face unlock does not re-authorize them.

Android 15 fixed all three. That fix opens a gap the owner ruled out: on 15 and later, with no secure lock screen, the device is never "locked", so the key is always usable. The app must therefore check `KeyguardManager.isDeviceSecure()` itself, before it makes the key and before every use.

Two findings change the move's design:

1. **The old alias must outlive any legacy entries.** `fsb.phone.vault.aes` wraps the vault key, and it also encrypts every entry of the earlier per-entry vault (`PhoneVault.decryptOperation`, `PhoneVault.kt:37`). Deleting it as soon as the new wrap commits would destroy any entries not yet moved. Delete it only when no readable legacy entry is left. Otherwise keep it until the legacy move empties them, then sweep it.
2. **Mark the wrap's version in the stored JSON, not by which alias exists.** Keep the same pref key `vault.key`. One `commit()` of SharedPreferences is crash-atomic: the backup file is restored on load. Both aliases can exist at once after a crash, so alias presence cannot say which key wraps the blob.

**Primary recommendation:** Add `fsb.phone.vault.key` and a `"v":2` field in the wrapped-key JSON. Do the rewrap as a pure, port-driven `VaultRewrap.run` on the `fsb-vault` thread, in this order: unwrap old, create new, wrap new, verify by unwrapping, commit (compare-and-set), zero, then delete the old alias only if no readable legacy entry is left. Fills check the version before any sheet and answer `vault_update_pending` on v1. Fill and tab key steps run with no prompt on v2. Gate key creation and every use on `isDeviceSecure()`.

## Architectural Responsibility Map

| Capability | Primary tier | Secondary | Rationale |
|---|---|---|---|
| Vault key wrap, rewrap, alias lifecycle | Phone: Keystore plus prefs (`VaultKeyWrap`, `VaultStore` on the `fsb-vault` thread) | - | Secrets and keys never leave the phone. |
| Fill decision and typing | Phone: AccessibilityService (`VaultController`) | Phone UI: the card sheet | The agent sends ids and refs only. |
| One-time update prompt | Phone UI: Vault tab (`VaultTab`, `VaultScreenOps`) | Keystore (old key's DECRYPT cipher) | Fingerprints happen only in the app (D-02). |
| Refusal words | Phone: `act/ResultWords.kt` | Server: generic vault formatter in `errors.ts` (no change) | The server prints the phone's `error` as "Why" for vault codes. |
| Tool descriptions | Server: `vendor/fsb/mcp/src/phone/parity-tools.ts` | - | Cosmetic. There is no schema change. |

## Standard Stack

No new library. Everything is platform API or already in the build.

| API | Where | Note |
|---|---|---|
| `KeyGenParameterSpec.Builder.setUnlockedDeviceRequired(true)` | `android.security.keystore`, API 28+ | minSdk 30 is fine. [CITED: developer.android.com KeyGenParameterSpec.Builder] |
| `KeyguardManager.isDeviceSecure()` | API 23+ | The app-level gate the owner's "never an always-usable key" needs on Android 15+. |
| `android.hardware.biometrics.BiometricPrompt` | Already used through `authenticateVault` (`VaultBiometric.kt:14-40`) | Kept for the tab unlock, the legacy move, the pre-update tab operations and the update prompt. |
| JUnit 4.13.2, `org.json:json:20240303`, `unitTests.isReturnDefaultValues = true` | `android/app/build.gradle.kts:31,54-55` | The JVM test seam. There is no Keystore under JUnit. |

## Package Legitimacy Audit

No external package is installed by this task. Not applicable.

## Keystore findings (focus 1)

| Question | Answer | Confidence |
|---|---|---|
| Spec without user auth | Valid. `setUnlockedDeviceRequired` "may be used together or separately" with `setUserAuthenticationRequired`. Default `setUserAuthenticationRequired(false)`. | HIGH [CITED: developer.android.com KeyGenParameterSpec.Builder#setUnlockedDeviceRequired] |
| What is restricted | From Android 12, decrypt and encrypt with symmetric keys, and sign. "In Android 11 (API level 30) and lower, encryption ... with symmetric keys weren't restricted." Keystore enforces it, not KeyMint. | HIGH [CITED: same; keystore2 `enforcements.rs`] |
| Error while locked | keystore2 `authorize_create` returns KM `ErrorCode::DEVICE_LOCKED`. In Java that is not in `getInvalidKeyException`'s switch, so `Cipher.init` throws a generic `InvalidKeyException("Keystore operation failed")` with an `android.security.KeyStoreException` cause, whose `requiresUserAuthentication()` is true on API 33+. It is **not** `KeyPermanentlyInvalidatedException`. | HIGH [VERIFIED: AOSP `KeyStoreCryptoOperationUtils.java`, `KeyStoreException.java`, keystore2 `enforcements.rs`] |
| No secure lock screen | Android 12 to 14: "unlocked-device-required keys couldn't be generated, imported, or used" (a platform bug). Android 15+: fixed, and a device with no secure lock screen is never "locked", so the key is effectively always usable. Android 11: not documented; treat as unknown. | HIGH for 12 to 15+ [CITED]. LOW for 11 [ASSUMED] |
| Lock screen removed later | Android 12 to 14: "all of that user's unlocked-device-required keys were automatically deleted" (the alias goes, so `getKey` returns null). Android 15+: kept. | HIGH [CITED] |
| Face unlock | Android 12 to 14: "Unlocking the device with a non-strong biometric, such as face on many devices, didn't re-authorize the use of unlocked-device-required keys." Fixed in 15. A Galaxy on One UI 4 to 6 unlocked by face would fail fills until a PIN or fingerprint unlock. | HIGH [CITED] |
| Background AccessibilityService | Usable. keystore2 checks `is_device_locked(user_id)` per user. There is no app, process or foreground check. | HIGH [VERIFIED: keystore2 `enforcements.rs`] |
| New biometric enrollment | Not invalidated. `setInvalidatedByBiometricEnrollment` "applies only to keys which require user authentication". The invalidation list in `setUserAuthenticationRequired` applies "when user authentication is required". | HIGH [CITED] |
| Samsung or Android 17 specifics | None found for this flag. Android 16 behavior changes do not mention Keystore. No Android 17 note was found. The owner's S24 Ultra is on Android 17, so it is past the 15 fixes. | LOW (absence of evidence) |
| Generation while locked | Allowed once the device was unlocked since boot (hybrid ECDH super key). Irrelevant: key work runs only from the unlocked tab. | HIGH [CITED] |

**Recommended spec** (`VaultKeyWrap.kt`, beside the old one):

```kotlin
// Source: developer.android.com KeyGenParameterSpec.Builder; mirrors the existing spec at VaultKeyWrap.kt:37-43
KeyGenParameterSpec.Builder(UNLOCKED_ALIAS /* "fsb.phone.vault.key" */, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
    .setKeySize(256)
    .setUnlockedDeviceRequired(true)
    .build()
```

- No `setUserAuthenticationRequired`, no `setUserAuthenticationParameters`, no `setInvalidatedByBiometricEnrollment` (`VaultSafetyTest:254` already forbids the last).
- No StrongBox.
- Keep `WRAP_AAD` (`VaultKeyWrap.kt:30`) for both keys.

**How to detect "the device refuses the flag"** (in this order, all on the vault thread):

1. `getSystemService(KeyguardManager::class.java).isDeviceSecure` is false: refuse. In the tab, say something like "Set a screen lock (PIN, pattern or password) in Android settings to use the vault." Do this before creating the key, before the update, and before every unwrap.
2. `KeyGenerator.init` or `generateKey()` throws (`InvalidAlgorithmParameterException`, or `ProviderException` wrapping a `KeyStoreException`): refuse with the same or a generic sentence, and commit nothing.
3. A round trip after creation (wrap, then unwrap and compare) fails: refuse, and commit nothing. This also catches an Android 11 or a vendor keystore that generates a key it cannot use.

**Classify failures at `Cipher.init`** (the new key's operation begins there):

- `KeyPermanentlyInvalidatedException`, `UnrecoverableKeyException`, or a missing alias while a v2 blob is stored: the key is lost. Treat it as recovery (OfferNewVault).
- `UserNotAuthenticatedException`, or an `InvalidKeyException` whose cause is a `KeyStoreException`: the device is locked. A fill answers `vault_unavailable`.
- Anything else: unreadable.

**Never** treat a "device locked" error as invalidated. That would offer to delete the vault.

## Every wrap and unwrap site today, and what each becomes (focus 2)

| Site | Today | Becomes |
|---|---|---|
| `VaultKeyWrap.kt:25` `KEY_ALIAS = "fsb.phone.vault.aes"` | The only key | Keep as `BIOMETRIC_ALIAS`, used only to read a v1 blob and legacy entries. Add `UNLOCKED_ALIAS = "fsb.phone.vault.key"`. |
| `VaultKeyWrap.kt:32-47` `key(create)` | Gets or creates the biometric key | Split: `biometricKey()` (never creates again) and `unlockedKey(create)` (the spec above). |
| `VaultKeyWrap.kt:50-51` `wrapOperation()` | ENCRYPT, biometric key, first write | ENCRYPT, unlocked key, with the `isDeviceSecure` gate. A brand-new vault starts on v2 (D-03). |
| `VaultKeyWrap.kt:59-75` `invalidated()` | Probes the biometric key | Probes the key the stored blob names. v1 or none: today's probe. v2: alias missing, or `UnrecoverableKeyException`, means invalidated. Do not use a `Cipher.init` probe for v2: a no-auth key is never KPIE'd by enrollment, and the probe leaks a keystore operation. |
| `VaultKeyWrap.kt:81-84` `replaceKey()` | Deletes and recreates the biometric alias | The biometric alias is never recreated. Becomes `deleteBiometricKey()`, plus a `replaceUnlockedKey()` for a first write whose new key is unusable. |
| `VaultKeyWrap.kt:89-94` `unwrapOperation(prefs)` | DECRYPT with the biometric key | Chooses the alias by the blob's `v`. v1 gives the biometric cipher (prompt needed, tab only). v2 gives the unlocked cipher (no prompt). An unknown `v` is unreadable. |
| `VaultKeyWrap.kt:97-102` `wrap()` | `{iv,data}` | Always writes `{"v":2,iv,data}`, since only the unlocked key wraps from now on. |
| `VaultKeyWrap.kt:105-109,113-118` `unwrap()`/`stored()` | Reads `{iv,data}` | Unchanged, plus a pure `kindOf(text): WrapKind { None, Biometric, Unlocked, Unknown }` testable on the JVM with org.json. |
| `VaultStore.kt:22-26` `KeyStep` | `Ready(cipher, wrapping)`, `Refused` | Add a prompt-needed state (v1, tab only) and `UpdatePending`, `NoScreenLock`, `KeyLost`. Or keep `Ready` with a `prompt` flag. |
| `VaultStore.kt:79-96` `operationCipher(context, write)` | Unwrap or wrap cipher. KPIE escapes to the caller. | Adds `allowPrompt`. Fills pass false, so v1 gives `UpdatePending`. The Wrap branch uses the unlocked key and `isDeviceSecure`. |
| `VaultStore.kt:99-103` `recoveryStep` | `VaultRecovery.step(VaultKeyWrap.invalidated(), hasKey, hasFile)` | Same call, with the version-aware `invalidated()`. |
| `VaultStore.kt:119-122` `replaceKey(context)` | `markLegacyLost`, then recreate the biometric key | Split. Retiring the biometric key marks legacy entries lost when there are any; the unlocked key's replace marks nothing. `VaultRecoveryTest:196-200` pins today's order. |
| `VaultStore.kt:128-163` `startNewVault`/`resetPorts.replaceKey` | Recreates the biometric key | Deletes the key the blob named (both aliases are safe once the file and state are gone). The next first write makes the unlocked key. |
| `VaultStore.kt:251-274` `run(context, ready, authenticated, op, done)` | Run after a prompt | Keep. Add `runUnprompted(context, write, op, done)`, which computes the key step **on the vault thread** and maps refusals to `Outcome.Failed`. That keeps Keystore work off main and keeps the key's window inside `VaultSequence.run`'s `finally`. |
| `VaultStore.kt:310-362` `ports(...)` | `unwrap`/`wrap` bound to the cipher | Unchanged. |
| `VaultSequence.kt:81-207` `run` | `ports.unwrap()` or `wrap()`, zeroes in `finally` (:202-206) | **No change.** It is already key-agnostic, and `VaultSequenceTest`'s `FakePorts` stays valid. `VaultFailure` (:50) gains members such as `UpdatePending`, `KeyLost`, `NoScreenLock`, `DeviceLocked` if `runUnprompted` reports through `Outcome`. Then add arms to `VaultScreenOps.stopped` (:320-324) and `VaultController.open` (:200-203), whose `when`s are exhaustive. |
| `PhoneVault.kt:34-39` `decryptOperation` | `VaultKeyWrap.key(create = false)`, the **biometric** key | Must keep the biometric alias. This is why the alias outlives the update while legacy entries remain. |
| `VaultBiometric.kt` | `authenticateVault` (:14-40), `PromptGap` (:47-54) | **Keep both.** Users after the change: `VaultTab.prompt` (:646-668, tab key), `VaultScreenOps` operate (v1 only), `LegacyMove` (:201), and the new update prompt. `VaultController` stops using it. |
| `VaultController.kt` | `begin` :95-120, `resolvePayment` :122-135, `showBiometrics` :137-146, `authenticate` :148-183, `open` :190-212, `activityClosed` :214-216, `Fill.cancel/startedBiometrics/finishedBiometrics` :353-359, `finish` `fill.cancel.cancel()` :299, imports :3-5,:9,:21,:23 | `begin` :117-119 becomes `open(fill)`. `resolvePayment` :127 becomes `open(fill)`. Delete `showBiometrics`, `authenticate`, `activityClosed` and the three Fill fields, plus the now-unused imports (`Activity`, `Intent`, `CancellationSignal`, `KeyPermanentlyInvalidatedException`, `VaultActivity`, `Cipher`). `open(fill)` calls `VaultStore.runUnprompted(service, write = false, op)`, which maps `UpdatePending` to `vault_update_pending`, `KeyLost` to `vault_key_invalidated`, `DeviceLocked` to `vault_unavailable` and the rest to `vault_unreadable`. Add a prefs-only pre-check in `handle()` after the `vault_field_empty` refusal (:77), so a card never shows its sheet on a v1 vault. |
| `VaultFillCheck.kt:104` `fillPromptDetail` | The biometric prompt's subtitle | Dead after the change. Remove it and its asserts (`VaultSafetyTest:435,444,449,456`). |
| `VaultScreenOps.kt:59-125` `operate`/`prompted` | Every tab op: `operationCipher`, then a prompt, then `VaultStore.run` | v2 or first write: run with no prompt (`VaultStore.run(activity, step, step.cipher, op)` or `runUnprompted`). v1: today's prompted path, unchanged ("works as today until they update", D-04). |
| `VaultScreenOps.kt:134-258` `moveLegacy`/`LegacyMove` | One prompt per entry over the biometric key, then `operate("Save to phone vault", write = true)` (:242) | Per-entry prompts stay (they are in the tab). The final write has no prompt on v2. After a move that leaves 0 entries, sweep the biometric alias if the blob is v2. |
| `VaultScreenOps.kt:317-318` `invalidated(verb)`, `:97,:123` "Biometric authorization is unavailable" | Sentences | Add sentences for no screen lock and for the device refusing the new key. |
| `VaultTab.kt` | `ops.operate` at :1087, :1101, :1114, :1122. Tab key prompt :543, :869. `RecoveryPanel` :981-1021. `LegacyMoveRow` :1023-1046. | Unchanged call sites. Add the update card (see Design). Add `StatusReaders` (:115-129) readers for the wrap kind and the screen lock. |
| `VaultCards.kt:174` Show, `:195` Edit read, `:252` Delete, `:362` Load groups | One prompt each | No prompt on v2. The call sites are unchanged. `settle()`/`cooling` (:161-164) may stay or go. |
| `VaultTransfer.kt:443` Import, `:736` Export | One prompt each. Export first runs `VaultLock.check` in `submit`. | No prompt on v2. Export's PIN-again stays. |
| `VaultRecovery.kt` | `step` :17-21, `firstWriteCipher` :28-35, `startNew` :59-65 (its port `replaceKey`) | `firstWriteCipher` stays generic. Repoint `startNew`'s port, per `VaultStore` above. |
| `VaultMigration.kt` | Moves legacy entries into the file. It does not touch the key. | No change. |
| `shell/VaultActivity.kt` (whole file) | The fill's prompt host. Its only user is `VaultController.kt:21,138-140`. | **Delete** (D-07), with the manifest entry `AndroidManifest.xml:68-73`. |
| `VaultImport.kt`, `VaultExport.kt`, `VaultEdit.kt`, `VaultFile.kt` | Do not touch the key. Doc comments only (`VaultEdit.kt:9`). | No code change. |

**Who calls the biometric prompt today, and why:**

1. Agent login fill. `VaultActivity`, then `VaultController.authenticate`, then `authenticateVault` over the vault key's DECRYPT cipher. It goes.
2. Agent card fill, after the sheet. The same path. It goes.
3. Tab operations through `VaultScreenOps.prompted` (Show, Edit read and save, Add, Delete, Import, Export, Load groups). They become prompt-free on v2.
4. The legacy move, one prompt per entry over the biometric key. It stays.
5. The tab's fingerprint unlock, and turning on the switch, over `fsb.phone.vault.tab` (`VaultTab.kt:543,869`). It stays.
6. New: the one-time update prompt over the biometric key's DECRYPT cipher.

## Design of the one-time rewrap (focus 3)

**Which key wraps the stored key.** Add a version field in the stored JSON under the same pref `vault.key` (`VaultIndex.KEY`, `VaultIndex.kt:152`):

- `{"iv","data"}` with no `v` is the biometric key (v1);
- `{"v":2,"iv","data"}` is the unlocked key;
- any other `v` is unreadable.

Do not use alias presence: after a crash both aliases can exist. The pure `kindOf(text)` is unit-testable. Every reader of `prefs.contains(VaultIndex.KEY)` (`VaultStore.kt:82,101,145,315,323`) keeps working.

**Order of writes**, all on the `fsb-vault` executor (`VaultStore.kt:34-36`), so it never overlaps a fill or a tab operation. The prompt runs on main over the DECRYPT cipher `unwrapOperation` returns for v1.

| Step | Action | If the process dies here |
|---|---|---|
| 0 | Prompt (main) authorizes the biometric DECRYPT cipher | Nothing written. The card offers the update again. |
| 1 | Read the blob. It must still be v1; otherwise answer NotPending. | - |
| 2 | `unwrapOld()` gives `key` (32 bytes) | Nothing written. |
| 3 | `isDeviceSecure` check, then `unlockedKey(create = true)` (reuse an orphan alias from an earlier try) | An orphan new alias stays. It is harmless, and the next try reuses it. |
| 4 | `wrapNew(key)` gives a `{"v":2,...}` blob | Nothing committed. |
| 5 | Verify: `unwrapNew(blob)` equals `key` (zero the copy) | Nothing committed. |
| 6 | `commitIfStill(oldText, blob)`: one `putString(...).commit()`, only while the stored text is still `oldText` | SharedPreferences commit is crash-atomic: the file is renamed to `.bak` first and restored on load if the write did not finish. So the stored blob is either v1 or v2, never torn. [CITED: AOSP `SharedPreferencesImpl` `writeToFile`/`loadFromDisk`] |
| 7 | `key.fill(0)` in `finally` (also on every failure) | - |
| 8 | If no readable legacy entry is left (`PhoneVault(context).entries().isEmpty() \|\| legacyLost`), delete `fsb.phone.vault.aes` | v2 is stored and the old alias still exists: a sweep deletes it later. Make the sweep idempotent and run it on the vault thread at tab load, after a legacy move, after Forgot PIN and Delete vault, and after Start a new vault. |

**Crash or interrupt between 6 and 8 never loses data.** The vault opens with the new key, and the old alias only waits for the sweep.

**Old key already invalidated.** The prompt cannot run: `unwrapOperation` throws KPIE at `Cipher.init`. `recoveryStep` is `OfferNewVault`, so hide the update card and show the existing `RecoveryPanel` (`VaultTab.kt:981-1021`). Start a new vault, then a first write on the new key.

**Where the prompt goes.** In `UnlockedState` (`VaultTab.kt:677-779`):

- Put a card right after `UNLOCKED_HELPER` (:697), styled like the backup nudge (`Panel(border = orange)`, `VaultTab.kt:961-966`). Title "Update the vault to work without a fingerprint", one line of body, and `Primary` "Update vault".
- Open the prompt by itself once per unlock generation, the way `TabPrompt.settled` does (`VaultTab.kt:533-600`), after `whenGapAllows(promptClosedAt)`, so it follows the tab's own fingerprint unlock cleanly.
- Run it as a `VaultScreenOps` operation (for example `ops.updateKey(done)`), so `busy`, `close()` cancelling it on lock, `VaultSurface.promptOpened()` and the PromptGap clock all apply.
- Show the card only while the blob is v1, recovery is not `OfferNewVault`, and `isDeviceSecure`. With no screen lock, show the "Set a screen lock" sentence instead.

**How fills see the pending state.**

- `VaultController.handle()` reads the blob kind from prefs. It is already reading prefs there, through `VaultStore.index(service)` at :61.
- Answer `failure("vault_update_pending")` after the `vault_field_empty` refusal (:77) and before the `Fill` is made (:79). Nothing is shown, so a card's sheet never opens.
- The vault-thread run checks again, for a race with the tab.
- `list_credentials` and `list_payment_methods` keep answering from the index (no key needed).
- `VaultController` must not name `VaultLock` (`VaultTabSourceTest:115-117`).

## Export, FSB and each tab operation's prompts (focus 4)

- **Today's Export asks for the PIN again.** `VaultTransfer.kt` `ExportPanel` `submit` calls `VaultLock.check(context, chars)` (pinned by `VaultTabSourceTest:521-562`). Then `exportWith` runs `ops.operate(VaultCopy.EXPORT_PROMPT, ..., write = false)` (`VaultTransfer.kt:736`), which is one more biometric.
- **FSB's export** (`vault-service.js:70`, `exportVault` :2289-2343): "Export (exportVault): the PIN again (counted as an unlock try)". Then it makes the copy with no other prompt.
- **So the phone needs only to drop the biometric. The PIN step already matches.**

| Tab op | Prompts today (call site) | After (v2) |
|---|---|---|
| Unlock tab | PIN, or 1 over the tab key (`VaultTab.kt:543`) | Unchanged |
| Fingerprint switch on | 1 over the tab key (`VaultTab.kt:869`) | Unchanged |
| Show | 1 (`VaultCards.kt:174`) | 0 |
| Edit | 1 to read (`VaultCards.kt:195`) and 1 to save (`VaultTab.kt:1114,1122`) | 0 |
| Add login or card | 1 (`VaultTab.kt:1087,1101`) | 0 |
| Delete | Confirm dialog, then 1 (`VaultCards.kt:252`) | Confirm only |
| Import | 1 (`VaultTransfer.kt:443`) | 0 |
| Export | PIN again, then 1 (`VaultTransfer.kt:736`) | PIN again only |
| Load groups | 1 (`VaultCards.kt:362`) | 0 |
| Legacy move | 1 per entry (`VaultScreenOps.kt:201`) and 1 to write (:242) | 1 per entry, 0 to write |
| Change PIN, Forgot PIN, Delete vault, Start a new vault | PIN or confirm, no biometric | Unchanged |

On a v1 vault before the update, every row above keeps today's prompts.

## `ConfirmationActivity` (focus 5)

- `onStop = { service.stopAgent(); finish() }` is at `ConfirmationActivity.kt:65`.
- The parameter is `onStop: () -> Unit,` at :100.
- The button is `TextButton(onStop) { Text("Stop", color = Color.White) }` at :119, inside the header `Row` (:114-120).
- The header keeps the icon and the agent-name `Text` with `weight(1f)`.
- The card line is at :124: `if (payment) Text("FSB fills the saved number after biometric approval. You decide whether to pay.")`. Change it to "FSB fills the saved card on this phone. You decide whether to pay."
- **No test pins the Stop button or `onStop`.** The other `stopAgent` pins stay untouched:
  - `SettingsWiringTest:40` (volume chord);
  - `IndicatorTest:346,359` and `RequestAnswerTest:19` (KillSwitch);
  - `ShellScreenTest:110` (ConsentActivity Kill Switch);
  - `SessionJournalTest:224` and `SessionRecordingTest:361` (the body of `stopAgent`).
- `ConsentActivity.kt:144` is the Kill Switch's call, not the sheet's.
- **New source test**, for example in `ConfirmationGateTest` or a new `ConfirmationSheetTest`:
  - `ConfirmationActivity.kt` contains no `stopAgent`, no `onStop` and no `TextButton(`;
  - it has exactly two `Button(` calls;
  - it contains `Text("Decline")` and the new card sentence;
  - it does not contain "biometric".

## Service touch-pause exemptions (focus 6)

`PhoneAccessibilityService.kt:640-649`:

```
643  val vaultApproval = vault.busy && (app == packageName || (VaultSurface.visible && app == "com.android.systemui"))
646  val tabPrompt = VaultSurface.prompting && VaultSurface.visible && app == "com.android.systemui"
647  val localApproval = app == packageName && (gateVisible || ReplyGrantActivity.isShowing() || ConsentActivity.showing || PairScanActivity.showing)
649  if (!vaultApproval && !tabPrompt && !localApproval) PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)
```

| Item | Survives? | Why |
|---|---|---|
| `vaultApproval` (:643) | **Remove.** Also edit :649 and the comment at :644-645. | It existed for `VaultActivity` (own package) and its system prompt (systemui over `VaultSurface`). Both go. The card sheet is `gateVisible`, already in `localApproval` (`showGate` sets it, :1239-1248). |
| `tabPrompt` (:646) | **Keep** | Tab unlock, the switch, the update prompt, the legacy move, and v1 operations before the update. |
| `vault.busy` (`VaultController.kt:40`) | **Keep** | Still read by `vaultSurfaceProtected()` (:1328), which refuses agent reads and screenshots while a fill types secrets (`deviceUiVisible`, captureSink :424-430). Pinned by `VaultSafetyTest:570` and `ScreenCaptureTest:61`. |
| `VaultSurface.prompting` / `promptOpened` (`VaultSurface.kt:42-53`) | **Keep** | The tab's prompts. |
| `VaultSurface.enter/leave` | **Keep** | Called by `VaultTab` (:220-232). `VaultActivity` was the other caller. Update the doc at `VaultSurface.kt:9-16`. |
| `PhoneVault.busy` | Does not exist | `grep` finds no such member. |

**j18 overlap:** j18 rewrites :641 to `if (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START && !protectedSession.active)`, right above :643. Expect a textual rebase conflict, and keep both edits.

**Unit A overlap:** Unit A deletes :651-662, right below :649. That is adjacent, so also expect a conflict.

## `ResultWords.kt` and the server (focus 7)

- **Table:** add `"vault_update_pending" to Words("...", "..."),` right after `vault_key_invalidated` (`ResultWords.kt:294-297`) and before `vault_field_empty` (:298).
  - Each entry must be one call of two plain string literals, with no `+`. The server test's regex reads the file (`phone-refusal-words.test.ts:18`).
  - j18 inserts its block after :303, so :297 avoids its hunk.
- **ResultWordsTest constraints:**
  - both sentences end with "." (:48-60);
  - no REMAPPED phrase (:259-265: "not found", "timeout", "timed out", "no tab", "relay" and others);
  - a sentence with the word `locked` must also contain "unlock" (:102-112);
  - the scan of sent codes (:28-35, :244-258) requires the table entry once the code is sent through `failure(` or `finish(fill,`.
- **Server: no source change is needed.**
  - `errors.ts:100` `VAULT_ERROR_CODE` matches `vault_update_pending`.
  - `resolveErrorKey` returns it (:241-243).
  - The `default` branch (:783-789) prints `Why: <the phone's error>` and the generic vault next step plus `NEVER_IN_CHAT`.
  - `phone-refusal-words.test.ts` reads every table entry automatically (:29-33, :57-69), and for `VAULT_CODE` codes it only requires `Next action: `.
  - So the phone's **why** must carry the instruction (the comment at `ResultWords.kt:252-253` says so). Example:
    - why: "The phone's vault needs a one-time update before an agent can fill from it, so nothing was filled. Ask the owner to open the Vault tab in the FSB app on the phone once and confirm the update there."
    - next: "Ask the owner to open the Vault tab in the FSB app on the phone once, then try the fill again. Never ask for a saved value in chat."
- **`parity-tools.ts`:**
  - :53 `'Fill the foreground app’s login on the phone after biometric approval.'` Note the curly apostrophe U+2019.
  - :73 `'Fill a saved card\'s number, and optionally its other fields, on the phone after approval and biometric authentication.'`
  - No test pins either string (grep of `vendor/fsb/mcp/test`).
- **Server tests:**
  - `phone-surface.test.ts:92` and :112 use `vault_not_unlocked` as a canned phone refusal. Switch the fixture to `vault_update_pending`, since fills no longer send `vault_not_unlocked`.
  - Add an assert that no `PHONE_TOOLS` description matches `/biometric/i`.
  - `phone-adapt.test.ts` pins nothing about prompts (only `vault_field_empty` at :397-401). The no-biometric assert can live there or in phone-surface.
- **Keep the `vault_not_unlocked` entry (:278-281).** ResultWordsTest needs only sent ⊆ table, and an older phone build may still send it. Its status mapping in `VaultController.failure` (:338) can go.

## Tests that pin the old prompts (focus 8)

| Test | file:line | What it asserts | Action |
|---|---|---|---|
| VaultSafetyTest `theEmptyFieldRefusalAlwaysCarriesItsFieldNames` | `vault/VaultSafetyTest.kt:224-245` | `VaultController` contains `VaultStore.operationCipher(service, write = false)` (:243). It has no `write = true` (:244). | Repoint to the new no-prompt call, still `write = false`. |
| VaultSafetyTest `theWrapKeepsTheEarlierKeySpecAndItsOwnAad` | :247-256 | Source has `"fsb.phone.vault.aes"` and `setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)`. WRAP_AAD is unchanged. There are 2 `updateAAD(WRAP_AAD`. No `setInvalidatedByBiometricEnrollment`. | Extend: both aliases are present; the unlocked spec block has `.setUnlockedDeviceRequired(true)` and no `setUserAuthentication`. This is the D-10 key-spec test. |
| VaultSafetyTest `anEmptyNamedFieldIsRefusedBeforeTheSheetAndTheFingerprint` | :367-381 | Order in `handle()`: entry, then field refusal, then `pending = fill` | Still holds. Add the `vault_update_pending` index between the field refusal and `pending = fill`. Rename "Fingerprint". |
| VaultSafetyTest `theSheetAndThePromptNameTheCardAsFsbsApprovalDoes` | :433-450 | `fillPromptDetail` outputs (:435, 444, 449) | Drop the `fillPromptDetail` parts. Keep `cardName` and `cardApprovalDetails`. |
| VaultSafetyTest `theControllerNamesTheCardWithTheseHelpers` | :452-457 | Contains `fillPromptDetail(fill.entry, fill.target.app)` (:456) | Remove that line. Add the D-10 asserts: no `authenticateVault`, `VaultActivity`, `showBiometrics` or `startActivity` in `VaultController`; `begin` and `resolvePayment` call `open(fill)`. |
| VaultSafetyTest `theMoveStartsEachPromptOnlyAfterTheLastOneHasClosed` | :487-551 | `operate` structure (:516-520, 527); callback counts == 2 (:528-530); `prompted`'s closed check (:540-541) | Recount once the update prompt is added (2 becomes 3). Keep the v1 prompted path. |
| VaultSafetyTest `theServiceTreatsTheVaultTabAndAnOpenPickerAsAPrivateSurface` | :553-579 | :557 the substring `VaultSurface.visible && app == "com.android.systemui"` (still in `tabPrompt`); :558 `if (!vaultApproval && !tabPrompt && !localApproval)`; :563-566 counts of 2 for `authenticateVault(activity`, `promptOpened`, callback and catch in VaultScreenOps; :570 `vaultSurfaceProtected` | :558 becomes `if (!tabPrompt && !localApproval)`. Add `assertFalse(service.contains("vaultApproval"))`. Recount :563-566. :570 stays. |
| VaultSequenceTest | `vault/VaultSequenceTest.kt:27-120` (FakePorts), :157-175 (one cipher use) | Pure order and one cipher use | No change unless `VaultPorts` changes. Use it as the model for the rewrap's fake ports. |
| VaultTabKeyTest | `vault/VaultTabKeyTest.kt:73-81` | `VaultTabKey.kt` never names `fsb.phone.vault.aes` or `VaultKeyWrap`; `VaultKeyWrap.kt` never names `VaultTabKey` | Keep. Never name `fsb.phone.vault.key` or `VaultKeyWrap` in `VaultTabKey.kt`. |
| VaultTabKeyTest `everyOtherPromptKeepsItsCancelButton` | :83-94 | `VaultController.kt` and `VaultScreenOps.kt` contain neither `USE_PIN` nor `negative` | Keep. Do not call any new identifier "negative". |
| VaultTabSourceTest `noVaultScreenKeepsCopiesOrLogsAndTheLockLogsNothing` | `shell/VaultTabSourceTest.kt:42-43` | The names list includes `VaultActivity.kt` | Remove it from the list. |
| VaultTabSourceTest `vaultActivityKeepsOnlyItsAuthorizationMode` | :77-89 | `VaultActivity` source | Delete the test. |
| VaultTabSourceTest `thePinLockNeverTouchesAKey...` | :101-117 | `VaultLock.kt` never names `VaultKeyWrap`, `operationCipher` or `VaultStore`; `VaultStore`, `VaultSequence`, `VaultFile`, `VaultKeyWrap` and `VaultController` never name `VaultLock` | Keep. The update must not live in `VaultLock`. |
| VaultTabSourceTest `theExportChecksThePasswordThenThePin...` | :521-562 | The order is password, PIN (`VaultLock.check`), `ops.operate(VaultCopy.EXPORT_PROMPT`, `write = false`, then the picker. No `authenticateVault` in the panel. | Keep. The PIN stays. Adjust if `operate`'s signature changes. Rename "behind one biometric" in its KDoc (:519-520). |
| VaultStatusTest | `shell/VaultStatusTest.kt:28-56` (fake readers and the `everything` names), :129-140 (`invalidated()` probe pins `keystore().getKey(KEY_ALIAS, null)`) | New readers need fakes and names. Renaming `KEY_ALIAS` breaks :137-140. | Update. |
| VaultRecoveryTest | `vault/VaultRecoveryTest.kt:124-152` (`vault_key_invalidated` words "A new fingerprint enrollment locked the vault on this phone"); :183-200 (`firstWriteCipher(VaultKeyWrap::wrapOperation, { it is KeyPermanentlyInvalidatedException })`, `replaceKey` marks legacy lost before `VaultKeyWrap.replaceKey()`, and `deleteEntry(KEY_ALIAS)` before `key(create = true)`) | Update to the split key functions. Keep the words unless they are generalized. |
| RulesLoadTest | `shell/RulesLoadTest.kt:29-31` (reads `VaultActivity.kt`), :36 (comment) | Delete those lines. |
| ScreenOrientationTest | `ScreenOrientationTest.kt:19-24` (`containsAll(... "VaultActivity" ...)`) | Remove `VaultActivity`. j18 edits :24-36 of the same test: expect a conflict. |
| ScreenCaptureTest | `shell/ScreenCaptureTest.kt:22-24` (`containsAll` with VaultActivity); :36-38 (secure list `["VaultActivity.kt","VaultTab.kt"]` and the `VaultActivity` FLAG_SECURE line) | The list becomes `["VaultTab.kt"]` (plus j18's two files if j18 lands first). Remove :37-38. |
| ConfirmationGateTest | `safety/ConfirmationGateTest.kt:100-116, 160-174` | Card deadline 40 s, and `VaultController` contains the gate's closedAs wording | **Unchanged.** Keep those strings in `VaultController`. Add the sheet test here or beside it. |
| SettingsWiringTest | `shell/SettingsWiringTest.kt:235-262` | `FILL_TIMEOUT_MS = 40_000`, `gate.open("use_payment_method"`, `SystemClock.elapsedRealtime() < fill.deadline`, the server's 42 s | **Unchanged.** Keep. |
| AuditLogTest | `safety/AuditLogTest.kt:164-172` | A fixture row `fill_credential` / "approved" / `vault_not_unlocked` | Optional: make it `"auto", "ok"` (a login is never "approved" now). |
| ResultWordsTest | `act/ResultWordsTest.kt:28-35` and the sentence rules | Checks the new entry automatically | No edit. It must pass. |
| Server `phone-refusal-words.test.ts` | :29-33, 57-69 | Reads the table | No edit. It must pass. |
| Server `phone-surface.test.ts` | :92, :112 | The `vault_not_unlocked` fixture | Switch it, and add the no-"biometric" description assert. |
| Manifest pins | `ScreenOrientationTest`, `ScreenCaptureTest` above. `BackupRulesTest` does not name `VaultActivity`. | - | - |

**New tests (D-10):**

- **Key spec source test:** the unlocked builder has `setUnlockedDeviceRequired(true)` and no auth calls. Also `isDeviceSecure` appears before key creation.
- **`kindOf` JVM test:** v1, v2, unknown, malformed and null blobs.
- **`VaultRewrap.run` on fake ports:**
  - the call order is unwrapOld, createNew, wrapNew, verify, commit, deleteOld;
  - nothing is deleted when commit, verify or create fails;
  - the old alias is not deleted while legacy entries remain;
  - the key array is zeroed;
  - an already-v2 blob makes no `unwrapOld` call.
- **Source tests on `VaultController`:**
  - `begin` routes a login to `open(fill)`;
  - `resolvePayment` routes to `open(fill)` after `consumeApproval`;
  - there is no `authenticateVault` or `startActivity`;
  - `failure("vault_update_pending")` sits before `pending = fill`.
- **The sheet test** (focus 5).

## Docs passages to update (focus 9)

Each change is a dated note. Delete no history.

| Passage | Where | Change |
|---|---|---|
| Secrets rule | `CLAUDE.md:19`; `.planning/PROJECT.md:75` | Replace with the D-09 sentence. |
| RD-VAULT | `.planning/REQUIREMENTS.md:102` | Add a sub-bullet `  - 2026-12-16 note (quick 261216-pn6): ...` in the existing style (example at :101, :187). |
| TOOL-A24 | `.planning/REQUIREMENTS.md:188` | Same. Also consider TOOL-A23's note at :187 ("a locked vault still answers 'not unlocked'"), which is stale for fills. TOOL-A26 at :190 (card gate) still holds. |
| Wire/PIN row | `.planning/REQUIREMENTS.md:241` | Append: since 261216-pn6 the key is wrapped by the unlocked-device key; the PIN or fingerprint guards the tab. |
| README | `README.md:225` ("You unlock the vault with your fingerprint or face"); `README.md:269` ("every value still needs one biometric", "Export .kdbx asks for the PIN again, never a fingerprint", import "behind one biometric" is implied) | Reword. j18 touches README :306+, and Unit A touches :304. No overlap with :225 or :269. |
| docs/ | `docs/android-distribution.md:143` mentions "vault screens". It is still true (the Vault tab). `docs/phone-capabilities.md` does not mention vault prompts. | No change needed. |
| DEVICE-GAP superseded checks | `android/DEVICE-GAP.md`: 4ct section :159-180 (bullet :164 "One fingerprint per fill..."; checks 3, 4 and 6 at :173, :174, :176); cvu section: check 4 :293, 9 :298, 12 :304, 13 :305, 17 :309, the 3b paragraph :323 ("behind one biometric"), 39 :340 | Mark them superseded in a new dated section at the end (Unit A and j18 also append there). |
| In-code docs | `VaultKeyWrap.kt:16-23`, `VaultTabKey.kt:24-26`, `VaultLock.kt:80,85`, `VaultSurface.kt:9-16,42`, `VaultScreenOps.kt:29-34,51-58`, `VaultTab.kt:203-208,1048-1053`, `VaultCards.kt:113-116,333`, `VaultTransfer.kt:214,393,684-689`, `VaultEdit.kt:9`, `VaultSequence.kt:5-7,57-59,75-80`, `VaultStore.kt:22,72-78,243-250`, `VaultRecovery.kt:3-8`, `VaultController.kt:74,185-189`, `ConfirmationGate.kt:65` | Comments only. Editing them in `VaultLock.kt` and `VaultTabKey.kt` does not change behaviour. Avoid `VaultStore.kt:468-474`: it is the `VaultEntryRules` KDoc beside Unit A's `appAllowed`. |
| Copy | `VaultCopy.kt:226` `LOAD_GROUPS_BODY` ("with one biometric"), `:367-368` `MOVE_BODY` ("then once more to save them all") | Reword. Add the update card's strings and the no-screen-lock sentence. |

**New DEVICE-GAP checks** (the plan's Verification 3 for this unit, plus the new risks):

1. The sheet shows only Decline and Allow (or "Fill card").
2. `fill_credential` fills with no prompt.
3. `use_payment_method` shows "Fill your card?", then fills with no fingerprint.
4. An existing vault asks for one fingerprint once in the tab, then never again.
5. Locking the phone makes fills refuse.
6. After the update, a new fingerprint enrollment no longer affects fills.
7. Legacy entries left before the update can still be moved, and the old key goes only after that.
8. With no screen lock, the tab refuses to create or update the vault, with words.
9. Export asks for the PIN and no fingerprint.

## Runtime State Inventory (the key move is a migration)

| Category | Items found | Action |
|---|---|---|
| Stored data | Prefs `fsb-phone-vault`, key `vault.key` (`VaultIndex.kt:152`): the v1 wrapped key. Legacy per-entry records (UUID keys) encrypted directly by `fsb.phone.vault.aes`. The `vault.legacy.lost` flag. `fsb-phone-vault.kdbx` itself is under the vault key and is **not** rewritten. | Data migration: v1 blob to v2 blob (the rewrap). Legacy records are untouched, and they keep the old alias alive. |
| Live service config | None. The vault never leaves the phone. | None. Verified by grep: no server state holds vault keys. |
| OS-registered state | AndroidKeyStore aliases: `fsb.phone.vault.aes` (retire after the move and the legacy sweep), `fsb.phone.vault.key` (new), `fsb.phone.vault.tab` (unchanged). The manifest activity `VaultActivity` (`taskAffinity com.fullselfbrowsing.phone.vault`, `excludeFromRecents`) goes with the APK update, and no state persists. | Code: the alias lifecycle in `VaultKeyWrap` and `VaultStore`. |
| Secrets and env vars | None | None |
| Build artifacts | The owner's global Homebrew FSB install runs this branch's server build (memory "owner-global-fsb-install"). The new `parity-tools.ts` descriptions reach it only after that refresh. | Note it in the landing steps. It is cosmetic. |

## Common Pitfalls (focus 10)

1. **Deleting `fsb.phone.vault.aes` while legacy entries exist destroys them.** `PhoneVault.decryptOperation` (`PhoneVault.kt:37`) uses it. Gate the delete on `entries().isEmpty() || legacyLost`, and sweep later.
2. **Reading "device locked" as "invalidated".** A locked device gives a generic `InvalidKeyException` from `Cipher.init`, not KPIE. Only KPIE, `UnrecoverableKeyException` or a missing alias with a v2 blob may lead to OfferNewVault. A mistake here offers to delete a healthy vault.
3. **An always-usable key on Android 15+ with no screen lock.** The flag is accepted and never bites. Check `isDeviceSecure()` before creation, before the update and before every use. For fills, map it to an existing code; `vault_unreadable` is suggested (see Open Questions).
4. **Android 12 to 14:**
   - removing the screen lock deletes the new key, so the vault is lost (this replaces today's "new enrollment loses it");
   - a Class 2 face unlock leaves the key unusable until a PIN or fingerprint unlock.

   The words for v2 loss should not say "fingerprint enrollment". `VaultCopy.Recovery.PANEL_TITLE` (:391-392) and `vault_key_invalidated` (`ResultWords.kt:294-297`) name enrollment, and `VaultRecoveryTest:128` pins the latter. Either leave them (v1-only cause) or add a v2 variant.
5. **The in-memory window of the key.**
   - Today: `VaultSequence.run` unwraps on the `fsb-vault` thread and zeroes in `finally` (`VaultSequence.kt:88-109, 202-206`).
   - Keep fills on exactly that path through `runUnprompted`, which computes the key step on the vault thread too.
   - The rewrap holds the key only from `unwrapOld` to its own `finally` on the same thread. Zero the verify copy as well.
   - Never pass the key array to main.
6. **The JVM seam.** JUnit cannot run AndroidKeyStore. Existing tests use:
   - ports interfaces: `VaultPorts` (`VaultSequence.kt:9-36`) with `FakePorts` (`VaultSequenceTest.kt:27-120`), and `VaultRecovery.ResetPorts`/`WipePorts` (`VaultRecovery.kt:38-75`);
   - the generic `firstWriteCipher<C>` (`VaultRecovery.kt:28-35`, tested with Strings);
   - `StatusReaders` fakes (`VaultStatusTest.kt:28-56`);
   - source-text asserts for Keystore specs (`VaultTabKeyTest`, `VaultSafetyTest:247-256`).

   Put the rewrap behind a `Ports` interface in the same style. Keep `kindOf` pure (org.json is real in tests, `build.gradle.kts:55`).
7. **Exhaustive `when` over `VaultFailure`.** `VaultScreenOps.stopped` (:320-324) and `VaultController.open` (:200-203) break when members are added.
8. **The tab prompt stopping the activity (cvu RESEARCH A7, DEVICE-GAP :285, :293).** If One UI stops the control panel for a BiometricPrompt, the tab locks, `ops.close()` cancels the prompt, and the update never completes. The update uses the same mechanism as Show and Save, so if those work on the S24 it works.
9. **Overlap with Unit A** (`PhoneAccessibilityService.kt`):
   - Unit A deletes :650-662 (window-state stop, adjacent to our :643-649) and the `no_go` branches at :313-322, :1174-1190 (not ours);
   - it may also touch `VaultController.accessCode` (:367-375) and `handle` :50-56 (no-go to `vault_unavailable`). Keep our `handle` insertion at about :77-78;
   - in `VaultStore.kt`, Unit A edits :481-482 (`appAllowed`), and our edits are at :22-195, :251-274;
   - Unit A also edits README :304, REQUIREMENTS :46/:54/:55/:171, PROJECT.md :23/:64, and appends to DEVICE-GAP. Expect a conflict only where both append to DEVICE-GAP.
10. **Overlap with j18** (read only: `git -C /private/tmp/fsb-261216-j18 diff e65dc51...HEAD`, 53 files):
    - `PhoneAccessibilityService.kt:641` (the touch `if`): adjacent, so a conflict;
    - `ResultWords.kt` (+53 after :303): insert ours after :297 to stay clear;
    - `AndroidManifest.xml` (two activities inserted right above the `VaultActivity` entry at :68): conflict when we delete it;
    - `ScreenOrientationTest` (:13-36, 89-93): conflict;
    - `ScreenCaptureTest` (:8-12, 33-51, 85): conflict on the secure list;
    - `SettingsWiringTest:34` (not ours), README :306 (not ours), DEVICE-GAP append (conflict at end of file).

    j18 does not touch `ConfirmationActivity`, the vault files, `parity-tools.ts` or the server words tests.

## Code Examples

```kotlin
// Pure, JVM-testable: which key wraps the stored vault key. org.json is real under unit tests.
internal enum class WrapKind { None, Biometric, Unlocked, Unknown }
fun kindOf(text: String?): WrapKind {
    if (text == null) return WrapKind.None
    val json = runCatching { JSONObject(text) }.getOrNull() ?: return WrapKind.Unknown
    return when {
        !json.has("v") -> WrapKind.Biometric          // e65dc51's {iv,data}
        json.optInt("v", -1) == 2 -> WrapKind.Unlocked
        else -> WrapKind.Unknown
    }
}
```

```kotlin
// The rewrap as ports, in the VaultRecovery.ResetPorts style, so its order runs on fakes.
interface RewrapPorts {
    fun storedText(): String?
    fun unwrapOld(): ByteArray            // with the cipher the update prompt authorized
    fun createNew()                       // isDeviceSecure, then unlockedKey(create = true); throws when refused
    fun wrapNew(key: ByteArray): String   // {"v":2,...}
    fun unwrapNew(blob: String): ByteArray
    fun commitIfStill(old: String, blob: String): Boolean
    fun legacyLeft(): Boolean             // readable legacy entries remain
    fun deleteOld()
}
```

## Validation Architecture

| Property | Value |
|---|---|
| Framework | JUnit 4.13.2 (Gradle, `src/test`), and `node:test` with tsx in `vendor/fsb/mcp` |
| Config | `android/app/build.gradle.kts:31,54-59` (`fsb.repo.root` system property for source tests) |
| Quick run | `cd /private/tmp/fsb-261216-pn6/android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.*' --tests 'com.fullselfbrowsing.phone.shell.*' --rerun-tasks` |
| Full suite | `cd /private/tmp/fsb-261216-pn6/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`, then `cd /private/tmp/fsb-261216-pn6/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .` |

| Decision | Behavior | Type | Where |
|---|---|---|---|
| D-01 | The sheet has Decline and confirm only, no `stopAgent`, and the new card line | source | new sheet test (ConfirmationGateTest or new file) |
| D-03 | Unlocked spec, `isDeviceSecure` gate, `kindOf` | source and unit | VaultSafetyTest :247-256 extended, new kindOf test |
| D-04 | Rewrap order, zeroing, legacy-gated delete, `vault_update_pending` before `pending = fill` | unit (fake ports) and source | new VaultRewrap test, VaultSafetyTest |
| D-05/06 | No prompt call in the controller; begin and resolvePayment call `open(fill)`; gate kept | source | VaultSafetyTest, ConfirmationGateTest, SettingsWiringTest (unchanged pins) |
| D-07 | `VaultActivity` gone from the manifest and source | source | ScreenOrientationTest, ScreenCaptureTest, VaultTabSourceTest, RulesLoadTest |
| D-08 | No `vaultApproval`; `tabPrompt` kept | source | VaultSafetyTest :553-579 |
| D-09/10 | Words on the server, descriptions with no "biometric" | node | phone-refusal-words (auto), phone-surface |

Wave 0 gaps: none in infrastructure. The new test files are listed above.

## Security Domain

| ASVS | Applies | Control |
|---|---|---|
| V6 Cryptography | yes | AndroidKeyStore AES-GCM-256 wrap, random IV from the Cipher, the fixed AAD, no hand-rolled crypto |
| V4 Access Control | yes | Fills require the paired agent, the device unlocked (`live()` checks `!locked()`, `VaultController.kt:285-288`, plus the Keystore's own check), the per-app access rule, the entry's app binding (`fillCheck`), and the agent switches. Cards also need the owner's sheet. |
| V2 Authentication | partly | The tab's PIN (PBKDF2) or fingerprint is unchanged. Export asks for the PIN again. |
| V5 Input | yes | `VaultFillInput.parse` is unchanged. |

| Threat | STRIDE | Mitigation |
|---|---|---|
| Unattended unlocked phone, the agent fills logins | Elevation | Accepted by the owner (FSB parity). The app binding, access rules, the logins switch and an audit row (consent "auto") remain. |
| No screen lock on Android 15+ makes the key always usable | Info disclosure | `isDeviceSecure()` gate before creation and every use |
| Key material lingering | Info disclosure | Zero in `finally` on the vault thread. Verify copies zeroed. |
| A locked-device error misread as loss leads to deleting the vault | Denial of service | Classify only KPIE, `UnrecoverableKeyException` or a missing alias as loss |

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|---|---|---|
| A1 | On Android 11 (API 30, keystore1), an unlocked-device-required key with no secure lock screen behaves like 12 to 14 or simply works. It is not documented. | Keystore | The round-trip verify plus the `isDeviceSecure` gate cover both outcomes. |
| A2 | `KeyStore.getKey` on the unlocked key works while the device is locked (only operations are refused) | Keystore | It only matters for the status probe, which runs from the unlocked tab. |
| A3 | No Samsung or Android 17 quirk exists for this flag (none found) | Keystore | Device check 6 in DEVICE-GAP |
| A4 | For a fill on a device with no secure lock, reuse `vault_unreadable` rather than adding a second new code | Pitfall 3 | Words are slightly generic. The alternative is a new code the owner did not name. |
| A5 | The owner's phone may hold legacy per-entry records not yet moved | Design | If none, the legacy-gated delete simply runs at once. |

## Open Questions (RESOLVED)

Resolved by the orchestrator's amendments in CONTEXT.md: 1 by A-03 (a new code, `vault_needs_screen_lock`), 2 by A-05 (a neutral variant in `VaultCopy.Recovery` only), 3 by A-06 (the explicit update only).

1. **Fills on a phone with no secure lock screen.**
   - Recommend refusing, since D-03 says "never always-usable".
   - The code is the planner's choice: `vault_unreadable` (no new code) or a new `vault_needs_screen_lock`.
2. **Recovery wording for a v2 key lost on Android 12 to 14** (screen lock removed). Keep the enrollment-only words (pinned by `VaultRecoveryTest:128`), or add a neutral variant. Recommendation: a neutral variant in `VaultCopy.Recovery` only. Keep `vault_key_invalidated` words, since a v1 vault before the update can still hit them.
3. **Should a tab operation on a v1 vault also perform the rewrap** (one prompt that does both)? D-04 says the tab "works as today until they update". Recommendation: no. Keep the explicit update only.

## Environment Availability

| Dependency | Needed by | Available | Version |
|---|---|---|---|
| JDK 17 | Gradle | yes | 17.0.15 (`/opt/homebrew/opt/openjdk@17`) |
| Android SDK | Build (compileSdk 37.2, `build.gradle.kts:10-11`) | yes | platforms 34, 35, 36, 37.2 under `$ANDROID_HOME` |
| Node and tsx | Server tests | yes | node v25.9.0 (CLAUDE.md targets 24; earlier tasks ran on this machine), tsx in `vendor/fsb/mcp/node_modules` |
| Phone or adb | Device checks | not used (rule) | Logged to DEVICE-GAP |

## Sources

### Primary (HIGH)
- [KeyGenParameterSpec.Builder](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder): `setUnlockedDeviceRequired` (with the Android 12 to 14 warning and the 15 fix), `setInvalidatedByBiometricEnrollment`, `setUserAuthenticationRequired`
- AOSP `frameworks/base/keystore/java/android/security/keystore2/KeyStoreCryptoOperationUtils.java` (`getInvalidKeyException`): LOCKED to `UserNotAuthenticatedException`, KEY_PERMANENTLY_INVALIDATED to KPIE, default `InvalidKeyException`
- AOSP `frameworks/base/keystore/java/android/security/KeyStoreException.java`: `KM_ERROR_DEVICE_LOCKED` to `ERROR_USER_AUTHENTICATION_REQUIRED`
- AOSP `system/security/keystore2/src/enforcements.rs`: `if unlocked_device_required { if self.is_device_locked(user_id) { ... Ec::DEVICE_LOCKED`; per-user lock set
- AOSP `system/security/keystore2/src/super_key.rs`: the UnlockedDeviceRequired super key, LOCKED when absent
- [aosp-mirror SharedPreferencesImpl.java](https://raw.githubusercontent.com/aosp-mirror/platform_frameworks_base/main/core/java/android/app/SharedPreferencesImpl.java): the `.bak` rename, the sync, and restore on load
- FSB extension `vault-fill.js:1-110` and `vault-service.js:70, 2289-2343` (local copy at `bilbao/.context/tmp/prep/fsbvault/extension/vault/`)
- This repo at `e65dc51`: every file:line cited above

### Secondary (MEDIUM)
- [/e/OS frameworks_base mirror commits](https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/25530406d7584bb9997bb5469c421d5b9547bedc): the same Android 12 to 14 warning text, used to corroborate
- [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16): no Keystore change listed

### Tertiary (LOW)
- [Samsung developer forum: Keystore key generation failure](https://forum.developer.samsung.com/t/inconsistent-keystore-key-generation-failure-on-samsung-devices/34045): generic, and does not name this flag

## Metadata

| Area | Confidence | Reason |
|---|---|---|
| Code map, tests and docs | HIGH | Read and grepped at `e65dc51` |
| Keystore behavior on Android 15+ | HIGH | Official docs plus AOSP source |
| Android 11 to 14 behavior | MEDIUM | Officially documented bugs for 12 to 14; 11 is unknown |
| Samsung or Android 17 | LOW | Absence of evidence |

**Valid until:** 2027-01-15, or until bilbao moves past `e65dc51` (line numbers).
