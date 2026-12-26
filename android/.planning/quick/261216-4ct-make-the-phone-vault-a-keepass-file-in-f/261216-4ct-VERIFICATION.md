---
phase: quick-261216-4ct
verified: 2026-12-16T11:57:05Z
status: human_needed
score: 13/13 must-haves verified
overrides_applied: 0
head: e004feb
base: 13a2eaf
human_verification:
  - test: "Install a debug APK built from e004feb on a phone (Android 11 to 17). Add a login and a card, open the list, remove one."
    expected: "kotpass opens, saves and re-verifies the file on ART. Each add and remove takes exactly one fingerprint, with no second Keystore prompt."
    why_human: "The JVM tests use real kotpass and the real file code, but fakes for the Keystore and prefs. ART's XML parser and crypto providers, and BiometricPrompt, only run on a device."
  - test: "With an agent paired and the login's app in front, call list_credentials, then fill_credential. Repeat for a card with use_payment_method and a fields map (for example expiry and cvv)."
    expected: "The list comes back with no prompt. Each fill takes the approval sheet (for a card) and one fingerprint, then types every named ref. The sheet and prompt name the card as title, brand and last four."
    why_human: "Real accessibility nodes, real BiometricPrompt and the real approval sheet. Grep and JUnit cannot drive them."
  - test: "On a phone that saved a login and a card with an earlier build, open the phone vault and use the 'Move N entries to the new vault' row. Cancel the second prompt once, then run it again and approve every prompt."
    expected: "The cancel deletes nothing and the row still counts both. The full run shows one prompt per entry, then one for the write. Each prompt appears cleanly after the previous one closes (PromptGap). The row then disappears, and the list shows the moved login and card."
    why_human: "This needs legacy ciphertexts under the real Keystore key, and the timing of system biometric dialogs."
  - test: "Enroll a new fingerprint, then call fill_credential, then open the phone vault settings screen."
    expected: "The fill refuses with vault_key_invalidated, and the file is still there. The screen offers 'Start a new vault' behind a confirm dialog. Cancel changes nothing. Confirm empties the vault, and the next save takes one fingerprint. On a phone with no file and no wrapped key, the first save replaces the Keystore key, and any legacy entries show as unable to be moved."
    why_human: "KeyPermanentlyInvalidatedException comes only from a real Keystore after a real enrollment."
  - test: "Owner decision: accept the WR-04 change to the binding answer on vault_key_invalidated."
    expected: "CONTEXT said the words should point to restoring from a .kdbx export. The shipped words point instead to 'Start a new vault', which deletes the locked file, because Unit 3 has no export. The file is never deleted automatically: only the owner's confirmation in a dialog deletes it. The owner should accept or reject this."
    why_human: "It departs from an orchestrator binding answer and adds a destructive, owner-confirmed path. The owner has to decide."
  - test: "Time a fill, from the fingerprint to the first typed character."
    expected: "No visible delay beyond today's fill. A JVM opens a small own file in tens of milliseconds."
    why_human: "Performance feel on a real device."
---

# Quick task 261216-4ct: Verification Report

**Goal:** Make the phone vault a KeePass file in FSB's format, with one fingerprint per use. This is Unit 3 of the owner's plan: storage, model, migration and the agent contract. It adds no new tab.
**Verified:** 2026-12-16T11:57:05Z, at HEAD `e004feb` on branch `quick-261216-4ct`, over `13a2eaf..HEAD`.
**Status:** human_needed
**Re-verification:** No. This is the first verification.

## Goal Achievement

### Observable Truths

| # | Truth (PLAN must_haves) | Status | Evidence |
|---|---|---|---|
| 1 | One file, `filesDir/fsb-phone-vault.kdbx`, in FSB's own-file format: KDBX 4.0, AES-256, GZip, AES-KDF at 1 round. It is keyed by a random 32-byte raw key file, and written to a temp file, synced and renamed. | VERIFIED | `VaultFile.create` overrides the header to `FormatVersion(4,0)`, `BaseCiphers.Aes`, `GZip` and `KdfParameters.Aes(rounds = 1UL)` with `Credentials.from(copy)` of a 32-byte key (VaultFile.kt:64-87). `save` writes `TEMP_NAME`, calls `fd.sync()`, reads it back, verifies, then calls `renameTo(NAME)` (VaultFile.kt:144-169). `VaultStore` uses `context.filesDir` (VaultStore.kt:79,186). `VaultFileTest.theOwnFileIsKdbx40AesAesKdfAtOneRoundAndGzip` passes. **Independent check:** a scratch Java harness, outside the repo and since deleted, built an own file with the compiled `VaultFile.create`, `VaultModel.createLogin`, `VaultModel.createCard` and `VaultFile.save`. FSB's engine at the pin opened it with `loadInternal(bytes, key)` (2 entries) and with `openFile(bytes, {keyFile})` (`4.0 aes aes`, 2 entries). That confirms D-01's same-composite-key claim. |
| 2 | FSB's own engine opens a file the new phone code wrote. read-export.cjs prints the visible login, the card and the hidden login with agentVisible false. | VERIFIED | I re-ran `read-export.cjs` myself on both files. One was `phone-export.d13.kdbx` (SHA-256 `b29942e0...0735`, the same as in the SUMMARY). The other was `phone-export.kdbx`, which my own forced test run had just rewritten. Both printed `4.0 argon2d aes`, `{"kind":"login","agentVisible":true,"group":"FSB"}`, `{"kind":"card","agentVisible":true,"group":"FSB"}` and `{"kind":"login","agentVisible":false,"group":"Work"}`, with exit 0. The output is logged verbatim in the SUMMARY. |
| 3 | Each fill, add, remove and migration write takes exactly one biometric prompt for the vault key. VaultSequenceTest proves one cipher use per operation. The key bytes are zeroed and the database dropped afterwards. | VERIFIED | `VaultSequence.run` calls exactly one of `wrap` or `unwrap` (VaultSequence.kt:79-97). Its `finally` zeroes the key and closes `KeyCopies`, which zeroes every copy kotpass kept (VaultSequence.kt:160-164; VaultFile.kt:31-43). Controller: one `authenticateVault` per fill (VaultController.kt:146-163). Settings: one per `operate` (VaultActivity.kt:313-346). `eachOperationUsesTheCipherOnce`, `theKeyArrayIsZeroedOnSuccessAndOnFailure` and `everyKeyCopyKotpassKeepsIsZeroedWhenTheRunEnds` pass. |
| 4 | A first write commits its new wrapped key on the vault executor only while `vault.key` is absent, and otherwise aborts with nothing written. A fill with no wrapped key is refused as vault_unreadable. A file with no key is never overwritten. | VERIFIED | `commitKeyIfAbsent` checks `contains(VaultIndex.KEY)` before `putString`, and runs on the single `fsb-vault` executor (VaultStore.kt:32,172,196-199). With `wrapping`, a stored key gives KeyRace and an existing file gives Unreadable, both before the cipher is used (VaultSequence.kt:80-89). `keyChoice(false, *, false)` gives Refused, which leads to `finish(fill, "vault_unreadable")` (VaultController.kt:146-150). Tests `aFirstWriteThatLosesTheKeyRaceWritesNothing`, `aFirstWriteNeverCoversAFileThatHasNoKey` and `theKeyChoiceFollowsTheOrphanRules` pass. |
| 5 | list_credentials returns exactly id, package, title, username, group. list_payment_methods returns exactly id, package, title, cardBrand, last4, cardholderName, expiryMonth, expiryYearLast2. Both read from the plaintext index with no prompt. No password, card number, CVV, PIN, notes or billing value is ever listed or stored in the index. | VERIFIED | `IndexEntry.metadata` builds exactly those key sets (VaultIndex.kt:37-57). The list branch reads `VaultStore.index(...).agentEntries(...)` before any prompt (VaultController.kt:53-58). `toJson` stores only ids, apps, names, flags, brand, last4, holder, expiry and the `has` names (VaultIndex.kt:78-102). The card title and holder pass FSB's `holdsCardNumber` guard, ported line for line from vault-model.js:566-613. `listMetadataHasFsbsKeysOnlyAndTheCardNumberGuard` and `theIndexHoldsNoSecretFromTheKeePassXcFixture` pass. |
| 6 | Login and card entries with no androidapp:// package stay in the index with no package, and the settings screen shows them as No app. agentEntries never returns them. | VERIFIED | `build` keeps every Login and Card with `apps` possibly empty (VaultIndex.kt:118-123). `agentEntries` requires `app in it.apps` (VaultIndex.kt:73-76). The settings screen shows `entry.apps.firstOrNull() ?: "No app"` (VaultActivity.kt:282). `loginsAndCardsWithNoAppAreKeptAndNeverOfferedToAnAgent` passes. |
| 7 | An entry that is BrowserHideEntry, in the Recycle Bin, in a denied group (FSB's subgroup rule), without a package, or for another app is never listed or filled. A switched-off kind is refused with vault_logins_disabled or vault_cards_disabled. | VERIFIED | `isAgentVisible` and `inDeniedGroup` match FSB's site-match.js:322-347 and vault-model.js:540-548 exactly. Listing filters through `agentEntries`. A fill re-checks against the opened file in `fillCheck` (VaultFillCheck.kt:43-48). The switch lines sit between `blocked()` and the list branch (VaultController.kt:48-51) and again after the open (VaultController.kt:194-195). `hiddenBinnedAndDeniedEntriesAreIndexedButNotAgentEntries` and the VaultSafetyTest `fillCheck` cases pass. |
| 8 | Every open checks the KDBX header against FSB's IMPORT_LIMITS before any KDF runs. It refuses non-KDBX files, refused versions, Twofish and over-limit KDF parameters. | VERIFIED | `VaultFile.decode` runs `KdbxHeaderCheck.check(bytes, own)` before `decoder` (VaultFile.kt:111-116). `open` goes through `decode`. The only `KeePassDatabase.decode` call is in the private `kotpassDecode` (VaultFile.kt:127-128), and no other main source calls it. The limits equal kdbx-engine.js:107-116. KdbxHeaderCheckTest passes with 8 tests, including `aRefusedHeaderNeverReachesTheDecoder`. |
| 9 | use_payment_method with a fields map fills each named ref from the one decrypted card, after the approval sheet and one biometric. An empty requested field is refused as vault_field_empty, with unfilled, both before the fingerprint and after the open. The server accepts an object or a JSON string, validates it, and strips it for a browser. | VERIFIED | The pre-sheet refusal is at VaultController.kt:68-69, and the post-open `Empty` is at VaultController.kt:196. `apply` writes the number, then each `CardField` (VaultController.kt:246-252). On the server: `phoneCardFields` (a `z.preprocess` JSON string into a strict object) is in tools/vault.ts, `validCardFields` in parity-tools.ts:97-110, and `PHONE_ONLY_VAULT_KEYS = ['ref', 'username_ref', 'fields']` in adapt.ts:266. phone-adapt.test.ts covers acceptance, every refusal, the browser strip and the string form. |
| 10 | vault_field_empty is worded for logins and cards. It always carries unfilled: "password" (and "username" when asked for and empty) for a login, and "number" or the card field keys for a card. | VERIFIED | The ResultWords.kt entry is worded for "login or card" and names `unfilled`. `fillCheck` builds `username`/`password` for a login and `number` followed by the wire keys for a card (VaultFillCheck.kt:50-67). `failure` adds `"unfilled"` (VaultController.kt:307), and BridgeClient serializes the list (BridgeClient.kt:471). ResultWordsTest and `phone-refusal-words` pass. |
| 11 | A cvv ref accepts a "Security code" label, and a postal ref accepts "ZIP code" or "Postal code". "SMS code" and a bare "Verification code" are refused. Login and card-number refs keep today's one-time-code refusal. | VERIFIED | `vaultFieldAccepts` uses `oneTimeOnly` for CardCvv and BillingPostalCode, and `PasswordMask.matchesOtp` for every other kind. `cardLabel` and `loginLabel` are byte for byte LiveTree's (VaultFieldRules.kt:34-72). `LiveTree.vaultField` now calls `vaultFieldAccepts(` (LiveTree.kt:36). VaultFieldRulesTest passes with 9 tests, including these exact labels. |
| 12 | Legacy ciphertexts move into the file from the "Move N entries to the new vault" row, Luhn-failing 12 to 19 digit cards included. They are deleted only after the file write and the index commit succeed. A cancel or a failure deletes nothing. | VERIFIED | The row is at VaultActivity.kt:184. `migrate` uses `createCard(..., legacy = true)` (VaultMigration.kt:54-58). `writeCard` with `legacy` accepts `CARD_LENGTH` with no Luhn check (VaultModel.kt). `removeLegacy` runs only when `legacyIds` is non-empty and the index committed (VaultSequence.kt:152-158). A cancel clears the records and returns early (VaultActivity.kt:394-397). `aLegacyCardThatFailsTheLuhnCheckStillMoves`, `aMoveRemovesItsLegacyEntriesOnlyAfterTheFileAndTheIndex` and the `nothingIsRemoved*` tests pass. |
| 13 | OTP keys, FSB's extra fields, history, attachments and custom data survive open, edit and save. The vault file and its temp file stay out of backup and device transfer. | VERIFIED | Writers copy the entry and change only the named fields (VaultModel.kt writeLogin and writeCard). `aKeePassXcRoundTripKeepsWhatFsbReads` checks otp, TOTP Seed and Settings, protected extra fields, KP2A_URL, history, tags, colour, custom data, the attachment, deleted objects and meta custom data. Both XMLs exclude both names in every section (data_extraction_rules.xml for cloud-backup and device-transfer, and backup_rules.xml). BackupRulesTest builds the lines from `VaultFile.NAME` and `VaultFile.TEMP_NAME`. |

**Score:** 13/13 truths verified.

### Required Artifacts

| Artifact | Status | Details |
|---|---|---|
| `vault/VaultModel.kt` | VERIFIED | 769 lines. No `android.*` import. The metadata, guard, visibility and denied-group functions were checked line by line against vault-model.js and site-match.js at the pin. |
| `vault/KdbxHeaderCheck.kt` | VERIFIED | 328 lines. IMPORT_LIMITS, version and cipher gates, own-file rules and a device gate. |
| `vault/VaultFile.kt` | VERIFIED | 204 lines. Create, open, decode, save (with FSB's verifyInternal reopen), `NAME` and `TEMP_NAME`, digest. |
| `vault/VaultIndex.kt` | VERIFIED | 189 lines. `org.json` only. Reserved keys, agentEntries, exact metadata. |
| `vault/VaultKeyWrap.kt` | VERIFIED | Alias `fsb.phone.vault.aes`, spec unchanged, `WRAP_AAD`, no `setInvalidatedByBiometricEnrollment`. |
| `vault/VaultSequence.kt` | VERIFIED | Pure. Key, then file, then op, then file, then index, then legacy removal. Orphan rules. |
| `vault/VaultStore.kt` | VERIFIED | One `fsb-vault` executor, `operationCipher`, Android ports, switches, denied set. |
| `vault/VaultFillCheck.kt` | VERIFIED | Pure post-open check, including `unfilled`. |
| `vault/VaultMigration.kt` | VERIFIED | `legacyKeys`, `migrate` with the legacy card mode, idempotent through `FSB_LegacyKey`. |
| `project/VaultFieldRules.kt` | VERIFIED | Per-kind label and one-time-code rules. Used by LiveTree. |
| `test/resources/kdbx/fsb-export.kdbx` | VERIFIED | `cmp` matches the prep source. All 11 other fixtures and FSB-LICENSE also match byte for byte. |
| `vendor/fsb/mcp/src/phone/parity-tools.ts` | VERIFIED | `fields: cardFields` declared, `validCardFields` exported and used in `validate`. |

### Key Link Verification

| From | To | Via | Status |
|---|---|---|---|
| VaultController.handle | VaultIndex.agentEntries | VaultController.kt:53, after `blocked` and both switch lines | WIRED |
| VaultController.authenticate | VaultStore.operationCipher | `operationCipher(service, write = false)` (VaultController.kt:146); Refused leads to vault_unreadable | WIRED |
| VaultStore.operationCipher | VaultKeyWrap.unwrapOperation | VaultStore.kt:83 (Unwrap); Wrap goes through `wrapOperation` and VaultRecovery | WIRED |
| VaultStore.run | VaultSequence.run | VaultStore.kt:174 on the executor | WIRED |
| VaultFile.open | KdbxHeaderCheck.check | `open` to `decode` to `check` (VaultFile.kt:94,111) | WIRED |
| LiveTree.vaultField | vaultFieldAccepts | LiveTree.kt:36 | WIRED |
| tools/vault.ts | parity-tools.ts | imports `CARD_FIELD_KEYS` and `CARD_FIELDS_DESCRIPTION`; adapt runs `phoneToolRequest`, which runs `validate` and `validCardFields` | WIRED |
| adapt.ts | phoneHook | `PHONE_ONLY_VAULT_KEYS` includes `'fields'` (adapt.ts:266,284-287) | WIRED |
| BackupRulesTest | VaultFile.NAME and TEMP_NAME | BackupRulesTest.kt:22-23 | WIRED |
| VaultActivity | VaultMigration | "Move $legacy ... to the new vault" row; `moveLegacy`, then `operate`, then `VaultMigration.migrate` | WIRED |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| list_credentials and list_payment_methods answers | `choices.map { it.metadata(app) }` | prefs `vault.index`, rebuilt from the file on every save and on a stale digest | yes | FLOWING |
| Fill values | `FillCheck.Ready(FillValues)` | the opened file under the unwrapped key, on the vault thread | yes | FLOWING |
| Settings list | `VaultStore.index(this).ownerEntries()` | the same index | yes | FLOWING |

### Behavioral Spot-Checks and Command Runs

| Check | Command | Result | Status |
|---|---|---|---|
| Android build and unit tests | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` (the first run was up to date, so I forced it with `--rerun` on the test task) | BUILD SUCCESSFUL. 60 suites and 555 tests: 0 failures, 0 errors, 1 skip (the existing `LanInteropTest`). `checkForbidden`: "forbidden scan clean (12 needles)". | PASS |
| Server tests | `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 45 suites and 455 tests, 455 passing, 0 failing | PASS |
| Typecheck | `npx tsc --noEmit -p .` in `vendor/fsb/mcp` | exit 0 | PASS |
| D-13, the SUMMARY's file | `read-export.cjs ... phone-export.d13.kdbx 'phone fixture passphrase'` | the visible login, the card, and the hidden login with agentVisible false | PASS |
| D-13, freshly written | the same command on `phone-export.kdbx` after my forced test run | the same three lines | PASS |
| Own-file parity (D-01) | scratch harness with FSB's `loadInternal` and `openFile({keyFile})` | both opened, 2 entries, `4.0 aes aes` | PASS |
| kotpass supply chain | `shasum -a 256` of the cached jar against Maven Central's `.sha256` | both `3a010e5d...f24ac` | PASS |

### Hard Rules over `git log 13a2eaf..HEAD` and its diff

| Rule | Check | Result |
|---|---|---|
| Forbidden foreground-service word | the term spelled as two halves, searched in the diff, the commit messages, and the whole tree compared with 13a2eaf (case-sensitive and case-insensitive) | 0 in the diff, 0 in the log. The tree's files and counts are identical to 13a2eaf, so the hits are pre-existing. |
| No Co-Authored-By | `git log --format=%B \| grep -ci co-authored-by`, plus a check for any trailers | 0. No trailers at all. |
| No emoji | perl scan of added lines and commit messages (U+1F000-1FAFF, 2300-23FF, 2600-27BF, 2B00-2BFF, FE0F) | none |
| Protected files | `git diff --quiet 13a2eaf HEAD` on OverlayBadge.kt, ConsentActivity.kt and schema-bridge.ts, plus a name-only scan for IndicatorTest.kt | untouched |
| Commit subject form | `grep -vc '^[a-z]*(quick-261216-4ct): '` | 0 |

### Requirements Coverage (D-01 to D-13)

| ID | Status | Evidence |
|---|---|---|
| D-01 Storage | SATISFIED | Truth 1. I opened the own file in FSB's engine myself. |
| D-02 Key wrap | SATISFIED | VaultKeyWrap alias and spec unchanged, constant AAD, prefs key `vault.key`. |
| D-03 One operation, one prompt | SATISFIED | Truth 3. The device check is under human verification. |
| D-04 Plaintext index | SATISFIED | Truths 5 and 6. |
| D-05 Model | SATISFIED | VaultModelTest (24 tests) and the round trip. |
| D-06 Apps | SATISFIED | Own-app fill, no-app entries never offered, NoGoList and own package on save (`VaultEntryRules.appAllowed`) and on fill (`blocked`). |
| D-07 Migration | SATISFIED | Truth 12. |
| D-08 Agent parity | SATISFIED | Truths 5, 9, 10 and 11; redaction in TypedSecrets and `rememberCard`. |
| D-09 Switches | SATISFIED | On by default; worded refusals; the pinned order extended. |
| D-10 Header checks | SATISFIED | Truth 8. |
| D-11 Backup | SATISFIED | Truth 13. |
| D-12 Fixtures | SATISFIED | All 12 files and FSB-LICENSE `cmp` clean. |
| D-13 Write check | SATISFIED | Truth 2, re-run by me. |

No orphaned requirements. The PLAN declares D-01 to D-13 and every one is covered.

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|---|---|---|---|
| None among the changed files | TBD, FIXME, XXX, TODO, HACK, placeholder | none | The scan was clean. |
| VaultStore.kt:110-113, VaultActivity.kt:383 | `markLegacyLost` writes a vault pref from the main thread, although the class comment says only the executor writes vault prefs | Info | It writes a different key (`vault.legacy.lost`), so the `commitKeyIfAbsent` atomicity on `vault.key` holds. Only the comment overstates. |
| VaultFile.kt:163 | no directory fsync after the rename (review IN-01) | Info | Deferred by the fix request. A narrow power-loss window during a move. |
| VaultFile.decode with own = false | no GZip or XML size cap and no DOCTYPE refusal (review IN-04) | Info | Not reachable in Unit 3. It must be closed before Unit 4's import. |
| VaultActivity move | a rerun prompts again for entries already moved (review IN-05) | Info | UX only. Deferred. |

### Human Verification Required

The checks that need a real phone are logged in `android/DEVICE-GAP.md`, with a six-step manual script. They are also in the frontmatter above.

1. **kotpass on ART, add and remove.** Install on a phone, add a login and a card, and remove one. Each takes one fingerprint, and the file opens, saves and re-verifies on ART.
2. **Agent fill.** Run list_credentials and fill_credential, then use_payment_method with a `fields` map. There is no prompt to list. Each fill takes the sheet (for a card) plus one fingerprint, and every named ref is typed.
3. **Real legacy move.** Cancelling deletes nothing. A full run takes one prompt per entry plus one for the write, and each prompt shows cleanly after the last (PromptGap).
4. **Key invalidation.** After a new enrollment, a fill refuses with `vault_key_invalidated`. "Start a new vault" sits behind a confirm dialog. With no file and no wrapped key, the first save replaces the key.
5. **Owner decision.** WR-04 replaced CONTEXT's binding wording, "restore it from a .kdbx export", with "start a new vault", which deletes the locked file after the owner confirms. Accept or reject.
6. **Fill latency.** Time from fingerprint to the first typed character.

### Gaps Summary

There are no gaps. I checked all 13 must-have truths against the code, not the SUMMARY. All 12 listed artifacts exist, are substantive and are wired. All 10 key links resolve.

I re-ran the three suites myself: Android 555 tests, server 455 tests, and tsc clean. I also re-ran D-13 myself on the SUMMARY's recorded file and on a freshly written one, with matching output.

Beyond the SUMMARY, I checked one thing on my own: the phone's own-format file, keyed by a raw 32-byte key, opens in FSB's `loadInternal` and `openFile({keyFile})`. That closes D-01's composite-key question against this commit's code, not only against research.

All hard rules hold over `13a2eaf..HEAD`. The status is human_needed only because the biometric prompts, a real legacy migration, key invalidation and ART behaviour need a phone, and because one owner decision (WR-04's wording and destructive reset) is outstanding.

---

_Verified: 2026-12-16T11:57:05Z_
_Verifier: Claude (gsd-verifier)_
