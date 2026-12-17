---
phase: 261216-pn6-fill-like-fsb-fingerprint-only-at-the-va
fixed_at: 2026-12-16T21:25:00-06:00
review_path:
  - .planning/quick/261216-pn6-fill-like-fsb-fingerprint-only-at-the-va/261216-pn6-REVIEW-A.md
  - .planning/quick/261216-pn6-fill-like-fsb-fingerprint-only-at-the-va/261216-pn6-REVIEW-B.md
iteration: 1
findings_in_scope: 20
fixed: 19
skipped: 1
status: partial
---

# Quick task 261216-pn6: Code Review Fix Report

**Fixed at:** 2026-12-16 21:25 CST
**Source reviews:** 261216-pn6-REVIEW-A.md (key, update, storage: 1 warning, 7 info) and 261216-pn6-REVIEW-B.md (fills, tab, sheet, docs: 3 warnings, 9 info)
**Iteration:** 1
**Branch:** `quick-261216-pn6`, worktree `/private/tmp/fsb-261216-pn6`, on top of `685e2b1`

**Summary:**
- Findings in scope: 20 (every warning and every info item, as the orchestrator decided)
- Fixed: 19
- Skipped: 1 (B IN-02, the CLAUDE.md stack rows)
- No phone, no emulator and no `adb` were used. Every logic fix that needs a phone has a dated check in `android/DEVICE-GAP.md` (checks 11 to 17 of the 261216-pn6 section).

## Commits

| Commit | Findings | Message |
|--------|----------|---------|
| `79c4426` | A WR-01, A IN-07 | read a version-2 key the Keystore will not hand out as unreadable, never as lost, and run the classifier's arms under JUnit |
| `0c06100` | A IN-04, A IN-07 | put the version-1 blob back when the key commit throws, and test a stored read and a commit that throw |
| `3a45770` | A IN-03, A IN-07 | prove a first write's wrap opens before its key is committed, and drop a reused key whose wrap does not |
| `3946cb4` | A IN-01 | mark the earlier entries lost and replace a first write's unusable key on the vault thread, only while no key is stored |
| `909f2fa` | A IN-06 | treat a stored vault whose key went with the screen lock as lost, not as a screen lock to set and retry |
| `409214e` | B WR-02, A IN-02, A IN-06, B IN-08 | probe the vault key on the vault thread before any card sheet or login fill, and refuse a vault that cannot fill with its own code |
| `3cadae8` | B IN-07 | answer vault_unavailable when a fill stopped being live before its vault failure came back |
| `4014efa` | A IN-02 | say in the Vault tab that this version cannot read a vault of an unknown version, and offer no import or export for it |
| `616f683` | B WR-01 | keep the approval sheet exempt from the touch pause until its window is gone, so a late tap on Fill card keeps the fill |
| `215b38b` | B WR-03, B IN-09 | settle the update prompt's lock when it comes back, so a prompt that stopped the screen does not reopen on every unlock, and say the screen closed when a lock cancels a prompt |
| `baf53ad` | B IN-06 | word a call refused during a vault fill as that fill, not as the FSB app's screen in front |
| `e8f1f9a` | B IN-04 | say another vault operation is still running, not that a prompt is open, and stop two comments promising a biometric on an updated vault |
| `5dffc87` | A IN-05 | restate why a fast PIN hash is acceptable now that the tab lock is the gate in front of every value |
| `6448233` | B IN-05 | require the JSON tail on every refusal the vault probe answers, so the test cannot pass without the code in it |
| `8825584` | B IN-01 | say in the README that a vault not yet updated still asks for one fingerprint per operation, the export included |
| `50ac0b4` | B IN-03 | list 4ct check 6's last clause as superseded, and record the phone checks the review fixes need |
| `01773a8` | B IN-07 | answer vault_unavailable when a fill stopped being live before the vault probe came back, so a lock below API 33 is not read as an unreadable vault |

Every message starts `fix(quick-261216-pn6): `. None has a trailer. Each commit staged named paths only. Nothing under `.planning/` was committed.

## Slice A: key, one-time update, storage

| Finding | Status | Commit | What changed |
|---------|--------|--------|--------------|
| WR-01 | fixed: requires human verification | `79c4426` | A version-2 key is lost only when `getKey` returns null or throws `KeyPermanentlyInvalidatedException`. An `UnrecoverableKeyException` now reads as Unreadable, so it never leads to "Start a new vault". `VaultKeyWrap.unlockedKeyGone()` backs `invalidated(prefs)`, and the classifier is a top-level `keyFailure()` whose arms run under JUnit. |
| IN-01 | fixed | `3946cb4` | `markLegacyLost` and a first write's `replaceUnlockedKey` now run on `fsb-vault`, through `onVaultThread`, which runs inline when it is already on that thread. The replace runs only while no key is stored (`replaceOrphanKey`). |
| IN-02 | fixed: requires human verification | `409214e`, `4014efa` | A new `VaultFailure.UnknownVersion` is answered as `vault_unreadable` by fills, before any sheet. The tab shows one line, `VaultCopy.UNKNOWN_VERSION`, with no update card, and offers no Import or Export for that vault. The recovery panel and Delete vault stay. |
| IN-03 | fixed: requires human verification | `3a45770` | A first write unwraps its new blob and compares it with the key, in constant time, before `commitKeyIfAbsent`. A wrap that does not open commits nothing, and the reused key is dropped. Tests cover a reused orphan key whose wrap fails. |
| IN-04 | fixed | `0c06100` | `commitWrappedKeyIfStill` treats a thrown commit as not committed and puts the version-1 blob back, so memory never reads version 2 over a version-1 disk. Tests cover a stored read and a commit that throw. |
| IN-05 | fixed | `5dffc87` | Comment lines only, in `VaultLock.kt` and `VaultTabKey.kt`. They now say the tab lock is the gate in front of Show and Export, its throttle is the defence on the phone, and an offline crack of the hash needs root, which already defeats the unlocked-device key. |
| IN-06 | fixed: requires human verification | `909f2fa`, `409214e` | With no screen lock, a stored vault whose version-2 key is gone reads as KeyLost, so the tab offers the new vault with A-05's neutral words, not a screen lock to set. The Class 2 face case is answered by the probe as `vault_unavailable` before any sheet, and those words now name face unlock on some phones. |
| IN-07 | fixed | `79c4426`, `0c06100`, `3a45770` | Added classifier tests for every arm, tests for a stored read and a commit that throw, and the wrap check. The misnamed test is now `theOldKeyIsSweptAfterEveryResetAndOnlyAWipeThatHeldDeletesTheUnlockedKey`. |

## Slice B: fills, tab, sheet, docs

| Finding | Status | Commit | What changed |
|---------|--------|--------|--------------|
| WR-01 | fixed: requires human verification | `616f683` | The touch block's `localApproval` now includes `ConfirmationActivity.isShowing()`, so a late tap on Fill card while the sheet's window closes neither pauses the agent nor drops the fill. A source pin was added. The window-state stop and the `no_go` branches are untouched. The reviewer's other suggestion, a delayed re-probe in `startNew`, was not applied, because this change removes its cause. |
| WR-02 | fixed: requires human verification | `409214e` | `VaultStore.probeFill` checks on `fsb-vault`, before any card sheet or login fill, the screen lock, the version, the alias, and a cipher init with no `doFinal`. Codes: `vault_needs_screen_lock`, `vault_update_pending`, `vault_key_invalidated`, `vault_unreadable`, `vault_unavailable`. The bridge-thread checks are gone, and the fill's deadline starts before the probe. The pure `probeCode` is tested arm by arm. The `vault_unavailable` reason now names face unlock and ends with the owner's step, and the server refusal-words test pins it. |
| WR-03 | fixed: requires human verification | `215b38b` | The update card's callback settles `UpdatePrompt.settled = VaultLock.generation` whatever the prompt came to, as `FingerprintUnlock` does. If the prompt stopped the activity and locked the tab, the next unlock shows the Update vault button, not the prompt. A later lock opens it once more, which keeps D-04 and the plan's "once per unlock". See the note below. |
| IN-01 | fixed | `8825584` | The README's Vault paragraph now limits "no fingerprint" to an updated vault. It says a vault not yet updated asks for one fingerprint per operation, the export included, and that Export asks for the PIN "with no fingerprint once the vault is updated". |
| IN-02 | skipped | none | See Skipped Issues. |
| IN-03 | fixed | `50ac0b4` | DEVICE-GAP's superseded list now names 4ct check 6's last clause: after Start a new vault, adding a login asks for no fingerprint on a phone with a screen lock. The new dated paragraph corrects "Fills no longer send `vault_key_invalidated`" and adds checks 11 to 17. |
| IN-04 | fixed | `e8f1f9a` | The busy sentence is now "Another vault operation is still running, so nothing was ...", in all three places. The `VaultEntryRules` KDoc line (not `appAllowed`) and the export test's KDoc now say "with no fingerprint once the vault is updated and one biometric before that". |
| IN-05 | fixed | `6448233` | The dead `else` branch is gone. The test asserts the tail is there, parses it and checks `errorCode`, and it now covers `vault_key_invalidated` and `vault_unreadable` too. |
| IN-06 | fixed: requires human verification | `baf53ad` | New `ResultWords.VAULT_FILL` words and a `BridgeClient.privateSurfaceWords` hook, which defaults to OWN_SCREEN. The service answers VAULT_FILL while a vault fill is in flight and no FSB screen, permission dialog, capability or approved action is in front. The `privateSurfaceVisible` block still contains `deviceUiVisible()`. Covered by JVM, source-pin and server tests. |
| IN-07 | fixed: requires human verification | `3cadae8`, `01773a8` | The `Outcome.Failed` arm answers `vault_unavailable` when the fill is no longer live. The probe's answer does the same, so a lock that a phone below API 33 reports only by its code is not read as an unreadable vault. |
| IN-08 | fixed | `409214e` | Covered by the probe: a version-1 vault whose old key a new enrollment invalidated answers `vault_key_invalidated`, not `vault_update_pending`. |
| IN-09 | fixed: requires human verification | `215b38b` | `promptUpdate` and `prompted` check `closed` before `authenticated == null`. A prompt the tab's lock cancelled now says "The screen closed, so nothing was ...", and no longer leaves "Not updated. The tab offers the update again." on the Locked tab. |

### Note on B WR-03

The orchestrator asked that a prompt the owner dismissed, or one that stopped the activity, not reopen on the next unlock. Only the lock generation moves on a lock; an unlock does not move it. A dismissal that stops the activity locks the tab, and the callback settles that lock, so the unlock after it shows the button. A dismissal that does not stop the activity leaves the generation already settled, so the prompt does not reopen while the tab stays unlocked. A later, separate lock opens it once more. That is what D-04 ("the tab offers the update again") and the plan's must-have ("opens by itself once per unlock") describe. Stopping the prompt from ever opening by itself after one dismissal would contradict both, so it was not done. If the owner wants that, `UpdatePrompt` needs a dismissed flag for the process.

## Skipped Issues

### B IN-02: CLAUDE.md's stack rows still describe the old vault key

**File:** `CLAUDE.md:69`, `CLAUDE.md:161`
**Reason:** There are two reasons. First, CLAUDE.md is the project's binding instruction file. My rules let only the owner authorize a change to it, never an agent message, and the reviewer also wrote "after the owner's say". Second, the 261216-pn6 plan's verify gate checks the Android Keystore row byte for byte (SUMMARY, "Notes for the reviewer"), so editing the row would break the plan's own gate. Wording to propose to the owner:
- Row 69: `Android Keystore (AndroidKeyStore, AES/GCM, setUnlockedDeviceRequired, gated by isDeviceSecure)` | platform | Vault key | No per-use authentication; `BiometricPrompt` only at the Vault tab, for its unlock and the one-time update. Raw secrets never go on the socket.
- Row 161, Use Instead: `AndroidKeyStore` AES/GCM with `setUnlockedDeviceRequired`, gated by `isDeviceSecure`; `BiometricPrompt` only at the Vault tab.

**Original issue:** The Keystore row names `setUserAuthenticationRequired` for the vault key, and the What NOT to Use row recommends "plus `BiometricPrompt.CryptoObject`". Both contradict the Secrets rule, so a later task could restore per-use authentication on `fsb.phone.vault.key`.

## Known limits, recorded rather than fixed

- On API 31 and 32, a Keystore refusal that is not `UserNotAuthenticatedException` cannot be told apart from other failures, because the error code is public only from API 33. The probe reads it as unreadable on the vault thread. The fill answers `vault_unavailable` whenever it sees the phone locked (`01773a8`), and it always answers before any sheet. This is recorded in DEVICE-GAP.
- RESEARCH A7, whether the update prompt stops the control panel on One UI, is still not checked on a phone. Check 15 covers the guard.

## Security invariants after every commit

- No key is ever usable at all times. A first write's key is made only while `isDeviceSecure()` holds, and it is committed only after its wrap is proved to open.
- The rewrap stays crash-safe. It unwraps the old key, makes and wraps the new one, verifies it, then does one compare-and-set commit. A commit that fails or throws puts version 1 back.
- A locked phone is never KeyLost. KeyLost requires a null `getKey` or a `KeyPermanentlyInvalidatedException`, or no screen lock together with a version-2 alias that is gone.
- The key stays on `fsb-vault` and is zeroed. The probe initializes a cipher and calls no `doFinal`, and the wrap check zeroes its copy.
- No secret reaches the bridge, a log or the accessibility tree. The new words carry no value, and the forbidden scan was clean on every run.
- A card never fills without the sheet's approval. The probe only refuses earlier; `begin` and the gate are unchanged.

## Verification

- `cd /private/tmp/fsb-261216-pn6/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` (with the JAVA_HOME and ANDROID_HOME prefix) gave BUILD SUCCESSFUL: 101 suites, 1051 tests, 0 failures, 0 errors, 1 skipped (the existing `LanInteropTest`), with the forbidden scan clean (12 needles). The baseline was 1043.
- `cd /private/tmp/fsb-261216-pn6/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .` gave 46 suites and 465 tests, 465 passed and 0 failed, with `tsc` clean. The baseline was 463.
- The plan's hard rules were checked by grep after the last commit:
  - no `negative` or `USE_PIN` in `VaultScreenOps.kt` or `VaultController.kt`;
  - no `VaultLock` or `VaultTabKey` in the six vault store files;
  - no forbidden call in `VaultTab`, `VaultScreenOps` or `VaultCopy`;
  - no forbidden name in the shell's `Vault*.kt`;
  - `VaultLock.kt` and `VaultTabKey.kt` changed in comment lines only;
  - `OverlayBadge.kt`, `errors.ts`, `package.json` and `build.gradle.kts` untouched.

## Round 2

**Source review:** 261216-pn6-REVIEW-2.md, a re-review of `79c4426` through `01773a8`: 0 critical, 3 warnings, 4 info, plus one overstated test. It found no blocker, and every security invariant held.
**Fixed at:** 2026-12-16 21:57 CST, on top of `01773a8`.
**Result:**
- 8 items in scope: 7 fixed, 1 recorded with no code change (WR-02).
- IN-03 is fixed in part. The rest is recorded as a limit.

### Round 2 commits

| Commit | Items | Message |
|--------|-------|---------|
| `9b81121` | WR-01 | treat a version-1 vault whose old key is gone as lost, so the tab offers a new vault and fills never say an update is pending |
| `3f48578` | WR-03 | stop the tab's operations on the lock generation they opened in, so a prompt answered while the activity is stopped never writes Not updated on the Locked tab |
| `e5a4286` | IN-01, the overstated test | drop the untested new key when a first write's or the update's wrap throws or fails its check, and prove the next write works only through that drop |
| `dbc99ee` | IN-02 | take a first write's key back out of memory when its commit fails or throws, so no key stays that never reached the disk |
| `8e63179` | IN-03 | refuse a fill before any sheet when the vault file is missing, empty or over the size limit |
| `b1162b7` | IN-04 | end the vault_key_invalidated and vault_unreadable reasons with the owner's step, since the server drops a vault code's hint |
| `74a46a6` | WR-01, WR-02, WR-03, IN-03 records | record the second review's fixes, the old key's known limit and the phone checks they need |

Every message starts `fix(quick-261216-pn6): `. None has a trailer. Each commit staged named paths only, and none touches `.planning/`.

### Round 2 findings

| Item | Status | Commit | What changed |
|------|--------|--------|--------------|
| WR-01 | fixed: requires human verification | `9b81121` | Details below the table. |
| WR-02 | recorded | `74a46a6` (DEVICE-GAP only) | No code change, as decided. For `fsb.phone.vault.aes`, `UnrecoverableKeyException` still reads as invalidated, which 261216-cvu chose because some keystores report an invalidated biometric key that way. The delete stays behind the confirm dialog and a second check. DEVICE-GAP records this as a known limit kept from 261216-cvu, and check 19 asks the owner to note it if it ever appears on the S24 with no enrollment and the screen lock untouched. |
| WR-03 | fixed: requires human verification | `3f48578` | Details below the table. |
| IN-01 | fixed | `e5a4286` | A first write whose wrap throws now calls `dropNewKey()`, as a failed check already did. `VaultRewrap.Ports` gains `dropNew()`, called when the update's wrap throws (NoScreenLock or any other error) or its check fails. The store's ports delete `fsb.phone.vault.key` only when it is safe: `dropNewKey` while no key is stored, `dropNew` while the stored blob is still version 1. Tests cover each branch, and show that the next run succeeds. |
| IN-02 | fixed | `dbc99ee` | The new top-level `commitFirstWrappedKey(prefs, blob)` backs the port's `commitKeyIfAbsent`. On a false or thrown commit it removes the key from memory while memory still holds that blob, as `commitWrappedKeyIfStill` does. A `DiskPrefs` test covers a false and a thrown commit, and a key already stored. |
| IN-03 | fixed in part, rest recorded | `8e63179`, `74a46a6` | When an updated vault's key step is ready, the probe now checks the vault file with `fileCanFill(file.isFile, file.length())`: present, not empty, and at most `KdbxHeaderCheck.Limits.MAX_FILE_BYTES`. Otherwise it answers `vault_unreadable` before any sheet. It reads the length only, never the content. Recorded: damaged content cannot be detected without decrypting, which the probe never does, so such a fill still answers `vault_unreadable` only after the sheet. A stale index that still lists a deleted card is not covered either; it answers `vault_entry_unavailable` after the sheet, as before. |
| IN-04 | fixed | `b1162b7` | Both reasons now end with the owner's step, edited in place on single lines.<br>- `vault_key_invalidated`: "Tell the user that the owner can start a new vault in the FSB app on the phone, which deletes its saved entries, and do not retry the fill." Its cause also names a removed screen lock.<br>- `vault_unreadable`: "Ask the owner to open the Vault tab in the FSB app on the phone, which says what is wrong and what to do, and do not retry the fill."<br>The JVM words test asserts both endings. The server refusal-words test runs both through the real formatter and asserts the step is in the printed text. No other `ResultWords` entry was touched. |
| Overstated test | fixed | `e5a4286` | `VaultSequenceTest`'s fake now models the key. Its `dropNewKey()` alone replaces a bad key with a working one, and `aReusedKeyWhoseWrapDoesNotOpenCommitsNothingAndIsDropped` no longer resets any toggle by hand. The claim "the next first write, on a fresh key, saves" therefore holds only if the code under test called the drop. |

**WR-01, in full:**
- A version-1 blob whose `fsb.phone.vault.aes` is gone now counts as lost, like an invalidated key. The new `VaultKeyWrap.biometricKeyGone()` is a `getKey` that answers no key; any throw reads as not gone. `biometricLost()` is `biometricKeyGone() || biometricInvalidated()`.
- `invalidated(prefs)` routes Biometric to `biometricLost()` and keeps None on `biometricInvalidated()`. So the recovery step offers the new vault, and `KeyUpdate` shows no update card.
- `probeCode`'s Biometric arm asks `oldKeyLost` first, before the screen lock, so a lost key answers `vault_key_invalidated` and never `vault_update_pending`. `probeFill` passes `VaultKeyWrap::biometricLost`.
- `biometricKey()` throws `VaultKeyLostException` for a missing key, and the tab's operations and the update map it to the lost-key sentence.
- The recovery panel's title and that sentence now name "a new fingerprint enrollment or a removed screen lock".
- A new test covers the arms, the order and the recovery step.

**WR-03, in full:**
- `VaultScreenOps` takes `openedIn`, the lock generation the tab made it at (`VaultScreenOps(activity, VaultLock.generation)`).
- Every gate that read `closed` now reads `stale() = closed || VaultLock.generation != openedIn`: `operate`, `unprompted`, `prompted` and its answer, `updateKey`, `promptUpdate` and its answer, `moveLegacy`, `LegacyMove.gone()`, `whenGapAllows` and `claim`.
- A prompt answered while the activity is stopped, after a lock in `onStop` or at screen-off, therefore runs nothing. It writes "The screen closed, so nothing was ...", never "Not updated..." or "Not unlocked...".
- The new pin `theOperationsStopOnTheLockGenerationNotOnlyOnClose` fails on the old code: it allows `closed` only inside `stale()`, and on the old file it counts 6 bare gates.
- DEVICE-GAP check 16 now covers an operation's prompt as well as the update's.

### Recorded rather than fixed in round 2

- **WR-02.** For the old key, a bare `UnrecoverableKeyException` still reads as invalidated, as 261216-cvu chose on purpose. A Keystore that only fails to answer for `fsb.phone.vault.aes` can show the new-vault panel and make fills answer `vault_key_invalidated` on a vault not yet updated. The delete is still behind the confirm dialog and `startNew`'s second check. DEVICE-GAP check 19 asks the owner to note it.
- **IN-03, the rest.** A vault file whose content is damaged, and an index that still lists a deleted card, pass the probe, because the probe never decrypts. They answer after the sheet, as `vault_unreadable` and `vault_entry_unavailable`.

### Round 2 verification

- `cd /private/tmp/fsb-261216-pn6/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL. 101 suites, 1055 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`). The forbidden scan was clean with 12 needles. That is round 1's 1051 plus 4 new tests.
- `cd /private/tmp/fsb-261216-pn6/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .` gave 46 suites and 465 tests, 465 passed and 0 failed, with `tsc` clean. One existing test was extended; none was added.
- The plan's grep rules still hold:
  - no `negative` or `USE_PIN` in `VaultScreenOps.kt` or `VaultController.kt`;
  - no `VaultLock` or `VaultTabKey` in the six vault store files (`VaultScreenOps.kt` now reads `VaultLock.generation`, and it is not one of them);
  - no forbidden call or name in the shell's vault files;
  - `OverlayBadge.kt`, `errors.ts`, `package.json`, `build.gradle.kts` and CLAUDE.md untouched;
  - Unit A's regions untouched.
- All six security invariants hold. `dropNew` and `dropNewKey` delete the new key only while nothing stored is under it, and the rewrap's order and put-back are unchanged.

---

_Fixed: 2026-12-16_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_
