---
phase: quick-261216-pn6
slice: B (fills, the Vault tab, the approval sheet, the server and the docs)
reviewed: 2026-12-17T02:49:24Z
depth: deep
diff_base: e65dc51
files_reviewed: 31
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultSurface.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt
  - android/app/src/main/AndroidManifest.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/ScreenOrientationTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/AuditLogTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/ConfirmationGateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesLoadTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWiringTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultStatusTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
  - vendor/fsb/mcp/src/phone/parity-tools.ts
  - vendor/fsb/mcp/test/phone-adapt.test.ts
  - vendor/fsb/mcp/test/phone-refusal-words.test.ts
  - vendor/fsb/mcp/test/phone-surface.test.ts
  - CLAUDE.md
  - README.md
  - android/DEVICE-GAP.md
  - .planning/PROJECT.md
  - .planning/REQUIREMENTS.md
findings:
  critical: 0
  warning: 3
  info: 9
  total: 12
status: issues_found
---

# Quick task 261216-pn6, slice B: Code Review Report

**Reviewed:** 2026-12-17T02:49:24Z
**Depth:** deep (call chains traced into VaultStore, VaultKeyWrap, VaultSequence, ConfirmationGate, BridgeClient, VaultLock and the server's errors.ts)
**Files Reviewed:** 31
**Status:** issues_found

## Summary

The slice covers the fill path, the approval sheet, the Vault tab's prompt-free operations and its update card, the service's touch exemption, the removal of `VaultActivity`, the two new refusal codes, the server descriptions and tests, and the docs.

**Fill safety holds.** No path was found that fills a card without the owner's sheet approval:
- `begin()` opens the gate only for `VaultKind.Card`. `resolvePayment` runs `gate.consumeApproval("use_payment_method", app, ref)` and `live(fill)` before `open(fill)`.
- `consumeApproval` is single use, and `ConfirmationGate.open` clears any earlier approval.
- `ConfirmationGate.close` approves only inside the prompt's window. The fill's own deadline is counted from `handle()`, before `gate.open`, so its timer fires first, and `finish` cancels the gate.
- A second fill is refused while one is pending. A card fill cannot start while the sheet is in front, because `blocked()` refuses FSB's own package.
- A login's target is re-checked at `begin`, at `awaitForeground`, and at every `write()`.
- Off and Ask apps are refused by `accessCode` before the new checks.
- A locked phone is refused by `blocked()` and `live()`, and by `DeviceLocked` from the vault thread.
- No new log, audit field or bridge payload carries a value.

**The approval sheet holds.** It has exactly Decline and its confirm button. It never calls `stopAgent`, back is a decline, and the 700 ms arm is intact. The Kill Switch, the notification's Kill and the volume chord are unchanged, and other tests still pin them.

**`VaultActivity` is fully gone.** No intent, manifest entry, pending intent or notification references it. Only historical comments and the earlier DEVICE-GAP sections name it.

**Rules pass.** No added "data"+"Sync" and no emoji. QUERY_ALL_PACKAGES appears only in the planning docs' rule text. No commit in `e65dc51..HEAD` carries a trailer.

Three robustness defects remain:
- **WR-01:** removing `vaultApproval` dropped the exemption that covered the card sheet while it closes.
- **WR-02:** the pre-sheet refusals cover only a vault not yet updated and a phone with no screen lock. A card sheet still opens on other vaults that cannot fill.
- **WR-03:** the update card's auto-prompt lacks the One UI (RESEARCH A7) guard that the tab's fingerprint unlock has.

## Warnings

### WR-01: A touch on the closing card sheet now pauses the agent and drops the approved card fill

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:646-649` (with `:443-446`, `shell/ConfirmationActivity.kt:42-46,71-77`, `vault/VaultController.kt:178,236-239`)

**Issue:**
- Before this task, `vaultApproval = vault.busy && (app == packageName || ...)` exempted every touch in FSB's own package while a fill was pending. That included the approval sheet after the owner's answer.
- Only `localApproval` is left now, and it covers FSB's package only while `gateVisible || ReplyGrantActivity.isShowing() || ConsentActivity.showing || PairScanActivity.showing`.
- When the owner taps Fill card:
  - `onResolved` sets `gateVisible = false` (`:444`), then calls `ConfirmationActivity.finishIfShowing()`.
  - The sheet's window stays on screen through its exit until `onDestroy` clears `shown`. `ConfirmationActivity.isShowing()` is still true during that time, but it is not part of `localApproval`. It is already used two lines below, for `badge.suppress`.
- A second tap in that window, `app == packageName` with `gateVisible == false`, reaches `PhoneEventWiring.onAccessibilityEvent`, which calls `latch.trip()`.

**Failure scenario:**
1. The owner taps Fill card during the first 700 ms, and nothing happens because it is not yet armed. They tap again and it accepts. A third, impatient tap lands while the sheet is still leaving.
2. The pause latch trips. `awaitForeground` sees `!live(fill)` (`pauseLatch.paused`) and finishes with `vault_unavailable`, and the agent is paused.
3. The card the owner just approved is not filled. The agent is told the phone is locked or the agent is off.

Before this task, the same tap was exempt.

**Fix:** keep the sheet exempt until its window is gone:
```kotlin
val localApproval = app == packageName &&
    (gateVisible || ConfirmationActivity.isShowing() || ReplyGrantActivity.isShowing() ||
        ConsentActivity.showing || PairScanActivity.showing)
```
Then add a DEVICE-GAP check: "A double tap on Fill card fills the card and does not pause the agent." Also update `VaultSafetyTest.theServiceTreatsTheVaultTabAndAnOpenPickerAsAPrivateSurface` to pin the new `localApproval` line.

### WR-02: A card sheet still opens on a vault that cannot fill

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:76-77` (with `:106-116`, `:157`; `vault/VaultStore.kt:123-133,154-175`)

**Issue:**
- `handle()` refuses before the sheet only in two cases:
  - `!VaultStore.screenLock(service)`;
  - `wrapKind == WrapKind.Biometric`.
- Every other state that cannot fill passes those checks. `begin()` then opens "Fill your card?". Only after the owner taps Fill card does `runUnprompted` fail, and `open()` maps the failure through `fillCode`:
  - `WrapKind.Unknown`, from a malformed blob, a `"v"` other than the integer 2, or prefs that throw in `VaultKeyWrap.kind`'s `runCatching`, gives `KeyStep.Refused`, then `NoKey`, then `vault_unreadable`.
  - `WrapKind.Unlocked` whose `fsb.phone.vault.key` is gone gives `KeyLost`, then `vault_unreadable`. `VaultKeyWrap.invalidated(prefs)` already reports this with `getKey` only, and the tab's recovery panel shows it.
  - `WrapKind.Unlocked` after a Class 2 face unlock on Android 12 to 14 gives `DeviceLocked`, then `vault_unavailable`. That code's words tell the agent to "ask the user to unlock the phone", which is already unlocked.
- The task's own rule (A-07, and focus 6) is that the owner never approves a card that then cannot fill.

**Failure scenario:** on Android 12 to 14:
1. The owner removes the screen lock, which deletes the version-2 key, then sets a new PIN.
2. `screenLock` is true and `wrapKind` is still `Unlocked`, so `use_payment_method` opens the sheet.
3. The owner approves, and the agent gets `vault_unreadable`.

**Fix:** refuse every state that cannot fill before the sheet, and keep the key probe off the main thread:
```kotlin
if (!VaultStore.screenLock(service)) return failure("vault_needs_screen_lock")
when (VaultStore.wrapKind(service)) {
    WrapKind.Biometric -> return failure("vault_update_pending")
    WrapKind.None, WrapKind.Unknown -> return failure("vault_unreadable")
    WrapKind.Unlocked -> if (VaultKeyWrap.invalidated(VaultStore.prefs(service))) return failure("vault_unreadable")
}
```
For the Class 2 case, a card can probe the key step on the vault thread before `gate.open`. That probe is `operationCipher(..., allowPrompt = false)`, which initializes a Cipher and surfaces `DeviceLocked`. Then finish with `fillCode(failure)` instead of opening the sheet. Pin the new order in `anEmptyNamedFieldIsRefusedBeforeTheSheet`.

### WR-03: The update card's auto-prompt has no guard for a prompt that stops the activity (RESEARCH A7)

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt:831-837` (with `shell/VaultScreenOps.kt:202-213`, `shell/ConsentActivity.kt:304`, and, for comparison, `VaultTab.kt:568-573`)

**Issue:**
- `KeyUpdate` opens the update prompt by itself once per lock generation. `UpdatePrompt.settled` is set only to the generation that is current when the card composes.
- If the system prompt stops ConsentActivity (A7, listed as unchecked in DEVICE-GAP :435), the following happens:
  1. `onStop` calls `VaultLock.leave()`, then `lockNow()`, and the generation moves to G+1.
  2. The prompt is cancelled, and `finish(UPDATE_CANCELLED)` runs.
  3. Nothing settles G+1.
- On the next PIN unlock, a new `ops` makes `LaunchedEffect(ops)` see `settled (G) != G+1`. It opens the prompt again, which stops the activity and locks the tab again.
- `FingerprintUnlock` guards against exactly this loop. When a prompt leaves the generation moved, it sets `TabPrompt.settled = VaultLock.generation` (`:568-573`). The update card does not.

**Failure scenario:** on a One UI build where A7 holds, an owner who dismisses the update finds that every unlock of the tab re-opens the update prompt and locks the tab again. With fingerprint unlock on, the tab's own auto-prompt and the update prompt alternate. The tab is unusable until the owner updates. That contradicts D-04: "If the owner dismisses the prompt, the tab works as today until they update."

**Fix:** settle the generation that the prompt's own stop made, as `FingerprintUnlock` does. One way is to have `updateKey` report the generation it started on:
```kotlin
LaunchedEffect(ops) {
    if (UpdatePrompt.settled != VaultLock.generation) {
        val started = VaultLock.generation
        UpdatePrompt.settled = started
        update(onClosed = { if (VaultLock.generation != started) UpdatePrompt.settled = VaultLock.generation })
    }
}
```
Add a DEVICE-GAP check beside cvu check 40: "On One UI, the update's auto-prompt does not reopen on every unlock when the prompt stops the activity."

## Info

### IN-01: README still says no fingerprint unconditionally, and "never a fingerprint" for Export

**File:** `README.md:269`

**Issue:** "Once the tab is unlocked, Show, Add, Edit, Delete, Import and Export ask for no fingerprint" and "Export .kdbx asks for the PIN again, never a fingerprint" are both false on a vault not yet updated. On such a vault:
- `operate` takes the prompted path, so every operation, the export file included, asks for one biometric (`VaultScreenOps.kt:87-89`);
- the update can be dismissed indefinitely (A-06).

**Fix:** qualify the passage, for example: "Once the vault is updated, ...; a vault saved before this asks for one fingerprint per operation until you update it in the tab."

### IN-02: CLAUDE.md's stack rows still describe the old vault key

**File:** `CLAUDE.md:69`, `CLAUDE.md:161`

**Issue:**
- The Android Keystore row names `setUserAuthenticationRequired` for "Vault key".
- The "What NOT to use" row recommends `AndroidKeyStore` AES/GCM "plus `BiometricPrompt.CryptoObject`".
- Both now contradict the Secrets rule two sections above them. Agents read CLAUDE.md as binding, so a later task could "restore" user authentication on `fsb.phone.vault.key`.
- The SUMMARY flags this for the owner, but the file still ships it.

**Fix:** after the owner's say, reword both rows to name the unlocked-device key, with no per-use authentication, and the tab's PIN or fingerprint door.

### IN-03: DEVICE-GAP's superseded list misses 4ct check 6's last clause

**File:** `android/DEVICE-GAP.md:176`, `android/DEVICE-GAP.md:427`

**Issue:**
- 4ct check 6 ends "adding a login takes one fingerprint and works."
- The new section says only "Check 6 now applies only to a vault not yet updated."
- After "Start a new vault", the next write is a first write. That gives `KeyChoice.Wrap`, then `classified`, then `prompt = false`. So adding a login takes no fingerprint, on any vault.

**Fix:** list that clause as superseded: "after Start a new vault, adding a login asks for no fingerprint."

### IN-04: Stale comments still promise a biometric or a prompt

**File:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:681` ("before they ask for a biometric");
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt:591-592` ("makes the file behind one biometric");
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt:75,174,231` ("A vault prompt is already open", shown on a version-2 vault where nothing prompts).

**Fix:** use the task's wording, "with no fingerprint once the vault is updated, one biometric before that". For the busy sentence, use something like "Another vault operation is still running, so nothing was ...".

### IN-05: phone-adapt's new loop lets the tail assertion pass vacuously

**File:** `vendor/fsb/mcp/test/phone-adapt.test.ts:412-418`

**Issue:**
- `errors.ts:879-` always appends the JSON tail for a vault code, so the `else` branch is dead.
- If a later change dropped the tail, the test would still pass: with no `error` words given, the text contains "Tool returned error code: vault_update_pending".
- So the test cannot fail on the property it states, that the code is named in the tail.

**Fix:** assert `at >= 0` unconditionally, then parse the tail and check `errorCode`.

### IN-06: A silent login fill makes other calls answer with "the FSB app's own screen is open"

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:238-240,1328`, `act/ResultWords.kt:31-34`

**Issue:**
- `vault.busy` is still part of `vaultSurfaceProtected()`. Any bridge call made while a login fill is opening the file, or waiting up to 2 s for the foreground, therefore gets `confirmation_pending` with OWN_SCREEN's words: "Ask the owner to leave the FSB app on the phone".
- Before this task, VaultActivity really was on screen. A login fill now shows nothing, so the advice is wrong.

**Fix:** give the vault-busy case its own words (the phone is finishing a vault fill; retry after it answers), or leave `vault.busy` out of `privateSurfaceVisible` and keep it in `deviceUiVisible()` for capture only.

### IN-07: A lock the vault thread sees on API 30 to 32 answers `vault_unreadable`, not `vault_unavailable`

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:157`

**Issue:**
- The `Outcome.Failed` arm maps through `fillCode` without consulting `live(fill)`.
- Below API 33, a Keystore lock error that is not `UserNotAuthenticatedException` classifies as `Unreadable` (`VaultStore.kt:183-189`).
- So a phone locked between `begin`/`resolvePayment` and the vault thread's key step answers `vault_unreadable`. Its words are "Ask the owner to check the vault... Do not retry the fill." The contract is `vault_unavailable`.
- The window is small, but the controller already has `locked()`.

**Fix:** `is Outcome.Failed -> return@runUnprompted finish(fill, if (!live(fill)) "vault_unavailable" else fillCode(outcome.failure))`.

### IN-08: A version-1 vault whose key a new enrollment invalidated is told it "needs a one-time update"

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:77`, `act/ResultWords.kt:298-301`

**Issue:**
- `handle()` answers `vault_update_pending` for every `WrapKind.Biometric`.
- When `VaultKeyWrap.biometricInvalidated()` is true, the tab hides the update card (`recovery == OfferNewVault`) and offers only "Start a new vault", which deletes the entries. The agent instead relays "needs a one-time update".
- The accurate `vault_key_invalidated` words are kept in the table but are no longer reachable.

**Fix:** in `handle()`, answer `vault_key_invalidated` when `WrapKind.Biometric && VaultKeyWrap.biometricInvalidated()`. That check is a Cipher init with no prompt.

### IN-09: An update prompt cancelled by a tab lock leaves "Not updated. The tab offers the update again." on the Locked tab

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultScreenOps.kt:209-211`

**Issue:**
- `close()` cancels the prompt, and the `authenticated == null` branch runs before the `closed` check.
- The tab's `say` stamps the post-lock generation, so the update offer shows under the Locked status card.
- `prompted` has the same order (`:148-150`).

**Fix:** check `closed` first, and finish with `closedSentence("updated")` or with no sentence.

---

_Reviewed: 2026-12-17T02:49:24Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
