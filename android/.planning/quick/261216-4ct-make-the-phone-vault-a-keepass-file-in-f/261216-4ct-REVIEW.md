---
phase: quick-261216-4ct
reviewed: 2026-12-16T11:23:26Z
depth: deep
files_reviewed: 28
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultMigration.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/PhoneVault.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/VaultFieldRules.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/TypedSecrets.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt
  - android/app/src/main/res/xml/backup_rules.xml
  - android/app/src/main/res/xml/data_extraction_rules.xml
  - android/app/build.gradle.kts
  - vendor/fsb/mcp/src/phone/adapt.ts
  - vendor/fsb/mcp/src/phone/parity-tools.ts
  - vendor/fsb/mcp/src/tools/vault.ts
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/ (KdbxHeaderCheckTest, VaultFileTest, VaultIndexTest, VaultMigrationTest, VaultModelTest, VaultSafetyTest, VaultSequenceTest)
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/VaultFieldRulesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt
  - vendor/fsb/mcp/test/phone-adapt.test.ts
findings:
  critical: 1
  warning: 7
  info: 9
  total: 17
status: issues_found
fix_status: 13 fixed, 4 deferred
---

# Quick task 261216-4ct: Code Review Report

**Reviewed:** 2026-12-16T11:23:26Z
**Depth:** deep
**Files Reviewed:** 28 (the diff `13a2eaf..HEAD`, minus `.planning` and the test fixtures)
**Status:** issues_found

## Summary

The review traced the vault from the bridge (`VaultController.handle`) through the index, the key choice, the prompt, `VaultStore.run`, `VaultSequence.run` and `VaultFile`. It also traced it from the settings screen (`VaultActivity`) through the same sequence. The model and the header check were compared line by line with FSB's `vault-model.js`, `site-match.js` and `kdbx-engine.js` at the pin. kotpass 0.13.0's `Credentials`, `EncryptedValue`, header and VariantDictionary readers, and `removeEntry` were read to check the assumptions the code makes about them.

**What holds:**
- **Secrets on the bridge.** No raw secret reaches the bridge, the index, an exception message or a `toString`. List answers carry FSB's keys only. A card title and holder pass FSB's card-number guard. `unfilled` carries field names only.
- **Header check.** The one `KeePassDatabase.decode` call sits behind `KdbxHeaderCheck.check`. The checker and kotpass resolve duplicate header fields and VariantDictionary keys the same way (last one wins), and they read the KDF numbers with matching types. No header passes the checker and then costs kotpass more than the limits allow.
- **Key, file and index order.**
  - A first write commits its key only while none is stored, on the one vault thread, and before the file.
  - A file that has no key is never overwritten.
  - Legacy keys are deleted only after the file write and the index commit, and only for records the opened file carries.
  - A process crash at any step leaves either a key and no file, which opens as an empty vault, or the file the key opens.
- **Agent visibility.** Hidden entries, binned entries, entries in a denied group (FSB's root-only rule) and entries with no app are excluded from listing and from filling. The fill re-checks against the opened file.
- **Server.** The fields map is validated on the server and on the phone with the same rules, and a browser never receives it.
- **Backups.** Both XMLs exclude the file and its temp file in every section.
- **Project rules.** No forbidden substring, no emoji in added lines, no trailers in `git log 13a2eaf..HEAD`, and none of the four protected files was touched.

**Defects:**
- **One critical.** A save is never verified before it replaces the only copy of the vault. FSB's own service guards this with `verifyInternal`, and backups and export are both unavailable, so a bad save cannot be recovered.
- **Seven warnings:**
  - an index-commit failure is reported as "nothing saved" after the file was saved;
  - the key copy kotpass keeps is never zeroed;
  - the card approval sheet lost the brand and last four;
  - an invalidated Keystore key before the first write is a permanent dead end, with wording that points at an export that does not exist;
  - the new label rules accept fields they should not;
  - the move chain fires biometric prompts back to back;
  - the post-open card check does not re-check that the fill's fields are still allowed.

## Fix status

Fixed by the code fixer on 2026-12-16, one commit per finding, each with a test that fails without it. IN-02 is the exception: it needed no change in behaviour.

| Finding | Status | Commit |
|---|---|---|
| CR-01 | fixed | `ef52301` |
| WR-01 | fixed | `8867f5d` |
| WR-02 | fixed | `c8cc1be` |
| WR-03 | fixed | `d06511d` |
| WR-04 | fixed, device check logged | `f0637ef` |
| WR-05 | fixed | `8122e4e` |
| WR-06 | fixed, device check logged | `f7a07fa` |
| WR-07 | fixed | `0c7b147` |
| IN-01 | deferred | none |
| IN-02 | fixed, no behaviour change | `e004feb` |
| IN-03 | fixed | `2f7bc79` |
| IN-04 | deferred to Unit 4 | none |
| IN-05 | deferred; leftover line reworded | `8867f5d` |
| IN-06 | fixed | `d52192d` |
| IN-07 | fixed | `567fcf0` |
| IN-08 | fixed | `2492399` |
| IN-09 | deferred | none |

## Critical Issues

### CR-01: A save replaces the only vault file without reopening it first, unlike FSB's commit

**Status:** fixed in `ef52301`. `VaultFile.save` writes the temp file, reads it back, reopens it under the vault key after the header check, and compares entry ids and kinds and group ids with the saved database before the rename; a mismatch deletes the temp file, keeps the old file and fails the run.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:120-135`, `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:112-120`

**Issue:** `VaultFile.save` encodes the database, syncs the temp file and renames it over `fsb-phone-vault.kdbx`. Nothing checks that the vault key opens the new bytes, or that they hold the entries and groups the database held. FSB's `commit` (vault-service.js:808-826) always runs `verifyInternal(bytes, vaultKey, db)` (kdbx-engine.js:674-681) before the revision is committed. That check reopens the bytes with the vault key and compares entry and group ids. The port dropped this step, and the SUMMARY does not list it as a deviation.

The failure is not hypothetical. Task 1's deviation 1 records that zeroing the kotpass key copy "would quietly corrupt the database's credentials. The next save would then write a file the vault key cannot open." `verifyInternal` exists to catch exactly that class of bug. In this unit, the vault file and its prefs are excluded from backup and transfer, and there is no export until Unit 4. So one bad encode (a kotpass bug on ART, a future change to key handling, a credentials object mutated elsewhere) renames an unopenable file over the only copy, and every entry is lost for good.

**Fix:** Verify the bytes before the rename, and fail the run, with the old file kept, when they do not reopen:

```kotlin
// VaultFile
fun save(db: KeePassDatabase, dir: File, key: ByteArray, random: SecureRandom = SecureRandom()): String {
    val bytes = encode(db, random)
    val reopened = open(bytes, key)                      // header check + decode under the vault key
    val want = views(db).map { it.id }.sorted()
    if (views(reopened).map { it.id }.sorted() != want) throw IOException("the saved vault does not match")
    // ... then temp, fd.sync(), rename, as today
}
```

Pass the unwrapped key through `VaultPorts.writeFile(db, key)`, so `VaultSequence.run` hands over the same `unlocked` array it already holds. Add a `VaultSequenceTest` case whose encoder writes bytes under the wrong key (for example, a database whose credentials were swapped). It should assert `Failed(OpError)`, the old file bytes unchanged, and no legacy removal.

## Warnings

### WR-01: A failed index commit after the file is written is reported as "Nothing was saved", which invites duplicate entries

**Status:** fixed in `8867f5d`. A written file is `Done` whatever the index commit does; a stale index keeps the legacy keys and is rebuilt on the next run.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:113-117`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt:382-386`

**Issue:** In this case `writeFile` has already renamed the new file into place, then `commitIndex` returns false (or throws). The run answers `Failed(OpError)`, and `stopped(OpError, verb)` tells the owner "Nothing was saved." (or "Nothing was removed."). The entry is in the file. An owner who believes the message adds it again and gets a duplicate login or card in the file. A removed entry stays listed until a later run rebuilds the stale index.

**Fix:** Once the file is written, the operation has happened. Return `Done` and leave the index to the digest-based rebuild, which already runs on the next operation. If the caller must know, return a distinct outcome:

```kotlin
val written = ports.writeFile(changed)
val indexedNow = runCatching { ports.commitIndex(VaultIndex.build(VaultFile.views(changed), written)) }.getOrDefault(false)
if (!indexedNow) indexed = false          // blocks legacy removal, as a failed rebuild already does
// fall through to Outcome.Done(answer.value)
```

Update `nothingIsRemovedWhenTheIndexCommitFails` so it asserts `Done`, no `removeLegacy`, and a stale index that the next run rebuilds.

### WR-02: The vault key copy that kotpass keeps is never zeroed, so the key outlives every operation in the heap

**Status:** fixed in `c8cc1be`. `KeyCopies` holds every copy handed to kotpass in one operation (the open's and the save's reopen) and `VaultSequence.run` closes it in `finally`. The test reads the array kotpass keeps.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:45-78`, `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:95,138-140`

**Issue:**
- `VaultFile.create` and `VaultFile.open` hand `Credentials.from(copy)` a fresh `key.copyOf()`, and zero it only when no database comes back.
- kotpass's `EncryptedValue.fromBinary` XORs that array in place and keeps it as `value`. The random salt lives in the same object, so the key can be recovered from that single object.
- `VaultSequence.run` zeroes only the caller's array in `finally`. Every fill, add, remove and move therefore leaves a recoverable copy of the vault key in the heap until garbage collection, which is unbounded.

This partly misses T-4ct-10 ("zero both arrays in `finally`") and the must-have "the key bytes are zeroed ... afterwards". Deviation 1 explains why the copy cannot be zeroed right after the open. It can be zeroed when the run ends, after the save, because the database is dropped at that point. `VaultSequenceTest.assertZeroed` checks only the arrays the ports hand out, so the test cannot see this.

**Fix:** Let the sequence own the copy and zero it in the same `finally`:

```kotlin
// VaultFile: take the copy the caller owns; never copy inside.
fun open(bytes: ByteArray, keyCopy: ByteArray): KeePassDatabase = decode(bytes, Credentials.from(keyCopy), own = true)

// VaultSequence.run
val copy = unlocked.copyOf()
try { opened = if (bytes == null) VaultFile.create(copy) else VaultFile.open(bytes, copy) ... }
finally { key?.fill(0); copy.fill(0) }     // after writeFile, when the database is no longer used
```

Extend `theKeyArrayIsZeroedOnSuccessAndOnFailure` so it captures the array passed to `Credentials.from`, for example through an injectable `credentials` factory, and asserts that it is zeroed after the run.

### WR-03: The card approval sheet and prompt no longer show the brand and last four when the card has its own title

**Status:** fixed in `d06511d`. The sheet and the prompt say, for example, "Work card, Visa 4242".

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt:86-89`, `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:102-103,151`

**Issue:** Before this change, `gate.open("use_payment_method", ..., fill.entry.masked)` showed the masked number ("•••• 1111") on the sheet. Now the details are `cardApprovalDetails(fill.entry.title, ...)`, which is the title alone plus the field names. The same goes for the biometric subtitle (`"${app}  ${title}"`).

A card titled by its owner, or imported from KeePassXC or Bitwarden with a name such as "Work card" or "Amex Gold", reaches `ConfirmationActivity` as "Fill your card? / com.shop / Work card, with cvv". Nothing on it lets the owner confirm which card will be charged. FSB's own approval shows the card's title, brand, last 4 and expiry (the `use_payment_method` description in `tools/vault.ts`). The sheet's fixed text, "FSB fills the saved number after biometric approval", also no longer says the CVV and billing fields will be typed.

**Fix:** Build the details from the index entry's metadata, which holds no secret:

```kotlin
internal fun cardApprovalDetails(entry: IndexEntry, fields: Collection<CardField>): String {
    val brand = VaultModel.BRAND_LABELS[entry.cardBrand] ?: VaultModel.BRAND_LABELS.getValue("unknown")
    val card = listOfNotNull(entry.title, "$brand •••• ${entry.last4}".takeIf { entry.last4.isNotEmpty() },
        entry.expiry.takeIf { it.isNotEmpty() }?.let { "exp $it" }).distinct().joinToString(", ")
    val named = CardField.entries.filter { it in fields }
    return if (named.isEmpty()) card else "$card. Also fills ${named.joinToString(", ") { it.wire }}"
}
```

Use the same string for the prompt subtitle.

### WR-04: An invalidated Keystore key before the first write leaves the vault unusable for good, and the wording points to an export that does not exist

**Status:** fixed in `f0637ef`, with a device check logged in `android/DEVICE-GAP.md`. With no wrapped key and no file the first save replaces the Keystore key; legacy entries are marked unreadable and stay. With a file or a wrapped key the settings screen offers "Start a new vault" behind a confirm dialog. The words no longer mention an export.

**File:**
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt:30-50`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:81`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt:276-277,332-334,379-380`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:286-289`

**Issue:** Take a phone whose `fsb.phone.vault.aes` key was invalidated by a fingerprint enrolled after the earlier vault created it. That is common, because the key spec keeps `setInvalidatedByBiometricEnrollment` at its default.
- With no wrapped key yet, every add calls `wrapOperation()`.
- `wrapOperation()` calls `key(create = true)`, which returns the existing, invalidated key. `init` then throws `KeyPermanentlyInvalidatedException`.
- The screen says "A new fingerprint enrollment locked the vault, so nothing was saved. You can restore it from a .kdbx export."

There is no vault file, no export and no import in this unit, so the owner can never save anything. The "Move N entries" row also stays forever: its ciphertexts are under the same dead key, and the move fails with the same restore sentence.

For a phone that already has a file, `vault_key_invalidated`'s fix text tells the agent "The owner can restore the vault from a .kdbx export in the FSB app". No such screen exists until Unit 4, and with backups excluded there is no copy to restore from either. The SUMMARY notes the first case for the owner, but the shipped code and words are wrong today.

**Fix:**
- In `operationCipher(write = true)`, when there is no wrapped key and no file, catch `KeyPermanentlyInvalidatedException` from `wrapOperation()`. Delete the `fsb.phone.vault.aes` alias and generate a new key: nothing that alias protects can ever be decrypted again.
- Tell the owner that the earlier entries cannot be moved, and hide the move row when `decryptOperation` reports invalidation.
- Change both the settings sentence and the `vault_key_invalidated` words so they promise no export until Unit 4 ships one. For example: "A new fingerprint enrollment locked the phone's vault file. It cannot be opened on this phone."

### WR-05: The new label rules accept fields they were written to refuse

**Status:** fixed in `8122e4e`. The login and card number rules are unchanged.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/VaultFieldRules.kt:68-80`

**Issue:** Every pattern is a bare substring match with no word boundaries. That defeats the per-kind label check that T-4ct-02 relies on to keep a value out of the wrong field. Each case below was checked against `vaultFieldAccepts`:

| Field kind | Pattern hit | Label it wrongly accepts |
|---|---|---|
| `CardHolder` and `BillingName` | `name` | "Username", "Company name" |
| `BillingLine1` | `address` | "Email address", "IP address" |
| `BillingLine2` | `apt` | "Captcha" |
| `BillingLine2` | `unit` | "Community" |
| `BillingCity` | `city` | "Capacity", "Ethnicity" |
| `BillingState` | `state` | "Statement descriptor" |
| `CardExpiry` | `exp` | "Express delivery notes", "Export", "Experience" |
| `CardCvv` | `card[\s_-]*code` | "Gift card code", "Loyalty card code" |

The CVV row is the worst. The CVV, the most sensitive value a card fill types, goes into a plain gift-card or promo field, and that field submits it as something else. Its snapshot redaction then depends only on the standalone rule. `VaultFieldRulesTest` checks accepts and a few refusals, but none of these near misses.

**Fix:**
- Anchor the patterns on word boundaries, for example `\bname\b`, `\b(?:street|address)\b` with `e[\s_-]*mail` excluded, `\bapt\b|\bsuite\b|\bunit\b`, `\bcity\b|\btown\b`, `\bstate\b|\bprovince\b`, and `\bexp(?:iry|iration|\.)?\b|valid[\s_-]*thru|mm[\s/_-]*yy`.
- Exclude `gift|promo|voucher|coupon|loyalty|reward` from the CVV pattern.
- Exclude the login labels (`loginLabel`) from the holder and billing-name patterns.
- Add each row of the table above as a refusal case in `VaultFieldRulesTest`.

### WR-06: The move fires each biometric prompt from inside the previous prompt's success callback, but the code comment says it waits for the prompt to close

**Status:** fixed in `f7a07fa`. Needs the device check already in `android/DEVICE-GAP.md`: the next prompt waits for the window focus to return and 400 ms, or 2 s at most.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt:341-355,310-316`

**Issue:** `onAuthenticationSucceeded` runs `main.post { next(index + 1) }`, and the next `authenticateVault` is called on the next looper turn. At that point the system biometric dialog is still dismissing. The comment "The next prompt waits for this one to close" describes behaviour that `Handler.post` does not provide.

On devices where BiometricService refuses a new session while the last one is tearing down, the second prompt fails at once with `onAuthenticationError` (canceled or HW-unavailable). The chain then clears every record and reports "Not unlocked, so nothing was moved". The same happens for the final write prompt after the last entry. On such a device the move can never complete. DEVICE-GAP lists this as unchecked, but the shipped code asserts the opposite.

**Fix:** Start the next prompt only after the activity has its window focus back, which happens once the system dialog is gone:

```kotlin
private var afterPrompt: (() -> Unit)? = null
override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) afterPrompt?.let { afterPrompt = null; main.post(it) }
    // ... existing AUTH_ID handling
}
// in the success callback:
afterPrompt = { next(index + 1) }
```

Keep a short `postDelayed` fallback in case focus never changes. Correct the comment.

### WR-07: The post-open card check does not re-check that the requested fields are allowed for the fill

**Status:** fixed in `0c7b147`. The holder reads as empty in `VaultModel.cardValue`, so the index and the check after the open both refuse it.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt:59-67`, `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:68-69`

**Issue:** `fillCheck` reports `Empty` only for a requested field whose value is empty. For a requested field the opened card holds, it returns the value whatever it is. The holder is the clearest case. The index blanks a holder that holds the card's number (FSB's `holdsCardNumber` guard, `cardMetadata`), but `has` still lists `holder` (`VaultIndexTest.aNumberInTheTitleOrHolderNeverReachesTheIndex` asserts `has == {expiry, cvv, holder}` for "Ivy 4242424242424242"). The fill then types the raw holder, card number included, into a plain, visible holder field.

The redaction (number digits plus a holder of 6 or more characters) hides it in this process's snapshots. The value is still typed into an unmasked field of a third-party app, and the owner's approval sheet does not say a number-bearing name is about to be typed. FSB's `cardDetails` also types the raw holder, but FSB fills only the holder field it found itself. Here the agent picks the ref.

**Fix:** Apply FSB's agent guard to the holder before it is typed. When `VaultModel.holdsCardNumber(holder, number)` holds, treat the holder as empty, report it in `unfilled`, and leave `holder` out of `has` in `VaultIndex.entryOf`, so the early refusal matches:

```kotlin
CardField.Holder -> firstText(fields, CardAliases.HOLDER).takeUnless { holdsCardNumber(it, cardNumber(view)) }.orEmpty()
```

Then update the `has` assertion in `VaultIndexTest`.

## Info

### IN-01: The rename is not followed by a directory sync, so a power loss can lose it after the legacy keys are gone

**Status:** deferred by the fix request (2026-12-16). Not changed in this run.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:124-129`

**Issue:**
- `out.fd.sync()` makes the temp file's data durable, but the rename's directory entry is not synced.
- For a move, the sequence then commits the index and deletes the legacy keys, both in `shared_prefs/`.
- On a file system that does not order metadata across directories, a power cut after the prefs writes can keep the deletions and lose the rename. The moved entries would then be in neither place.

A process crash is fine; only a power loss can do this, and the window is narrow.

**Fix:** After `renameTo`, sync the directory: `Os.open(dir.path, OsConstants.O_RDONLY, 0).let { fd -> try { Os.fsync(fd) } finally { Os.close(fd) } }`, or `FileChannel.open(dir.toPath(), READ).use { it.force(true) }` on the JVM.

### IN-02: The VariantDictionary reader refuses major version 0, which kdbxweb and kotpass both accept

**Status:** fixed in `e004feb` with no change in behaviour. kdbxweb's `VarDictionary.readVersion` (the lib FSB's engine runs) refuses a major of 0 as well as over 1. kotpass's signed-short compare takes 0, 1 and 0x80 to 0xFF. The check already took only 1, which both read. The premise above is wrong for kdbxweb. A comment now says why, and tests pin it.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt:162-164`

**Issue:** `if (major == 0 || major > 1) reject("version")`. kdbxweb's `readVersion` refuses only `(version & 0xFF00) > 0x0100`, and kotpass does the same. The phone therefore refuses a header that FSB would open. This is stricter, so it is safe, but it departs from the port without being recorded.

**Fix:** `if (major > 1) reject("version")`. Add a test with version `0x0000`.

### IN-03: `VaultFile.kotpassDecode` is callable without the header check

**Status:** fixed in `2f7bc79`.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:105-106`

**Issue:** The function is `internal`, so any code in the module can call `VaultFile.kotpassDecode(bytes, creds)` and run the KDF on an unchecked header. The source-grep test in `VaultSafetyTest` looks only for `KeePassDatabase.decode(`, so it would not catch such a caller.

**Fix:** Make it `private` (a default argument may refer to a private member), and widen the test so it also refuses `kotpassDecode(` outside `VaultFile.kt`.

### IN-04: The general decode path bounds the header but not the payload, which matters for Unit 4's import

**Status:** deferred to Unit 4's import by the fix request (2026-12-16).

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt:84-106`

**Issue:** `decode(..., own = false)` is the import entry point this unit adds. Past the header, kotpass:
- GZip-inflates the payload with no output cap, so a 25 MiB file can inflate to gigabytes;
- parses the XML with a default `DocumentBuilderFactory`, which processes DOCTYPE and entity declarations (`org/redundent/kotlin/xml/XmlBuilder.kt:74`).

The vault's own file is written by kotpass, so this is not reachable today. A shared .kdbx with a known password reaches it once Unit 4 imports.

**Fix:** Record it for Unit 4. Cap the inflated size, for example by wrapping the stream with a counting limit, refuse a DOCTYPE, and catch `OutOfMemoryError` around the decode.

### IN-05: A move rerun prompts once per entry already moved, and the final message calls a failed delete a failed move

**Status:** deferred by the fix request (2026-12-16): a repeated move still prompts for entries already moved. `8867f5d` rewords the leftover line as "stayed in the earlier vault and can be moved again".

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt:305-365,317-320`, `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt:130-135`

**Issue:** Take a move whose file write succeeded but whose `removeLegacy` threw (the exception is swallowed).
- The result says "N saved entries could not be moved and stay where they were", but they are in the file.
- The next tap decrypts each one again under its own prompt, only so that `migrate` can skip it and delete its key.

**Fix:**
- Before the decrypt loop, run one read-only operation that returns the `FSB_LegacyKey` values the file already holds, delete those keys, and prompt only for the rest.
- Word the leftover message as "stayed in the earlier vault and can be moved again".

### IN-06: `VaultStore.run` catches `Exception` only, so an `Error` loses the callback and crashes the process

**Status:** fixed in `d52192d`. An `OutOfMemoryError` from the open or the KDF is `Unreadable`. One from the save is `OpError`, with the old file kept. `VaultStore.run` maps any that escapes to `Unreadable` and always posts `done`.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt:95-102`

**Issue:** An `OutOfMemoryError` while decoding or encoding a large file escapes the task, so `done` never runs. The settings screen stays in `authenticating`. The default handler also kills the process, the accessibility service included.

**Fix:** Catch `Throwable` around `VaultSequence.run`, map it to `Outcome.Failed(OpError)`, and always post `done`.

### IN-07: `isJsSpace` holds invisible Unicode literals

**Status:** fixed in `567fcf0`.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt:247-252`

**Issue:** The `when` arms and the range in its `else` arm are raw U+00A0, U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 and U+FEFF characters. A reviewer cannot see them, and an editor or formatter can silently replace them with plain spaces. The regex constant beside them (`JS_SPACE`) already uses escapes.

**Fix:** Use escapes, for example `'\u00A0', '\u1680', '\u2028', ...` and `c in '\u2000'..'\u200A'`.

### IN-08: The settings list shows Recycle Bin entries as ordinary saved entries

**Status:** fixed in `2492399`. The index keeps `binned`, and the settings list reads `ownerEntries()`.

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt:233-239`

**Issue:** `IndexEntry.hidden` merges BrowserHideEntry and the Recycle Bin, so a binned entry shows up as "Hidden from the agent" beside live entries. This shows up once Unit 4 imports a KeePassXC file that has a bin.

**Fix:** Keep `inRecycleBin` separately in the index, and leave binned entries out of this list, or label them "In the Recycle Bin".

### IN-09: Several safety tests assert exact source text, so they break on harmless refactors and miss equivalent bypasses

**Status:** deferred by the fix request (2026-12-16). Some fixes add source checks of their own (the card naming wiring, the move's prompt gap, the recovery wiring, the settings list), and those share this weakness.

**File:**
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt` (`nothingSavedIsAnEmptyListAndAFillStillFails`, `theEmptyFieldRefusalAlwaysCarriesItsFieldNames`, `theWrapKeepsTheEarlierKeySpecAndItsOwnAad`, `theVaultFileIsDecodedOnlyAfterItsHeaderIsChecked`)
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt:426-445`

**Issue:** These tests match literal lines, such as `assertFalse(source.contains("write = true"))` and an exact `val choices = ...` line. Renaming a local variable or wrapping a line makes them fail. A semantically equivalent bypass passes them, for example a direct `VaultFile.kotpassDecode` call (IN-03), or a `VaultStore.operationCipher(service, true)` written without the parameter name.

**Fix:** Where possible, test the behaviour through the pure seams already present (`VaultSequence`, `fillCheck`, `VaultFillInput.parse`). Keep the source scans for structural rules only, and make them match on regex over calls rather than on whole lines.

---

_Reviewed: 2026-12-16T11:23:26Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
