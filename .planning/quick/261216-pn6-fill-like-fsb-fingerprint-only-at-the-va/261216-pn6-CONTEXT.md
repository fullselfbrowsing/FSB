# Quick task 261216-pn6: fill like FSB, fingerprint only at the Vault tab, and the approval sheet without Stop

This is Unit B of the owner's plan of 2026-12-16, "Auto out of the box, fills without a fingerprint, and the approval sheet without Stop". The plan file is `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/attachments/NLE2Z0/plan.md`. Read it whole; this task is its section "Unit B", plus item 1 of its Context (the approval sheet's Stop).

Unit A (`261216-pn4`, every app Auto out of the box) is being built at the same time in `/private/tmp/fsb-261216-pn4`. Do not do Unit A's work here.

**Gathered:** 2026-12-16
**Status:** Ready for research and planning
**Worktree:** `/private/tmp/fsb-261216-pn6`, branch `quick-261216-pn6`, based on bilbao `e65dc51`. All work and every command run there, never in the bilbao tree.

## The ask (owner, 2026-12-16, verbatim)

- On the approval sheet: "let this be decline and allow (no kill here)".
- "Fingerprint to access vault in the APP nowhere else".
- On cards: "Match FSB: cards ask".

## Facts from FSB's extension

Source: `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault/extension/vault/vault-fill.js`. Read it if it is still there.

- With the vault unlocked, a matching login fills with no prompt.
- Every card fill needs a "Fill card" click, armed after 700 ms.
- The vault stays unlocked for the browser session.

## Today (e65dc51)

- The approval sheet (`shell/ConfirmationActivity.kt`) has a small "Stop" `TextButton` in its top corner (about :119). It calls `service.stopAgent()` (about :65), which does what the Kill Switch does: it ends the pairing and turns FSB off in Accessibility.
- The vault key is wrapped by the Keystore key `fsb.phone.vault.aes`: `BIOMETRIC_STRONG`, timeout 0 (`vault/VaultKeyWrap.kt` :25, :41-42). That rule is fixed when the key is made. So every fill and every vault operation needs a fingerprint, and a new fingerprint enrollment loses the vault.
- Login fills go `VaultController.begin()`, then `showBiometrics`, then `VaultActivity`, then `authenticate()`, then `open()`.
- Card fills go `gate.open("use_payment_method", …)` (its own 40 s deadline, "Fill card" armed after 700 ms), then `resolvePayment`, then `showBiometrics`, and so on (`VaultController.kt` about :95-190).
- The Vault tab has a 6-digit PIN and an optional fingerprint unlock on its own key `fsb.phone.vault.tab` (`vault/VaultLock.kt`, `vault/VaultTabKey.kt`).
- Inside the unlocked tab, Show, Add, Edit, Delete, Import and Export each ask for a fingerprint through the vault key (`shell/VaultScreenOps.kt` about :30, `shell/VaultTab.kt` about :206, `shell/VaultTransfer.kt`).

## Decisions (binding)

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

## Claude's discretion

- How the one-time move appears in the tab, within D-04.
- Whether `VaultBiometric.kt` keeps a role. The move and the tab's fingerprint unlock may still need it; otherwise trim it.
- How to keep the in-memory window of the unwrapped key as short as today's.

## Overlap with other work

- Unit A (`/private/tmp/fsb-261216-pn4`) also edits these files. Keep this task's edits to its own regions and passages. Whichever lands second rebases.
  - `PhoneAccessibilityService.kt`: the window-state stop and the `no_go` branches.
  - `vault/VaultEntryRules.kt`: `appAllowed`. Do not touch that function here.
  - README, REQUIREMENTS, PROJECT.md and DEVICE-GAP.
- Another chat's quick task 261216-j18 (protected sessions that wake the phone) is in flight in `/private/tmp/fsb-261216-j18`. Do not touch that worktree.

## Rules for every commit

- Messages: `feat|fix|test|docs(quick-261216-pn6): <plain sentence>`.
- No Co-Authored-By trailer and no other trailer, ever.
- Never write the substring made of "data" followed by "Sync".
- No emoji anywhere.
- No QUERY_ALL_PACKAGES.
- Do not touch `indicator/OverlayBadge.kt`.
- Never `git add -A` or `git add .`; stage named paths.
- Nothing is run on a phone. No adb, no install.
- Gradle can report the test task as up to date when only files the tests read from the repo change. Use `--rerun-tasks` for any run you rely on.

## Verification commands

- `cd /private/tmp/fsb-261216-pn6/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: 0 failures, and the forbidden scan the build or tests already run stays clean.
- `cd /private/tmp/fsb-261216-pn6/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .`

## Amendments after research (orchestrator, 2026-12-16; binding)

- **A-01, the old alias outlives legacy entries (amends D-04).**
  - `fsb.phone.vault.aes` also encrypts the earlier per-entry vault (`PhoneVault.decryptOperation`, `PhoneVault.kt:37`).
  - After the update commits, delete the old alias only when no readable legacy entry is left. Otherwise an idempotent sweep deletes it later.
  - The sweep runs on the vault thread at tab load, after a legacy move, after Forgot PIN and Delete vault, and after Start a new vault.
  - "Then the old key is deleted" in the plan means this sweep.
- **A-02, mark which key wraps the stored key.**
  - The wrapped-key JSON carries a version field (`"v":2` for the new key; absent means v1, the biometric key). Never infer it from which alias exists.
  - The rewrap order is research Design step 1-8:
    1. unwrap old;
    2. create new, reusing an orphan alias;
    3. wrap new;
    4. verify by unwrapping;
    5. commit with one `commit()` (compare-and-set);
    6. zero every copy;
    7. sweep (A-01).
  - The rewrap runs on the `fsb-vault` thread behind a ports interface in the style of `VaultPorts`/`ResetPorts`, so JUnit can drive it.
- **A-03, the screen-lock gate.**
  - Check `KeyguardManager.isDeviceSecure()` before creating the new key, before the update, and before every unwrap. On Android 15 and later the flag alone would leave an always-usable key on a phone with no screen lock.
  - With no screen lock:
    - fills refuse with a new code, `vault_needs_screen_lock`. Its words tell the agent to ask the owner to set a screen lock (PIN, pattern or password) in Android settings. Add it to `act/ResultWords.kt` and cover it in the server's refusal-words test.
    - The tab says, in one sentence, to set a screen lock.
  - Never fall back to an always-usable key.
- **A-04, a locked phone is not a lost key.**
  - A fill or tab operation while the device is locked answers `vault_unavailable`. A Keystore LOCKED error is `UserNotAuthenticatedException`; DEVICE_LOCKED is `ERROR_USER_AUTHENTICATION_REQUIRED`.
  - It never leads to the "Start a new vault" offer. Only a truly lost key does.
- **A-05, recovery wording.**
  - Add a neutral variant in `VaultCopy.Recovery` for a v2 key lost to a removed screen lock (Android 12 to 14).
  - Keep the `vault_key_invalidated` words and the enrollment wording for the v1 cause.
- **A-06, scope of the update.**
  - It is the explicit update only: the card or row in the tab, and one prompt. A tab operation on a v1 vault keeps today's per-operation prompt until the owner updates. It does not also rewrap.
  - The legacy per-entry move keeps its per-entry prompts, which are over the old key. Its final write has no prompt once the blob is v2.
- **A-07, fills before the update.**
  - A v1 vault answers `vault_update_pending` before any card sheet opens, so the owner never approves a card that then cannot fill.
  - The server needs no code change for its words (research item 5); the refusal-words test must still cover the code.
