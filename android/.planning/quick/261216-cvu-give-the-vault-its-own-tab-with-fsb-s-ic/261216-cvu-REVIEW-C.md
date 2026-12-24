---
phase: quick-261216-cvu (slice C, .kdbx import and export and the transfer screens)
reviewed: 2026-12-16T19:58:30Z
depth: deep
files_reviewed: 12
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTransfer.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultImportTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultExportTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheckTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
findings:
  critical: 1
  warning: 7
  info: 14
  total: 22
status: issues_found
---

# Quick 261216-cvu, slice C: Code Review Report

**Reviewed:** 2026-12-16T19:58:30Z
**Depth:** deep
**Files Reviewed:** 12
**Range:** `git diff 27f507e..HEAD` (HEAD `6424c86`), limited to slice C
**Status:** issues_found

## Summary

Slice C is the `.kdbx` import and export, the stream guard, merge and replace, the group-choice commit, the
transfer screens and the backup nudge. Most of what the brief asked to check holds up:

- one decode site, after the header check;
- FSB's mergeInto parity;
- an unbiased passphrase;
- FSB's export KDF and calibration;
- the PIN-only re-check;
- `"wt"`, with the document deleted when the write fails;
- the picker hold on all three launchers;
- no logging and no secret in a `toString`.

The detail is under "Verified correct" at the end.

There is one blocker. The stream guard limits size, encoding and DTDs, but not XML nesting depth. kotpass's XML path
recurses once per element. A nested key file of about 35 KB throws `StackOverflowError`, which is an `Error`. Every
catch in the slice catches only `Exception` and `OutOfMemoryError`, so the error escapes the `fsb-vault-import`
thread. On Android an uncaught throwable on any thread kills the whole process, and the accessibility service and
the phone's socket go with it. The key-file path needs no password and runs before the key derivation. I reproduced
it on the host JVM (see "Checks run").

The warnings are these:

- the decrypted import outlives a tab lock;
- the screen is kept on while the app waits for a person;
- the import silently turns back on an agent switch the owner turned off;
- a no-op merge counts as a change and fires the backup nudge;
- the memory caps lean on catching `OutOfMemoryError` in a process shared with the service;
- the "finishes in the background" copy is shown at the wrong stage;
- a KDBX 3 wrong key can come back as "corrupt", which also skips the empty-password retry.

## Critical Issues

### C-CR-01: XML nesting depth is unbounded; a deep key file or database crashes the whole app process

**Files:**
- `vault/VaultImport.kt:187-198`: `checkXml` has no depth or element limit.
- `vault/VaultImport.kt:176-179`: `scanKeyFile` adds none either.
- `vault/VaultImport.kt:641-645`: `credentials {}` catches only `Exception`.
- `vault/VaultImport.kt:576-584` (`checkFirst`) and `605-614` (`openJob`) catch only `VaultUnreadable`, `OutOfMemoryError` and `Exception`.
- `vault/VaultStore.kt:247-253`: `run` catches only `Exception` and `OutOfMemoryError`.
- `vault/VaultSequence.kt:117-120` and `155-160`: the same two catches.

**Issue:**
- Several steps in kotpass's XML path recurse once per element:
  - the DOM builder (on Android, `org.apache.harmony.xml.parsers.DocumentBuilderImpl`; on the JVM, Xerces);
  - org.redundent's `copy(org.w3c.dom.Node, Node)`, which `javap` on the kotpass 0.13.0 jar confirms is recursive;
  - kotpass's `unmarshalGroup` (`xml/Group.kt`).
- Deep enough input throws `StackOverflowError`. Kotlin's `catch (_: Exception)` does not catch it, and neither does kotpass's own `parseXmlKeyfile` catch.
- The app installs no `Thread.setDefaultUncaughtExceptionHandler` (grep: none), so Android's `KillApplicationHandler` kills the process.

Concrete failure, with no password needed:

1. The owner picks any valid `.kdbx`, plus a key file such as `<?xml version="1.0" encoding="utf-8"?>` followed by
   5,000 nested `<a>` elements (35,045 bytes).
2. `scanKeyFile` passes it: it is UTF-8, has no DOCTYPE or ENTITY, and is not 32 or 64 bytes.
3. `openWith` calls `Credentials.from(copy)` and kotpass parses it as XML. This happens before the file's KDF.
4. `StackOverflowError` escapes `credentials {}`, then `openJob`, then the executor thread.
5. The process dies. The accessibility service, the socket to the hub and any held vault state go with it.

The same applies to a database whose inner XML is deep, given its password. The vault thread `fsb-vault` has the
same gap: a merge that writes a very deep group tree overflows in kotpass's encoder or in `save`'s re-open. That
error also escapes `VaultStore.run`, and the vault's `done` callback never runs. I did not reproduce the vault-thread
path; the import-thread path is reproduced below.

**Fix:** apply all three layers.

1. Catch the overflow everywhere a parse or an encode can run, and map it to a reason:
   ```kotlin
   } catch (_: StackOverflowError) {
       endWith(job, "corrupt")            // in checkFirst and openJob
   }
   // credentials {}: catch (_: StackOverflowError) { throw VaultUnreadable("key_file") }
   // VaultStore.run and VaultSequence: catch (_: StackOverflowError) { Outcome.Failed(VaultFailure.Unreadable) }
   ```
2. Refuse depth before any parse: add a nesting cap to `checkXml`, for example 256. KeePass files nest about 3
   levels plus the group depth. The scanner must:
   - skip `<!-- ... -->`, `<![CDATA[ ... ]]>` and `<? ... ?>` so they cannot hide closing tags;
   - honour quoted attribute values;
   - not count `<.../>`.

   Apply the same cap to key files through `scanKeyFile`.
3. Give the import thread an explicit stack, so a legitimate deep group tree parses instead of failing:
   `Thread(null, task, "fsb-vault-import", 16L * 1024 * 1024)` at `VaultImport.kt:406`, and the same for `fsb-vault`
   at `VaultStore.kt:34`.

Add tests: a 5,000-deep key file ends as `key_file` with the process alive, and a depth-300 database XML is refused
by `checkXml`.

## Warnings

### C-WR-01: The decrypted import and the pending job outlive a tab lock until the owner returns

**Files:**
- `vault/VaultLock.kt:566-569`: `lockNow` moves the generation and the state, nothing else.
- `vault/VaultImport.kt:508-515`: `opened()` drops the file only lazily.
- `vault/VaultImport.kt:597-601`: `held` is set from the job's old `lockGeneration` even after a lock.
- `shell/VaultTransfer.kt:116-121`: `ImportSession.end` runs only on disposal.
- `vault/VaultImportTest.kt:342`: the test that covers this.

**Issue:**
- The ImportRunner KDoc (`VaultImport.kt:390-392`) and threat T-cvu-10 say the opened file "goes ... when the Vault tab locks". In fact nothing reacts to the lock: `ImportRunner.cancel()` runs only from:
  - `ImportSession.start` or `end`;
  - Cancel;
  - `finish`;
  - a later call to `opened()`.
- The common lock is a screen-off (amendment 15), which leaves the activity stopped. While it is stopped, Compose pauses its frame clock, so neither `LaunchedEffect(lock)` (`VaultTab.kt:188`) nor the panel's disposal runs.
- Until the owner opens the app again, the process heap holds:
  - at Preview, the whole decrypted source database (`held`: every password, card and attachment);
  - at NeedsConsent, the pending `Job` (file bytes, the typed password `CharArray` and the key file).
- The accessibility service keeps the process alive indefinitely, so "until the owner returns" can be days.
- A KDF that finishes after the lock still stores its result in `held`.
- `aLockedTabDropsTheOpenedFile` only proves the lazy drop on a later `opened()` call, not the drop on lock.

**Fix:**
- Have ImportRunner observe the lock: register a lock listener in `VaultLock`, or have ImportRunner collect `VaultLock.state` on its own scope. On any move away from Unlocked, call `ImportRunner.cancel()`.
- In `openJob`, check `job.lockGeneration == lockGeneration()` inside the `synchronized` block before assigning `held`.
- Add a test: open, then `VaultLock.lockForTest()`, then assert `ImportRunner.stage == Idle` and that `held` is null, without calling `opened()`.

### C-WR-02: FLAG_KEEP_SCREEN_ON is held through NeedsConsent, an unbounded wait for a person

**File:** `shell/VaultTransfer.kt:230-235` (pinned by `VaultTabSourceTest.kt:371`)

**Issue:**
- `opening` includes `ImportStage.NeedsConsent`.
- At that stage nothing is running. The app is waiting for the owner to tap Continue or Cancel, and the slow-open copy can quote many minutes.
- If the owner puts the phone down at that question, the screen never times out. The keyguard never engages, the Vault tab stays Unlocked (the screen-off lock of amendment 15 never fires), and the device sits unlocked on the vault.
- Amendment 16 asks for the flag "while opening", and T-cvu-17 accepts the flag only for that window.

**Fix:** drop `ImportStage.NeedsConsent` from `opening`, so the flag covers only Checking, Opening and Reading. Update
`VaultTabSourceTest.kt:371` to assert that NeedsConsent is absent.

### C-WR-03: The import turns back on an agent switch the owner turned off, every time, with no opt-out

**Files:**
- `vault/VaultImport.kt:804`: `turnsOnPossible = TurnsOn(!switches.agentLogins, !switches.agentCards)`.
- `shell/VaultTransfer.kt:401-419`: turnOn is built from it.
- `shell/VaultTransfer.kt:459`: the copy.

**Issue:**
- The phone's switches default to on (`VaultSwitches(agentLogins = true, agentCards = true)`), so `turnsOnPossible` is true only when the owner explicitly turned a switch off. Every import that adds a usable login or card then writes the switch back on.
- FSB's `settingsToTurnOn` / `turnOnOnce` turns a setting on once per vault, and "turning a setting off afterwards sticks".
- The phone has no once-marker and no checkbox. The only disclosure is a 13 sp line under the preview. Agent access the owner deliberately removed comes back as a side effect of a merge.
- `turnsOnPossible` is also a snapshot taken when the preview opened, and `turnOn` writes `agentLogins = !turnsOnPossible.logins || turnLogins`. If the owner turns logins off in the control panel while the preview is open, the import writes it back on.

**Fix:**
- Persist a per-vault "auto-turned-on" marker and skip `turnOn` once it is set (FSB parity), or never override an explicit off.
- At minimum, make it an unticked checkbox the owner must tick.
- Build `turnOn` from the switch values read inside the vault op, not from the preview snapshot. Leave a switch alone when it is not being turned on (`null` per field).

### C-WR-04: A merge that changes nothing still rewrites the vault, counts a change and arms the backup nudge

**Files:**
- `vault/VaultStore.kt:408-418`: `imported` always returns `OpResult(stats, merged, ...)`.
- `vault/VaultStore.kt:246,254`: `changed` then `countChange`.
- `shell/VaultTransfer.kt:439-440`: `BackupNudge.armed = true` on every Done.

**Issue:**
- `ImportMerge.merge` always returns a new database, so `changed != null` even when `stats.added == 0`, `stats.updated == 0` and every entry is `unchanged`.
- The vault file is rewritten, `BACKUP_CHANGES` goes from 0 to 1 and the nudge is armed. Re-importing the phone's own fresh export therefore shows "Save a backup now" immediately.
- That breaks amendment 14 and the brief's "the counter moves only on real changes". (FSB's `commitKdbx` increments unconditionally too, so this is a phone-side improvement the brief explicitly asked for.)

**Fix:**
- In `imported`, return `changed = null` when the merge altered nothing. The condition: `added == 0 && updated == 0 && moved == 0 && groupsAdded == 0`, no app applied from `appMap`, and, for Replace, the target was already equal to the source.
- Set `BackupNudge.armed` only when `stats.added + stats.updated > 0`.
- VaultSequence already keeps the group choices on the `changed == null` path (`VaultSequence.kt:151`).

### C-WR-05: The memory caps rely on catching OutOfMemoryError in the process that hosts the accessibility service

**Files:**
- `vault/VaultImport.kt:166-169`: `standard()` sets min(64 MiB, heap/8) of XML.
- `vault/VaultImport.kt:748-749`: the 200,000 cap is checked after the full parse.
- `vault/KdbxHeaderCheck.kt:106,112`: Argon2 is allowed up to maxMemory/2.

**Issue:**
- On a 512 MiB heap the XML cap is 64 MiB. A DOM, then org.redundent's copy, then kotpass's model is roughly 5-20x the XML text, so a file inside every cap still runs the heap out.
- `MAX_PREVIEW_IDS` (FSB's 200,000) is enforced in `Preview.of`, after the decode, the DOM and the model have all been built. It never prevents the allocation it exists to bound.
- The Argon2 cap of maxMemory/2 ignores what is held at the same moment:
  - the 25 MiB file bytes;
  - kotpass's copy of the file (`source.readByteArray()`);
  - the timing sample's buffers.
- The import thread catches its own OOM. But an allocation on another thread while the heap is exhausted raises an uncaught OOM there, and the process dies:
  - the main thread;
  - the accessibility event thread;
  - OkHttp's reader.

  FSB runs this work in a worker it can lose.

**Fix:**
- Count `<Entry>` and `<Group>` start tags in `checkXml` (byte scan, same pass as C-CR-01's depth count). Refuse `too_many_items` before the parse.
- Lower the XML cap to about heap/32.
- Subtract `bytes.size * 3` from the Argon2 allowance. Pass `maxArgon2Bytes = maxMemory / 2 - 3L * bytes.size` from `checkFirst`.

### C-WR-06: "The phone still finishes the work in the background" is shown when no work is running, and missing when it is

**Files:**
- `shell/VaultTransfer.kt:349-360`;
- `shell/VaultCopy.kt:233`;
- `vault/VaultImport.kt:390-391`.

**Issue:**
- `SLOW_CANCEL` is rendered only at NeedsConsent. Cancel there discards a job that never started (`pending?.wipe()`), so the sentence is false at that point.
- During Opening and Reading, when the uncancellable KDF really does run on, the screen shows only "Opening the database..." beside a Cancel that silently leaves minutes of Argon2 running. Answer 2 requires the Cancel copy to say so.
- The single-thread executor queues the next import behind the abandoned KDF. A second Open sits at "Opening the database..." for the rest of that time with no explanation.

**Fix:**
- Show `SLOW_CANCEL` under the Opening/Reading text (`busy -> { Text(OPENING); Text(SLOW_CANCEL) }`), and drop it from NeedsConsent, or reword it there as a forward statement.
- When a job is queued behind a cancelled one, post a distinct stage or copy, for example "Waiting for the previous file to finish...".

### C-WR-07: A wrong key on a KDBX 3 file can report "corrupt", which also skips the empty-password retry

**Files:**
- `vault/VaultImport.kt:622-630`: `openWith` retries only on `bad_key`.
- kotpass `database/Decoder.kt:175-177` (0.13.0): `FormatError.InvalidContent(...)` is constructed and never thrown.

**Issue:**
- KDBX 3 is AES-CBC with PKCS5 padding. About 1 wrong key in 256 decrypts to valid padding.
- kotpass is meant to compare the stream start bytes at that point, but the `throw` is missing, so decoding goes on into the hashed blocks and fails with a format error. `VaultFile.decode` maps that to `corrupt`.
- Effects:
  1. A mistyped password sometimes reports "This file is damaged" instead of "wrong password".
  2. For a key-file-only KDBX 3 file whose real credentials are the key file plus an empty password, the first try (key file alone) is a wrong key. In about 1 case in 256 it ends as `corrupt`, `openWith` rethrows it, and a file that would have opened on the second try fails.

**Fix:**
- In `StreamGuard.Guarded.decrypt`, for KDBX 3, compare the first 32 decrypted bytes with the header's `streamStartBytes`. Expose them from `KdbxHeaderCheck.inspect`. On a mismatch, throw `CryptoError.InvalidKey`.
- Add a test with a KDBX 3 fixture opened under a key whose CBC padding happens to validate, or stub the cipher to return garbage with valid length.

## Info

### C-IN-01: The export file name uses the default locale's digits

**File:** `vault/VaultExport.kt:51-52`

**Issue:** `"FSB-vault-%04d-%02d-%02d.kdbx".format(...)` uses `Locale.getDefault()`. On Arabic and some other locales
the name comes out with non-ASCII digits, unlike FSB's.

**Fix:** use `String.format(Locale.ROOT, ...)`, or `date.toString()` (ISO).

### C-IN-02: The UTF-8 encoding of the password can leave unzeroed copies

**File:** `vault/VaultImport.kt:660-674`

**Issue:** `CharsetEncoder.encode(CharBuffer)` grows its output by allocating a larger buffer and copying when the
first estimate overflows, which happens for non-ASCII passwords. Only the final buffer is zeroed. The discarded
intermediate arrays keep the password bytes until GC.

**Fix:** size the output buffer yourself (`ByteBuffer.allocate(password.size * 3)`), call
`encoder.encode(in, out, true)` and `flush`, then copy and zero the one array.

### C-IN-03: The key-file scan refuses key files KeePass and FSB accept

**File:** `vault/VaultImport.kt:176-179`

**Issue:**
- Any file can be a KeePass key file, and kotpass falls back to SHA-256 when the XML parse fails. Yet `scanKeyFile` runs `checkXml` on every key file that is not 32 or 64 bytes, so it refuses:
  - an HTML file used as a key file (it contains `<!DOCTYPE`);
  - random binary that happens to start with `FE FF` or `FF FE` (2 in 65,536).
- A 64-byte key file that is not hex fails in kotpass's hex decode and ends as `key_file`, where KeePass and kdbxweb hash it.

**Fix:** scan only bytes that look like XML (after an optional BOM, the first non-space byte is `<`). Treat
anything else as opaque. For 64 non-hex bytes, pass the SHA-256 of the file as a 32-byte raw key.

### C-IN-04: The "too large" copy names 25 MB when the inflate or XML cap was the cause

**Files:** `shell/VaultCopy.kt:313`, `vault/VaultImport.kt:607-609`

**Issue:** `too_large` always says "FSB imports files up to 25 MB". When a 3 MB file inflates past the
128 MiB / heap/4 cap, or its content OOMs after decryption, the owner is told the file is too big even though its
size is fine.

**Fix:** add a separate reason, for example `content_too_large`, with copy that says the database's contents are
too large for this phone.

### C-IN-05: recordBackup zeroes the change counter instead of subtracting the changes the export contained

**File:** `vault/VaultStore.kt:274-284`

**Issue:** the export snapshot is taken at `ops.operate(write = false)`, before the picker. A change committed while
the picker is open, such as an agent save on the vault thread, is not in the file, yet `BACKUP_CHANGES` is reset to
0. FSB subtracts the count pending at export.

**Fix:** capture `BACKUP_CHANGES` with the snapshot, and on record store `max(0, now - captured)`.

### C-IN-06: There is no upper bound on the export password

**File:** `vault/VaultExport.kt:146`

**Issue:** only `MIN_EXPORT_PASSWORD_LENGTH` is enforced. FSB caps the export password at 1024 characters, and a
pasted megabyte is hashed and held as a `String`.

**Fix:** refuse `password.length > 1024` with the same `VaultInvalid("password")`.

### C-IN-07: "A recreated screen finds it again" is not true

**Files:** `vault/VaultImport.kt:390-391`, `shell/VaultTransfer.kt:116-121`, `shell/VaultTab.kt:187`

**Issue:** `ImportSession.end` cancels the import on every disposal, including a configuration change. `transfer` is
a plain `remember`, so the panel does not come back either. The portrait lock makes this rare, but the KDoc's
Pitfall 2 claim is untrue.

**Fix:** correct the KDoc, or use `rememberSaveable` for `transfer` and skip the cancel when `isChangingConfigurations`.

### C-IN-08: Import chosen from Setup can pop the picker later, unasked

**File:** `shell/VaultTab.kt:205, 587-589`

**Issue:** `transfer = Transfer.Import` is set after setup. If recovery is at `OfferNewVault`, `canTransfer` is false
and the panel is not shown. The state stays set, so the picker opens by itself when recovery later clears.

**Fix:** clear `transfer` when `canTransfer` is false, or set it only when `canTransfer` holds.

### C-IN-09: Replace keeps meta.recycleBinUuid pointing at a group that no longer exists

**File:** `vault/VaultImport.kt:1030-1035`

**Issue:** `emptied` keeps the meta, and the merge skips the source's Recycle Bin, so after Replace the bin uuid is
dangling. `VaultModel.recycleBinOf` returns it, and the delete path must cope with a missing group.

**Fix:** clear `recycleBinUuid` (and `recycleBinChanged`) in `emptied`, or confirm the delete path recreates the bin.

### C-IN-10: On a device with less than 128 MiB of heap, every export fails its own verification

**Files:** `vault/VaultExport.kt:180`, `vault/KdbxHeaderCheck.kt:106,112`

**Issue:** the export writes Argon2d at 64 MiB, then verifies through `check(own = false)` with the default
`maxMemory / 2` cap. Where maxMemory is below 128 MiB, the export's own file is refused as `kdf_limits`.

**Fix:** pass an explicit cap for the verification, or refuse the export up front with a specific message.

### C-IN-11: The stricter union can exceed MAX_DENIED and fail the import with the generic copy

**File:** `vault/VaultSequence.kt:145`

**Issue:** `choices.refusal()` checks only `choices.denied`, but `keep(before + choices.denied)` can exceed
`MAX_DENIED`. The import then fails as `OpError`, shown as "Something went wrong". This matches FSB's `withChoices`.

**Fix:** check the union in `refusal()` (pass `status.denied`), so the owner sees the groups copy.

### C-IN-12: Composition calls a function with side effects

**File:** `shell/VaultTransfer.kt:317`

**Issue:** `remember(stage) { ImportRunner.opened() }` can call `cancel()`, which writes `mutableStage` during
composition. That works today, but it is a state write in composition.

**Fix:** move the lock check into a `LaunchedEffect(stage)`, or have C-WR-01's listener make `opened()` pure.

### C-IN-13: The single-decode pin does not cover the second decoder lambda

**File:** `vault/VaultSafetyTest.kt:259-283`

**Issue:** the test pins:
- the one `KeePassDatabase.decode(` text;
- the default guarded decoder;
- that there is one private `kotpassDecode`.

It does not pin that every `kotpassDecode(` reference sits inside a `decode(...)` decoder lambda, nor
`decodeGuarded`'s body. A future `fun raw(b, c) = kotpassDecode(b, c, guard)` would pass.

**Fix:** assert that `kotpassDecode(` appears exactly three times (the definition, the default and `decodeGuarded`).
Assert also that `decodeGuarded`'s body is the `decode(bytes, credentials, own = false) { ... }` form.

### C-IN-14: Tests that pass without proving their claims

**Issue:**
- `VaultExportTest.kt:72` `oneIterationIsTimedOnThisMachine` asserts only `ms >= 1`. Nothing checks that the sample is 64 MiB, 2 lanes, 1 iteration, Argon2d.
- `VaultImportTest.kt:342` proves only the lazy drop (C-WR-01).
- No test covers:
  - `StreamGuard.standard()`'s caps against `maxMemory`;
  - attachments from a KDBX 3 source (inner binaries in meta, not the inner header);
  - XML depth (C-CR-01).

**Fix:** expose the sample parameters and assert them, and add the missing cases above.

## Checks run

- `./gradlew :app:testDebugUnitTest --rerun` with the slice's four classes. All passed:

  | Class | Tests | Failures |
  |-------|-------|----------|
  | VaultImportTest | 34 | 0 |
  | VaultExportTest | 9 | 0 |
  | KdbxHeaderCheckTest | 9 | 0 |
  | VaultSafetyTest | 23 | 0 |

  The forbidden-word scan within it was clean.
- FSB's engine read the phone's export, run as Task 3b ran it:
  `node read-export.cjs <fsbvault> android/app/build/vault-check/phone-export-cvu.kdbx '<passphrase>'`.
  - It printed `4.0 argon2d aes` plus one login and one card line, and exited 0.
  - The calibration file read `one-iteration-ms=70 iterations=14`.
- Scratch reproduction of C-CR-01, outside the repo (`/tmp/fsb-review-c-scratch/DeepKey.java`):
  - Setup: the kotpass 0.13.0 jar, a thread named `fsb-vault-import` with a 1 MiB stack (Android's default), and only `OutOfMemoryError` and `Exception` caught, as ImportRunner does.
  - Results:

    | Depth | Size | Result |
    |-------|------|--------|
    | 100 | | caught `KeyfileError$InvalidVersion` |
    | 5,000 | 35 KB | `UNCAUGHT on fsb-vault-import: java.lang.StackOverflowError` |
    | 50,000 | 350 KB | `UNCAUGHT ... StackOverflowError` |

  - This ran on the host JVM. Per the brief, nothing was run on a phone. Android's DOM builder also recurses per element.
- Grep of the slice for `Log.`, `println`, `printStackTrace` and `AuditLog`: none.
- The diff contains no emoji, no `QUERY_ALL_PACKAGES` and no forbidden foreground-type word.

## Verified correct (no finding)

**Decode and limits**
- There is one production `KeePassDatabase.decode` (`VaultFile.kt`, private `kotpassDecode`). Every caller goes through `decode` or `decodeGuarded`, after `KdbxHeaderCheck.check`.
- The header check runs before the timing sample and the KDF.
- The header limits match FSB's IMPORT_LIMITS: 25 MiB, 1 GiB, 100 iterations, 16 lanes, 1e9 rounds.
- The inflate cap runs before kotpass reads the KDBX 4 inner header.
- The DOCTYPE/ENTITY guard runs, and only the declaration is checked for the encoding.

**Merge and replace**
- The merge matches FSB's mergeInto:
  - UUIDs are kept;
  - both Recycle Bins are skipped;
  - the newer entry wins, with the older one in history, trimmed to `historyMaxItems`;
  - `locationChanged` relocation works;
  - attachments are re-keyed;
  - no FSB_* meta is carried over;
  - deletion records are ignored;
  - the `rootRenamed` rename follows `vault-service.js:2240`.
- Replace keeps the root uuid and name, the header and the key.

**Group choices**
- The order holds: strict union first, the file next, exact after, and `before` restored on a failed write.
- Process death between the steps leaves the stricter set, which is the fail-safe direction.
- `MAX_DENIED` is checked through `refusal()` before the op.

**Export**
- The 24 Crockford symbols come from `and 31` over bytes, so there is no modulo bias, and the bytes are zeroed.
- The format is KDBX 4.0, AES, Argon2d at 64 MiB with 2 lanes, version 0x13. Iterations are calibrated to about 1000 ms with a floor of 2 and a cap of 100, and there are no deletion records.
- The PIN is re-checked through `VaultLock.check`, with no biometric path.
- The file is opened with `openOutputStream(uri, "wt")`, and `deleteDocument` runs when nothing was written.

**Screens and secrets**
- The picker hold is taken before each of the three launches and released on every result.
- The keep-on flag is cleared on every exit of `opening`, apart from C-WR-02's extra stage.
- The nudge formula matches amendment 14, and an empty vault never nudges.
- `toString` overrides print counts only, and nothing logs.

---

_Reviewed: 2026-12-16T19:58:30Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_

## Fixes

Fixed on branch `quick-261216-cvu-fixc`, from `6424c86`, in 20 commits: one per finding or tightly related group, with no trailer. All 22 findings are fixed and none were skipped. Where a fix changes logic, the status says "requires human verification": the tests pin the behaviour, but a person should confirm it is the behaviour wanted.

### Critical

- **C-CR-01: fixed, `9fb7e14`.**
  - `StreamGuard.checkXml` now ends with an element scan that refuses nesting past `StreamGuard.MAX_DEPTH = 256`. The scan:
    - skips comments, CDATA and processing instructions whole;
    - honours quoted attribute values;
    - does not count `<a/>`;
    - refuses an unclosed tag or section, a stray end tag and any other `<!`.
  - The scan covers the database's XML and every XML key file.
  - A key file is scanned only when, past an optional UTF-8 mark and white space, its first byte is `<`, so a binary key file is never refused because it contains a `<`.
  - `fsb-vault` and `fsb-vault-import` now run with `VAULT_THREAD_STACK_BYTES = 16 MiB`.
  - `StackOverflowError` is caught in:
    - `checkFirst` and `openJob` (corrupt);
    - `credentials` (key_file);
    - `VaultFile.decode` (corrupt);
    - `VaultStore.run` (Unreadable);
    - `VaultSequence`'s open (Unreadable), op (OpError) and write (OpError, with the earlier choices put back).
  - Tests:
    - a key file nested 50,000 deep fails as key_file on the real import thread, and its arrays are zeroed;
    - a database nested 244 groups deep opens there, and one 256 deep is corrupt;
    - injected overflows map to corrupt, OpError and Unreadable;
    - a source pin covers the catches and the stack sizes.

### Warnings

- **C-WR-01: fixed (requires human verification), `7159539`.** C-IN-07 and C-IN-12 are fixed in the same commit.
  - `VaultLock.kt` has one new hunk beside `lockNow`: `onLock(listener)` registers a listener, and `lockNow` calls each listener after the generation and the state move. It names none of the forbidden types.
  - `ImportRunner` registers `cancel` with it, so every lock and every screen-off cancels the import. Neither waits for the screen to come back.
  - `cancel` and a newer `open` now zero, at once, the arrays (file, password, key file) of:
    - the job waiting for consent;
    - every job queued on the import thread;
    - the running job.

    A running key derivation then fails, or finds its generation gone. Either way its result is dropped.
  - `opened()` is now a plain read.
  - `aLockedTabDropsTheOpenedFile` is replaced by `aLockDropsTheImportAtOnceAndZeroesWhatItHolds`. It uses the real `VaultLock.lock()` and `screenOff()` and reads `held` without calling `opened()`. It covers the preview, the consent question and a running derivation.
- **C-WR-02: fixed, `c86da0f`.** `opening` is now Checking, Opening and Reading only. The source test asserts that NeedsConsent, Preview, Idle and Failed are absent.
- **C-WR-03: fixed (requires human verification), `826d709`.**
  - New type `TurnOnOnce(root, logins, cards, heldLogins, heldCards)`. Its marks are `vault.agent.logins.auto` and `vault.agent.cards.auto`, each holding the root id of the vault it marked.
  - The import's op builds the `TurnOnOnce` from the file it wrote: the agent-visible kinds outside denied groups.
  - `VaultPorts.commitChoices(denied, turnOn)` reads the marks on the vault thread. For each kind not yet marked for this root, it sets the mark and turns the switch on, in the same commit.
  - A kind the vault already held agent-visible entries of is marked, but its switch is left alone, as FSB marks a kind on the save that left usable entries of it.
  - A later off sticks, through Merge and through Replace (which keeps the root).
  - The preview line uses the same rule, and the UI no longer builds switch values.
- **C-WR-04: fixed (requires human verification), `1c8242d`.**
  - `ImportMerge.unchanged` compares meta, deletion records, attachment keys and the tree. Fields are compared by kind and text, because a protected value from another file carries its own mask.
  - An import that leaves the vault exactly as it was returns `changed = null`, so:
    - the file is not written;
    - no change is counted;
    - `ImportStats.changedVault` is false, and the screen arms the nudge only when it is true.
  - `emptied` now keeps the root's own data, so Replace with the vault's own export is also a no-op.
  - Tested with the same file twice, and with the phone's own fresh export in Merge and in Replace.
- **C-WR-05: fixed, `ddaf781`.** C-IN-10 is fixed in the same commit.
  - The element scan counts `Group` elements, and `Entry` elements outside a `History`. Past `maxItems` it stops with `too_many_items` before the parse.
  - New `StreamGuard.forImport()` sets XML at min(64 MiB, heap/32), inflated at min(128 MiB, heap/4), and items at FSB's 200,000. The runner's default guard is now `forImport()`.
  - `standard()` is unchanged for the vault's own file.
  - `KdbxHeaderCheck.argon2Allowance(fileBytes)` = maxMemory/2 - 3 x file. It is now the default for `check` and for `VaultFile.decode`'s new `maxArgon2Bytes`.
  - The OutOfMemoryError catch stays as the last resort.
- **C-WR-06: fixed, `316842f`.**
  - `SLOW_CANCEL` now shows only under Opening and Reading.
  - `ImportRunner.behind` is true while the current job waits on the thread behind an earlier one. The screen then says "Waiting for the previous file to finish opening...".
  - That copy is a private constant in `VaultTransfer.kt`, because `VaultCopy.kt` was outside this fix's files.
- **C-WR-07: fixed (requires human verification), `9d95595`.**
  - `HeaderInfo.streamStartBytes` is now kept for KDBX 3.
  - The guard's cipher compares the decrypted payload's start with it. On a mismatch it zeroes the payload and refuses with bad_key, before the stage moves to reading.
  - A stand-in cipher proves the mismatch is bad_key. It also proves the key-file-only path decrypts twice and ends as bad_key, so the empty-password retry runs.

### Info

- **Export calibration (Task 3a owner question 2): fixed, `8658a90`.** `measureOneIteration` keeps the faster of `ExportKdf.SAMPLE_RUNS = 2` runs, through `fastest`. The sample's KDF is `sampleKdf`, and the test asserts Argon2d, 64 MiB, 2 lanes, 1 iteration and 0x13. On the build machine the result was one-iteration-ms=45, iterations=22.
- **C-IN-01: fixed, `629ee1a`.** The file name now uses `String.format(Locale.ROOT, ...)`. Tested under ar-EG, fa-IR, hi-IN with Devanagari digits, and th-TH with Thai digits.
- **C-IN-02: fixed, `a92a6e5`.** The encoder writes into one `ByteBuffer.allocate(password.size * 3)`, and that buffer is zeroed after its bytes are copied out. Through the runner:
  - accents, a surrogate pair and a lone surrogate all open;
  - a lone surrogate becomes U+FFFD.
- **C-IN-03: fixed, `61e486d`.** This fix goes further than the review's suggestion. New `StreamGuard.keyFileMaterial` reads key files as KeePass and kdbxweb do:
  - 32 bytes are used raw.
  - 64 bytes of hex are used as they are. 64 bytes that are not hex become their SHA-256.
  - An XML key file that passes the scan is handed to kotpass as it is.
  - Anything else becomes its SHA-256 and never reaches a parser. That covers binary, UTF-16 without markup, and XML carrying a DTD, such as an HTML page. KeePass refuses the DTD and then hashes, so the result matches.
  - These are still refused: UTF-32, UTF-16 that opens with markup, wide starts with no mark, EBCDIC, a non-UTF-8 declaration, and nesting past the cap.
- **C-IN-04: fixed, `5df54fc`.**
  - New reason `ImportRunner.CONTENT_TOO_LARGE`, for the inflate cap, the XML cap and an OutOfMemoryError after decryption.
  - The XML stream read passes that reason to `readCapped`.
  - The screen maps it through `importFailure` to "This database's contents are too large to open on this phone.", a private constant in `VaultTransfer.kt`.
- **C-IN-05: fixed (requires human verification), `0142b41`.**
  - `VaultStore.backupChanges` is read on IO before the export is made, and `ExportHolder` keeps that count.
  - `recordBackup(context, at, exported)` stores `changesLeft(now, exported)`.
  - A change made between that read and the op counts twice, so the nudge comes early; no change is ever lost.
- **C-IN-06: fixed, `a318761`.** `MAX_EXPORT_PASSWORD_LENGTH = 1024`. It is checked in `VaultExport.write` and in the screen's submit, with FSB's short-password message.
- **C-IN-07: fixed, `7159539`.** The KDoc now says the opened file does not survive a recreated screen. `rememberSaveable` was not used, because it is forbidden in vault UI files.
- **C-IN-08: fixed, `e726a3e`.** `VaultTab.kt` gets one `LaunchedEffect(canTransfer) { if (!canTransfer) setTransfer(null) }`, plus a comment, beside `canTransfer` in `UnlockedState`. This is the transfer wiring, not line 205: it also covers a recovery that starts after setup.
- **C-IN-09: fixed, `f7315da`.** `emptied` clears `recycleBinUuid` when one is named, and sets `recycleBinChanged` to now. A vault that names no bin keeps its meta exactly as it was.
- **C-IN-10: fixed, `ddaf781`.** The export's own check passes `ExportKdf.MEMORY_BYTES` to both the header check and the decode.
- **C-IN-11: fixed, `3955269`.** `ImportChoices` now carries `stored`, the denied set the preview read. `refusal()` checks `(stored + denied)`, and the screen passes `status.denied`.
- **C-IN-12: fixed, `7159539`.** `opened()` no longer cancels, so composition only reads.
- **C-IN-13: fixed, `cba067b`.** The pin now asserts three `kotpassDecode(` names, one private definition, and the exact `decodeGuarded` body.
- **C-IN-14: fixed.** Each claim now has a test, in these commits:
  - the sample parameters: `8658a90`;
  - the drop at the lock itself: `7159539`;
  - the `standard()` and `forImport()` caps against the heap: `ddaf781`;
  - the XML depth: `9fb7e14`;
  - an attachment from a KDBX 3 source: `28b1414`. kotpass writes and reads back the file, the merge carries the attachment, and it survives a save and reopen.

### Touched outside the slice's own lines

All of these were needed by a fix:

- `shell/VaultTab.kt`: two lines, for C-IN-08.
- `VaultSequenceTest.kt`:
  - the fake port's `commitChoices` signature (C-WR-03);
  - the `recordBackup` pin (C-IN-05).
- `VaultTabSourceTest.kt`: the screen-on, take, hold and refusal pins, and four new source tests.
- `VaultStore.kt`:
  - the `fsb-vault` thread and `run`'s catch, which C-CR-01's decision asked for;
  - `ports.commitChoices`.
- The two new sentences are private constants in `VaultTransfer.kt`, not in `VaultCopy.kt`.
- The marks are not removed by `resetPorts.clearState`, which this fix did not touch. A reset vault has a new root, so an old mark never matches it.

### Final test counts

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` ended with BUILD SUCCESSFUL.

- Totals: 875 tests across 85 classes, 0 failures, 0 errors.
- One skip: `LanInteropTest`'s assumption, which existed before this fix and runs through `scripts/check-lan-interop.mjs`.

| Class | Tests now | Tests before |
|-------|-----------|--------------|
| VaultImportTest | 52 | 34 |
| VaultExportTest | 11 | 9 |
| KdbxHeaderCheckTest | 10 | 9 |
| VaultSafetyTest | 24 | 23 |
| VaultSequenceTest | 30 | 30 |
| VaultTabSourceTest | 21 | 17 |
| VaultLockTest | 20 | 20 |

FSB's engine opens the build machine's phone export, as in Task 3b. Run from the worktree root:

```
node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault android/app/build/vault-check/phone-export-cvu.kdbx 'phone export cvu passphrase'
4.0 argon2d aes
{"kind":"login","agentVisible":true,"group":"FSB"}
{"kind":"card","agentVisible":true,"group":"FSB"}
```

No phone was used, and adb was not run.

_Fixed: 2026-12-16_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
