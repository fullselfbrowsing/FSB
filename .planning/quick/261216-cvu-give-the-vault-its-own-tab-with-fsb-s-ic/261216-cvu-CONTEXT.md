# Quick task 261216-cvu: context

Give the vault its own tab with FSB's icon, a PIN that locks the tab, and KeePass import and export.

This is Unit 4 of the plan the owner approved on 2026-12-16 (`/Users/lakshmanturlapati/.claude/plans/system-instruction-you-are-working-greedy-brook.md`, section "Unit 4"). It answers the owner's item 6 and the additions they asked for:

> 6. have vault as it's own tab with same icon as FSB is using ( and the pin setup and the styling and everything)

The additions were Groups; CVV, expiry and billing fields; and the KeePass `.kdbx` format.

Units that land first, in order:

| Unit | Quick task | What it covers | State |
|---|---|---|---|
| 3 | 261216-4ct | The vault as a KeePass file: `vault/VaultModel.kt`, `VaultFile.kt`, `VaultIndex.kt`, `VaultStore.kt` (`VaultOps`), `VaultSequence.kt`, `VaultKeyWrap.kt`, `VaultMigration.kt`, `KdbxHeaderCheck.kt` | Landed |
| 2 | 261216-600 | Per-app access and the Rules tab | Landed |
| 1 | 261216-9nc | Routing straight to the control panel, the Overview metrics, the Kill Switch and the "Saved logins and cards" row that opens VaultActivity's settings mode | Executing now; it edits `shell/ControlPanel.kt` and `ConsentActivity.kt` heavily |

Plan this unit only after 9nc lands, against the code as it is then.

## Owner decisions (2026-12-16, locked)

- **PIN:** a 6 or 8 digit PIN locks the Vault tab only. It never derives or protects a secret key. Every secret still needs a fingerprint or face, through the existing one-prompt-per-operation path from 4ct.
- **What agents see:** the same as FSB's agents, and never a password, card number, CVV or PIN.
- **Import and export:** `.kdbx` with a password, through Android's file picker.
- **Brought in after the first draft:** Groups; the card's CVV, expiry and billing fields.
- **Pending owner question from 4ct (WR-04):** "Start a new vault" after a new fingerprint enrollment. Keep that behaviour. Unit 4's export now gives the owner a backup, so the copy can mention restoring from an export.

## Decisions from the approved plan

### D-01 Icon and navigation

- **Icon file.** Create `res/drawable/ic_vault.xml` from Font Awesome Free 6.6.0 solid `vault` (U+E2C5).
  - The SVG is at `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/vault.svg`.
  - Its viewBox is 0 0 576 512, so use viewport 576 by 512.
  - The icon is filled, while the other tab icons are stroked.
- **Attribution.** The icon is under CC BY 4.0, and its licence is at `.../.context/tmp/prep/fa/package/LICENSE.txt`.
  - Add provenance to `design/fsb/PROVENANCE.md`.
  - Add an attribution line where licences are listed. Unit 5 adds the full licences screen; until then, use the README or a licences note.
- **Navigation order:** Overview, Sessions, Rules, Vault, Settings.

### D-02 `shell/VaultTab.kt`

- `FLAG_SECURE` is set while the tab is shown and cleared on dispose.
- A shared `VaultSurface` counter, tied to the lifecycle, replaces `VaultActivity.visibleScreens`. It feeds `vaultSurfaceProtected()` and the systemui-touch exemption in the service.
- `ScreenCaptureTest` allows `FLAG_SECURE` only in `VaultActivity.kt` and `VaultTab.kt`.

### D-03 PIN: `vault/VaultLock.kt`

- Stored in prefs `fsb-phone-vault-lock`, excluded from both backup XMLs.
- PBKDF2-HMAC-SHA256 with a 16-byte salt. Calibrate the iterations to about 250 ms, with a floor of 100k. Compare in constant time.
- 6 or 8 digits.
- FSB's throttle: 5 free tries, then a 30 s wait that doubles up to 15 min.
- The unlocked state lives in memory only. The tab locks on Lock, when `ConsentActivity` stops (not on a configuration change), and on process death.
- "Forgot PIN?" reset deletes the vault, its key and the lock, behind a confirm.

### D-04 Screens, with FSB's copy and states

Read FSB's vault UI at `83b9b3ba` for the exact copy.

- **Status card:** the vault icon in a 32 dp orange box, "FSB vault", and a pill reading Not set up, Locked or Unlocked.
- **Setup:** a 6 or 8 digit choice, then Enter PIN, Confirm PIN and "Set Up Vault". Setup also offers "Import a KeePass database".
- **Locked:** digit boxes that submit on the last digit, "Unlock Vault" and "Forgot PIN?".
- **Unlocked:**
  - Lock Vault, Change PIN and Delete vault.
  - Import .kdbx, Export .kdbx, and "Groups agents can use".
  - The two agent switches from 4ct.
  - A backup nudge: "Last backup: <date>" or "No backup yet".
  - Logins and Cards, with counts, search, Add login and Add card.
  - The legacy "Move N entries to the new vault" row from 4ct, while legacy entries exist.
- **Credential cards:**
  - The app icon, or a letter tile when the entry has no app.
  - Title and username, then chips: the group, "Hidden from agents" and "No app".
  - A card adds a brand pill, "•••• 4242 · Exp 08/2029" and the holder.
  - Show: a biometric, then the value for 10 s.
  - Edit, and Delete with a confirm.
- **Digit boxes:** 44 by 52, radius 12, with a 2 dp border that turns orange when filled or focused, over a hidden `BasicTextField` using `NumberPassword`.

### D-05 Forms

- **Login:** an app picker (installed launcher apps with icons and search), Title, Username, Password (with an eye toggle), Group and Notes.
- **Card:** App, Nickname, Cardholder Name, Card Number (live brand badge and Luhn check), Expiry Month and Year, Security code, Billing Name, Billing Address Line 1 and 2, City, State / Region, Postal Code and Country.
- Use the same order and validation copy as FSB.
- Saving goes through 4ct's `VaultOps` with one prompt. Edit is new: it needs a `VaultOps.edit` that keeps times through `modifyGroup` (see 4ct's warning about kotpass `modifyEntry` restoring times).

### D-06 Import

1. `ACTION_OPEN_DOCUMENT`, plus an optional key file.
2. The password is typed in the tab.
3. The header is checked against FSB's `IMPORT_LIMITS` (`KdbxHeaderCheck`) before Argon2 runs, on a background thread, with progress shown. Add the deferred 4ct item IN-04: a size limit on GZip and XML, and a DOCTYPE refusal.
4. A preview: counts, groups, and how many entries agents could use.
5. Merge (keeping UUIDs) or Replace.
6. Map entries to apps: a suggestion from installed app labels, which the owner confirms.
7. One biometric to save.
8. FSB's error codes and copy.

### D-07 Export

1. The PIN again, plus a biometric.
2. A suggested passphrase from FSB's `generatePassphrase` (24 Crockford base32 symbols), or the owner's own.
3. Argon2d, 64 MiB, 2 lanes, calibrated; KDBX 4.0 with no deletion records.
4. `ACTION_CREATE_DOCUMENT`.
5. Record the "Last backup" date.

### D-08 VaultActivity

- `VaultActivity` keeps only its agent-authorization mode (`AUTH_ID`).
- Its settings mode moves into the Vault tab, including the migration row.
- Unit 1's "Saved logins and cards" row then opens the Vault tab.

### D-09 Tests

- `VaultLockTest`: verify, wrong PIN, the throttle schedule, 6 or 8 digits only, and reset.
- Import tests: merge and replace on the fixtures in `android/app/src/test/resources/kdbx/`, and refusals before any KDF runs.
- Export: a JVM round trip, and once FSB's engine opens a phone export (`node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault <file> <password>`).
- Update `ScreenCaptureTest`, `BackupRulesTest` and `VaultSafetyTest` (`confirmation_pending` while the tab is visible).

## Hard rules

- Work only in `/private/tmp/fsb-261216-cvu`, on branch `quick-261216-cvu`. Rebase onto the bilbao branch after 9nc lands, before planning.
- Do not touch `indicator/OverlayBadge.kt`.
- Raw secrets never go on the bridge. The PIN never derives a key.
- No Co-Authored-By trailer on any commit.
- Never write the forbidden foreground-service-type substring.
- No QUERY_ALL_PACKAGES.
- No emoji.
- Tests are JUnit beside the code. There is no TDD gate.
- Build and test with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Do not install on, or run anything on, the owner's phone.

## Answers to the research's open questions (orchestrator, 2026-12-16)

These are binding for the plan.

1. **Replace** builds a fresh own database merged from the source, skipping the source's Recycle Bin. The preview's choices replace the denied set. The confirm uses FSB's delete-vault style of copy and shows the count.
2. **KDF time budget.**
   - Estimate the KDF time from the header before running it.
   - Above about 120 s, show the estimate and let the owner choose Continue or Cancel. Do not refuse.
   - Refuse only above FSB's hard `IMPORT_LIMITS`, or the phone's memory cap from 4ct, using FSB's `kdf_limits` copy.
   - Cancel drops the result. kotpass cannot be interrupted, so say that the work finishes in the background and is then discarded.
3. **Export calibration** keeps FSB's settings: an iteration floor of 2, a target of 1000 ms, Argon2d at 64 MiB with 2 lanes.
4. **Copy.** Keep FSB's text word for word wherever it still reads true. Where FSB says browser, site or website and that would be false on the phone, say phone or app instead.
5. **Forgot PIN and Delete vault** also delete the legacy entries. The confirm states the count of saved entries, legacy ones included.
6. **After a new fingerprint enrollment** (4ct WR-04), the copy for "Start a new vault" may now say "then import a .kdbx file you exported earlier". It must not suggest exporting now, because the locked file cannot be read.
7. **Recycle Bin** follows FSB: its entries are counted as `inRecycleBin` and never listed. The tab hides the bin group.
8. **Opening a file picker** (import, key file, export) must not lock the tab. Use a picker hold, so that only a real departure from the app locks it.
9. **Tests that pin VaultActivity** move to the new places. `VaultRecoveryTest`'s "never say export" check is rewritten to allow the import-an-earlier-export wording of answer 6, and still forbids "export now" wording.
10. **Size.** The plan has three self-contained tasks, each run by its own fresh executor, following the research's split:
    - lock, surface, icon and tab shell;
    - forms, cards, edit, Show and groups;
    - import, export and the backup nudge.

## Amendments after the plan check (orchestrator, 2026-12-16)

These are binding. They override answer 10 where the two differ.

11. **Four tasks, not three.** Task 3 becomes two tasks, as the plan checker's W1 suggests:
    - **3a, the import core:** the header check's compressed flag; the stream guard around the one decode call; the import runner; the preview; Merge and Replace. With VaultImportTest, KdbxHeaderCheckTest and VaultSafetyTest.
    - **3b, export and the transfer UI:** export; counting changes for backups; `VaultTransfer.kt`; the tab wiring; VaultExportTest; the read-export check; the recovery copy.

    Each is still run by its own fresh executor.
12. **FSB's form rules come from FSB's own source.** Port the login and card validation, the field order and the copy from `extension/ui/vault-page.js` at `83b9b3bae898441ee134af7b9fc4cafd6fc0e512` (`saveLoginModal` and `saveCardModal`). Read them with `git -C /Users/lakshmanturlapati/conductor/repos/fsb show "83b9b3bae898441ee134af7b9fc4cafd6fc0e512:extension/ui/vault-page.js"`, and the same for `vault-io-page.js` and `control_panel.html`. Keep the quotes.

    One deliberate phone difference: a login needs an app on the phone, because an entry with no app is never offered to agents. Show "Choose an app" only when a new login is saved without one. An imported login that never had an app can still be edited without one, and keeps its "No app" chip.
13. **The PIN never sees a rotation.** Quick task 261216-fhw fixes the FSB app's own screens to portrait, and it lands before this task is executed. Rotation no longer drops half-typed PINs or forms. Dark mode, font size, language and split-screen changes still recreate the screen; dropping half-typed input on those stays an accepted call.
14. **The backup nudge** follows FSB.
    - "Save a backup now" shows only when the vault has entries and has changed since the last export.
    - "Last backup: <date>" and "No backup yet" come from the stored last-export time.
    - An empty vault shows no nudge.
15. **Leaving the phone locks the tab, whatever the hold.** A screen-off locks the tab even while a file picker is open.
16. **A long import keeps the screen on** while the database is opening, so that answer 2's Continue is not defeated by the screen timeout.

17. **The PIN is 6 digits only** (owner, 2026-12-16: "keep 6 digits only"). This overrides FSB's 6 or 8 and every "6 or 8" in this CONTEXT and in the plan.
    - Setup has no length choice.
    - The lock accepts exactly 6 digits. Any other length is `BadLength`: refused before any derivation, and not counted.
    - The digit boxes are always six, at 44 x 52 dp, and keep the shrink-to-fit only as a guard.
    - Copy that said "6 or 8 digits" now says "6 digits".
18. **Optional biometric unlock of the tab** (owner, 2026-12-16: "optional biometric lock and unlock support alongside pin").
    - **The setting.** In the Unlocked state there is a switch, "Unlock with fingerprint or face". It is off by default.
      - It is shown only once a PIN exists. The PIN stays required, as the fallback and for Change PIN and Export.
      - Turning it on runs one prompt, and the switch turns on only if that prompt succeeds.
      - Turning it off deletes the key and the setting.
      - When `BiometricManager.canAuthenticate(BIOMETRIC_STRONG)` is not `BIOMETRIC_SUCCESS`, the switch is disabled with "Set up a fingerprint in Android settings to use this."
    - **The proof.** Unlocking uses the framework `android.hardware.biometrics.BiometricPrompt` through the existing `vault/VaultBiometric.kt`, with a `CryptoObject` over a dedicated Keystore key, `fsb.phone.vault.tab`. The key is:
      - AES/GCM, encrypt only;
      - `setUserAuthenticationRequired(true)`, with `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG)`;
      - `setInvalidatedByBiometricEnrollment(true)`.

      A successful encrypt of a fixed token is the proof. The key protects nothing, and the PIN still never derives or protects a key. The key code lives in a new `vault/VaultTabKey.kt`. `VaultLock.kt` still names no key, keystore or vault-store class.
    - **Locked state.** While the switch is on:
      - The prompt opens on its own once each time the tab becomes Locked and visible, but not again after the owner cancels it.
      - An "Unlock with fingerprint" button opens it again.
      - The prompt's negative button reads "Use PIN".
      - The PIN boxes stay usable throughout.
    - **On success.** The tab unlocks exactly as a correct PIN does, and the count of wrong PINs is cleared. A success that arrives after the tab locked again, or after the app was left (the lock generation changed), does not unlock. A PIN throttle wait does not block a biometric unlock.
    - **New enrollment.** If the key was invalidated, by a new fingerprint or by removing every fingerprint:
      - `KeyPermanentlyInvalidatedException` is caught, then the setting is turned off and the key deleted;
      - the Locked state reads "Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again."
    - **Resets.** Forgot PIN, Delete vault and Start a new vault delete the tab key and the setting.
    - **Storage.** The setting lives in the lock prefs file (`fsb-phone-vault-lock`), which is already excluded from backup and device transfer.
    - **Strong only.** Only `BIOMETRIC_STRONG` (Class 3) counts, as for every vault prompt. On the owner's Galaxy S24 Ultra that means fingerprint: Samsung's face unlock is Class 2.
