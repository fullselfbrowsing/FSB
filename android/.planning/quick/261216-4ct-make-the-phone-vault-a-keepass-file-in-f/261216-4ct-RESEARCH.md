# Quick task 261216-4ct: Make the phone vault a KeePass file in FSB's format - Research

**Researched:** 2026-12-16
**Domain:** KDBX 4 storage on Android (kotpass), Keystore key wrap, FSB vault model port, MCP vault tool parity
**Confidence:** HIGH. kotpass was tested against FSB's own engine in both directions. The open questions are product choices, not technical unknowns.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Owner decisions (2026-12-16, locked)

- **KeePass:** the phone vault becomes a `.kdbx` file in FSB's format and field names.
- **Library:** kotpass (`app.keemobile:kotpass`, MIT). Use its latest stable version, 0.13.0. If kotpass cannot open the committed FSB fixture, or cannot write a file FSB's engine opens, write a thin KDBX 4 engine on BouncyCastle (`bcprov`, MIT) as a port of FSB's `kdbx-engine.js`. The owner approved adding the library outside the pinned stack: update the CLAUDE.md stack table and `.planning/research/STACK.md`.
- **What agents see, matching FSB:**
  - for logins: title, username and app;
  - for cards: brand, last four, holder and expiry.
  - Never a password, card number, CVV or PIN.
- **PIN:** it locks the Vault tab only, and that is Unit 4. Biometrics still guard every secret. Nothing in this unit derives a key from a PIN.

#### Decisions taken for this unit

##### D-01 Storage

- The file is `filesDir/fsb-phone-vault.kdbx`.
- Format, matching FSB's own-file settings: KDBX 4.0, AES-256 cipher, AES-KDF at 1 round. Confirm the exact settings in FSB's vault store and engine at `83b9b3ba`.
- The credential is a random 32-byte vault key used as the raw key file, the way FSB keys its own file. Confirm that kotpass and kdbxweb derive the same composite key from those 32 bytes.
- Write the file to a temp file, then rename it.

##### D-02 Key wrap

- Generate the vault key with `SecureRandom`. Wrap it with the existing Keystore key `fsb.phone.vault.aes`: AES-GCM, `BIOMETRIC_STRONG`, timeout 0. Keep the existing alias and key spec.
- Keep the wrapped key (iv and data) in prefs `fsb-phone-vault` under a reserved key.
- Bind the wrap with a constant AAD, so the wrapped blob cannot be confused with a legacy entry.

##### D-03 One operation, one prompt

- An operation is a fill, add, edit, delete or migration write. Each one is: a single biometric unwraps the vault key, the file opens, the operation runs, the file is saved if it changed, then the key bytes are zeroed and the database dropped.
- The first write has no wrapped key yet. It generates the key, wraps it under the one prompt (ENCRYPT), and creates the file.

##### D-04 Plaintext index

The index lives in prefs `fsb-phone-vault` and is rebuilt on every save. Listing reads it with no prompt.

| Kind | Fields |
|---|---|
| Every entry | id (the KeePass entry UUID), package (or none), kind, title, username, group name and UUID, hidden flag |
| Cards, in addition | brand, last four, holder, expiry as MM/YYYY |

- The index never holds a password, card number, CVV, notes, billing fields or other custom fields.
- Port FSB's guard: a title or holder name that could hold a card number is replaced, as FSB's model does.

##### D-05 Model

Add `vault/VaultModel.kt`, a pure Kotlin port of FSB's `vault-model.js` and the field and alias tables in `vault/site-match.js` at `83b9b3ba`. It has no Android types, so it is unit-tested on the JVM.

**Logins**
- Fields: `Title`, `UserName`, `Password` (protected), `URL`, `Notes`.
- The app is stored as `androidapp://<package>`. On write, it goes in `URL` when `URL` is empty, otherwise in the next free `KP2A_URL` / `KP2A_URL_n`.
- On read, accept `URL`, `KP2A_URL*`, and KeePassDX's own convention, if it differs (confirm it).
- Web URLs from imports are kept as they are.

**Cards**
- Use KeePassXC's card layout exactly as FSB writes it, including the layout marker: `CardNumber` and `CVV` (both protected), `CardHolderName`, `Expiry` as MM/YYYY, `CardType`, and the `Billing*` fields.
- Read the other apps' aliases (Strongbox, KeePassDX, Bitwarden) exactly as FSB does.
- Port FSB's Luhn check and `brandOf`.

**Groups**
- Groups are KeePass groups.
- "Groups agents can use" is stored as a denied set, keyed the way FSB keys it, in prefs `fsb-phone-vault`. New groups are allowed.
- Port FSB's rule for subgroups.
- An entry with `BrowserHideEntry` in its custom data, or in a denied group, is never listed or filled for agents. Port FSB's `isAgentVisible`.

**Preserved fields**
- One-time-code keys, FSB's extra login fields and any other unknown fields survive open, edit and save untouched.

##### D-06 Apps

- An entry fills only into its own app (the existing guard).
- An entry with no `androidapp://` package is never listed or filled for agents. Unit 4's UI marks it "No app" and lets the user pick one.
- `NoGoList` and the own-package refusals on save stay. Unit 2 replaces `NoGoList` with per-app access later; do not do that here.

##### D-07 Migration

- Add `vault/VaultMigration.kt`.
- Legacy entries are the old per-entry ciphertexts in prefs `fsb-phone-vault`.
- Moving them takes:
  - one prompt per legacy entry to decrypt it (timeout-0 key, one IV each);
  - one prompt to write the `.kdbx`, which wraps a new key if none exists, or unwraps the existing one.
  - Only after that write succeeds are the old ciphertexts deleted.
- Legacy logins become logins titled with the app's label when known, else the package. Legacy cards become cards with the number, and holder or brand when known. Confirm what the legacy card's `username` field held in `VaultActivity`.
- Until they are moved, legacy entries are not offered to agents. This unit adds no new screen, so the existing `VaultActivity` settings screen (the only vault screen until Unit 4) gets a "Move N entries to the new vault" row when legacy entries exist.
- Adapt the rest of that screen to the new store, so it keeps working until Unit 4 replaces it: add login, add card, list and remove.

##### D-08 Agent-facing parity

Use the same tool names and FSB's own output key names. Read FSB's extension handlers and the vendored server's browser tool schemas for the exact names.

| Tool | Change |
|---|---|
| `list_credentials` | Returns id, package, title and username for agent-visible logins |
| `list_payment_methods` | Returns id, package, brand, last four, holder and expiry for agent-visible cards |
| `use_payment_method` | Gains an optional map from FSB card field to ref |

- **The fields map for `use_payment_method`:**
  - If FSB's browser `use_payment_method` already has a field map, reuse its key names. Otherwise use `expiry`, `cvv`, `holder`, `billing_name`, `billing_line1`, `billing_line2`, `billing_city`, `billing_state`, `billing_postal_code` and `billing_country`.
  - Validate it in `vendor/fsb/mcp/src/phone/parity-tools.ts`: known keys only, ref-shaped values, no duplicate refs.
  - Cover the validation with a `node --test`.
  - The phone fills every given ref from the one decrypted entry, after the existing approval sheet and one biometric.
  - Handle a requested field that is empty on the card the way FSB does; if FSB has no rule, refuse before filling anything.
  - Filled values are redacted in snapshots, as now.
- Every new refusal code gets one-line words in `act/ResultWords.kt`, which the server's `phone-refusal-words` test reads.
- Check that `adapt.ts` passes the new metadata through unchanged.

##### D-09 Agent switches

- Two stored switches in prefs `fsb-phone-vault`, both on by default: "Let the agent use saved logins" and "Let the agent use saved cards". Unit 4 adds their UI.
- When a switch is off, `VaultController` refuses that kind with a worded code.
- Keep the order that `VaultSafetyTest` pins in `handle()`, and extend the test rather than loosen it.

##### D-10 Header checks

- Before any KDF runs, the header is read and checked against FSB's `IMPORT_LIMITS`.
- Refuse non-KDBX files, versions FSB refuses, ciphers FSB refuses (FSB refuses Twofish, for example), and KDF parameters over the limits.
- This applies to every open; it matters most for Unit 4's import.

##### D-11 Backup

- Exclude `fsb-phone-vault.kdbx` from both backup XMLs, beside the existing prefs exclusion.
- Extend `BackupRulesTest`.

##### D-12 Fixtures

Copy these into `android/app/src/test/resources/`:
- `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsb-export.kdbx`, password `fsb fixture passphrase`.
- The kdbxweb and keepassxc fixtures the tests need, from `.../.context/tmp/prep/fsbvault/tests/fixtures/kdbx/`, with their licences. Their passwords are in `fsbvault/tests/helpers/kdbx-fixtures.js`.

The `.context` folder is gitignored and exists only in the bilbao workspace, so use these absolute paths.

##### D-13 Write check

- A phone-written file (written by the new code in a JVM test, to a temp path) must open in FSB's own engine.
- Run `node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault <file> <password>` once and log the output in the summary.
- To produce a password-keyed export for this check, a test-only helper can write one.

#### Hard rules

- Work only in `/private/tmp/fsb-261216-4ct`, on branch `quick-261216-4ct`.
- Do not touch `indicator/OverlayBadge.kt`, `IndicatorTest.kt` or `shell/ConsentActivity.kt`. Other chats own them.
- Raw secrets never go on the WebSocket bridge.
- No Co-Authored-By trailer on any commit.
- Never write the forbidden foreground-service word (written here as "data" + "Sync"). Run `android/check-forbidden.mjs` (the Gradle build runs it).
- Tests are JUnit beside the code, plus `node --test` for server changes. Build and test with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Do not install on, or run anything on, the owner's phone.
- No emoji anywhere.

(The CONTEXT text names the forbidden word literally. It is spelled out here as "data" + "Sync" so this file obeys the same rule.)

### Claude's Discretion

CONTEXT.md has no separate discretion section. The "confirm" items in D-01, D-05, D-07 and D-08 are research targets, and each has an answer below. Anything CONTEXT leaves unspecified is a planner choice, and this file recommends one for each: index layout, reserved pref key names, refusal code names, threading, the order of commits, and the expiry text format.

### Deferred Ideas (OUT OF SCOPE)

- The Vault tab UI, the PIN, the switch UI, import and export screens. These are Unit 4.
- Replacing `NoGoList` with per-app access. This is Unit 2.
- Anything that derives a key from a PIN.
</user_constraints>

## Summary

kotpass 0.13.0 does everything this unit needs, so the BouncyCastle fallback is not needed. In an isolated JVM probe outside the repo (`/tmp/fsb-4ct-research/probe`), it opened every fixture D-12 names:
- the committed FSB export (Argon2d 64 MiB), in about 200 ms with a 512 MiB heap;
- the four kdbxweb Argon2d, Argon2id, ChaCha20 and KDBX 4.1 fixtures;
- the KDBX 3.1 file that opens with a key file alone;
- both KeePassXC fixtures.

It then wrote a file in exactly FSB's own-file format: KDBX 4.0, AES-256, AES-KDF 1 round, GZip, with the 32-byte key used as a raw key file. FSB's real engine, loaded from the prep copy at the pin, opened that file through both `loadInternal(bytes, key)` and `openFile(bytes, {keyFile})`. FSB's model read the login, the card, the brand, the last four, the holder, the expiry and the OTP correctly.

A kotpass round trip of `keepassxc-password.kdbx` also matched FSB's own `KEEPASSXC_PASSWORD_EXPECTED`. That covers all 4 cards and 4 logins, history, the attachment, tags, colours, custom data, deleted objects, the Recycle Bin entry, and a note holding a tab, U+2028 and U+0085. [VERIFIED: probe run + FSB engine run, this session]

The real work is the port and the wiring, not the format:
- `VaultModel.kt` is a faithful port of about 600 lines of `vault-model.js` and `site-match.js`.
- A small KDBX header parser must run before `KeePassDatabase.decode`, because kotpass runs the KDF before it checks the cipher.
- A key-wrap and index layer goes in prefs `fsb-phone-vault`.
- `VaultController` changes from one decrypt per entry to one unwrap of the vault key.
- A migration path moves the legacy entries.
- Server parity adds a `fields` map.

FSB's browser `use_payment_method` has no field map: its schema is `payment_method_id` and `tab_id` only. So the D-08 fallback key names apply.

**Primary recommendation:** Use kotpass 0.13.0 with `Credentials.from(key.copyOf())`. Override the header from `Ver4x.create()` to version 4.0, AES, GZip and AES-KDF 1 round. Run our own TLV header check before every decode. Keep wire ids as dashed UUIDs and key denied groups by FSB's 32-hex form. Open the file on one process-wide single-thread executor after the biometric succeeds.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| KDBX read, write and header check | Phone app, pure Kotlin (`vault/`) | none | The file never leaves the phone. Raw secrets never cross the bridge. |
| Vault key generation and wrap | Phone app, Android layer (Keystore and BiometricPrompt) | none | Keystore is Android-only. Keep it thin so the model stays JVM-testable. |
| Plaintext index, switches, denied groups | Phone app prefs `fsb-phone-vault` | none | Listing reads them with no prompt (D-04). |
| Agent list and fill routing | Phone app `VaultController` | MCP server `tools/vault.ts` and `phone/adapt.ts` | The server shapes and validates arguments. The phone decides and fills. |
| `fields` map validation | MCP server `phone/parity-tools.ts` | Phone `VaultFillInput.parse` (repeat the check) | Two layers. The phone never trusts the server alone. |
| Writing to app fields | Phone app `LiveTree.vaultField` | none | Accessibility `ACTION_SET_TEXT` in the foreground app. |
| Redaction of filled values | Phone app `TypedSecrets` | none | The phone builds the snapshots. |
| Refusal words | Phone `act/ResultWords.kt` | Server `errors.ts` adds `NEVER_IN_CHAT` for vault codes | Existing split. |

## Project Constraints (from CLAUDE.md)

- Secrets: raw secrets never traverse the WebSocket bridge. They stay under the Keystore with a biometric unlock on the phone. The model sees ids and masked metadata only.
- Reuse the existing envelope, tool names and vault boundary. Do not add a second agent protocol or a phone-only tool namespace.
- Sideload and ADB only. Never use the accessibility-tool manifest attribute. `android/check-forbidden.mjs` scans `app/src/main` `.kt/.kts/.xml/.java` for it.
- minSdk 30. The app's `build.gradle.kts` is on `compileSdk = 37` with `compileSdkMinor = 2` and targetSdk 36. CLAUDE.md's table still says 36. That is not this unit's concern; do not change it.
- Tests are written beside the code: JUnit 4.13.2 in `src/test`, and `node --test` for the server. Do not add Jest, Vitest or Robolectric.
- Do not use `androidx.security:security-crypto` or EncryptedSharedPreferences. The vault shape is `AndroidKeyStore` AES/GCM plus `BiometricPrompt.CryptoObject`.
- Commits: planning docs are committed. Never add a Co-Authored-By trailer.
- No emoji anywhere: code, logs, docs.
- Design: no new screen in this unit. `VaultActivity` keeps its existing look, and PR #173 tokens apply only to any new rows.
- Device checks: if a real phone is needed and not available, log it and continue. Use `android/DEVICE-GAP.md`, which the README names as the log of device checks not yet run. Do not touch the owner's phone.
- Owner memory: the phone vault becomes a `.kdbx` via kotpass, the PIN only locks the tab, and agents see what FSB's agents see. Parallel chats share a workspace, so work only in the worktree.

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `app.keemobile:kotpass` | 0.13.0 (latest and release on Maven Central, lastUpdated 2025-09-28) | KDBX 3.1/4.x read and write | Owner-locked. MIT, pure JVM, uses okio. Verified against FSB's engine both ways in this session. |
| okio | 3.18.1, already resolved through okhttp 5.5.1 | kotpass's I/O and `ByteString` | kotpass asks for 3.15.0. Gradle resolves 3.18.1 on both the compile and the runtime classpath. Do not declare it separately. |
| Android Keystore AES/GCM + `BiometricPrompt` | platform, existing | Wraps the vault key | Existing alias `fsb.phone.vault.aes`, `PhoneVault.kt:96-112` |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `java.util.Base64` | JDK | iv and data encoding in the index and the wrap | In anything the JVM tests touch. `android.util.Base64` returns defaults under `isReturnDefaultValues = true`. |
| `org.json:json` | 20240303 (testImplementation, existing) | JSON in JVM tests | Already present |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| kotpass | Port of `kdbx-engine.js` on BouncyCastle | The owner's fallback, only if kotpass fails. It does not fail, so do not build it. |
| Our own TLV header check | kotpass `DatabaseHeader.readFrom` | kotpass's reader throws on unknown fields and does not apply FSB's limits. `decode` runs the KDF before it checks the cipher (`database/Decoder.kt`). |

**Installation** (`android/app/build.gradle.kts`, which declares dependencies inline with no version catalog):

```kotlin
implementation("app.keemobile:kotpass:0.13.0")
```

**Version verification:**
- `curl https://repo1.maven.org/maven2/app/keemobile/kotpass/maven-metadata.xml` gives `latest` 0.13.0 and `release` 0.13.0. The versions are 0.9.0, 0.10.0, 0.11.0, 0.11.1, 0.12.0 and 0.13.0.
- The POM points to `https://github.com/keemobile/kotpass` and carries the MIT licence. Its artifacts are signed (`.asc`). [VERIFIED: Maven Central]
- `./gradlew :app:dependencies` was run read-only in the worktree:
  - kotlin-stdlib resolves to 2.2.21, so kotpass's 2.1.21 does not conflict;
  - okio is 3.18.1 on `debugCompileClasspath` and `debugRuntimeClasspath`;
  - no `commons-lang3` or `org.redundent` jar is on the classpath, so the classes bundled in the kotpass jar cannot duplicate one.

  [VERIFIED: Gradle in worktree]

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `app.keemobile:kotpass` 0.13.0 | Maven Central | first version 0.9.0; 0.13.0 dated 2025-09-28 | unknown; slopcheck could not read it | github.com/keemobile/kotpass (POM `scm`), MIT, signed artifacts | `[SLOP]` from `scan`, then ERROR (registry timeout) from `--pkg` | **Kept, owner-locked. Planner adds a `checkpoint:human-verify` before the dependency lands.** |

slopcheck's verdict is wrong here, and this audit says so openly rather than hiding it:
- slopcheck's Maven backend queries `search.maven.org`. That Solr index returns `numFound: 0` for `g:app.keemobile AND a:kotpass`, and its `--pkg` call timed out.
- The repository itself serves `kotpass-0.13.0.pom` with HTTP 200. The jar, sources and javadoc are there, each with `.asc`, `.md5`, `.sha1`, `.sha256` and `.sha512`.
- Gradle resolved and compiled against the artifact, and the probe ran it on real fixtures.
- The same slopcheck flags `com.squareup.okhttp3:okhttp` as `[SUS]` with "Only 96 downloads". That shows its Maven signal is unreliable today.

Decision: the owner named this exact coordinate in CONTEXT, and repository evidence confirms it. It is not removed. Because the automated gate did not pass cleanly, the planner should still put a human-verify checkpoint before the dependency is added. [VERIFIED: repo1.maven.org; slopcheck output recorded this session]

**Packages removed due to slopcheck [SLOP] verdict:** none. The one `[SLOP]` was overridden on repository evidence and the owner's decision.
**Packages flagged as suspicious:** `app.keemobile:kotpass`, gated by `checkpoint:human-verify`.

## Answers to the ten questions

### Q1. FSB's own vault file, credentials, and the kotpass API

**FSB at `83b9b3ba`, `extension/vault/kdbx-engine.js`** (prep copy at `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault/extension/vault/kdbx-engine.js`):
- Lines 7-11 describe the own file: a 32-byte vault key used as a raw key file, AES-KDF at 1 round, AES-256, KDBX 4.0.
- `createInternal`:
  - calls `Kdbx.create(keyFileCredentials(key), 'FSB vault')`;
  - then `setAesCipher` sets the AES cipher with GZip;
  - then `setAesKdf` sets AES-KDF at 1 round.
- `keyFileCredentials = new lib.Credentials(null, key)`: no password, key file only.
- `checkInternalHeader` requires major version 4, the AES KDF with rounds from 1 to `INTERNAL_MAX_AES_ROUNDS = 1000` (line 120), and the AES or ChaCha20 cipher.

[VERIFIED: FSB source at pin]

**Composite key parity.**
- kdbxweb uses a 32-byte key file as is.
- kotpass's `Credentials.parseKeyfile` (`database/Credentials.kt`) also uses 32 bytes raw. It reads 64 bytes as hex, then tries XML v1 and v2, and otherwise takes SHA-256.
- `KeyTransform.compositeKey = sha256(passphraseHash? + keyHash?)` (`cryptography/KeyTransform.kt`), the same as kdbxweb.

Proof: FSB's `loadInternal(kotpassWrittenBytes, key)` succeeded on the file kotpass wrote. [VERIFIED: probe + `fsbcheck.cjs`]

**kotpass API, exactly as the probe ran it** (`/tmp/fsb-4ct-research/probe/src/main/kotlin/Probe.kt`):

```kotlin
// Create the own file (Probe.kt:82-91)
val created = KeePassDatabase.Ver4x.create(
    "FSB vault", Meta(generator = "FSB for Android", name = "FSB vault"),
    Credentials.from(key.copyOf()), random)
var db: KeePassDatabase = created.copy(header = created.header.copy(
    version = FormatVersion(4, 0),                 // create() defaults to 4.1
    cipherId = BaseCiphers.Aes.uuid,
    compression = DatabaseHeader.Compression.GZip,
    kdfParameters = KdfParameters.Aes(rounds = 1UL, seed = seed32.toByteString()),  // create() defaults to Argon2 32 MiB, 8 iterations
))
// Encode (Probe.kt:127). encode() calls regenerateVectors: new master seed, IV, KDF seed, inner stream key.
file.outputStream().use { db.encode(it) }
// Decode (Probe.kt:46)
val opened = input.use { KeePassDatabase.decode(it, Credentials.from(key.copyOf())) }
```

`decode` has the signature `decode(inputStream, credentials, validateHashes = true, contentParser, cipherProviders = BaseCiphers.entries, kdfProvider = BaseKdfProvider, untitledLabel)` (`database/Decoder.kt:29-37`). `encode` has the signature `encode(outputStream, contentParser, cipherProviders, kdfProvider, random = SecureRandom())` (`database/Encoder.kt:26-33`).

**Gotcha:** `Credentials.from(ByteArray)` XORs the caller's array in place. `EncryptedValue.fromBinary` scrambles its input; the probe printed `caller key scrambled by Credentials.from: true`. Always pass `key.copyOf()`, and zero both the original and the copy afterwards. [VERIFIED: probe]

### Q2. FSB's export settings, `generatePassphrase`, and an Argon2d write in kotpass

From `kdbx-engine.js`:
- `EXPORT_KDF` (lines 124-131) is Argon2d, `memoryKiB 64*1024`, parallelism 2, `targetMs 1000`, `minIterations 2`, `maxIterations 100`.
- `MIN_EXPORT_PASSWORD_LENGTH = 14`.
- `setArgon2Kdf` (lines 740-749):
  - `M` is memoryKiB*1024, written as UInt64 bytes;
  - `I` is UInt64;
  - `P` is UInt32;
  - `V` is UInt32 0x13.
- `writeExport` does the following:
  - forces `setVersion(4)`, AES and Argon2d;
  - uses password credentials;
  - drops `deletedObjects`;
  - strips the `FSB_` meta custom data;
  - calls `protectPasswords`.
- `calibrateExportIterations` times rounds up to `targetMs`.

[VERIFIED: FSB source at pin]

`generatePassphrase` is not part of this unit; export is Unit 4. The planner needs nothing from it here.

kotpass Argon2d write, verified in the probe (Probe.kt:140-157; 64 MiB, 2 iterations, 2 lanes, encoded in 85-105 ms on a JVM; FSB's `openFile` read it as argon2d 64 MiB):

```kotlin
val export = (db as KeePassDatabase.Ver4x).copy(
    credentials = Credentials.from(EncryptedValue.fromString(passphrase)),
    header = db.header.copy(kdfParameters = KdfParameters.Argon2(
        variant = KdfParameters.Argon2.Variant.Argon2d, salt = salt32.toByteString(),
        parallelism = 2U, memory = 64UL * 1024UL * 1024UL /* bytes */, iterations = 2UL,
        version = 0x13U, secretKey = null, associatedData = null)))
```

This unit only needs that write for the D-13 test helper.

### Q3. `vault-model.js` and `site-match.js` (FSB at `83b9b3ba`)

All of these are in `extension/vault/vault-model.js`, except where it says `site-match.js`. [VERIFIED: `git show 83b9b3bae:...`]

**Field names**
- `FIELDS` (line 85): Title, UserName, Password, URL, Notes, otp.
- `CARD_FIELDS` (line 94): CardNumber, CardHolderName, Expiry, CVV, PIN, CardType, BillingName, BillingAddressLine1, BillingAddressLine2, BillingCity, BillingState, BillingPostalCode, BillingCountry.

**Alias table** (`CARD_ALIASES`, line 111), with the canonical name first:

| Value | Names read |
|---|---|
| number | `CardNumber`, `card_number` |
| KeePassDX number | `Number`, counted only with `Holder` present and a Luhn-valid number, or when the entry carries the layout marker |
| holder | `CardHolderName`, `CardholderName`, `Holder`, `card_cardholderName` |
| expiry | `Expiry`, `ExpiryDate`; then `card_expMonth` + `card_expYear`; then the entry's own `times.expires`/`expiryTime` (KeePassDX) |
| cvv | `CVV`, `card_code` |
| pin | `PIN` |
| brand | `CardType`, `card_brand` |
| billing | `BillingName`, `BillingAddressLine1`, `BillingAddressLine2`, `BillingCity`, `BillingState`, `BillingPostalCode` (also `BillingZIP`), `BillingCountry` |

**Layout marker**
- Entry custom data `KPEX_LayoutType` = `CreditCard`, compared case-insensitively (`CUSTOM_DATA.LAYOUT`, line 132, `isCardLayout`).
- The other custom-data keys are `FSB_Match`, `FSB_LegacyKey`, `FSB_SaveGroup` and `FSB_Fields`.

**Card number and brand**
- `cardDigits` (line 283) accepts only `^[\d\s-]+$` and strips spaces and hyphens.
- `luhnValid` (line 289).
- `isCardNumber` (line 307): 12-19 digits and Luhn-valid.
- `detectBrand` (line 317):
  - visa `^4\d{12}(\d{3}){0,2}$`
  - mastercard `^(5[1-5]\d{14}|(222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)\d{12})$`
  - amex `^3[47]\d{13}$`
  - discover `^(6011\d{12}|65\d{14}|64[4-9]\d{13})$`
  - diners `^(30[0-5]\d{11}|36\d{12}|38\d{12}|39\d{12})$`
  - jcb `^(2131|1800|35\d{3})\d{11}$`
  - otherwise `unknown`
- `brandFromLabel` (line 330) reads visa*, mc or mastercard*, amex or americanexpress*, discover*, diners*, jcb.
- `brandOf(fields, number)` (line 566) uses the number's brand, or else the label's.
- `cardNumberOf(fields, marked)` (line 344): with `marked`, any digits count, Luhn or not. This matters for migration: legacy numbers were never Luhn-checked.

**Expiry**
- `parseExpiry` (line 378) accepts `MM/YYYY`, `MM/YY`, `MM / yy`, `MM.YY`, `MM-YYYY` and `YYYY-MM`.
- `writeCard` (line 1119) writes `Expiry` as `MM/YYYY`, sets `times.expires = true`, and sets `expiryTime` to the end of the month (UTC 23:59:59).

**Guard against a number in the title or holder** (lines 577-617):
- `SPLIT_LONG_NUMBER = /\d(?:[^\p{L}\d]{0,3}\d){8,}/u` and `OWN_NUMBER_RUN = 8`.
- `holdsCardNumber(text, number)` is true if the text matches `SPLIT_LONG_NUMBER`, or if its digits contain any 8-digit run of the card's own number.
- In `cardMetadata`, a stored title that holds a number becomes `defaultCardTitle(brand, last4)`. That is `BRAND_LABELS[brand] + ' ' + last4`: Visa, Mastercard, American Express, Discover, Diners Club, JCB, Card.
- A holder that holds a number becomes `''`.
- Kotlin note: `\p{L}` works in `java.util.regex`, and the `u` flag is not needed.

**Classification** (`classify`, line 426):
- A card is an entry with the layout marker, or a Luhn-valid number in a number alias.
- Otherwise a login is an entry with any site URL (`URL` plus `KP2A_URL*`, including `androidapp://` values), a UserName, or a Password.
- Anything else is other.

**Agent visibility** (`site-match.js`):
- `HIDE_ENTRY_KEY = 'BrowserHideEntry'` (line 129). Its value is compared case-insensitively to `true` (`isHiddenFromAgents`, line 322).
- `isAgentVisible(entry) = !!entry && entry.inRecycleBin !== true && !isHiddenFromAgents(entry.customData)` (line 345).
- `vault-service.js`:
  - `agentMayUse = isAgentVisible && !inDeniedGroup`;
  - `viewsOfKind` also drops the Recycle Bin.

**Denied groups:**
- They are keyed by the **32-character lowercase hex** of the group UUID's 16 bytes (`hexId`).
- They are stored as `meta.agentDeniedGroups`, with at most `MAX_AGENT_DENIED_GROUPS = 10000`.
- `inDeniedGroup(view, denied)` (line 540):

  ```js
  if (ids.length === 1) return denied.has(ids[0]);
  for (let i = 1; i < ids.length; i += 1) { if (denied.has(ids[i])) return true; }
  ```

  `groupIds` runs from the root down. **Subgroups inherit** a denied ancestor. The root's own setting applies only to entries directly in the root; denying the root does not hide subgroups.
- The kotpass `UUID.toString()` with the dashes removed equals FSB's hex, for both entries and groups. [VERIFIED: `fsbcheck.cjs`]

**OTP and extra fields:**
- `RESERVED_EXACT` (line 163) holds title, username, password, url, notes and otp.
- `RESERVED_PREFIXES` (line 164) holds `kp2a_url`, `totp `, `timeotp-`, `hmacotp-`, `kpex_` and `kpxc_`.
- `extraFieldsOf` (line 737) returns the user's other fields.

The phone does not need to *interpret* these in this unit. It needs to *preserve* them, and kotpass does: every string field and all custom data survive. See Q10 for which XML elements kotpass drops.

### Q4. Android app ids in KeePass

| Writer | Field name | Value | Source |
|---|---|---|---|
| Keepass2Android | `AndroidApp1`, `AndroidApp2`, ... (prefix `AndroidApp`, no underscore). Web URLs go to `KP2A_URL_1`, ... | `androidapp://<pkg>` | `src/keepass2android-app/Utils/Util.cs` `SetNextFreeUrlField` (lines 937-948 on master): `prefix = url.StartsWith(KeePass.AndroidAppScheme) ? "AndroidApp" : "KP2A_URL_"`. It also writes `androidapp://` into `URL` when URL is empty. |
| KeePassDX | `AndroidApp`, then `AndroidApp_1`, `AndroidApp_2`, ... | bare package (`ProtectedString(false, applicationId)`) | `AppOriginEntryField.kt` (`APPLICATION_ID_FIELD_NAME = "AndroidApp"`); `EntryInfo.suffixFieldNamePosition`: `if (position > 0) "_$position" else ""` |
| KeePassDX signature | `AndroidApp Signature`, `AndroidApp Signature_n` (protected) | certificate hash | Same file. **Never read this as an app.** |
| FSB | none. `site-match.js` `parseHostTarget` (line 203) accepts http(s) only. | n/a | FSB ignores `androidapp://` for domains, but an `androidapp://` URL still counts in `siteUrls`, so the entry classifies as a login. |

Sources: [CITED: raw.githubusercontent.com/Kunzisoft/KeePassDX/master/.../AppOriginEntryField.kt and EntryInfo.kt], [CITED: raw.githubusercontent.com/PhilippC/keepass2android/master/src/keepass2android-app/Utils/Util.cs]

**Recommended read rule** (`VaultModel.appsOf(fields)`):
- `URL` and every `KP2A_URL*` field whose value starts with `androidapp://`.
- Every field whose name matches `^AndroidApp(_?\d+)?$`, whose value is either `androidapp://<pkg>` or a bare package.
- Validate each package with the phone's existing regex (`PhoneVault.kt:132`).
- Drop the own package and `NoGoList` packages at fill time; the existing guard does this.
- The result is a list. One entry may serve several apps.

**Write rule (D-05):** write `URL` when it is empty, otherwise the next free `KP2A_URL`, then `KP2A_URL_1`, and so on. This still works with both apps: KP2A matches on `URL` and does a text search, KeePassDX searches field values by substring, and FSB ignores it for domains. Do not also write `AndroidApp` fields. One value is enough, and a duplicate would make an edit ambiguous.

### Q5. `IMPORT_LIMITS`, header pre-checks, and the TLV layout

**`IMPORT_LIMITS`** (`kdbx-engine.js:107-116`):

```js
maxFileBytes: 25 * 1024 * 1024, maxKeyFileBytes: 25 * 1024 * 1024,
maxArgon2MemoryBytes: 1024 * 1024 * 1024, maxArgon2Iterations: 100,
maxArgon2Parallelism: 16, maxAesRounds: 1000000000,
```

There is no entry-count limit. `vault-service.js` has `MAX_PREVIEW_IDS = 200000`. [VERIFIED]

**`checkHeader`** (lines 522-558), in order:
- Twofish gives `cipher`, and any cipher other than AES or ChaCha20 gives `cipher`.
- AES-KDF: rounds over the maximum give `kdf_limits`; rounds that are not a positive integer give `corrupt`.
- A KDF other than argon2d or argon2id gives `kdf`.
- Argon2 version: undefined gives `corrupt`; 0x10 gives `argon2_version`; anything other than 0x13 gives `argon2_version`.
- A secret key `K` or associated data `A` gives `kdf`.
- Memory or iterations over the limit give `kdf_limits`. Lanes over the limit give `kdf_lanes`. Values that are not positive give `corrupt`.

`openFile` (lines 716-736) checks the file size, runs `checkHeader(inspectHeader(...))`, then tries the credentials. A v3 file's KDF is reported as `{name: 'aes', rounds: keyEncryptionRounds}` (`kdfInfo`, lines 459-477).

**kdbxweb's own version gate** (`kdbxweb.min.js`, `readVersion`):
- It reads the minor version, then the major, each as u16 LE.
- It throws `InvalidVersion` unless the major is from 3 to 4 and the minor is at most `{3:1, 4:1}[major]`.
- The signature must be `0x9AA2D903`, then `0xB54BFB67`.

KDBX 2 (`0xB54BFB65`) and 4.2+ are refused. [VERIFIED: minified source this session]

**Layout to parse in `KdbxHeaderCheck.kt`.** Read at most the header, cap every length, and never touch the payload:

```
u32 LE sig1 = 0x9AA2D903, u32 LE sig2 = 0xB54BFB67
u16 LE minor, u16 LE major           -> refuse unless major in 3..4 and minor <= 1
repeat:
  u8 id
  length: u32 LE when major == 4, u16 LE when major == 3
  bytes[length]
  id 0  EndOfHeader (stop)
  id 2  CipherID (16 bytes)          AES 31c1f2e6-bf71-4350-be58-05216afc5aff
                                     ChaCha20 d6038a2b-8b6f-4cb5-a524-339a31dbb59a
                                     Twofish ad68f29f-576f-4bb9-a36a-d47af965346c -> refuse
  id 3  Compression (u32)
  id 4  MasterSeed (32)
  id 5  TransformSeed (v3), id 6 TransformRounds (u64 LE, v3) -> AES-KDF rounds
  id 7  EncryptionIV, 8 ProtectedStreamKey (v3), 9 StreamStartBytes (v3), 10 InnerRandomStreamID (v3)
  id 11 KdfParameters (VariantDictionary, v4)
  id 12 PublicCustomData (VariantDictionary, v4)
```

**VariantDictionary:**
- It starts with a u16 LE version 0x0100. Refuse when `(ver & 0xFF00) > 0x0100`.
- Then items follow. Each is a `u8 type` (0 ends the list), an `i32 LE keyLen`, the UTF-8 key, an `i32 LE valueLen` and the value.
- The types are 0x04 UInt32, 0x05 UInt64, 0x08 Bool, 0x0C Int32, 0x0D Int64, 0x18 String and 0x42 Bytes.
- The KDF keys are:
  - `$UUID` (Bytes 16): AES-KDF `C9D9F39A-628A-4460-BF74-0D08C18A4FEA`, Argon2d `EF636DDF-8C29-444B-91F7-A9A403E30A0C`, Argon2id `9E298B19-56DB-4773-B23D-FC3EC6F0A1E6`;
  - `R` (UInt64 AES rounds);
  - `S` (seed or salt);
  - `P` (UInt32 lanes);
  - `M` (UInt64 bytes);
  - `I` (UInt64 iterations);
  - `V` (UInt32 version);
  - `K` and `A` (secret key and associated data, refused).

The Twofish id is FSB's Base64 `rWjyn1dvS7mjatR6+WU0bA==` from its `CIPHERS` table (lines 87-92), decoded to hex. AES (`McHy5r9xQ1C+WAUhavxa/w==`) and ChaCha20 (`1gOKK4tvTLWlJDOaMdu1mg==`) were decoded the same way. [VERIFIED: base64 decode this session]

**Why our own check is required:**
- kotpass `decode` checks the signature and version, then runs the KDF, and only checks the cipher inside `decryptRawContent` (`database/Decoder.kt`). A Twofish file would pay for the full KDF before it is refused.
- kotpass's `Argon2Kdf.transformKey` computes `memory.toInt() / 1024` and `iterations.toInt()`. `AesKdf` repeats `rounds.toInt()` times.
- Unchecked values from a hostile header therefore overflow, or take minutes.
- Header checks for the **own** file add the `checkInternalHeader` rules: major 4, AES-KDF, rounds 1 to 1000, and AES or ChaCha20.
- On a phone, also refuse when the Argon2 memory exceeds `Runtime.getRuntime().maxMemory() / 2`. That is the next item.

**Phone-only Argon2 memory gate (recommend; matters for Unit 4):**
- `Argon2Engine` allocates `Array(memoryBlocks) { Block() }`, about 1 KiB per block plus object overhead (`cryptography/engines/Argon2Engine.kt:91`).
- FSB's 1 GiB ceiling cannot be met on an Android heap.
- The 64 MiB FSB export opened in 512 MiB. Port `IMPORT_LIMITS` exactly, then add the device gate as a separate `kdf_limits` refusal.

### Q6. The agent-facing contract

**FSB's extension outputs** (`extension/vault/vault-fill.js`, `listLogins` line 774, `listCards` line 796; model `loginMetadata` line 553, `cardMetadata` line 596):
- `list_credentials` gives `{success: true, credentials: [{id, title, domain, domains, username, hasOneTimeCode, group}]}`.
- `list_payment_methods` gives `{success: true, paymentMethods: [{id, title, cardBrand, last4, cardholderName, expiryMonth, expiryYearLast2}]}`, or `payments_disabled` when cards are turned off.
- `cardBrand` defaults to `'unknown'`.

[VERIFIED]

**Recommended phone output.** This uses FSB's key names, limited to what D-08 lists:

```json
{"credentials":[{"id":"<dashed uuid>","package":"com.example.app","title":"...","username":"..."}]}
{"paymentMethods":[{"id":"<dashed uuid>","package":"com.example.shop","cardBrand":"visa","last4":"4242","cardholderName":"...","expiryMonth":"04","expiryYearLast2":"31"}]}
```

- `package` is the phone's existing key (`PhoneVault.kt:24-28`). For an entry with several apps, use the foreground app that matched.
- FSB also returns `title` for cards and `domain`, `domains`, `hasOneTimeCode` and `group` for logins. D-08 does not list them, so leave them out. See the open questions.
- Ids stay **dashed UUIDs**. That is the kotpass `uuid.toString()`, which the phone's `VaultFillInput` regex (`VaultController.kt:271`) and the server's `uuid` regex (`parity-tools.ts:24`) already accept. All server tests use dashed ids.

**Server schema today.**
- `vendor/fsb/mcp/src/tools/vault.ts:166-194` holds `use_payment_method`:
  - its zod arguments are `payment_method_id` (max 140, optional), `tab_id`, and `ref: phoneRef()` (line 27: `z.string().regex(/^e[1-9][0-9]{0,8}$/).optional()`);
  - the handler spreads `...phoneOnly` into the payload.
- FSB upstream's browser `use_payment_method` has **no** field map: its schema is `payment_method_id` and `tab_id`, at `83b9b3ba` `mcp/src/tools/vault.ts`.
- So use the D-08 fallback keys: `expiry`, `cvv`, `holder`, `billing_name`, `billing_line1`, `billing_line2`, `billing_city`, `billing_state`, `billing_postal_code` and `billing_country`.

[VERIFIED]

**`phone/parity-tools.ts` today** (lines 51-79):
- `list_payment_methods` has an empty input.
- `use_payment_method` has `properties: { payment_method_id: entryId, ref: nodeRef }` and `validate: (payload) => validIdAndRefs(payload, 'payment_method_id', ['ref'])`.
- `jsonSchemaToZod` maps `type: 'object'` to `z.any()` (`tools/schema-bridge.ts:151-152`), so **`validate` must do all the checking** of `fields`.
- `registerPhoneTools` is not called anywhere now (grep). The live path is `tools/vault.ts`, then `phoneHook`, then `adaptForPhone`, then `phoneToolRequest` and `validate`.

**`phone/adapt.ts` today:**
- `adaptForPhone` (lines 207-235) builds the request through `phoneToolRequest`, whose `z.object` strips undeclared keys. That drops `vaultProtocol` and keeps declared keys.
- `phoneWirePayload` (lines 44-55) also keeps only declared keys. **So `fields` must be declared in the PHONE_TOOLS `inputSchema.properties`, or it is silently dropped.**
- `PHONE_ONLY_VAULT_KEYS = ['ref', 'username_ref']` (line 266). `phoneHook` (lines 278-290) strips these for a browser. **Add `'fields'`** so a browser never receives it.
- List *results* are not adapted. The phone's list maps pass through to `mapFSBError` and `JSON.stringify` unchanged. [VERIFIED]

**What FSB does with an empty card value** (`extension/content/actions.js:7275`, `fillPaymentFields`):

```js
if (!value) { if (element.required && (!element.value || element.validity?.valid === false)) unfilled.add(intent); return; }
```

- `success = filled.length > 0 && unfilled.size === 0`. The other fields are still filled, and the error is "Some checkout fields could not be filled".
- FSB's rule depends on the DOM's `required`, which has no AccessibilityNodeInfo counterpart.
- FSB also never has an *agent-named* field.
- So FSB has no rule that applies to an explicitly requested ref, and the D-08 fallback applies: **refuse before filling anything**. Use the code `vault_field_empty` and put the empty keys in `unfilled`. `errors.ts:889-890` already copies `unfilled` (up to 12 strings) into the vault tail JSON, and the phone's `resultJson` (`BridgeClient.kt:443-459`) sends payload maps beside `errorCode`.

**Current `VaultController` output:**
- A list gives `HandleResult(true, null, mapOf(key to choices.map(VaultEntry::metadata)))` (line 54).
- An empty list adds `"status" to EMPTY_STATUS` (line 53).
- A fill gives `mapOf("filled" to true)` (line 230).

**Exact lines to change for `fields`:**
1. `tools/vault.ts:170-174`: add `fields` as a zod argument. **It must accept a JSON string.** `tools/triggers.ts:64` notes that "Claude Code's MCP stdio transport JSON-stringifies object-valued tool args". Use a `z.preprocess` that parses a string starting with `{`, then `z.object({...ten phoneRef() keys}).strict().optional()`. Describe it as phone only.
2. `phone/parity-tools.ts:58-70`: declare `fields` in `properties` as `{type: 'object', properties: {...}, additionalProperties: false}`. Change `validate` to `validIdAndRefs(...) && validCardFields(payload)`, which checks:
   - a plain object;
   - at least 1 and at most 10 keys;
   - only known keys;
   - every value matches `ref`;
   - no value repeats another or equals `payload.ref`.
   Update the descriptions on lines 34 and 54 ("masked ...") to the new metadata.
3. `phone/adapt.ts:266`: `PHONE_ONLY_VAULT_KEYS = ['ref', 'username_ref', 'fields']`.
4. Phone `VaultController.kt:269-286`, `VaultFillInput.parse`:
   - for cards, `allowed = setOf(idField, "ref", "fields")`;
   - parse `fields` as a `JSONObject` with the same rules as the server;
   - carry it as `Map<CardField, String>`.

### Q7. `VaultController` walkthrough

**`handle()`** (`VaultController.kt:40-77`, on the bridge thread). The order is pinned by `VaultSafetyTest.nothingSavedIsAnEmptyListAndAFillStillFails` (test lines 68-80). That test reads the source between `fun handle(raw: String): HandleResult? {` and the next `\n    }\n`, and asserts these lines appear in this order:
1. line 48: `if (blocked(target)) return failure("vault_unavailable")`
2. line 50: `if (type.startsWith("mcp:list-"))`
3. line 53: `if (choices.isEmpty()) return HandleResult(true, null, mapOf(key to emptyList<Any>(), "status" to EMPTY_STATUS))`
4. line 56: `if (choices.isEmpty()) return failure("vault_empty")`

Insert the switch checks **between 1 and 2**, as two literal lines, so that `ResultWordsTest`'s `failure("x"` pattern (`ResultWordsTest.kt:230`) sees both codes:

```kotlin
if (kind == VaultKind.Login && !index.agentLogins) return failure("vault_logins_disabled")
if (kind == VaultKind.Card && !index.agentCards) return failure("vault_cards_disabled")
```

Then extend the test's ordered list with those two lines. That matches FSB, where `listCards` refuses with `payments_disabled` when cards are off. Use `vault_`-prefixed codes, not `payments_disabled`: `errors.ts:654-659` gives `payments_disabled` a browser next step ("turn on Enable Saved Payment Methods on FSB's Vault page"). The `vault_` prefix matches `VAULT_ERROR_CODE` (`errors.ts:100`), gets `NEVER_IN_CHAT` and the default vault next step, and takes its "why" from the phone's `ResultWords`.

`choices` (line 49) changes from `vault.entries(target.app, kind)` to `index.agentEntries(target.app, kind)`. That returns entries that:
- are of this kind;
- have the foreground package among their apps;
- are not hidden: not `BrowserHideEntry`, not in the Recycle Bin, and not in a denied group per `inDeniedGroup`.

**Fill path (threads):**
- `handle()` puts the fill in `pending` under `synchronized`, then `main.post { begin(fill) }` (line 75).
- `begin()` (lines 79-101, on main) checks `live`, the foreground, `supervisor.decide`, `checkFields`, and the timeout. A card opens the gate sheet, and a login goes to `showBiometrics`.
- `showBiometrics` (lines 114-123) starts `VaultActivity` with `AUTH_ID`.
- `VaultActivity.onWindowFocusChanged` calls `authenticate(id, activity, close)` (lines 125-152).
- **Cipher handoff:**
  - Line 134 is `val cipher = vault.decryptOperation(fill.entry)`. **Replace it with `keyWrap.unwrapOperation()`**: a `Cipher` in `DECRYPT_MODE` with the stored IV and `GCMParameterSpec(128, iv)`.
  - The constant AAD goes through `updateAAD` after the biometric, before `doFinal`. AAD can be supplied any time before `doFinal`.
  - `authenticateVault` returns the authenticated `Cipher` on `activity.mainExecutor` (`VaultBiometric.kt`).
  - Line 147 calls `awaitForeground(fill, cipher, ...)` (lines 166-175), which polls every 50 ms for up to 2 s, then `service.bridge.withSession(gen) { apply(fill, cipher) }`.
- `apply()` (lines 177-198, on main) runs `vault.use(entry, cipher) { username, value -> ... }`. Then come `rememberVaultValue`, the optional username write, the value write, and `recordManualStep`.

**Recommended new shape:**
- In the biometric callback, run `unwrapped = cipher.doFinal(wrapped)`. It is fast, and is a Keystore operation already done on main today.
- Hand the work to a **process-wide single-thread executor**:
  1. Check the header.
  2. `KeePassDatabase.decode` with `Credentials.from(copy)`.
  3. Find the entry by UUID.
  4. **Re-check authoritatively from the file:** the kind, the app match, agent visibility, the switch, and that the fields are not empty.
  5. Copy only the values the request needs into a small holder.
  6. Zero the key bytes, and drop the db reference.
- Post back to main and run `awaitForeground`, then `apply`, using the holder instead of the Cipher.
- The fill timeout (`FILL_TIMEOUT_MS = 40_000`, line 263) and the server's `timeoutMs: 42_000` stay. A tiny own file opens in tens of milliseconds; the probe measured 14-18 ms on a JVM.

**What settings mode stores for a card's "username":** `VaultActivity.kt:131` has `val savedUser = if (isCard) "" else user`. **A legacy card holds only the digits**, with spaces and hyphens stripped (line 132), validated against `[0-9]{12,19}` (`PhoneVault.kt:133`), with no Luhn check, no holder, no expiry and no brand. [VERIFIED]

**`visibleScreens`:**
- `VaultActivity.kt:66/70` counts it up and down in onStart and onStop. `internal val visible` is read in `PhoneAccessibilityService.kt:461` (vault approval with systemui) and `:926` (`vaultSurfaceProtected() = vault.busy || VaultActivity.visible`).
- `VaultActivity` sets `FLAG_SECURE` (line 48). `ScreenCaptureTest` asserts that it is the only FLAG_SECURE screen.
- No new activity is needed. The migration row and the new add-card fields live inside the existing `VaultSettings()` composable.

### Q8. Build integration

- Dependencies are declared inline in `android/app/build.gradle.kts`. Add one line: `implementation("app.keemobile:kotpass:0.13.0")`.
- The repositories are `google()` and `mavenCentral()` with `FAIL_ON_PROJECT_REPOS`, and kotpass is on Maven Central.
- **stdlib:** 2.2.21 wins over kotpass's 2.1.21, so there is no conflict.
- **okio:** 3.18.1 is already present (`api` from okhttp-android 5.5.1), so main code can import `okio.ByteString.Companion.toByteString`.
- **Bundled classes:** the kotpass jar bundles `org/apache/commons/lang3/**` and `org/redundent/kotlin/xml/**` without relocation. Nothing else on the classpath provides them today. Note it in STACK.md as a future duplicate-class risk.

[VERIFIED: Gradle dependency report]

**R8:** none. There is no `buildTypes`/`isMinifyEnabled` in the app module, so no keep rules are needed now. If minify is turned on later:
- `DocumentBuilderFactory` and `javax.crypto` are reached by name;
- kotpass uses `Cipher.getInstance` strings, not reflection on its own classes;
- verify then. [ASSUMED for the later case]

**Tests run pure JVM; there is no Robolectric.**
- `testOptions.unitTests.isReturnDefaultValues = true`, so `android.util.Base64` and `SystemClock` return 0 or null in tests.
- The kotpass code path (javax.crypto, okio, `DocumentBuilderFactory`) runs on the plain JVM. The probe proved this on JDK 17.
- The store must take raw key bytes and use `java.util.Base64`. The Keystore and BiometricPrompt sit in a thin Android-only class.
- `fsb.repo.root` is set as a system property, and source-text tests use it.
- Fixtures load with `javaClass.getResourceAsStream("/kdbx/...")` from `src/test/resources/kdbx/`.

**The forbidden word:**
- `check-forbidden.mjs` scans only `app/src/main/**/*.{kt,kts,xml,java}`, so binary fixtures in `src/test/resources` are not scanned.
- A case-sensitive search found 0 kotpass source files holding the forbidden word.
- The new code must not use it. The likely trap is naming something like a "sync" helper with a "data" prefix.

### Q9. Backup rules

Today:
- `res/xml/data_extraction_rules.xml` excludes `sharedpref fsb-phone-vault.xml` in `<cloud-backup>` (line 16) and `<device-transfer>` (line 22). The comment block is at lines 2-10.
- `res/xml/backup_rules.xml:7` holds the same exclusion for Android 11.
- The manifest has `allowBackup="false"` and names both files.
- `BackupRulesTest.kt:16-21` lists the `excludes` pairs. It checks both sections (test line 30) and the Android 11 file (line 38).

**Add:**
- `<exclude domain="file" path="fsb-phone-vault.kdbx" />` in all three places.
- The temp file name as well, for example `<exclude domain="file" path="fsb-phone-vault.kdbx.tmp" />`.

The official docs say `path` "does not support wildcard or regular expression syntax", and a directory rule covers everything beneath it. [CITED: developer.android.com/identity/data/autobackup] So each name must be listed exactly.

In code, make both names `internal const val` (e.g. `VaultFile.NAME` and `VaultFile.TEMP_NAME`) so `BackupRulesTest` can reference them the way it references `PhoneVault.PREFS`. Update the XML comment to say why the file stays: "its key is wrapped by a Keystore key that never leaves this phone".

The docs also describe a `<cross-platform-transfer platform="ios">` section, available from Android 16 QPR2 (API 36.1). The rules file has no such section. Do not add one in this unit: it needs iOS bundle ids. Logged as an open question.

### Q10. Risks

1. **Argon2 memory.** The own file uses AES-KDF at 1 round, so this unit carries no Argon2 cost. Imports (Unit 4) need the device memory gate in Q5.
2. **kotpass drops unknown XML elements in Entry, Group and Meta.** It keeps:
   - all string fields, both protected and plain;
   - all custom data;
   - history, binaries, tags, colours, times and deleted objects.

   The full KeePassXC fixture round trip matched FSB's expectations. Elements kotpass does not model are lost on save. **On the own file this is a non-issue, because the phone writes it.** It matters on import (Unit 4).

   Also note: `removeGroup` *replaces* `deletedObjects` instead of appending (kotpass `modifiers`). Do not use `removeGroup` in this unit. Use `removeEntry`, or move the entry to the Recycle Bin.
3. **Threading.** `encode` and `decode` run gzip, XML and crypto, so they must stay off main.

   There are two `PhoneVault` instances today, one in the service (`VaultController.kt:31`) and one in the activity (`VaultActivity.kt:39`). With one file, every read-modify-write must go through **one process-wide lock or single-thread executor**, held in a companion `object`. Without it, an add in the activity can race a migration or another write and lose an update. The app runs in one process, because the separate-process manifest attribute is forbidden.
4. **The forbidden word.** It is not in kotpass, and check-forbidden scans only `src/main`. Watch new identifiers.
5. **Keystore key invalidation.**
   - The key spec (`PhoneVault.kt:96-112`) requires `BIOMETRIC_STRONG` auth and does not call `setInvalidatedByBiometricEnrollment(false)`. Platform keys default to being invalidated when a new biometric is enrolled.
   - Enrolling a new fingerprint therefore makes `cipher.init` throw `KeyPermanentlyInvalidatedException`. That loses the wrapped vault key, and with it **the whole file**. Before this unit it lost each legacy entry the same way.
   - D-02 locks the key spec, so do not change it. Instead:
     - catch the exception and refuse with a dedicated code;
     - never delete or overwrite the file automatically;
     - leave recovery to Unit 4's password export.

   [ASSUMED: default invalidation behaviour from training; the key spec itself is VERIFIED]
6. **Prefs collisions.**
   - `PhoneVault.entries()` (line 36) parses *every* key in prefs `fsb-phone-vault` as a legacy record.
   - `store()` (line 59) counts `store.all.size` against `MAX_ENTRIES = 100`.
   - New reserved keys (wrap, index, denied, switches) must not be read as legacy entries, and must not count toward that cap. A legacy key is exactly a dashed-UUID key whose value parses as a record. Prefix every reserved key (e.g. `vault.key`, `vault.index`, `vault.denied`, `vault.agent.logins`, `vault.agent.cards`). A dashed UUID can never collide with those.
7. **CVV redaction corrupts snapshots.**
   - `TypedSecrets.redactVault` (`safety/TypedSecrets.kt:29-34`) replaces every substring occurrence. A remembered 3-digit CVV such as "737" would turn "$1,737.00" into "$1,••••.00". That garbles prices and hints at the CVV.
   - FSB's `secret-registry.js` hides values shorter than `MIN_INNER_LENGTH = 6` only where they stand alone (comment lines 26-47, constants lines 100-105).
   - FSB notes only `[details.cardNumber, details.cvv, details.pin]` as secrets on a card fill (`vault-fill.js:2130`).
   - Add a standalone mode to `rememberVaultValue` for short values: match the whole node text, trimmed.
8. **Index staleness.** A crash between the file rename and the index commit leaves a stale index. Store the file's SHA-256 in the index. Rebuild the index whenever an opened file's digest differs. The fill always re-checks against the opened file anyway.
9. **Orphan states.**
   - A key with no file is an empty vault: create the file on the next write with the existing key.
   - A file with no key cannot be opened: refuse, and never overwrite it.
   - Commit order for the first write:
     1. Generate and wrap the key, then commit `vault.key`.
     2. Write the temp file, `fsync`, then rename.
     3. Commit the index.
     4. (Migration only) remove the legacy keys.
10. **String secrets.** kotpass `EncryptedValue.content` returns a `String`, and the current code already uses `String` (`PhoneVault.kt:86-88`). Strings cannot be zeroed. Keep them local and short-lived. This matches today's exposure, not a regression.
11. **XML entity expansion on import.** The bundled `org.redundent.kotlin.xml.parse` uses a default `DocumentBuilderFactory.newInstance()` with no hardening (`XmlBuilder.kt:62-79`). The payload is only parsed after a successful decrypt with the user's credentials, and the own file is written by us. It matters only for Unit 4's import of a hostile file. [ASSUMED: Android's platform parser behaviour on external entities was not tested]
12. **Claude Code stringifies object arguments** (`tools/triggers.ts:64`). Without a preprocess, `fields` arrives as a string and is refused as `invalid_arguments`.

## Architecture Patterns

### System Architecture Diagram

```
MCP client (agent)
   |  list_payment_methods / use_payment_method {payment_method_id, ref, fields?}
   v
tools/vault.ts (zod; parse stringified fields)  --> phoneHook --> adaptForPhone
   |                                                    | phoneToolRequest: declared keys + validate
   |                                                    | (known keys, ref shape, no duplicate refs)
   v                                                    v
WebSocket bridge  ---------- {id, type, payload} ---------->  Phone BridgeClient
                                                                  |
                                                                  v
                                                VaultController.handle (bridge thread)
                                     blocked? -> switch off? -> list branch (index, no prompt)
                                                                  | fill
                                                                  v
                                   begin (main): live, foreground, supervisor, checkFields, gate sheet (card)
                                                                  v
                                   VaultActivity (FLAG_SECURE) -> BiometricPrompt(CryptoObject: unwrap Cipher)
                                                                  v
                                   unwrap key (doFinal) --> vault executor:
                                       header check -> kotpass decode -> entry by UUID
                                       -> re-check kind/app/visible/switch/empty fields
                                       -> copy needed values; zero key; drop db
                                                                  v
                                   main: awaitForeground -> LiveTree.vaultField per ref -> TypedSecrets
                                                                  v
                                   result {filled:true} or refusal {errorCode, unfilled?} --> server mapFSBError

Writes (add / edit / delete / migrate, VaultActivity):
   one prompt -> unwrap (or generate+wrap on first write) -> executor: open -> modify -> encode to .tmp
   -> fsync -> rename -> rebuild index (prefs commit) -> zero key
```

### Recommended file layout (`android/app/src/main/java/com/fullselfbrowsing/phone/vault/`)

```
VaultModel.kt        # pure Kotlin port: field tables, aliases, Luhn, brands, expiry, classify,
                     # guards, apps, agent visibility, denied groups, card/login metadata, writers
KdbxHeaderCheck.kt   # pure Kotlin TLV + VariantDictionary reader, IMPORT_LIMITS, own-file rules
VaultFile.kt         # pure Kotlin: open(bytes, key) / create(key) / save(db, dir) with temp+rename,
                     # wraps kotpass; takes raw key bytes; NAME / TEMP_NAME consts
VaultIndex.kt        # pure Kotlin: index JSON (java.util.Base64, org.json in tests) from a db;
                     # agentEntries(app, kind); switches; denied set; file digest
VaultKeyWrap.kt      # Android only: Keystore alias fsb.phone.vault.aes, wrap/unwrap ops, constant AAD
VaultStore.kt        # Android glue: one process-wide executor + lock; operation(kind) { db -> }
VaultMigration.kt    # legacy record -> entry mapping (pure) + the prompt chain (Android)
PhoneVault.kt        # shrinks to the legacy reader used by migration (entries, decryptOperation, use, remove)
VaultController.kt   # rewired to index + unwrap + executor
```

### Pattern 1: One operation, one prompt
**What:** a `Cipher` for the unwrap (or for the ENCRYPT wrap on the first write) goes to `authenticateVault`. In the success callback, run `doFinal` and hand the key bytes to the executor. The executor's block runs open, change, save and index, then zeroes the key in `finally`.
**When:** every fill, add, edit, delete and migration write.

### Pattern 2: Index decides listing; the file decides filling
The index is convenience metadata, read with no prompt. A fill always re-checks against the opened file: entry present, kind, app, agent visibility, switch, and requested fields not empty. A stale index can then never fill the wrong thing.

### Pattern 3: Pure core, thin Android shell
Everything except the Keystore, BiometricPrompt and `Context.filesDir` takes plain types (`ByteArray`, `File`, `String`). This keeps the JUnit tests honest without Robolectric.

### Anti-Patterns to Avoid
- **Passing the caller's key array to `Credentials.from`.** kotpass scrambles it in place.
- **Calling `KeePassDatabase.decode` before the header check.** That runs the KDF on hostile parameters.
- **Writing in place.** Always write `fsb-phone-vault.kdbx.tmp`, call `FileOutputStream.fd.sync()`, then `File.renameTo` (atomic on the same filesystem).
- **One `PhoneVault`-style instance per caller, each with its own lock.** Use one process-wide owner.
- **Building `fields` codes as `failure(if ... else ...)`.** `ResultWordsTest` only finds literal codes.
- **Using `android.util.Base64` in code the JVM tests reach.**
- **Using kotpass's `removeGroup`.** It replaces `deletedObjects`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| KDBX 4 encrypt, decrypt, HMAC blocks, inner stream, XML | Our own engine | kotpass 0.13.0 | Verified against FSB both ways. The owner's fallback is not needed. |
| Argon2, AES-KDF, ChaCha20 | Crypto primitives | kotpass's providers and `javax.crypto` | Standard |
| Key storage | A key on disk | AndroidKeyStore AES/GCM + CryptoObject (existing) | D-02 |
| Card rules (Luhn, brands, aliases, expiry, guard) | New rules | A line-by-line port of `vault-model.js` | Parity, with FSB as the oracle |
| Field kinds on screen | New heuristics from scratch | Extend `LiveTree.vaultField` and its `cardLabel`/`loginLabel` regexes (`LiveTree.kt:417-418`) | Same checks: window, package, editable, SET_TEXT, not data-sensitive, not OTP |

The one thing to hand-roll is the header pre-check (Q5). It is about 150 lines, and kotpass has no hook for it.

## Runtime State Inventory

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Legacy per-entry ciphertexts in prefs `fsb-phone-vault` on any phone that ran an earlier build. Each key is a dashed UUID; each value is a record `{app, kind, masked, iv, data}`, where `data` is AES-GCM of `{username, value}` with AAD `id\napp\nKind\nmasked` (`PhoneVault.kt:30, 58-72`). The owner's test phone may hold some; that was not checked, by rule. | Migration code (D-07) plus the in-app "Move N entries" row. Old keys are deleted only after a successful write. |
| Live service config | None. No server-side vault state; the server only passes messages. Verified by reading `tools/vault.ts` and `phone/adapt.ts`. | None |
| OS-registered state | Keystore alias `fsb.phone.vault.aes` (`PhoneVault.kt:129`). It is reused unchanged for the wrap. | None. Keep the alias and spec (D-02). |
| Secrets/env vars | None. No env var or SOPS key names the vault. | None |
| Build artifacts | None renamed. A new dependency only. Running Gradle creates `android/**/build`, which `android/.gitignore` ignores. | None |

## Common Pitfalls

### Pitfall 1: The key array is scrambled by kotpass
**What goes wrong:** after `Credentials.from(key)`, the caller's `key` holds different bytes, so a second open in the same operation fails with a MAC error.
**How to avoid:** `Credentials.from(key.copyOf())`. Zero both in `finally`.
**Warning signs:** the first open works and the second throws.

### Pitfall 2: The KDF runs before the cipher is checked
**What goes wrong:** a Twofish or hostile-parameter file costs a full KDF, or overflows `toInt()`.
**How to avoid:** run `KdbxHeaderCheck.check(bytes)` before every `decode`. Test it with crafted headers. Assert that the refusal comes back quickly and that `decode` was never called; inject a decoder to check this.

### Pitfall 3: `create()` defaults are not FSB's own-file format
**What goes wrong:** `Ver4x.create` writes 4.1 with Argon2 at 32 MiB and 8 iterations. Each open would then pay for Argon2, and FSB's `checkInternalHeader` would refuse the file as its own file.
**How to avoid:** apply the `header.copy(...)` override from Q1. Assert it in a test with `KdbxHeaderCheck`: version 4.0, AES, AES-KDF with rounds 1.

### Pitfall 4: The `fields` key is dropped silently
**What goes wrong:** the server adds `fields` to zod but not to the PHONE_TOOLS `inputSchema.properties`. Then `phoneToolRequest`'s `z.object` strips it, and the phone never sees it.
**How to avoid:** add a node test that calls `adaptForPhone({type: 'mcp:use-payment-method', payload: {paymentMethodId, ref, fields}})` and asserts `fields` arrives. Add another that `phoneHook(browser, ...)` removes it.

### Pitfall 5: A stringified `fields`
**What goes wrong:** Claude Code sends `"{\"cvv\":\"e14\"}"`, and the call fails as `invalid_arguments`.
**How to avoid:** use `z.preprocess` in `tools/vault.ts`, and test it.

### Pitfall 6: The legacy cap and reserved keys
**What goes wrong:** reserved prefs keys count toward `MAX_ENTRIES`, or are parsed as entries.
**How to avoid:** legacy enumeration filters on the dashed-UUID key regex.

### Pitfall 7: A migrated card has no expiry
**What goes wrong:** a port of FSB's `createCard` (line 1230) requires number and expiry, so migration fails.
**How to avoid:** the migration writer takes number-only cards. It writes the layout marker, `CardNumber` (protected), and `CardType` from `detectBrand`, with no `Expiry`. `cardMetadata` then returns `''` for both expiry fields, just as FSB does for such a card. The add-card form in `VaultActivity` should ask for an expiry and use FSB's rule.

### Pitfall 8: An empty-field refusal after the fingerprint
**What goes wrong:** values are only known after the unwrap, so `vault_field_empty` comes after the user has approved and scanned a finger.
**How to avoid:** (recommended) store a **names-only** `has` set per card in the index (e.g. `["cvv","holder","billing_city"]`). This holds no values, so it fits D-04's "never holds ... billing fields". Refuse before the approval sheet. Still re-check after opening. If the owner reads D-04 strictly, drop the `has` set and accept the refusal after the biometric.

### Pitfall 9: Labels for the new field kinds
**What goes wrong:** with no label check, an agent can point `cvv` at a chat box in the same app.
**How to avoid:**
- Add `VaultField` kinds (`CardExpiry`, `CardCvv`, `CardHolder`, `BillingName`, `BillingLine1`, `BillingLine2`, `BillingCity`, `BillingState`, `BillingPostalCode`, `BillingCountry`) in `LiveTree.kt:13`.
- **CVV** must match a CVV label regex, e.g. `cvv|cvc|csc|security[\s_-]*code|card[\s_-]*code|verification`, and must not be `isPassword`-mismatched on number class rules.
- **Expiry** must match `exp|expiry|expiration|valid[\s_-]*thru|mm[\s/_-]*yy`.
- **Holder and billing** may use looser checks (not a password field, not OTP). Those values are not secrets in FSB's model.

[ASSUMED: exact regexes; tune them against fixtures]

## Code Examples

### Wrap with a constant AAD (D-02)

```kotlin
// VaultKeyWrap.kt (Android only). Keystore key from PhoneVault.key(create) (PhoneVault.kt:96-112), unchanged.
private val WRAP_AAD = "fsb.phone.vault.key\nv1".encodeToByteArray()   // a legacy AAD always begins with a UUID
fun wrapOperation(): Cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key(create = true)) }
fun unwrapOperation(iv: ByteArray): Cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
    init(Cipher.DECRYPT_MODE, key(create = false), GCMParameterSpec(128, iv))
}
// after biometric success:
fun wrap(cipher: Cipher, vaultKey: ByteArray): Pair<ByteArray, ByteArray> { cipher.updateAAD(WRAP_AAD); return cipher.iv to cipher.doFinal(vaultKey) }
fun unwrap(cipher: Cipher, data: ByteArray): ByteArray { cipher.updateAAD(WRAP_AAD); return cipher.doFinal(data) }
```

### Agent visibility and denied groups (port of `site-match.js:345` and `vault-model.js:540`)

```kotlin
fun inDeniedGroup(groupIds: List<String>, denied: Set<String>): Boolean {
    if (denied.isEmpty()) return false
    if (groupIds.size == 1) return groupIds[0] in denied
    for (i in 1 until groupIds.size) if (groupIds[i] in denied) return true
    return false
}
fun isAgentVisible(inRecycleBin: Boolean, customData: Map<String, String>): Boolean =
    !inRecycleBin && !customData.entries.any { it.key == "BrowserHideEntry" && it.value.trim().equals("true", ignoreCase = true) }
// group ids: kotpass uuid.toString().replace("-", "") == FSB hexId (verified)
```

Check `customDataValue` (`site-match.js:303`) for trimming before finalising the comparison.

### Atomic save

```kotlin
val tmp = File(dir, VaultFile.TEMP_NAME)
FileOutputStream(tmp).use { out -> db.encode(out); out.fd.sync() }
if (!tmp.renameTo(File(dir, VaultFile.NAME))) { tmp.delete(); error("rename failed") }
```

### Server: validating `fields` (`parity-tools.ts`)

```ts
const CARD_FIELD_KEYS = ['expiry', 'cvv', 'holder', 'billing_name', 'billing_line1', 'billing_line2',
  'billing_city', 'billing_state', 'billing_postal_code', 'billing_country'] as const;
function validCardFields(payload: Record<string, unknown>): boolean {
  const fields = payload.fields;
  if (fields === undefined) return true;
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return false;
  const entries = Object.entries(fields);
  if (entries.length === 0 || entries.length > CARD_FIELD_KEYS.length) return false;
  const seen = new Set<unknown>([payload.ref]);
  for (const [key, value] of entries) {
    if (!(CARD_FIELD_KEYS as readonly string[]).includes(key)) return false;
    if (typeof value !== 'string' || !ref.test(value) || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| A prefs record per entry, each under its own GCM IV (prompt per entry) | One `.kdbx`, one wrapped vault key, one prompt per operation | This unit | Listing needs no prompt (index). Interoperates with KeePass apps. |
| `maskedUsername` / `maskedCard` list keys | FSB key names (`title`, `username`, `cardBrand`, `last4`, `cardholderName`, `expiryMonth`, `expiryYearLast2`) plus `package` | This unit | `VaultSafetyTest.listMetadataContainsOnlyTheOpaqueIdPackageAndMaskedValue` (test lines 60-66) must be **replaced** with the new exact shape, not loosened. Also update the README line 267 wording and the PHONE_TOOLS descriptions. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Platform keys that require auth are invalidated by a new biometric enrollment by default | Q10.5 | If wrong, the risk is smaller. Handling the exception is harmless either way. |
| A3 | Label regexes for CVV and expiry fields | Pitfall 9 | Too strict refuses real forms (`manual_entry_required`); too loose allows misdirected fills. Tune on fixtures. |
| A4 | `expiry` is typed as `MM/YY` into a single field | Open Q2 | Some apps want `MM/YYYY` or separate month and year fields. |
| A5 | No R8 rules needed while minify is off | Q8 | None today |
| A6 | Android's DocumentBuilder does not resolve external entities | Q10.11 | Matters only for Unit 4 import |
| A7 | A names-only `has` set in the index is acceptable under D-04 | Pitfall 8 | If not, `vault_field_empty` comes after the biometric |

## Open Questions

1. **Extra FSB keys in list outputs.**
   - What we know: FSB also returns `title` for cards and `domain`, `domains`, `hasOneTimeCode` and `group` for logins. D-08's table lists fewer.
   - Recommendation: follow D-08 exactly now. Logins get `id`, `package`, `title`, `username`. Cards get `id`, `package`, `cardBrand`, `last4`, `cardholderName`, `expiryMonth`, `expiryYearLast2`. Add `title` for cards only if the owner wants it; FSB has it, and the guard makes it safe.
2. **Expiry text format for the `expiry` ref.**
   - Recommendation: type `MM/YY`, the common Android checkout mask. Log the choice in the summary as an assumption.
3. **Empty requested field: before or after the biometric.**
   - Recommendation: the names-only `has` set (Pitfall 8). Otherwise refuse after the biometric with nothing written.
4. **Redacting holder, expiry and billing values.**
   - D-08 says "Filled values are redacted in snapshots, as now". FSB redacts only the number, CVV and PIN.
   - Recommendation: redact the number (spaced digits), and the CVV and PIN in standalone mode. Also remember holder and billing values only when they are 6 or more characters, for substring redaction. This keeps "as now" and avoids garbling prices. Flag it for the reviewer.
5. **Cross-platform transfer section** (Android 16 QPR2) in `data_extraction_rules.xml`.
   - Out of scope here. Mention it to the owner, because the vault exclusions do not cover that section today.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| JDK | Gradle, JVM tests | yes | 17.0.15 | none |
| Android SDK platforms | build | yes | android-34, 35, 36, 37.2 | none |
| Gradle wrapper | build | yes, cached | 9.6.0 | none |
| Maven Central | kotpass download | yes | repo1 serves 0.13.0 | none |
| Node | server tests, D-13 check | yes | v25.9.0 (the stack says 24; the tests ran on 25 earlier) | none |
| tsx | `node --import tsx --test` | yes, through the symlinked `node_modules` | n/a | none |
| FSB prep tree (`.context/tmp/prep/fsbvault`, `scripts/read-export.cjs`) | D-12 fixtures, D-13 | yes, at the absolute bilbao path | pin `83b9b3ba` | none |
| A real phone with biometrics | an end-to-end fill check | not to be used (owner's phone off limits) | none | Log it in `android/DEVICE-GAP.md` and continue |

**Missing dependencies with no fallback:** none for building and testing.
**Missing with fallback:** the device check, which gets logged.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | JUnit 4.13.2 (pure JVM, `isReturnDefaultValues = true`); `node:test` with tsx for the server |
| Config file | `android/app/build.gradle.kts` (testOptions); none for node |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.vault.*'` |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` and `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` (from the repo root) |

### Phase Requirements to Test Map

| Req | Behavior | Test Type | Automated Command | File Exists? |
|-----|----------|-----------|-------------------|-------------|
| D-01 | Own file is KDBX 4.0, AES, AES-KDF 1 round, GZip; reopen; temp then rename | unit | `--tests '*VaultFileTest'` | no, Wave 0 |
| D-01 | Same composite key as kdbxweb | unit + D-13 run | `VaultFileTest`, then `node .../read-export.cjs` on a test-written password export; FSB `loadInternal` run once by hand if wanted | no |
| D-02/D-03 | Wrap AAD constant; key zeroed; one operation per unwrap | unit (pure part) + source assertion | `--tests '*VaultKeyWrapTest'` (source text: AAD constant, alias unchanged) | no |
| D-04 | Index holds no secrets | unit | `--tests '*VaultIndexTest'`: build from `keepassxc-password.kdbx`; assert that none of FSB's canary values (`tests/helpers/kdbx-fixtures.js:127-129`) appear in the index JSON | no |
| D-04 | Number-in-title and number-in-holder guard | unit | `VaultModelTest` | no |
| D-05 | Luhn, brands, aliases (KeePassXC, Strongbox, KeePassDX, Bitwarden), expiry forms | unit | `VaultModelTest`, against `KEEPASSXC_PASSWORD_EXPECTED` cards and logins | no |
| D-05 | App read rule (URL, KP2A_URL*, AndroidApp, AndroidApp_n, AndroidApp1; ignores "AndroidApp Signature"); write rule | unit | `VaultModelTest` | no |
| D-05 | Denied subgroups, BrowserHideEntry, Recycle Bin | unit | `VaultModelTest` on `fsb-export.kdbx` (Work/Hidden login; group ids root `40e2c42024f21ee4b250c886148bc25d`, FSB `8010ffbef683371da45c344833607362`, Work `874aab7a61a1fddc469adcec993002b4`) | no |
| D-05 | otp, extra fields, history, binaries and custom data survive open, edit and save | unit | `VaultFileTest` round trip of `keepassxc-password.kdbx` | no |
| D-06 | No-app entries never listed | unit | `VaultIndexTest` | no |
| D-07 | Legacy record to entry mapping (login title, number-only card, brand) | unit | `VaultMigrationTest` | no |
| D-08 | `fields` validation, pass-through, browser strip, stringified input | node | `node --import tsx --test vendor/fsb/mcp/test/phone-adapt.test.ts` | extend the existing file |
| D-08 | New list shape | unit | `VaultSafetyTest` (replace test 60-66) | yes, edit |
| D-08/D-09 | New codes have words; order in `handle()` | unit + node | `ResultWordsTest`, `VaultSafetyTest`, `phone-refusal-words.test.ts` | yes, extend |
| D-10 | Header refusals before any KDF | unit | `--tests '*KdbxHeaderCheckTest'` (crafted bytes plus every fixture accepted) | no |
| D-11 | Backup exclusions | unit | `BackupRulesTest` | yes, extend |
| D-13 | FSB opens a phone-written file | manual, once | `node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault android/app/build/vault-check/phone-export.kdbx '<test password>'` | the test writes the file |

### Sampling Rate
- **Per task commit:** the quick command for the touched package.
- **Per wave merge:** the full suite.
- **Phase gate:** the full suite green, plus the D-13 output logged in the summary.

### Wave 0 Gaps
- [ ] Copy into `android/app/src/test/resources/kdbx/`:
  - `fsb-export.kdbx`;
  - from `kdbxweb/`: `Argon2.kdbx`, `Argon2id.kdbx`, `Argon2ChaCha.kdbx`, `KDBX4.1.kdbx`, `KeyV2.kdbx`, `KeyV2.keyx`, `demo.key` and `LICENSE` (MIT, Antelle);
  - from `keepassxc/`: `keepassxc-password.kdbx`, `keepassxc-keyfile.kdbx` and `keepassxc-keyfile.keyx`;
  - the fixtures `README.md`, which records provenance.

  The keepassxc files are FSB's own, and FSB is MIT ("Copyright (c) 2025-2026 Lakshman Turlapati"). Add FSB's LICENSE beside them, or a NOTICE naming it.
- [ ] `VaultModelTest.kt`, `KdbxHeaderCheckTest.kt`, `VaultFileTest.kt`, `VaultIndexTest.kt`, `VaultMigrationTest.kt` in `src/test/java/com/fullselfbrowsing/phone/vault/`.
- [ ] A test-only helper that writes a password-keyed Argon2d export to `android/app/build/vault-check/` for D-13.

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (local user) | BiometricPrompt `BIOMETRIC_STRONG` with CryptoObject, timeout 0 (existing) |
| V3 Session Management | no | n/a |
| V4 Access Control | yes | Agent switches, denied groups, BrowserHideEntry, Recycle Bin, own-app-only fill, NoGoList, approval sheet for cards |
| V5 Input Validation | yes | `fields` validated on the server (`parity-tools.ts`) and on the phone (`VaultFillInput.parse`); KDBX header limits before the KDF |
| V6 Cryptography | yes | kotpass (AES-256-CBC, HMAC-SHA256 blocks, AES-KDF); Keystore AES-GCM-256 wrap with constant AAD; `SecureRandom` key. Never hand-roll. |
| V7 Error and Logging | yes | Never log values, key bytes or entry fields. Refusal codes only. |
| V8 Data Protection | yes | Backup exclusions for the file and the temp file; FLAG_SECURE on `VaultActivity`; redaction in snapshots; no secrets in the index |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Agent points a card ref at a chat field to read the value back | Information disclosure | Per-kind label checks in `LiveTree.vaultField`; redaction; approval sheet and biometric |
| Hostile KDBX header (huge KDF, Twofish) | Denial of service | `KdbxHeaderCheck` before `decode`; phone memory gate |
| Stale index leads to a wrong fill | Tampering | Re-check against the opened file; file digest in the index |
| Torn write corrupts the vault | Tampering / availability | Temp file, fsync, rename; commit order in Q10.9 |
| Biometric enrollment invalidates the key | Availability | Dedicated refusal; never delete the file; recovery through Unit 4 export |
| Secret on the bridge | Information disclosure | Only metadata and `filled: true`; `unfilled` holds field *names* only |
| Substring redaction of a short CVV garbles a snapshot | Information disclosure (side channel) | Standalone-only redaction for short values (FSB rule) |

## Sources

### Primary (HIGH confidence)
- FSB at `83b9b3ba`, read with `git -C /Users/lakshmanturlapati/conductor/repos/fsb show 83b9b3bae:<path>` and the prep copy:
  - `extension/vault/kdbx-engine.js`, `vault-model.js`, `site-match.js`, `vault-service.js`, `vault-fill.js`, `secret-registry.js`;
  - `extension/content/actions.js:7275`;
  - `mcp/src/tools/vault.ts`;
  - `extension/lib/kdbxweb.min.js` (`readSignature`, `readVersion`).
- kotpass 0.13.0 sources (prep copy) and the Maven Central POM and metadata.
- Probe runs in this session: `/tmp/fsb-4ct-research/probe` (kotpass on JDK 17) and `/tmp/fsb-4ct-research/fsbcheck.cjs` (FSB engine). Both passed.
- Worktree code: `PhoneVault.kt`, `VaultController.kt`, `VaultBiometric.kt`, `VaultActivity.kt`, `LiveTree.kt`, `TypedSecrets.kt`, `ResultWords.kt`, `BridgeClient.kt`, the backup XMLs, the tests, `parity-tools.ts`, `adapt.ts`, `tools/vault.ts`, `errors.ts`, `schema-bridge.ts`, `triggers.ts`.
- [developer.android.com/identity/data/autobackup](https://developer.android.com/identity/data/autobackup): `path` semantics and cross-platform transfer.

### Secondary (MEDIUM confidence)
- KeePassDX `AppOriginEntryField.kt` and `EntryInfo.kt` (master, raw GitHub).
- Keepass2Android `Utils/Util.cs` `SetNextFreeUrlField` (master, raw GitHub).

### Tertiary (LOW confidence)
- slopcheck's Maven verdicts. They are recorded but contradicted by the repository.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Resolved and run.
- Format parity: HIGH. Checked both directions with FSB's own engine.
- Architecture: HIGH for the controller and server seams, which were read line by line. MEDIUM for the threading and commit-order recommendations, which are reasoned rather than run on a device.
- Pitfalls: HIGH for kotpass behaviours (key scramble, KDF order, create defaults). MEDIUM for label regexes and Keystore invalidation.

**Research date:** 2026-12-16
**Valid until:** 2027-01-15 (kotpass has had no release since 2025-09; the FSB pin is fixed)

## Recommended task split

1. **Format core (pure JVM).**
   - Add `implementation("app.keemobile:kotpass:0.13.0")` behind a human-verify checkpoint.
   - Write `VaultModel.kt` (the full port), `KdbxHeaderCheck.kt`, `VaultFile.kt` (create, open, save with temp and rename; FSB own-file header) and `VaultIndex.kt` (index, switches, denied set, digest; no secrets).
   - Copy the D-12 fixtures and licences.
   - Add the JUnit tests: `VaultModelTest`, `KdbxHeaderCheckTest`, `VaultFileTest`, `VaultIndexTest`. The tests write the D-13 password export, and the executor runs `read-export.cjs` once.
   - Update the CLAUDE.md stack table and `.planning/research/STACK.md` with kotpass. Note the unrelocated commons-lang3 and redundent classes.
2. **Phone wiring and migration.**
   - Add `VaultKeyWrap.kt` (constant AAD, existing alias and spec) and `VaultStore.kt` (one process-wide executor and lock; one prompt per operation; commit order; orphan rules; key-invalidated refusal).
   - Rewire `VaultController` (index listing; switch checks after `blocked()`; unwrap, then executor open, then re-check, then fill).
   - Add `VaultMigration.kt` and the `VaultActivity` changes: the "Move N entries" row, plus add login, add card with expiry, list and remove (each remove takes one prompt).
   - Change the backup XMLs and `BackupRulesTest`. Add the new refusal codes to `ResultWords` (`vault_logins_disabled`, `vault_cards_disabled`, `vault_unreadable`).
   - Replace and extend `VaultSafetyTest`. Add the `DEVICE-GAP.md` entry for a real-phone fill.
3. **Card fields end to end.**
   - Server: the `fields` zod argument with string parsing in `tools/vault.ts`; the declared property and `validCardFields` in `parity-tools.ts`; `'fields'` in `PHONE_ONLY_VAULT_KEYS`; updated tool descriptions; node tests in `phone-adapt.test.ts`.
   - Phone: `VaultFillInput` `fields` parsing; new `VaultField` kinds with label checks in `LiveTree`; filling every given ref from the one opened entry; the `vault_field_empty` refusal with `unfilled`, before any write; standalone redaction of short values in `TypedSecrets`; words for the new code.
