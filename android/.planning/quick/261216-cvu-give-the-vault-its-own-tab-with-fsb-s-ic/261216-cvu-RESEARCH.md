# Quick 261216-cvu: Vault tab, PIN lock, KeePass import and export - Research

**Researched:** 2026-12-16
**Domain:** Android Compose screen plus a vault core on kotpass 0.13.0; parity with FSB's vault at upstream `83b9b3ba`
**Confidence:** HIGH for the code facts (read in this session). MEDIUM for the risks that depend on device speed and memory.

Anchors: `vault/*` files are cited by line at `6f63e84`. 9nc rewrites `shell/ControlPanel.kt` and `shell/ConsentActivity.kt`, so those two are cited by function name only. FSB's files are cited at `83b9b3ba` (extracted with `git show`). kotpass is cited at `.context/tmp/prep/kotpass/src/app/keemobile/kotpass/` in the bilbao workspace.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

Copied verbatim from `261216-cvu-CONTEXT.md`.

#### Owner decisions (2026-12-16, locked)

- **PIN:** a 6 or 8 digit PIN locks the Vault tab only. It never derives or protects a secret key. Every secret still needs a fingerprint or face, through the existing one-prompt-per-operation path from 4ct.
- **What agents see:** the same as FSB's agents, and never a password, card number, CVV or PIN.
- **Import and export:** `.kdbx` with a password, through Android's file picker.
- **Brought in after the first draft:** Groups; the card's CVV, expiry and billing fields.
- **Pending owner question from 4ct (WR-04):** "Start a new vault" after a new fingerprint enrollment. Keep that behaviour. Unit 4's export now gives the owner a backup, so the copy can mention restoring from an export.

#### D-01 Icon and navigation

- **Icon file.** Create `res/drawable/ic_vault.xml` from Font Awesome Free 6.6.0 solid `vault` (U+E2C5).
  - The SVG is at `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/vault.svg`.
  - Its viewBox is 0 0 576 512, so use viewport 576 by 512.
  - The icon is filled, while the other tab icons are stroked.
- **Attribution.** The icon is under CC BY 4.0, and its licence is at `.../.context/tmp/prep/fa/package/LICENSE.txt`.
  - Add provenance to `design/fsb/PROVENANCE.md`.
  - Add an attribution line where licences are listed. Unit 5 adds the full licences screen; until then, use the README or a licences note.
- **Navigation order:** Overview, Sessions, Rules, Vault, Settings.

#### D-02 `shell/VaultTab.kt`

- `FLAG_SECURE` is set while the tab is shown and cleared on dispose.
- A shared `VaultSurface` counter, tied to the lifecycle, replaces `VaultActivity.visibleScreens`. It feeds `vaultSurfaceProtected()` and the systemui-touch exemption in the service.
- `ScreenCaptureTest` allows `FLAG_SECURE` only in `VaultActivity.kt` and `VaultTab.kt`.

#### D-03 PIN: `vault/VaultLock.kt`

- Stored in prefs `fsb-phone-vault-lock`, excluded from both backup XMLs.
- PBKDF2-HMAC-SHA256 with a 16-byte salt. Calibrate the iterations to about 250 ms, with a floor of 100k. Compare in constant time.
- 6 or 8 digits.
- FSB's throttle: 5 free tries, then a 30 s wait that doubles up to 15 min.
- The unlocked state lives in memory only. The tab locks on Lock, when `ConsentActivity` stops (not on a configuration change), and on process death.
- "Forgot PIN?" reset deletes the vault, its key and the lock, behind a confirm.

#### D-04 Screens, with FSB's copy and states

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

#### D-05 Forms

- **Login:** an app picker (installed launcher apps with icons and search), Title, Username, Password (with an eye toggle), Group and Notes.
- **Card:** App, Nickname, Cardholder Name, Card Number (live brand badge and Luhn check), Expiry Month and Year, Security code, Billing Name, Billing Address Line 1 and 2, City, State / Region, Postal Code and Country.
- Use the same order and validation copy as FSB.
- Saving goes through 4ct's `VaultOps` with one prompt. Edit is new: it needs a `VaultOps.edit` that keeps times through `modifyGroup` (see 4ct's warning about kotpass `modifyEntry` restoring times).

#### D-06 Import

1. `ACTION_OPEN_DOCUMENT`, plus an optional key file.
2. The password is typed in the tab.
3. The header is checked against FSB's `IMPORT_LIMITS` (`KdbxHeaderCheck`) before Argon2 runs, on a background thread, with progress shown. Add the deferred 4ct item IN-04: a size limit on GZip and XML, and a DOCTYPE refusal.
4. A preview: counts, groups, and how many entries agents could use.
5. Merge (keeping UUIDs) or Replace.
6. Map entries to apps: a suggestion from installed app labels, which the owner confirms.
7. One biometric to save.
8. FSB's error codes and copy.

#### D-07 Export

1. The PIN again, plus a biometric.
2. A suggested passphrase from FSB's `generatePassphrase` (24 Crockford base32 symbols), or the owner's own.
3. Argon2d, 64 MiB, 2 lanes, calibrated; KDBX 4.0 with no deletion records.
4. `ACTION_CREATE_DOCUMENT`.
5. Record the "Last backup" date.

#### D-08 VaultActivity

- `VaultActivity` keeps only its agent-authorization mode (`AUTH_ID`).
- Its settings mode moves into the Vault tab, including the migration row.
- Unit 1's "Saved logins and cards" row then opens the Vault tab.

#### D-09 Tests

- `VaultLockTest`: verify, wrong PIN, the throttle schedule, 6 or 8 digits only, and reset.
- Import tests: merge and replace on the fixtures in `android/app/src/test/resources/kdbx/`, and refusals before any KDF runs.
- Export: a JVM round trip, and once FSB's engine opens a phone export (`node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault <file> <password>`).
- Update `ScreenCaptureTest`, `BackupRulesTest` and `VaultSafetyTest` (`confirmation_pending` while the tab is visible).

#### Hard rules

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

### Claude's Discretion

CONTEXT.md has no section with this name. Everything the decisions leave open is a research recommendation in this file, and the Open Questions list it. Examples: where the PIN screen shows the lock wait, the picker hold, Replace semantics, the group tree in the index, and the phone's wording where FSB says "browser".

### Deferred Ideas (OUT OF SCOPE)

CONTEXT.md lists none. From FSB's UI, these parts are not in the decisions, so this unit leaves them out:

- one-time codes (OTP);
- "More fields";
- the idle-lock select;
- export key files (`.keyx`);
- the PIN-length nudge for 4-digit PINs;
- "Sign-in rules".
</user_constraints>

## Project Constraints (from CLAUDE.md)

- Never use emoji in code, logs, copy or docs.
- Never run applications automatically. Do not install on the owner's phone or run anything on it. When a device check cannot be done, log it and continue.
- Commits have no Co-Authored-By trailer. Planning docs are committed. (The orchestrator said not to commit this research.)
- Never write the forbidden foreground-service-type substring. No `QUERY_ALL_PACKAGES`. Do not set `isAccessibilityTool`.
- Raw secrets never go over the WebSocket bridge. The model sees only ids and masked metadata.
- PR #173 is the visual source:
  - Product palette, with the `#ff6b35` accent.
  - `dynamicColor` false, and Material3 used only as behaviour.
  - Radii 8/12/18/24.
  - Motion 150/250/400, with no bounce on the app's own screens.
  - Body text in the system sans; technical text in `Typeface.MONOSPACE`.
  - Sentence case.
- Tests are JUnit 4.13.2 in `src/test` beside the code, with no TDD gate.
- Use the stack as pinned: Kotlin 2.2.10, Compose BOM 2026.11.01, activity-compose 1.13.0 (`android/app/build.gradle.kts:45`) and kotpass 0.13.0 (`:53`). Do not add `security-crypto`. Do not add Google Fonts.
- Do not touch `indicator/OverlayBadge.kt`.

## Summary

Everything this unit needs already exists:

- **kotpass and the platform.** No new library is needed.
- **4ct's vault core:**
  - `VaultFile` for decode, encode and the own-file save;
  - `KdbxHeaderCheck` with FSB's `IMPORT_LIMITS`;
  - `VaultSequence` and `VaultStore` for one biometric per operation on the single `fsb-vault` thread;
  - `VaultModel`, which reads and writes the fields and apps;
  - `VaultIndex`, the plaintext listing.
- **FSB's UI copy and behaviour.** It is fully specified in `control_panel.html`, `vault-page.js`, `vault-keys.js`, `kdbx-engine.js` and decisions 0020 and 0022.

The work is in four places:

1. a Compose tab that copies FSB's states and copy;
2. a UI-only PIN lock (`VaultLock`);
3. four new vault operations: edit, reveal, merge or replace, and export;
4. a guarded import decoder.

kotpass gives exactly the hooks that IN-04 needs:

- `KeePassDatabase.decode(..., contentParser: XmlContentParser, cipherProviders: List<CipherProvider>)` (`database/Decoder.kt:29`).
- Both are public interfaces.
- The XML stream passes through the content parser. Wrap it to cap the size and to refuse `DOCTYPE`, `ENTITY` and any encoding other than UTF-8.
- The decrypted (still gzipped) KDBX 4 payload passes through `CipherProvider.decrypt`. That is before kotpass reads the inner-header binaries with `readByteArray(length)` (`database/header/DatabaseInnerHeader.kt:77`). A cipher wrapper can therefore inflate-count the payload against a cap first.

The KDFs are a different matter:

- `AesKdf`, `Argon2Kdf` and `BaseKdfProvider` are `internal`, and none can be interrupted.
- So cancelling an import means discarding its result.
- The phone should estimate the KDF time before running it.

The largest risks are not about correctness:

- kotpass's pure-Kotlin Argon2 and its per-round JCA AES-KDF (`cryptography/format/AesKdf.kt`, two `cipher.update` calls per round) may take tens of seconds, or minutes, for a desktop-calibrated KeePassXC file on ART.
- The SAF picker stops `ConsentActivity`, which would lock the tab in the middle of an import or export unless there is a picker hold.
- The unit is large, so split it three ways: tab shell and lock, then entries, then import and export.

**Primary recommendation:** Build the work in three tasks:

1. `VaultLock`, `VaultSurface`, the icon and a `VaultTab` shell that replaces VaultActivity's settings mode.
2. `VaultOps.edit` and `VaultOps.reveal`, the forms, the cards and the groups.
3. `VaultImport` (a guarded decoder, a FSB-port merge, replace and app mapping) and `VaultExport` (Argon2d 4.0, calibrated, no deletion records).

Every secret operation goes through `VaultStore.run` with one biometric. Every SAF launch is wrapped in a `VaultLock` picker hold.

## Architectural Responsibility Map

| Capability | Primary tier | Secondary tier | Rationale |
|---|---|---|---|
| Vault tab screens, digit boxes, forms, cards | Phone UI (Compose in `ConsentActivity`) | None | Owner-only surface. The agent is refused while it shows (`deviceUiVisible`). |
| PIN set, verify, throttle, lock state | Phone app process (`vault/VaultLock.kt`, own prefs, own thread) | Phone UI | UI gate only. It never touches the vault key. Its state is in memory plus prefs. |
| Secret reads and writes (add, edit, reveal, merge, replace, export) | Vault core (`VaultStore.run` on `fsb-vault`, `VaultSequence`) | Keystore plus biometric | 4ct's one-prompt-per-operation path. A single thread writes the vault's prefs. |
| Opening an import file (KDF, decrypt, parse) | Import worker (`fsb-vault-import` thread) | Vault core (header check, guards) | A long KDF must not block the agent's vault calls on `fsb-vault`. It needs no vault key. |
| Listing, counts, chips, groups | Plaintext index (`VaultIndex` in prefs) | Vault core rebuilds it after each op | Listing must not need a biometric. |
| Agent visibility (switches, denied groups) | Vault prefs, written on `fsb-vault` | Bridge reads (`agentEntries`) | The same rules as FSB's `isAgentVisible` and `inDeniedGroup`. |
| Capture protection | Window (`FLAG_SECURE` via `DisposableEffect`) | Service (`vaultSurfaceProtected`, `deviceUiVisible`) | The owner's screenshots are blocked by the window flag. The agent's capture is blocked by the service checks. |
| File in and out | Android SAF (`OpenDocument`, `CreateDocument`) | `Dispatchers.IO` stream copy | No storage permission. Sideload-safe. |

## Standard Stack

### Core (all already in the build; nothing new)

| Library | Version | Purpose | Why standard |
|---|---|---|---|
| kotpass `app.keemobile:kotpass` | 0.13.0 | KDBX decode, encode, models, Argon2 and AES-KDF | Already the 4ct engine. It is public API for `decode`/`encode` with `contentParser` and `cipherProviders` hooks [VERIFIED: kotpass source `database/Decoder.kt:29`, `database/Encoder.kt:26`]. |
| Compose BOM | 2026.11.01 | Tab UI, `BasicTextField`, dialogs with `SecureFlagPolicy` | Project pin. |
| activity-compose | 1.13.0 | `LocalActivity`, `rememberLauncherForActivityResult`, `ActivityResultContracts.OpenDocument/CreateDocument` | Already used: `ProductUi.kt:43`, and `ControlPanel`'s `AuditCard` uses `CreateDocument("application/json")` with `openOutputStream(uri, "wt")`. |
| lifecycle compose | via BOM/activity | `LifecycleEventEffect`, `LocalLifecycleOwner` | `BrandFoldSplash.kt` already imports `androidx.lifecycle.compose.LifecycleEventEffect`. |
| Platform `javax.crypto.SecretKeyFactory` `PBKDF2WithHmacSHA256` | API 26+ | PIN verifier | D-03. No library needed [CITED: developer.android.com/reference/javax/crypto/SecretKeyFactory]. |
| Platform `java.security.MessageDigest.isEqual` | platform | Constant-time compare | It is the standard constant-time byte compare [ASSUMED: constant-time since Java 6u17; ART's libcore follows]. |
| Framework `android.hardware.biometrics.BiometricPrompt` | API 30+ | Already wrapped by `authenticateVault` (`vault/VaultBiometric.kt`) | 4ct's path. Do not add androidx.biometric in this unit. |
| JUnit | 4.13.2 | Tests | Project pin. |

### Alternatives considered

| Instead of | Could use | Tradeoff |
|---|---|---|
| A guarded `XmlContentParser` that scans bytes, then calls `DefaultXmlContentParser` | A hardened `DocumentBuilderFactory` of our own | kotpass's unmarshal functions take its `org.redundent.kotlin.xml` node tree, so we cannot feed it our own DOM. The byte scan in front of the default parser is the only hook. |
| Discard-on-cancel for the KDF | A custom `KdfProvider` with an interruptible Argon2 | `KdfProvider` is public, but `BaseKdfProvider`, `Argon2Kdf` and `Argon2Engine` are `internal`. Rewriting Argon2 is hand-rolling crypto. Rejected. |
| `android:largeHeap="true"` | — | It affects the whole process and the accessibility service. Rejected. Use the header-check memory cap and catch `OutOfMemoryError`. |
| An export key file (`.keyx`) as FSB offers | — | Not in D-07. Deferred. |

**Installation:** none.

## Package Legitimacy Audit

This unit installs no external packages. Every capability uses dependencies already pinned in `android/app/build.gradle.kts` (kotpass 0.13.0, Compose BOM 2026.11.01, activity-compose 1.13.0), plus platform APIs. The Node check uses FSB's own engine in the existing prep folder.

| Package | Registry | Age | Downloads | Source repo | slopcheck | Disposition |
|---|---|---|---|---|---|---|
| (none new) | — | — | — | — | not run (nothing to check) | — |

**Packages removed due to slopcheck [SLOP] verdict:** none.
**Packages flagged as suspicious [SUS]:** none.

## Architecture Patterns

### System architecture diagram

```
Owner taps "Vault" tab (ControlPanel NavigationBar)
      |
      v
VaultTab (Compose, FLAG_SECURE on, VaultSurface.enter on ON_START)
      |
      +--> VaultLock.state()  -- NotSetUp --> Setup (6/8, Enter, Confirm, Set Up Vault | Import)
      |                       -- Locked  --> Digit boxes --(last digit)--> VaultLock.verify on fsb-vault-lock thread
      |                       |                                      (throttle written before PBKDF2; cleared on success)
      |                       -- Unlocked --> Unlocked page (reads VaultIndex, switches, denied, backup info)
      |
      |  Unlocked actions:
      |   Add/Edit/Delete/Show ---> operationCipher(write?) -> authenticateVault (1 biometric)
      |                             -> VaultStore.run on fsb-vault -> VaultSequence (open own kdbx, op, save, verify, index)
      |                             -> result on main (Show: value held 10 s in plain state)
      |
      |   Import: OpenDocument(*/*) [picker hold] -> read <= 25 MiB on IO -> password (+ key file)
      |           -> KdbxHeaderCheck (no KDF on refusal) -> KDF time estimate
      |           -> fsb-vault-import thread: kotpass decode with GuardedCipher + GuardedXmlContentParser
      |           -> Preview (counts, groups tree, agent-usable, app suggestions) -> Merge | Replace (confirm)
      |           -> 1 biometric -> VaultStore.run(VaultOps.merge/replace) -> denied groups + app mapping -> index
      |
      |   Export: password (generated or own, >= 14) -> PIN again (counted) -> 1 biometric
      |           -> VaultStore.run(read-only op: copy, strip, protect, Argon2d 4.0 header, encode, reopen-verify)
      |           -> bytes held in process holder -> CreateDocument("application/octet-stream") [picker hold]
      |           -> write "wt" on IO -> record last backup -> zero bytes
      |
      v
ConsentActivity.onStop (not isChangingConfigurations, no picker hold) -> VaultLock.lock() + drop pending import/export/reveal
Service: vaultSurfaceProtected() = vault.busy || VaultSurface.visible ; deviceUiVisible() also has ConsentActivity.showing
```

### Recommended file layout

```
android/app/src/main/java/com/fullselfbrowsing/phone/
├── vault/
│   ├── VaultLock.kt          # PIN verifier, throttle, in-memory unlocked flag, picker hold (task 1)
│   ├── VaultReset.kt         # or VaultRecovery.reset: delete file, key, index state and lock, always allowed (task 1)
│   ├── VaultEdit.kt          # VaultOps.edit / reveal / history trim (task 2), or extend VaultStore.kt's VaultOps
│   ├── VaultGroups.kt        # group tree for the index, denied-set rules (task 2)
│   ├── VaultImport.kt        # guarded decode, preview, merge port, replace, app suggestions (task 3)
│   └── VaultExport.kt        # passphrase, calibration, export copy and encode, file name (task 3)
├── shell/
│   ├── VaultSurface.kt       # process-wide visible counter (task 1)
│   ├── VaultTab.kt           # status card, setup/locked/unlocked, FLAG_SECURE (task 1; grows in 2 and 3)
│   ├── VaultScreenOps.kt     # operate(), moveLegacy(), afterPromptCloses() moved out of VaultActivity (task 1)
│   ├── PinBoxes.kt           # digit boxes over hidden BasicTextField (task 1)
│   ├── VaultForms.kt         # login/card forms, app picker (task 2)
│   ├── VaultTransfer.kt      # import/export flows in the tab (task 3)
│   └── AppIcons.kt           # loadIcons/AppIcon moved from ControlPanel (task 2)
└── res/drawable/ic_vault.xml # task 1
```

### Pattern 1: a secret op is a `VaultOps` lambda run through `VaultStore.run`

Follow `VaultActivity.operate(prompt, detail, verb, op, done)`. It gets `VaultStore.operationCipher(context, write)`, then calls `authenticateVault(activity, title, detail, cipher, cancellation, done)`, then `VaultStore.run(context, ready, authenticated, op, done)`. Move `operate`, `moveLegacy` and `afterPromptCloses` into `shell/VaultScreenOps.kt`. Make it a class that takes the `ComponentActivity`, and keep its member functions at 4-space indent. Then the substring pins in `VaultSafetyTest` (`"private fun moveLegacy("` … `"\n    }\n"`) only need a new path.

### Pattern 2: process-level state for long flows

Hold these in `object`s with Compose-observable state (`mutableStateOf`, or a `StateFlow` the tab collects):

- the import pending (file bytes, the opened `KeePassDatabase`, the preview, a generation number);
- the export pending (encrypted bytes, the file name).

The tab reads them with `collectAsState` or by reading the state directly. A recreated activity resubscribes and nothing is lost. A real stop (lock) clears them. Never put any of this in `rememberSaveable`.

### Pattern 3: a request counter switches tabs

9nc keeps `handledRulesRequests` and `LaunchedEffect(rulesRequest)` in `ControlPanel`. For the Overview's "Saved logins and cards" row, set `tab = "Vault"` directly inside `ControlPanel`. The `vault: () -> Unit` parameter then has no caller left. Remove it, and update 9nc's `ShellScreenTest` pin `ControlPanel(scan, vault, stop, rulesRequest)` to the new call. Read the 9nc code as it lands before choosing.

### Anti-patterns to avoid

- **`modifyEntry` for an edit.** kotpass's `modifyEntry` resets times and moves the entry to the end of its group (4ct finding). Use `modifyGroup(parent) { copy(entries = entries.map { if (it.uuid == id) updated else it }) }`.
- **`removeGroup`.** kotpass replaces `deletedObjects` there (a bug). This unit does not delete groups.
- **`LazyColumn` inside the panel.** The panel body is a `Column.verticalScroll(scroll)`. A lazy list inside it crashes with infinite height constraints. Render the first N matches and a "Show more" button, like `APP_ROWS = 30` in Rules.
- **`rememberSaveable` for a PIN, password, card number, CVV, revealed value or export passphrase.** Saved state goes into the task snapshot Bundle.
- **Putting `FLAG_SECURE` in `ConsentActivity.kt`.** `ScreenCaptureTest.everyScreenEitherBlocksCaptureOrBlanksItsRecentsCard` requires exactly one of the flag or `blankRecentsPreview()` per activity file, and ConsentActivity already blanks its preview.

## Q1. FSB's vault UI: copy and states (source of truth for the tab)

Sources:

- `extension/ui/control_panel.html` `#vault`, lines 1426 to 1998;
- `extension/ui/vault-page.js`: the `COPY` table at lines 62 to 233, `errorCopy` at 391, `needsBackup` at 496, `saveCardModal` at 2033, `brandOf` at 1963, `showSecret` at 1309, and `leave` at 2831;
- `extension/vault/vault-keys.js`.

[VERIFIED: git show 83b9b3ba]

### Header and status card

| Element | FSB copy | Phone wording (recommendation) |
|---|---|---|
| Section title and badge | "Vault", with a "Beta" badge | "Vault". Drop "Beta", or keep it; owner's call. |
| Intro | "Logins, one-time codes and cards FSB can fill for you. Encrypted on this device, in the KeePass format." | "Logins and cards FSB can fill for you. Encrypted on this phone, in the KeePass format." There are no OTPs on the phone. |
| Card | `fa-vault` icon in a 32 px box, radius-lg, primary background, `#ffffff` glyph; h3 "FSB vault"; status text; status pill | The same: 32 dp box, `orange` (#ff6b35) fill, white `ic_vault`, "FSB vault". |
| Status text (`COPY`) | checking "Checking vault status...", noVault "No vault configured. Create one to protect saved credentials.", locked "Vault is locked.", unlocked "Vault unlocked for this session.", wait "Too many tries · wait $SECONDS$ s", cantOpen "FSB can't open the vault on this device." | The same. |
| Pill (`PILLS`, around line 565) | none "Not set up" (dot danger), locked "Locked" (dot warning, pulse), unlocked "Unlocked" (dot success), blocked "Paused", unavailable "Unavailable" | Use `StatusBadge(label, hue)` from `ProductUi.kt` with `dangerHue`, `warningHue` and success. Honour reduced motion for the pulse, or drop the pulse. |

### Setup state (`#vaultSetupState`, decision 0022)

The elements, in order:

1. "Choose PIN length", with segmented buttons "6 digits" and "8 digits". The active one has a primary fill and white text.
2. "Enter PIN" (a digit-box row).
3. "Confirm PIN" (a digit-box row).
4. Helpers:
   - "Your PIN locks this vault. FSB asks for it once each time you open the browser." On the phone: "Your PIN locks this tab. FSB asks for it each time you come back to the app."
   - "FSB can't recover a forgotten PIN. Keep an export if you need a backup."
5. The "Set Up Vault" button. Nothing is sent before the button is pressed. A full Confirm row does not submit.
6. Below it, h4 "Import a KeePass database" and the button "Import .kdbx". Import with no PIN asks for a PIN first.

`setupVault` validation, in order:

1. A short Enter row shows allDigits "Enter all $COUNT$ digits".
2. A short Confirm row shows allDigits and keeps the digits.
3. A mismatch clears Confirm and shows pinsDiffer "PINs do not match".
4. Success shows the toast vaultCreated "Vault created" and sets `backupNudge = true`. The button shows "Creating..." while busy.

### Locked state

- "Enter your PIN to unlock".
- Helper: "Unlock to view, edit, autofill, or save passwords." On the phone: "Unlock to view, edit or save logins and cards."
- The last digit submits. "Unlock Vault" is for a PIN typed before the page was ready. "Unlocking..." shows while it runs.
- "Forgot PIN?" opens the reset confirm.
- Results:
  - success: toast "Vault unlocked";
  - wrong PIN: wrongPin "Wrong PIN · tries left: $COUNT$", or wait "Too many tries · wait $SECONDS$ s" once the tries left reach 0.

### Unlocked state

- Helper: "FSB asks for your PIN again after you close the browser, update FSB, or press Lock." On the phone: "FSB asks for your PIN again after you leave the app, or press Lock."
- Buttons: Import .kdbx, Export .kdbx, "Groups agents can use", "Lock Vault" (toast "Vault locked"), "Change PIN" and "Delete vault".
- Backup:
  - line `vaultBackupLine`: lastBackup "Last backup: $DATE$" or noBackup "No backup yet";
  - nudge panel: h4 "Save a backup now", "FSB can't recover a forgotten PIN. Export your vault to a .kdbx file and keep it somewhere safe.", and "Export .kdbx".
- "What agents see" card: "Over MCP and in autopilot" / "Titles, usernames, sites; card brand, last four, name and expiry." / "Never a password, code or card number." On the phone: "Over MCP", "Titles, usernames, apps; card brand, last four, name and expiry." The phone has no autopilot.
- Items:
  - tabs "Logins" and "Cards", with counts;
  - search placeholder "Search titles, usernames and sites" (phone: "Search titles, usernames and apps");
  - "Add login" and "Add card";
  - empty states:
    - logins: "No saved credentials yet. Credentials will be saved automatically when you sign in during automation, or you can add them manually." Phone: "No saved logins yet. Add one here."
    - cards: "No saved cards yet. Add one here so FSB can offer it at checkout."
    - search: "Nothing matches your search".
- Switches: FSB's are "Enable Auto-Login" and "Enable Saved Payment Methods". Use 4ct's phone names, "Let the agent use saved logins" and "Let the agent use saved cards".

`needsBackup()` (vault-page.js:496 to 504) is shown only while unlocked:

- If `backupNudge` is set (just created, or just imported), show it.
- Otherwise, with no `lastExportAt`, show it when there are any items.
- Otherwise show it when `changesSinceExport >= 10`, or when `changesSinceExport > 0` and more than 30 days have passed since `lastExportAt`.
- The date comes from `formatDate(lastExportAt)`. On the phone, use `java.text.DateFormat.getDateInstance(DateFormat.MEDIUM)`.

### Rows

- **`loginRow`:**
  - a letter tile (phone: the app icon or a letter tile);
  - the title;
  - the username or noUsername "No username";
  - chips: hiddenFromAgents "Hidden from agents" (warn tone) and the group (plain chip). The phone adds "No app" (warn tone);
  - actions: "Show password", "Edit" and "Delete".
- **`cardRow`:**
  - a brand badge (`BRAND_NAMES`: Visa, Mastercard, American Express, Discover, Diners Club, JCB; else unknownBrand "Unknown");
  - the title, or "Card";
  - "•••• 4242 · Exp MM/YY" (D-04 says "Exp 08/2029"; the index `expiry` is already MM/YYYY);
  - the holder;
  - chip "Hidden from agents";
  - actions: "Show card number", "Edit" and "Delete".
- **Show:** `SHOW_MS = 10000`. No clipboard. The value cannot be selected. It is cleared on leave (decision 0020).
- **Delete confirms:**
  - loginDeleteBody 'Delete saved credential for "$DOMAIN$"? This cannot be undone.' (phone: use the title);
  - cardDeleteBody "Delete this payment method? This cannot be undone.";
  - toasts "Credential deleted" and "Payment method deleted".

### Login form (FSB modal, phone order per D-05)

The phone order, with FSB's labels:

1. App picker (new on the phone; the analog of FSB's "Website / Domain"). Phone validation copy: "Choose an app", modelled on website "Enter a website, such as example.com".
2. "Title (optional)".
3. "Username / Email".
4. "Password", with an eye toggle ("Show password" / "Hide password").
5. Group (new on the phone; a select of the group tree, defaulting to the FSB save group).
6. "Notes (optional)".
7. Cancel / Save.

Rules:

- A new login needs a password: enterPassword "Enter a password".
- On edit, the password starts empty, with the helper "Leave blank to keep the saved password". Blank maps to `null` in `LoginInput`, which leaves the value as it is.
- Toasts: loginSaved "Credential saved" and loginUpdated "Credential updated". Titles: addLogin and editLogin.

### Card form (FSB `#cardModal`, order and copy)

| # | Label | Placeholder or help |
|---|---|---|
| 0 | App (phone only, first) | the app picker |
| 1 | "Nickname (optional)" | help "Shown in the card picker and saved-cards list." |
| 2 | "Cardholder Name" | "Name on card" |
| 3 | "Card Number" + brand badge ("Unknown" until detected) | "1234 5678 9012 3456"; help "Card brand is detected automatically as you type." |
| 4 | "Expiry Month" | select "Month", 01 to 12 |
| 5 | "Expiry Year" | "2029" |
| 6 | "Security code (optional)" | "123" |
| 7 | "Billing Name" | "Billing profile name" |
| 8 | "Billing Address Line 1" | |
| 9 | "Billing Address Line 2 (optional)" | "Apt, suite, unit" |
| 10 | "City" | |
| 11 | "State / Region" | |
| 12 | "Postal Code" | |
| 13 | "Country" | |
| note | "CVV and billing profile data are stored encrypted inside your local vault. Review local device security before using this feature." | |
| buttons | Cancel / "Save Card" | |

`saveCardModal` validation order (vault-page.js:2033):

1. A new card needs the number, the holder, and the month and year: cardRequired "Enter the card number, expiry and cardholder name".
2. The Luhn check: badCardNumber "Invalid card number".
3. The expiry must be in the future: badExpiry "Card is expired or expiry is invalid".
4. A non-empty code must match `^\d{3,4}$`: badCvv "The security code must be 3 or 4 digits".

On edit:

- The number and code start empty.
- numberKept "Saved number ends in $LAST4$. Leave blank to keep it."
- cvvKept "Leave blank to keep the saved code".

Toasts: cardSaved "Payment method saved" and cardUpdated "Payment method updated".

Brand detection, `brandOf` (1963):

| Prefix | Brand |
|---|---|
| `^4` | visa |
| `^(5[1-5]\|2[2-7])` | mastercard |
| `^3[47]` | amex |
| `^(6011\|65\|64[4-9])` | discover |
| `^3(0[0-5]\|[689])` | diners |
| `^35` | jcb |

The phone already has `VaultModel.detectBrand`, `luhnValid`, `parseExpiry` and `BRAND_LABELS`. Reuse them, and do not port the regexes again.

### PIN, reset and delete copy

- choosePin "Choose a PIN", changePin "Change PIN", currentPin "Current PIN", newPin "New PIN", createVault "Create vault", pinChanged "PIN changed".
- Reset (Forgot PIN):
  - resetTitle "Reset your vault?";
  - resetBody "FSB can't recover a forgotten PIN. Resetting deletes every login, card and one-time code in this vault. If you exported a .kdbx file, you can import it afterwards.";
  - resetConfirm "Delete everything and reset";
  - toast "Vault reset".
- Delete vault:
  - deleteVaultBody "Delete your vault? Entries that will be deleted from this browser: $COUNT$. Export a .kdbx file first if you want to keep them." (phone: "from this phone");
  - toast "Vault deleted".
- General errors:
  - conflict "This item changed since you opened it. Open it again.";
  - gone "That item is no longer in your vault.";
  - notSaved "FSB could not save that. Nothing changed.";
  - failed "Something went wrong. Nothing changed."

### Import copy (the modal "Import a KeePass database")

Fields:

- "Database password".
- "Key file (optional)", with "Choose key file", "Remove key file" and "Only if you use one with this database."
- Buttons Open / Import. Busy: "Opening the database..." then "Importing...".

Preview:

- importCounts "Logins: $LOGINS$. Cards: $CARDS$. One-time codes: $CODES$." On the phone, drop the codes clause, or keep it at 0.
- importOther "Other entries, such as notes: $COUNT$. FSB keeps them and never fills them."
- importExisting "Already in your vault: $COUNT$. FSB keeps the newer copy of each, and the older one in its history."
- importNoWebsite "Without a website: $COUNT$. FSB fills them once you add one." On the phone: "Without an app: $COUNT$. FSB fills them once you choose one."
- importHidden "Hidden from browser extensions in KeePassXC: $COUNT$. FSB never lists or fills them."
- importBinKept or importBinSkipped "In the Recycle Bin: $COUNT$. FSB leaves them out."
- "Agents can see the title, site and username of every login you import."
- Groups: "Groups agents can use", with "Agents list and fill only the logins and cards in the groups you tick. You can change this later on this page."
- topLevel "Not in a group", topLevelMerge "Not in a group, here or in your vault", groupEntries "Entries: $COUNT$", unnamedGroup "Unnamed group".
- turnsOnBoth, turnsOnLogin and turnsOnCards, for example "Importing turns on Auto-Login." Use the phone switch names.

Result:

- importDone "Import done. Added: $ADDED$. Updated: $UPDATED$. Unchanged: $UNCHANGED$."
- tooManyItems "This file holds more entries or groups than FSB can import."

Open refusals (`openErrorCopy`, wired to `KdbxHeaderCheck` reasons and to `VaultUnreadable`):

| Code, reason | Copy |
|---|---|
| bad_key | badKey "Wrong password or key file. Databases that need a YubiKey can't be opened in FSB." |
| bad key file (`key_file`) | badKeyFile "That key file can't be read." |
| not_kdbx | notKdbx "This file is not a KeePass database." |
| cipher (Twofish) | twofish "This database uses Twofish encryption, which FSB can't open. In KeePassXC, switch it to AES-256 or ChaCha20, save, and try again." |
| version, kdf, argon2_version, other | unsupported "This database uses settings FSB can't read. In KeePassXC, save it with the default encryption settings, then try again." |
| kdf_limits | kdfLimits "This database's key settings need more memory or time than FSB allows. In KeePassXC, lower them under Database Settings, then try again." |
| kdf_lanes | kdfLanes "This database asks for more threads (Parallelism) than FSB allows. In KeePassXC, set Parallelism to $MAX$ or fewer under Database Settings, then try again." (MAX = 16) |
| too_large | tooLarge "This file is too large. FSB imports files up to $SIZE$ MB." (SIZE = 25) |
| corrupt | damaged "This database is damaged, so FSB can't read it." |

### Export copy (the modal "Export your vault")

- Intro: "Creates a .kdbx file that KeePassXC and other KeePass apps can open. Anyone with the file and its password can read every login and card in it."
- "File password".
- Generated password:
  - choices "Use a generated password" and "Suggest another";
  - "Type it exactly as shown, dashes included.";
  - "Write it down or keep it in another password manager. FSB does not keep it and cannot show it again.";
  - checkbox "I have saved this password" (exportSaveFirst "Save the password first, then tick the box.").
- Own password:
  - "Use my own password", with "Confirm password";
  - "At least 14 characters. Don't reuse your PIN.";
  - passwordTooShort "Use at least $COUNT$ characters";
  - passwordsDiffer "The passwords do not match".
- "Deleted items are not marked as deleted in the file. Merging it into a KeePassXC database adds and updates entries; it never removes any."
- "Enter your PIN to export"; "Export"; busy "Exporting...".
- Done: exportDone "Saved to your downloads: look for $FILE$. Entries in it: $COUNT$." On the phone: "Saved $FILE$. Entries in it: $COUNT$." The SAF picker chose the folder.
- exportTooLarge "This vault is too large for FSB to export in one file."
- File name: `exportFileName` gives `FSB-vault-YYYY-MM-DD.kdbx` (vault-io-page.js:368).

### PIN rules (vault-keys.js)

- New PINs: `PIN.newLengths [6, 8]` (line 79).
- Unlock lengths: `[4, 6, 8]`. FSB keeps 4 only for its 0.9.95 legacy. The phone has no legacy, so it uses 6 or 8.
- `checkUnlockPin` (189): a PIN of the wrong length is refused before any KDF, and the try is not counted.
- `THROTTLE` (72):
  - `freeAttempts: 5`, `baseDelayMs: 30000`, `maxDelayMs: 900000`.
  - `delayAfter(f)` (404 to 407): 0 when `f < 5`, otherwise `min(30000 * 2^min(f-5, 16), 900000)`. So 5 failures wait 30 s, 6 wait 60 s, 7 wait 120 s, 8 wait 240 s, 9 wait 480 s, and 10 or more wait 900 s.
- `throttleStatus` (425):
  - `retryAfterMs = min(lockedUntil - now, delayAfter(failures))`, which bounds a clock that was set back;
  - `attemptsLeft = max(0, 5 - failures)`.
- `countedTry` (vault-service.js:889):
  - writes the incremented throttle before the attempt;
  - restores it on a non-PIN error;
  - clears it on success.
  - So a crash during the KDF counts as a failure (fail-safe).
- Reset: Forgot PIN and Delete vault both call `resetVault`, which deletes everything and returns to "Not set up".

## Q2. The PIN verifier: FSB's Argon2id against the phone's PBKDF2

| Aspect | FSB (vault-keys.js) | Phone (D-03) | Parity note |
|---|---|---|---|
| What the PIN does | Wraps the vault key: Argon2id (64 MiB, 1 lane, about 250 ms, 2 to 10 iterations) plus AES-GCM, AAD `fsb-vault-key/1`, salt 16 | Verifies a UI gate only. The vault key stays biometric-wrapped in Keystore | Intentional difference (owner decision). The phone's PIN protects no data cryptographically. |
| KDF | Argon2id, memory-hard | PBKDF2-HMAC-SHA256, 16-byte salt, calibrated to about 250 ms, floor 100k | PBKDF2 is not memory-hard. Someone holding a copy of `fsb-phone-vault-lock.xml` can try all 10^6 six-digit PINs on a GPU in seconds to minutes [ASSUMED: GPU PBKDF2-SHA256 throughput]. Acceptable only because the PIN unlocks no key. The prefs are app-private and excluded from backup. Say this in a code comment. |
| Compare | GCM tag | `MessageDigest.isEqual(stored, derived)` | Constant time. |
| Lengths | new 6 or 8; unlock 4, 6 or 8 | 6 or 8 only | Store `length` with the hash so the locked screen draws the right number of boxes (FSB does too). |
| Throttle | 5 free, 30 s doubling, 15 min cap, written before the attempt, bounded against clock rollback | The same constants and the same order | Port `delayAfter` and `throttleStatus` exactly. Use `System.currentTimeMillis()` for `lockedUntil`, with the `min()` bound. |
| Change PIN | Current PIN (a counted try), then the new PIN | The same; it rewrites salt, hash, iterations and length | A wrong current PIN counts toward the throttle. |
| Show | The PIN again (decision 0020) | A biometric through `VaultSequence` (D-04) | The biometric replaces FSB's PIN re-entry for Show. |
| Export | The PIN, after password validation | The PIN again, plus a biometric (D-07) | The phone asks for both. |
| Reset | Deletes the vault; FSB can't recover the PIN | "Forgot PIN?" deletes the vault, its key and the lock | The same, behind the resetBody confirm. |

Recommended `VaultLock` design:

- **Prefs keys** in `fsb-phone-vault-lock`: `v` (1), `salt` (base64, 16 bytes), `hash` (base64, 32 bytes), `iterations`, `length`, `failures`, `lockedUntil`.
- **Writes** use `commit()`, so the counted try is on disk before PBKDF2 runs.
- **Thread.** PBKDF2 runs on its own single thread, `fsb-vault-lock`, never on main. That serialises counted tries. A wait behind a long `fsb-vault` operation would stall unlock, so do not share that thread.
- **Calibration** runs only at set or change: time 20,000 iterations, then `iterations = max(100_000, round(250 / msPer20k * 20_000))`, capped at, for example, 2,000,000. Store the count with the hash.
- **Make the clock, the iterations and the prefs injectable**, so `VaultLockTest` runs fast. Pass a ports interface, as 4ct does with `VaultSequence` ports.
- **In memory:** `@Volatile var unlocked`, plus a picker hold (Q6).

## Q3. Import

### FSB's flow (vault-page.js `startImport`/`openImportFile`; vault-service.js `importPreview` 2156, `importVault` 2222)

1. Allowed only in states `none` or `unlocked`.
2. File over 25 MiB: refused before anything else.
3. "Opening the database...". Argon2 runs in a worker that is stopped after the open (vault-io-page.js).
4. `openFile` (kdbx-engine.js:716): with no password and a key file, it tries none and then an empty password.
5. Preview (`previewOf`, vault-io-page.js:256):
   - counts by kind;
   - entry ids outside the bin;
   - the group tree with usable logins and cards per group;
   - `existing` = file entry ids already held.
6. Commit. With no vault, Choose a PIN comes first. Then `importVault`:
   - denied groups are written first;
   - the file root maps to the vault root;
   - when the vault has no entries, the file is adopted;
   - otherwise `mergeInto(target, source, {includeRecycleBin: false})`.
7. Result stats `{added, updated, unchanged, moved, inRecycleBin, skippedRecycleBin, groupsAdded, total}`, and `importDone`.
8. FSB has no "Replace". The phone adds it (D-06), so Replace is new behaviour beyond FSB.

### What the phone already has

- `KdbxHeaderCheck.check(bytes, own = false, maxArgon2Bytes = Runtime.maxMemory()/2)` returns `Ok(HeaderInfo)` or `Refused(reason)`.
  - Reasons: `too_large`, `not_kdbx`, `version`, `corrupt`, `cipher`, `kdf`, `kdf_limits`, `kdf_lanes`, `argon2_version`.
  - `Limits`: 25 MiB file and key file, Argon2 1 GiB, 100 iterations, 16 lanes, 1e9 AES rounds.
  - It reads the compression flag (`KdbxHeaderCheck.kt:232` to 258) but does not expose it. **Expose it as `HeaderInfo.compressed`.**
- `VaultFile.decode(bytes, credentials, own, decoder)` (`VaultFile.kt:104` to 123):
  - runs the header check first;
  - rethrows `VaultUnreadable` unchanged;
  - maps `CryptoError.InvalidKey` to `bad_key` and any other `Exception` to `corrupt`.
  - `decoder` is injectable, and the default `kotpassDecode` is private (127). **Import passes its own guarded decoder.**
  - `OutOfMemoryError` is not an `Exception`, so it escapes. Catch it in the import worker.

### IN-04: the stream hooks kotpass exposes [VERIFIED: kotpass source]

`KeePassDatabase.decode` (`database/Decoder.kt:29` to 125) runs in this order:

1. `DatabaseHeader.readFrom`.
2. `KeyTransform.transformedKey(kdfProvider, ...)`: **the KDF**.
3. For 4.x: the header SHA-256, then the HMAC. A mismatch throws `CryptoError.InvalidKey`.
4. `decryptRawContent` (157 to 206): `cipher.decrypt(...)`, which returns the **decrypted, still compressed** bytes. They are then wrapped in okio `.gzip()` when `header.compression == GZip`. For 3.x the decrypted bytes are the stream-start bytes plus hashed blocks; gzip sits inside the blocks.
5. 4.x: `DatabaseInnerHeader.readFrom(rawContentBuffer)`. A binary is read with `source.readByteArray(length - 1)`, where `length` is a file-controlled `Int`. Through `.gzip()` this inflates on demand, so a gzip bomb in the inner header is unbounded memory.
6. `contentParser.unmarshalContent(inputStream, contextBlock)`: the XML stream, already inflated.

Hooks:

- **`XmlContentParser`** is a public interface with two `unmarshalContent` overloads (`ByteArray` and `InputStream`) and `marshalContent` (`xml/XmlContentParser.kt`). `DefaultXmlContentParser` is a public `object` (`xml/DefaultXmlContentParser.kt:15`). It calls `org.redundent.kotlin.xml.parse(source)`, which uses `DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(...)` with no hardening (`XmlBuilder.kt:73`). So kotpass on a desktop JVM resolves external entities and DTDs.
  - **Guard:**
    1. Read the stream through a counting cap. Past the cap, throw `VaultUnreadable("too_large")`.
    2. Refuse a UTF-16 or UTF-32 BOM, and any `encoding=` other than utf-8, with `corrupt`.
    3. Refuse any `<!DOCTYPE` or `<!ENTITY` (case-insensitive) in the bytes, with `corrupt`. KeePass never writes them. A literal `<!` inside values is escaped as `&lt;!`.
    4. Call `DefaultXmlContentParser.unmarshalContent(bytes, contextBlock)`.
  - This covers 3.x completely: its binaries are in the XML meta.
- **`CipherProvider`** is a public interface: `uuid`, `ivLength`, `encrypt`, `decrypt` (`cryptography/format/CipherProvider.kt`). Wrap each of `BaseCiphers.entries` with `CipherProvider by delegate`. In `decrypt`, when the header said 4.x and GZip, stream the result through `java.util.zip.GZIPInputStream` and count the inflated bytes up to a cap before returning. Past the cap, throw `VaultUnreadable("too_large")`. That bounds the inner-header binaries before kotpass reads them. It costs one extra inflate pass, bounded by the cap. Decide on the 4.x and gzip condition from the header, not from the `1f 8b` magic: a 3.x payload starts with 32 random stream-start bytes, which could begin with that magic by chance.
- **Key files.** kotpass parses XML key files with the same unhardened `parse` (`Credentials.parseKeyfile`: 32 bytes raw, 64 hex, otherwise XML, otherwise SHA-256). Run the same DOCTYPE, ENTITY and encoding scan on the key-file bytes before `Credentials.from(...)`. Map a refusal to `badKeyFile`, and cap the key file at 25 MiB (`MAX_KEY_FILE_BYTES`).
- **Caps (recommendation):**
  - inflated KDBX 4 payload `min(128 MiB, maxMemory/4)`;
  - XML `min(64 MiB, maxMemory/8)`. A DOM can be 5 to 10 times the XML size.

  Both caps are [ASSUMED]; real KeePass XML for thousands of entries is a few MiB. Make them parameters so the tests use small caps.

### Argon2 off the main thread: progress and cancellation

- `KdfProvider` is public, but `BaseKdfProvider`, `Argon2Kdf`, `AesKdf` and `Argon2Engine` are `internal` (`cryptography/format/BaseKdfProvider.kt`). There is no checkpoint for interruption.
  - Cancel means: bump a generation counter, drop the pending state, and ignore the result when it arrives.
  - The worker thread keeps running until the KDF ends.
  - Use one `newSingleThreadExecutor` named `fsb-vault-import`, so two imports never derive at once (twice the memory).
  - While an old job is still running, the next Open waits in the queue. Show "Opening the database..." until it is its turn.
- Progress cannot be measured inside the KDF, so show it as indeterminate.
  - Stage 1, "Opening the database...", runs until the `GuardedCipher.decrypt` hook fires. That hook means the KDF finished and the HMAC passed.
  - Stage 2, reading the entries, runs until the parser returns.
  - Both hooks can post the stage to the UI state.
- **Speed risk [ASSUMED, needs measuring on the device]:**
  - Argon2 is pure Kotlin, single-threaded, allocating `Array(memoryBlocks) { Block() }` (about 1 KiB each). Lanes run one after another, so the cost scales with memory times iterations.
  - KeePassXC calibrates to about 1 s with native multi-threaded Argon2, so a phone may take 5 to 30 times longer.
  - AES-KDF calls `cipher.update` twice per round (`AesKdf.kt`). FSB's own note says "KeePassXC's one-second benchmark lands near 90 million" rounds. At around 1 µs per JCA call on ART, that is minutes.
  - `rounds.toInt()` would overflow above 2^31. The header cap of 1e9 prevents that.
  - Recommendation: before the KDF, estimate the time from a short measured sample:
    - AES: time 100k `update` pairs with the same JCA calls.
    - Argon2: time one kotpass encode of an empty database at 8 MiB and 1 iteration, then scale by memory and iterations.
  - Refuse with `kdf_limits` (FSB's copy already says "more memory or time than FSB allows") when the estimate is over a budget, for example 120 s. Open Question 2.
- **Memory:**
  - The header check caps Argon2 at `maxMemory/2`.
  - The import also holds the file (25 MiB at most), the decrypted payload (about the same) and the parsed model. Use `(maxMemory - (totalMemory - freeMemory)) / 2` as `maxArgon2Bytes` at open time, or keep `maxMemory/2` and catch `OutOfMemoryError`.
  - On OOM, map to `kdf_limits` if the cipher hook has not fired yet, and to `too_large` after it has.
  - KeePassXC's default of 64 MiB fits any phone heap (typically 256 to 512 MiB) [ASSUMED]. Do not set `largeHeap`.
- **Empty password.** With a key file and no password, follow FSB's `openFile`: try `Credentials.from(keyData)`, then `Credentials.from(EncryptedValue.fromString(""), keyData)`. Each try runs the KDF, so show it as one stage. Before the second try, re-check the estimate against the budget at double the cost.

### Merge on kotpass (port of FSB `mergeInto`, kdbx-engine.js:1183)

FSB's rules, verbatim from its doc comment:

- keep UUIDs;
- the source root's contents go under the target root;
- an existing group or entry is merged where it is;
- for two copies of one entry, the newer by modification time wins and the older goes into history, unless a copy with that modification time is already there (`mergeEntry`, `mergeHistories`);
- trim history to the target's HistoryMaxItems (a new entry keeps all of its own);
- an entry the source moved more recently (`times.locationChanged`) than the target moved it follows to the matching group (`relocateEntry`);
- an existing group gets the source's group data when the source is newer (not the root);
- **deletion records in the source are ignored**;
- the source's Recycle Bin is skipped;
- custom icons and database custom data the target lacks are added, except `FSB_*`.

kotpass models are immutable data classes. Port it in two passes:

1. **Index.**
   - Flatten the target into `uuid -> (Entry, parentUuid)` and `uuid -> Group`.
   - Walk the source. Skip `source.content.meta.recycleBinUuid`. Map the source root to the target root.
   - For each source entry, decide its merged `Entry` and its destination parent.
   - For each new source group, create `Group(uuid = same, ...)` under the mapped parent.
2. **Rebuild.**
   - Rebuild the target tree recursively:
     - replace merged entries in place;
     - remove entries that moved;
     - append new and moved entries, and new groups, to their destinations.
   - Then `db.copy(content = content.copy(group = newRoot, meta = mergedMeta))`.

Supporting details:

- History max is `meta.historyMaxItems` (`models/Meta.kt:64`, where -1 means unlimited). For history entries, use `Entry.withHistory`, or `copy(history = ...)`.
- **Attachments.** A source entry's `binaries` refer to hashes in the source's binary pool: 4.x `innerHeader.binaries`, 3.x meta binaries. Copy the referenced `BinaryData` into the target's (always 4.x) `innerHeader.binaries`. Otherwise the save's reopen-verify passes but the attachments are gone. [ASSUMED API shape: VaultFileTest reads `reopened.binaries.getValue(hash)`, so a `binaries` accessor exists. Confirm how to write the Ver4x inner header.]
- Moving `Entry` objects across databases is safe: kotpass's `EncryptedValue` protection is per object, and the inner stream cipher is applied at encode time. `VaultFileTest.aKeePassXcRoundTripKeepsWhatFsbReads` re-keys a decoded database with `modifyCredentials` and reads every value back. [VERIFIED: VaultFileTest:207]
- **Where it runs.** `VaultOps.merge(source, denied, appMap)` runs inside `VaultStore.run`. That is one biometric, with the save done by `VaultSequence`, which reopens and verifies, then rebuilds the index. Write the denied group ids into `vault.denied` on the same thread, after the save.

**Replace (phone only).**

- Recommended semantics: FSB's "adopt", applied over a vault that already has entries, behind a confirm.
- The result has the own file's header and credentials (4.0, AES, AES-KDF at 1 round, the vault key), with the source's `content` and binaries. Write it as `own.copy(content = source.content, innerHeader = own.innerHeader.copy(binaries = sourceBinaries))`, or rebuild from `VaultFile.create(key)` and merge everything in.
- Prefer the second form. It reuses the merge path, so the source bin is skipped and `FSB_*` is stripped by one code path, and `VaultFile.save`'s own-header verification then holds by construction.
- The FSB save group is recreated lazily by `VaultModel.saveGroup`.
- Replace also replaces the denied set.

**App mapping.**

- `VaultModel.appsOf` (`VaultModel.kt:425`) already reads `androidapp://` in URL and KP2A_URL*, and KeePassDX's `AndroidApp*`. Entries from Keepass2Android or KeePassDX arrive with their apps already mapped.
- For entries with no app:
  - suggest a launcher app (`AppCatalog().query(pm)`, `queryIntentActivities(MAIN/LAUNCHER)`; no QUERY_ALL_PACKAGES) whose label equals the entry title, case-insensitively;
  - or one whose package contains the URL host's registrable label (for example `netflix.com` and `com.netflix.mediaclient`).
- The owner confirms each suggestion in the preview.
- The merge op then applies `VaultModel.writeLogin(entry, LoginInput(app = pkg))`. Its write rule fills URL if it is empty, otherwise the next KP2A_URL. That touches the modification time, which is correct: the phone copy is now newer.

## Q4. Export

FSB `writeExport` (kdbx-engine.js:847), `EXPORT_KDF` (124) `{argon2d, 65536 KiB, parallelism 2, targetMs 1000, min 2, max 100}`, `MIN_EXPORT_PASSWORD_LENGTH = 14` (132):

1. `deletedObjects = []`.
2. Strip the `FSB_*` database custom data.
3. `protectPasswords`: every `Password` field, history copies included, becomes protected.
4. `setVersion(4)`, AES, Argon2d, and `meta.keyChanged = now`.
5. Save, then reopen and verify: the same ids, zero deleted objects, version 4.0, KDF argon2d.

**kotpass write [VERIFIED: VaultFileTest.writesAPasswordExportForFsbsEngine, lines 255 to 320].** That test already writes exactly this header, and FSB's engine opens the result. The production version:

```kotlin
val own = VaultFile.open(bytes, key, copies) as KeePassDatabase.Ver4x          // inside the biometric op
val export = own.copy(
    credentials = Credentials.from(EncryptedValue.fromString(password)),
    header = own.header.copy(
        version = FormatVersion(4, 0),                                       // own file is already 4.0; keep explicit
        cipherId = own.header.cipherId,                                      // AES (BaseCiphers.Aes.uuid)
        kdfParameters = KdfParameters.Argon2(
            variant = KdfParameters.Argon2.Variant.Argon2d,
            salt = ByteArray(32).also(random::nextBytes).toByteString(),
            parallelism = 2U, memory = 64UL * 1024UL * 1024UL,
            iterations = calibrated.toULong(), version = 0x13U,
            secretKey = null, associatedData = null,
        ),
    ),
    content = own.content.copy(
        deletedObjects = emptyList(),
        meta = own.content.meta.copy(customData = own.content.meta.customData.filterKeys { !it.startsWith("FSB_") }),
        group = protectPasswords(own.content.group),                         // Password -> EntryValue.Encrypted, history too
    ),
)
val out = VaultFile.encode(export)                                           // kotpass regenerates seeds and IV
// reopen-verify, as FSB does:
val check = VaultFile.decode(out, Credentials.from(EncryptedValue.fromString(password)), own = false)
// same entry ids, deletedObjects.isEmpty(), header 4.0, KdfInfo("argon2d", 64 MiB, it, 2, 0x13)
```

Check the field names `cipherId` and `meta.customData` against the kotpass model when you write it; the test above confirms `header.copy(kdfParameters = ...)`. Also set `meta.keyChanged`, if kotpass exposes it, the way FSB does. [ASSUMED: field names beyond those the test uses]

**Calibration (FSB `calibrateExportIterations`, 760).** FSB times one Argon2d iteration at 64 MiB and 2 lanes with random input, then `round(1000 / ms)` clamped to 2..100. On the phone `Argon2Engine` is internal, so time `VaultFile.encode` of an empty database with the same Argon2d header at `iterations = 1`. Encode runs the KDF exactly once for the HMAC and master key, and the fixed cost of an empty database is negligible. Clamp the same way. Expect fewer iterations than FSB in a browser, because the pure-Kotlin Argon2 is slower than hash-wasm. The 2-iteration floor still holds. Open Question 3. Calibrate once per export, on the vault thread inside the op, or just before it.

**Passphrase (FSB `generatePassphrase`, vault-io-page.js:347).** It uses the Crockford alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`: 6 groups of 4, each symbol `random[i] & 31`, joined by "-", giving 120 bits.

```kotlin
internal fun generatePassphrase(random: SecureRandom = SecureRandom()): String {
    val bytes = ByteArray(24).also(random::nextBytes)
    return try {
        (0 until 6).joinToString("-") { g -> (0 until 4).map { i -> ALPHABET[bytes[g * 4 + i].toInt() and 31] }.joinToString("") }
    } finally { bytes.fill(0) }
}
private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
```

Show it in `Typeface.MONOSPACE`, without a `SelectionContainer`. On Android, selection offers Copy, which puts it on the clipboard, and decision 0020 says there is no clipboard. Clear it when the flow closes.

**Order (recommendation):**

1. Validate the password first: at least 14 characters (`passwordTooShort`), matching (`passwordsDiffer`), or "I have saved this password" ticked (`exportSaveFirst`). This matches FSB's `submitExport` order.
2. Check the PIN through `VaultLock.verify`, as a counted try.
3. `operationCipher(context, write = false)`, then `authenticateVault`, then `VaultStore.run` with a read-only `VaultOps.export(password, iterations)`. It returns `OpResult(bytes)` with `changed = null`.
4. Hold the bytes in the process-level export holder.
5. `rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream"))`, launched with `exportFileName(now)`, inside a picker hold.
6. On a Uri: `contentResolver.openOutputStream(uri, "wt")` on `Dispatchers.IO`. This is the `AuditCard` pattern in ControlPanel. Then record `vault.backup.at = now` and `vault.backup.changes = 0`, clear the nudge, and zero the bytes.
7. On cancel: zero the bytes and do not record. On a write failure: `DocumentsContract.deleteDocument(contentResolver, uri)` (CreateDocument has already made an empty file), then show notSaved.

Generating before picking means a cancelled picker wastes about 2 s of KDF. It avoids an empty file left behind when the PIN or the biometric is refused after the picker. If the owner prefers to pick first, use the delete-on-failure path.

## Q5. Edit, and Show

**`VaultOps.edit(id, input, group, expectedModified)`**, modelled on FSB `updateLogin`/`updateCard` (vault-service.js around 1858 and 1912):

1. Find the entry and its parent group. If it is missing, fail with `gone`.
2. If `expectedModified` is given and differs from `entry.times.lastModificationTime`, fail with `conflict`. This needs `modified` (epoch ms) in `IndexEntry`; add it as an optional JSON field.
3. Push the previous `Entry` (with its history cleared) onto `history`, then trim to `meta.historyMaxItems` (FSB `pushHistory`).
4. Apply `VaultModel.writeLogin` or `writeCard`. Both call `touch`, which sets lastModification and lastAccess to now. `writeCard` also sets `times.expires` and `expiryTime` to the end of the expiry month.
5. Replace it in place: `db.modifyGroup(parent) { copy(entries = entries.map { if (it.uuid == id) updated else it }) }`. This keeps the entry's position and the times that `writeX` set. `modifyGroup` also bumps the group's lastModificationTime, which is harmless: KeePassXC merges a group's data by that time and the data is unchanged. Note it in a comment.
6. If the group changed, then `db.moveEntry(id, newGroup)`. kotpass sets `locationChanged` and `previousParentGroup`, which KeePassXC merge uses.

Return `OpResult(true, db)`. Blank secret fields map to `null` (keep), as the 4ct inputs already treat them.

**`VaultOps.reveal(id, field)`** is read-only:

- `operationCipher(context, write = false)`, then one biometric, then `VaultStore.run`. The op returns `OpResult(value)` with `changed = null`.
- Fields: a login's Password; a card's number (and CVV, if offered).
- On main, put the value in plain `remember { mutableStateOf<String?>(null) }`.
- `LaunchedEffect(shownId) { delay(10_000); shown = null }`.
- Clear it in `DisposableEffect.onDispose`, on tab change and on lock.
- One Show at a time. Disable every Show button while a prompt or an op is in flight.
- The value is plain `Text` with no `SelectionContainer`.

Cost and safety:

- Each Show is one prompt plus one decode of the own file (AES-KDF at 1 round, so milliseconds) on `fsb-vault`.
- Two quick Shows in a row must respect 4ct's `PromptGap` (`POLL_MS` 50, `MIN_MS` 400, `MAX_MS` 2000) through `afterPromptCloses`.
- The agent cannot read the value while the tab shows: `ConsentActivity.showing` is in `deviceUiVisible`, and the bridge returns `confirmation_pending`.

## Q6. Tab mechanics

- **Adding the tab.** In `ControlPanel`, the `NavigationBar` maps `listOf("Overview", "Sessions", "Rules", "Settings")` to `listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_settings)`.
  - Make it `listOf("Overview", "Sessions", "Rules", "Vault", "Settings")`, with `R.drawable.ic_vault` fourth.
  - Add `"Vault" -> VaultTab(...)` to the `when (tab)`.
  - Material3 `NavigationBar` takes up to five items.
  - The tab is `rememberSaveable("Overview")`, so "Vault" survives rotation. Only the tab name is saved, not secrets.
- **FLAG_SECURE from a composable:**

  ```kotlin
  val activity = LocalActivity.current
  DisposableEffect(activity) {
      activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      onDispose { activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
  }
  ```

  The text must contain `LayoutParams.FLAG_SECURE`, which `ScreenCaptureTest` greps.
  - Compose dialogs, `ModalBottomSheet` and popups are separate windows. Their `securePolicy` defaults to `SecureFlagPolicy.Inherit`, which copies the parent's flag when they are created [CITED: developer.android.com/reference/kotlin/androidx/compose/ui/window/SecureFlagPolicy].
  - Never pass `SecureFlagPolicy.SecureOff`.
  - Keep vault dialogs inside the tab's composition, so they close before the effect clears the flag.
- **`VaultSurface`** (`shell/VaultSurface.kt`) is a process-wide `AtomicInteger`:
  - `enter()` increments;
  - `leave()` decrements, never below 0;
  - `visible` is `get() > 0`.
  - VaultActivity's `onStart`/`onStop` call `enter`/`leave` in place of `visibleScreens`. `VaultActivity.visible` is deleted.
  - The tab counts while its lifecycle is at least STARTED:

    ```kotlin
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        var counted = false
        val observer = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_START && !counted) { VaultSurface.enter(); counted = true }
            if (e == Lifecycle.Event.ON_STOP && counted) { VaultSurface.leave(); counted = false }
        }
        lifecycle.addObserver(observer)          // replays ON_START when already started
        onDispose { lifecycle.removeObserver(observer); if (counted) VaultSurface.leave() }
    }
    ```

  - In the service, change two lines:
    - `onAccessibilityEvent`: `VaultActivity.visible && app == "com.android.systemui"` becomes `VaultSurface.visible && ...`;
    - `vaultSurfaceProtected()`: `vault.busy || VaultSurface.visible`.
  - Remove the now-unused `shell.VaultActivity` import from the service. `VaultController` still imports it for `AUTH_ID`.
  - `vault.busy` is `pending != null`, an agent fill (`VaultController.kt:40`). So touches on a biometric prompt that the owner started from the tab are not exempt, exactly as from VaultActivity's settings mode today. The agent is already refused while ConsentActivity shows. No change in behaviour.
- **Locking on stop, but not on a configuration change.** In `ConsentActivity.onStop`, after `showing = false`, add `if (!isChangingConfigurations) VaultLock.leave()`. The manifest has no `configChanges` for ConsentActivity, so rotation recreates it and `isChangingConfigurations` is true.
  - Keep `showing = false` alone on its line: `BrandFoldParityTest` requires exactly two `^\s+showing = (true|false)$` lines.
  - `VaultLock.leave()` does three things:
    - it locks;
    - it bumps the import, export and reveal generations, and clears their holders;
    - with a picker hold active, it only records `leftAt` and does not lock.
  - It must also lock when another tab is showing. The unlocked flag is process-wide, so ConsentActivity is the right owner, not the tab.
- **Picker hold.**
  - Call `VaultLock.holdForPicker()` just before `launcher.launch(...)`.
  - In the result callback, call `VaultLock.pickerReturned(now)`. It locks if `now - leftAt` is more than a grace period (for example 5 min), and clears the hold.
  - The SAF picker is a full-screen activity, so ConsentActivity stops. The biometric prompt is a system window, so the activity only loses focus; 4ct's `PromptGap` relies on that.
  - Process death clears everything anyway.
- **Digit boxes** (decision 0022; `options.css .pin-digit`):
  - 44 by 52 dp, radius 12, a 2 dp border;
  - orange when filled or focused; focus ring `0 0 0 3px rgba(255,107,53,0.14)`;
  - mono at 1.5 rem (about 24 sp); disabled at alpha 0.5.
  - Build it over one `BasicTextField(value, onValueChange, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))`. Filter to digits and `take(length)`.
  - `decorationBox` must call `innerTextField()` exactly once. Place it in a zero-size or `alpha(0f)` box, and draw the boxes beside it.
  - Fire `onFull` only on the change that fills the row. Unlock submits; Setup waits for its button.
  - Pressing anywhere on the row focuses the field.
  - Accessibility (decision 0022 and `vault.md`): the row is a group named by its label, and each box is "Digit N of M". In Compose, use `Modifier.semantics { contentDescription = label }` on the field and `password()`. Make every target at least 44 dp.
  - Paste: `BasicTextField` replaces the value. Filtering to digits and `take(length)` gives FSB's "a whole PIN replaces from the first box".
- **The app picker** reuses 600's icon loading. Move `loadIcons(context, packages, icons)` (`getApplicationIcon(pkg).toBitmap(96, 96)` on IO) and `AppIcon(icon)` (40 dp, `RoundedCornerShape(12)`, letter fallback) from `ControlPanel.kt` into `shell/AppIcons.kt`, as `internal`. No test pins their location (checked: no test greps `loadIcons`, `AppIcon` or the `NavigationBar`). The rows come from `AppCatalog().query(pm)`, filtered with `RulesCopy.search(rows, query)` and capped at `APP_ROWS`.

## Q7. The icon

- The SVG is `.context/tmp/prep/vault.svg`, viewBox `0 0 576 512`, with one path. Its comment reads: "Font Awesome Free 6.6.0 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0, Fonts: SIL OFL 1.1, Code: MIT License) Copyright 2024 Fonticons, Inc."
- Recommended `res/drawable/ic_vault.xml`:

  ```xml
  <!-- Font Awesome Free 6.6.0 solid "vault" (U+E2C5), CC BY 4.0, Fonticons, Inc. See design/fsb/PROVENANCE.md. -->
  <vector xmlns:android="http://schemas.android.com/apk/res/android"
      android:width="20dp" android:height="17.78dp"
      android:viewportWidth="576" android:viewportHeight="512">
      <path android:fillColor="#ffffff" android:pathData="M64 0C28.7 0 0 28.7 0 64L0 416c0 35.3 28.7 64 64 64l16 0 16 32 64 0 16-32 224 0 16 32 64 0 16-32 16 0c35.3 0 64-28.7 64-64l0-352c0-35.3-28.7-64-64-64L64 0zM224 320a80 80 0 1 0 0-160 80 80 0 1 0 0 160zm0-240a160 160 0 1 1 0 320 160 160 0 1 1 0-320zM480 221.3L480 336c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-114.7c-18.6-6.6-32-24.4-32-45.3c0-26.5 21.5-48 48-48s48 21.5 48 48c0 20.9-13.4 38.7-32 45.3z" />
  </vector>
  ```

  - **Size.** The other tab icons are 22 by 22 dp, with a 24-unit viewport and a 1.8 stroke. Their drawn shapes span about 14 to 16 of the 24 units, so about 13 to 15 dp. A filled glyph looks heavier than a stroke. Keep the 9:8 ratio and size it near 18 by 16 dp to match the visual weight. 20 by 17.78 is the upper bound. The owner checks it on the device; it is a design call.
  - **Tint.** `NavigationBarItem` tints its `Icon` with the item colours, so `#ffffff` in the drawable is only the base. Test `fillColor` on the device.
  - For the status card's 32 dp orange box, reuse the same drawable at about 16 to 18 dp, tinted white.
- **Provenance.** `design/fsb/PROVENANCE.md` (34 lines) has "# Design snapshot", a source list, launcher-icon notes and "## Showcase brand fold". Add a "## Vault icon" section that names:
  - the package and version (`@fortawesome/fontawesome-free` 6.6.0, `svgs/solid/vault.svg`, U+E2C5);
  - the licence (CC BY 4.0 for icons);
  - the SHA-256 of the SVG;
  - the edits made (a path copied into a VectorDrawable, the fill set).
- **The licence file.** Copy `.context/tmp/prep/fa/package/LICENSE.txt` to `design/fsb/icons/fontawesome-LICENSE.txt`, following the precedent of `design/fsb/fonts/poppins-license.txt`.
- **Attribution line.** The README has no licence section; its headings run from "Connect your agent" to "Guides". Add a short "Credits" line: "Vault icon: Font Awesome Free 6.6.0 by Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free)". Unit 5 moves it to the licences screen.

## Q8. Tests to extend, and how each asserts

| Test | Today | Change |
|---|---|---|
| `shell/ScreenCaptureTest.theVaultIsTheOnlyScreenTheOwnerCannotCapture` | `assertEquals(listOf("VaultActivity.kt"), secure)` over files containing `LayoutParams.FLAG_SECURE`; VaultActivity contains `window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)` | `assertEquals(listOf("VaultActivity.kt", "VaultTab.kt"), secure.sorted())`. VaultTab's `DisposableEffect` body contains both `addFlags(WindowManager.LayoutParams.FLAG_SECURE)` and `clearFlags(WindowManager.LayoutParams.FLAG_SECURE)`. No `SecureFlagPolicy.SecureOff` in `shell/Vault*.kt`. |
| `ScreenCaptureTest.everyScreenEitherBlocksCaptureOrBlanksItsRecentsCard` | exactly one of the flag or `blankRecentsPreview()` per activity | Unchanged, if the flag stays out of `ConsentActivity.kt`. |
| `ScreenCaptureTest.theAgentsCaptureStillRefusesEveryScreen` | the `deviceUiVisible` body contains `vaultSurfaceProtected()` | Unchanged. Add: the `vaultSurfaceProtected` body contains `VaultSurface.visible` and not `VaultActivity.visible`. |
| `BackupRulesTest` | an excludes list of `"file"`/`"sharedpref"` names, checked in all three sections | Add `"sharedpref" to VaultLock.PREFS + ".xml"`. Add `<exclude domain="sharedpref" path="fsb-phone-vault-lock.xml" />` to `backup_rules.xml`, and to both the `cloud-backup` and `device-transfer` sections of `data_extraction_rules.xml`. |
| `vault/VaultSafetyTest.privateSurfaceBlocksReadWriteAndVaultRoutesUntilItCloses` | `BridgeClient.privateSurfaceVisible` gives `confirmation_pending` | Keep. Add a source pin: the service's systemui exemption line uses `VaultSurface.visible`. Add a unit test for `VaultSurface`: enter, enter, leave gives visible; leave gives not visible; an extra leave never goes negative. |
| `VaultSafetyTest` (the move-prompt test, around line 469) | reads `shell/VaultActivity.kt` `private fun moveLegacy(` and `private fun afterPromptCloses(` | Retarget to `shell/VaultScreenOps.kt`. Keep the member indent so `"\n    }\n"` still ends the bodies. The substrings `afterPromptCloses { next(index + 1) }`, `PromptGap.ready(...)` and `isFinishing \|\| isDestroyed` stay, with `activity.` prefixes. Update the expected strings to match exactly. |
| `vault/VaultIndexTest` (line 83) | 2 matches of `VaultStore.index(this@VaultActivity).ownerEntries()` in VaultActivity.kt | Retarget to `VaultTab.kt` and its pattern, for example `VaultStore.index(context).ownerEntries()`. Keep the "no `.entries`" assertion. |
| `vault/VaultRecoveryTest.theWordsPointToANewVaultAndNeverToAnExport` (around 124) | ResultWords and VaultActivity.kt never say "export", ".kdbx" or "restore"; one `VaultStore.startNewVault(` inside an `AlertDialog` that says "will be deleted" | Rewrite (the owner allowed the copy). Keep the ResultWords assertions, since the agent cannot export. Point the dialog assertions at the new file. Drop the "no export" rule for the screen, and assert that the new-vault panel mentions importing an export saved earlier. Rename the test. |
| `vault/VaultSequenceTest` (around 558) | `VaultController.kt` and `VaultActivity.kt` never call `VaultFile.save(`, `commitKeyIfAbsent(`, `removeLegacy(` or `.remove(` | Add `shell/VaultTab.kt`, `VaultScreenOps.kt`, `VaultForms.kt` and `VaultTransfer.kt`. Watch `.remove(` in UI code, for example `map.remove(`, which this test forbids. |
| `shell/RulesLoadTest.theServiceAndTheVaultScreenLoadTheStoreOffTheMainThread` | VaultActivity.kt contains `Thread({ AppAccess.install(app) }, "fsb-access-load").start()` | If VaultActivity no longer needs AppAccess (AUTH_ID only), move the pin to whichever file loads app labels for the tab. Keep "never `AppAccess.install(this)` on main". |
| 9nc `ShellScreenTest` | pins `ControlPanel(scan, vault, stop, rulesRequest)` and `OverviewCopy.SAVED_LOGINS` | Update the call pin if `vault` is dropped. Add: the Overview's saved-logins row switches `tab = "Vault"`. |
| New `vault/VaultLockTest` | — | See Validation Architecture. |
| New `vault/VaultEditTest`, `VaultImportTest`, `VaultExportTest`, `shell/VaultTabSourceTest` | — | See Validation Architecture. |

The fixtures are in `android/app/src/test/resources/kdbx/`. Their passwords are in its README and in FSB's `tests/helpers/kdbx-fixtures.js`:

| Fixture | Opens with | Format |
|---|---|---|
| `kdbxweb/Argon2.kdbx` | `demo` + `demo.key` | 4.0, Argon2d |
| `kdbxweb/Argon2id.kdbx` | `demo` + `demo.key` | 4.0, Argon2id |
| `kdbxweb/Argon2ChaCha.kdbx` | `demo` + `demo.key` | 4.0, Argon2d, ChaCha20 |
| `kdbxweb/KDBX4.1.kdbx` | `test` | 4.1, AES-KDF |
| `kdbxweb/KeyV2.kdbx` | `KeyV2.keyx` only | 3.1, AES-KDF |
| `keepassxc/keepassxc-password.kdbx` | `fsb-fixture-password` | used in `VaultFileTest:209` |
| `keepassxc/keepassxc-keyfile.kdbx` | with `keepassxc-keyfile.keyx` | |
| `fsb-export.kdbx` | FSB's own export; see `VaultFileTest`/README for the password | |

## Q9. Risks (Common Pitfalls)

### Pitfall 1: Argon2 or the DOM runs out of memory

- **What goes wrong:** an `OutOfMemoryError` on the import thread. It is not an `Exception`, so `VaultFile.decode` does not map it.
- **Why:** Argon2 memory (up to `maxMemory/2`), plus 25 MiB of file, plus the decrypted payload, plus a DOM many times the size of the XML.
- **Avoid:**
  - catch `OutOfMemoryError` in the worker and map it by stage;
  - pass the current free heap as `maxArgon2Bytes`;
  - keep the XML cap low;
  - drop references to the file bytes after decode;
  - run one import at a time.
- **Warning signs:** jank or GC pauses during an import; ANR traces on `fsb-vault-import`.

### Pitfall 2: the activity is recreated mid-import

- **What goes wrong:** the result is posted to a dead composition's lambdas, and the preview is lost.
- **Avoid:**
  - keep the pending import and export in a process-level holder with observable state, and resubscribe on recomposition;
  - deliver results by setting holder state, never by capturing `remember` setters;
  - `rememberLauncherForActivityResult` survives recreation (the registry key is saved);
  - the password field is plain `remember`, so it is lost on rotation by design. The opened database is not lost.

### Pitfall 3: FLAG_SECURE leaks either way

- **What goes wrong:** the flag stays on ConsentActivity after leaving the tab (an effect keyed wrongly), or a dialog or sheet showing a revealed value is capturable (`SecureOff`, or created before the flag was set).
- **Avoid:**
  - one `DisposableEffect` keyed on the activity, at the top of `VaultTab`;
  - dialogs only inside `VaultTab`, with the default `Inherit` policy;
  - source pins in `ScreenCaptureTest`.

### Pitfall 4: PIN lockout loops

- **What goes wrong:** re-lock in the middle of a flow (the SAF picker stops the activity), so the owner types the PIN again and again. Or wrong tries pile up to the 15-minute cap.
- **Avoid:**
  - the picker hold with a grace period;
  - "Forgot PIN?" is always reachable and never needs the PIN (it is destructive, behind a confirm);
  - a wrong-length PIN is never counted;
  - bound `retryAfter` with `min(lockedUntil - now, delayAfter(f))`, so a clock set back cannot extend the wait;
  - a crash during PBKDF2 counts the try (fail-safe, as FSB does).

### Pitfall 5: the cost of the Show prompt

- **What goes wrong:** each Show is a biometric prompt plus a file decode on `fsb-vault`. Repeated taps queue prompts, and a second prompt can start while the first is still closing.
- **Avoid:**
  - disable Show while a prompt or op runs;
  - follow `afterPromptCloses`/`PromptGap`;
  - clear the value on dispose, on lock and on tab change.

### Pitfall 6: secrets in `rememberSaveable`

- **What goes wrong:** the PIN, password, card number, CVV, revealed value or export passphrase is written to the saved-instance Bundle, and the system can persist that to disk.
- **Avoid:** plain `remember` for those. Non-secret form fields (title, username, group, nickname, billing) may be saveable.
- **Test:** a source test fails if any `rememberSaveable` line in `shell/Vault*.kt` or `PinBoxes.kt` names `pin`, `password`, `number`, `cvv`, `secret`, `reveal` or `passphrase`.

### Pitfall 7: an empty export file left behind

`CreateDocument` makes the document before you write. On a failure, delete it with `DocumentsContract.deleteDocument`. Generating the bytes before launching the picker avoids most cases (Q4).

### Pitfall 8: the OpenDocument MIME filter hides .kdbx files

There is no registered MIME type for `.kdbx`; providers report `application/octet-stream` or a vendor type. Launch `OpenDocument` with `arrayOf("*/*")`. Check the size by reading at most `MAX_FILE_BYTES + 1` bytes. Do not trust `OpenableColumns.SIZE`.

### Pitfall 9: kotpass traps

- `modifyEntry` resets times and reorders the entry.
- `removeGroup` clobbers `deletedObjects`.
- `removeEntry` adds a DeletedObject. This is fine for the phone's delete; the export clears them anyway.
- `AesKdf` uses `rounds.toInt()`.
- `DefaultXmlContentParser` is not hardened.
- Merge must carry binaries.

### Pitfall 10: index compatibility

- `VaultIndex.fromJson` returns EMPTY on a `v` mismatch (`VaultIndex.kt:151` to 161). Bumping VERSION would blank the listing until the next op.
- Add `groups` (the tree) and an entry `modified` as optional fields, read with `optJSONArray`/`optLong`, and keep `v = 1`.
- `resetPorts.clearState` (`VaultStore.kt:147` to 153) must also remove the new keys: `vault.backup.at`, `vault.backup.changes`, `vault.backup.nudge`, plus any new index or group keys.

### Pitfall 11: Forgot PIN and Delete vault need a reset that is always allowed

- `VaultRecovery.startNew` returns false unless `step(...) == OfferNewVault` (`VaultRecovery.kt:56` to 62).
- Add `VaultRecovery.reset(ports)`: delete the file and temp, clear the state, then drop the wrapped key so the next write makes a new one. Run it on `fsb-vault` through `VaultStore`, then clear `VaultLock` prefs.
- Decide whether the legacy `PhoneVault` entries go too. Open Question 5.

### Pitfall 12: 9nc drift

9nc rewrites `ControlPanel` and `ConsentActivity`. Its plan says:

- `ControlPanel(scan, vault, stop, rulesRequest)`;
- `Secondary(OverviewCopy.SAVED_LOGINS, onClick = vault)`;
- `Shell()` keeps zero parameters;
- the pairing page has no "Phone vault".

Rebase first, then anchor by function name.

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---|---|---|---|
| KDBX read and write, Argon2, AES-KDF, ChaCha20 | your own format or KDF code | kotpass `decode`/`encode` with the `contentParser`/`cipherProviders` hooks | Inner header, HMAC blocks, protected-value streams |
| Header and limit checks | a second header parser | `KdbxHeaderCheck.check(bytes, own = false, maxArgon2Bytes)` | Already FSB's `IMPORT_LIMITS`, and already tested |
| Biometric plus Keystore per op | a new prompt path | `operationCipher`, `authenticateVault`, `VaultStore.run`, `VaultSequence` | One prompt per op, the single writer thread, verify-before-rename |
| Card brand, Luhn, expiry | regexes in the UI | `VaultModel.detectBrand`, `luhnValid`, `parseExpiry`, `BRAND_LABELS` | Parity with FSB already tested in 4ct |
| App fields on entries | URL string building | `VaultModel.appsOf` and the `writeLogin`/`writeCard` app rule | KP2A and KeePassDX conventions |
| Constant-time compare | a byte loop | `MessageDigest.isEqual` | Timing-safe |
| PBKDF2 | an HMAC loop | `SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")` with `PBEKeySpec` (call `clearPassword()` after) | Platform crypto |
| File pickers | storage permissions or paths | `ActivityResultContracts.OpenDocument` / `CreateDocument` | Sideload-safe; no permissions |
| App list | `getInstalledPackages` | `AppCatalog().query(pm)` (MAIN/LAUNCHER) | No QUERY_ALL_PACKAGES |

**Key insight:** every hard part (crypto, format, prompts, single writer) already has an owner in 4ct or kotpass. This unit is a UI plus four ops that compose them.

## Runtime State Inventory

| Category | Items found | Action required |
|---|---|---|
| Stored data | prefs `fsb-phone-vault`: the index JSON `v = 1` (gains optional `groups` and entry `modified`), `vault.denied` (now written by the Groups screen), `vault.agent.logins`/`vault.agent.cards` (now written by the switches), new `vault.backup.at`/`changes`/`nudge`. New prefs file `fsb-phone-vault-lock`. `filesDir/fsb-phone-vault.kdbx` keeps its format. | Code edits only. No data migration: the index rebuilds on the next op, and the new keys default to absent. Extend `clearState` to remove the new keys. |
| Live service config | None. There is no server-side state; the MCP server is unchanged. Verified: no bridge message types change. | None. |
| OS-registered state | The manifest keeps `VaultActivity` (AUTH_ID, `taskAffinity` `...vault`, `excludeFromRecents`). The backup rules XMLs gain one exclude. No new activities, services or permissions. | Edit `backup_rules.xml` and `data_extraction_rules.xml`. |
| Secrets and env vars | The Keystore alias `fsb.phone.vault.aes` is unchanged. The PIN adds no Keystore key (D-03). | None. |
| Build artifacts | None in the repo. The owner's installed APK still has the old settings mode until a reinstall, which this task must not do. | None (log only). |

## Code Examples

### Guarded import decoder (IN-04)

```kotlin
// Hooks verified in kotpass 0.13.0: database/Decoder.kt:29, xml/XmlContentParser.kt, cryptography/format/CipherProvider.kt
internal class GuardedXmlContentParser(private val maxXmlBytes: Long) : XmlContentParser {
    override fun unmarshalContent(xmlData: ByteArray, contextBlock: (Meta) -> XmlContext.Decode): DatabaseContent {
        ImportGuards.refuseDtd(xmlData)                       // BOM/encoding != utf-8, <!DOCTYPE, <!ENTITY -> VaultUnreadable("corrupt")
        return DefaultXmlContentParser.unmarshalContent(xmlData, contextBlock)
    }
    override fun unmarshalContent(source: InputStream, contextBlock: (Meta) -> XmlContext.Decode): DatabaseContent =
        unmarshalContent(ImportGuards.readCapped(source, maxXmlBytes), contextBlock)   // > cap -> VaultUnreadable("too_large")
    override fun marshalContent(context: XmlContext.Encode, content: DatabaseContent, pretty: Boolean): String =
        DefaultXmlContentParser.marshalContent(context, content, pretty)
}

internal class GuardedCipher(
    private val delegate: CipherProvider,
    private val inflateCheck: Boolean,                       // header: KDBX 4.x and GZip
    private val maxInflated: Long,
    private val onDecrypted: () -> Unit,                     // stage: the KDF and the HMAC are done
) : CipherProvider by delegate {
    override fun decrypt(key: ByteArray, iv: ByteArray, data: ByteArray): ByteArray {
        val plain = delegate.decrypt(key, iv, data)
        onDecrypted()
        if (inflateCheck) ImportGuards.requireInflatedAtMost(plain, maxInflated)
        return plain
    }
}

internal fun guardedDecode(bytes: ByteArray, credentials: Credentials, info: HeaderInfo, caps: ImportCaps, stage: () -> Unit): KeePassDatabase =
    ByteArrayInputStream(bytes).use {
        KeePassDatabase.decode(
            it, credentials,
            contentParser = GuardedXmlContentParser(caps.maxXmlBytes),
            cipherProviders = BaseCiphers.entries.map { c -> GuardedCipher(c, info.versionMajor >= 4 && info.compressed, caps.maxInflatedBytes, stage) },
        )
    }
// Call through the header check: VaultFile.decode(bytes, creds, own = false) { b, c -> guardedDecode(b, c, info, caps, stage) }
```

### A test fixture for the DOCTYPE refusal, built with kotpass's own encoder

```kotlin
// Encoder.kt:26 takes a contentParser, so a test can write a KDBX whose XML carries a DTD.
object WithDoctype : XmlContentParser by DefaultXmlContentParser {
    override fun marshalContent(context: XmlContext.Encode, content: DatabaseContent, pretty: Boolean) =
        DefaultXmlContentParser.marshalContent(context, content, pretty)
            .replaceFirst("<KeePassFile>", "<!DOCTYPE KeePassFile [<!ENTITY x \"y\">]><KeePassFile>")
}
// db.encode(out, contentParser = WithDoctype) ; then assert VaultUnreadable("corrupt") from the guarded decode.
// Gzip bomb: a db with one 4 MiB zero attachment, decoded with maxInflatedBytes = 1 MiB -> VaultUnreadable("too_large").
```

### Throttle (port of vault-keys.js:404 to 430)

```kotlin
internal object PinThrottle {
    const val FREE = 5; const val BASE_MS = 30_000L; const val MAX_MS = 900_000L
    fun delayAfter(failures: Int): Long =
        if (failures < FREE) 0 else minOf(BASE_MS shl minOf(failures - FREE, 16), MAX_MS)
    fun retryAfter(failures: Int, lockedUntil: Long, now: Long): Long =
        maxOf(0L, minOf(lockedUntil - now, delayAfter(failures)))
    fun attemptsLeft(failures: Int) = maxOf(0, FREE - failures)
}
```

`BASE_MS shl 16` is about 1.97e9 ms, which fits a Long. The `min` with `MAX_MS` caps it.

## State of the Art

| Old approach | Current approach | When changed | Impact |
|---|---|---|---|
| VaultActivity settings mode (a package text field, "Save entry", "Remove") | The Vault tab inside the control panel | This unit (D-08) | VaultActivity is AUTH_ID only. Four tests retarget. |
| A single masked PIN field | Digit boxes (FSB decision 0022, 2026-12-01) | FSB 1.0 | The phone copies the boxes. |
| No reveal | Show for 10 s (FSB decision 0020, 2026-11-30) | FSB 1.0 | The phone uses a biometric in place of the PIN for Show. |
| `androidx.lifecycle.compose.LocalLifecycleOwner` vs `ui.platform.LocalLifecycleOwner` | The lifecycle-compose one | Lifecycle 2.8 | Use the lifecycle-compose import [ASSUMED; confirm at compile]. |

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|---|---|---|
| A1 | GPU brute force of a 6-digit PBKDF2 PIN at 100k+ iterations takes seconds to minutes | Q2 | Low. The PIN protects no key; only the comment wording changes. |
| A2 | kotpass Argon2 at 64 MiB takes several hundred ms per iteration on a 2024 phone; desktop-calibrated KeePassXC files may take 10 to 60 s or more; 90M AES rounds take minutes | Q3, Q4 | Medium. It decides whether a time-budget refusal is needed and how many export iterations to use. Measure on the device. |
| A3 | Inflate cap `min(128 MiB, maxMemory/4)` and XML cap `min(64 MiB, maxMemory/8)` fit real databases | Q3 | Low to medium. A real large database with attachments could be refused as `too_large`. Make the caps easy to change. |
| A4 | kotpass exposes a writable Ver4x inner-header binaries pool and a `binaries` accessor for 3.x and 4.x sources | Q3 merge | Medium. Attachments are lost on merge if wrong. Confirm in kotpass models before coding. |
| A5 | `header.cipherId`, `meta.customData` and `meta.keyChanged` are the kotpass field names | Q4 | Low. Compile error, then rename. |
| A6 | Compose dialog and sheet `securePolicy` defaults to `Inherit` and copies the parent's flag | Q6 | Medium. A revealed value could be screenshotted in a dialog. A source pin plus a device check mitigate it. |
| A7 | The SAF picker stops ConsentActivity; the framework BiometricPrompt does not | Q6 | Low to medium. If the prompt stopped the activity, every op would lock the tab. 4ct's `PromptGap` relies on focus, which supports this. |
| A8 | `MessageDigest.isEqual` is constant-time on ART | Stack | Low. |
| A9 | `CreateDocument("application/octet-stream")` keeps the `.kdbx` name without adding an extension | Q4 | Low. A file might be named `x.kdbx.bin`. Check on the device. |
| A10 | Typical heaps are 256 to 512 MiB | Q3 | Low. |
| A11 | `androidx.lifecycle.compose.LocalLifecycleOwner` is available with the current lifecycle version | Q6 | Low. Fall back to `LocalLifecycleOwner` from `ui.platform`. |

## Open Questions

1. **What Replace means.**
   - Known: FSB adopts the file only into an empty vault; the phone adds Replace.
   - Unclear: should Replace keep the phone's FSB save group, its legacy-move bookkeeping, and the denied set?
   - Recommendation: Replace = a fresh own database, merged from the source (the bin skipped), with the denied set replaced by the preview's choices. The confirm uses deleteVaultBody-style copy with the count. The owner confirms the wording.
2. **A KDF time budget on the phone.**
   - Known: FSB's limits allow 1e9 AES rounds and 1 GiB of Argon2; the phone's engine is slower and cannot be interrupted.
   - Recommendation: estimate and refuse over about 120 s with `kdf_limits` (FSB's copy already says "or time"). Or warn with the estimate and let the owner wait. Owner's call; it needs a device measurement.
3. **The export iteration floor.**
   - Calibrating on the phone gives fewer iterations than FSB's browser.
   - Recommendation: keep FSB's floor of 2 and target 1000 ms on the phone, as FSB does. Optionally add a floor of, for example, 4.
4. **Copy where FSB says "browser", "site" or "website".** The recommended phone wording is in Q1; the owner may want FSB's text kept word for word where it still reads true.
5. **Should Forgot PIN and Delete vault also delete the legacy `PhoneVault` entries?** FSB's copy says "every login, card". Recommendation: yes, with the legacy count in the confirm.
6. **The WR-04 new-vault copy.** It can now point to "import a .kdbx file you exported earlier". When the key is invalidated, the file cannot be read, so export is impossible at that moment; only an earlier export helps. The owner can check the wording.
7. **Does an imported or merged entry in the target's Recycle Bin count, or appear?** It follows FSB: counted as `inRecycleBin`, never listed. This needs `meta.recycleBinUuid` in the index's group tree, so the tab can hide the bin.

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|---|---|---|---|---|
| JDK | Gradle build and tests | yes | 17.0.15 | — |
| Gradle wrapper | build | yes | `android/gradlew` | — |
| Node | `read-export.cjs` check (D-09) | yes | v25.9.0 (project target 24; the script is plain CommonJS) | Skip and log if it fails |
| FSB engine copy | `read-export.cjs` | yes | `.context/tmp/prep/fsbvault` (bilbao workspace) | — |
| kotpass sources (read-only reference) | research and porting | yes | `.context/tmp/prep/kotpass` | — |
| Owner's phone / emulator | device checks (`FLAG_SECURE`, picker hold, prompt, timing) | not to be used | — | Log the device checks as pending, per CLAUDE.md |

**Missing dependencies with no fallback:** none for build and unit tests.
**Missing with fallback:** device checks are logged and continued.

## Validation Architecture

### Test framework

| Property | Value |
|---|---|
| Framework | JUnit 4.13.2 (AGP unit tests on the JVM), with `org.json` for the test runtime |
| Config file | `android/app/build.gradle.kts` (the `fsb.repo.root` system property is used by source-pin tests) |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.*' --tests 'com.fullselfbrowsing.phone.shell.*'` |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` |

### Decisions mapped to tests

| Item | Behaviour | Type | Command | File exists? |
|---|---|---|---|---|
| D-03 | Set (6 and 8 accepted; 4, 5, 7 and 9 refused), verify ok, wrong PIN counted, wrong length not counted, schedule 5 gives 30 s ... 10 gives 900 s, clock rollback bounded, throttle written before the attempt (a fake verifier throws mid-run and the count persists), success clears, reset clears, `isEqual` used (source pin), iterations at least 100k | unit | `--tests '*VaultLockTest'` | no (Wave 0) |
| D-02 | `VaultSurface` counts; the service uses `VaultSurface.visible` in both places; `FLAG_SECURE` only in the two files; the DisposableEffect has add and clear; no `SecureOff` | unit and source | `--tests '*ScreenCaptureTest' --tests '*VaultSafetyTest'` | yes (extend) |
| D-03 backup | `fsb-phone-vault-lock.xml` excluded in all three sections | unit | `--tests '*BackupRulesTest'` | yes (extend) |
| D-03 lock | `ConsentActivity.onStop` calls `VaultLock.leave()` under `!isChangingConfigurations`; still two `showing =` lines | source | `--tests '*ShellScreenTest' --tests '*BrandFoldParityTest'` | yes (extend) |
| D-05 | `VaultOps.edit` keeps position and the other entries' times, pushes history, trims to `historyMaxItems`, moves group with `locationChanged`, gives conflict on a stale `expectedModified`, keeps a blank secret | unit (kotpass in memory) | `--tests '*VaultEditTest'` | no (Wave 0) |
| D-04 Show | `VaultOps.reveal` returns the value and leaves `changed` null (the file digest is unchanged) | unit | `--tests '*VaultEditTest'` | no |
| D-06 refusals | Twofish, `kdf_limits`, `kdf_lanes`, too large, not KDBX: the decoder lambda is never called (assert with a decoder that fails the test) | unit | `--tests '*VaultImportTest'` | no |
| D-06 IN-04 | DOCTYPE and ENTITY XML gives `corrupt`; UTF-16 BOM gives `corrupt`; XML over the cap gives `too_large`; an inflated payload over the cap gives `too_large` before the inner header is read; a key file with a DOCTYPE gives `badKeyFile` | unit | `--tests '*VaultImportTest'` | no |
| D-06 open | Each fixture opens with its password and key file; KeyV2 opens with a key file alone (the none-then-empty try); a wrong password gives `bad_key` | unit | `--tests '*VaultImportTest'` | no |
| D-06 merge | Merging `keepassxc-password.kdbx` into a phone vault keeps UUIDs, skips the bin, carries attachments (`note.txt` content after save and reopen), and gives the stats; a second merge gives all unchanged; a newer target wins and the source copy goes to history; a newer source wins and the target copy goes to history; relocation by `locationChanged` | unit | `--tests '*VaultImportTest'` | no |
| D-06 replace | Replace gives the source's entries only, the own-file header (`KdbxHeaderCheck` with `own = true` is Ok), and reopens under the vault key | unit | `--tests '*VaultImportTest'` | no |
| D-06 mapping | Suggestions by exact label and by host label; entries that already have apps are left alone | unit | `--tests '*VaultImportTest'` | no |
| D-07 | Export: KDBX 4.0, AES, Argon2d 64 MiB, 2 lanes, 0x13, iterations in 2..100; no deleted objects; no `FSB_*` meta; every Password protected; reopens with the password; same ids. `generatePassphrase` matches `^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$`. `exportFileName` gives `FSB-vault-2026-12-16.kdbx`. The file is written to `android/app/build/vault-check/phone-export-cvu.kdbx` | unit | `--tests '*VaultExportTest'` | no |
| D-07 interop | FSB's engine opens the phone export | script | `node .../prep/scripts/read-export.cjs .../prep/fsbvault android/app/build/vault-check/phone-export-cvu.kdbx <password>`: prints `4.0 argon2d aes` and the entries | script exists; the run is manual or in the executor |
| D-08 | VaultActivity has no settings UI (no "Save entry", no "Android package"); keeps `AUTH_ID`; Overview row sets `tab = "Vault"`; the nav list order is Overview, Sessions, Rules, Vault, Settings | source | `--tests '*VaultTabSourceTest' --tests '*ShellScreenTest'` | no / extend |
| Secrets | No `rememberSaveable` with a secret name in `shell/Vault*.kt` or `PinBoxes.kt` | source | `--tests '*VaultTabSourceTest'` | no |
| Retargets | `VaultIndexTest`, `VaultRecoveryTest`, `VaultSequenceTest`, `RulesLoadTest`, and the VaultSafetyTest move test | source | full suite | yes (edit) |

### Sampling rate

- **Per task commit:** the quick run command.
- **Per wave merge:** the full suite command.
- **Before verify:** the full suite is green, the node interop check passes, and the grep gates (no trailer, no forbidden substring, no QUERY_ALL_PACKAGES, no emoji, OverlayBadge untouched) are clean.

### Wave 0 gaps

- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultLockTest.kt`, with injectable clock, prefs and iterations.
- [ ] `vault/VaultEditTest.kt`.
- [ ] `vault/VaultImportTest.kt`, with fixture helpers (the `resource(path)` pattern from VaultFileTest) and the `WithDoctype` encoder.
- [ ] `vault/VaultExportTest.kt`, with small `targetMs` and iterations for speed.
- [ ] `shell/VaultTabSourceTest.kt`.
- No framework install is needed.

## Security Domain

### Applicable ASVS categories

| ASVS category | Applies | Standard control |
|---|---|---|
| V2 Authentication | yes (local UI gate) | 6 or 8 digit PIN; PBKDF2-HMAC-SHA256 with at least 100k iterations and a 16-byte salt; FSB's throttle written before the attempt; biometric (`BIOMETRIC_STRONG`, confirmation required) for every secret |
| V3 Session management | yes (the in-memory unlocked flag) | Lock on Lock, on a real stop (not a config change), and on process death; the picker hold has a grace limit |
| V4 Access control | yes | Agent visibility follows FSB: switches, denied groups, `BrowserHideEntry`, the bin; the agent is refused while the app shows (`confirmation_pending`) |
| V5 Input validation | yes | `KdbxHeaderCheck` limits; the guarded XML (DTD and encoding) and inflate caps; card Luhn, expiry and CVV checks; package regex `VaultModel.PACKAGE` |
| V6 Cryptography | yes | kotpass for KDBX (AES-256, Argon2d export); platform PBKDF2 and `SecureRandom`; `MessageDigest.isEqual`; never hand-roll |
| V8 Data protection | yes | `FLAG_SECURE`; no clipboard; secrets not in saved state; the lock prefs excluded from backup; the export password is never stored |
| V12 Files and resources | yes | SAF only; read caps; delete a partial export on failure |

### Known threat patterns

| Pattern | STRIDE | Mitigation |
|---|---|---|
| XXE or billion laughs in an imported KDBX or key file (kotpass's parser is unhardened) | Information disclosure, DoS | Byte scan for DOCTYPE and ENTITY and for a non-UTF-8 encoding before `DefaultXmlContentParser` and before `Credentials.from` |
| Gzip bomb in KDBX 4 inner-header binaries | DoS | `GuardedCipher` inflate-count cap before kotpass reads the inner header |
| KDF cost bomb (Argon2 memory or iterations, AES rounds) | DoS | `KdbxHeaderCheck` limits before any KDF; the optional time-estimate refusal; one import thread; catch OOM |
| Offline PIN brute force from copied prefs | Elevation (UI only) | The PIN unlocks no key; prefs app-private and excluded from backup; documented |
| Online PIN guessing | Spoofing | Throttle 5 free tries, then 30 s doubling to 15 min; counted before verify |
| Screenshot or screen recording of revealed values | Information disclosure | `FLAG_SECURE` on the tab plus inherited dialogs; recents blanked by ConsentActivity |
| The agent reading the tab | Information disclosure | `deviceUiVisible` (`ConsentActivity.showing`, `VaultSurface`), giving `confirmation_pending` on the bridge |
| A secret persisted via the instance-state Bundle | Information disclosure | No secrets in `rememberSaveable` (source test) |
| An export file read by others | Information disclosure | Password of at least 14 characters or a 120-bit generated one; Argon2d 64 MiB; the copy warns "Anyone with the file and its password can read every login and card in it." |
| A merge silently dropping data | Tampering | Newer wins and the older goes to history; deletion records ignored; reopen-verify on save |

## Sources

### Primary (HIGH confidence)

- kotpass 0.13.0 source, read this session:
  - `database/Decoder.kt` (decode 29 to 125; decryptRawContent 157 to 206);
  - `database/Encoder.kt:26`;
  - `database/header/DatabaseInnerHeader.kt:55` to 80;
  - `xml/XmlContentParser.kt`, `xml/DefaultXmlContentParser.kt:15` to 40;
  - `cryptography/format/CipherProvider.kt`, `KdfProvider.kt`, `BaseKdfProvider.kt` (internal), `AesKdf.kt`;
  - `models/Meta.kt:64` (`historyMaxItems`).
- FSB at `83b9b3ba`:
  - `extension/ui/control_panel.html`;
  - `extension/ui/vault-page.js` (COPY 62 to 233, errorCopy 391, needsBackup 496, showSecret 1309, brandOf 1963, saveCardModal 2033, leave 2831);
  - `extension/ui/vault-io-page.js` (previewOf 256, generatePassphrase 347, exportFileName 368);
  - `extension/vault/vault-keys.js` (KDF 45, THROTTLE 72, PIN 79, checkUnlockPin 189, delayAfter 404, throttleStatus 425);
  - `extension/vault/kdbx-engine.js` (IMPORT_LIMITS 107, EXPORT_KDF 124, openFile 716, calibrate 760, writeExport 847, mergeEntry and relocateEntry around 1103 to 1160, mergeInto 1183);
  - `extension/vault/vault-service.js` (countedTry 889, reveal 2043, importVault 2222, exportVault 2289);
  - `extension/ui/options.css`;
  - decisions 0020 and 0022; `design-system/surfaces/vault.md`.
- This repo at `6f63e84`:
  - `vault/VaultFile.kt`, `KdbxHeaderCheck.kt`, `VaultStore.kt` (`startNewVault` 124, `resetPorts` 136 to 153), `VaultSequence.kt` (`OpResult` 32, index commit 138 and 144), `VaultIndex.kt` (`fromJson` 151), `VaultModel.kt` (`appsOf` 425, `PACKAGE` 207), `VaultRecovery.kt:56`, `VaultController.kt:40`;
  - `PhoneAccessibilityService.kt` (583, 1150 to 1154);
  - `shell/VaultActivity.kt`, `ControlPanel.kt`, `ConsentActivity.kt`, `ProductUi.kt`;
  - tests: `VaultFileTest` (207, 255 to 320), `ScreenCaptureTest`, `VaultSafetyTest:469`, `VaultRecoveryTest:124`, `VaultIndexTest:83`, `VaultSequenceTest:558`, `RulesLoadTest`;
  - the fixtures README.
- The 9nc plan at `/private/tmp/fsb-261216-9nc/.planning/quick/261216-9nc-*/261216-9nc-PLAN.md` (the ControlPanel signature, SAVED_LOGINS, the ShellScreenTest pins).
- 4ct SUMMARY (the vault core API and the deferred IN-04).

### Secondary (MEDIUM confidence)

- Android docs on `SecretKeyFactory` (PBKDF2WithHmacSHA256 from API 26) and Compose `SecureFlagPolicy` (Inherit is the default for dialogs and popups). From training knowledge; not fetched this session.

### Tertiary (LOW confidence)

- Device speed of kotpass Argon2 and AES-KDF on ART; GPU PBKDF2 throughput. These need measuring.

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH. No new packages; every hook was read in source.
- Architecture: HIGH for the vault-core reuse and the hooks. MEDIUM for the picker hold and the lifecycle details until a device check.
- Pitfalls: HIGH for the kotpass traps and test pins. MEDIUM for performance and memory.

**Research date:** 2026-12-16
**Valid until:** 9nc lands. Re-anchor `ControlPanel` and `ConsentActivity` after the rebase. Otherwise 30 days.

## Recommended task split

There are three tasks, each for one fresh executor. Rebase onto bilbao after 9nc lands before Task 1. Every task ends with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` and the grep gates: no trailer, no forbidden substring, no QUERY_ALL_PACKAGES, no emoji, OverlayBadge untouched.

### Task 1: Lock, surface, icon and the tab shell (VaultActivity's settings move into the tab)

**Files:**

- `vault/VaultLock.kt` (with `PinThrottle`, the picker hold and `leave()`);
- `VaultRecovery.reset` plus a `VaultStore.resetVault(context, done)` on `fsb-vault`;
- `shell/VaultSurface.kt`, `shell/PinBoxes.kt`, `shell/VaultTab.kt`, `shell/VaultScreenOps.kt`;
- `res/drawable/ic_vault.xml`;
- `design/fsb/PROVENANCE.md`, `design/fsb/icons/fontawesome-LICENSE.txt`, a README credits line;
- edits: `ControlPanel` (nav list, `when`, Overview row sets the tab), `ConsentActivity.onStop`, `PhoneAccessibilityService` (two lines and an import), `VaultActivity` (AUTH_ID only), both backup XMLs.

**Steps:**

1. Build the tab's states: status card and pill; Setup; Locked (with Forgot PIN reset); Unlocked header actions (Lock Vault, Change PIN, Delete vault).
2. Move the entry list, Delete with a confirm, the legacy move row and the OfferNewVault panel over from VaultActivity, as they are today.
3. Add the two agent switches. Writers go through a new `VaultStore.setSwitches` on `fsb-vault`.
4. Show the backup line read-only ("No backup yet" until Task 3).
5. Add `FLAG_SECURE`, the VaultSurface lifecycle hook and the lock on stop.

**Tests:**

- `VaultLockTest` (new);
- extend `ScreenCaptureTest`, `BackupRulesTest` and `VaultSafetyTest` (retarget plus VaultSurface);
- retarget `VaultIndexTest`, `VaultRecoveryTest` (rewrite), `VaultSequenceTest` (add files) and `RulesLoadTest`;
- update 9nc's `ShellScreenTest` pins;
- a `VaultTabSourceTest` skeleton (nav order, no secret `rememberSaveable`, VaultActivity without settings UI).

**Size:** the largest of the three, mostly moving existing UI. Keep the new screens close to FSB's copy in Q1.

### Task 2: Entries (forms, cards, edit, Show, groups)

**Files:**

- `VaultOps.edit` and `VaultOps.reveal` (`vault/VaultEdit.kt`, or in `VaultStore.kt`'s `VaultOps`);
- the index gains `groups` (the tree, with bin and save-group flags) and an entry `modified`, as optional JSON fields with `v` still 1;
- `VaultStore.setDenied`;
- `shell/AppIcons.kt` (moved out of `ControlPanel`);
- `shell/VaultForms.kt` (the login and card forms in FSB order and with its validation copy, the app picker, the group select);
- `VaultTab` credential cards (icon or letter tile; chips for the group, "Hidden from agents" and "No app"; the card brand pill, "•••• 4242 · Exp 08/2029" and the holder; Show for 10 s; Edit; Delete);
- Logins and Cards tabs with counts and search;
- the "Groups agents can use" screen (a tree with descendants disabled; "Groups saved").

**Tests:**

- `VaultEditTest`: edit keeps position and times; history; trim; move; conflict; blank keeps; reveal does not change the file;
- index round trip with groups and `modified`, and an old index without them still reads;
- denied-set writer;
- source pins for the Show timer and plain `remember`.

### Task 3: KeePass import and export, and the backup nudge

**Files:**

- `vault/VaultImport.kt`: the guards (`GuardedXmlContentParser`, `GuardedCipher`, the key-file scan, caps); `HeaderInfo.compressed`; the `fsb-vault-import` runner with generation and stage; the none-then-empty password; the optional KDF estimate; the preview (counts, existing, no app, hidden, bin, the group tree, agent-usable); the merge port with binaries; Replace; app suggestions; `VaultOps.merge` and `VaultOps.replace` with the denied set and the app map.
- `vault/VaultExport.kt`: `generatePassphrase`, `exportFileName`, calibration, `VaultOps.export` (strip, protect, Argon2d 4.0, encode, reopen-verify).
- `shell/VaultTransfer.kt`:
  - OpenDocument `*/*` and the key-file picker under the picker hold, with reads capped on IO;
  - the password field;
  - progress and Cancel;
  - the preview and the Merge or Replace confirm;
  - one biometric;
  - FSB's open and refusal copy;
  - export: password (generated or own), PIN again, biometric, bytes, CreateDocument under the hold, write "wt", delete on failure;
  - record `vault.backup.*` and count changes in `VaultStore.run`;
  - the nudge panel per `needsBackup`;
  - "Import a KeePass database" from Setup, asking for a PIN first.

**Tests:**

- `VaultImportTest`: refusals with a decoder that fails the test; DOCTYPE, ENTITY and UTF-16; XML and inflate caps; the key-file DTD; every fixture opens; merge stats, UUIDs, bin and attachments; a second merge is all unchanged; newer wins either way; relocation; Replace has the own header; mapping suggestions.
- `VaultExportTest`: header, no deletions, no `FSB_*`, protected passwords, reopen, passphrase regex, file name; writes `build/vault-check/phone-export-cvu.kdbx`.
- Then run `node .../prep/scripts/read-export.cjs .../prep/fsbvault android/app/build/vault-check/phone-export-cvu.kdbx <password>` and log its output.
- Log as pending, to run on a device later: the device timing for Argon2 and AES-KDF, the picker hold, and `FLAG_SECURE` in dialogs.

**Order:** Task 1, then Task 2 and Task 3. Task 3 can run alongside Task 2 if the executor keeps the `VaultTab` edits to new composables in `VaultTransfer.kt`, plus one entry point in the Unlocked and Setup states.

| Owner item / decision | Task |
|---|---|
| Item 6: own tab, FSB icon, PIN setup, styling (D-01, D-02, D-03, D-04 states, D-08) | 1 |
| CVV, expiry, billing fields; groups; credential cards; Show; Edit (D-04 cards, D-05) | 2 |
| `.kdbx` import and export through the file picker, backup nudge, IN-04 (D-06, D-07) | 3 |
| D-09 tests | split as above |
