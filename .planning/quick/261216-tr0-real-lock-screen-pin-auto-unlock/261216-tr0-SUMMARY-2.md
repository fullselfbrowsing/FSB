---
quick_id: 261216-tr0
phase: quick-261216-tr0
plan: 02
status: incomplete  # a deep review and its fixes, the verification pass, and the on-device test still follow
subsystem: android-vault, android-shell, android-settings
tags: [keyguard, auto-unlock, pin, kdbx, vault-entry, browser-hide-entry, keystore, circuit-breaker, reconcile]
requires:
  - quick: 261216-tr0 plan 1
    provides: "LockPinVault (no-auth key fsb.phone.lockpin.aes, vault.lockpin, vault.lockpin.tripped), the wake path in session/, LockPinRow, the Let the agent unlock with the saved PIN switch"
  - quick: 261216-pn6
    provides: "the unlocked-device vault key, unprompted fills and tab operations, VaultScreenOps.operate, VaultSequence.run as the one open of the vault file"
provides:
  - "vault/DevicePinEntry.kt: the Lock screen PIN as one hidden .kdbx entry marked FSB_DevicePin=1 with BrowserHideEntry=true; pinOf / pinFor pick exactly one live entry of 4 to 16 ASCII digits"
  - "VaultIndex.devicePins and the marked-entry exclusion from entries and group counts; the stale-index rebuild; one added line in fillCheck"
  - "VaultPorts.syncDevicePin, called once in VaultSequence.run's finally for every run that opened the file; LockPinVault.sync as the copy's only writer, fail-closed"
  - "Copy clears: clearState (new vault, Forgot PIN, Delete vault), a lost key (operationCipher, recoveryStep, probeFill), the tab's unlock-time open with no vault key"
  - "Settings' LockPinRow as a status line only; SettingsCopy's Lock screen PIN words"
  - "shell/VaultDevicePin.kt and DevicePinForm: the Vault tab's Lock screen PIN section (add, Show 10 s, change, delete), debug builds only; the unlock-time reconcile in VaultTab"
affects: [the on-device step-0 on the S24 Ultra, the deep review of plan 2, any later vault-entry or keyguard work, README Safety, android/DEVICE-GAP.md]
tech-stack:
  added: []
  patterns:
    - "A secret that must work while the phone is locked lives in the vault as a hidden, marked entry, with one locked-usable copy reconciled from it"
    - "One reconcile hook in the finally of the single open path, instead of a call after each operation"
    - "Fail-closed copy writes: a copy that cannot be written is removed, never left old"
    - "Agent invisibility on three layers: the writer's hide flag, the index exclusion with a stale-index rebuild, and the fill check"
key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/DevicePinEntry.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/DevicePinEntryTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/LockPinVaultTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultImportTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultStatusTest.kt
    - android/DEVICE-GAP.md
    - README.md
    - .planning/quick/261216-tr0-real-lock-screen-pin-auto-unlock/261216-tr0-SUMMARY.md
decisions:
  - "The Lock screen PIN is one .kdbx entry titled Lock screen PIN, found by customData FSB_DevicePin=1 and hidden with BrowserHideEntry=true; FSB uses it only when exactly one live entry holds 4 to 16 ASCII digits (owner R1, P-01, P-02)"
  - "The locked-usable copy is reconciled by one call in VaultSequence.run's finally, for every run that opened the file, and cleared by clearState and by a lost key; a locked phone never clears it (owner R2, P-04, P-05)"
  - "Only a written Vault-tab save of the entry resets the circuit breaker, in the same commit as the copy (P-06)"
  - "The index's total keeps counting the entry, because Delete vault deletes it and the backup nudge counts everything; group counts leave it out (P-03)"
  - "Release builds never write the copy and show no section; a hidden entry there is removable only by Delete vault or a desktop edit plus Import with Replace (P-08)"
  - "The tab's unlock-time open also clears the copy when the phone has no vault key at all, so a copy saved through plan 1's Settings field cannot outlive the revision (Task 2 deviation)"
requirements-completed: [TR0-R1-PIN-ENTRY, TR0-R2-LOCKED-COPY, TR0-R3-SETTINGS-STATUS, TR0-SECRECY, TR0-CIRCUIT-BREAKER]
metrics:
  duration: 30min
  completed: 2026-12-19
---

# Quick task 261216-tr0 plan 2: the Lock screen PIN as a hidden vault entry, Summary

The phone's Lock screen PIN is now one `.kdbx` entry, marked `FSB_DevicePin=1` and hidden with `BrowserHideEntry=true`, that the owner adds, shows, changes and deletes in a debug build's Vault tab. One hook at the end of every vault open keeps plan 1's no-auth copy equal to that entry or absent, and Settings shows only the switch and a status line.

**Status: INCOMPLETE on purpose.** A deep code review with its fixes and a verification pass still follow, and the on-device test on the owner's S24 Ultra is still pending (DEVICE-GAP check 1, step 0). Do not mark complete until those land.

## For the owner

In a debug build, open the Vault tab and unlock it. A Lock screen PIN section sits above your saved logins and cards. Tap Add lock screen PIN, type your phone's PIN (4 to 16 digits) and save. Settings then reads Saved under Let the agent unlock with the saved PIN. Show displays the PIN for 10 seconds. Change opens a blank form, and Delete asks first. Agents never see the entry: it is never listed, never filled, and FSB on your computer hides it from its agents after an export. If you change your phone's PIN, change it in the Vault tab too. Until you do, the next unlock fails once and auto-unlock turns off; unlock with your PIN rather than your fingerprint, check the PIN, and save it again in the Vault tab. A PIN saved through the old Settings field is dropped the first time FSB opens the vault, or the first time you unlock the Vault tab if you have no vault yet, so add it again in the Vault tab.

## Performance

- **Tasks:** 3 of 3, one atomic commit each
- **Started:** 2026-12-20T02:10Z (2026-12-19 20:10 local, plan commit `f4962f4`)
- **Completed:** 2026-12-20T02:40Z (2026-12-19 20:40 local)
- **Duration:** about 30 min

## Task commits

1. **Task 1: the entry model and agent invisibility (R1)** — `cada50c` (feat)
2. **Task 2: the one reconcile hook, the clears, and Settings as status only (R2, R3)** — `1fbae49` (feat)
3. **Task 3: the Vault tab's section and form, the unlock-time reconcile, DEVICE-GAP and README** — `e93dacb` (feat)

Planning docs (this summary and the plan-1 summary's deviation update) are in a separate `docs` commit. No `Co-Authored-By` trailer on any commit.

## Test results

- `:app:testDebugUnitTest :app:assembleDebug checkForbidden`: BUILD SUCCESSFUL. **1258 tests, 0 failures, 0 errors, 1 skipped** (the pre-existing, unrelated `LanInteropTest`). Plan 1 ended at 1151. The forbidden scan is clean (12 needles), and the debug APK builds.
- Classes this plan touched: `DevicePinEntryTest` 11/11, `LockPinVaultTest` 19/19, `VaultSequenceTest` 40/40, `VaultImportTest` 52/52, `VaultSafetyTest` 31/31, `VaultTabSourceTest` 24/24, `VaultStatusTest` 6/6, `SettingsCopyTest` 15/15, `ScreenCaptureTest` 5/5, `KeyguardUnlockTest` 14/14, `ProtectedSessionControllerTest` 62/62.
- Task 3's verify command passed in full (exit 0). Its checks:
  - `session/`, `VaultKeyWrap.kt` and `VaultController.kt` are identical to `27b5b64`, and `VaultFillCheck.kt` gains exactly one line and loses none.
  - The section, the reconcile and the save are wired in `VaultTab.kt`, and `VaultDevicePin.kt` names neither `FLAG_SECURE` nor `LockPinVault`.
  - The DEVICE-GAP, README and SUMMARY wording is in place.
  - No commit carries a Co-Authored-By trailer, and the diff adds no emoji.
- Task 1's and Task 2's grep gates were re-run on the final tree, and both pass:
  - In `VaultSequence.kt`, `ports.syncDevicePin(`, `ports.writeFile(` and `sync(ports, ` are each one code line.
  - `VaultFile.save(` is one code line across main.
  - `putString(...LOCKPIN` appears once, in `LockPinVault.kt`.
  - `LockPinVault.sync(` and `LockPinVault.clear(` appear once each, in `VaultStore.kt` only.
  - The no-auth key spec is unchanged.

## Why one hook (P-04, P-05)

Every open of the vault file is a `VaultSequence.run`, reached only through `VaultStore.run` and `VaultStore.runUnprompted`. `VaultFile.save` has one caller, the ports' `writeFile`, which only `run` reaches. So one call to `ports.syncDevicePin(held, ownerSaved)`, the first statement of `run`'s `finally`, covers every operation:

- the tab's add, edit, delete, move, import, export, Show, draft and Load groups;
- a fill's open;
- the new unlock-time open.

A future operation that writes the file cannot miss it. `held` is the opened database until a write returns, then the written one. A run that never opened the file never reconciles, because it has nothing true to reconcile from. The call swallows `Exception`, `OutOfMemoryError` and `StackOverflowError`, so a failing reconcile never changes a run's outcome.

Clears happen where no file is opened (P-05):

- `resetPorts.clearState()` removes `vault.lockpin` in the same commit as the wrapped key and the index, for Start a new vault, Forgot PIN and Delete vault.
- A lost key posts `LockPinVault.clear` to the `fsb-vault` executor, so every write of the copy stays on that one thread. A version-2 key is lost when `operationCipher`'s step is `Blocked(KeyLost)`. For a version-1 key, `recoveryStep` gives any step but `None`, or `probeFill` answers `vault_key_invalidated`.
- A locked phone is `DeviceLocked`, never `KeyLost`, so it never clears the copy.
- The breaker is left alone by every clear.

## Plan-check items and how each landed

| Item | Landed as |
|---|---|
| W1, stale copy on a failed write | `LockPinVault.sync` removes `vault.lockpin` when `key()` or `encode` throws, and keeps `TRIPPED`. A corrupt existing copy is replaced, or removed when the key fails. Covered by LockPinVaultTest. |
| W2, guidance on stale copies | `LOCK_PIN_DISABLED` asks the owner to check that the PIN matches, never just to re-save it. `DEVICE_PIN_INTRO` says to change it in the tab too. README's third sentence and DEVICE-GAP checks 6, 9 and 11 also cover it. |
| W3, a version-1 loss through a fill | `probeFill` clears the copy on `vault_key_invalidated` (`lostFillForgetsCopy`), placed between `probeCode(` and `main.post { done(code) }`. |
| W4, a second guard | `fillCheck` refuses any marked entry as `Missing`. It is the one line `VaultFillCheck.kt` gains, and it is tested with the hide flag removed and the app named. |
| W5, self-contained tasks | Each task carried its own read_first list and interfaces. Task 3 ran from them alone. |
| I1, the fill code | DEVICE-GAP check 3: `vault_empty` when that app has no other visible login, else `vault_entry_unavailable`. |
| I2, the Compose String | `DevicePinForm`'s KDoc, DEVICE-GAP's known limits, and the note below. |
| I3, one closing output tag | Plan structure. |
| I4, comment-excluding gates | Every count gate and Kotlin source pin counts non-comment lines. |
| I5, no digit in a label | VaultTabSourceTest checks the eight label constants. `DEVICE_PIN_RULE` keeps its digits. |
| I6, one name | "Lock screen PIN" everywhere the owner reads it: entry Title, tab section, Settings row, README and DEVICE-GAP. Group counts exclude the entry, `total` keeps it and the docs say why, and the release limit is documented. |
| W-G, line-count gates | LockPinVaultTest pins and Task 2's verify, as above. |
| I-a | DEVICE-GAP check 11 and P-12: Android 12 to 14 against Android 15 and later. |
| I-b, I-c | Task 3's and Task 2's read_first lists. |
| I-d, a failed commit | `sync` removes the copy in its own commit when the commit writing a changed PIN answers false, and returns false. Tested with a wrapping `SharedPreferences`. |
| I-e | `AUTO_UNLOCK_HINT` says "lock screen PIN", never "real device PIN". |
| I-f | The stale-index check is under `runCatching`, so Export, Show and every other run never depend on it. |

## Deviations from plan

### Auto-fixed

**1. [Rule 2, missing critical functionality] The tab's unlock-time open also clears the copy when the phone has no vault key at all.** Found during Task 2.
- **Issue:** `reconcileDevicePin` is `runUnprompted(write = false)`. On a phone that has no stored vault key, a file with no key included, it fails with `NoKey` before any open, so the hook never runs. A copy saved through plan 1's Settings field would then outlive the revision as a PIN with no entry behind it, against R2 and P-11.
- **Fix:** `noVaultForgetsCopy(outcome)` is true only for `Failed(NoKey)`. On that outcome, `reconcileDevicePin` posts `forgetDevicePin`, so the plan-1 copy is dropped the first time the tab unlocks. No Keystore call decides it, so a locked phone never does.
- **Files:** `vault/VaultStore.kt`, with a table and a source pin in `LockPinVaultTest`.
- **Commit:** `1fbae49`.

**2. [Rule 1, a pinned count the feature changes] VaultSafetyTest's `StackOverflowError` catch count in `VaultSequence.kt` went from 3 to 4.** Found during Task 2.
- **Issue:** The private `sync` wrapper around `ports.syncDevicePin` swallows `StackOverflowError`, as `keep` does, so the file holds one more catch.
- **Fix:** The count and its comment were updated.
- **Commit:** `1fbae49`.

### Rule 1 test adjustments the plan named

- **VaultTabSourceTest** (Task 3, `e93dacb`): the `SecretField(` use count went from 3 to 4, `VaultCopy.DEVICE_PIN_SHOWN,` joined the heard list, and a new test pins the section, the form, the gating and the reconcile.
- **ScreenCaptureTest** (Task 2, `1fbae49`): the secure list is back to `TestLockActivity.kt, TestPinRow.kt, VaultTab.kt`. `LockPinRow.kt` names neither `FLAG_SECURE` nor `OutlinedTextField`, and calls neither `LockPinVault.sync` nor `LockPinVault.clear`.
- **KeyguardUnlockTest** (Task 2, `1fbae49`): the files allowed to name `LockPinVault` are `LockPinVault.kt`, `AndroidKeyguardUnlock.kt`, `LockPinRow.kt` and `VaultStore.kt`.
- **LockPinVaultTest** (Task 2, `1fbae49`): the `store` tests were rewritten as `sync` tests, adding the fail-closed cases, the one-writer source pins and the lost-key tables.
- **VaultImportTest** (Task 2): `ChoicePorts` has a no-op `syncDevicePin`, kept out of `calls`.

Task 3 itself made no deviation: the section, the form, the reconcile, the copy and the docs are as written. In the section, the Hidden from agents line is drawn with the existing `StatusBadge`, as `EntryRow` draws it, and the rows sit in the section's own `Panel` with a divider between them. Both reuse `ProductUi` and add no color.

## Known limits, carried or new

- **The Compose String (I2, carried from plan 1).** A Compose text field keeps the typed String, and one more String per keystroke, in heap state that nothing can zero before garbage collection. `DevicePinForm` drops its state after each save and when it closes, never saves it with the screen, and the save hands the value to kotpass's protected value. `DevicePinEntry.save` takes a `String` that the caller cannot zero.
- **The release-build hidden entry (P-08).** A release build never writes the copy and shows no section. A Lock screen PIN entry in a release build's vault, imported or left from a debug build, is listed nowhere. It can be removed only with Delete vault, or by editing an export in a desktop KeePass app and importing it with Replace.
- **`total` keeps the entry (P-03).** Delete vault's confirmation and the backup nudge count everything the file holds, the PIN entry included. Group counts and the owner's list leave it out.
- **A brief Keystore error removes the copy (I-d).** The reconcile fails closed: a key or encode that throws, or a commit that answers false, removes the copy. Settings can then read Not saved while the Vault tab still lists the entry, until the next vault open, such as locking and unlocking the tab, writes the copy again.
- **Stale copies (P-12).** A copy goes stale in four ways:
  - the owner changes the PIN in Android settings;
  - on Android 15 and later, the vault key survives when the lock is removed and set again;
  - on Android 12 to 14, a wake comes before FSB's next vault key step;
  - an Import with Replace brings in another phone's entry.

  Each is bounded by plan 1's breaker to one failed attempt. DEVICE-GAP checks 6, 9 and 11 cover them.
- **The plan-1 copy keeps working until it is dropped.** A copy saved through plan 1's Settings field still works until the first vault open, or the first unlock of the tab on a phone with no vault key, drops it.

## VERIFICATION.md

Plan 1's VERIFICATION.md lists a human item, "Owner-CONFIRM deviation: PIN ciphertext + breaker flag stored under reserved prefs keys ... NOT as a kdbx entry." This plan withdraws it. The owner answered it on 2026-12-19 by moving the PIN into a hidden, marked `.kdbx` entry, and the prefs now hold only its locked-usable copy. VERIFICATION.md itself was left as it is, as the plan says. The plan-1 SUMMARY marks deviation 2 "Withdrawn on 2026-12-19 by plan 2", scopes deviation 1, the no-auth key, to the copy, and its "For the owner" section now says the PIN is saved in the Vault tab. The step-0 on-device item stands.

## On-device

Nothing was run on a phone. No app was run, nothing was installed, and no emulator or `adb` was used. DEVICE-GAP's tr0 section lists the 12 checks, and check 1, the owner watching the first real-bouncer run on the S24 Ultra, is the gate before the feature runs unattended.

## Self-Check: PASSED

The created files (`vault/DevicePinEntry.kt`, `shell/VaultDevicePin.kt`, `DevicePinEntryTest.kt` and this summary) exist on disk, and the three task commits (`cada50c`, `1fbae49`, `e93dacb`) are in the branch history. The status stays `incomplete`: the deep review, the verification pass and the on-device test are still pending.

## Review 2 fixes, pass 1

Pass 1 of 2 (2026-12-19) fixed the correctness of the locked-usable copy, the only thing auto-unlock types into the owner's real One UI lock screen. Every change fails closed. When FSB is unsure, it removes the copy, and the owner recovers by saving again. It never keeps or writes a PIN that may be wrong. The status stays `incomplete`: fix pass 2, the verification pass and the on-device test still follow.

### Commits

| Commit | What it fixed |
|---|---|
| `48acb79` | 2A WR-01: `VaultFile.save` takes the digest before the rename |
| `dd88783` | 2A WR-07, 2B WR-01: the marked-entry readers walk customData and ids only, and decrypt one Password |
| `a537c88` | The core of this pass (detail below) |
| `ecc058d` | D1, D2, D6, 2A IN-02, 2B WR-03 (detail below) |
| `36af24a` | D3, 2A WR-04: the Vault tab's Use it anyway dialog |
| `1fcc5e2` | 2B WR-06, 2A IN-04: import handling of the marked entry |
| `e00d5d8` | 2B IN-08: the Recycle Bin index test |
| `63ae57a` | A KDoc correction in `LockPinVault.kt` |

The core commit, `a537c88`, covers 2A CR-01, WR-02, WR-04, WR-05, WR-06, IN-01, IN-03, IN-06 and WR-08, together with D1, D3, D5 and D6. It adds:

- the write-ahead drop;
- owner-only writes;
- the D3 breaker rules;
- the version mark;
- the generations;
- the copy drop before a vault is deleted.

The settings commit, `ecc058d`, wires the switch to the copy, adds the service-start tidy, and shows a tripped breaker first in Settings.

No commit carries a Co-Authored-By trailer.

### Decisions

- **D1, fixed** (`a537c88`, `ecc058d`).
  - Only `LockPinVault.arm` writes the copy, and only the run's owner actions reach it:
    - `DevicePinAction.Save`, the Vault tab's written save;
    - `Arm`, the switch turned on, as an unprompted read-only open from Settings' save;
    - `Confirm`, Use it anyway, which never writes a copy.
  - Every other run only keeps or clears the copy. That covers fills, the tab's unlock-time open, imports, deletes, edits, moves and every read. Two paths do this:
    - the finally's keep-or-clear, `LockPinVault.keepOrClear` through the one `ports.syncDevicePin(` call;
    - the write-ahead `LockPinVault.before`.
  - An imported or desktop-edited PIN is armed only after the owner saves it in the tab or turns the switch on.
  - `putString(...LOCKPIN` still appears once in main, in `LockPinVault.kt`.
  - The run keeps exactly one `ports.syncDevicePin(` call, first in its finally.
- **D2, fixed** (`ecc058d`, with the gate in `a537c88`).
  - The copy may exist only when `copyAllowed` holds: a debug build, `PhoneSettings.read(context).autoUnlock`, and `VaultKeyWrap.secure(context)`. Every keep-or-clear, write-ahead drop and arm checks it, so with the switch off nothing writes the copy.
  - A Settings save with the switch off calls `VaultStore.autoUnlockSwitched(on = false)`. That clears the copy at once on the saving thread, and again on the vault thread behind any run in flight. No vault is opened.
  - Turning the switch off and on never resets the breaker.
- **D3, fixed** (`a537c88`, `36af24a`).
  - A trip keeps the copy. No new hash is stored.
  - A save of a PIN that differs from the copy kept at trip time resets the breaker, in the same commit as the copy.
  - A save of the same PIN keeps the breaker and answers `PinArm.FailedBefore`. The tab then says "This is the PIN that failed to unlock your phone last time…", asks the owner to check it matches the lock screen, and offers Use it anyway.
  - Use it anyway resets the breaker only while the copy already holds the file's one valid entry.
  - A save with no copy of this version to compare against also keeps the breaker, as fail-closed. That happens when the switch was off, the entry was deleted, the copy was removed by an earlier fail-closed path, or an older build wrote it. The run answers `PinArm.Tripped`, and the tab says FSB can't tell whether this is the PIN that failed.
- **D4**: this pass's brief issued no D4.
- **D5, fixed** (`a537c88`). Every `false` from `VaultStore.screenLock` clears the copy. That covers the key step, the update cipher, the fill probe and the tab's status read. In addition:
  - `lostKeyForgetsCopy` also clears on `NoScreenLock`.
  - `lostFillForgetsCopy` also clears on `vault_needs_screen_lock`.
  - `copyAllowed` requires a secure lock, so every hook and arm drops the copy without one.
  - A throw from `isDeviceSecure` is not an answer and clears nothing at the observation points. Inside `copyAllowed` it counts as no lock.
- **D6, fixed** (`a537c88`, `ecc058d`). The writer marks the copy inside the copy itself, not under a separate `vault.lockpin.v` key:
  - its JSON carries `"v": 2`;
  - its ciphertext is bound to the AAD `fsb.phone.lockpin\nv2`.

  A separate key would wrongly vouch for a copy that an older build later wrote over. The AAD binding cannot be inherited, and forging `"v": 2` onto a plan-1 copy still fails to decrypt (tested).

  A copy without the mark reads as no PIN in `has` and `use`, so the wake gate refuses it without any change in `session/`. It is removed at the first keep-or-clear, write-ahead drop or arm. It is also removed at service start: `PhoneAccessibilityService.onServiceConnected` gains one line, `VaultStore.tidyDevicePin(this)`, which runs on the vault thread and opens no vault. This closes 2A IN-01.

### Review 2A (correctness of the copy)

- **CR-01, fixed** (`a537c88`).
  - Before `ports.writeFile`, `ports.dropDevicePinBefore(changed)` keeps the copy only when it already holds the PIN being written. Otherwise it removes the copy in its own commit. A copy that could not be removed returns null, and the run stops with OpError before writing. This one point is where the pass deliberately departs from P-04's "the reconcile never changes how a run ends": it costs a save, never a copy and file that disagree.
  - Right after `writeFile` returns, an owner's Save writes the new copy. This happens before the import choices, the index and the legacy entries.
  - `VaultRecovery.reset` and `startNew` call a new `dropDevicePin()` port first, before the file or the key is deleted, and stop if it fails. `clearState` still removes the copy as well.
  - Tests:
    - `VaultSequenceTest.aProcessDeathAnywhereInAChangeOrADeleteNeverLeavesTheOldPin` lets the process die, as an uncaught Error, at five points: the drop, after the file write, the arm, the index commit, and the finally. It covers both a PIN change and a delete. In every case the copy holds the file's PIN or nothing, never the old PIN.
    - `aCopyThatCannotBeDroppedStopsTheWrite`.
    - The reset ordering tests in `VaultLockTest` and `VaultRecoveryTest`.
- **WR-01, fixed** (`48acb79`). The digest is computed before `renameTo`, so nothing that can throw runs after the rename. A source pin was added to `VaultFileTest`.
- **WR-02, fixed by D1.** Imports, desktop edits and the deletion of one of two entries can only keep or clear the copy.
- **WR-03, deferred to fix pass 2.** That pass owns the form's confirm field.
- **WR-04, fixed by D3.** Re-saving the PIN that failed no longer resets the breaker, and the tab asks first.
- **WR-05, fixed by D5.**
- **WR-06, fixed** (`a537c88`).
  - `forgetDevicePin` clears inline when it already runs on the vault thread.
  - From any other thread it queues `clearUnlessOwnerWroteSince` with the owner generation it read. A removal queued before an owner's write therefore never wipes that write. An owner's write checks the screen lock itself, so this guard cannot keep a copy across a removed lock.
  - `reconcileDevicePin` now decides and clears for NoKey in `runUnprompted`'s new `settle` hook. That hook runs on the vault thread before `main.post`.
- **WR-07, fixed** (`dd88783`, `a537c88`).
  - `DevicePinEntry.ids/markedIds/indexListsMarked/pinOf(db)` walk the tree by customData. `pinOf` decrypts only the one live marked entry's Password, and only after exactly one live marked entry is found.
  - The stale-index check, `DevicePinEntry.save` and every copy port use these readers. No `VaultFile.views(` call remains on the copy's path.
  - The entry is decrypted only when there is a copy to compare, or when an owner's action writes one. A release build decrypts nothing.
  - The digits are zeroed by `LockPinVault`.
  - Known limit: kotpass's `EntryValue.Encrypted` hands its value out only as a String, so that one PIN String is left to the garbage collector.
- **WR-08, fixed.** The tests that pin the copy's safety properties:
  - the CR-01 death points;
  - a write that fails or runs out of heap leaving no copy;
  - an arm whose prefs commit answers false leaving no copy, with any breaker it took off put back (`FirstCommitFails` with both a Save and an Arm);
  - a drop that cannot commit stopping the write;
  - imports never setting the copy and dropping a changed one, through both `VaultSequenceTest` (real LockPinVault rules over MemoryPrefs) and `VaultImportTest` (`ChoicePorts`, whose arm fails the test if an import ever reaches it);
  - switch-off clearing, and switch-on writing only from one valid entry;
  - the D3 matrix;
  - the trip-during-save interleave;
  - queued removals against owner writes;
  - an unversioned copy cleared four ways;
  - the Settings save wiring, tested behaviourally with an injected switch action.
- **IN-01, fixed by D6.**
- **IN-02, fixed** (`ecc058d`). `SettingsCopy.lockPinLine(saved, tripped, on)` shows the breaker's line first, whatever the copy and the switch say. With the switch off it then says FSB keeps no copy.
- **IN-03, fixed** (`a537c88`). The unguarded `resetBreaker` is gone. A source pin checks that main has no `resetBreaker(` and exactly two `remove(TRIPPED)` lines, both in `LockPinVault.armHeld`: Use it anyway and a save's reset.
- **IN-04, fixed** (`1fcc5e2`). A merge keeps no history on a marked entry, whether it is held or incoming, and a new marked entry comes in with none.
- **IN-05, deferred to fix pass 2.** That pass owns the invalid-entry status and the Conflict sentence.
- **IN-06, fixed** (`a537c88`).
  - `tripBreaker` moves the trip generation under the same lock as the arm.
  - A save resets the breaker only when no trip landed between its write-ahead read and its commit.
  - A trip during a save therefore leaves the breaker on: FailedBefore for the same PIN, Tripped for a different one.
- **IN-07, deferred to fix pass 2.** That pass owns the form input and its confirm field.

### Review 2B (agent invisibility, secrecy, the tab)

- **WR-01, fixed** (`dd88783`), as 2A WR-07.
- **WR-02, deferred to fix pass 2** (the `toString` redaction).
- **WR-03, fixed by D2** (`ecc058d`). Turning the switch off removes the copy. A copy written before the switch was turned off cannot survive it: the vault thread's second removal runs behind any run in flight, and every later hook re-reads the switch.
- **WR-04, deferred to fix pass 2** (docs).
- **WR-05, deferred to fix pass 2** (the invalid-entry status).
- **WR-06, fixed** (`1fcc5e2`).
  - Marked entries are skipped in `Preview.of`'s agent-usable and no-app counts, in `TurnOnOnce.kinds`, in `suggestApps` and in the app map.
  - A merge keeps no history on them.
  - Tested with the hide flag removed and the title matching an app label: the preview, the suggestions, the app map, TurnOnOnce, the rebuilt index (devicePins only) and three merge directions.
- **IN-01, IN-02, IN-03, IN-09, IN-10: deferred to fix pass 2** (docs, wording and constants).
- **IN-04 and IN-05: deferred to fix pass 2** (the Conflict sentence and the confirm field).
- **IN-06, fixed in passing** (`ecc058d`). `LockPinRow` reads through `VaultStore.devicePinStatus` on the vault thread. It reads again on each resume, when the saved switch changes, and when `VaultStore.devicePinChanged` moves after the switch's clear or arm.
- **IN-07, deferred.** Making edit, draft, Show and delete refuse a marked entry is defense in depth outside this pass's list. Only the tab reaches them, with ids from the index.
- **IN-08, partly fixed.**
  - The Recycle Bin case is covered (`e00d5d8`): a binned marked entry, even unhidden and naming an app, is in neither the entries nor devicePins.
  - The import path is tested (`1fcc5e2`).
  - A runtime test for the Show timer and the lock drop is deferred.

### Unchanged, as the brief requires

- The wake path is byte-identical: `session/AndroidKeyguardUnlock.kt`, `KeyguardAutoUnlock.kt` and `ProtectedSessionController.kt` (`git diff a6625ad -- android/app/src/main/java/com/fullselfbrowsing/phone/session` is empty).
- `VaultKeyWrap.kt` (`fsb.phone.vault.key`), `VaultController.kt` and `VaultFillCheck.kt` are unchanged.
- The no-auth key's spec is unchanged.
- No new code logs, audits, meters or bridges anything.

### Known limits this pass adds

- **The D3 wording in one rare path.** The owner saves a different PIN while the switch is off. Turning the switch on then writes that PIN as the copy, with the breaker still on. A later re-save of the same PIN says "This is the PIN that failed last time", which is not literally so. The outcome is still fail-closed: the breaker stays on until Use it anyway.
- **Switch-on needs an updated vault.** Turning the switch on over a version-1 vault, or with no vault key, writes no copy, because the unprompted open answers UpdatePending or NoKey. The tab's own save, which may prompt, still arms it.
- **The generations live in memory.** They restart with the process. A process death in the middle of an operation is covered by the write-ahead drop instead.
- **The docs are out of date.** DEVICE-GAP, the README and `docs/phone-capabilities.md` still describe plan 2's behaviour: the reconcile writing the copy, and every owner's save resetting the breaker. Fix pass 2 owns the docs.

### Test results

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug checkForbidden --rerun-tasks`: **BUILD SUCCESSFUL**. 1273 tests, 0 failures, 0 errors, 1 skipped (the pre-existing `LanInteropTest`). The debug APK builds and the forbidden scan is clean.
- Classes this pass touched:

| Class | Passed |
|---|---|
| `LockPinVaultTest` | 21/21 |
| `VaultSequenceTest` | 46/46 |
| `DevicePinEntryTest` | 13/13 |
| `VaultImportTest` | 54/54 |
| `VaultSafetyTest` | 31/31 (the `StackOverflowError` catch count in `VaultSequence.kt` went from 4 to 6 for the two new wrappers) |
| `VaultRecoveryTest` | 8/8 |
| `VaultLockTest` | 28/28 |
| `VaultFileTest` | 12/12 |
| `SettingsCopyTest` | 16/16 |
| `VaultTabSourceTest` | 25/25 |
| `ScreenCaptureTest` | 5/5 |
| `KeyguardUnlockTest` | 14/14 |

### On-device

Nothing was run on a phone. No app was run, nothing was installed, and no emulator or `adb` was used. The DEVICE-GAP checks still stand. This pass adds these things for the owner to watch on the S24 Ultra:

1. After installing this build over a plan-1 or plan-2 build, Settings reads Not saved until the PIN is saved in the Vault tab, or the switch is turned on.
2. Turning the switch off reads Not saved with the "keeps no copy" line.
3. After a forced failed unlock, re-saving the same PIN shows the Use it anyway dialog, and auto-unlock stays off until the owner chooses it.

## Review 2 fixes, pass 2

Pass 2 of 2 (2026-12-19) fixed the PIN form, the secrecy hygiene, the status wording and the docs. Pass 1's copy rules are untouched: one writer of the copy, one hook, D1 to D6, the write-ahead drop, the unchanged wake path, and pn6's vault key and fill code. `git diff 100c84a -- android/app/src/main/java/com/fullselfbrowsing/phone/session` and the same diff of `VaultFillCheck.kt`, `VaultKeyWrap.kt`, `LockPinVault.kt` and `VaultController.kt` are empty. The status stays `incomplete`: the verification pass and the on-device test still follow.

### Commits

| Commit | What it fixed |
|---|---|
| `fa1c507` | 2A WR-03, 2A IN-07, 2B IN-05: the form takes the PIN twice and never rewrites a paste |
| `238090d` | 2B WR-02: `FormCheck.Ok` names no value |
| `ca7f172` | 2B IN-07: the saved logins' draft, edit and Show refuse the marked entry |
| `e09e6f6` | 2B WR-05, 2B IN-04, 2A IN-05: one status answer for the tab and Settings, why Add is hidden, the Add-conflict sentence |
| `1498b3c` | 2B IN-08, IN-09, IN-10: one Show time, Show's rules as pure functions with a runtime test, the KDoc corrected |
| `77086cf` | 2B IN-03, and Settings' hint for D2 |
| `675365e` | 2B WR-04, IN-01, IN-02: `docs/phone-capabilities.md`, the README and DEVICE-GAP |
| `d818779` | The two review artifacts, REVIEW-2A.md and REVIEW-2B.md |

No commit carries a Co-Authored-By trailer.

### Review 2A (the copy), the findings pass 1 deferred

- **WR-03, fixed** (`fa1c507`). The form has a second masked field, "Enter it again". Save is enabled only while `VaultEntryRules.devicePinForm(pin, again)` is Ok: both hold the same 4 to 16 ASCII digits. A mismatch says "PINs do not match" (`VaultCopy.PINS_DIFFER`) and saves nothing; the save runs the same check again. Both fields are cleared after each save and in `onDispose`.
- **IN-05, fixed** (`e09e6f6`), with 2B WR-05 below.
- **IN-07, fixed** (`fa1c507`). Neither field filters or cuts what was typed or pasted. `VaultEntryRules.devicePinTyping(pin, again)` says the rule, "Enter 4 to 16 digits.", for anything but ASCII digits or more than 16 of them in either field, "PINs do not match" once the second entry can no longer become the first, and the rule again for two equal entries too short to be a PIN. Tested as a table in `DevicePinEntryTest`, including a paste with a space and Arabic-Indic digits.

### Review 2B (invisibility, secrecy, the tab)

- **WR-02, fixed** (`238090d`). `FormCheck.Ok.toString()` is "Ok" for every payload, so the form's PIN, and a login's or card's input, never prints in a log line, a crash report or an assertion message. Equality still compares the value. The other new type that can hold the PIN, `Shown` (below), also names no value. `PinBefore` and `DevicePinSaved` hold no PIN. Tested in `DevicePinEntryTest.theFormsAnswerNeverPrintsThePin`.
- **WR-04, fixed** (`675365e`). `docs/phone-capabilities.md#protected-sessions` names the fourth switch and no longer says FSB never types into the lock screen. A new block describes auto-unlock: debug only and off by default, the PIN in the Vault tab and hidden from agents, the one locked-usable copy kept only while the switch is on, owner-only arming, one attempt per wake, and the breaker with Use it anyway. It links DEVICE-GAP's tr0 section.
- **WR-05, fixed** (`e09e6f6`).
  - The index keeps one Boolean, `devicePinUsable`: true only for exactly one live marked entry of 4 to 16 ASCII digits, as `pinOf` would type it. It is computed from the views the index build already has, so nothing more is decrypted, and it is never a value. An index that lists a PIN without it, as every earlier plan-2 index does, is stale, so the next vault open rebuilds it. That clause is the only change to `VaultSequence.kt`.
  - `DevicePinStatus` (new, pure) turns the index's ids and Boolean into `DevicePinHeld` (None, Usable, Unusable, Many) and, with the copy's side (`DevicePinUse`: copy, breaker, switch), lists every reason FSB will not type the PIN, most urgent first: Tripped, SwitchOff, Many, Unusable, NoPin, NotInUse.
  - The Vault tab's entry reads Saved only for Usable, else "Not used", and the section shows each reason in its own words: "FSB can’t use this PIN. Change it to 4 to 16 digits.", the more-than-one warning, the breaker, the switch off in Settings, or "Not in use yet". The section is hidden while the vault's key is lost.
  - Settings reads Saved for the same state the tab's entry reads Saved, and its line is the first of the same reasons, worded for Settings. It never says "Add your lock screen PIN" while the vault holds one.
  - `DevicePinStatusTest` walks every combination of held, copy, breaker and switch, and asserts that Settings' line is the first reason, that the tab shows the same reason, and that the two Saved words agree.
- **IN-01, fixed in the docs** (`675365e`). DEVICE-GAP's known limits say debug builds are `debuggable`: anything on the paired Mac that can run `adb`, the agent's terminal included, can read the vault's prefs and file with `run-as` or attach a debugger, and the copy's key decrypts with no one present, so "agents never reach the entry" holds for the MCP tools and the bridge only. The build is not changed: the feature exists only in debug builds, by the owner's choice.
- **IN-02, fixed** (`675365e`). DEVICE-GAP now says Android 11 (API 30) is unchecked; every way a release build's entry can be removed (Delete vault, Forgot PIN, Start a new vault, a Replace import without it, an edited export); that a release build's export still carries the PIN entry; that the unlock-time open can rebuild the index and keep or clear the copy; and that an older index is rebuilt only at the next open, while `list_credentials` stays safe through the hide flag and the fill check.
- **IN-03, fixed** (`77086cf`). The tab's intro says FSB types the PIN "if Let the agent unlock with the saved PIN is on in Settings". Settings' `LOCK_PIN_HINT` says the copy that works while locked is kept only while the switch is on (D2).
- **IN-04, fixed** (`e09e6f6`). An Add answering Conflict says "A lock screen PIN is already saved. To use a different one, change it." (`VaultCopy.DEVICE_PIN_EXISTS`), through a `conflict` parameter of the tab's `edited`; every other form keeps `VaultCopy.CONFLICT`. While one PIN is saved, the section says "FSB keeps one lock screen PIN, so Add is hidden while one is saved. To use a different PIN, change this one."
- **IN-05, fixed** (`fa1c507`), as 2A WR-03.
- **IN-06**: fixed in pass 1. This pass keeps the row's re-reads on resume, on the saved switch and on `devicePinChanged`. The row now also reads the index's held state on the vault thread.
- **IN-07, fixed** (`ca7f172`). `VaultEdits.draftOf`, `edit` and `secretOf` treat a marked entry as gone, even with its hide flag removed, so that path never reads, rewrites or historises the PIN. The section reads the PIN through a new `VaultOps.revealDevicePin(id)` → `DevicePinEntry.shown(db, id)`, which answers only for a live marked entry and decrypts that one Password. **Delete is not refused** in `VaultOps.delete`. It is the section's own delete. Deleting the entry only stops auto-unlock, since the write-ahead drop removes the copy, and never reads or arms a PIN. Refusing it there would also re-route pass 1's CR-01 death-point tests, which delete the entry through it.
- **IN-08, fixed as far as the JVM allows** (`1498b3c`). Show's hold and drops are pure: `ShowRules.hideAfter` (wait `SHOW_MS`, then hide) and `ShowRules.stays` (Unlocked, in the generation the value was read in, and still listed). `ShowRulesTest` runs them on the JVM:
  - the hold asks for exactly 10 000 ms and then hides;
  - a hold cancelled first, as a composable effect is on a new value or on leaving, never hides;
  - the real `delay` path is still holding after 200 ms;
  - a lock, a lock followed by an unlock, and the entry leaving the list each drop the value;
  - the section's sequence step by step.

  What stays source-pinned is the Compose wiring that calls them: `LaunchedEffect(shown)`, `LaunchedEffect(lock, ids, shown)` and `DisposableEffect(Unit) { onDispose { shown = null } }`. It needs a Compose runtime test, and neither Robolectric nor a Compose UI test is in the stack.
- **IN-09, fixed** (`1498b3c`). The section's drop effect now checks the lock generation the value was read in, whenever the lock state, the ids or the value move, and the KDoc says exactly when a value is dropped. The list's KDoc no longer claims a generation drop while a value is shown.
- **IN-10, fixed** (`1498b3c`). One `internal const val SHOW_MS = 10_000L` in `shell/VaultShow.kt`, used by the list and the section through `ShowRules.hideAfter`. A test checks it is 10 000 ms, and that no shell file holds `delay(10_000)` or a second `SHOW_MS`.

### Decisions this pass made

- **Settings' Saved follows the vault, not the copy.** R3's words are kept: Saved, Not saved, add it in the Vault tab, turned off after a failed unlock. Saved now means the vault holds the one PIN FSB would type. That is the same state the tab's entry calls Saved, so the two never contradict each other. Whether the copy is there, and why not, is the line under it.

  This changes what pass 1's on-device items 1 and 2 show:
  - After an update over a plan-2 build, Settings reads Saved with "Not in use yet. To use it, save it again in the Vault tab."
  - With the switch off, Settings reads Saved with the "keeps no copy" line.

  Over a plan-1 build, which has no entry, Settings still reads Not saved. DEVICE-GAP checks 11 and 14 say this.
- **The copy's side is read for the tab off the vault thread.** The tab reads it on its status load, on the IO thread like every other status reader, and only in a debug build. Every operation's reload and the unlock-time reconcile's reload read it again. Settings still reads it on the vault thread.

### Known limits this pass adds

- An index that does not list the PIN yet, beside a copy that is there, reads Saved in Settings while the tab still draws Add. This happens only after an index commit failed, and the next vault open, the tab's unlock included, rebuilds the index.
- The tab's "Not in use yet" can trail a run in flight by one reload, because the tab reads the copy on its own status load.
- Settings now asks the vault's recovery read once per status read. On a lost key that read clears the copy, as every other recovery read has since plan 2.

### Test results

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug checkForbidden --rerun-tasks`: **BUILD SUCCESSFUL**. 1290 tests, 0 failures, 0 errors, 1 skipped (the pre-existing `LanInteropTest`). The debug APK builds, and the forbidden scan is clean (12 needles).
- Classes this pass added or touched:

| Class | Passed |
|---|---|
| `DevicePinEntryTest` | 18/18 |
| `DevicePinStatusTest` (new) | 4/4 |
| `ShowRulesTest` (new) | 6/6 |
| `VaultSequenceTest` | 47/47 |
| `VaultStatusTest` | 7/7 |
| `VaultTabSourceTest` | 25/25 |
| `SettingsCopyTest` | 16/16 |
| `VaultEditTest` | 13/13 |
| `LockPinVaultTest` | 21/21 |
| `VaultImportTest` | 54/54 |
| `VaultSafetyTest` | 31/31 |
| `ScreenCaptureTest` | 5/5 |
| `KeyguardUnlockTest` | 14/14 |

### On-device

Nothing was run on a phone. No app was run, nothing was installed, and no emulator or `adb` was used. DEVICE-GAP's tr0 section now lists 15 hand checks. Check 1, the owner watching the first real-bouncer run on the S24 Ultra, is still the gate. These checks are new or changed in this pass:

- check 2: the type-twice field, a pasted space, and Show dropping on a lock;
- check 5: the D3 dialog;
- check 9: an import never arms;
- check 10: an unusable entry;
- check 11: the switch, D2;
- check 13: no screen lock, D5;
- check 14: an older build's copy, D6;
- check 15: why Add is hidden, and a release build's export.

## Review 3 fixes (device-fix review, 2026-12-21)
- CR-01 (blocker): the OK/confirm key is now pressed only when the entry field POSITIVELY reports the full-length PIN
  (new `entryHoldsFullPin`: requires a non-null progress count equal to baseline+size). A masked field exposing no
  count no longer submits blind — such a device falls back to a manual unlock. On the S24 the field exposes a count
  (six dots), so the earlier successful run was genuinely verified and its behaviour is unchanged.
- WR-01 (secrecy): the widened debug dump now logs only the resource id and node metadata (class/role/bounds/
  clickable/enabled), never a label/text/contentDescription, so a masked entry's length and private lock-screen text
  (notifications, contacts) can no longer reach logcat. `safeLabel` removed.
- WR-03/IN-01/IN-02: the entry-time matcher's safety rests on ten-distinct + clickable + exactly-one-enclosed-digit,
  independent of the progress count; the per-digit count check remains a secondary net where a count is exposed.
- Full suite after the fixes: 1291 tests, 0 failures, 1 pre-existing skip; APK builds; checkForbidden clean.
