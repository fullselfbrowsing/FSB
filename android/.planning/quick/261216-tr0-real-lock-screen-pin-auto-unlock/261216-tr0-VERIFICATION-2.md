---
phase: quick-261216-tr0
plan: 02
verified: 2026-12-20T03:54:10Z
status: human_needed
score: 22/22 code truths PASS; 0 FAIL; on-device items remain (DEVICE-GAP tr0 checks 1-15)
overrides_applied: 0
scope:
  tr0_code: "quick-261216-j18..HEAD (5fc5388..92aa12c), .planning excluded"
  plan2_code: "f4962f4..HEAD"
re_verification:
  previous: "261216-tr0-VERIFICATION.md (plan 1, human_needed, 9/9)"
  previous_human_items:
    - "On-device step-0 (real bouncer run): still open, carried as DEVICE-GAP check 1"
    - "Owner-CONFIRM reserved-prefs storage deviation: withdrawn by the owner's revision R1 (2026-12-19); the PIN is now a .kdbx entry"
  regressions: []
test_results:
  command: "cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug checkForbidden --rerun-tasks"
  gradle: "BUILD SUCCESSFUL in 33s, 46 actionable tasks: 46 executed, exit 0"
  tests: 1290
  failures: 0
  errors: 0
  skipped: 1   # bridge.LanInteropTest, pre-existing and unrelated
  forbidden_scan: "clean (12 needles)"
  apk: "android/app/build/outputs/apk/debug/app-debug.apk, 73,962,496 bytes"
  matches_summary_2_pass_2: true
server_code_changed_by_tr0: false
human_verification:
  - test: "DEVICE-GAP tr0 check 1 (step 0): the owner watches the first real-bouncer run on the S24 Ultra"
    expected: "The PIN is entered on com.android.systemui, the phone unlocks, no wrong attempt is burned; the PIN-free node dump records which technique landed"
    why_human: "One UI's real bouncer node shapes cannot be reproduced on the JVM, and a wrong attempt on One UI is irreversible toward the factory-reset limit"
  - test: "DEVICE-GAP tr0 checks 2, 5, 7, 10, 15: the Vault tab section and form on the phone"
    expected: "Type-twice form refuses a mismatch and a pasted space; Show holds 10 s and drops on a tab lock; screenshot refused; Use it anyway dialog after a failed unlock; Delete reads Not saved; an unusable '12ab' entry reads Not used; no Add while one is saved; release build shows no section"
    why_human: "Compose rendering, FLAG_SECURE and the real Show timer in a live composition are not covered by a Compose UI test (none in the stack)"
  - test: "DEVICE-GAP tr0 checks 3, 4, 8: agent invisibility and the end-to-end wake through a live agent"
    expected: "list_credentials never lists it; fill_credential with its id answers vault_empty or vault_entry_unavailable; a wake unlocks and the call runs; KeePassXC and desktop FSB see BrowserHideEntry"
    why_human: "Needs the paired phone, a live MCP client and a desktop KeePass app"
  - test: "DEVICE-GAP tr0 checks 6, 9, 11, 12, 13, 14: stale copies, imports, the switch, wipes, no screen lock, upgrade over plan-1 / plan-2 builds"
    expected: "Each path either leaves no copy (wake makes no attempt) or costs at most one failed attempt before the breaker trips, as the check states; Settings and the tab show the stated lines"
    why_human: "Android-version Keystore behaviour (11, 12-14, 15+), a real Settings PIN change, and an install over an older build are device-only"
---

# Quick task 261216-tr0, plan 2: Verification Report (after both review-fix passes)

**Goal (owner revision 2026-12-19):** the Lock screen PIN is a hidden, marked `.kdbx` entry the owner manages in the Vault tab (R1); one locked-usable copy exists only by the owner's own action and only while allowed, with fail-closed crash ordering (R2, D1-D6); Settings shows the switch and a status line only (R3); plan 1's lockout safety and PIN secrecy are unchanged.
**Verified:** 2026-12-20T03:54Z (2026-12-19 local)
**Status:** human_needed. Every code truth passes; only on-device checks remain.
**Method:** read the delivered code on branch `quick-261216-tr0` @ `92aa12c`, traced every path into and out of the copy, re-ran the full suite with `--rerun-tasks`. SUMMARY claims were not taken as evidence.

## Build, test and scan numbers (run at verification time)

| Check | Result |
| --- | --- |
| `:app:testDebugUnitTest --rerun-tasks` | **1290 tests, 0 failures, 0 errors, 1 skipped** (`bridge.LanInteropTest`, pre-existing). XML regenerated 2026-12-20T03:53-03:54Z |
| tr0 classes | `DevicePinEntryTest` 18/18, `DevicePinStatusTest` 4/4, `ShowRulesTest` 6/6, `LockPinVaultTest` 21/21, `VaultSequenceTest` 47/47, `VaultImportTest` 54/54, `VaultSafetyTest` 31/31, `VaultRecoveryTest` 8/8, `VaultLockTest` 28/28, `VaultFileTest` 12/12, `VaultEditTest` 13/13, `VaultStatusTest` 7/7, `VaultTabSourceTest` 25/25, `SettingsCopyTest` 16/16, `ScreenCaptureTest` 5/5, `PhoneSettingsTest` 10/10, `KeyguardUnlockTest` 14/14, `ProtectedSessionControllerTest` 62/62 |
| `checkForbidden` | `forbidden scan clean (12 needles)` |
| `:app:assembleDebug` | BUILD SUCCESSFUL, `app-debug.apk` 73,962,496 bytes |
| Gradle exit | 0 (`BUILD SUCCESSFUL in 33s, 46 actionable tasks: 46 executed`) |

SUMMARY-2 pass 2's numbers (1290 / 0 / 0 / 1, and every per-class count) reproduce exactly.

**Server code:** tr0 changes none. `git diff --name-only quick-261216-j18..HEAD` outside `.planning` touches only `android/`, `README.md` and `docs/phone-capabilities.md`. The `vendor/fsb/mcp` changes in `2ea94e4..HEAD` all belong to j18 (`5db4921`, `ac470a8`, `7612ae7`, `2c028a3`, `d0bae88`). `git log quick-261216-j18..HEAD -- vendor` is empty. No commit in `quick-261216-j18..HEAD` carries a Co-Authored-By trailer.

## R1: the Lock screen PIN is a vault entry

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| R1.1 | One `.kdbx` entry titled "Lock screen PIN", PIN in the protected Password, `BrowserHideEntry=true` plus marker `FSB_DevicePin=1`, found by the marker and never by title | PASS | `VaultModel.kt:181` `DEVICE_PIN = "FSB_DevicePin"`. `DevicePinEntry.kt:35-40` `isMarked` reads customData only. `:129-161` `save` writes `marks()` (`:175-178`: `HIDE_ENTRY_KEY="true"`, `DEVICE_PIN="1"`), the protected Password (`:173`) and an empty history (`:156`). Test `theSaveWritesOneHiddenMarkedEntryInTheSaveGroupWithAProtectedPinAndNoHistory`. |
| R1.2 | The owner adds, views (Show 10 s), edits and deletes it in the Vault tab behind the tab door, in debug builds only | PASS (code), NEEDS-DEVICE (UI) | The section is drawn only from `EntrySection` (`VaultTab.kt:1196`, `BuildConfig.DEBUG && recovery != OfferNewVault`), which is reached only from `UnlockedState` (`:835`, under `LockState.Unlocked`, `:332-334`). The tab window is `FLAG_SECURE` (`:250`). Add/Change go through `DevicePinForm` → `VaultOps.saveDevicePin` (`:1253-1261`). Show goes through `VaultOps.revealDevicePin` → `DevicePinEntry.shown` (`VaultDevicePin.kt:92`, `VaultStore.kt:901`), `SHOW_MS=10_000L` (`VaultShow.kt:10`), and drops on lock, generation and ids (`VaultDevicePin.kt:72-77`). Delete asks first (`:146-163`). `ShowRulesTest` 6/6. |
| R1.3 | No agent list, fill, snapshot or resource reaches it | PASS | **Index:** `VaultIndex.kt:231` `entryOf` returns null for a marked entry, so `agentEntries` (`:120-123`, which also drops `hidden`) and `list_credentials` (`VaultController.kt:55`) never hold it. Group counts exclude it (`:223`). A stale index that lists it is rebuilt (`VaultSequence.kt:249-251`). **fillCheck:** one added line, `VaultFillCheck.kt:44` (numstat `1 0`). **VaultController.kt:** unchanged (`git diff --stat quick-261216-j18..HEAD` empty). **Login paths:** `VaultEdit.kt:80-81` `ordinary()` refuses a marked entry in `draftOf`, `edit` and `secretOf`. **Import:** preview, `TurnOnOnce.kinds`, `suggestApps` and the app map skip it (`VaultImport.kt:1090, 1323, 1357, 1606`). **Snapshot:** FSB's own windows are excluded (`WindowFilter.kt:11`, `OWN_PACKAGE`). `project/`, `bridge/`, `record/`, `safety/` and `act/` are unchanged by tr0. No other reader of the `fsb-phone-vault` prefs exists outside `vault/`. Tests: `neitherTheIndexNorAFillEverReachesAMarkedEntryEvenOneNamingTheAppWithItsHideFlagRemoved`, `aBinnedMarkedEntryIsListedNowhereAndALiveOneOnlyAsThePin`, `theLoginPathsRefuseTheMarkedEntryAndItsOwnShowReadsOnlyIt`. |
| R1.4 | Export keeps the hide flag | PASS | `DevicePinEntryTest.anExportKeepsTheHideFlagTheMarkerAndAProtectedPin` reopens a `VaultExport.write` file and asserts `BrowserHideEntry="true"`, `FSB_DevicePin="1"` and a protected Password. A merge or Replace import keeps no PIN history (`VaultImport.kt:1580`, `:1654`). |

## R2 and D1-D6: one locked-usable copy

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| R2.1 | One copy under `fsb.phone.lockpin.aes` in the `fsb-phone-vault` prefs, which backup and transfer exclude; key spec unchanged | PASS | `LockPinVault.kt:53` alias, `:58` `vault.lockpin`, `:465-466` `PhoneVault.PREFS` (`"fsb-phone-vault"`, `PhoneVault.kt:74`). `backup_rules.xml:7` and `data_extraction_rules.xml:26,40` exclude `fsb-phone-vault.xml`. `key()` (`:433-452`) is identical to plan 1's `987d9ef` apart from one comment word: AES-256/GCM, `setUserAuthenticationRequired(false)`, no `setUnlockedDeviceRequired`. |
| D1 | Written only by the owner's Save, switch-on, or "Use it anyway"; automatic runs only keep-equal or clear | PASS | The only `putString(LOCKPIN` in main is `LockPinVault.kt:275`, inside `armHeld`, reached only from `arm` (`:224-245`). `arm` is called only at `VaultSequence.kt:306` (`action == Save`, after `writeFile`) and `:318` (`Arm`/`Confirm`, read-only). Those actions are set only by `VaultOps.saveDevicePin` (`VaultStore.kt:915`, and only when `next != null`), `autoUnlockSwitched(on=true)` (`:329`) and `useDevicePinAnyway` (`:925`). Their only UI callers are the tab form (`VaultTab.kt:1256`), the D3 dialog (`:1274`) and the Settings Save bar (`SettingsTab.kt:95`, `ControlPanel.kt:161`). Confirm never writes (`LockPinVault.kt:263-271`). `keepOrClear` (`:175-187`) and `before` (`:194-209`) only keep or `remove`. Tests: `anAutomaticReconcileOnlyKeepsOrClearsAndNeverWrites`, `theOwnersSaveSetsTheCopyRightAfterTheWriteAndEveryOtherRunOnlyKeepsOrClearsIt`, `anImportNeverSetsTheCopy`. |
| D2 | Switch off clears it, and the copy exists only with the switch on | PASS | `SettingsTab.kt:89-95`: every save with the switch off calls `autoUnlockSwitched(false)`; off-to-on calls it with `true`. `VaultStore.kt:321-330`: off removes the copy on the calling thread and again on the vault thread, with no vault opened. `copyAllowed` (`:303-305`) = `BuildConfig.DEBUG && autoUnlock && VaultKeyWrap.secure`, and it gates `keepOrClear`, `before` and `arm` (`:847-856`). The wake gate also requires `autoUnlock` (`AndroidKeyguardUnlock.kt:53-54`). |
| D3 | Breaker resets only for a different PIN or Use it anyway; a trip keeps the copy | PASS | Exactly two `remove(TRIPPED)` in main, both in `armHeld`: `:268` (Confirm, only when the copy already `holds` the entry's PIN) and `:276` (Save, only when `before.known && !before.same && gen.trips == before.trips`, `:272-273`). `tripBreaker` (`:382-387`) only sets TRIPPED and moves `gen.trips`. No `resetBreaker` remains. Arm never resets. Tests: `theBreakerResetsOnlyForADifferentPinOrUseItAnyway` (both suites), `aTripDuringAnOwnersSaveIsNeverResetByIt`. |
| D4 | (not issued) | n/a | SUMMARY-2: "this pass's brief issued no D4". |
| D5 | No secure lock clears it | PASS | `VaultStore.screenLock` clears on every `false` (`:176`). `operationCipher` clears on `Blocked(KeyLost or NoScreenLock)` (`:229`, `lostKeyForgetsCopy` `:103-104`). The fill probe clears on `vault_needs_screen_lock` (`:749`). `copyAllowed` requires `secure` for every hook and arm. `tidy` at service start uses it too. |
| D6 | An unversioned or older copy is cleared | PASS | The writer marks `"v": 2` (`:402`) and AAD `fsb.phone.lockpin\nv2` (`:70`). `decode` rejects other versions (`:414`), so `has` and `use` read them as no PIN, and the wake gate refuses them with no change in `session/`. `tidy` (`:299-305`) removes any copy whose `v != 2`, run at service start (`PhoneAccessibilityService.kt:406` → `VaultStore.tidyDevicePin` `:337-340`). `keepOrClear` and `before` remove an undecodable copy. Plan 1 (`987d9ef`) and pre-fix plan 2 (`e93dacb`) both wrote no `"v"` and used AAD `v1`. Test `anUnversionedCopyIsNeverUsedAndIsCleared`. |
| CR-01 | Crash ordering: the copy is dropped before a changing write, the new copy is written right after, and the copy is dropped before reset or delete | PASS | `VaultSequence.kt:284-288`: `dropBefore`, and a null result stops the write. `:289-302` `writeFile`. `:305-306` `held = changed`, then `arm(Save)` **before** choices, index and legacy (`:307-338`). `VaultFile.save` takes the digest before the rename (`VaultFile.kt:198-201`). `VaultRecovery.startNew` (`:77`) and `reset` (`:105`) call `dropDevicePin()` first and stop on failure. `clearState` also removes `LOCKPIN` (`VaultStore.kt:539`). Test `aProcessDeathAnywhereInAChangeOrADeleteNeverLeavesTheOldPin` kills the process at 5 points × {change, delete} and asserts copy ∈ {null, file's PIN}. Also `aCopyThatCannotBeDroppedStopsTheWrite`, `anOwnersSaveWhoseWriteFailsLeavesNoCopy`, and the reset-order tests in `VaultRecoveryTest` and `VaultLockTest`. |
| R2.2 | One writer, one hook | PASS | One `putString(LOCKPIN` (above). One `ports.syncDevicePin(` (`VaultSequence.kt:357`), called once from the run's `finally` (`:344`), and only when `held` is set (the file opened). One `VaultFile.save(` caller (`VaultStore.kt:815`), reached only through `ports.writeFile` (`VaultSequence.kt:290`). Both `VaultSequence.run` call sites are in `VaultStore` (`:651`, `:687`). |
| R2.3 | No whole-vault decryption in the reconcile | PASS | `syncDevicePin`, `dropDevicePinBefore` and `armDevicePin` pass the database, not views, to `DevicePinEntry.pinFor(BuildConfig.DEBUG, db)` (`VaultStore.kt:847-856`). `pinOf(db)` (`DevicePinEntry.kt:86-94`) walks customData and decrypts one Password, and only for exactly one live marked entry. `keepOrClear` calls `pin()` only when a copy exists and decrypts (`LockPinVault.kt:183-184`, `:311-329`). The stale check uses `indexListsMarked(stored, opened)`, which reads ids only (`VaultSequence.kt:250`). Release builds decrypt nothing (`pinFor` `:97`). Test `theReadersAgreeWithTheViewsAndDecryptOnlyTheOnePin`. See the INFO note on the index rebuild. |
| R2.4 | Release builds never write it | PASS | `copyAllowed` requires `BuildConfig.DEBUG`. `arm` with `!allowed` removes the copy and answers NotArmed (`LockPinVault.kt:234-238`). `PhoneSettings.read` gives `autoUnlock = debug && ...` (`PhoneSettings.kt:115`), so a release Settings save only clears. The tab section and the unlock reconcile are `BuildConfig.DEBUG`-gated (`VaultTab.kt:301, 1196`). The Settings block is debug-only (`SettingsTab.kt:241`). |
| R2.5 | New vault, reset and a lost key clear the copy; a locked phone never does | PASS | Reset and new vault: above. Lost key: `operationCipher` (`:229`), `recoveryStep` (`:277`), `probeFill` (`:749`), and NoKey at the tab's unlock open (`reconcileDevicePin` `:715-720`, `noVaultForgetsCopy`). `DeviceLocked` is not in `lostKeyForgetsCopy`. Off-thread clears are generation-guarded (`forgetDevicePin` `:286-294` → `clearUnlessOwnerWroteSince`). Test `aQueuedRemovalNeverWipesACopyTheOwnerWroteAfterIt`. |

## R3: Settings has the switch and a status line only

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| R3.1 | Settings shows the switch, its hint and a status line; it has no PIN field and writes nothing | PASS | `SettingsTab.kt:296-298`: `Toggle(AUTO_UNLOCK)`, `Hint`, `LockPinRow()`. `LockPinRow.kt:40-63` reads `VaultStore.devicePinStatus` and draws Saved/Not saved plus one line. It has no text field, no `FLAG_SECURE` and no `LockPinVault` write (`ScreenCaptureTest` 5/5). The lines (`SettingsCopy`: `LOCK_PIN_ADD`, `LOCK_PIN_DISABLED`, `LOCK_PIN_OFF`, `LOCK_PIN_MANY`, `LOCK_PIN_UNUSABLE`, `LOCK_PIN_NOT_IN_USE`) come from `DevicePinStatus.blocks`, the same answer the tab uses (`DevicePinStatusTest` 4/4). |
| R3.2 | The PIN is typed twice in the Vault tab | PASS (code), NEEDS-DEVICE (UI) | `VaultForms.kt:259-305` `DevicePinForm`: two `SecretField`s (`:281`, `:286`). Save is enabled only when `devicePinForm(pin, again)` is Ok. `VaultStore.kt:1201-1205`: 4-16 ASCII digits and an equal second entry. Neither field filters its input, and both are cleared after a save and on dispose. Tests `theFormTakesThePinTwiceAndAMismatchSavesNothing` and `whileTypingTheFormSaysTheRuleOrTheMismatchAndNeverRewritesTheEntry`. |
| R3.3 | The wake gate is `debug && wakeForAgent && autoUnlock && valid copy && !tripped` | PASS | `AndroidKeyguardUnlock.kt:18-29, 53-54`, unchanged. `has` requires a decryptable v2 copy. |

## Plan-1 lockout safety (regression)

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| L1-L6 | One submission per wake; the breaker trips on every non-unlock exit; resets only per D3; clear-before-press; strict digit gating; settle before confirm | PASS | `git diff --stat 27b5b64..HEAD` and `987d9ef..HEAD` of `session/` are both **empty**, so the code plan 1's verification passed is byte-identical. Spot anchors: `ProtectedSessionController.kt:643, 656` (latch), `:530/543, :714/736` (trip on every non-ACTIVE exit after an attempt), `KeyguardAutoUnlock.kt:108-124` (all digits and clear found, cleared, baseline 0, then `onAttempt`), `:271, 297` (clickable `android.widget.Button` with one digit), `:143-151` (`SETTLE_MS` then one confirm). The only breaker reset sites are the two D3 lines in `vault/`. `ProtectedSessionControllerTest` 62/62, `KeyguardUnlockTest` 14/14. |

## Secrecy

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| S1 | The PIN never reaches the bridge, logcat, the recording, the audit log or the usage meter | PASS | Scanning the tr0 additions outside `session/` for `Log.`, `println`, `printStackTrace`, `AuditLog`, `UsageMeter.`, `EnvelopeCodec`, `Recorder` and `takeScreenshot` finds no code hits, only two prose comments. `session/`'s three `Log.d` calls are plan 1's PIN-free node metadata and are unchanged. `VaultScreenOps` (unchanged) logs nothing. The tab is `FLAG_SECURE`. A shown PIN's semantics are the label only (`VaultDevicePin.kt:127`). FSB's own windows are excluded from snapshots. `bridge/`, `record/` and `safety/` are untouched. |
| S2 | No new type prints the PIN | PASS | `FormCheck.Ok.toString() = "Ok"` (`VaultStore.kt:999`, test `theFormsAnswerNeverPrintsThePin`). `Shown.toString() = "Shown"` (`VaultShow.kt:16-18`). `DevicePinSaved(result, arm)`, `PinBefore(known, same, trips)`, `DevicePinUse`, `DevicePinHeld`, `LockPinState` and `EntryMode.DevicePin(id)` hold no PIN. `VaultIndex.devicePins` holds ids, and `devicePinUsable` one Boolean. `VaultInvalid("pin")` names the field, not the value. |

## Docs match the code

| Doc | Status | Spot-checked claims |
| --- | --- | --- |
| `README.md:309` | PASS | Typed twice in the Vault tab, hidden entry. The switch owns the copy, and no screen lock removes it. Only Save, switch-on or Use it anyway arms it. Imports and desktop edits read "not in use yet". One attempt per wake. Breaker and D3 wording. An older copy is dropped. Change-PIN guidance. |
| `docs/phone-capabilities.md` §Protected sessions | PASS | Four switches. "FSB types into that prompt only with Let the agent unlock ... on". The auto-unlock block matches D1/D2/D3/D5/D6 and the plan-1 guards. Links DEVICE-GAP. |
| `android/DEVICE-GAP.md` tr0 sections | PASS | D1-D6 and CR-01 bullets match the code paths above. Check 3's codes match `VaultController.kt:62,67` (`vault_empty` when `choices` is empty, else `vault_entry_unavailable`). Checks 7, 10 and 14 match `DevicePinStatus.blocks` and `SettingsCopy.lockPinLine`. "The wake path ... neither the revision nor its two review fix passes changed its code" holds: `session/` diff is empty. |

## Plan-2 frontmatter items superseded by the review-fix decisions (not failures)

PLAN-2's frontmatter predates review 2. These must_haves and patterns no longer match the code, on purpose. Their intent is verified under the D-rows above:

| PLAN-2 item | Now | Verified as |
| --- | --- | --- |
| Truth 4: "exactly one live marked entry ... writes the copy" on every run | D1: automatic runs only keep or clear | D1 PASS |
| Truth 6: "only a written Vault-tab save resets the breaker" | D3: a save of a different PIN, or Use it anyway | D3 PASS |
| Artifact `LockPinVault.kt` contains `fun sync(` | `keepOrClear` / `before` / `arm` | D1, CR-01 PASS |
| Artifact `VaultDevicePin.kt` contains `VaultOps.reveal(id)` | `VaultOps.revealDevicePin(id)` (2B IN-07) | R1.2, R1.3 PASS |
| Key link `if (BuildConfig.DEBUG) DevicePinSection(` | `BuildConfig.DEBUG && status.recovery != OfferNewVault` (2B WR-05) | R1.2 PASS |
| Key link `devicePinSaved` | `devicePin = DevicePinAction.Save` | D1 PASS |
| Key link via `VaultFile.views(db)` | `pinFor(BuildConfig.DEBUG, db)` (2A WR-07) | R2.3 PASS |

## Anti-patterns

| File | Line | Pattern | Severity | Note |
| --- | --- | --- | --- | --- |
| (all tr0-modified files) | - | `TBD` / `FIXME` / `XXX` / `TODO` / `HACK` / placeholder | none found | - |
| `session/KeyguardAutoUnlock.kt` | `MASK_GLYPHS` | U+26AB in a string literal | INFO | Plan 1's list of mask glyphs used to read the bouncer's entry field. A functional character, not an emoji in docs or logs. |
| `vault/VaultSequence.kt` | 249-251, 319-327 | a stale-index rebuild still builds full `VaultFile.views` | INFO | pn6's index mechanism, not the copy's reconcile. Plan 2 adds one trigger, `devicePinUnknown()`, which fires once per index written before pass 2. The copy's own path decrypts one Password (R2.3). |

## Human verification required (NEEDS-DEVICE)

All of these are in `android/DEVICE-GAP.md`'s tr0 list of 15 hand checks. Check 1 is the gate before anything runs unattended.

1. **Step 0, the real bouncer (check 1).** The owner watches the first real run on the S24 Ultra. The PIN lands, the phone unlocks, no wrong attempt is burned, and the node dump records the technique. One UI's node shapes cannot be checked off-device, and a wrong attempt cannot be undone.
2. **The Vault tab UI (checks 2, 5, 7, 10, 15).** The type-twice form, a pasted space, Show for 10 s and its drop on a tab lock, the screenshot refusal, the Use it anyway dialog, Not used for "12ab", why Add is hidden, and no section in a release build.
3. **Agent invisibility and an end-to-end wake (checks 3, 4, 8).** `list_credentials` and `fill_credential` through a live MCP client, a wake that unlocks with the call running, and KeePassXC plus desktop FSB after an export.
4. **Stale copies, imports, the switch, wipes, no lock, and upgrades (checks 6, 9, 11, 12, 13, 14).** These include the Android 11, 12-14 and 15+ Keystore differences and an install over plan-1 and plan-2 builds.

## Gaps summary

No code truth fails. R1, R2 with D1, D2, D3, D5 and D6 and the crash ordering, R3, plan 1's lockout safety and PIN secrecy all hold in the code and in 1290 passing JVM tests. The docs match the code, and tr0 touches no server code. D4 was never issued. What remains is device-only: the step-0 run on the real One UI bouncer (DEVICE-GAP check 1) and the hand checks 2 to 15.

---

_Verified: 2026-12-20T03:54Z_
_Verifier: Claude (gsd-verifier)_
