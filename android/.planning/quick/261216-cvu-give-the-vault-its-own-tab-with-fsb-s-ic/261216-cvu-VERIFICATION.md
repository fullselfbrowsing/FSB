---
phase: quick-261216-cvu
date: 2026-12-16
verified: 2026-12-16T21:05:53Z
status: human_needed
score: 21/21 must-haves verified
overrides_applied: 0
range: 7616e81..e441c6a (69 commits)
gaps_closed:
  - "Row 10: the export passphrase is drawn with clearAndSetSemantics { contentDescription = VaultCopy.PASSPHRASE_SHOWN }; VaultTabSourceTest pins that form and that the passphrase is drawn once; DEVICE-GAP checks 37 and 38 cover TalkBack and uiautomator dump."
---

# Quick task 261216-cvu: Vault tab verification report

**Goal:** Give the vault its own tab with FSB's icon, PIN setup and styling. Add groups, the card's CVV, expiry and billing fields, and KeePass .kdbx import and export. The PIN is 6 digits only, with optional biometric unlock beside it. The PIN locks the tab only. Every secret still needs a fingerprint or face, and the PIN never derives or protects a key.
**Verified:** 2026-12-16T21:05:53Z, worktree `/private/tmp/fsb-261216-cvu`, branch `quick-261216-cvu`, HEAD `e441c6a`
**Status:** gaps_found (one partial must-have). Device-only checks also remain; see the human verification list.
**Re-verification:** No, this is the first verification.

The sources for this check were the owner's asks, CONTEXT decisions D-01 to D-09, binding answers 1 to 10, and amendments 11 to 18. PLAN must_haves were also used, with amendments 17 and 18 overriding the plan's "6 or 8 digits". Every row below was checked in the code at HEAD, not taken from SUMMARY.md.

## Must-haves

| # | Must-have | Status | Evidence |
|---|---|---|---|
| 1 | The Vault is its own tab. The nav order is Overview, Sessions, Rules, Vault, Settings. The Overview's "Saved logins and cards" row switches to it. | VERIFIED | `shell/ControlPanel.kt:176-177` lists the five names with `R.drawable.ic_vault` fourth. `:145` has `"Vault" -> VaultTab()`. `:88` has `openVault = { tab = "Vault" }`, used at `:227`. |
| 2 | The icon is FA Free 6.6.0 solid `vault` (U+E2C5): one filled path on a 576 x 512 viewport. Its provenance is in `design/fsb/PROVENANCE.md`, with the licence copied beside it and a README credit. | VERIFIED | `res/drawable/ic_vault.xml:2-10`. Its path data matches `.context/tmp/prep/vault.svg` character for character. The SVG's SHA-256 `cb94e16c...1188` equals the hash recorded at `design/fsb/PROVENANCE.md:42` (section at `:36-43`). `cmp` shows `design/fsb/icons/fontawesome-LICENSE.txt` identical to the package LICENSE.txt. The credit is at `README.md:321-323`. |
| 3 | VaultActivity keeps only its agent-authorization mode, and every owner screen lives in the tab. | VERIFIED | `shell/VaultActivity.kt:30`: `if (authorizationId == null) { finish(); return }`. The file is 75 lines. Its only launcher is `vault/VaultController.kt:138`. ConsentActivity no longer starts it (see the diff). |
| 4 | FLAG_SECURE is set on the tab only while it is shown. Only VaultActivity.kt and VaultTab.kt name it. VaultSurface feeds the service's refusal and the systemui exemption. | VERIFIED | `shell/VaultTab.kt:213-216` adds the flag and clears it in `onDispose`. The lifecycle-tied surface count is at `:217-235`. `ScreenCaptureTest.kt:36` asserts exactly those two files. `shell/VaultSurface.kt:40` reads `count > 0 \|\| pickerOpen(clock())`. `PhoneAccessibilityService.kt:1185` reads `vault.busy \|\| VaultSurface.visible`, and `:600`, `:603` hold the systemui exemption. |
| 5 | The PIN is exactly 6 digits: PBKDF2-HMAC-SHA256, 16-byte salt, iterations calibrated to about 250 ms within 100k to 2M, constant-time compare. FSB's throttle applies (5 free tries, then 30 s doubling to 15 min). The try is committed before the derivation. A wrong length is neither derived nor counted. Prefs are `fsb-phone-vault-lock`. | VERIFIED | `vault/VaultLock.kt:377` has `LENGTH = 6`, and `:269` has `valid()`. `:152` returns BadLength before any derivation. The commit-before-derive is at `:162-172`. `MessageDigest.isEqual` is at `:185`. `SALT_BYTES = 16` is at `:292`. `TARGET_MS = 250L` and MIN/MAX at `:381-383`. PBKDF2WithHmacSHA256 at `:621-624`, calibrate at `:631-634`. PinThrottle at `:52-62`. `PREFS` at `:376`. Setup has no length choice (`shell/VaultTab.kt:361-399`). VaultLockTest: 28 tests green, including `onlySixDigitsAreStoredAndARefusalNeverDerives`. |
| 6 | The PIN never derives, wraps or unwraps a key. `VaultLock.kt` names no key type. | VERIFIED | `grep -nE "Cipher\|KeyStore\|SecretKeySpec\|VaultKeyWrap\|operationCipher\|VaultStore\|VaultTabKey" vault/VaultLock.kt` returns nothing (exit 1). |
| 7 | The tab locks on Lock Vault, on ConsentActivity stop (not on a configuration change), on screen-off whatever the picker hold, and on process death (memory-only state). The picker hold lasts at most 5 min. Locking closes the screen's operations. | VERIFIED | `shell/ConsentActivity.kt:263` (`cameBack`) and `:269` (`if (!isChangingConfigurations) VaultLock.leave(...)`). `vault/VaultLock.kt:358` has `HOLD_MS = 300_000L`. The screen-off receiver is at `:417` and `:429`. `screenOff()` at `:587-590` locks whatever the hold. The state is a `MutableStateFlow` in an object at `:385`. `shell/VaultTab.kt:240-242` builds a new `VaultScreenOps` per unlock and closes the old one on dispose. |
| 8 | Fingerprint unlock is optional and off by default. It shows only once a PIN exists, and is disabled with "Set up a fingerprint..." when no strong biometric is enrolled. It uses its own key `fsb.phone.vault.tab` (AES-GCM, encrypt only, auth required, AUTH_BIOMETRIC_STRONG, `setInvalidatedByBiometricEnrollment(true)`). The key protects nothing. "Use PIN" is the prompt's negative button. A success unlocks only in the generation it started in. | VERIFIED | `vault/VaultTabKey.kt:32` (ALIAS), `:52-67` (the key spec, including `:62` `setInvalidatedByBiometricEnrollment(true)`), and `:100-105` (the fixed token is encrypted and the output zeroed and dropped). The vault key is a separate alias, `fsb.phone.vault.aes` (`VaultKeyWrap.kt:25`). `VaultTabKey` is referenced only from `shell/VaultTab.kt`. The switch, shown only when `pinLength > 0`, is at `VaultTab.kt:742` and `:854-920`. The locked prompt is at `:527-590`. `VaultLock.unlockByBiometric` at `VaultLock.kt:518-526` checks the generation and the Locked state. `VaultBiometric.kt:26-28` sets BIOMETRIC_STRONG and the negative text. Copy is at `VaultCopy.kt:72-83`. VaultTabKeyTest: 5 green. |
| 9 | Reset paths delete the tab key and the setting. Forgot PIN and Delete vault wipe the vault file, wrapped key, index, denied groups, switches, backup record and legacy entries, then forget the PIN. | VERIFIED | `shell/VaultTab.kt:481-489` (`wipeVault`: `resetVault`, then `VaultLock.forget`, then `VaultTabKey.deleteLater()`). Start a new vault is at `:1006-1012`. `VaultLockStore.clear()` runs `prefs.edit().clear()`, which also removes the `biometric` key (`VaultLock.kt:216`). `vault/VaultStore.kt:151-159` and `:182-195`, and `VaultRecovery.kt:83-87`. |
| 10 | Secrets are never put in the accessibility tree (B-CR-01 fix). | FAILED (partial) | Fixed parts: Show (`shell/VaultCards.kt:312-313`, `clearAndSetSemantics { contentDescription = heard }`); the forms' eye lines (`VaultForms.kt:332`); masked secret inputs (`VaultTransfer.kt:880-885`); PIN boxes masked, drawing a bullet only (`PinBoxes.kt:96-103`, `:140`). Not fixed: the generated export passphrase is a plain `Text` at `shell/VaultTransfer.kt:823`, and `VaultTabSourceTest.kt:527` pins that form. See Gaps. |
| 11 | Import caps nesting (C-CR-01) and checks FSB's IMPORT_LIMITS before any KDF. It refuses DOCTYPE, ENTITY and non-UTF-8, and caps the inflated payload and the XML. | VERIFIED | `vault/VaultImport.kt:185` has `MAX_DEPTH = 256`, enforced at `:328-364`. The vault threads get a 16 MiB stack (`:59`, `:648`), and `StackOverflowError` is caught at `:873`, `:906` and `:944`. DOCTYPE, ENTITY and encoding are checked at `:313-323`, and the inflate and XML caps at `:100-160`. `checkFirst` runs `KdbxHeaderCheck.check` before `sampleOnce()` and before `openJob` (`:846-866`). `KdbxHeaderCheck.kt:50-57` matches FSB `kdbx-engine.js:107-115` at 83b9b3ba (25 MiB file and key file, 1 GiB, 100 iterations, 16 lanes, 1e9 AES rounds). The one decode call is `VaultFile.kt:157`, with `contentParser = guard.parser()`. |
| 12 | Import flow: any-type picker plus an optional key file; password typed in the tab; estimate over 120 s with Continue or Cancel; screen kept on while opening; preview; Merge or Replace; app suggestions; one biometric. | VERIFIED | `shell/VaultTransfer.kt:248` and `:264` (`OpenDocument()`), the picker hold at `:277` and `:289`, `FLAG_KEEP_SCREEN_ON` while opening at `:244-245`, and Merge or Replace at `:439-440`. `KDF_BUDGET_MS = 120_000L` is at `VaultImport.kt:477`. `Preview` is at `:1021`, `suggestApps` at `:1341` and `ImportMerge` at `:1416`. `VaultStore.kt:425` and `:433`. VaultImportTest: 52 green. |
| 13 | Export uses Argon2d at 64 MiB and 2 lanes with 2 to 100 calibrated iterations (target 1000 ms), KDBX 4.0, AES, no deletions and no FSB_* data. The password is a generated 6x4 Crockford passphrase or the owner's own of 14 to 1024 characters. The PIN is asked again, plus one biometric. The file goes through CreateDocument and is named FSB-vault-YYYY-MM-DD.kdbx. FSB's engine opens it. | VERIFIED | `vault/VaultExport.kt:67-78` (ExportKdf) matches FSB `EXPORT_KDF` at `kdbx-engine.js:124-131`. Also: `:22` and `:28` (password limits), `:41` (`generatePassphrase`), `:61-62` (file name), `:84-88` (calibrate), `:126-130` (Argon2d), `:185` (`FormatVersion(4, 0)`), `:190` (`deletedObjects = emptyList()`), `:192` (FSB_ filter). The picker is `VaultTransfer.kt:657`. The read-export rerun is below. |
| 14 | The card form has CVV, expiry and billing fields in FSB's order. | VERIFIED | `shell/VaultForms.kt:188-223` runs App, Nickname, Cardholder Name, Card Number, Expiry Month, Expiry Year, Security code, Billing Name, Line 1, Line 2, City, State / Region, Postal Code, Country, then Group. The 13 FSB labels match `control_panel.html` at 83b9b3ba in the same order (`VaultCopy.kt:181-205`). |
| 15 | Login and card validation follow FSB's saveLoginModal and saveCardModal, with the phone's "Choose an app" rule. | VERIFIED | `VaultCopy.kt:168` ("Choose an app"), `:180` ("Enter a password or another field") and `:211` (FSB's `badExpiry` text, word for word). The badExpiry check runs only on a changed expiry (`VaultStore.kt:606`). VaultEntryRulesTest is green. |
| 16 | "Groups agents can use" is a tick tree with FSB's root exception. It saves the changed ticks into the denied set, which the agent path reads. | VERIFIED | `shell/VaultCards.kt:337-403` (the GroupsScreen and the `VaultStore.setDenied(context, GroupTicks.choices(...))` save). `VaultStore.kt:206-215`. The agent path reads the same set: `VaultController.kt:61` and `:197` (`VaultStore.denied(service)`). The screen is wired at `VaultTab.kt:1129`. VaultGroupsTest and VaultDeniedSaveTest are green. |
| 17 | Credential rows have an icon or letter tile and chips. Show takes one biometric, then displays the value for 10 s and clears it on lock or leave. Edit keeps the entry's place and pushes history. Delete asks for a confirm. | VERIFIED | `shell/VaultCards.kt:135-145`: `delay(10_000)`, cleared on lock, on dispose and when the row leaves. `VaultEdit.kt:158-181` (edit with `historyMaxItems`). `VaultStore.kt:386-398` (draft, edit, reveal). VaultEditTest is green. |
| 18 | The status card (32 dp orange box, "FSB vault", Not set up, Locked or Unlocked pill) and the Setup, Locked and Unlocked states use FSB's copy. | VERIFIED | `shell/VaultTab.kt:306-326`. `VaultCopy.kt:14` and `:19`, plus SET_UP, FORGOT, CHANGE_PIN, DELETE_VAULT, IMPORT_KDBX and EXPORT_KDBX at `:32`, `:45`, `:63`, `:67`, `:232` and `:335`. PinBoxes are 44 x 52 dp, radius 12, with a 2 dp orange border (`PinBoxes.kt:43-46`, `:137`). `NumberPassword` is at `:102`. |
| 19 | The backup line reads "Last backup: <date>" or "No backup yet". The nudge follows amendment 14, and the empty vault shows none. Import, Export and the nudge are hidden after a new enrollment. | VERIFIED | `vault/VaultExport.kt:278-302` uses FSB's thresholds 10 changes and 30 days, with `items > 0`. Visibility is gated by `canTransfer` at `VaultTab.kt:700-723` and `:774`. Copy is at `VaultCopy.kt:94-97`. |
| 20 | Both backup XMLs exclude the lock prefs. | VERIFIED | `res/xml/backup_rules.xml:8` and `res/xml/data_extraction_rules.xml:26` (cloud-backup) and `:37` (device-transfer) exclude `fsb-phone-vault-lock.xml`. The manifest has `allowBackup="false"` (`AndroidManifest.xml:40-42`). |
| 21 | The build and unit tests pass, and the forbidden scan is clean. | VERIFIED | See check 1 below. |

**Score:** 20/21 must-haves verified. One is partial (row 10).

## Check outputs

### 1. Gradle: `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`

- The result was `BUILD SUCCESSFUL in 31s`, with 44 actionable tasks, all executed. EXIT=0.
- The log printed `forbidden scan clean (12 needles)`. `node android/check-forbidden.mjs`, run on its own, printed the same.
- Totals, summed across the 91 XML files in `android/app/build/test-results/testDebugUnitTest/` (all from this run): **908 tests, 0 failures, 0 errors, 1 skipped**. The skip is `bridge.LanInteropTest`, an existing assumption.
- Per-class counts for this unit: VaultLockTest 28, VaultTabKeyTest 5, VaultImportTest 52, VaultExportTest 11, VaultSafetyTest 24, VaultTabSourceTest 23.
- The run built `android/app/build/outputs/apk/debug/app-debug.apk` (72,993,030 bytes).
- `export-calibration.txt` from this run reads `one-iteration-ms=40 iterations=25` (build machine).
- These totals match the orchestrator's figures: 908, 0 failures, 1 skipped, 12 needles.

### 2. FSB-engine round trip of a phone export

This run's `VaultExportTest` regenerated `android/app/build/vault-check/phone-export-cvu.kdbx` (15:00 local). FSB's engine was then run on it from the worktree root, read only, with the command from CONTEXT D-09 and SUMMARY Task 3b:

```
node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs \
  /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault \
  android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase'
4.0 argon2d aes
{"kind":"login","agentVisible":true,"group":"FSB"}
{"kind":"card","agentVisible":true,"group":"FSB"}
EXIT=0
```

As a negative control, the same file with the password `'not the passphrase'` printed `failed vault_import_bad_key undefined` and exited 1. The script only reads, and nothing in bilbao was written. Note: the local `node` is v25.9.0, not the project's Node 24 target. The check is a JS engine read, so the version does not affect the result.

### 3. Goal-backward code checks

These are covered in must-have rows 1 to 20.

FSB's IMPORT_LIMITS and EXPORT_KDF were read from `git -C /Users/lakshmanturlapati/conductor/repos/fsb show 83b9b3ba:extension/vault/kdbx-engine.js` (lines 100 to 131) and compared constant by constant. The card labels came from `control_panel.html` at the same commit.

### 4. Project rules

| Rule | Command | Result |
|---|---|---|
| No Co-Authored-By trailer | `git log 7616e81..HEAD --format=%B \| grep -i co-authored` | empty (exit 1). No trailer-like `Key: value` lines in any of the 69 messages. |
| Commit subject form | `git log 7616e81..HEAD --format=%s \| grep -vE '^(feat\|fix\|test\|docs)\(quick-261216-cvu\): '` | empty |
| The forbidden FGS word (`"data""Sync"`) | grep over every changed file, every commit message, and the `+` lines of the diff | 0 matches in each |
| No all-packages query permission | grep `QUERY_`+`ALL_`+`PACKAGES` in `android/app/src/main` | 0 matches. It appears only in planning docs as a rule, and in pre-existing README line 317, which this range did not change. |
| `indicator/OverlayBadge.kt` unchanged | `git diff --stat 7616e81..HEAD -- '**/indicator/OverlayBadge.kt'` and `git log` on it | empty, 0 commits |
| No emoji | Unicode emoji-range scan of all 68 changed files and all commit messages | 0 hits |
| Vendor tree | `git diff --stat 7616e81..HEAD -- vendor` | no changes, so no server tests were owed |

All rules pass.

## Gaps

### Gap 1 (BLOCKER for row 10): the generated export passphrase is in the accessibility tree

`shell/VaultTransfer.kt:823`:

```kotlin
Text(passphrase, fontFamily = mono, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
```

This is the same exposure B-CR-01 fixed for Show. FLAG_SECURE blocks captures, but it does not block `AccessibilityNodeInfo` reads. While the export panel is open, any other enabled accessibility service, or `adb shell uiautomator dump` from the Mac paired over Wireless debugging, can read the passphrase. The export file that passphrase opens holds the whole vault, and the save picker usually puts it in shared storage. FSB's own bridge is refused while the tab shows, so the agent path is not the leak. No review slice raised this; REVIEW-C does not mention semantics. `VaultTabSourceTest.kt:527` asserts the leaky call text, so the test suite would reject a correct fix as written.

**Fix:**

1. In `VaultTransfer.kt:823`, draw it as `Text(passphrase, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.PASSPHRASE_SHOWN }, fontFamily = mono, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)`. `clearAndSetSemantics` is already imported at `:46`.
2. Add `const val PASSPHRASE_SHOWN = "Generated password shown"` to `VaultCopy.kt`.
3. Change `VaultTabSourceTest.kt:527` to assert `Text(passphrase, Modifier.clearAndSetSemantics`.
4. Add a DEVICE-GAP check: `uiautomator dump` with the export panel open shows no passphrase.

The value stays visible on screen. Only TalkBack loses the ability to read it aloud, which matches the owner's B-CR-01 choice. A TalkBack user can still choose "Use your own password".

**If the owner wants TalkBack to read the generated passphrase**, accept the deviation with this override in the frontmatter:

```yaml
overrides:
  - must_have: "Secrets are never put in the accessibility tree (B-CR-01 fix)"
    reason: "The generated export passphrase stays readable by TalkBack so a screen-reader user can write it down; the owner accepts that other accessibility services and uiautomator can read it while the export panel is open"
    accepted_by: "<owner>"
    accepted_at: "<ISO timestamp>"
```

### Warnings (not scored)

- **W1. Review-fix device checks are missing from `android/DEVICE-GAP.md`.** The plan's hard rule says device checks go to DEVICE-GAP.md as not run. The checks added by the A/B and C fixes are listed only in SUMMARY.md ("Device checks to add", and the Review fixes C "Device checks"). DEVICE-GAP.md stops at check 36. Grepping it for `uiautomator`, "Password shown", reboot, 244 and the waiting line finds nothing. Fix: append them as checks 37 to 46 (listed under Human verification below).
- **W2. Some intermediate commits were red.** By SUMMARY's own account, `VaultTabKeyTest` failed from `ac6d56b` to `12fea37`, and a `VaultIndexTest` pin failed from `ac6d56b` to `1f9d604`. That breaks the plan's "no commit holds a failing test". HEAD is green. This only matters for bisecting.

### Info

- **Skipped review findings:** A-IN-07 (the picker hold on a departure), B-IN-03 (layering only), and the second half of B-IN-06 (the expectedGroupId conflict check). Each has a stated reason in its REVIEW's Fixes section.
- **Plain text fields in the edit form.** Notes and the billing fields are plain `OutlinedTextField`s, so their text is in the accessibility tree while the owner edits an entry. FSB's own inputs are the same. The plan's secret list governs the bridge, logs, prefs, `rememberSaveable` and the clipboard, all of which hold. The owner may still want to consider it.
- **Import marks survive a reset.** The import's "turn a switch on once" marks (`vault.agent.logins.auto`, `vault.agent.cards.auto`) are not removed by a reset. This is by design: they are keyed to the old root id.
- **Open owner questions in SUMMARY.md:**
  - Task 2: two biometrics per Edit; whether a card needs an app; one prompt per Show; Load groups.
  - Task 2b: Lock Vault opens no auto-prompt; the "or face" wording.
  - Task 3a: suggestions start unticked; Replace keeps legacy entries; phone KDF timings; the import password in a String; a failed choices commit.
  - Task 3b: secrets in Compose `String` state; the Replace confirm without legacy entries.
- **Deprecation warnings.** The build warns on `PasswordVisualTransformation` and value-based `BasicTextField` in PinBoxes, VaultForms and VaultTransfer. B-WR-01 records why the state-based secure field was rejected: it puts plain text in `editableText`.

## Human verification required

All of these need the owner's phone. None was run: no phone, emulator or adb was used in this verification. They remain after Gap 1 is closed, so the status then becomes human_needed, not passed.

Added to `android/DEVICE-GAP.md` by this unit (checks 1 to 36 of the 261216-cvu section):

| # | Check | Expected |
|---|---|---|
| 1 | Screenshot or record the Vault tab and its dialogs | Black. The other four tabs are not. |
| 2 | Leave with Home or Recents, then come back | The tab shows Locked. |
| 3 | Screen off, including during a vault file picker | The tab locks. |
| 4 | A biometric prompt from the tab (delete or move) | It does not stop the control panel; the tab is still unlocked after (RESEARCH A7). |
| 5 | Lock Vault or screen off during a prompt or a legacy move | It cancels; no further prompt appears. |
| 6 | The vault icon beside the other tab icons and in the orange box | Size and tint look right. |
| 7 | TalkBack on the PIN rows | One PIN field named by its label; each box reads "Digit N of M". |
| 8 | Forgot PIN and Delete vault | The tab is Not set up, with no entries and no legacy row. |
| 9 | Move the earlier vault's entries | One prompt per entry and one to save. |
| 10 | A new fingerprint enrollment | The new-vault panel shows, and Start a new vault works. |
| 11 | Add a login and a card with every field | `list_credentials` and `list_payment_methods` show metadata only. |
| 12 | Show password or Show card number | One biometric, 10 s on screen; cleared on leave, lock or screen-off; not selectable or copyable. |
| 13 | Edit | One biometric to open and one to save; the entry keeps its place, and history is kept (also in KeePassXC after export). |
| 14 | The app picker | Launcher apps with icons, search, 30 at a time; no-go apps left Off are missing; rows show icons or letter tiles. |
| 15 | Untick groups in "Groups agents can use" | Their entries, and those of child groups, are hidden from agents; the root row hides only ungrouped entries. |
| 16 | Dropdowns and the app picker | Black in a screenshot. |
| 17 | A pre-task vault | Groups shows Load groups, which takes one biometric. |
| 18 | Turn the fingerprint switch on | One fingerprint; Cancel leaves it off. |
| 19 | Switch on, then leave or screen off, then return | The prompt opens once by itself and unlocks; Lock Vault does not open it (A7). |
| 20 | Use PIN | The prompt closes and the PIN boxes work. |
| 21 | After a cancel | No auto-prompt until the next lock; the button still works, also during a PIN wait. |
| 22 | Add a fingerprint in Android settings | The switch turns off with "Your fingerprints changed..." and no prompt opens. |
| 23 | No fingerprint enrolled | The switch is disabled with "Set up a fingerprint in Android settings to use this." |
| 24 | S24 Ultra | The prompt offers fingerprint only, never Samsung's Class 2 face unlock. |
| 25 | After Forgot PIN, Delete vault or Start a new vault | The switch is off, and turning it on asks again. |
| 26 | A 360 dp phone | Six boxes at 44 x 52 dp on Setup and Locked; they shrink only inside Change PIN. |
| 27 | Import FSB's export, a KeePassXC file, and a KeePassXC file with a key file | Preview counts are right; entries land as the ticks allow. |
| 28 | KDF times on the phone, and a file over 120 s | The question shows minutes, with Continue and Cancel. |
| 29 | A slow open | The screen stays on, then dims normally. |
| 30 | The pickers | The tab stays unlocked; 5 min or more in a picker locks it. |
| 31 | Screen off while a picker is open | The tab locks. |
| 32 | The agent while a picker is open | Refused. |
| 33 | An export | Opens in KeePassDX and FSB; the picker suggests FSB-vault-YYYY-MM-DD.kdbx (A9). |
| 34 | A failed write | No empty file is left, and the tab says the file was not saved. |
| 35 | The nudge | Shows with entries and no export; clears after an export; the line shows the date. |
| 36 | After a new enrollment | Import, Export and the nudge are hidden; the panel points to importing an earlier export. |

Owed by the review fixes but not yet in DEVICE-GAP.md (W1):

| # | Check | Expected |
|---|---|---|
| 37 | TalkBack on a shown value and on the forms' eye line | It hears "Password shown", "Card number shown" or "Security code shown", never the value. |
| 38 | `uiautomator dump` while a value is shown | No value in the dump. After Gap 1, also none for the export passphrase. |
| 39 | Touch on any of the tab's own prompts during a live agent session | The agent is not paused. |
| 40 | The auto-prompt on One UI | It does not loop if the prompt stops the activity (A7). |
| 41 | A wrong PIN wait across a reboot | The full current wait restarts. |
| 42 | Lock or screen off during an import's derivation | The import stops at once. |
| 43 | Screen-on stages | On during Checking, Opening and Reading; not at the consent question. |
| 44 | A second file opened behind a slow one | "Waiting for the previous file to finish opening..." shows. |
| 45 | A 244-level nested database | Opens on the phone's 16 MiB thread. |
| 46 | The export's two-run KDF sample | Timing and resulting iterations on the phone. |

## Gaps summary

The goal is met in substance:

- The Vault is the fourth of five tabs under FSB's vault glyph, with correct provenance.
- The 6-digit PIN locks the tab only, with PBKDF2 and FSB's throttle, and never touches a key.
- Optional fingerprint unlock uses its own enrollment-invalidated key, which protects nothing, and every reset deletes it.
- The card form carries every FSB field in FSB's order, and groups gate what agents see.
- Import is bounded by FSB's limits before any KDF, with the C-CR-01 depth cap.
- Export writes a KDBX 4.0 Argon2d file that FSB's own engine opens.
- 908 tests pass, and every project rule holds.

One security must-have is only partly met. The B-CR-01 rule, "no secret value in the accessibility tree", holds for Show and the forms. It does not hold for the generated export passphrase, which is a plain `Text` that a source test pins. That is a one-line fix plus a test re-pin. After it, the status becomes human_needed: 36 logged device checks, and 10 review-fix checks that should be added to DEVICE-GAP.md, still need the owner's phone.

---

_Verified: 2026-12-16T21:05:53Z_
_Verifier: Claude (gsd-verifier)_

## Gap closure (orchestrator, 2026-12-16)

- Gap 1 is closed in f2ed0ef. `shell/VaultTransfer.kt` draws the generated passphrase as `Text(passphrase, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.PASSPHRASE_SHOWN }, ...)`, and `VaultCopy.PASSPHRASE_SHOWN` is "Passphrase shown", in line with "Password shown", "Card number shown" and "Security code shown". `VaultTabSourceTest` now pins that call and checks the passphrase is drawn once in the export panel.
- The ten device checks from the review fixes are now items 37 to 46 in `android/DEVICE-GAP.md`. Items 37 and 38 cover TalkBack and `uiautomator dump` for the passphrase.
- Rerun after the fix: `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave 908 tests, 0 failures, 0 errors, 1 skipped, and "forbidden scan clean (12 needles)".
- The uncommitted `.planning/REQUIREMENTS.md` edit the report noticed was the orchestrator's. It rewrites the out-of-scope row on a PIN vault for the .kdbx vault and the tab-only PIN, and it is committed with this report.
- Status is now human_needed: 46 checks in `android/DEVICE-GAP.md` for this quick task need the owner's phone.
