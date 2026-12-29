---
quick_id: 261216-cvu
mode: quick-full
phase: quick-261216-cvu
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
requirements: [D-01, D-02, D-03, D-04, D-05, D-06, D-07, D-08, D-09]
files_modified:
  - android/app/src/main/res/drawable/ic_vault.xml
  - android/app/src/main/res/xml/backup_rules.xml
  - android/app/src/main/res/xml/data_extraction_rules.xml
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AppIcons.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRecovery.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultGroups.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesLoadTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultLockTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRecoveryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultIndexTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEditTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEntryRulesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultGroupsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultImportTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultExportTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheckTest.kt
  - design/fsb/PROVENANCE.md
  - design/fsb/icons/fontawesome-LICENSE.txt
  - README.md
  - android/DEVICE-GAP.md

must_haves:
  truths:
    - "The control panel has five tabs in the order Overview, Sessions, Rules, Vault, Settings. The Vault tab's icon is Font Awesome Free 6.6.0's solid vault glyph (U+E2C5) as one filled VectorDrawable, with its CC BY 4.0 provenance in design/fsb/PROVENANCE.md, the licence beside it, and a Credits line in the README. The Overview's 'Saved logins and cards' row switches to the Vault tab (openVault = { tab = \"Vault\" })."
    - "VaultActivity keeps only its agent-authorization mode: without an AUTH_ID extra it finishes in onCreate before any content is set. Every owner-facing vault screen lives in the tab."
    - "While the Vault tab is shown, ConsentActivity's window has FLAG_SECURE, cleared when the tab leaves composition. Only VaultActivity.kt and VaultTab.kt name the flag. VaultSurface, a process-wide counter, counts the tab while its activity is started and VaultActivity while it is started, and also reads as visible while a vault file picker is open (at most 5 min). The service's vaultSurfaceProtected() and its systemui touch exemption read VaultSurface.visible, so the bridge answers confirmation_pending while any of these show."
    - "A 6 or 8 digit PIN locks the tab only. It is stored as a PBKDF2-HMAC-SHA256 verifier with a 16-byte random salt and at least 100,000 iterations (calibrated to about 250 ms, at most 2,000,000), compared in constant time, in SharedPreferences fsb-phone-vault-lock, which cloud backup and device transfer exclude. FSB's throttle applies: 5 free tries, then 30 s doubling to a 15 min cap; the try is committed before the derivation runs; a PIN of the wrong length is refused without a derivation and is not counted. The PIN never derives, wraps or unwraps a key."
    - "Unlocked is held in memory only. The tab locks on Lock Vault, whenever ConsentActivity stops for anything but a configuration change, on a screen-off (whatever the picker hold), and on process death. Opening the import, key-file or export picker holds the unlock across that one stop; coming back more than 5 min later, or with the clock gone backwards, locks it. When the tab locks, the screen's operations close, so no further biometric prompt starts."
    - "The tab shows FSB's status card, Setup, Locked and Unlocked states, credential cards and forms in FSB's copy, with phone or app where browser, site or website would be false."
    - "Forgot PIN and Delete vault delete the vault file, its wrapped key, index, denied groups, switches, backup record and every legacy entry, then forget the PIN, after a confirm that states the index's total (every entry in the file, Recycle Bin and other entries included) plus the legacy entries. Neither needs a biometric."
    - "Each login and card row shows the app icon or a letter tile, the group chip, 'Hidden from agents' and 'No app' chips; a card row also shows its brand pill, '•••• 4242 · Exp 08/2029' and the holder. Show takes one biometric and displays the password or card number for 10 s in monospace, never selectable and never copied, cleared on leaving the tab or on lock. Edit reads the entry with one biometric and saves it with one more, keeping its place, pushing the old copy into history trimmed to HistoryMaxItems, and moving it when the group changes. Delete asks FSB's confirm and takes one biometric."
    - "The login and card forms follow FSB's saveLoginModal and saveCardModal at 83b9b3ba: a new login needs a password or a username ('Enter a password or another field'); a new login or card needs an app ('Choose an app'), while an imported entry without one can be edited without one; a card's holder is required when new or when it had one; its expiry is required when new, when it had one, or when one is typed; badExpiry is checked only when the expiry changed; a blanked billing field is cleared; a blank password, number or security code keeps the saved one."
    - "'Groups agents can use' and the import preview tick groups in a tree with per-group 'Entries: N'; unticking a group disables its descendants, except at the root, whose row covers only entries in no group (as VaultModel.inDeniedGroup treats it); the Recycle Bin is hidden."
    - "Import opens a .kdbx through the system picker (any type) and an optional key file, takes the password typed in the tab, refuses files over 25 MiB or with header limits or KDF settings beyond FSB's IMPORT_LIMITS or the phone's memory cap before any key derivation or timing sample, refuses a DOCTYPE or ENTITY anywhere and a non-utf-8 encoding in the XML declaration, caps the inflated payload and the XML, warns with an estimate and Continue or Cancel when the KDF would take over about 120 s, keeps the screen on while the database opens, shows FSB's preview with per-group counts and how many logins and cards agents could use, merges (keeping UUIDs, newer wins, older into history, bin skipped, attachments kept) or replaces after a confirm with the vault's total that says legacy entries stay to be moved, applies app mappings the owner ticked, takes one biometric, and reports FSB's error and result copy."
    - "Export asks for a generated passphrase (6 groups of 4 Crockford symbols) or the owner's own of at least 14 characters, the PIN again and one biometric, writes KDBX 4.0 with AES and Argon2d at 64 MiB, 2 lanes and calibrated iterations between 2 and 100, no deletion records, no FSB_* custom data and every password protected, through the system create-document picker as FSB-vault-YYYY-MM-DD.kdbx, deletes the file if the write fails, and records the last export. FSB's own engine opens the result."
    - "The backup line reads 'Last backup: <date>' or 'No backup yet' from the stored last-export time. 'Save a backup now' shows only when the vault has entries and has changed since the last export, by FSB's needsBackup thresholds; an empty vault shows no nudge. Export and the nudge are hidden while the vault needs a new start after a new fingerprint enrollment, whose copy may say 'then import a .kdbx file you exported earlier' and never suggests exporting now."
    - "No password, card number, security code, card PIN, notes, billing field, vault PIN, import password, export passphrase or key-file byte reaches the bridge, a log, the audit log, a snapshot, the plaintext index, any SharedPreferences, rememberSaveable or the clipboard."
  artifacts:
    - path: "android/app/src/main/res/drawable/ic_vault.xml"
      provides: "Font Awesome Free 6.6.0 solid vault glyph, viewport 576 x 512, one filled path"
      contains: "android:viewportWidth=\"576\""
    - path: "design/fsb/icons/fontawesome-LICENSE.txt"
      provides: "Byte copy of the Font Awesome Free licence"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt"
      provides: "LockState, PinResult, PinThrottle, VaultLockStore, LockSession (picker hold, screen-off), VaultLock singleton with its screen-off receiver"
      contains: "object VaultLock"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt"
      provides: "Process-wide visible counter plus the picker-open window"
      contains: "object VaultSurface"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt"
      provides: "The Vault tab: FLAG_SECURE effect, VaultSurface lifecycle hook, status card, Setup, Locked, Unlocked"
      contains: "internal fun VaultTab("
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt"
      provides: "operate (one prompt per op), moveLegacy, afterPromptCloses moved from VaultActivity, closed-aware"
      contains: "class VaultScreenOps"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt"
      provides: "Digit-box row over one BasicTextField with NumberPassword"
      contains: "KeyboardType.NumberPassword"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt"
      provides: "EntryDraft, EditResult, VaultEdits (draft, edit with history and move, reveal)"
      contains: "EditResult"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultGroups.kt"
      provides: "GroupTicks, the port of FSB's groupPicker rules with the root exception"
      contains: "object GroupTicks"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt"
      provides: "Login and card forms, app picker, group select"
      contains: "fun CardForm("
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt"
      provides: "Logins and Cards lists, credential rows, Show for 10 s, Edit, Delete, Groups agents can use"
      contains: "delay(10_000)"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt"
      provides: "StreamGuard, readCapped, ImportRunner, KDF estimate, Preview, ImportMerge, app suggestions"
      contains: "class StreamGuard"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt"
      provides: "generatePassphrase, exportFileName, calibrateIterations, the export op, needsBackup"
      contains: "fun generatePassphrase("
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt"
      provides: "Import and export flows under the picker hold, screen kept on while opening"
      contains: "VaultLock.holdForPicker("
  key_links:
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt"
      to: "VaultTab"
      via: "the when (tab) branch and the fourth NavigationBarItem"
      pattern: "\"Vault\" -> VaultTab\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt"
      to: "VaultLock.leave"
      via: "onStop, skipped on a configuration change"
      pattern: "if \\(!isChangingConfigurations\\) VaultLock\\.leave\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt"
      to: "Intent.ACTION_SCREEN_OFF"
      via: "a receiver registered while Unlocked"
      pattern: "ACTION_SCREEN_OFF"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "VaultSurface.visible"
      via: "vaultSurfaceProtected() and the systemui touch exemption"
      pattern: "vault\\.busy \\|\\| VaultSurface\\.visible"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt"
      to: "VaultLock.pickerOpen"
      via: "visible getter"
      pattern: "pickerOpen\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt"
      to: "VaultStore.run"
      via: "operate, after operationCipher and authenticateVault"
      pattern: "VaultStore\\.run\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt"
      to: "VaultIndex.groupsOf"
      via: "both index builds"
      pattern: "VaultIndex\\.groupsOf\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt"
      to: "StreamGuard"
      via: "the one KeePassDatabase.decode call, with the guarded parser and ciphers"
      pattern: "contentParser = guard"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt"
      to: "VaultIndex.BACKUP_CHANGES"
      via: "run counts a completed op that changed the file"
      pattern: "BACKUP_CHANGES"
---

# Quick task 261216-cvu: give the vault its own tab with FSB's icon, PIN lock, forms, groups, import and export

Executed one task per executor run: Task 1, then Task 2, then Task 2b, then Task 3a, then Task 3b, each in a fresh context.

<objective>
Unit 4 of the plan the owner approved on 2026-12-16 (owner item 6, plus groups and the card's CVV, expiry and billing fields brought in after the first draft).

- The vault leaves its separate settings screen and becomes the fourth tab of the control panel, with FSB's `fa-vault` icon.
- FSB's PIN lock guards the tab: 6 or 8 digits, PBKDF2, FSB's throttle, locked whenever the owner leaves the app or the screen goes off. The PIN locks the tab only; every secret still needs one biometric through the 4ct path.
- FSB's screens and copy: status card, Setup, Locked, Unlocked, credential rows, login and card forms with every field and FSB's own validation, groups, Show for 10 s, Edit and Delete.
- KeePass import with a preview, Merge or Replace and app mapping, and export with FSB's passphrase and calibration plus the backup nudge.

Purpose: the owner manages the phone vault where FSB users manage theirs, with the same words and the same safety rules, and can move a vault in and out as a .kdbx file.
Output: the tab and its helpers, `VaultLock`, `VaultSurface`, `VaultEdit`, `VaultGroups`, `VaultImport`, `VaultExport`, the icon and its provenance, tests beside each, the README and the device-gap log.
</objective>

<hard_rules>
Restate these to yourself before each task. They come from CONTEXT.md (decisions, binding answers 1 to 10, amendments 11 to 16), CLAUDE.md and the orchestrator.

- Work only in `/private/tmp/fsb-261216-cvu`, on branch `quick-261216-cvu`. Do not merge, push or rebase; the orchestrator lands the branch.
- Base commit for every diff gate: `27f507e` (bilbao after 261216-9nc, plus this task's CONTEXT and RESEARCH). RESEARCH.md was written before 9nc landed, so its line numbers for app files are stale; use the anchors in this plan, which were re-read at `27f507e`. RESEARCH.md's own line numbers, cited below, are correct. Quick task 261216-fhw (portrait-only screens, amendment 13) lands before execution; if its commits are on the branch, they are not part of this task's diff and change nothing here.
- Do not touch `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt`.
- No TDD gate. Tests are JUnit in `android/app/src/test`, written beside the code. Code and its tests land in the same commit, and no commit holds a failing test.
- No Co-Authored-By trailer, and no other trailer, on any commit, ever. This overrides any harness default.
- Commit messages are `feat|fix|test|docs(quick-261216-cvu): <plain sentence>`: one sentence, sentence case, first word lowercase after the colon, for example `feat(quick-261216-cvu): lock the vault tab with a pin`.
- Never write the foreground-service-type word that `android/check-forbidden.mjs` builds as `'data' + 'Sync'`: not in code, identifiers, comments, docs or commit messages. In a grep, build it from halves, as `"data""Sync"`. Never declare or name the all-packages query permission (`QUERY_` + `ALL_` + `PACKAGES`). App lists come from `AppCatalog().query(pm)` (MAIN/LAUNCHER).
- No emoji anywhere: code, copy, comments, docs, commits.
- Raw secrets never go on the bridge. No password, card number, security code, card PIN, notes, billing field, vault PIN, import password, export passphrase or key-file byte goes to `Log`, `println`, `printStackTrace`, `AuditLog`, a snapshot, the plaintext index (`vault.index`), any SharedPreferences, `rememberSaveable`, an Intent extra or the clipboard. A new type that holds one has a `toString()` that names fields only.
- Every operation that reads or writes the vault file takes exactly one biometric, through `VaultStore.operationCipher`, `authenticateVault` and `VaultStore.run` (from the tab, through `VaultScreenOps.operate`). The PIN never derives, wraps or unwraps a key. `vault/VaultLock.kt` never names `Cipher`, `KeyStore`, `SecretKeySpec`, `VaultKeyWrap`, `operationCipher` or `VaultStore`, not even in a comment.
- Vault UI files (`shell/VaultTab.kt`, `VaultScreenOps.kt`, `VaultCopy.kt`, `PinBoxes.kt`, `VaultForms.kt`, `VaultCards.kt`, `VaultTransfer.kt`) use no `rememberSaveable`, `SelectionContainer`, clipboard API, `SecureFlagPolicy.SecureOff`, `LazyColumn` or `LazyRow` (the panel body is already a `verticalScroll` Column; render the first 30 rows plus "Show more"), and no `.remove(` call (VaultSequenceTest forbids it on screens; use the `-` operator on sets). Dialogs and dropdowns stay inside the tab's composition, so they inherit FLAG_SECURE and close before it is cleared.
- Keep `BrandFoldParityTest` green: exactly two lines in ConsentActivity match `^\s+showing = (true|false)$`, `Shell()` keeps zero parameters, and the splash expressions stay as they are.
- Do not install on, or run anything on, a phone. Do not use `adb` or the FSB MCP tools. Device checks are written to `android/DEVICE-GAP.md` as not run.
- Never `git add -A` or `git add .`. Stage explicit paths. `vendor/fsb/mcp/node_modules` is an ignored symlink. Do not commit anything under `.planning/`: each task appends its own `## Task N` section (`## Task 1`, `## Task 2`, `## Task 3a`, `## Task 3b`) to `.planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md` and leaves it uncommitted.
- Build and test: `cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` (it runs `check-forbidden.mjs` first). No server file changes in this plan; run `npx tsc --noEmit -p .` inside `vendor/fsb/mcp` as a sanity check. If a task does change a file under `vendor/`, it must also run `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` from the worktree root.
- No new dependency in `android/app/build.gradle.kts`, `package.json` or any lock file.
- FSB's source, read only, at the pinned commit (amendment 12). Read a file with `git -C /Users/lakshmanturlapati/conductor/repos/fsb show "83b9b3bae898441ee134af7b9fc4cafd6fc0e512:extension/ui/vault-page.js"`, and the same form for `extension/vault/vault-io-page.js`, `extension/ui/control_panel.html`, `extension/vault/kdbx-engine.js`, `extension/vault/vault-service.js` and `extension/vault/vault-model.js`. Keep the double quotes and write the hash literally: under zsh, an unquoted `$VAR:e...` is read as a history modifier. Pipe through `sed -n A,Bp` for the line ranges cited below. Search with `git -C /Users/lakshmanturlapati/conductor/repos/fsb grep -n <name> 83b9b3bae898441ee134af7b9fc4cafd6fc0e512 -- extension`.
- kotpass's source, read only: `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/kotpass/src/app/keemobile/kotpass/`. The folder `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault` is used only as the root argument of `read-export.cjs` in Task 3b.
- Never import `com.fullselfbrowsing.phone.record.*` with a wildcard (`record.Box` shadows Compose's `Box`).
- Where a committed name differs from this plan, the committed name wins and the meaning stays. Confirm every earlier task's name with grep before use.
- No checkpoint, no human gate. Every task is `auto`.
</hard_rules>

<context>
@.planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-CONTEXT.md
@.planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-RESEARCH.md
@CLAUDE.md

Executed one task per executor run, each in a fresh context and in order: Task 1, Task 2, Task 2b, Task 3a, Task 3b (amendments 11, 17 and 18). An executor reads `<hard_rules>`, this `<context>` (the interfaces block included) and its own task only, then the files and line ranges its task names under "Read first". No task relies on another task's text. Each task restates the signatures it relies on from earlier tasks; confirm them with grep before use.

Decided by the orchestrator (CONTEXT binding answers 1 to 10 and amendments 11 to 16):
- Replace builds a fresh own database merged from the source.
- KDF time is estimated and warned about above about 120 s, never refused for time alone.
- Export calibration has a floor of 2 iterations and a 1000 ms target.
- FSB's words stay where true.
- Reset and delete count legacy entries.
- The new-enrollment copy may mention importing an earlier export.
- The Recycle Bin is counted, never listed.
- Pickers do not lock the tab, but a screen-off does.
- The tests that pin VaultActivity move.
- Four self-contained tasks.
- FSB's form rules come from FSB's source.
- Screens are portrait, so rotation no longer drops input; other configuration changes still may, which is accepted.
- The backup nudge follows FSB.
- A long import keeps the screen on.

Deferred and out of scope (CONTEXT): one-time codes, "More fields", the idle-lock select, `.keyx` export key files, the 4-digit PIN nudge, "Sign-in rules". None is planned here.

<interfaces>
Existing contracts, extracted at 27f507e. Use them as they are.

From shell/ControlPanel.kt (652 lines):
```kotlin
internal fun ControlPanel(scan: () -> Unit, vault: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0, pairingStatus: String = "")   // line 88
var tab by rememberSaveable { mutableStateOf("Overview") }                                    // line 89
// when (tab) at 141 to 168: "Overview" -> Overview(..., now, scan, vault, stop); "Sessions"; "Rules"; else -> Settings
// NavigationBar at 175 to 180:
listOf("Overview", "Sessions", "Rules", "Settings").forEachIndexed { i, name ->
    NavigationBarItem(tab == name, { tab = name }, icon = { Icon(painterResource(listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_settings)[i]), null) }, label = { Text(name) })
private fun Overview(bound: Boolean, paused: Boolean, reconnecting: Boolean, pairFailed: Boolean, unreachable: Boolean,
    agent: String, pairingStatus: String, serviceOn: Boolean, binding: Pair<Long?, Boolean>?, pairedButOff: Boolean,
    now: Long, scan: () -> Unit, vault: () -> Unit, stop: () -> Unit)                        // line 191
Secondary(OverviewCopy.SAVED_LOGINS, onClick = vault)                                         // line 227
private suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)  // line 530, top level, getApplicationIcon(pkg).toBitmap(96, 96) on IO
private const val APP_ROWS = 30                                                               // line 541, top level
@Composable private fun AppIcon(icon: ImageBitmap?)                                           // line 565, top level, 40 dp, RoundedCornerShape(12), fallback tile
val loaded by produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }   // line 359, the pattern for AppAccess off main
// AuditCard: rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")), openOutputStream(uri, "wt") on IO
```

From shell/ConsentActivity.kt (325 lines):
```kotlin
val vault = { startActivity(Intent(this, VaultActivity::class.java)) }                        // line 143, inside Shell()
ShellScreen.Panel -> ControlPanel(scan, vault, stop, rulesRequest, pairingStatus)            // line 164
override fun onStart() { super.onStart(); showing = true }                                    // 259 to 262
override fun onStop() { showing = false; super.onStop() }                                     // 264 to 267
companion object { @Volatile internal var showing; notificationAskOpenedAt; awaitingNotificationPermission }
```

From PhoneAccessibilityService.kt:
```kotlin
import com.fullselfbrowsing.phone.shell.VaultActivity                                       // line 89
client.privateSurfaceVisible = { deviceUiVisible() || capabilities.busy || approvedAction != null }   // lines 222 to 224
androidx.core.content.ContextCompat.registerReceiver(this, packageChanges, filter, null, observationHandler, androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)   // line 357, the receiver pattern
val vaultApproval = vault.busy && (app == packageName || (VaultActivity.visible && app == "com.android.systemui"))   // line 600
private fun locked(): Boolean                                                                 // line 1110, KeyguardManager.isKeyguardLocked
private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultActivity.visible            // line 1182
private fun deviceUiVisible(): Boolean = vaultSurfaceProtected() || ReplyGrantActivity.isShowing() || ConsentActivity.showing || ...   // 1184 to 1187
```

From bridge/BridgeClient.kt: `var privateSurfaceVisible: () -> Boolean = { false }` (line 40), checked in `handle` (line 116); `VaultSafetyTest.privateSurfaceBlocksReadWriteAndVaultRoutesUntilItCloses` (line 47) shows how to drive it with `BridgeClient(TokenStore(files), SafetySupervisor())` and `client.handle(message(type)).errorCode`.

From shell/VaultActivity.kt (466 lines):
- `private val authorizationId get() = intent.getStringExtra(AUTH_ID)`.
- onCreate starts `Thread({ AppAccess.install(app) }, "fsb-access-load").start()`, calls `window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)`, and sets content `if (authorizationId == null) VaultSettings() else Text("Waiting for biometric approval")`.
- onStart/onStop move `visibleScreens`.
- `onWindowFocusChanged` runs `service.vault.authenticate(id, this, ::finish)`.
- onDestroy: `saving?.cancel(); authorizationId?.let { requester?.vault?.activityClosed(it) }`.
- `VaultSettings()` (114 to 312) holds the add form, the OfferNewVault panel and its AlertDialog ("Start a new vault?", "The saved entries in the locked vault will be deleted from this phone. This cannot be undone.", "Delete and start new"), the legacy move row, and the saved list with Remove and "Confirm removal".
- Private helpers:
  - `operate(prompt, detail, verb, op, done: (T?, String?) -> Unit)` at 318, always `operationCipher(this, write = true)`;
  - `moveLegacy(done: (String) -> Unit)` at 356, whose `next(index)` returns `done("The screen closed, so nothing was moved.")` when `isFinishing || isDestroyed`;
  - `afterPromptCloses(next)` at 428;
  - `appLabel`, `detailOf`, `entriesWord`, `invalidated(verb)`, `stopped(failure, verb)`.
- Companion: `AUTH_ID = "vaultAuthorizationId"`, `visibleScreens`, `visible`.

From vault/VaultStore.kt (294 lines):
```kotlin
internal sealed interface KeyStep { data class Ready(val cipher: Cipher, val wrapping: Boolean) : KeyStep; data object Refused : KeyStep }
internal object VaultStore {
    const val MAX_DENIED = 10_000                         // GROUP_ID = Regex("[0-9a-f]{32}") is private
    fun prefs(context: Context): SharedPreferences       // PhoneVault.PREFS, "fsb-phone-vault"
    fun index(context: Context): VaultIndex
    fun denied(context: Context): Set<String>
    fun switches(context: Context): VaultSwitches        // VaultSwitches(agentLogins = true, agentCards = true), in VaultFillCheck.kt
    fun operationCipher(context: Context, write: Boolean): KeyStep   // throws KeyPermanentlyInvalidatedException
    fun recoveryStep(context: Context): VaultRecovery.Step
    fun legacyLost(context: Context): Boolean
    fun markLegacyLost(context: Context)
    fun startNewVault(context: Context, done: (Boolean) -> Unit)    // executor.execute { VaultRecovery.startNew(resetPorts(app)) }
    fun <T> run(context: Context, ready: KeyStep.Ready, authenticated: Cipher, op: (KeePassDatabase) -> OpResult<T>, done: (Outcome<T>) -> Unit)
}
internal object VaultOps { fun addLogin(input: LoginInput); fun addCard(input: CardInput); fun delete(id: String) }   // each returns (KeePassDatabase) -> OpResult<...>
internal object VaultEntryRules {
    const val MAX_PASSWORD_LENGTH = 512
    fun appAllowed(app: String): Boolean      // PACKAGE match, not NO_GO, not FSB's own package
    fun login(app, title, username, password, label: String?): LoginInput?
    fun card(app, number, holder, expiry, cvv): CardInput?
    private fun writes(write: (Entry) -> Entry): Boolean   // tries the writer on a blank entry, false on VaultInvalid
}
```

From vault/VaultSequence.kt:
```kotlin
internal data class OpResult<T>(val value: T, val changed: KeePassDatabase? = null, val legacyIds: List<String> = emptyList())
internal enum class VaultFailure { Unreadable, KeyRace, OpError }
internal sealed interface Outcome<out T> { data class Done<T>(val value: T); data class Failed(val failure: VaultFailure) }
// stale rule: if (bytes != null) stored.digest != digest else stored != VaultIndex.EMPTY
// commitIndex(VaultIndex.build(VaultFile.views(changed), written)); stale rebuild VaultIndex.build(VaultFile.views(opened), digest)
```

From vault/VaultIndex.kt (189 lines):
```kotlin
internal data class IndexEntry(id, apps: List<String>, kind: VaultKind, title, username, group, groupId, groupIds: List<String>, hidden: Boolean, binned: Boolean = false, cardBrand = "", last4 = "", holder = "", expiry = "", has: Set<String> = emptySet())
internal data class VaultIndex(val digest: String, val entries: List<IndexEntry>) {
    fun ownerEntries(): List<IndexEntry>          // entries.filterNot { it.binned }
    fun agentEntries(app: String, kind: VaultKind, denied: Set<String>): List<IndexEntry>   // needs app in it.apps, for cards too
    fun toJson(): String                          // "v": 1
    companion object { KEY = "vault.key"; INDEX = "vault.index"; DENIED = "vault.denied"; AGENT_LOGINS = "vault.agent.logins"; AGENT_CARDS = "vault.agent.cards"; LEGACY_LOST = "vault.legacy.lost"; EMPTY; fun build(views: List<EntryView>, digest: String): VaultIndex; fun fromJson(text: String?): VaultIndex }
}   // build skips views VaultModel.classify does not class as a login or card; every reserved key holds a dot and no dash
```

From vault/VaultRecovery.kt: `enum class Step { None, ReplaceKey, OfferNewVault }`, `step(invalidated, hasKey, hasFile)`, `firstWriteCipher(...)`, `interface ResetPorts { keyInvalidated(); hasKey(); hasFile(); deleteFile(): Boolean; clearState(): Boolean; replaceKey() }`, `startNew(ports): Boolean`.

From vault/VaultModel.kt:
- `EntryView(id, fields, customData, expiresAt, group, groupId, groupIds, inRecycleBin)`.
- `LoginInput(title, username, password, notes, app, legacyKey)` and `CardInput(nickname, cardholderName, cardNumber, expiryMonth, expiryYear, cvv, pin, billingName, addressLine1, addressLine2, city, stateRegion, postalCode, country, app, legacyKey)`. Null keeps a value and "" clears it.
- `writeLogin(entry, input)` and `writeCard(entry, input, legacy = false)`. Both touch the times, and `cvv = ""` deletes the code.
- `createLogin(db, input, group: UUID? = null)`, `createCard(db, input, legacy = false, group: UUID? = null)`.
- `findSaveGroup(db)`, `saveGroup(db)`, `hexId(uuid)`, `viewsOf(db)`.
- `inDeniedGroup(groupIds, denied)`: a denied root covers only entries directly in the root.
- `isHiddenFromAgents(customData)`, `isAgentVisible(view)`, `classify`, `appsOf`.
- `isCardNumber`, `detectBrand`, `luhnValid`, `parseExpiry`, `expiryOf`, `cardNumber(view)`, `BRAND_LABELS`, `PACKAGE`.
- Field constants `TITLE`, `USERNAME`, `PASSWORD`, `NOTES`, `NUMBER`, `CVV`, `BILLING_*`. Custom-data keys `MATCH = "FSB_Match"`, `SAVE_GROUP = "FSB_SaveGroup"`.

From vault/VaultFile.kt:
- `KeyCopies`: `of(key)`, and `close()`, which zeroes the copies.
- `create(key, copies, random)`, `open(bytes, key, copies)`.
- `decode(bytes, credentials, own, decoder = ::kotpassDecode)`: the header check runs first, failures are `VaultUnreadable` reasons, and the one `KeePassDatabase.decode(` call is `ByteArrayInputStream(bytes).use { KeePassDatabase.decode(it, credentials) }` in private `kotpassDecode`.
- `encode(db, random)`, `save(db, dir, key, copies, random, encoder)`, `digest`, `views`, `NAME`, `TEMP_NAME`, `KEY_BYTES`.

From vault/KdbxHeaderCheck.kt:
- `HeaderInfo(versionMajor, versionMinor, cipher, kdf: KdfInfo)` and `KdfInfo(name, rounds, memoryBytes, iterations, parallelism, argon2Version, hasSecretKey)`.
- `Verdict.Ok(info)` / `Verdict.Refused(reason)`.
- `Limits`: 25 MiB file and key file, Argon2 1 GiB, 100 iterations, 16 lanes, 1e9 AES rounds.
- `check(bytes, own, maxArgon2Bytes = maxMemory/2)`.
- `inspect(bytes)`, which reads the compression flag at about line 255 into a local and does not expose it.

From vault/VaultBiometric.kt: `authenticateVault(activity, title, detail, cipher, cancellation: CancellationSignal, done: (Cipher?) -> Unit)`; `PromptGap { POLL_MS = 50L; MIN_MS = 400L; MAX_MS = 2_000L; fun ready(hasFocus: Boolean, sinceSuccessMs: Long): Boolean }`.

From shell/ProductUi.kt: `orange`, `shape`, `mono`, `colors`, `Page`, `Header(status)`, `Badge(label)`, `dangerHue()`, `warningHue()`, `StatusBadge(label, hue)`, `Panel(border, content)`, `Facts(vararg rows)`, `Primary(label, enabled = true, onClick)`, `Secondary(label, modifier = Modifier.fillMaxWidth(), onClick)`. `FsbTokens.success = "10b981"`, `FsbTokens.darkSuccess = "81c784"`.

From safety/AppAccess.kt: `AppAccess.current`, `AppAccess.install(context): AppAccessStore`, `AppAccess.answer(pkg)`, `NO_GO`. From act/AppCatalog.kt: `Launchable(packageName, label)`, `AppCatalog().query(pm)`. From shell/RulesCopy.kt: `RulesCopy.search(rows, query)`.

Test helpers: `com.fullselfbrowsing.phone.safety.MemoryPrefs` (public class in AppAccessTest.kt, a SharedPreferences fake that supports `commit()`). Source tests read files through `System.getProperty("fsb.repo.root")`. Gradle sets `unitTests.isReturnDefaultValues = true`, so `SystemClock` returns 0 in tests: inject clocks.

kotpass 0.13.0 (verified in source):
- Binaries: `val KeePassDatabase.binaries` (Ver3x meta binaries, Ver4x inner header) and `inline fun KeePassDatabase.modifyBinaries(block)`.
- Meta: `masterKeyChanged` (not `keyChanged`), `recycleBinUuid`, `historyMaxItems` (-1 is unlimited), `customData: Map<String, CustomDataValue>`, `customIcons`.
- Modifiers to use: `moveEntry`, `modifyGroup(uuid, block)` (keeps the entry's place), `removeEntry`, `Entry.withHistory`, `modifyMeta`, `modifyCredentials`, `modifyContent`.
- Do not use `modifyEntry` (it resets times and moves the entry to the end) or `removeGroup` (it overwrites deletedObjects).
- `KeePassDatabase.decode(inputStream, credentials, contentParser: XmlContentParser = DefaultXmlContentParser, cipherProviders: List<CipherProvider> = BaseCiphers.entries)`.
- `XmlContentParser.unmarshalContent(xmlData: ByteArray, contextBlock)` and `unmarshalContent(source: InputStream, contextBlock)`.
- `CipherProvider { uuid; ivLength; encrypt; decrypt }`.
- Argon2 and AES-KDF are internal and cannot be interrupted.

KDBX fixtures in `android/app/src/test/resources/kdbx/` (see its README.md):

| Fixture | Opens with |
|---|---|
| `kdbxweb/Argon2.kdbx`, `Argon2id.kdbx`, `Argon2ChaCha.kdbx` | password `demo` with `demo.key` |
| `kdbxweb/KDBX4.1.kdbx` | `test` |
| `kdbxweb/KeyV2.kdbx` | `KeyV2.keyx` alone |
| `keepassxc/keepassxc-password.kdbx` | `fsb-fixture-password`; holds the `note.txt` attachment and a Recycle Bin |
| `keepassxc/keepassxc-keyfile.kdbx` | `fsb-fixture-keyfile` with `keepassxc-keyfile.keyx` |
| `fsb-export.kdbx` | `fsb fixture passphrase` |

FSB references at 83b9b3ba (file:line, read with the `git show` form in hard_rules):

| What | Where |
|---|---|
| COPY table | `extension/ui/vault-page.js` 62 to 233 |
| Error mapping | `vault-page.js` 391 to 425 (`tooManyItems` at 418, `tooManyGroupsOff` at 417) |
| Backup thresholds | `BACKUP_AFTER_CHANGES = 10` and `BACKUP_AFTER_MS = 30 days`, 257 to 258 |
| `entryCount` and `needsBackup` | 490 to 504 |
| `saveLoginModal` | 1837 to 1912 |
| `CARD_TEXT_FIELDS`, `isCardNumber`, `isFutureExpiry` | 1918 to 1962 |
| `saveCardModal` | 2033 to 2100 |
| `groupPicker` | 2120 to 2181 (root exception at 2128 to 2134) |
| Preview tick tree and `renderTurnsOn` | 2360 to 2400 |
| `generatePassphrase` | `extension/vault/vault-io-page.js` 347 |
| `exportFileName` | `vault-io-page.js` 368 |
| `IMPORT_LIMITS` | `extension/vault/kdbx-engine.js` 107 |
| `EXPORT_KDF` | `kdbx-engine.js` 124 |
| `MIN_EXPORT_PASSWORD_LENGTH = 14` | `kdbx-engine.js` 132 |
| `calibrateExportIterations` | `kdbx-engine.js` 760 |
| `writeExport` | `kdbx-engine.js` 847 |
| `pushHistory` | `kdbx-engine.js` 1039 |
| `mergeInto` | `kdbx-engine.js` 1183 |
| `summarize` | `extension/vault/vault-model.js` 628 |
| `MAX_PREVIEW_IDS = 200000` | `extension/vault/vault-service.js` 255 |
| `importPreview` | `vault-service.js` 2156 |
| `usableHeld` | `vault-service.js` 2185 |
| `adoptionStats` | `vault-service.js` 2198 |
| `importVault` | `vault-service.js` 2222 |
| Vault section layout | `extension/ui/control_panel.html` 1426 to 1998 |

Contracts this plan creates, by task (later tasks restate the ones they use):
- Task 1:
  - `VaultLock` (`state`, `generation`, `setUp`, `unlock`, `check`, `change`, `lock`, `forget`, `holdForPicker`, `releaseHold`, `leave`, `cameBack`, `screenOff`, `pickerOpen`, `pinLength`);
  - `LockState`, `PinResult`, `LockSession`, `VaultSurface`;
  - `VaultScreenOps(activity)` with `busy`, `closed`, `close()`, `operate(prompt, detail, verb, write, op, done)`, `moveLegacy(done)` and `afterPromptCloses(next)`;
  - `VaultCopy` and `VaultCopy.Recovery`;
  - `PinBoxes(label, length, value, onValueChange, enabled = true, onFull = {})`, `successHue()`;
  - `VaultTab()` with its private parts, `VaultStatus`, `loadVaultStatus(context)`;
  - `VaultIndex.total`, `VaultIndex.BACKUP_AT`, `BACKUP_CHANGES`;
  - `VaultStore.resetVault`, `setSwitches`, `VaultRecovery.reset`.
- Task 2:
  - `IndexGroup`, `VaultIndex.groups`, `IndexEntry.modified`, `VaultIndex.groupsOf(db)`;
  - `EntryDraft`, `EditResult`, `VaultEdits`, `VaultOps.draft/edit/reveal`;
  - `FormCheck`, `VaultEntryRules.loginForm/cardForm`, `GroupTicks`, `VaultStore.setDenied`;
  - top-level `internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)`, `internal const val APP_ROWS = 30`, `AppIcon(icon)` and `EntryIcon(icon, letter)` in `shell/AppIcons.kt`;
  - `LoginForm`, `CardForm`, `EntryList`, `GroupsScreen`.
- Task 3a:
  - `HeaderInfo.compressed`, `StreamGuard`, `VaultFile.decodeGuarded`, `readCapped`;
  - `ImportRunner`, `ImportStage`, `KdfSample`, `estimateMs`, `KDF_BUDGET_MS`;
  - `Preview`, `GroupCount`, `ImportMerge`, `ImportStats`, `suggestApps`;
  - `VaultOps.merge/replace` taking `ImportChoices`, `ImportChoices`, `deniedAfter`, `usableAfter`.
</interfaces>
</context>

<tasks>

<task type="auto">
  <name>Task 1: Lock, surface, icon and the tab shell (VaultActivity's settings move into the tab)</name>
  <files>
    android/app/src/main/res/drawable/ic_vault.xml,
    design/fsb/PROVENANCE.md,
    design/fsb/icons/fontawesome-LICENSE.txt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRecovery.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt,
    android/app/src/main/res/xml/backup_rules.xml,
    android/app/src/main/res/xml/data_extraction_rules.xml,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultLockTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultIndexTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRecoveryTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesLoadTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt,
    README.md,
    android/DEVICE-GAP.md
  </files>
  <action>
Implements D-01, D-02, D-03, D-04 (status card, Setup, Locked, Unlocked header actions, switches, migration row), D-08, binding answers 4, 5, 8 and 9, and amendment 15. Relies on nothing new; every name it uses is in the interfaces block.

Read first:
- CONTEXT.md: D-01 to D-04, D-08, D-09, binding answers 4, 5, 6, 8 and 9, and amendments 13 and 15.
- RESEARCH.md:
  - lines 338 to 412: status, Setup, Locked and Unlocked copy;
  - 413 to 433: rows and delete confirms;
  - 501 to 517: PIN, reset, delete and error copy;
  - 578 to 618: PIN rules and Q2;
  - 859 to 953: Q6 tab mechanics and Q7 icon;
  - 954 to 984: Q8 tests;
  - 1008 to 1075: pitfalls 3, 4, 6, 10, 11 and 12;
  - 1161 to 1175: the throttle.
- FSB: `vault-page.js` 62 to 233 (COPY); `control_panel.html` 1426 to 1998 (layout).
- Current files:
  - `shell/VaultActivity.kt`, all of it;
  - `shell/ControlPanel.kt` lines 85 to 235 and 525 to 575;
  - `shell/ConsentActivity.kt` lines 135 to 170 and 255 to 270;
  - `PhoneAccessibilityService.kt` lines 218 to 226, 350 to 362, 596 to 603 and 1180 to 1188;
  - `vault/VaultStore.kt` lines 30 to 160;
  - `vault/VaultRecovery.kt`;
  - `vault/VaultIndex.kt`;
  - both backup XMLs;
  - every test named in step 10.

1. Icon and provenance (D-01).
   - Create `res/drawable/ic_vault.xml`:
     - a `vector` with `android:viewportWidth="576"` and `android:viewportHeight="512"`, width 18dp and height 16dp (RESEARCH Q7: about 18 by 16 matches the stroked 22 dp icons' weight; the owner checks it on a device);
     - one `path` with `android:fillColor="#ffffff"` and the path data copied exactly from `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/vault.svg` (it starts `M64 0C28.7 0 0 28.7 0 64L0 416`);
     - an XML comment above the vector naming Font Awesome Free 6.6.0 solid "vault" (U+E2C5), CC BY 4.0, Fonticons, Inc., and pointing at design/fsb/PROVENANCE.md.
   - Copy `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fa/package/LICENSE.txt` byte for byte to `design/fsb/icons/fontawesome-LICENSE.txt`.
   - Add a "## Vault icon" section to `design/fsb/PROVENANCE.md` with:
     - the source: package `@fortawesome/fontawesome-free` 6.6.0, file `svgs/solid/vault.svg`, U+E2C5;
     - the licence, CC BY 4.0 for icons, and the licence file's path;
     - the SVG's SHA-256, `cb94e16cffaa5056f3ade1a72896735713bc7c6912e70773fabb6a8a480f1188`;
     - the edits: one path copied into a VectorDrawable, fill set to white, size 18 by 16 dp, tinted by the navigation bar.
   - In README.md add a short "## Credits" section before "## Guides" with the line: Vault icon: Font Awesome Free 6.6.0 by Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free).

2. `vault/VaultLock.kt` (D-03, amendment 15; RESEARCH Q2 and lines 578 to 595). Package `com.fullselfbrowsing.phone.vault`. Later tasks rely on these public names.
   - `internal enum class LockState { Checking, NotSetUp, Locked, Unlocked }`.
   - `internal sealed interface PinResult` with:
     - `Ok`;
     - `Wrong(attemptsLeft: Int, retryAfterMs: Long)`;
     - `Wait(retryAfterMs: Long)`;
     - `BadLength`;
     - `NotSetUp`;
     - `Failed`, for a storage or derivation error, where the try is restored.
   - `internal object PinThrottle`:
     - `FREE_ATTEMPTS = 5`, `BASE_DELAY_MS = 30_000L`, `MAX_DELAY_MS = 900_000L`;
     - `delayAfter(failures)`: 0 below 5, otherwise `min(30_000 * 2^min(failures - 5, 16), 900_000)`;
     - `retryAfter(failures, lockedUntil, now)`: `max(0, min(lockedUntil - now, delayAfter(failures)))`, which bounds a clock set back;
     - `attemptsLeft(failures)`: `max(0, 5 - failures)`.
   - `internal class VaultLockStore(prefs: SharedPreferences, now: () -> Long, derive: (CharArray, ByteArray, Int) -> ByteArray, iterations: () -> Int, random: SecureRandom)`.
     - Functions: `isSet()`, `length()` (6, 8, or 0 when not set), `set(pin: CharArray): Boolean`, `verify(pin: CharArray): PinResult`, `change(current: CharArray, next: CharArray): PinResult`, `clear(): Boolean` and `waitMs(): Long`.
     - Prefs keys: `v` (1), `salt` (16 random bytes, Base64), `hash` (32 bytes, Base64), `iterations`, `length`, `failures`, `lockedUntil` (wall clock). Every write uses `commit()`.
     - A PIN is valid only when it is exactly 6 or 8 ASCII digits. `set` refuses anything else without deriving. `verify` returns `BadLength` for a PIN whose length differs from the stored one, without deriving and without counting.
     - `verify` follows FSB's countedTry:
       - while `retryAfter > 0`, return `Wait` without deriving;
       - otherwise commit `failures + 1` and `lockedUntil = now + delayAfter(failures + 1)` before deriving;
       - on a match (`MessageDigest.isEqual`), clear both;
       - on a mismatch, keep them and return `Wrong`;
       - if derive throws, restore the old values and return `Failed`.
     - `change` verifies the current PIN as a counted try and, on `Ok`, calls `set(next)`.
     - Zero every CharArray it was handed, every derived array and the salt copy, in `finally` blocks.
   - `internal class LockSession`, the picker hold (binding answer 8, modelled on NotificationAsk's opened-at window):
     - `HOLD_START_MS = 10_000L`, `HOLD_MS = 300_000L`;
     - `holdForPicker(now)` and `releaseHold()`;
     - `leave(now): Boolean`, true meaning lock. A hold set within the last HOLD_START_MS is consumed: it sets `leftAt = now` and returns false. Otherwise it clears both and returns true.
     - `cameBack(now): Boolean`, true meaning lock: when `leftAt` is set and `now < leftAt` or `now - leftAt >= HOLD_MS`. It always clears `leftAt`.
     - `screenOff(): Boolean`, amendment 15: clears the hold and `leftAt` and always returns true;
     - `pickerOpen(now)`: `leftAt` is set and `0 <= now - leftAt < HOLD_MS`.
   - `internal object VaultLock`:
     - `const val PREFS = "fsb-phone-vault-lock"`, `val LENGTHS = listOf(6, 8)`;
     - `val state: StateFlow<LockState>`, starting at `Checking`;
     - a `@Volatile` `generation: Int` that increases on every lock and forget.
     - Derivations run on one single-thread executor named `fsb-vault-lock`. Every `done` is posted to the main thread.
     - Functions:
       - `install(context)`: off the main thread and idempotent; moves `Checking` to `NotSetUp` or `Locked`;
       - `setUp(context, pin, done: (Boolean) -> Unit)`: only from `NotSetUp`; unlocks on success;
       - `unlock(context, pin, done: (PinResult) -> Unit)`;
       - `check(context, pin, done: (PinResult) -> Unit)`: a counted verify that leaves the state alone, for the export re-check;
       - `change(context, current, next, done: (PinResult) -> Unit)`;
       - `lock()`;
       - `forget(context, done: (Boolean) -> Unit)`: clears the prefs, moves to `NotSetUp` and bumps the generation;
       - `holdForPicker(now)`, ignored unless `Unlocked`, and `releaseHold()`;
       - `leave(now)`: locks and bumps the generation when the session says so;
       - `cameBack(now)`: locks when the session says so;
       - `screenOff()`: locks and bumps the generation whatever the hold;
       - `pickerOpen(now)`, `pinLength(context)`;
       - `pbkdf2(pin: CharArray, salt: ByteArray, iterations: Int): ByteArray`: `SecretKeyFactory` with `PBKDF2WithHmacSHA256`, a 256-bit output, and `PBEKeySpec.clearPassword()` in `finally`;
       - `calibrate(sampleMs: Long): Int`: time 20,000 iterations once, scale to 250 ms, clamp to 100,000..2,000,000; `sampleMs` below 1 counts as 1.
     - The screen-off receiver (amendment 15). Whenever the state becomes `Unlocked`, register a `BroadcastReceiver` for `Intent.ACTION_SCREEN_OFF` on the application context with `androidx.core.content.ContextCompat.registerReceiver(app, receiver, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)`. It calls `screenOff()`. Unregister it, inside `runCatching`, whenever the state leaves `Unlocked`, and register at most one at a time.
   - This file never names Cipher, KeyStore, SecretKeySpec, VaultKeyWrap, operationCipher or VaultStore, comments included.

3. Reset, switches, the backup keys and the entry total (binding answer 5; Pitfall 11; checker W3).
   - In `VaultIndex`:
     - add the constructor parameter `val total: Int = 0`, the number of entries in the file whatever their kind, Recycle Bin included, as FSB's `summarize` counts them (`vault-model.js:628`);
     - `build` sets it to `views.size`;
     - `toJson` writes `total`, and `fromJson` reads it as optional with a default of 0, so `VaultIndex("d", emptyList())` still equals an index read from JSON without it;
     - add `BACKUP_AT = "vault.backup.at"` and `BACKUP_CHANGES = "vault.backup.changes"` to the companion, with a dot and no dash like the others. Task 3b writes them; Task 1 only reads `BACKUP_AT`.
   - In `VaultRecovery`, add `interface WipePorts { fun deleteFile(): Boolean; fun clearState(): Boolean; fun removeLegacy(): Boolean }` and `fun reset(ports: WipePorts): Boolean`. It deletes the file first, then the state, then the legacy entries, and stops at the first false. It runs whatever the recovery step, so it is always allowed.
   - In `VaultStore`, add `fun resetVault(context: Context, done: (Boolean) -> Unit)`:
     - it runs on `executor.execute` and calls `VaultRecovery.reset(...)` with ports that:
       - delete `VaultFile.NAME` and `VaultFile.TEMP_NAME`;
       - remove `KEY`, `INDEX`, `DENIED`, `AGENT_LOGINS`, `AGENT_CARDS`, `BACKUP_AT` and `BACKUP_CHANGES` with `commit()`;
       - remove every `PhoneVault(context).entries()` id plus `LEGACY_LOST`;
     - an exception gives false, and done is posted to main;
     - it does not touch the Keystore key and never names VaultLock. The tab calls `VaultLock.forget` after a true result.
   - Make `resetPorts().clearState()` also remove the two backup keys, and update the `ResetPorts.clearState` comment.
   - Add `fun setSwitches(context: Context, switches: VaultSwitches, done: (Boolean) -> Unit)` on the same executor: `putBoolean` for `AGENT_LOGINS` and `AGENT_CARDS`, then `commit()`.

4. `shell/VaultSurface.kt` (D-02), then the service and VaultActivity (D-08).
   - `internal object VaultSurface`:
     - a private AtomicInteger, with `enter()` and `leave()`; `leave()` never goes below 0 (`updateAndGet { max(0, it - 1) }`);
     - `@Volatile internal var clock: () -> Long = { SystemClock.elapsedRealtime() }`;
     - `@Volatile internal var pickerOpen: (Long) -> Boolean = VaultLock::pickerOpen`;
     - `val visible: Boolean get() = count.get() > 0 || pickerOpen(clock())`.
   - In `PhoneAccessibilityService.kt`:
     - line 600 becomes `VaultSurface.visible && app == "com.android.systemui"`;
     - line 1182 becomes `private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultSurface.visible`;
     - replace the `shell.VaultActivity` import with `com.fullselfbrowsing.phone.shell.VaultSurface`. `VaultController` keeps its import for `AUTH_ID`.
   - `VaultActivity` keeps only the authorization mode:
     - in onCreate, right after `super.onCreate`, add `if (authorizationId == null) { finish(); return }`;
     - keep `window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)` and the waiting text, with the comment reworded for the authorization screen;
     - onStart and onStop call `VaultSurface.enter()` and `VaultSurface.leave()`;
     - `onWindowFocusChanged` and onDestroy keep the authorization calls;
     - delete the `fsb-access-load` thread, `VaultSettings`, `operate`, `moveLegacy`, `afterPromptCloses`, the helpers, `saving` if nothing else uses it, `visibleScreens`, `visible`, and the imports that become unused.

5. `shell/VaultScreenOps.kt`: the moved operations, closed-aware (checker W2).
   - `internal class VaultScreenOps(private val activity: ComponentActivity)`, with its own main-looper Handler.
   - State and lifetime:
     - `var busy` is Compose state (`mutableStateOf(false)`), true while a prompt or an op is in flight;
     - `var closed`, false at first;
     - `fun close()` sets `closed` and cancels the current CancellationSignal.
   - `fun <T : Any> operate(prompt: String, detail: String, verb: String, write: Boolean, op: (KeePassDatabase) -> OpResult<T>, done: (T?, String?) -> Unit)`:
     - its first line is `if (closed) return done(null, "The screen closed, so nothing was $verb.")`;
     - the rest is the old `operate` body with `VaultStore.operationCipher(activity, write)`, every failure sentence unchanged.
   - `fun moveLegacy(done: (String) -> Unit)`: the old body, with `this` replaced by `activity`.
     - `next(index)` returns `done("The screen closed, so nothing was moved.")` when `closed || activity.isFinishing || activity.isDestroyed`;
     - it still calls `afterPromptCloses { next(index + 1) }`.
   - `fun afterPromptCloses(next: () -> Unit)`: its check is `closed || activity.isFinishing || activity.isDestroyed || PromptGap.ready(activity.hasWindowFocus(), since)`. The `closed` test in `next` and `operate` keeps any new prompt from starting.
   - Keep `invalidated(verb)` and `stopped(failure, verb)` here, with "You can start a new vault on this screen." unchanged.

6. `shell/VaultCopy.kt`, `shell/PinBoxes.kt` and a success hue.
   - `internal object VaultCopy` holds every string the tab shows, as `const val` or small functions for counts.
     - Take FSB's text from `vault-page.js` 62 to 233 word for word. Use the "Phone wording" column of RESEARCH Q1 where FSB says browser, site or website (binding answer 4).
     - The new phone strings are:
       - intro: "Logins and cards FSB can fill for you. Encrypted on this phone, in the KeePass format.";
       - Setup helper: "Your PIN locks this tab. FSB asks for it each time you come back to the app.";
       - Setup with existing entries: "Your saved logins and cards stay. The PIN only locks this tab.";
       - Locked helper: "Unlock to view, edit or save logins and cards.";
       - Unlocked helper: "FSB asks for your PIN again after you leave the app, or press Lock.";
       - What agents see: "Over MCP", "Titles, usernames, apps; card brand, last four, name and expiry.", "Never a password, code or card number.";
       - resetBody: "FSB can't recover a forgotten PIN. Resetting deletes every login and card in this vault. Entries that will be deleted from this phone: $COUNT. If you exported a .kdbx file, you can import it afterwards.";
       - deleteVaultBody: "Delete your vault? Entries that will be deleted from this phone: $COUNT. Export a .kdbx file first if you want to keep them.";
       - switch labels: "Let the agent use saved logins" and "Let the agent use saved cards".
     - Put the WR-04 recovery strings in a nested `object Recovery` inside VaultCopy (checker B1): the panel text moved from VaultActivity unchanged, `NEW_VAULT_TITLE` "Start a new vault?", `NEW_VAULT_BODY` "The saved entries in the locked vault will be deleted from this phone. This cannot be undone.", and `NEW_VAULT_CONFIRM` "Delete and start new". Nothing else goes in `Recovery`. Do not add any export or .kdbx wording to it in this task.
     - Keep the section title "Vault" with FSB's "Beta" badge. This is the owner's call; record it in SUMMARY.
   - `@Composable internal fun PinBoxes(label: String, length: Int, value: String, onValueChange: (String) -> Unit, enabled: Boolean = true, onFull: (String) -> Unit = {})` (decision 0022; RESEARCH lines 917 to 926):
     - one `BasicTextField` with `KeyboardOptions(keyboardType = KeyboardType.NumberPassword)`, its input filtered to digits and cut with `take(length)`;
     - `decorationBox` calls `innerTextField()` exactly once, in an `alpha(0f)` box, and draws `length` boxes beside it:
       - 44 by 52 dp, radius 12, 2 dp border;
       - the border is orange when filled or focused and `outlineVariant` otherwise;
       - a filled box shows a dot in `mono` at about 24 sp;
       - alpha 0.5 when disabled;
     - `onFull` fires only on the change that fills the row;
     - semantics: `contentDescription = label`, `password()`, and "Digit N of M" for each box;
     - a press anywhere on the row focuses the field.
   - In ProductUi.kt, add `internal fun successHue(): Color` beside `warningHue()`, from `FsbTokens.success` and `FsbTokens.darkSuccess`.

7. `shell/VaultTab.kt` (D-02, D-04 states; RESEARCH Q6). `@Composable internal fun VaultTab()`:
   - `val activity = LocalActivity.current as? ComponentActivity`.
   - The secure flag: a `DisposableEffect(activity)` adds `WindowManager.LayoutParams.FLAG_SECURE` to `activity?.window` and clears it in `onDispose`. This is the only place in the tab that names the flag. Do not write its name in any comment.
   - The surface count: a second `DisposableEffect(activity)` observes `activity.lifecycle` with a `LifecycleEventObserver` and a `counted` flag. ON_START enters VaultSurface, ON_STOP leaves it, and dispose leaves it if counted. `addObserver` replays ON_START when the activity is already started.
   - The lock state: `LaunchedEffect(Unit) { withContext(Dispatchers.IO) { VaultLock.install(context) } }` and `val lock by VaultLock.state.collectAsState()`.
   - The operations, keyed on being unlocked (checker W2):
     - `val unlocked = lock == LockState.Unlocked`;
     - `val ops = remember(activity, unlocked) { VaultScreenOps(activity) }`;
     - `DisposableEffect(ops) { onDispose { ops.close() } }`.
     When the tab locks, the old instance closes, its prompt is cancelled, and no move or edit continues.
   - Status:
     - `internal data class VaultStatus(entries: List<IndexEntry>, total: Int, legacy: Int, recovery: VaultRecovery.Step, legacyLost: Boolean, switches: VaultSwitches, denied: Set<String>, backupAt: Long, pinLength: Int)`;
     - loaded by `internal fun loadVaultStatus(context): VaultStatus` through `produceState` on `Dispatchers.IO`, keyed on a `version` counter that every action bumps;
     - entries come from `VaultStore.index(context).ownerEntries()`;
     - `total` is `max(index.total, entries.size)`, which covers an index written before this task;
     - never call `.entries` on the index from a screen.
   - The status card:
     - a 32 dp orange box (radius 8) holding `ic_vault` at 16 dp, tinted white;
     - "FSB vault" and the status text;
     - a pill with no pulse: Not set up with `dangerHue()`, Locked with `warningHue()`, Unlocked with `successHue()`;
     - while `Checking`, it shows "Checking vault status...".
   - Name the parts as private composables, which Tasks 2 and 3b edit by name: `SetupState`, `LockedState`, `UnlockedState`, `ChangePinPanel`, `RecoveryPanel`, `LegacyMoveRow`, `BackupLine`, `AgentSwitches`, `EntrySection`.
     - `SetupState`:
       - chips "6 digits" and "8 digits", then the Enter PIN and Confirm PIN rows, then both helpers;
       - the existing-entries line when `total + legacy > 0`;
       - "Set Up Vault", which shows "Creating..." while busy.
       - FSB's order: a short Enter row gives allDigits; a short Confirm row gives allDigits and keeps the digits; a mismatch clears Confirm and gives pinsDiffer; success gives "Vault created".
       - Nothing is sent before the button is pressed.
       - No import entry yet; Task 3b adds it.
     - `LockedState`:
       - "Enter your PIN to unlock" and the helper;
       - a PinBoxes row of the stored length that submits on full;
       - "Unlock Vault", which shows "Unlocking..." while busy;
       - the wrongPin or wait copy, with a once-a-second countdown while waiting;
       - "Forgot PIN?".
     - Forgot PIN opens an `AlertDialog` with resetTitle, resetBody counting `total + legacy`, and resetConfirm. Confirm calls `VaultStore.resetVault(context) { ok -> if (ok) VaultLock.forget(context) { ... } }`, and ends with "Vault reset" or FSB's failed copy.
     - `UnlockedState` holds, in order:
       - the helper;
       - "Lock Vault", which shows "Vault locked";
       - "Change PIN", which opens `ChangePinPanel`: Current PIN of the stored length, the 6/8 choice, New PIN, Confirm PIN and "Change PIN", ending "PIN changed";
       - "Delete vault", hidden while `recovery == VaultRecovery.Step.OfferNewVault`. Its confirm uses deleteVaultBody with `total + legacy`, calls the same reset path, and ends "Vault deleted";
       - the What agents see card;
       - `AgentSwitches`: two switches through `VaultStore.setSwitches`;
       - `BackupLine`, read only: "No backup yet" when `backupAt == 0`, otherwise "Last backup: " plus `DateFormat.getDateInstance(DateFormat.MEDIUM)`;
       - `RecoveryPanel`, `LegacyMoveRow` and `EntrySection`.
     - `RecoveryPanel`: the moved OfferNewVault panel. Its `AlertDialog` uses `VaultCopy.Recovery.NEW_VAULT_TITLE`, `NEW_VAULT_BODY` and `NEW_VAULT_CONFIRM`, and calls `VaultStore.startNewVault(`, exactly once in the shell package.
     - `LegacyMoveRow`: the moved row and its texts, calling `ops.moveLegacy`.
     - `EntrySection`: the moved saved list, from `ownerEntries()`.
       - Each row shows the title and the detail (`detailOf`, moved from VaultActivity) and offers Delete.
       - Delete asks FSB's loginDeleteBody (with the title) or cardDeleteBody, then calls `ops.operate(..., write = true, op = VaultOps.delete(id))`, ending "Credential deleted" or "Payment method deleted".
       - Task 2 replaces this body with credential rows. There is no add form in this task; Task 2 adds FSB's.
   - Results show in one status line under the card, cleared by the next action.
   - Every PIN value lives in plain `remember { mutableStateOf("") }` and is cleared after each submit. Its CharArray copy (`toCharArray()`) is handed to VaultLock, which zeroes it. The String itself cannot be zeroed; record that in SUMMARY.
   - When `lock` leaves `Unlocked`, reset every open panel and dialog.

8. ControlPanel and ConsentActivity (checker I3).
   - `ControlPanel(scan: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0, pairingStatus: String = "")`: the `vault` parameter is gone.
   - Inside ControlPanel, declare `val openVault = { tab = "Vault" }`. Rename `Overview`'s `vault` parameter to `openVault` and pass it positionally where `vault` was. The row becomes `Secondary(OverviewCopy.SAVED_LOGINS, onClick = openVault)`.
   - The nav list becomes `listOf("Overview", "Sessions", "Rules", "Vault", "Settings")` with the drawables `listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_vault, R.drawable.ic_settings)`. Add `"Vault" -> VaultTab()` to the `when (tab)`, before the `else` branch.
   - In ConsentActivity:
     - delete `val vault = ...` and pass `ControlPanel(scan, stop, rulesRequest, pairingStatus)`;
     - `onStart` gains `VaultLock.cameBack(SystemClock.elapsedRealtime())` after `showing = true`;
     - `onStop` becomes `showing = false`, then `if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())` on its own line, then `super.onStop()`;
     - keep exactly two `showing =` lines.

9. Backup exclusions. Add `<exclude domain="sharedpref" path="fsb-phone-vault-lock.xml" />` to `backup_rules.xml` and to both the cloud-backup and device-transfer sections of `data_extraction_rules.xml`.

10. Tests (D-09). Run the suites, then the full build.
    - New `vault/VaultLockTest.kt`, using MemoryPrefs, a fake clock and a fake derive that counts calls.
      - PinThrottle: the values for 0 to 10 and 40 failures (0, ..., 30 s, 60 s, 120 s, 240 s, 480 s, 900 s, 900 s), and retryAfter bounded after the clock is set back.
      - `set` accepts only 6 or 8 digits and never derives on a refusal.
      - `verify`:
        - Ok clears the count;
        - Wrong counts down attemptsLeft, and the fifth wrong gives Wrong(0, 30_000);
        - a try during the wait is Wait, with no derive;
        - after the wait it tries again;
        - a wrong-length PIN is BadLength, not counted, with no derive;
        - the fake derive sees the incremented failures already committed (fail-safe), and a throwing derive restores them and gives Failed.
      - Salts are 16 bytes and differ between two sets, and the stored hash is not the PIN.
      - `change` with a wrong current PIN leaves the PIN alone, and `clear` works.
      - `pbkdf2` matches a javax reference computation. `calibrate` clamps: 1 ms gives 2,000,000, and 1,000 ms gives 100,000.
      - LockSession:
        - a leave with no hold locks;
        - a hold then a leave within 10 s does not lock, and pickerOpen is true;
        - coming back within 5 min does not lock;
        - a leave 11 s after the hold locks;
        - coming back after 5 min locks, and a clock gone backwards locks;
        - a hold is consumed by one leave, and releaseHold makes leave lock;
        - pickerOpen is false after HOLD_MS;
        - `screenOff` after a held leave returns true, and pickerOpen is then false (amendment 15).
      - VaultSurface never goes below 0, and is visible when the injected pickerOpen says so. Restore the defaults in `@After`.
      - `VaultRecovery.reset` calls deleteFile, clearState and removeLegacy in order, and stops at the first false.
    - New `shell/VaultTabSourceTest.kt`, reading sources through `fsb.repo.root`. It asserts:
      - ControlPanel holds the nav list, the drawable list, `"Vault" -> VaultTab(`, `val openVault = { tab = "Vault" }` and `Secondary(OverviewCopy.SAVED_LOGINS, onClick = openVault)`;
      - no `rememberSaveable`, `SelectionContainer`, `Clipboard`, `SecureOff`, `Log.`, `println`, `printStackTrace`, `AuditLog` or `LazyColumn` appears in any `shell/Vault*.kt` or `shell/PinBoxes.kt`, and none of the logging names appears in `vault/VaultLock.kt`;
      - VaultTab holds `DisposableEffect(`, `addFlags(WindowManager.LayoutParams.FLAG_SECURE)`, `clearFlags(WindowManager.LayoutParams.FLAG_SECURE)`, `VaultSurface.enter()`, `VaultSurface.leave()`, `VaultLock.state.collectAsState()`, `remember(activity, unlocked) { VaultScreenOps(activity) }` and `ops.close()`;
      - VaultActivity holds `if (authorizationId == null) { finish(); return }`, `AUTH_ID`, `VaultSurface.enter()` and `VaultSurface.leave()`, and none of `VaultSettings`, `OutlinedTextField`, `moveLegacy`, `startNewVault` or `visibleScreens`;
      - ConsentActivity's onStop holds `if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())`, and its onStart holds `VaultLock.cameBack(SystemClock.elapsedRealtime())`;
      - VaultLock.kt names none of `Cipher`, `KeyStore`, `SecretKeySpec`, `VaultKeyWrap`, `operationCipher` or `VaultStore`, and holds `MessageDigest.isEqual`, `clearPassword()`, `commit()`, `Intent.ACTION_SCREEN_OFF` and `RECEIVER_NOT_EXPORTED`;
      - none of `vault/VaultStore.kt`, `VaultSequence.kt`, `VaultFile.kt`, `VaultKeyWrap.kt` or `VaultController.kt` names `VaultLock`.
    - `ScreenCaptureTest`:
      - `theVaultIsTheOnlyScreenTheOwnerCannotCapture` asserts `listOf("VaultActivity.kt", "VaultTab.kt")` against the sorted list. It keeps the VaultActivity pin and adds the VaultTab add and clear pins.
      - The other tests are unchanged.
    - `BackupRulesTest`: add `"sharedpref" to VaultLock.PREFS + ".xml"` to `excludes`.
    - `VaultSafetyTest`:
      - Lines 469 to 479 (checker W2): read `shell/VaultScreenOps.kt` and take the `fun moveLegacy(`, `fun afterPromptCloses(` and `fun <T : Any> operate(` blocks. Assert:
        - `afterPromptCloses { next(index + 1) }`, and no `main.post { next(`;
        - the move block holds `closed || activity.isFinishing || activity.isDestroyed` and `return done("The screen closed, so nothing was moved.")`;
        - the wait block holds `closed || activity.isFinishing || activity.isDestroyed` and `PromptGap.ready(activity.hasWindowFocus(), since)`;
        - the operate block starts with `if (closed) return done(`.
      - New, for D-09 and checker W10: the service source holds `VaultSurface.visible && app == "com.android.systemui"` (the systemui touch exemption near line 600) and `private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultSurface.visible`; the `deviceUiVisible()` body holds `vaultSurfaceProtected()`; and the `client.privateSurfaceVisible = {` block holds `deviceUiVisible()`.
      - New, at runtime, modelled on `privateSurfaceBlocksReadWriteAndVaultRoutesUntilItCloses`:
        - a BridgeClient with `privateSurfaceVisible = { VaultSurface.visible }` answers `confirmation_pending` to `mcp:get-page-snapshot`, `mcp:capture-screenshot`, `mcp:execute-action` and `mcp:list-credentials` after `VaultSurface.enter()`, and answers ping;
        - after `VaultSurface.leave()`, it no longer refuses;
        - with an injected `pickerOpen = { true }`, it refuses again.
        Restore VaultSurface in `@After`.
    - `VaultIndexTest`:
      - lines 81 to 84: read `shell/VaultTab.kt`; assert at least one `VaultStore.index(context).ownerEntries()`, and no `VaultStore\.index\([^)]*\)\.entries` in any `shell/Vault*.kt`;
      - add: `total` round-trips, counts every view (bin and unclassified ones included), and defaults to 0 for JSON without it.
    - `VaultRecoveryTest`, `theWordsPointToANewVaultAndNeverToAnExport` (binding answers 6 and 9; checker B1):
      - ResultWords stay strict: no "export", ".kdbx" or "restore".
      - The recovery text is the `object Recovery {` block of VaultCopy.kt plus the `private fun RecoveryPanel(` block of VaultTab.kt. Remove every occurrence of the allowed phrase "then import a .kdbx file you exported earlier". What is left holds no "export", "Export", ".kdbx" or "restore".
      - Across all of VaultCopy.kt and VaultTab.kt, nothing matches `(?i)export (it |your vault |the vault )?now`.
      - The RecoveryPanel's `AlertDialog(`, up to `dismissButton`, holds `VaultCopy.Recovery.NEW_VAULT_BODY` and `VaultStore.startNewVault(`.
      - `VaultCopy.Recovery.NEW_VAULT_BODY` holds "will be deleted".
      - There is exactly one `VaultStore.startNewVault(` across every `shell/*.kt`.
      - Add a pin that `fun resetVault(` uses `executor.execute` and `VaultRecovery.reset(`.
    - `VaultSequenceTest` line 558: the list becomes `vault/VaultController.kt`, `shell/VaultActivity.kt`, `shell/VaultTab.kt`, `shell/VaultScreenOps.kt`, `shell/PinBoxes.kt`, `shell/VaultCopy.kt`.
    - `RulesLoadTest` lines 29 to 31: VaultActivity holds no `AppAccess.install(`. The method name may change to say that the vault screen no longer loads the store.
    - `ShellScreenTest` line 92: `"ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)"`. Keep the `"Phone vault"` absence checks.

11. Docs.
    - README: update the Vault bullet (line 267). The vault is now the Vault tab, locked by a 6 or 8 digit PIN that never protects a key, and every secret still needs a biometric.
    - `android/DEVICE-GAP.md`: add a dated section, "On 2026-12-16, quick task 261216-cvu gave the vault its own tab ...", with a "Not checked" sentence and these numbered checks:
      1. the tab and its dialogs are black in a screenshot and a screen recording, and the other tabs are not;
      2. leaving the app locks the tab;
      3. turning the screen off locks the tab, including while a vault file picker is open;
      4. the biometric prompt does not stop ConsentActivity, so the tab stays unlocked through a prompt (RESEARCH A7);
      5. locking while a prompt or a legacy move is in progress cancels it, and no new prompt appears;
      6. the icon's size and tint beside the other four;
      7. TalkBack reads the digit boxes as one field, with "Digit N of M";
      8. Forgot PIN and Delete vault leave a Not set up tab with no entries and no legacy row;
      9. moving legacy entries still works from the tab;
      10. after a new fingerprint enrollment, the recovery panel and Start a new vault work from the tab.

12. Commit in two or three commits, for example `feat(quick-261216-cvu): add the vault pin lock and the picker hold` then `feat(quick-261216-cvu): give the vault its own tab with the fsb icon`. No trailer.
    - Create `.planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md` with a title and a `## Task 1` section, and do not commit it.
    - The section includes:
      - commits, files, and test counts (suites, tests, failures);
      - deviations;
      - the VaultLock, LockSession, VaultSurface, VaultScreenOps, VaultCopy, PinBoxes and VaultTab composable names as committed;
      - the PBKDF2 calibration measured on the build machine;
      - that the add form is gone until Task 2;
      - the new phone copy strings;
      - that PINs pass through Strings in Compose state;
      - that dark mode, font size, language and split-screen changes still recreate the screen and drop half-typed input (amendment 13, accepted);
      - the owner questions: the Beta badge is kept, and the agent is refused while a vault picker is open.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.VaultLockTest' --tests 'com.fullselfbrowsing.phone.shell.VaultTabSourceTest' --tests 'com.fullselfbrowsing.phone.shell.ScreenCaptureTest' --tests 'com.fullselfbrowsing.phone.BackupRulesTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSafetyTest' --tests 'com.fullselfbrowsing.phone.vault.VaultIndexTest' --tests 'com.fullselfbrowsing.phone.vault.VaultRecoveryTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSequenceTest' --tests 'com.fullselfbrowsing.phone.shell.RulesLoadTest' --tests 'com.fullselfbrowsing.phone.shell.ShellScreenTest' --tests 'com.fullselfbrowsing.phone.shell.BrandFoldParityTest' && ./gradlew :app:testDebugUnitTest :app:assembleDebug && cd /private/tmp/fsb-261216-cvu && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && grep -q 'M64 0C28.7 0 0 28.7 0 64L0 416' android/app/src/main/res/drawable/ic_vault.xml && grep -q 'android:viewportWidth="576"' android/app/src/main/res/drawable/ic_vault.xml && cmp -s design/fsb/icons/fontawesome-LICENSE.txt /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fa/package/LICENSE.txt && grep -q 'cb94e16cffaa5056f3ade1a72896735713bc7c6912e70773fabb6a8a480f1188' design/fsb/PROVENANCE.md && grep -q 'Font Awesome Free 6.6.0 by Fonticons' README.md && grep -q 'listOf("Overview", "Sessions", "Rules", "Vault", "Settings")' android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt && grep -q 'val openVault = { tab = "Vault" }' android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt && grep -q 'if (authorizationId == null) { finish(); return }' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt && test "$(grep -rl 'LayoutParams.FLAG_SECURE' android/app/src/main/java | xargs -n1 basename | sort | tr '\n' ' ')" = "VaultActivity.kt VaultTab.kt " && ! grep -rq 'visibleScreens' android/app/src/main/java && grep -q 'vault.busy || VaultSurface.visible' android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt && grep -q 'VaultSurface.visible && app == "com.android.systemui"' android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt && grep -q 'Intent.ACTION_SCREEN_OFF' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && grep -q 'object Recovery' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt && grep -q 'if (closed) return done(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt && test "$(grep -c 'fsb-phone-vault-lock.xml' android/app/src/main/res/xml/data_extraction_rules.xml)" = 2 && grep -q 'fsb-phone-vault-lock.xml' android/app/src/main/res/xml/backup_rules.xml && ! grep -nE 'Cipher|KeyStore|SecretKeySpec|VaultKeyWrap|operationCipher|VaultStore' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && ! grep -n 'rememberSaveable' android/app/src/main/java/com/fullselfbrowsing/phone/shell/Vault*.kt android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt && grep -q '261216-cvu' android/DEVICE-GAP.md && grep -q '^## Task 1' .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md && ! git ls-files --error-unmatch .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md >/dev/null 2>&1 && git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt && test "$(git diff 27f507e -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 27f507e -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 27f507e -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 27f507e..HEAD --format=%B | grep -qiE '^[a-z-]+-by: ' && ! git log --no-merges 27f507e..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-(cvu|fhw)\): '</automated>
  </verify>
  <done>
- **Tabs and icon:** the control panel has five tabs, with Vault fourth under the Font Awesome vault glyph, whose provenance, licence and credit are recorded. The Overview row switches to the tab, and VaultActivity finishes without AUTH_ID.
- **The tab:** it adds FLAG_SECURE while shown and clears it on dispose, and counts itself in VaultSurface. It offers:
  - FSB's Setup, Locked and Unlocked states, Change PIN, Lock, Forgot PIN, and Delete vault (counting total plus legacy);
  - the switches, the backup line and the recovery panel (strings in VaultCopy.Recovery);
  - the migration row, and the entry list with Delete.
- **The lock:** VaultLock stores a PBKDF2 verifier under FSB's throttle and unlocks in memory only. It locks when ConsentActivity stops (except across one picker hold) and on any screen-off. Screen operations close when it locks.
- **Tests:** all seven retargeted tests pass, along with the new VaultLockTest and VaultTabSourceTest, the VaultSafetyTest surface pins, the full Android suite and the debug build. The tsc check and every gate pass.
- **Summary:** SUMMARY.md has its Task 1 section, uncommitted.
  </done>
</task>

<task type="auto">
  <name>Task 2: Forms, credential rows, Edit, Show and groups</name>
  <files>
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultGroups.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/AppIcons.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEditTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEntryRulesTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultGroupsTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultIndexTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesLoadTest.kt,
    README.md,
    android/DEVICE-GAP.md
  </files>
  <action>
Implements D-04 (credential rows, Logins and Cards with counts and search, Add login, Add card, chips, Show, Edit, Delete, Groups agents can use), D-05, binding answer 7 (the bin is never listed), and amendment 12 (FSB's form rules from FSB's source).

Relies on Task 1. Confirm each name with grep before use:
- `class VaultScreenOps(activity: ComponentActivity)`, with:
  - `var busy` (Compose state);
  - `fun <T : Any> operate(prompt: String, detail: String, verb: String, write: Boolean, op: (KeePassDatabase) -> OpResult<T>, done: (T?, String?) -> Unit)`;
  - `fun afterPromptCloses(next: () -> Unit)`;
- `VaultLock.state: StateFlow<LockState>` and `VaultLock.generation: Int`;
- `object VaultCopy`;
- `successHue()`;
- in VaultTab.kt: `ops = remember(activity, unlocked) { VaultScreenOps(activity) }`, the private composables `UnlockedState` and `EntrySection`, the `VaultStatus` data class (entries, total, legacy, recovery, legacyLost, switches, denied, backupAt, pinLength), and `loadVaultStatus(context)`;
- `VaultIndex(digest, entries, total = 0)`;
- `VaultStore.setSwitches(context, switches, done)`.

Read first:
- CONTEXT.md D-04 and D-05, and amendment 12.
- FSB at 83b9b3ba (hard_rules form):
  - `vault-page.js` 62 to 233 (COPY), 1837 to 1912 (`saveLoginModal`), 1918 to 1962 (`CARD_TEXT_FIELDS`, `isCardNumber`, `isFutureExpiry`), 2033 to 2100 (`saveCardModal`) and 2120 to 2181 (`groupPicker`);
  - `kdbx-engine.js` 1039 (`pushHistory`);
  - `vault-model.js` 628 (`summarize`).
- RESEARCH.md lines 388 to 500, 512 to 517, 830 to 858 (Q5), 927, 1026 to 1039 and 1048 to 1062.
- Current files: `vault/VaultIndex.kt`, `vault/VaultSequence.kt` (the index builds and the stale rule), `vault/VaultModel.kt` lines 20 to 100 and 456 to 780, `vault/VaultStore.kt` lines 30 to 70 and 220 to 294, `shell/VaultTab.kt`, `shell/VaultScreenOps.kt`, `shell/VaultCopy.kt`, and `shell/ControlPanel.kt` around `loadIcons`, `APP_ROWS` and `AppIcon`.
- kotpass: `database/modifiers/Entry.kt` and `Group.kt`, `models/Meta.kt`, `models/Entry.kt`.

1. Index groups and modification time (Pitfall 10; `v` stays 1).
   - Add `internal data class IndexGroup(val id: String, val name: String, val parentId: String?, val depth: Int, val binned: Boolean, val save: Boolean, val entries: Int)`, where `entries` counts the entries directly in that group, for FSB's "Entries: $COUNT$".
   - Add the constructor parameter `val groups: List<IndexGroup> = emptyList()` to VaultIndex, after `total`.
   - Add `val modified: Long = 0L` (epoch ms of the entry's last modification) to IndexEntry, and the matching field to EntryView, filled in `viewsOf` from `entry.times`.
   - `toJson` writes `groups` (objects with `id`, `name`, `parent`, `depth`, `bin`, `save`, `entries`) and each entry's `modified`. `fromJson` reads both as optional.
   - `fun build(views: List<EntryView>, digest: String, groups: List<IndexGroup> = emptyList())`.
   - `fun groupsOf(db: KeePassDatabase): List<IndexGroup>`:
     - walks depth first from the root, at depth 0, with ids from `VaultModel.hexId`;
     - marks `binned` on `meta.recycleBinUuid` and everything under it;
     - marks `save` on `VaultModel.findSaveGroup(db)`;
     - group names are not secrets; the index already holds group paths.
   - In VaultSequence, pass `VaultIndex.groupsOf(...)` of the same database to both builds. With a file, the stale rule becomes `stored.digest != digest || stored.groups.isEmpty()`, since every built index has at least the root. Without a file it is unchanged.

2. `vault/VaultGroups.kt` (checker W6; FSB `groupPicker`, `vault-page.js` 2120 to 2181).
   - `internal object GroupTicks`, with pure functions over a list of `IndexGroup` (root first) and `on: Map<String, Boolean>` (a missing id means on):
     - `reachable(groups, on, id)`: every group above `id`, the root excepted, is on;
     - `disabled(groups, on, id)`: `!reachable`;
     - `allowed(groups, on, id)`: for the root, its own tick; otherwise its tick and `reachable`;
     - `deniedFrom(groups, on): Set<String>`: the unticked ids.
   - The root exception: unticking the root never disables its descendants. The root's row covers only the entries directly in the root, as `VaultModel.inDeniedGroup` already treats a denied root. Say so in a comment.

3. `vault/VaultEdit.kt` (RESEARCH Q5).
   - `internal data class EntryDraft(...)`:
     - holds every non-secret field the forms need: kind, apps, title, username, notes, groupId, nickname, holder, expiryMonth, expiryYear, the billing fields, last4 and modified;
     - never holds a password, number, security code or card PIN;
     - its `toString()` names fields only.
   - `internal enum class EditResult { Updated, Gone, Conflict }`.
   - `internal object VaultEdits`, pure functions over a KeePassDatabase:
     - `draftOf(db, id): EntryDraft?`;
     - `edit(db, id, login: LoginInput?, card: CardInput?, groupId: String?, expectedModified: Long?): Pair<EditResult, KeePassDatabase?>`;
     - `secretOf(db, id): String?`: a login's Password text, or `VaultModel.cardNumber(view)` for a card.
   - `edit`, step by step:
     1. Find the entry and its parent group. A missing or binned entry is Gone.
     2. A non-null `expectedModified` that differs from the entry's current modification time is Conflict.
     3. Push the previous copy, with its own history emptied, onto the history, trimmed to `meta.historyMaxItems` as `pushHistory` does (-1 keeps all).
     4. Apply `VaultModel.writeLogin` or `writeCard`.
     5. Replace the entry in place with `modifyGroup(parent) { copy(entries = entries.map { ... }) }`. Add a comment that the group's own modification time moves too, which is harmless for KeePassXC merges.
     6. When `groupId` names a different existing, unbinned group, `moveEntry` to it. A missing or binned target group is Conflict.
     Never use `modifyEntry` or `removeGroup`.
   - In `VaultOps` (VaultStore.kt), add:
     - `draft(id)`, read only, returning `OpResult(draft)` with `changed = null`;
     - `edit(id, login, card, groupId, expectedModified)`, returning `OpResult(result, changed = db or null)`;
     - `reveal(id)`, read only;
     - an optional `groupId: String? = null` on `addLogin` and `addCard`, passed to `createLogin` and `createCard` as a UUID.

4. Form rules, ported from FSB's source (amendment 12; checker B2).
   - Replace `VaultEntryRules.login` and `card` with:
     - `loginForm(app, title, username, password, notes, label, draft: EntryDraft?)`;
     - `cardForm(app, nickname, holder, number, month, year, cvv, billingName, addressLine1, addressLine2, city, stateRegion, postalCode, country, draft: EntryDraft?, today: YearMonth)`.
     Each returns `internal sealed interface FormCheck<out T> { data class Ok<T>(val value: T); data class Refused(val message: String) }`.
   - Keep `appAllowed`, `MAX_PASSWORD_LENGTH` and the private `writes` check, which maps to FSB's notSaved copy.
   - Login, from `saveLoginModal` (`vault-page.js` 1837 to 1912):
     - App, the phone difference of amendment 12: a new login whose app is blank or not allowed gives "Choose an app". An edit keeps the draft's apps, since the picker cannot clear one; an app picked on edit is added to them (`withApp` appends), so one entry can be offered in several apps. An imported login with no app can be saved without one, and keeps its "No app" chip.
     - Content: a new login with a blank password and a blank trimmed username gives FSB's enterSomething, "Enter a password or another field". One-time codes and more fields are deferred. A username alone is enough, as in FSB.
     - Whitespace: the username is trimmed and the password is not.
     - New login: the password is set only if non-empty, the title only if non-blank, otherwise the app label as before, and the notes only if non-empty.
     - Edit: the title, username and notes are sent only when they differ from the draft (so "" clears them). A blank password maps to null, which keeps it.
     - The writer's limits (512-character password, 320-character username, no control characters) give notSaved.
   - Card, from `saveCardModal` (`vault-page.js` 2033 to 2100), with `isFutureExpiry` (1953) and `isCardNumber` (1935; `VaultModel.isCardNumber` is the phone's):
     - App: the same phone rule as logins, since `agentEntries` needs an app for cards too. Record this extension of amendment 12 in SUMMARY.
     - `needsHolder = draft == null || draft.holder.isNotEmpty()`.
     - `needsExpiry = draft == null || draft had a month or year || a month or year is typed`.
     - `expiryChanged = draft == null || month != draft.expiryMonth || year != draft.expiryYear`.
     - Checks, in order:
       1. cardRequired when `(draft == null && number blank) || (needsHolder && holder blank) || (needsExpiry && (month blank || year blank))`;
       2. badCardNumber when the number is non-blank and fails `isCardNumber`;
       3. badExpiry only when `expiryChanged && needsExpiry && !isFutureExpiry(month, year, today)`. A year of 2 or 4 digits is read as FSB does. An expired card's billing can still be edited;
       4. badCvv when the code is non-blank and fails `^\d{3,4}$`.
     - New card: number, month, year, the code if non-blank, and each text field (`CARD_TEXT_FIELDS`: nickname, cardholderName, billingName, addressLine1, addressLine2, city, stateRegion, postalCode, country) only if non-blank.
     - Edit:
       - each text field is sent only when it differs from the draft, so a billing field the owner blanks is sent as "" and cleared;
       - the expiry is sent only when `expiryChanged && needsExpiry`;
       - the number and the code are sent only when non-blank, and are otherwise null (kept), never "".

5. `VaultStore.setDenied(context, ids: Set<String>, done: (Boolean) -> Unit)`:
   - runs on `executor.execute`;
   - keeps only ids matching the private GROUP_ID regex;
   - refuses more than MAX_DENIED; the UI shows FSB's tooManyGroupsOff;
   - writes a JSON array under `VaultIndex.DENIED` with `commit()`;
   - posts done to main.

Checkpoint (plan-check round 2, W-N3): once steps 1 to 5 compile and their tests pass, commit them (`feat(quick-261216-cvu): ...`). Commit again after step 9. Then, if the executor's context resets, the next run starts from the last commit and SUMMARY's notes.

6. `shell/AppIcons.kt`.
   - Move `loadIcons`, `APP_ROWS` and `AppIcon` out of ControlPanel.kt as top-level `internal` declarations, unchanged otherwise:
     - `internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)`;
     - `internal const val APP_ROWS = 30`;
     - `@Composable internal fun AppIcon(icon: ImageBitmap?)`.
     ControlPanel uses them.
   - Add `@Composable internal fun EntryIcon(icon: ImageBitmap?, letter: String)`: the app icon, or a 40 dp letter tile at radius 12 on an orange 12 percent wash, with the first letter in orange.

7. `shell/VaultForms.kt`.
   - `@Composable internal fun LoginForm(draft: EntryDraft?, groups: List<IndexGroup>, onSave: (FormCheck.Ok<LoginInput>, String?) -> Unit, onCancel: () -> Unit)`, and `CardForm(...)` in the same shape. Both render inline in the tab.
   - Login fields: App, "Title (optional)", "Username / Email", and "Password", with an eye toggle ("Show password" / "Hide password"), `PasswordVisualTransformation` while hidden, and the helper "Leave blank to keep the saved password" on edit. Then Group, "Notes (optional)", and Cancel / Save.
   - Card fields:
     - App; "Nickname (optional)" with its help; "Cardholder Name";
     - "Card Number": a brand badge from `VaultModel.detectBrand` ("Unknown" until detected), masked with an eye toggle, numberKept on edit;
     - "Expiry Month" (a DropdownMenu of 01 to 12) and "Expiry Year";
     - "Security code (optional)": masked, cvvKept on edit;
     - "Billing Name", "Billing Address Line 1", "Billing Address Line 2 (optional)", "City", "State / Region", "Postal Code", "Country";
     - Group; FSB's encrypted-storage note; Cancel / "Save Card".
   - Load the store with `produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }`.
   - The app picker is an `AlertDialog` that lists `AppCatalog().query(pm)` filtered by `VaultEntryRules.appAllowed`. It has a search box, icons through `loadIcons`, and the first 30 rows plus "Show more". It has no "none" choice.
   - The group select is a DropdownMenu over unbinned groups. The root reads FSB's topLevel "Not in a group", unnamed groups read "Unnamed group", and the save group is the default for a new entry.
   - Every field is plain `remember` state, set to "" on dispose and after save.
   - Save runs the form rules. On Ok, it calls `ops.operate(..., write = true, op = VaultOps.addLogin(input, groupId))`, or the card or edit op. It ends with loginSaved, loginUpdated, cardSaved or cardUpdated, or with FSB's conflict or gone copy.

8. `shell/VaultCards.kt` (checker W4).
   - `@Composable internal fun EntryList(...)`:
     - chips "Logins" and "Cards", with counts from `ownerEntries()`;
     - a search box, "Search titles, usernames and apps", over the title, username and app labels;
     - "Add login" and "Add card";
     - FSB's three empty states, in phone wording;
     - the first 30 matches plus "Show more".
   - Every row, login or card, has:
     - an `EntryIcon`: the first app's icon through `loadIcons`, or a letter tile;
     - a group chip, with none at the root;
     - "Hidden from agents" (warning hue) when `entry.hidden` or `VaultModel.inDeniedGroup(entry.groupIds, denied)`;
     - "No app" (warning hue) when `entry.apps.isEmpty()`.
   - A login row adds the title, the username or "No username", and the actions "Show password", "Edit" and "Delete".
   - A card row adds:
     - the brand pill (`VaultModel.BRAND_LABELS`, otherwise "Unknown");
     - the title, or "Card";
     - "•••• " + last4 + " · Exp " + expiry (the index already holds MM/YYYY);
     - the holder;
     - the actions "Show card number", "Edit" and "Delete".
   - Show:
     - one at a time: `var shown by remember { mutableStateOf<Pair<String, String>?>(null) }`, the id and the value;
     - `LaunchedEffect(shown) { if (shown != null) { delay(10_000); shown = null } }`;
     - cleared on dispose, when `VaultLock.state` leaves Unlocked, and when `VaultLock.generation` changes;
     - the value is plain `Text` in `mono`;
     - every Show is disabled while `ops.busy`, and two operations in a row are separated with `ops.afterPromptCloses`.
   - Edit: `ops.operate(..., write = false, op = VaultOps.draft(id))`, then, after `afterPromptCloses`, open the form with the draft. Save goes through `VaultOps.edit(..., expectedModified = draft.modified)`. That is two prompts; record it in SUMMARY.
   - Delete: FSB's confirms, then `VaultOps.delete(id)`.
   - `@Composable internal fun GroupsScreen(groups: List<IndexGroup>, denied: Set<String>, onDone: () -> Unit)`:
     - FSB's title and its help "Agents list and fill only the logins and cards in the groups you tick. You can change this later on this page.";
     - a tree indented by depth, with binned groups hidden and the root shown as topLevel;
     - each row shows its `entries` count, with "Entries: N" as its content description;
     - ticks and disabled states come from `GroupTicks`, so unticking the root disables nothing below it;
     - Save calls `VaultStore.setDenied(GroupTicks.deniedFrom(...))` and ends "Groups saved";
     - when `groups` is empty but entries exist (an index from before this task), it shows one "Load groups" button. That runs a read-only op (`{ OpResult(Unit) }`, one biometric), which rebuilds the index through the stale rule.

9. VaultTab wiring.
   - `EntrySection` now shows `EntryList`, the form or the groups screen, through a plain `remember` mode (List, AddLogin, AddCard, Edit, Groups).
   - `UnlockedState` gains "Groups agents can use".
   - `VaultStatus` gains `groups`, from the same index read.
   - Every finished op bumps the status version.
   - Add the new copy to VaultCopy, outside `object Recovery`.

10. Tests.
    - New `vault/VaultEditTest.kt`, on databases from `VaultFile.create` with `VaultModel.createLogin` and `createCard` in two groups:
      - an edit keeps the entry's position and sets its modification time;
      - history gains the previous copy with its history empty, trimmed to `historyMaxItems` (set through `modifyMeta`), and -1 keeps all;
      - a group change moves the entry and sets `locationChanged`;
      - Conflict for a stale `expectedModified` and for a missing target group; Gone for an unknown or binned id;
      - a null password keeps it, and a null code keeps it;
      - `draft` and `reveal` return `changed = null` and leave the database equal;
      - `EntryDraft.toString()` holds no field value;
      - an edited database encodes and reopens with the same ids.
    - New `vault/VaultEntryRulesTest.kt`: move `theSettingsScreenKeepsTheEarlierVaultsRules` out of VaultSequenceTest and rewrite it for `loginForm` and `cardForm`. Pin each FSB rule above, its message and its order. That includes:
      - a username alone is enough for a new login, and a blank password with a blank username gives enterSomething;
      - a new login or card without an app gives "Choose an app", and an edit of an entry with no app passes without one;
      - a card edit with no holder in the draft passes with a blank holder, and with a holder in the draft is refused;
      - an expired card whose expiry is unchanged passes an edit of its billing, and an expiry typed on a card that had none must be in the future;
      - a blanked billing field is "" on edit and absent on a new card;
      - a blank number or code on edit is null;
      - the writer's limits give notSaved.
    - New `vault/VaultGroupsTest.kt`:
      - GroupTicks: unticking a group disables its descendants, while unticking the root disables nothing and `allowed(root)` follows only its own tick;
      - `deniedFrom` returns the unticked ids;
      - with the root denied, `VaultModel.inDeniedGroup` denies an entry directly in the root and not one in a subgroup.
    - `VaultIndexTest`:
      - a round trip with groups (with `entries` counts) and `modified`, and an old JSON without them reads with empty defaults; the line-166 equality still holds;
      - `groupsOf` marks the bin and its descendants, the save group, depth, parent and per-group counts;
      - VaultTab still uses `VaultStore.index(context).ownerEntries()`, and no `.entries`.
    - `VaultSequenceTest`:
      - a file-backed stored index with a matching digest and no groups is rebuilt and committed;
      - update `aMatchingIndexIsNotCommittedAgain` so its stored index is built with `groupsOf`;
      - add `shell/VaultForms.kt`, `shell/VaultCards.kt` and `shell/AppIcons.kt` to the line-558 list.
    - `VaultTabSourceTest`:
      - VaultCards.kt holds `delay(10_000)`, `mutableStateOf<Pair<String, String>?>(null)`, `EntryIcon(` (used for cards as well as logins) and `GroupTicks.`;
      - ControlPanel no longer declares `loadIcons` or `AppIcon`, and AppIcons.kt declares both;
      - `setDenied` uses `executor.execute` and `MAX_DENIED`.
    - `RulesLoadTest`: VaultForms.kt holds the line `produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }`.

11. Docs.
    - README: extend the Vault bullet with the forms, groups, Show for 10 s and Edit.
    - DEVICE-GAP: append numbered checks to the 261216-cvu section:
      - add a login and a card with every field, and an agent lists them with metadata only;
      - Show clears after 10 s and on leaving the tab;
      - Edit asks twice and keeps the entry's place;
      - the app picker and its icons, on login and card rows;
      - Groups agents can use hides an unticked group's entries from `list_credentials`, and unticking the top level hides only entries in no group;
      - the dropdowns are black in a screenshot.

12. Commit in one or two commits, for example `feat(quick-261216-cvu): add fsb's login and card forms, rows, show, edit and groups to the vault tab`. No trailer.
    - Append a `## Task 2` section to SUMMARY.md and leave it uncommitted.
    - The section includes commits, files, test counts and deviations.
    - It lists the committed names: `IndexGroup`, `EntryDraft`, `EditResult`, `VaultEdits`, `VaultOps.draft/edit/reveal`, `FormCheck`, `loginForm`, `cardForm`, `GroupTicks`, `setDenied`, the `loadIcons` signature, `EntryIcon`, `EntryList`, `GroupsScreen`, `LoginForm` and `CardForm`.
    - It records these owner questions:
      - Edit takes two biometrics;
      - a new card also needs an app, extending amendment 12's login rule;
      - "Hidden from agents" also marks entries in a group agents cannot use;
      - each Show costs one prompt;
      - the Load groups step for an index from before this task.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.VaultEditTest' --tests 'com.fullselfbrowsing.phone.vault.VaultEntryRulesTest' --tests 'com.fullselfbrowsing.phone.vault.VaultGroupsTest' --tests 'com.fullselfbrowsing.phone.vault.VaultIndexTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSequenceTest' --tests 'com.fullselfbrowsing.phone.shell.VaultTabSourceTest' --tests 'com.fullselfbrowsing.phone.shell.RulesLoadTest' && ./gradlew :app:testDebugUnitTest :app:assembleDebug && cd /private/tmp/fsb-261216-cvu && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && grep -q 'VaultIndex.groupsOf(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt && grep -q 'object GroupTicks' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultGroups.kt && grep -q 'Enter a password or another field' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt && grep -q 'delay(10_000)' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt && grep -q 'fun CardForm(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt && grep -q 'internal suspend fun loadIcons(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/AppIcons.kt && ! grep -q 'fun loadIcons(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt && ! grep -nE 'modifyEntry\(|removeGroup\(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt && ! grep -nE 'rememberSaveable|SelectionContainer|LazyColumn|Clipboard|SecureOff' android/app/src/main/java/com/fullselfbrowsing/phone/shell/Vault*.kt android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt && test "$(grep -rl 'LayoutParams.FLAG_SECURE' android/app/src/main/java | xargs -n1 basename | sort | tr '\n' ' ')" = "VaultActivity.kt VaultTab.kt " && grep -q '^## Task 2' .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md && ! git ls-files --error-unmatch .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md >/dev/null 2>&1 && git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt && test "$(git diff 27f507e -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 27f507e -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 27f507e -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 27f507e..HEAD --format=%B | grep -qiE '^[a-z-]+-by: ' && ! git log --no-merges 27f507e..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-(cvu|fhw)\): '</automated>
  </verify>
  <done>
- **Lists:** the Unlocked tab lists logins and cards in credential rows with the app icon or a letter tile, group, hidden and no-app chips, counts and search.
- **Actions:** Show displays a secret for 10 s after one biometric. Edit reads then saves in place, keeping history and moving the entry when the group changes. Delete asks FSB's confirm.
- **Forms:** the login and card forms carry every field in FSB's order and enforce FSB's own saveLoginModal and saveCardModal rules, plus the phone's app rule. They include an app picker and a group select.
- **Groups:** Groups agents can use applies FSB's root exception and writes the denied set. The bin is never listed.
- **Index:** it carries groups with counts and modification times while staying at v1, and is rebuilt once when it lacks them.
- **Tests:** VaultEditTest, VaultEntryRulesTest, VaultGroupsTest and the extended index, sequence and source tests pass, along with the full Android suite and the debug build. The tsc check and every gate pass.
- **Summary:** SUMMARY.md has its Task 2 section, uncommitted.
  </done>
</task>

<task type="auto">
  <name>Task 2b: Six-digit PIN only, and optional fingerprint unlock of the tab (amendments 17 and 18)</name>
  <files>
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultTabKey.kt (new)
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultBiometric.kt
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultRecovery.kt
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt (only if the reset path lives there)
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultLockTest.kt
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultTabKeyTest.kt (new)
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
    README.md, android/DEVICE-GAP.md
  </files>
  <action>
Read first:
- `<hard_rules>` and `<context>` above.
- CONTEXT.md amendments 17 and 18. They are binding and override every "6 or 8" in this plan.
- The uncommitted SUMMARY.md: the "Public names as committed" sections of Task 1 and Task 2, and both "For Task ..." notes.
- Current files:
  - `vault/VaultLock.kt` (the whole file);
  - `vault/VaultBiometric.kt`;
  - `vault/VaultKeyWrap.kt` lines 20 to 110, as the pattern for a Keystore key;
  - `vault/VaultRecovery.kt`;
  - `shell/VaultTab.kt` (SetupState, LockedState, UnlockedState, and the forget, reset and delete paths);
  - `shell/VaultCopy.kt`;
  - `shell/PinBoxes.kt`;
  - `shell/VaultScreenOps.kt`, for how prompts are started from the tab and how `PromptGap` is used.

1. Six digits only (amendment 17).
   - `VaultLock`: replace `LENGTHS = listOf(6, 8)` with `const val LENGTH = 6`.
   - `set`, `setUp` and `change` refuse any other length as `BadLength`, before any derivation and without counting it.
   - `verify` keeps refusing a length other than the stored one. A stored length other than 6 cannot exist in a shipped build, so no migration is needed.
   - SetupState loses the length choice: `CHOOSE_LENGTH`, `SIX_DIGITS` and `EIGHT_DIGITS` go, along with their UI. Every PinBoxes call passes `VaultLock.LENGTH`.
   - Any copy that says "6 or 8" now says "6 digits".
   - PinBoxes keeps its shrink-to-fit only as a guard. Six boxes at 44 x 52 dp fit a 360 dp phone.

2. `vault/VaultTabKey.kt` (new; amendment 18, "The proof"):
   - It is `internal object VaultTabKey` with:
     - `ALIAS = "fsb.phone.vault.tab"`;
     - `fun available(context): Boolean`, which is `BiometricManager.canAuthenticate(BIOMETRIC_STRONG) == BIOMETRIC_SUCCESS`;
     - `fun create()`;
     - `fun delete()`;
     - `fun cipher(): Cipher?`, an ENCRYPT_MODE AES/GCM cipher initialised on the key. On `KeyPermanentlyInvalidatedException` it returns null, and so it does when the key is missing;
     - `fun invalidated(): Boolean`;
     - `fun proved(cipher: Cipher): Boolean`, which runs `doFinal` on a fixed 16-byte token and returns true on success.
   - The key spec:
     - AES, 256 bits, PURPOSE_ENCRYPT, GCM, no padding;
     - `setUserAuthenticationRequired(true)` and `setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)`;
     - `setInvalidatedByBiometricEnrollment(true)`.
   - The key protects nothing, and no output is stored.
   - Follow VaultKeyWrap's keystore handling. Keep every keystore call off the main thread where VaultKeyWrap does.

3. VaultLock (amendment 18):
   - Add a prefs key `BIOMETRIC = "biometric"` (Boolean, default false) in `PREFS`.
   - Add `fun biometricOn(context): Boolean`, which reads prefs off main as the other reads do.
   - Add `fun setBiometric(context, on: Boolean, done)`.
   - Add `fun unlockByBiometric(startedGeneration: Int)`. It unlocks exactly as an Ok PIN does, and clears FAILURES and LOCKED_UNTIL, but only when `generation == startedGeneration` and the state is Locked.
   - `forget` (Forgot PIN, Delete vault and Start a new vault all reach it) also clears BIOMETRIC.
   - `VaultLock.kt` must still name no key, keystore or vault-store class. Calls to VaultTabKey happen in the tab or in a small helper outside VaultLock.kt, and the existing source ban on VaultLock.kt still passes.

4. `authenticateVault` gains a `negative: String = "Cancel"` parameter for the negative button's text. Existing callers are unchanged.

5. The tab:
   - **UnlockedState.** Add a switch, `VaultCopy.BIOMETRIC_SWITCH` = "Unlock with fingerprint or face". Place it near Change PIN, shown only while a PIN is set.
     - Disabled, with `BIOMETRIC_UNAVAILABLE` = "Set up a fingerprint in Android settings to use this.", when `VaultTabKey.available` is false.
     - Turning it on: create the key, then one prompt (`authenticateVault` over `VaultTabKey.cipher()`, with the title `BIOMETRIC_ENABLE_TITLE`). Only when `proved(cipher)` returns true does `setBiometric(true)` run. On failure or cancel, delete the key and leave the switch off.
     - Turning it off: `setBiometric(false)` and delete the key.
   - **LockedState**, when `biometricOn` is true:
     - Open the prompt automatically once each time the state becomes Locked while the tab is visible. Remember a cancel until the next lock, and do not auto-open after one.
     - Show an "Unlock with fingerprint" button (`BIOMETRIC_UNLOCK`).
     - The prompt's negative button reads "Use PIN" (`USE_PIN`). The PIN boxes stay usable the whole time.
     - Record `VaultLock.generation` before the prompt opens. On success, call `VaultLock.unlockByBiometric(thatGeneration)`.
     - If the cipher comes back null because the key was invalidated, call `setBiometric(false)`, delete the key, and show `BIOMETRIC_CHANGED` = "Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again." No prompt opens.
     - Respect `PromptGap` before any prompt that follows another, as the ops do.
   - **The PIN throttle** does not block a biometric unlock.
   - **Forgot PIN, Delete vault and Start a new vault** delete the tab key as well as running `forget`.

6. Tests.
   - **VaultLockTest:**
     - 6 digits is set and verified;
     - 5, 7 and 8 digits are BadLength, not counted, and never derived (the derive hook fails the test if called);
     - `unlockByBiometric` unlocks only from Locked and only with the same generation, and clears the failure count and the wait;
     - `forget` clears BIOMETRIC;
     - the BIOMETRIC default is false.
   - **VaultTabKeyTest** (source pins, since the keystore is not available on the JVM):
     - the alias;
     - `setInvalidatedByBiometricEnrollment(true)`;
     - `AUTH_BIOMETRIC_STRONG`;
     - `setUserAuthenticationRequired(true)`;
     - `KeyPermanentlyInvalidatedException` handled in `cipher()`;
     - no `SharedPreferences`, `putString` or `Base64` in the file (it stores nothing).
   - **VaultTabSourceTest:**
     - no `EIGHT_DIGITS`, `CHOOSE_LENGTH` or "6 or 8" in any `shell/Vault*.kt`;
     - LockedState passes `USE_PIN` as the negative text;
     - the biometric success path calls `unlockByBiometric(`;
     - the switch's on path calls `proved(` before `setBiometric(`.
   - Keep every existing suite green, including `ScreenOrientationTest`, `BackupRulesTest` (the lock prefs are already excluded) and the VaultLock key-name ban.

7. Docs.
   - README: one line in the vault section, about the 6-digit PIN and the optional fingerprint unlock.
   - `android/DEVICE-GAP.md`, appended to the cvu section. These checks stay unrun:
     - turning the switch on with a fingerprint;
     - the auto prompt on lock;
     - Use PIN;
     - a cancel not re-prompting until the next lock;
     - adding a fingerprint in Android settings turning the switch off, with the changed copy;
     - a phone with no fingerprint enrolled showing the disabled switch;
     - Samsung face unlock (Class 2) not being offered.

Commit as `feat(quick-261216-cvu): ...` and `docs(quick-261216-cvu): ...`, adding files by path, with no trailers. Append a "## Task 2b" section to SUMMARY.md and leave it uncommitted.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest --rerun --tests 'com.fullselfbrowsing.phone.vault.VaultLockTest' --tests 'com.fullselfbrowsing.phone.vault.VaultTabKeyTest' --tests 'com.fullselfbrowsing.phone.shell.VaultTabSourceTest' && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks && cd /private/tmp/fsb-261216-cvu && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && grep -q 'const val LENGTH = 6' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && ! grep -q 'listOf(6, 8)' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && ! grep -nE 'EIGHT_DIGITS|CHOOSE_LENGTH|6 or 8' android/app/src/main/java/com/fullselfbrowsing/phone/shell/Vault*.kt && grep -q 'setInvalidatedByBiometricEnrollment(true)' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultTabKey.kt && grep -q 'fun unlockByBiometric(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && ! grep -nE 'KeyStore|KeyGenParameterSpec|VaultKeyWrap|VaultTabKey|VaultStore' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt && grep -q '^## Task 2b' .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md && ! git ls-files --error-unmatch .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md >/dev/null 2>&1 && git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt && test "$(git diff 27f507e -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 27f507e -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 27f507e -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 27f507e..HEAD --format=%B | grep -qiE '^[a-z-]+-by: ' && ! git log --no-merges 27f507e..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-(cvu|fhw)\): '</automated>
  </verify>
  <done>
- The PIN is 6 digits only, and setup has no length choice.
- The tab can optionally unlock with a Class 3 fingerprint, checked through a Keystore key that a new enrollment invalidates. The PIN stays the fallback and stays required for Change PIN and Export.
- Every reset path deletes the tab key.
- VaultLock.kt still names no key class.
- The full suite and build pass, and every gate holds.
  </done>
</task>

<task type="auto">
  <name>Task 3a: KeePass import core (stream guard, runner, preview, Merge and Replace)</name>
  <files>
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultImportTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheckTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
  </files>
  <action>
Implements the import core of D-06, 4ct's deferred IN-04, binding answers 1, 2 and 7, and amendment 11's 3a scope. It adds no UI; Task 3b builds the screens on these names.

Relies on Tasks 1 and 2. Confirm each name with grep before use:
- `VaultLock.generation: Int` (a `@Volatile` counter that increases on every lock);
- `VaultIndex(digest, entries, total = 0, groups = emptyList())`;
- `IndexGroup(id, name, parentId, depth, binned, save, entries)` and `VaultIndex.groupsOf(db: KeePassDatabase): List<IndexGroup>`;
- `GroupTicks.allowed(groups, on, id)` and `GroupTicks.deniedFrom(groups, on)`;
- `VaultStore.setDenied(context, ids, done)` and `VaultStore.setSwitches(context, switches, done)`;
- `VaultEntryRules.appAllowed(app)`;
- `VaultModel.writeLogin(entry, LoginInput)`, `writeCard(entry, CardInput)`, `isAgentVisible(view)`, `inDeniedGroup(groupIds, denied)` and `hexId(uuid)`;
- `VaultOps` in VaultStore.kt.

Read first:
- CONTEXT.md D-06, binding answers 1, 2 and 7, and amendments 11 and 16.
- RESEARCH.md lines 518 to 557 (import copy and the refusal table), 619 to 760 (Q3), 987 to 1007 (pitfalls 1 and 2), 1048 to 1056 (pitfall 9) and 1106 to 1160 (the guarded decoder and the DOCTYPE fixture).
- FSB at 83b9b3ba:
  - `kdbx-engine.js` 107 (`IMPORT_LIMITS`) and 1183 to 1244 (`mergeInto`);
  - `vault-model.js` 628 (`summarize`);
  - `vault-service.js` 255 (`MAX_PREVIEW_IDS = 200000`), 2156 to 2220 (`importPreview`, `usableHeld`, `adoptionStats`) and 2222 onward (`importVault`);
  - `vault-page.js` 391 to 425 (error mapping, `tooManyItems`) and 2360 to 2400 (the preview tick tree and `renderTurnsOn`).
- Current files: `vault/VaultFile.kt`, `vault/KdbxHeaderCheck.kt` lines 1 to 110 and 220 to 300, `vault/VaultStore.kt`, `VaultFileTest.kt` (fixture loading and `writesAPasswordExportForFsbsEngine`), and `VaultSafetyTest.kt` lines 255 to 282.
- kotpass: `database/Decoder.kt`, `xml/XmlContentParser.kt`, `xml/DefaultXmlContentParser.kt`, `cryptography/format/CipherProvider.kt` and `database/modifiers/Binaries.kt`.

1. `HeaderInfo` gains `val compressed: Boolean = false`. `inspect` sets it from the compression flag it already reads (GZip is 1).

2. IN-04 stream guard and the one decode call.
   - In `vault/VaultImport.kt`, define `internal class StreamGuard(val maxInflated: Long, val maxXml: Long, val onDecrypted: () -> Unit = {})` with `companion object { fun standard(): StreamGuard }`. The standard caps are `min(128 MiB, maxMemory / 4)` and `min(64 MiB, maxMemory / 8)`.
   - `parser(): XmlContentParser` delegates to `DefaultXmlContentParser` after these checks:
     1. Read the stream through a counting cap; past `maxXml`, the reason is `too_large`.
     2. Refuse a UTF-16 or UTF-32 byte-order mark (`corrupt`).
     3. Encoding (checker W9): read only the XML declaration, the text from the start up to the first `?>` when it starts with `<?xml`. Match `encoding\s*=\s*["']([^"']+)["']` case-insensitively within it, and refuse a value other than `utf-8` (any case) with `corrupt`. An `encoding=` anywhere after the declaration, such as inside a note, is ignored.
     4. Refuse any `<!DOCTYPE` or `<!ENTITY`, case-insensitive, anywhere in the bytes (`corrupt`). KeePass escapes `<` in values.
     5. Call `unmarshalContent(bytes, contextBlock)`.
   - `ciphers(info: HeaderInfo): List<CipherProvider>` wraps each of `BaseCiphers.entries` with `CipherProvider by delegate`. Its `decrypt`:
     - calls `onDecrypted()`;
     - when `info.versionMajor >= 4 && info.compressed`, counts the inflated size through `GZIPInputStream` up to `maxInflated` (`too_large` past it);
     - returns the decrypted bytes unchanged.
   - `scanKeyFile(bytes)` runs the same declaration-only encoding check and the DOCTYPE and ENTITY scan on key files, and refuses with `key_file`.
   - In VaultFile.kt:
     - private `kotpassDecode(bytes, credentials, guard: StreamGuard)` has no default argument, so there stays exactly one declared method with that name. It computes `KdbxHeaderCheck.inspect(bytes)` and makes the only `KeePassDatabase.decode(` call, with `contentParser = guard.parser()` and `cipherProviders = guard.ciphers(info)`;
     - `decode`'s default decoder becomes a lambda that passes `StreamGuard.standard()`, so the own file is guarded too;
     - add `fun decodeGuarded(bytes, credentials, guard: StreamGuard): KeePassDatabase` = `decode(bytes, credentials, own = false) { b, c -> kotpassDecode(b, c, guard) }`;
     - in `decode`, if kotpass wraps a thrown VaultUnreadable, find it in the cause chain and rethrow it.

3. Reading, the runner and the KDF estimate (binding answer 2; checker I4).
   - `fun readCapped(stream: InputStream, max: Long): ByteArray` reads at most `max + 1` bytes. Past `max`, it throws `VaultUnreadable("too_large")`. The UI uses `KdbxHeaderCheck.Limits.MAX_FILE_BYTES` for a database and `MAX_KEY_FILE_BYTES` for a key file.
   - `enum class ImportStage { Idle, Checking, NeedsConsent, Opening, Reading, Preview, Failed }` and `object ImportRunner`:
     - one `newSingleThreadExecutor` thread named `fsb-vault-import`;
     - an AtomicInteger generation, and `cancel()` bumps it;
     - `stage: StateFlow<ImportStage>`, which every post checks against the generation;
     - the opened source and its Preview are kept in a process-level holder, which survives a recreated screen (Pitfall 2) and is cleared on cancel, failure, finish, or a change of `VaultLock.generation`;
     - `failure: String?`, a VaultUnreadable reason or a limit code.
   - Order inside `open(bytes, password: CharArray, keyFile: ByteArray?)`:
     1. `KdbxHeaderCheck.check(bytes, own = false)` first. A refusal stops here, before any timing sample or KDF, so a refused file never runs Argon2.
     2. `scanKeyFile` on the key file, if any.
     3. Measure `KdfSample` once per process: 100,000 AES `update` pairs, plus one `VaultFile.encode` of an empty database with Argon2d at 8 MiB and 1 iteration.
     4. `estimateMs(info, sample)`. Over `KDF_BUDGET_MS = 120_000L`, the stage is `NeedsConsent` and waits for `proceed()` or `cancel()`.
     5. `decodeGuarded` with `onDecrypted` posting `Reading`.
     6. Build the Preview, or fail.
   - The pure `estimateMs(info: HeaderInfo, sample: KdfSample): Long`:
     - AES-KDF: rounds times the pair cost;
     - Argon2: memory in MiB times iterations times the per-MiB cost (lanes run one after another, so they do not divide);
     - doubled when the empty-password retry may run.
   - Never refuse for time alone. Refuse only through the header check (IMPORT_LIMITS and the memory cap), with `kdf_limits`.
   - Map an OutOfMemoryError to `kdf_limits` before `onDecrypted` fired, and to `too_large` after.
   - Credentials: with a key file and an empty password, try `Credentials.from(keyData)` and then the empty-password form, as FSB's openFile does. Zero the key-file bytes, the database bytes and the password CharArray after use. The password reached this point as a String in Compose state; record that in SUMMARY.

4. The Preview (checker W5; FSB `summarize`, `importPreview`, `usableHeld`).
   - `data class Preview`. Its `toString` holds counts only. It holds:
     - FSB's `summarize` counts: logins, cards, other, hidden (KeePassXC BrowserHideEntry), noApp, recycleBin and total. A Recycle Bin entry counts only there;
     - `existing`, the number of file entry ids already in the own index;
     - `vaultEmpty`;
     - `groups: List<GroupCount>`, the file's group tree, bin excluded, root first. Each `GroupCount(group: IndexGroup, logins: Int, cards: Int)` counts the agent-visible logins and cards directly in it, and `group.entries` counts all entries directly in it;
     - `fileRootId` (the source file's root group uuid) and `ownRootId` (the own vault's root group uuid; equal when re-importing the phone's own export);
     - `ownRootEntries`: the own vault's root entries not in the file, which in a merge the file's root row also covers (FSB's topLevelMerge);
     - `ownUsable: Usable(logins, cards, rootLogins, rootCards)`, a port of `usableHeld` over the own index and denied set, root counted apart;
     - `ownDenied` for the shown ids, from `VaultStore.denied`, reading the file root's row from the own root id in every mode (Merge, Replace and an empty vault), as FSB's rename does (`vault-service.js:2240`);
     - `turnsOnPossible`: which switches are off now;
     - `suggestions`.
   - `fun usableAfter(preview, mode: ImportMode, on: Map<String, Boolean>): Usable` counts the logins and cards agents could use after the import, given the ticks (through `GroupTicks.allowed`). In Merge it counts the own held entries, the own root entries when the root is ticked, and the file's allowed groups. In Replace it counts the file's allowed groups only, because Replace deletes the own entries (plan-check round 2, W-N2). The UI shows it as "After this import, agents can use $LOGINS logins and $CARDS cards." and derives FSB's turnsOn line from it, so a switch is never turned on for entries Replace deletes.
   - Limits: more than 200,000 entries or groups (`MAX_PREVIEW_IDS`, `vault-service.js:255`) fails with `tooManyItems`.
   - `suggestApps(entries, launchables: List<Launchable>)`: for each login or card without an app, a launcher app whose label equals the title case-insensitively, or one whose package contains the URL host's registrable label. Only apps `VaultEntryRules.appAllowed` accepts. Every suggestion starts unticked.

5. Merge and Replace (binding answer 1; FSB `mergeInto`, `kdbx-engine.js:1183`).
   - `object ImportMerge`, a port of mergeInto in two passes, index then rebuild:
     - keep UUIDs;
     - the source root's children go under the target root;
     - an existing entry merges in place: the newer by modification time wins, and the older goes into history unless one with that time is already there, trimmed to the target's historyMaxItems (a new entry keeps all of its own);
     - relocate by `locationChanged`;
     - a newer source group's data wins, except at the root;
     - ignore the source's deletion records, and skip its Recycle Bin;
     - add missing custom icons and non-`FSB_*` custom data;
     - copy every referenced attachment into the target's binaries with `modifyBinaries`;
     - return `ImportStats(added, updated, unchanged)`, whose `toString` holds counts.
     Never use `modifyEntry` or `removeGroup`.
   - In VaultOps (VaultStore.kt), add `merge(source, appMap: Map<String, String>)` and `replace(source, appMap)`:
     - both apply the ticked app mappings after merging, through `VaultModel.writeLogin(entry, LoginInput(app = pkg))` or `writeCard`;
     - Replace first empties the opened own database's content: a fresh root with the same uuid and name, no entries, no groups, empty binaries and deletedObjects, and the own meta kept. It then merges the source into it, so the own header and key stay;
     - Replace leaves legacy entries alone.
   - `fun deniedAfter(mode, current: Set<String>, shown: Set<String>, unticked: Set<String>, fileRootId: String, ownRootId: String): Set<String>`, pure. It first renames `fileRootId` to `ownRootId` in `shown` and `unticked`, in every mode, as FSB does on write (`vault-service.js:2240`, `rename = (id) => (!adopt && id === importRootId ? rootId : id)`): neither Merge nor Replace keeps the file's root id, so a choice saved under it would never apply (plan-check round 2, B-N1). Then Merge gives `(current - shown') + unticked'`, and Replace gives exactly `unticked'`.
   - `data class ImportChoices(val denied: Set<String>, val turnOn: VaultSwitches?)`. `VaultOps.merge` and `VaultOps.replace` take it as a parameter (`merge(source, appMap, choices)`, `replace(source, appMap, choices)`).
     - Before the op starts, the caller checks `choices.denied.size <= MAX_DENIED`. Over the limit, it refuses with `tooManyGroupsOff` and runs nothing (FSB checks its group choices before merging, `groupChoicesOf`, `vault-service.js:2224`).
     - The denied set and the switches are written on the vault thread immediately after the file commit, inside the same `VaultStore.run`, before `done` posts. There is no second step after the import, so a refusal or a process death cannot leave an unticked group open to agents (plan-check round 2, W-N1). If the file commit fails, the choices are not written.
     - There is no separate `applyImportChoices` call.

6. Tests.
   - `KdbxHeaderCheckTest`: `compressed` is true for the KeePassXC fixtures and an own file, and false for a header written with no compression.
   - New `vault/VaultImportTest.kt`:
     - Refusals before the KDF: Twofish, kdf_limits, lanes, too_large and version, through a decoder that fails the test if called. `ImportRunner.open`, given a refused header and a sample hook that fails the test, never measures (checker I4).
     - The XML guard:
       - refuses DOCTYPE, ENTITY, a UTF-16 byte-order mark, and a declaration with `encoding="ISO-8859-1"`;
       - accepts a declaration with `ENCODING='UTF-8'`;
       - a full DOCTYPE fixture is built through kotpass's encoder, as in RESEARCH lines 1148 to 1160;
       - a database whose note contains the text `encoding="latin1"` opens (checker W9).
     - The XML and inflate caps, set small, give too_large.
     - A key file with a DTD gives key_file. An oversized key file gives too_large through `readCapped`.
     - Every fixture in the interfaces table opens with its credentials through `decodeGuarded`, KeyV2 through the key-file-only path.
     - `estimateMs` arithmetic and the budget flag.
     - Preview of `keepassxc-password.kdbx`: pin the summarize counts it yields, including the bin; the per-group counts; and `usableAfter` with all ticks, the root unticked, and a group unticked.
     - Merging it into an empty own database:
       - keeps UUIDs, skips the bin, carries `note.txt` (present after encode and reopen) and copies no `FSB_*` data;
       - a second merge is all unchanged;
       - the newer copy wins in both directions, with the older in history;
       - a moved entry follows `locationChanged`.
     - Replace keeps the own header (AES-KDF, 1 round), saves through `VaultFile.save` under the own key, and the previous entries are gone.
     - `deniedAfter` for both modes, including the root rename: unticking the root row in a Merge and in a Replace denies `ownRootId`, never `fileRootId`; re-ticking it in a Merge clears an existing own-root denial; with equal ids (re-importing the phone's own export) nothing changes.
     - `usableAfter` in Replace leaves out the own held and own root entries.
     - A merge whose `choices.denied` exceeds MAX_DENIED runs nothing and refuses with `tooManyGroupsOff`; a successful merge writes the denied set in the same run, before `done`.
     - `suggestApps` matches a label, matches a host label, and finds nothing.
     - `Preview` and `ImportStats` `toString` hold counts only.
   - `VaultSafetyTest`, the test `theVaultFileIsDecodedOnlyAfterItsHeaderIsChecked`. Find it by name, because Task 1 shifts this file's lines:
     - still exactly one `KeePassDatabase.decode(` in VaultFile.kt, and none in any other main file;
     - the exact text pin changes to the new guarded call;
     - still exactly one declared method `kotpassDecode` (or `kotpassDecode$...`), private, named in no other file.
   - Run `VaultFileTest` too; the guarded default decoder must keep it green.

7. Commit in one or two commits, for example `feat(quick-261216-cvu): guard kdbx imports and merge them into the vault`. No trailer.
   - Append a `## Task 3a` section to SUMMARY.md and leave it uncommitted.
   - It includes commits, files, test counts and deviations.
   - It lists the committed names, with signatures, that Task 3b will use: `ImportRunner` (open, proceed, cancel, stage, failure, holder), `ImportStage`, `Preview`, `GroupCount`, `Usable`, `usableAfter`, `readCapped`, `VaultOps.merge/replace` (taking `ImportChoices`), `ImportChoices`, `deniedAfter` (with `fileRootId` and `ownRootId`), `ImportStats` and `suggestApps`.
   - It records the measured KDF samples on the build machine.
   - It records these owner questions: app suggestions start unticked; Replace leaves legacy entries alone; device KDF timings are unmeasured; the import password passes through a String.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.VaultImportTest' --tests 'com.fullselfbrowsing.phone.vault.KdbxHeaderCheckTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSafetyTest' --tests 'com.fullselfbrowsing.phone.vault.VaultFileTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSequenceTest' && ./gradlew :app:testDebugUnitTest :app:assembleDebug && cd /private/tmp/fsb-261216-cvu && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && test "$(grep -c 'KeePassDatabase.decode(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt)" = 1 && test "$(grep -rl 'KeePassDatabase.decode(' android/app/src/main/java | xargs -n1 basename | tr '\n' ' ')" = "VaultFile.kt " && grep -q 'contentParser = guard' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt && grep -q 'class StreamGuard' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt && grep -q 'fun readCapped(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt && grep -q '"fsb-vault-import"' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt && grep -q 'val compressed' android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt && ! grep -nE 'modifyEntry\(|removeGroup\(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt && grep -q '^## Task 3a' .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md && ! git ls-files --error-unmatch .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md >/dev/null 2>&1 && git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt android/app/build.gradle.kts vendor && test "$(git diff 27f507e -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 27f507e -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 27f507e -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 27f507e..HEAD --format=%B | grep -qiE '^[a-z-]+-by: ' && ! git log --no-merges 27f507e..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-(cvu|fhw)\): '</automated>
  </verify>
  <done>
- **Guard:** every decode, own file included, goes through the stream guard. It refuses DOCTYPE and ENTITY anywhere and a non-utf-8 XML declaration, and caps the XML and the inflated payload. A note mentioning an encoding still opens.
- **Runner:** it checks the header before any timing sample or KDF, estimates the KDF and asks above 120 s, opens on one thread with a generation counter, and maps out-of-memory errors.
- **Preview:** it holds FSB's counts, per-group counts, the logins and cards agents could use, and app suggestions.
- **Merge and Replace:** Merge keeps UUIDs, history and attachments and skips the bin. Replace keeps the own header and key. Both apply app mappings and the denied-set rules.
- **Tests:** VaultImportTest, KdbxHeaderCheckTest, the updated VaultSafetyTest and VaultFileTest pass, along with the full Android suite and the debug build. The tsc check and every gate pass, and nothing under vendor or the Gradle file changed.
- **Summary:** SUMMARY.md has its Task 3a section, uncommitted.
  </done>
</task>

<task type="auto">
  <name>Task 3b: Export, the transfer screens, the backup nudge and the recovery copy</name>
  <files>
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt,
    android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultExportTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultRecoveryTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt,
    android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt,
    README.md,
    android/DEVICE-GAP.md
  </files>
  <action>
Implements D-07, the import screens of D-06, the backup line and nudge of D-04, the import entry on Setup, binding answers 3, 6 and 8, and amendments 11, 14, 15 and 16.

Relies on Tasks 1, 2 and 3a. Confirm each name and signature with grep before use (checker W11).
- From Task 1:
  - `VaultLock`:
    - `holdForPicker(now: Long)`, `releaseHold()`;
    - `check(context, pin: CharArray, done: (PinResult) -> Unit)`, `setUp(context, pin: CharArray, done: (Boolean) -> Unit)`;
    - `state: StateFlow<LockState>`, `generation: Int`, `pinLength(context): Int`;
  - `PinResult` (`Ok`, `Wrong`, `Wait`, `BadLength`, `NotSetUp`, `Failed`);
  - `@Composable internal fun PinBoxes(label: String, length: Int, value: String, onValueChange: (String) -> Unit, enabled: Boolean = true, onFull: (String) -> Unit = {})`;
  - `class VaultScreenOps(activity: ComponentActivity)`, with:
    - `var busy` (Compose state), `closed`;
    - `fun <T : Any> operate(prompt: String, detail: String, verb: String, write: Boolean, op: (KeePassDatabase) -> OpResult<T>, done: (T?, String?) -> Unit)`;
    - `fun afterPromptCloses(next: () -> Unit)`;
  - `VaultCopy` and its nested `object Recovery`;
  - in VaultTab.kt: the private composables `SetupState`, `UnlockedState`, `BackupLine` and `RecoveryPanel`; `ops = remember(activity, unlocked) { VaultScreenOps(activity) }`; `VaultStatus` (entries, total, legacy, recovery, legacyLost, switches, denied, backupAt, pinLength, groups); `loadVaultStatus(context)`;
  - `VaultIndex.BACKUP_AT`, `BACKUP_CHANGES` and `total`.
- From Task 2:
  - top-level `internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)`, `internal const val APP_ROWS = 30` and `AppIcon(icon)` in `shell/AppIcons.kt`;
  - `IndexGroup` and `GroupTicks` (allowed, disabled, deniedFrom).
- From Task 3a:
  - `readCapped(stream, max)`;
  - `ImportRunner` (open, proceed, cancel, stage, failure, holder) and `ImportStage`;
  - `Preview` (with `fileRootId` and `ownRootId`), `GroupCount`, `Usable`, `usableAfter(preview, mode, on)`, `ImportStats`;
  - `ImportChoices(denied, turnOn)`, `VaultOps.merge(source, appMap, choices)` and `VaultOps.replace(source, appMap, choices)`;
  - `deniedAfter(mode, current, shown, unticked, fileRootId, ownRootId)`.
  Use the names recorded in SUMMARY's Task 3a section where they differ.

Read first:
- CONTEXT.md D-06, D-07, binding answers 3, 6 and 8, and amendments 14, 15 and 16.
- RESEARCH.md lines 392 to 411 (backup line and needsBackup), 518 to 577 (import and export copy), 761 to 829 (Q4 export) and 1040 to 1047 (pitfalls 7 and 8).
- FSB at 83b9b3ba:
  - `vault-io-page.js` 347 (`generatePassphrase`) and 368 (`exportFileName`);
  - `kdbx-engine.js` 124 (`EXPORT_KDF`), 132 (`MIN_EXPORT_PASSWORD_LENGTH`), 760 (`calibrateExportIterations`) and 847 (`writeExport`);
  - `vault-page.js` 62 to 233 (COPY), 257 to 258 (backup thresholds), 490 to 504 (`entryCount`, `needsBackup`), 2360 to 2400 (the preview tick tree and turnsOn) and the import modal around `openImportFile` and `commitImport` (grep them);
  - `control_panel.html` 1426 to 1998 (the import and export modals).
- Current files: `shell/VaultTab.kt`, `shell/VaultCopy.kt`, `vault/VaultImport.kt`, `vault/VaultStore.kt` (run, ports, VaultOps), `shell/ControlPanel.kt`'s AuditCard (the CreateDocument pattern), and VaultFileTest's `writesAPasswordExportForFsbsEngine`.

1. `vault/VaultExport.kt` (RESEARCH Q4; binding answer 3).
   - `generatePassphrase(random: SecureRandom = SecureRandom()): String`: 24 random bytes, each taken `and 31` into `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, as 6 groups of 4 joined by "-". The bytes are zeroed in `finally`.
   - `exportFileName(date: LocalDate)` gives `FSB-vault-YYYY-MM-DD.kdbx`. `MIN_EXPORT_PASSWORD_LENGTH = 14`.
   - Calibration: `calibrateIterations(oneIterationMs: Long): Int` is `round(1000 / ms)`, clamped to 2..100, with ms below 1 counted as 1. `measureOneIteration()` times one `VaultFile.encode` of an empty database with Argon2d, 64 MiB, 2 lanes and 1 iteration.
   - `VaultOps.export(password: String, iterations: Int)`, a read-only op:
     - empties `deletedObjects`, strips `FSB_*` meta custom data, and makes every Password field protected, history included;
     - writes header 4.0 with the own AES cipher and `KdfParameters.Argon2`: variant Argon2d, a random 32-byte salt, parallelism 2, memory 64 MiB, the given iterations, version 0x13;
     - sets `meta.masterKeyChanged` to now;
     - runs `VaultFile.encode`, then reopens with `VaultFile.decode(..., own = false)` and checks the same entry ids, no deletions, version 4.0 and Argon2d;
     - returns `OpResult(ExportFile(bytes, count))` with `changed = null`. ExportFile's `toString` holds the size only.
   - The backup nudge (amendment 14; FSB `needsBackup`, `vault-page.js:496`, thresholds 257 to 258).
     - `needsBackup(nudge: Boolean, lastAt: Long, changes: Int, items: Int, now: Long): Boolean` = `items > 0 && (lastAt == 0L || (changes > 0 && (nudge || changes >= 10 || now - lastAt > 30 days)))`.
     - So it shows only with entries and changes since the last export, by FSB's thresholds, and an empty vault never shows it.
     - `nudge` is FSB's in-page `backupNudge`: a process-level `@Volatile` flag, set after Set Up Vault and after an import, and cleared after an export. It is not stored.

2. VaultStore.
   - `run` counts a completed op that changed the file: wrap `op` to note `changed != null`, then after `Outcome.Done` add one to `BACKUP_CHANGES` with `commit()` on the vault thread.
   - Add `recordBackup(context, at: Long, done)`, which sets `BACKUP_AT` and zeroes `BACKUP_CHANGES`.

3. `shell/VaultTransfer.kt`, the import screen: `@Composable internal fun ImportPanel(...)`.
   - Pickers:
     - `rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument())` launched with `arrayOf("*/*")` (Pitfall 8), and a second one for the key file;
     - every launch is preceded by `VaultLock.holdForPicker(SystemClock.elapsedRealtime())`, and `VaultLock.releaseHold()` runs if the launch throws;
     - a result that arrives with no flow pending, or after a generation change, is dropped;
     - bytes are read on `Dispatchers.IO` through `readCapped`.
   - Fields: "Database password" (masked, plain `remember`, cleared after Open) and "Key file (optional)" with Choose and Remove.
   - Open runs `ImportRunner`:
     - progress shows "Opening the database..." and then reading;
     - the over-budget question shows the estimate in minutes with Continue and Cancel. The new copy says that Cancel stops waiting, and that the phone finishes the work in the background and then discards it;
     - Cancel is always offered.
   - Keep the screen on (amendment 16): `DisposableEffect(activity, opening)`, where `opening` is true while the stage is `Checking`, `NeedsConsent`, `Opening` or `Reading`. It adds `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON` when opening and clears it in `onDispose`, so every exit (done, failure, cancel, lock, leaving the tab) removes it.
   - The preview, in FSB's copy with phone wording for app and website:
     - importCounts without the codes clause, importOther, importExisting, the no-app line, importHidden, and importBinSkipped;
     - "Agents can see the title, app and username of every login you import.";
     - "Groups agents can use", as a tick tree over `preview.groups`:
       - the root row reads topLevel, or topLevelMerge when the vault is not empty, with its count plus `ownRootEntries` in a merge;
       - each row shows its count, with "Entries: N" as its content description;
       - ticks and disabled states come from `GroupTicks`, with the root exception;
     - a live line from `usableAfter(preview, mode, ticks)`, the new phone copy "After this import, agents can use $LOGINS logins and $CARDS cards." (checker W5 and round-2 W-N2), plus FSB's turnsOn line with the phone switch names. It updates when the owner switches between Merge and Replace;
     - app suggestions, each with an unticked box.
   - Merge or Replace:
     - Replace's confirm (checker W3) reads like deleteVaultBody: "Replace your vault? Entries that will be deleted from this phone: $COUNT. Saved entries from the earlier vault stay, ready to move." `$COUNT` is the status `total`. This is new phone copy;
     - Import runs `ops.operate(..., write = true, op = VaultOps.merge(...)` or `VaultOps.replace(...))`;
     - it builds `ImportChoices(deniedAfter(mode, current, shown, unticked, preview.fileRootId, preview.ownRootId), turnOn)` before starting, refuses with `tooManyGroupsOff` without running anything if the set is over MAX_DENIED, and passes the choices into the op, which writes them with the commit. On Done it arms the nudge;
     - it ends with importDone and the stats, or with FSB's refusal copy (RESEARCH lines 544 to 556, mapping every `VaultUnreadable` reason, `tooManyItems` and `tooManyGroupsOff`).

4. `shell/VaultTransfer.kt`, the export screen: `@Composable internal fun ExportPanel(...)`.
   - Content:
     - FSB's intro;
     - "Use a generated password", the default: shown in `mono`, with "Suggest another", "Type it exactly as shown, dashes included.", the write-it-down line, and "I have saved this password";
     - or "Use my own password", with Confirm and "At least 14 characters. Don't reuse your PIN.";
     - the deletions note;
     - "Enter your PIN to export", with PinBoxes;
     - "Export".
   - Order:
     1. Validate the password first: passwordTooShort, passwordsDiffer, exportSaveFirst.
     2. `VaultLock.check` the PIN.
     3. `measureOneIteration` and `calibrateIterations` on IO.
     4. `ops.operate(..., write = false, op = VaultOps.export(password, iterations))`.
     5. Hold the bytes in a process-level holder.
     6. Under a picker hold, launch `ActivityResultContracts.CreateDocument("application/octet-stream")` with `exportFileName(LocalDate.now())`.
     7. On a Uri, write with `openOutputStream(uri, "wt")` on IO, call `recordBackup`, clear the nudge, and show "Saved FILE. Entries in it: N.".
     8. On a write failure, or a Uri that arrives after a lock or with no bytes pending, call `DocumentsContract.deleteDocument(contentResolver, uri)` and show notSaved.
     9. On cancel, record nothing.
   - Zero the bytes in every branch, and clear the password and PIN state on close.

5. VaultTab wiring.
   - `SetupState` gains FSB's "Import a KeePass database" heading and "Import .kdbx". It validates the PIN rows as Set Up Vault does, calls `VaultLock.setUp`, arms the nudge, then opens `ImportPanel`. Set Up Vault also arms the nudge. The "open ImportPanel" flag lives in `VaultTab` above the lock-state branch, because `SetupState` is replaced by `UnlockedState` the moment setup unlocks.
   - `UnlockedState` gains "Import .kdbx" and "Export .kdbx". Import, Export and the nudge all render only when `recovery != VaultRecovery.Step.OfferNewVault`, since a merge into an unreadable vault would fail after the key derivation.
   - `BackupLine` keeps the line from `BACKUP_AT`. When `needsBackup(nudge, backupAt, backupChanges, total, now)` is true, it adds the nudge panel: "Save a backup now", its body and "Export .kdbx".
   - `VaultStatus` gains `backupChanges`.
   - `VaultCopy.Recovery`'s panel text gains "then import a .kdbx file you exported earlier" (binding answer 6), for example "Start a new vault, then import a .kdbx file you exported earlier, if you have one." It never says to export now.
   - All other new strings go in `VaultCopy` outside `Recovery` (checker B1).

6. Tests.
   - New `vault/VaultExportTest.kt`:
     - the passphrase matches `^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$`, and 1,000 samples are all distinct;
     - `exportFileName(LocalDate.of(2026, 12, 16))` is `FSB-vault-2026-12-16.kdbx`;
     - `calibrateIterations` gives 2 for 10,000 ms, 100 for 1 ms, and 10 for 100 ms;
     - a `needsBackup` table (amendment 14):
       - an empty vault never shows the nudge, even when armed;
       - with items and no export, it shows;
       - with an export and 0 changes, it does not show, even when armed;
       - 10 changes show it;
       - 1 change after 31 days shows it;
       - 1 change within 30 days shows it only when armed;
     - exporting an own database that had a deleted entry, FSB_* meta data and two entries reopens with the password at 4.0, Argon2d, 64 MiB, 2 lanes, the given iterations and version 0x13, with no deletions, no FSB_* keys, protected passwords and the same ids;
     - it writes the file to `File(System.getProperty("fsb.repo.root"), "android/app/build/vault-check/phone-export-cvu.kdbx")` with the password `phone export cvu passphrase` at 2 iterations, holding one login with an app and one card.
   - `VaultRecoveryTest` (checker B1):
     - `VaultCopy.Recovery` now holds "then import a .kdbx file you exported earlier", and Task 1's block-scoped check still passes;
     - the `(?i)export (it |your vault |the vault )?now` ban across VaultCopy.kt and VaultTab.kt still passes with the new Import and Export strings;
     - VaultTab holds `recovery != VaultRecovery.Step.OfferNewVault` guarding `ExportPanel` and the nudge.
   - `VaultSequenceTest`: add `shell/VaultTransfer.kt` to the line-558 list. Assert that a run which changes the file bumps BACKUP_CHANGES, through a source pin on `run` or a test through the ports.
   - `VaultTabSourceTest`, on VaultTransfer.kt:
     - `OpenDocument()` and `arrayOf("*/*")`;
     - `CreateDocument("application/octet-stream")`;
     - each of the three picker launchers (the import file, the key file and the export document) is launched only after `VaultLock.holdForPicker(` in the same block. Name the three launchers in the check, so a coroutine `scope.launch(` does not match;
     - `DocumentsContract.deleteDocument(` and `openOutputStream(uri, "wt")`;
     - `addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)` and `clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)` inside a `DisposableEffect(`;
     - the passphrase is shown with `mono`;
     - the forbidden-name scan covers it.

7. FSB's engine check. After the build, run `node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase'` from the worktree root. Its first line names argon2d, and it prints one JSON line per entry. Paste the output into SUMMARY.

8. Docs.
   - README: the Vault bullet gains import and export as .kdbx through the system file picker, with the passphrase rules.
   - DEVICE-GAP: append numbered checks to the 261216-cvu section:
     - importing FSB's own export, and a KeePassXC file with and without a key file;
     - the KDF time for the Argon2 and AES-KDF fixtures on the phone, and the over-120-s question on a slow file;
     - the screen stays on while a slow file opens and dims normally afterwards;
     - the picker hold: the tab is still unlocked after the picker, and locked after 5 min away;
     - turning the screen off while the picker is open locks the tab;
     - the agent is refused while a picker is open;
     - the export opens in KeePassDX and in FSB, and the create-document picker keeps the FSB-vault name (RESEARCH A9);
     - a failed write leaves no empty file;
     - the nudge appears once the vault has entries and no export, and clears after an export;
     - export and the nudge are hidden after a new fingerprint enrollment.

9. Commit in one or two commits, for example `feat(quick-261216-cvu): export the vault as a kdbx file and add the import and export screens`. No trailer.
   - Append a `## Task 3b` section to SUMMARY.md and leave it uncommitted.
   - It includes commits, files, test counts and deviations.
   - It lists the committed names.
   - It pastes the read-export.cjs output.
   - It records the calibrated export iterations on the build machine.
   - It lists the new phone copy: the usable line, the Replace confirm, and the over-budget question.
   - It records that the export passphrase, the import password and every PIN pass through Strings in Compose state until the flow closes.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-cvu/android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.VaultExportTest' --tests 'com.fullselfbrowsing.phone.vault.VaultRecoveryTest' --tests 'com.fullselfbrowsing.phone.vault.VaultSequenceTest' --tests 'com.fullselfbrowsing.phone.shell.VaultTabSourceTest' && ./gradlew :app:testDebugUnitTest :app:assembleDebug && cd /private/tmp/fsb-261216-cvu && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && test -s android/app/build/vault-check/phone-export-cvu.kdbx && node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase' > android/app/build/vault-check/read-export.txt && head -1 android/app/build/vault-check/read-export.txt | grep -qi 'argon2d' && test "$(grep -c '^{' android/app/build/vault-check/read-export.txt)" -ge 2 && grep -q 'fun generatePassphrase(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt && grep -q 'fun needsBackup(' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt && grep -q 'VaultLock.holdForPicker(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt && grep -q 'DocumentsContract.deleteDocument(' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt && grep -q 'FLAG_KEEP_SCREEN_ON' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt && grep -q 'BACKUP_CHANGES' android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt && grep -q 'then import a .kdbx file you exported earlier' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt && ! grep -niE 'export (it |your vault |the vault )?now' android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt && ! grep -nE 'rememberSaveable|SelectionContainer|LazyColumn|Clipboard|SecureOff' android/app/src/main/java/com/fullselfbrowsing/phone/shell/Vault*.kt android/app/src/main/java/com/fullselfbrowsing/phone/shell/PinBoxes.kt && test "$(grep -rl 'LayoutParams.FLAG_SECURE' android/app/src/main/java | xargs -n1 basename | sort | tr '\n' ' ')" = "VaultActivity.kt VaultTab.kt " && grep -q '^## Task 3b' .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md && ! git ls-files --error-unmatch .planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md >/dev/null 2>&1 && git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt android/app/build.gradle.kts vendor && test "$(git diff 27f507e -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 27f507e -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 27f507e -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 27f507e..HEAD --format=%B | grep -qiE '^[a-z-]+-by: ' && ! git log --no-merges 27f507e..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-(cvu|fhw)\): '</automated>
  </verify>
  <done>
- **Import screen:** it opens a .kdbx and an optional key file through the system picker under a picker hold, keeps the screen on while the database opens, and asks above about 120 s. It previews in FSB's words with per-group counts and the logins and cards agents could use, and merges or replaces with one biometric.
- **Export screen:** it writes a KDBX 4.0 Argon2d file with a generated or own passphrase after the PIN and one biometric, deletes a failed file, and records the last export. FSB's own engine opens the result.
- **Backup line and nudge:** they follow amendment 14 and hide after a new enrollment, whose copy now points to importing an earlier export.
- **Tests:** the export, recovery, sequence and source tests pass, along with the full Android suite and the debug build. The tsc check and every gate pass, and nothing under vendor or the Gradle file changed.
- **Summary:** SUMMARY.md has its Task 3b section, uncommitted.
  </done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| owner to the tab | The PIN, form values, passwords and passphrases are typed into ConsentActivity's window |
| tab to the vault thread | Secret operations cross into `VaultStore.run` after one biometric releases the Keystore cipher |
| agent to phone (bridge) | The agent can ask for snapshots, screenshots and actions while the tab or a picker shows |
| system picker to app | Uris and file bytes from DocumentsUI, which are untrusted content |
| imported file to the parser | KDBX headers, KDF parameters, gzip payloads, XML and key files built by anyone |
| app storage | `fsb-phone-vault-lock` (PIN verifier, throttle), `fsb-phone-vault` (index, denied set, backup record), the vault file |
| screen capture and recents | Screenshots, screen recording, cast, and the recents thumbnail |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-cvu-01 | Elevation of privilege | `VaultLock` | mitigate | The PIN is only a verifier for the tab. It never derives, wraps or unwraps a key. VaultLock.kt names no cipher, keystore, key spec, key wrap or store (a grep gate and VaultTabSourceTest), and no key-path file names VaultLock. Every secret op still needs one biometric through `operationCipher`, `authenticateVault` and `VaultStore.run`. |
| T-cvu-02 | Spoofing | PIN guessing | mitigate | PBKDF2-HMAC-SHA256 with a 16-byte salt and at least 100,000 iterations, compared with `MessageDigest.isEqual`. FSB's throttle is committed before the derivation, so killing the process mid-try still counts it. The wait is bounded against a clock set back. A wrong-length PIN costs no derivation and is not counted. The prefs are excluded from backup and transfer. |
| T-cvu-03 | Information disclosure | Capture of the tab | mitigate | FLAG_SECURE through `DisposableEffect` while the tab is composed, cleared on dispose. Dialogs and dropdowns inherit it (no `SecureOff`). ConsentActivity already blanks its recents card on Android 13 and later. ScreenCaptureTest pins the two files that may name the flag. |
| T-cvu-04 | Information disclosure | Agent reads the tab or a picker | mitigate | `ConsentActivity.showing` and `VaultSurface.visible` are in `deviceUiVisible()`, which feeds `privateSurfaceVisible`, so the bridge answers `confirmation_pending`. `VaultSurface.visible` includes the picker window, so DocumentsUI's file list is not readable either. VaultSafetyTest pins both service lines and the bridge's refusal while VaultSurface counts a screen. |
| T-cvu-05 | Elevation of privilege | Picker hold | mitigate | A hold starts only while Unlocked, applies only to a stop within 10 s of `holdForPicker`, is consumed by that one stop, and expires 5 min after the departure. A clock gone backwards locks, and any screen-off locks whatever the hold (amendment 15). A launch that throws releases the hold. A result that arrives after a lock or with no pending flow is dropped, and a created export document is deleted. LockSession tests cover each rule. |
| T-cvu-06 | Elevation of privilege | Operations continuing after a lock | mitigate | `VaultScreenOps` is keyed on Unlocked and closed when the tab locks: its prompt is cancelled, `operate` returns at once when closed, and `moveLegacy`'s `next` and `afterPromptCloses` check `closed`. So no biometric prompt starts after the tab locks or leaves. VaultSafetyTest pins it. |
| T-cvu-07 | Denial of service | KDF and memory bombs in an import | mitigate | `readCapped` stops at 25 MiB. `KdbxHeaderCheck.check` refuses IMPORT_LIMITS and the `maxMemory/2` Argon2 cap before any timing sample or KDF. The estimate warns above 120 s. One `fsb-vault-import` thread means two KDFs never run at once. The StreamGuard caps the inflated payload and the XML. An OutOfMemoryError maps to `kdf_limits` or `too_large`. Tests prove a refused header reaches neither the decoder nor the sample. |
| T-cvu-08 | Tampering | XML external entities (kotpass's unhardened parser) | mitigate | StreamGuard refuses `<!DOCTYPE` and `<!ENTITY` anywhere, UTF-16 and UTF-32 marks, and a non-utf-8 encoding in the XML declaration, before `DefaultXmlContentParser` sees the bytes. The same scan runs on key files before `Credentials.from`. The guard applies to every decode, own file included. |
| T-cvu-09 | Information disclosure | Export passphrase, import password, PINs | mitigate | The passphrase comes from SecureRandom, and its random bytes are zeroed. It is shown in monospace, never selectable, never on the clipboard, and never in prefs, logs or saveable state. Own passwords need at least 14 characters. The PIN and a biometric are required before export bytes exist. The passphrase, the import password and each PIN live in plain `remember` String state and are cleared when their flow closes or is submitted; their CharArray copies are zeroed, while the Strings' immutability is a recorded residual. |
| T-cvu-10 | Information disclosure | Key and byte arrays | mitigate | Vault key copies go through `KeyCopies.close()`. PIN CharArrays, `PBEKeySpec` (`clearPassword`) and derived arrays are zeroed in `finally`. Export bytes are zeroed after write, cancel or lock. Key-file bytes, database bytes and the import password CharArray are zeroed after the open. Import holders are cleared on cancel, failure, finish and generation change. |
| T-cvu-11 | Information disclosure | Show | mitigate | One biometric per Show, 10 s in plain `remember`, cleared on dispose, lock and generation change. One value at a time, not selectable, not copied. |
| T-cvu-12 | Information disclosure | Plaintext index | mitigate | The index gains only group ids, names, depths, flags, counts, the entry total and modification times. Notes, billing fields and secrets stay in the file; Edit reads a draft through a biometric instead. `EntryDraft`, `Preview`, `ImportStats` and `ExportFile` `toString` hold no values. |
| T-cvu-13 | Repudiation / Denial of service | Forgot PIN and Delete vault without a biometric | accept | A reset reveals nothing and needs a confirm stating the total plus legacy count. It matches FSB and 4ct's Start a new vault. Someone holding the unlocked phone could already delete apps or data. |
| T-cvu-14 | Tampering | Empty or partial export file left behind | mitigate | Bytes are made before the picker. A failed write, or a Uri with nothing pending, calls `DocumentsContract.deleteDocument`. The `"wt"` mode truncates. |
| T-cvu-15 | Elevation of privilege | Imported entries mapped to blocked apps | mitigate | Suggestions and the picker list only `VaultEntryRules.appAllowed` apps (not NO_GO, not FSB). Fills still check AppAccess at fill time. |
| T-cvu-16 | Information disclosure | Backup and device transfer of the lock prefs | mitigate | `fsb-phone-vault-lock.xml` is excluded in `backup_rules.xml` and in both sections of `data_extraction_rules.xml` (BackupRulesTest); `allowBackup` is false. |
| T-cvu-17 | Information disclosure | Screen kept on during an import | accept | `FLAG_KEEP_SCREEN_ON` is set only while the database opens and cleared on every exit (amendment 16). The tab still has FLAG_SECURE, and a screen-off by the power button still locks it. |
| T-cvu-SC | Tampering | Package installs | accept | None. No Gradle, npm or other dependency is added. The icon is a path copied from a vendored SVG, with its licence. |
</threat_model>

<verification>
After Task 3b, from `/private/tmp/fsb-261216-cvu`:
- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` is green, and `check-forbidden.mjs` reports a clean forbidden scan.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp` exits 0. `git diff --quiet 27f507e -- vendor` holds, so the server tests need not run.
- FSB's engine opens `android/app/build/vault-check/phone-export-cvu.kdbx` with `read-export.cjs`.
- Only `VaultActivity.kt` and `VaultTab.kt` name `LayoutParams.FLAG_SECURE`. `visibleScreens` is gone. The service reads `VaultSurface.visible` in both places.
- `git diff --quiet 27f507e -- android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt android/app/build.gradle.kts`.
- The code diff since `27f507e` has no forbidden word, no all-packages permission and no added emoji code point. No commit since `27f507e` carries a trailer. Every subject starts with a `feat|fix|test|docs(quick-261216-cvu): ` prefix. 261216-fhw's commits, if present, keep their own prefix.
- SUMMARY.md has Task 1, 2, 3a and 3b sections and is not committed.
- Nothing was installed or run on a phone, and `adb` was not used.
</verification>

<success_criteria>
- Five tabs with Vault fourth under FSB's vault glyph, with its provenance, licence and credit recorded. The Overview row switches to it. VaultActivity is AUTH_ID only.
- FSB's PIN setup, lock and throttle. The tab locks on leaving the app and on screen-off, but not across a picker, and the PIN never protects a key. Forgot PIN and Delete vault reset everything after a confirm that counts total plus legacy.
- FSB's status card, Setup, Locked and Unlocked states and copy, with phone wording only where FSB's would be false.
- Login and card forms with every field and FSB's own rules plus the phone's app rule; groups with FSB's root exception; credential rows with icons and chips; Show for 10 s, Edit and Delete. Each secret step is behind one biometric, and nothing prompts after a lock.
- A guarded .kdbx import with the KDF estimate, the screen kept on, a preview with group and usable counts, Merge or Replace, and app mapping. A .kdbx export that FSB's engine opens. The backup line and the nudge per amendment 14. The migration row carried over.
- FLAG_SECURE on the tab only, and VaultSurface in place of `VaultActivity.visible`.
- Every locked decision D-01 to D-09, binding answers 1 to 10 and amendments 11 to 16 implemented, with the tests D-09 names.
</success_criteria>

## Source coverage audit

| Source item | Covered by |
|---|---|
| GOAL / owner item 6: the vault gets its own tab, FSB's icon, PIN setup and styling | Task 1 steps 1, 6, 7, 8 |
| Owner: the PIN locks the tab only, never a key; one biometric per secret | Task 1 step 2 and hard rules; T-cvu-01 |
| Owner: agents see what FSB's agents see | Task 1 step 6 (What agents see copy); hard rules; T-cvu-12 |
| Owner: .kdbx import and export through the file picker | Task 3a steps 2 to 5; Task 3b steps 1, 3, 4 |
| Owner: groups; card CVV, expiry and billing | Task 2 steps 1, 2, 4, 7, 8 |
| Owner: WR-04 copy may mention restoring from an export | Task 3b step 5 (binding answer 6); Task 1 step 10 test rewrite |
| D-01 icon, provenance, README attribution, nav order | Task 1 steps 1 and 8 |
| D-02 VaultTab, FLAG_SECURE, VaultSurface, systemui exemption, ScreenCaptureTest | Task 1 steps 4, 7, 10 |
| D-03 VaultLock: prefs excluded, PBKDF2, salt, calibration, constant time, 6 or 8, throttle, memory only, lock on stop not on configuration change, Forgot PIN | Task 1 steps 2, 3, 7, 8, 9 |
| D-04 status card, Setup, Locked, Unlocked actions, switches, migration row | Task 1 step 7 |
| D-04 backup line and nudge, Import and Export buttons | Task 3b steps 1, 2, 5 |
| D-04 Logins and Cards, counts, search, Add, credential rows, chips, Show 10 s, Edit, Delete, digit boxes | Task 2 step 8; Task 1 step 6 (digit boxes) |
| D-05 login and card forms in order, one prompt per save, edit through modifyGroup | Task 2 steps 3, 4, 7 |
| D-06 import: picker, key file, password in tab, header check, IN-04, preview, Merge or Replace, app mapping, one biometric, FSB's codes | Task 3a steps 1 to 5; Task 3b step 3 |
| D-07 export: PIN and biometric, generated or own passphrase, Argon2d calibration, KDBX 4.0, no deletions, CreateDocument, last backup | Task 3b steps 1, 2, 4 |
| D-08 VaultActivity AUTH_ID only; Overview row opens the tab | Task 1 steps 4 and 8 |
| D-09 tests: VaultLockTest; import merge and replace on fixtures, refusals before the KDF; export round trip and read-export.cjs; ScreenCaptureTest, BackupRulesTest, VaultSafetyTest | Task 1 step 10; Task 3a step 6; Task 3b steps 6 and 7 |
| Binding 1: Replace through a fresh own database plus merge, bin skipped, denied set replaced, counted confirm | Task 3a step 5; Task 3b step 3 |
| Binding 2: KDF estimate, warn over 120 s, refuse only on limits, Cancel copy | Task 3a step 3; Task 3b step 3 |
| Binding 3: export calibration floor 2, target 1000 ms, Argon2d 64 MiB 2 lanes | Task 3b step 1 |
| Binding 4: FSB's words, phone or app where needed | Task 1 step 6; Task 2 steps 7, 8; Task 3b steps 3, 4 |
| Binding 5: Forgot PIN and Delete vault delete legacy entries, count includes them | Task 1 steps 3 and 7 |
| Binding 6: new-enrollment copy may say "then import a .kdbx file you exported earlier", never "export now" | Task 3b step 5; Task 1 step 10 |
| Binding 7: Recycle Bin counted, never listed; tab hides the bin group | Task 2 steps 1, 8; Task 3a step 4 |
| Binding 8: pickers do not lock the tab | Task 1 step 2 (LockSession); Task 3b steps 3, 4 |
| Binding 9: retarget the VaultActivity tests; rewrite VaultRecoveryTest | Task 1 step 10 |
| Amendment 11: four tasks, 3a import core and 3b export and transfer UI | This plan |
| Amendment 12: FSB's form rules from FSB's source; the login app rule | Task 2 step 4; VaultEntryRulesTest |
| Amendment 13: portrait; rotation no longer drops input | Task 1 step 12 (recorded); no owner question |
| Amendment 14: backup nudge only with entries and changes since the last export | Task 3b steps 1, 5, 6 |
| Amendment 15: screen-off locks whatever the hold | Task 1 steps 2, 10, 11; Task 3b step 8 |
| Amendment 16: keep the screen on while an import opens | Task 3b steps 3, 6, 8 |
| Checker B1: recovery strings in their own block, scoped scan | Task 1 steps 6, 10; Task 3b steps 5, 6 |
| Checker B2: login and card rules ported from FSB | Task 2 steps 4, 10 |
| Checker W2: no prompt after the tab closes | Task 1 steps 5, 7, 10 |
| Checker W3: entry total; confirms use total plus legacy; Replace says legacy stays | Task 1 steps 3, 7; Task 3b step 3 |
| Checker W4: card rows get icon, group and No app chips | Task 2 step 8 |
| Checker W5: preview shows per-group counts and usable logins and cards | Task 3a step 4; Task 3b step 3 |
| Checker W6: root exception in the groups screen and preview, tested | Task 2 steps 2, 8, 10; Task 3b step 3 |
| Checker W7: screen-off lock, test and DEVICE-GAP entry | Task 1 steps 2, 10, 11 |
| Checker W8: FLAG_KEEP_SCREEN_ON while opening, removed on every exit | Task 3b steps 3, 6 |
| Checker W9: encoding checked in the XML declaration only, latin1 note opens | Task 3a steps 2, 6 |
| Checker W10: VaultSafetyTest pins both service lines and the bridge refusal | Task 1 step 10 |
| Checker W11: restated signatures for 3a and 3b | Task 3a and 3b "Relies on" |
| Checker I1 to I4: String residuals recorded; nudge per amendment 14; Overview and VaultActivity pins; header check before the Argon2 sample | T-cvu-09; Task 3b step 1; Task 1 steps 8, 10; Task 3a step 3 |
| Research pitfalls 1 to 12 | Task 3a (1, 2, 9); Task 3b (7, 8); Task 1 (3, 4, 6, 11, 12); Task 2 (5, 10) |
| Deferred ideas (OTP, More fields, idle-lock select, .keyx export, 4-digit nudge, Sign-in rules) | Not planned, per CONTEXT |

<output>
Each task's executor appends its own section to `.planning/quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/261216-cvu-SUMMARY.md` (Task 1 creates it) and does not commit it. Beyond the usual sections, the summary as a whole must hold:
- each task's commits and test counts;
- the committed public names and signatures;
- the new phone copy strings;
- the PBKDF2 calibration, the KDF samples and the export iterations measured on the build machine;
- the read-export.cjs output;
- that the PINs, the import password and the export passphrase pass through Strings;
- the device checks logged in `android/DEVICE-GAP.md` as not run;
- the owner questions:
  - the Beta badge is kept;
  - the agent is refused while a vault picker is open;
  - Edit takes two biometrics;
  - a new card also needs an app;
  - "Hidden from agents" covers denied groups;
  - each Show costs one prompt;
  - Load groups for an older index;
  - app suggestions start unticked;
  - Replace leaves legacy entries alone;
  - device KDF timings are unmeasured;
  - the new usable-count and Replace-confirm copy;
  - the icon's size and tint.
</output>
