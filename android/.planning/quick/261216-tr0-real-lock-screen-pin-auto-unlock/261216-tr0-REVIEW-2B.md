---
phase: quick-261216-tr0
plan: 02
slice: B (agent invisibility, secrecy, the Vault tab's Lock screen PIN section)
reviewed: 2026-12-20T02:54:01Z
depth: deep
diff: f4962f4..a6625ad (code commits cada50c, 1fbae49, e93dacb), .planning excluded
files_reviewed: 27
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/DevicePinEntry.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/LockPinVault.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowFilter.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/DevicePinEntryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultStatusTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
  - android/DEVICE-GAP.md
  - README.md
  - docs/phone-capabilities.md
findings:
  critical: 0
  warning: 6
  info: 10
  total: 16
status: issues_found
---

# Quick task 261216-tr0, plan 2, slice B: Code Review Report

**Reviewed:** 2026-12-20T02:54:01Z
**Depth:** deep (call chains traced from every agent entry point into the vault)
**Files reviewed:** 27 (19 source, 5 test, 3 docs)
**Status:** issues_found

The review was read-only. No source was changed, Gradle was not run, and nothing was installed.

## Summary

I traced every way an agent reaches the vault:

- `VaultController.handle` for `mcp:list-credentials`, `mcp:fill-credential`, `mcp:list-payments` and `mcp:use-payment-method`.
- The fill's `runUnprompted` and `fillCheck`.
- Snapshot and observation reads through `WindowFilter` (FSB's own package is dropped, and the debug build has no `applicationIdSuffix`).
- Screenshots and recordings, blocked by the Vault tab's `FLAG_SECURE`, with the agent refused through `VaultSurface.visible`.
- Accessibility events (`onAccessibilityEvent` forwards no event text).

I found no path that puts the marked entry's value, title, username, app or id into an agent's answer:

- `VaultIndex.entryOf` drops every marked entry, Recycle Bin included. `agentEntries` therefore never holds it, and the fill resolves its id only from `agentEntries`.
- `fillCheck` refuses a marked entry before it classifies the entry.
- The plaintext index holds only the ids in `devicePins`, and nothing on the agent side reads them.
- `VaultController.kt` is unchanged and touches only those two surfaces.
- No new code logs anything, writes an audit row, or touches the usage meter or the bridge.

There is no BLOCKER. The problems are about secrecy discipline and consistency:

- **WR-01:** every vault run now decrypts every secret in the vault into immutable Strings twice, release builds included. The zeroing of the PIN's `CharArray` is therefore mostly theater.
- **WR-02:** the form's PIN is carried in a `data class` whose `toString` prints it.
- **WR-03:** turning the switch off leaves the no-auth copy in place.
- **WR-04:** the protected-sessions doc the README links to still says FSB never types into the lock screen.
- **WR-05:** the section says "Saved" for an entry FSB will not use.
- **WR-06:** the import path does not honour the marker.

The tests do assert invisibility (index, `agentEntries`, `fillCheck` with the hide flag stripped and the app named, the stale-index rebuild, the export flags), not only round trips. They do not cover the import path or the runtime behaviour of the Show timer.

## Warnings

### WR-01: Every vault run now decrypts the whole vault into immutable Strings, twice, release builds included

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:187-188`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:738-745`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/DevicePinEntry.kt:54-58, 64-70, 86`

**Issue:** `VaultFile.views(db)` is `VaultModel.viewsOf`, which runs `textOf(entry.fields)` on every entry. That turns every protected value in the file (every password, card number, CVV, card PIN, and the lock screen PIN itself) into a `java.lang.String`. Those Strings cannot be zeroed. Plan 2 adds two such full decrypts to every `VaultSequence.run`:

1. The stale-index check calls `DevicePinEntry.indexListsMarked(stored, VaultFile.views(opened))`. Its left operand is false in the common case of a fresh index, so the `||` does not short-circuit and the views are always built.
2. `syncDevicePin` calls `DevicePinEntry.pinFor(BuildConfig.DEBUG, VaultFile.views(db))`. The argument is evaluated before `pinFor` checks `debug`, so a release build pays for it too.

Before plan 2, a Show (`VaultEdits.secretOf` reads `locate`, then one entry's `viewOf`), a draft, an export, Load groups and the new unlock-time open never turned the whole vault into Strings. Now each of them does, twice.

**Failure scenario:** the owner taps Show on one login. The vault thread now leaves every password and card number in the file, the lock screen PIN among them, as two sets of Strings in heap until GC. This happens on every agent fill too.

`syncDevicePin` zeroes the PIN's `CharArray` (`pin?.fill('\u0000')`), and `LockPinVault` zeroes its bytes. Both are undone by the PIN's own String copies, made in the same run. `pinOf` even builds its `CharArray` from such a String (`pin.toCharArray()`). This goes against the `CharArray` and zeroing discipline the plan-1 review asked for (WR-02-B).

**Fix:** decide which entries are marked from `Entry.customData`, which is not secret. Decrypt only the Password of the one marked entry, and decrypt nothing in a release build:

```kotlin
// DevicePinEntry
fun markedEntries(db: KeePassDatabase): List<Pair<Entry, Boolean /* binned */>> = /* iterative walk, isMarked(entry) */
fun markedIds(db: KeePassDatabase): Set<String> = markedEntries(db).mapTo(LinkedHashSet()) { it.first.uuid.toString() }
fun pinOf(db: KeePassDatabase): CharArray? {
    val live = markedEntries(db).filter { !it.second }
    if (live.size != 1) return null
    val value = live[0].first.fields[VaultModel.Fields.PASSWORD] ?: return null
    // decrypt only this value; prefer a byte/char accessor of EncryptedValue over .content when kotpass offers one
    ...
}
fun indexListsMarked(index: VaultIndex, db: KeePassDatabase): Boolean =
    markedIds(db).let { m -> m.isNotEmpty() && index.entries.any { it.id in m } }

// VaultStore.syncDevicePin
val pin = if (!BuildConfig.DEBUG) null else runCatching { DevicePinEntry.pinOf(db) }.getOrNull()
```

`DevicePinEntry.save` should use the same walk instead of `VaultModel.viewsOf(db)` on line 86.

### WR-02: The form's PIN travels in `FormCheck.Ok<String>`, a data class whose `toString` prints it

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:858` (`data class Ok<T>(val value: T)`)
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:1054-1055` (`devicePinForm`)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt:276-285`

**Issue:** every other type in the vault that carries a secret overrides `toString` so it names no value: `LoginInput`, `CardInput`, `EntryView`, `Found`, `Located`, `Preview`, `ImportStats`. Until now `FormCheck.Ok` wrapped only `LoginInput` and `CardInput`, which are safe. `devicePinForm` now returns `FormCheck.Ok(pin)` with a raw `String`. Its generated `toString` is `Ok(value=428913)`.

**Failure scenario:** someone adds `Log.d("Vault", "check=$check")` while debugging. So does a crash reporter that captures locals, a `require(check is FormCheck.Ok) { "unexpected $check" }`, or a JUnit failure message on `assertEquals(FormCheck.Ok(pin), …)` (`DevicePinEntryTest.kt:352`). Each prints the owner's real lock screen PIN. The secrecy rule lists logcat by name.

**Fix:** redact `Ok`'s `toString` for every payload, or wrap the PIN in a type that redacts:

```kotlin
internal sealed interface FormCheck<out T> {
    data class Ok<T>(val value: T) : FormCheck<T> { override fun toString(): String = "Ok" }
    data class Refused(val message: String) : FormCheck<Nothing>
}
```

Add a test: `assertFalse(VaultEntryRules.devicePinForm("428913").toString().contains("428913"))`.

### WR-03: Turning off "Let the agent unlock with the saved PIN" keeps the no-auth, locked-usable copy, with no way to drop it short of deleting the entry

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:738-745`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt:284`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt:166-169, 182-183`

**Issue:** the owner accepted the no-auth key's deviation "for this debug-only opt-in feature only" (CONTEXT, "PIN at rest"). The opt-in is the Settings switch, which is off by default. In practice, though:

- The reconcile writes the copy under `fsb.phone.lockpin.aes` in every debug build that holds a marked entry, whatever `autoUnlock` and `wakeForAgent` say. That key has no user authentication and no unlocked-device requirement, so the copy decrypts while the phone is locked.
- Turning the switch off changes only `PhoneSettings`. Nothing clears the copy, and the next vault open writes it again.
- Settings keeps reading "Saved".
- Neither `AUTO_UNLOCK_HINT` nor `LOCK_PIN_HINT` says that the copy stays.

**Failure scenario:** the owner finishes the S24 trial and turns auto-unlock off, believing the unlock path is gone. The PIN stays decryptable with the phone locked, by anything that runs as FSB's UID, indefinitely.

**Fix:** pick one of the following.

- Gate the copy on the switch:
  - `syncDevicePin` passes `null` unless `PhoneSettings.load(context).let { it.wakeForAgent && it.autoUnlock }`.
  - When Settings saves `autoUnlock = false`, it posts a clear through `VaultStore`, which stays the copy's only writer.
  - When it saves `autoUnlock = true`, it runs `VaultStore.reconcileDevicePin`. Settings is open, so the phone is unlocked and the vault opens.
- At minimum, say it. For example, `LOCK_PIN_HINT` gets: "Turning the switch off keeps the copy; delete the PIN in the Vault tab to remove it." DEVICE-GAP's known limits should say the same.

### WR-04: The protected-sessions doc the README links to still says FSB never types into the lock screen

**File:** `docs/phone-capabilities.md:38, 40` (the target of `README.md:309`'s "[Protected sessions](docs/phone-capabilities.md#protected-sessions)")

**Issue:**

- Line 38 says the Protected sessions block has "three switches … Allow agent to wake phone, Test lock screen and Enable Auto-Login". There are four now.
- Line 40 says "A PIN, pattern or password lock shows Android's own prompt, and you have 20 seconds to unlock. FSB never types into the phone's lock screen."

Since tr0, a debug build with Let the agent unlock with the saved PIN on does type the real PIN into the `com.android.systemui` bouncer. The README sentence that introduces the feature links straight to a page that denies it. Neither plan 1 nor plan 2 touched this file (`git log` shows j18 as its last change).

**Fix:** in `docs/phone-capabilities.md#protected-sessions`:

- Name the fourth switch.
- Replace "FSB never types into the phone's lock screen" with the tr0 behaviour:
  - debug only, off by default;
  - one submission per wake, and the breaker;
  - the PIN is the Vault tab's hidden Lock screen PIN entry, with its locked-usable copy.
- Link DEVICE-GAP's tr0 section.

### WR-05: The section says "Saved" for an entry FSB will never type, while Settings says "Add your lock screen PIN in the Vault tab"

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt:102-117`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt:102-103, 180`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt:189-193`

**Issue:** `devicePins` lists every live marked entry whatever its value, and `DevicePinSection` draws `DEVICE_PIN_SAVED_LINE` ("Saved") for each one. FSB uses the entry only when `pinOf` accepts it: exactly one entry, holding 4 to 16 ASCII digits. Cases where the tab and Settings contradict each other:

| Case | Vault tab shows | Settings shows |
|---|---|---|
| An entry imported or edited on a desktop with `"1234 "`, `"12ab"`, 3 digits or 17 digits | "Saved" and the Hidden from agents badge, with no Add button (`ids` is not empty) | "Not saved" and "Add your lock screen PIN in the Vault tab." |
| A vault whose key is lost (`recovery == OfferNewVault`): `recoveryStep` cleared the copy, but the old index still lists the id | "Saved" | "Not saved" |

The owner is told to add a PIN that the tab says is already saved, and nothing says why FSB ignores it. The two-entry case does get `DEVICE_PIN_MANY`. The invalid-value case gets nothing.

**Fix:**

- Have the index record, per live marked id, whether its value is usable (no value, one Boolean). For example, `devicePinUsable: Boolean` set from `DevicePinEntry.pinOf(views) != null`, computed under WR-01's walk.
- When the one entry is not usable, draw `"FSB can't use this PIN. " + VaultCopy.DEVICE_PIN_RULE` in `warningHue()` in place of "Saved".
- Hide the section, or show "Vault key lost", when `status.recovery == OfferNewVault`.

### WR-06: The import path ignores the marker: it counts the PIN entry as agent-usable, can turn on agent logins because of it, and pushes old PINs into history

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt:1075-1092` (`Preview.of`)
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt:1305-1325` (`TurnOnOnce.of` and `kinds`)
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt:1341-1359` (`suggestApps`)
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt:1631-1641` (`mergeEntry`)

**Issue:** plan 2 says agent invisibility rests on three layers, the marker applying "whatever its hide flag or apps say". The import module also reasons about agent visibility, and it uses `VaultModel.isAgentVisible` and `classify` alone.

- `TurnOnOnce.kinds(merged)` counts a marked entry whose `BrowserHideEntry` was removed on a desktop as an agent-visible login. If the vault held no visible login and the switch was off, `TurnOnOnce.writes` sets `vault.agent.logins = true` (`VaultImport.kt:1280-1283`). That turns on an agent permission because of an entry agents can never use. Every login added later is then agent-usable without the owner having flipped the switch.
- `Preview.of` counts the entry in `perGroup`, so `usableAfter` tells the owner agents could use one more login than they can.
- `suggestApps` can offer to attach an app to the PIN entry when a desktop retitled it to match an app label (for example "Phone"). The fill check still refuses it, but the import writes `androidapp://…` into the PIN entry.
- `mergeEntry` pushes the older copy, with its older PIN, into the entry's history (lines 1635 and 1638). New entries keep their desktop history (line 1572). This contradicts `DevicePinEntry`'s KDoc (lines 79-80), "an empty history, so no earlier PIN stays in the file". Old PINs then travel in every export.

No test imports a file that carries a marked entry. `VaultImportTest` only gained a no-op `syncDevicePin`.

**Fix:**

- Skip `DevicePinEntry.isMarked(view.customData)` in `Preview.of`'s usable count, in `TurnOnOnce.kinds` and in `suggestApps`.
- In `mergeEntry`, and for new entries at line 1572, give a marked result `history = emptyList()`.
- Add `VaultImportTest` cases:
  - a Merge and a Replace of a file whose marked entry has its hide flag removed and names an app;
  - assert the rebuilt index has it only in `devicePins`;
  - assert `TurnOnOnce` is null;
  - assert no history is kept.

## Info

### IN-01: Debug builds are debuggable, so the MCP-surface guarantee is not the whole story on the paired Mac

**Files:** `android/app/build.gradle.kts` (no `isDebuggable = false` on debug), `android/DEVICE-GAP.md:554, 570-575`

**Issue:** the feature exists only in debug builds, and debug builds are `debuggable`. The product's own agent runs in a terminal on the Mac, with `adb` on `PATH` (the installer uses it). That agent can do either of:

- `adb shell run-as com.fullselfbrowsing.phone` to read `shared_prefs/fsb-phone-vault.xml` and the `.kdbx`;
- attach JDWP to the FSB process and call `LockPinVault.use`.

The no-auth key decrypts with no one present. "Agents never reach the entry" is true of the MCP and bridge surface only. The owner's accepted trade ("anything that can drive the FSB process") covers unlocking. It does not cover the agent reading the PIN into its context.

**Fix:** add a known-limits bullet to DEVICE-GAP and the summary's deviation, or build the trial APK with `isDebuggable = false` and `BuildConfig.DEBUG`-equivalent gating on a custom flag.

### IN-02: DEVICE-GAP release-limit and stale-copy text is incomplete

**File:** `android/DEVICE-GAP.md:560, 572, 573, 596, 597`

**Issue:**

- **Android 11 is missing.** `minSdk = 30` (Android 11) is supported, but the stale-copy list and check 11 cover only "Android 12 to 14" and "Android 15 and later".
- **Release removal paths.** The release limit says the entry "can be removed only with Delete vault, or by editing an export … and importing it with Replace". Forgot PIN, Start a new vault and any Replace import of a file without the entry also remove it.
- **Release exports.** Every export from a release build silently carries the real PIN as a hidden entry, and the text does not say so.
- **"Changes nothing."** Line 560 says the unlock-time open "asks for nothing and changes nothing". It can commit a rebuilt index and write or remove the copy.
- **"Is rebuilt."** "An index written by an older build that still lists one is rebuilt" is true only at the next open. `list_credentials` reads the stored index without opening the file. It is safe only because the hide flag is also set.

**Fix:** reword those sentences accordingly.

### IN-03: `DEVICE_PIN_INTRO` overstates when FSB uses the PIN

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt:246-248`

**Issue:** "When a protected session wakes your locked phone, FSB enters this PIN on the lock screen itself" is true only with both Allow agent to wake phone and Let the agent unlock with the saved PIN on, and the breaker not tripped.

**Fix:** "… FSB enters this PIN on the lock screen itself, if Let the agent unlock with the saved PIN is on in Settings."

### IN-04: Add answering Conflict reads "This item changed since you opened it. Open it again."

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt:1169-1177, 1233-1240`

**Issue:** `DevicePinEntry.save(db, null, …)` returns `Conflict` when a live marked entry already exists. The tab shows Add whenever `status.devicePins` is empty, for example while the index has not been rebuilt yet, or for an older index whose marked entry has an empty Password. `edited` then shows `VaultCopy.CONFLICT`, which describes a different situation.

**Fix:** map Conflict on a DevicePin add to "A lock screen PIN is already saved." and reload.

### IN-05: The form takes the PIN once, with no confirm row

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt:256-289`

**Issue:** a typo is saved as the PIN. It costs one real failed attempt on the bouncer at the next wake, and that attempt counts toward Android's or One UI's failed-attempt policy (One UI's optional auto factory reset included) before the breaker trips. The tab's own PIN setup uses Enter and Confirm (`VaultTab.kt` SetupState).

**Fix:** add a Confirm `SecretField`, and refuse a mismatch with the same copy as `VaultCopy.PINS_DIFFER`.

### IN-06: Settings' status row reads once and goes stale

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt:32-36`

**Issue:** `produceState<LockPinState?>(null)` has no key, so it runs once per composition. A wake that trips the breaker happens while the activity is stopped, and Compose keeps the composition. When the owner comes back to Settings, the row still shows "Saved" with no "Turned off after a failed unlock" line.

**Fix:** key the read on a lifecycle `ON_RESUME` counter, as other rows that reflect background state do.

### IN-07: Vault edit, draft, Show and delete do not refuse marked entries (defense in depth)

**Files:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt:108, 159, 199`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt` (`VaultOps.delete`)

**Issue:** only the tab calls these, with ids from the index, so they are not reachable for a marked entry today. A future caller, such as an agent-side save or delete tool, would read or rewrite the PIN entry through `VaultOps.edit`/`draft`/`reveal` with no check. `VaultEdits.edit` would also push the old PIN into history.

**Fix:** have `edit`, `draftOf` and `secretOf` answer Gone or null for a marked entry, and give `DevicePinSection` its own `VaultOps.revealDevicePin(id)` that requires the marker.

### IN-08: Several runtime claims rest on source pins only

**Files:**
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt:205-302`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/DevicePinEntryTest.kt:352`

**Issue:** these behaviours are asserted only as strings that must appear in the source, so a refactor that keeps the strings but changes the order or the keys passes:

- Show hides after 10 s.
- Show drops on lock and on leave.
- The PIN Text exposes only "PIN shown".

Also:

- `assertEquals(FormCheck.Ok(pin), …)` prints the PIN in its failure message (see WR-02).
- No test checks that a binned marked entry stays out of `VaultIndex.build`'s entries.
- The `VaultController` check is a substring search, not a run of `handle`.

**Fix:** a Robolectric or Compose UI test for the section's timer and lock drop, if the project accepts one. Otherwise a pure `ShowState` holder that the section uses and a JVM test drives. Also a binned-entry case in `DevicePinEntryTest`.

### IN-09: The section's KDoc claims more than the code does

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt:41-45, 59-69`

**Issue:** the KDoc says the shown PIN is dropped "when the lock's generation moves". Only the in-flight read checks `VaultLock.generation` (line 91). While the PIN is displayed, only a change of `VaultLock.state` drops it (line 66). In practice a lock disposes `UnlockedState`, so the PIN is gone anyway.

**Fix:** reword the KDoc, or key the effect on `VaultLock.generation` as well.

### IN-10: The Show duration is a duplicated magic number

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultDevicePin.kt:61`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt:139`

**Issue:** `delay(10_000)` appears in both places. The README, DEVICE-GAP and the copy promise 10 s.

**Fix:** use one `internal const val SHOW_MS = 10_000L` beside the Show code, and pin it in a test.

## Confirmed clean (no finding)

**Agent surfaces**

- `list_credentials` and `list_payment_methods`: `agentEntries` reads only `entries`, and `entryOf` drops marked entries first, binned ones included.
- `fill_credential`: the id must come from `agentEntries`, and `fillCheck` refuses `isMarked` before `classify`. This holds with the hide flag removed and an app named; `DevicePinEntryTest` (f) covers that case.
- Agent responses expose no count. `total` feeds only owner screens.
- `VaultController.kt` is unchanged.

**Snapshots, captures and events**

- `WindowFilter.keep` drops `com.fullselfbrowsing.phone`, and the debug build has no id suffix.
- `VaultSurface.visible` refuses the agent while the tab is up.
- `FLAG_SECURE` covers the whole Vault tab window, and Compose dialogs inherit it.
- `onAccessibilityEvent` forwards no event text.

**The section and the form**

- The shown PIN and the form's eye-toggle text both use `clearAndSetSemantics` with a label.
- Nothing is selectable or copyable, and no `rememberSaveable` is used.
- The form's keyboard is `NumberPassword` with autocorrect off.
- The form opens blank, `pin` is cleared after `onSave`, and the form is disposed on lock.

**Export and release builds**

- Export keeps `BrowserHideEntry` and `FSB_DevicePin` on the entry, since only `meta.customData` `FSB_*` keys are filtered, and the Password is protected.
- Release builds never write the copy (`pinFor(false, …)` is null, and `sync(null)` only removes), and never compose the section or the unlock-time reconcile.

**UI and copy**

- Copy is in sentence case and contains no emoji. The only non-ASCII characters in the diff are typographic apostrophes and test digits.
- Only `ProductUi` tokens are used (`Panel`, `Secondary`, `StatusBadge`, `warningHue`, `dangerHue`, `colors.outlineVariant`, `mono`), with no motion.
- Delete asks first.
- The more-than-one-entry warning is present.
- The Settings wording is "Lock screen PIN" and "Saved" / "Not saved", with a "check it matches" line and no "re-save the same digits".

---

_Reviewed: 2026-12-20T02:54:01Z_
_Reviewer: Claude (gsd-code-reviewer), slice B_
_Depth: deep_
