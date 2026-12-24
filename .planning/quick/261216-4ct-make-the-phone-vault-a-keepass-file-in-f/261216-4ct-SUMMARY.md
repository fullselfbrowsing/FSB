---
quick_id: 261216-4ct
status: complete
verification: human_needed
date: 2026-12-16
---

# Quick task 261216-4ct: the phone vault as a KeePass file

The phone vault is now `filesDir/fsb-phone-vault.kdbx` (Unit 3 of the owner's plan of 2026-12-16).

## The file

- It is KDBX 4.0, AES-256 and AES-KDF at 1 round. It is keyed by a random 32-byte vault key used as a raw key file, the way FSB keys its own file.
- The vault key is wrapped by the existing biometric Keystore key `fsb.phone.vault.aes`, so every fill, add, remove or move takes one fingerprint.
- Every save is reopened under the key before it replaces the old file.
- A plaintext index, holding only the fields agents may see, answers listings without a prompt.

## The model

- FSB's vault model is ported: logins with `androidapp://` apps, cards in KeePassXC's layout with Strongbox, KeePassDX and Bitwarden aliases, groups, `BrowserHideEntry`, and "Groups agents can use".
- kotpass 0.13.0 does the KDBX work. FSB's own engine opened files the phone wrote, both a password export and the own file.

## Agents

- `list_credentials` and `list_payment_methods` now return FSB's key names.
- `use_payment_method` takes an optional `fields` map for expiry, CVV, holder and billing.
- Two stored switches gate logins and cards for agents.

## Old entries

The old per-entry ciphertexts move into the file from the settings screen. The move takes one fingerprint per old entry, plus one for the write.

## For the owner

- **Recovering after a new fingerprint enrollment.** A new enrollment makes Android lock the Keystore key, so the vault file cannot be opened on this phone. The settings screen then offers "Start a new vault", behind a confirm dialog, in place of restoring from a `.kdbx` export, which arrives with Unit 4. The review fix WR-04 changed CONTEXT's wording here. Accept or reject it.
- **Assumption: the expiry is typed as MM/YY** into a single expiry field.
- **Redaction.** A CVV is hidden only where it stands alone, so prices stay intact. Holder and billing values are hidden only when they are 6 or more characters.
- **Not covered: Android 16's cross-platform transfer section.** The backup rules file has no such section, so the vault exclusions do not cover it. It is out of scope here.
- **Device checks pending.** They are listed in `android/DEVICE-GAP.md` and in `261216-4ct-VERIFICATION.md`. Nothing was installed on the phone.

## Task 1

Format core: kotpass, the FSB model port, the header check, the file, the index, fixtures and backup rules.

### Commits

| Commit | Message |
|---|---|
| `b8286ed` | build(quick-261216-4ct): add kotpass for the phone vault |
| `ba44efd` | feat(quick-261216-4ct): port FSB's vault model, header check and own file format |
| `90a937d` | feat(quick-261216-4ct): keep a plaintext index of the vault file out of backup |

None of them has a Co-Authored-By or any other trailer. None of them deletes a file. No added line holds the forbidden foreground-service word.

### Files

Created:
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheck.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultModelTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/KdbxHeaderCheckTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultFileTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultIndexTest.kt`
- `android/app/src/test/resources/kdbx/README.md`: the upstream fixtures README copied whole, plus a section on `fsb-export.kdbx`, every password, and the licences.
- `android/app/src/test/resources/kdbx/FSB-LICENSE`: copied from `vendor/fsb/mcp/LICENSE`.
- `android/app/src/test/resources/kdbx/fsb-export.kdbx`
- `android/app/src/test/resources/kdbx/kdbxweb/`: `Argon2.kdbx`, `Argon2id.kdbx`, `Argon2ChaCha.kdbx`, `KDBX4.1.kdbx`, `KeyV2.kdbx`, `KeyV2.keyx`, `demo.key`, `LICENSE`.
- `android/app/src/test/resources/kdbx/keepassxc/`: `keepassxc-password.kdbx`, `keepassxc-keyfile.kdbx`, `keepassxc-keyfile.keyx`.

`cmp` confirmed every fixture and the licence against its source byte for byte.

Modified:
- `android/app/build.gradle.kts`: one line, `implementation("app.keemobile:kotpass:0.13.0")`. The test heap did not need raising.
- `android/app/src/main/res/xml/data_extraction_rules.xml`: the file and the temp file excluded in both sections, and the comment updated.
- `android/app/src/main/res/xml/backup_rules.xml`: the same two exclusions.
- `android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt`: `"file" to VaultFile.NAME` and `"file" to VaultFile.TEMP_NAME`.
- `CLAUDE.md`: three added lines (the table row, the Installation line and the Version Compatibility row). Committed in `b8286ed`.
- `.planning/research/STACK.md`: the same three lines. **Left uncommitted** in the working tree, because the run's instructions say not to commit planning docs. The orchestrator should commit it.

Not touched: `PhoneVault.kt` (its `packageName` regex is still there), `OverlayBadge.kt`, `IndicatorTest.kt`, `ConsentActivity.kt`.

### Supply-chain check (T-4ct-SC)

- Maven Central `app/keemobile/kotpass/0.13.0/kotpass-0.13.0.jar.sha256`: `3a010e5d24933ca01c130def73ac57b24ce77eef3d9d89caf1c497a6407f24ac`.
- `shasum -a 256` of the jar in Gradle's module cache (`~/.gradle/caches/modules-2/files-2.1/app.keemobile/kotpass/0.13.0/99cb6c2f.../kotpass-0.13.0.jar`): `3a010e5d24933ca01c130def73ac57b24ce77eef3d9d89caf1c497a6407f24ac`. **The two match.**
- The POM's `scm` is `scm:git:git://github.com/keemobile/kotpass.git`, with url `https://github.com/keemobile/kotpass`. Its licence is MIT.
- The dependency report shows `com.squareup.okio:okio:3.15.0 -> 3.18.1` and `org.jetbrains.kotlin:kotlin-stdlib:2.1.21 -> 2.2.21`.

### Tests

- Full run, `./gradlew :app:testDebugUnitTest :app:assembleDebug`: **BUILD SUCCESSFUL**. It ran 56 suites and 479 tests, with 0 failures, 0 errors and 1 skip. The skip is the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`. The forbidden scan was clean (12 needles).
- New suites:

  | Suite | Tests |
  |---|---|
  | `VaultModelTest` | 23 |
  | `KdbxHeaderCheckTest` | 7 |
  | `VaultFileTest` | 7 |
  | `VaultIndexTest` | 8 |

- Existing suites that still pass: `BackupRulesTest` (3) and `VaultSafetyTest` (4).

### D-13 output (verbatim)

The command was run once, exactly as Task 1 gives it:
`node .../prep/scripts/read-export.cjs .../prep/fsbvault /private/tmp/fsb-261216-4ct/android/app/build/vault-check/phone-export.kdbx 'phone fixture passphrase' 2>&1 | tee .../vault-check/read-export.out`

```
4.0 argon2d aes
{"kind":"login","agentVisible":true,"group":"FSB"}
{"kind":"card","agentVisible":true,"group":"FSB"}
{"kind":"login","agentVisible":false,"group":"Work"}
```

FSB's engine (`openFile`) opened the export, and FSB's model listed three entries:
- the visible login;
- the card;
- the hidden login, in `Work`, with `agentVisible` false.

The saved output is `android/app/build/vault-check/read-export.out`. The exact bytes FSB read are kept as `android/app/build/vault-check/phone-export.d13.kdbx` (SHA-256 `b29942e0d3cfb10329e11e071ece77086d5c64c4413f78fa48a1d54816c70735`). That copy exists because every later test run rewrites `phone-export.kdbx` with new random keys.

### Deviations

1. **[Rule 1, bug in the plan] The key copy is not zeroed after a successful create or open.** Step 5 and Pitfall 1 say to zero the copy in `finally`. For a 32-byte key, kotpass's `Credentials.from` keeps the very array it is handed, as the `EncryptedValue`'s masked storage: `parseKeyfile` returns it as is, and `fromBinary` XORs it in place and keeps the reference. Zeroing that copy after a successful open would quietly corrupt the database's credentials. The next save would then write a file the vault key cannot open, which is data loss.
   - Now: `VaultFile.create` and `VaultFile.open` hand kotpass `key.copyOf()` and zero that copy only when no database comes back. On success, the copy belongs to the database's credentials until the database is dropped.
   - The caller's array is never touched.
   - `VaultFileTest.theCallersKeyIsUnchangedAndAnOpenedVaultStillSavesUnderIt` covers both points: the caller's array is unchanged, and an opened vault saves and reopens under the same key.
   - Task 2 must still zero its own unwrapped key array after the operation, and drop the database.
2. **The plan's verify greps for a `title` key that read-export.cjs never prints.** FSB's `viewOf` (vault-model.js 469-486) builds no `title` property, so `JSON.stringify` leaves the key out. The two greps of the form `'"kind":"login","title":"[^"]*","agentVisible":...'` therefore cannot match any file. Every other verify step passed:
   - both Gradle runs, the export file, the non-empty output and the card line;
   - no `android.` import in `VaultModel.kt`;
   - one `packageName = Regex` in `PhoneVault.kt`;
   - `cmp` of `fsb-export.kdbx`.

   The equivalent greps `'"kind":"login","agentVisible":true'` and `'"kind":"login","agentVisible":false'` both pass. The script is outside the repo and was not changed.
3. **checkInternalHeader's reason is `unexpected_header`.** FSB's `checkInternalHeader` throws a plain `Error('unexpected header ...')`, which `loadInternal` reports as storage `corrupt`. The phone gives it its own reason, so an own-file refusal can be told apart from damage. It is a local reason, not a bridge code, and has no words.
4. **Interface additions, all additive, with the planned semantics unchanged:**
   - `createLogin` and `createCard` take an optional last `group: UUID? = null`. The D-13 helper needs it to place the hidden login in `Work`; FSB's `createWith(db, group, write)` takes the same.
   - `VaultModel` adds `viewsOf`, which `VaultFile.views` delegates to, and the public helpers listed below.
   - `VaultFile` adds `KEY_BYTES`, `encode` and `kotpassDecode`, plus a `random` parameter on `create`, `encode` and `save`.
   - `KdbxHeaderCheck` adds a public `inspect`, `Limits`, `KdfInfo` and `HeaderInfo`.
   - `VaultIndex` adds `EMPTY`. `CardField` adds `ofWire`.
5. **Small choices the plan left open:**
   - A card's index `username` is `""`. FSB's card metadata has no user name, so none is kept in plaintext.
   - A blank `app` in `LoginInput` or `CardInput` changes nothing. An invalid one throws `VaultInvalid("app")`.
   - `writeLogin` writes the app first, in the place of FSB's url branch, so the title fallback sees the package.
6. **kotpass gotcha for Tasks 2 and 3.** kotpass's `modifyEntry` and `modifyEntries` replace the edited entry's `times` with the old entry's times, with only the access and modification stamps updated. Applying `writeCard` through `modifyEntry` would therefore lose `times.expires` and `expiryTime`. The `Expiry` field survives, so FSB still reads the expiry. `createCard` avoids this by inserting the written entry through `modifyGroup`. `modifyEntry` also moves the entry to the end of its group.

### Assumption recorded (binding Q2)

`cardValue(view, CardField.Expiry)` gives `MM/YY` for a single `expiry` ref. The index stores the expiry as `MM/YYYY`, and `metadata` derives FSB's `expiryMonth` and `expiryYearLast2` from it.

### Public interfaces created (the names Tasks 2 and 3 grep for)

Package `com.fullselfbrowsing.phone.vault`. Everything is `internal`.

`VaultModel.kt` (no `android.*` imports):
```kotlin
internal data class EntryView(val id: String, val fields: Map<String, String>, val customData: Map<String, String>,
    val expiresAt: java.time.Instant?, val group: String, val groupId: String, val groupIds: List<String>,
    val inRecycleBin: Boolean)                                   // toString names fields, never values
internal enum class CardField(val wire: String) { Expiry("expiry"), Cvv("cvv"), Holder("holder"),
    BillingName("billing_name"), BillingLine1("billing_line1"), BillingLine2("billing_line2"),
    BillingCity("billing_city"), BillingState("billing_state"), BillingPostalCode("billing_postal_code"),
    BillingCountry("billing_country"); companion object { fun ofWire(wire: String): CardField? } }
internal data class LoginInput(val title: String? = null, val username: String? = null, val password: String? = null,
    val notes: String? = null, val app: String? = null, val legacyKey: String? = null)
internal data class CardInput(val nickname: String? = null, val cardholderName: String? = null,
    val cardNumber: String? = null, val expiryMonth: String? = null, val expiryYear: String? = null,
    val cvv: String? = null, val pin: String? = null, val billingName: String? = null,
    val addressLine1: String? = null, val addressLine2: String? = null, val city: String? = null,
    val stateRegion: String? = null, val postalCode: String? = null, val country: String? = null,
    val app: String? = null, val legacyKey: String? = null)
internal data class Created(val db: KeePassDatabase, val id: String)          // id = dashed UUID
internal class VaultInvalid(val field: String) : IllegalArgumentException(field)
internal data class Expiry(val month: Int, val year: Int)
internal data class LoginMetadata(val id: String, val title: String, val username: String, val group: String)
internal data class CardMetadata(val id: String, val title: String, val cardBrand: String, val last4: String,
    val cardholderName: String, val expiryMonth: String, val expiryYearLast2: String)
internal object VaultModel {
    object Fields { TITLE, USERNAME, PASSWORD, URL, NOTES, OTP }
    object CardFields { NUMBER, HOLDER, EXPIRY, CVV, PIN, TYPE, BILLING_NAME, BILLING_LINE1, BILLING_LINE2,
        BILLING_CITY, BILLING_STATE, BILLING_POSTAL_CODE, BILLING_COUNTRY }
    object CardAliases { NUMBER, KEEPASSDX_NUMBER, KEEPASSDX_HOLDER, HOLDER, EXPIRY, EXPIRY_MONTH, EXPIRY_YEAR,
        CVV, PIN, BRAND, BILLING_NAME, BILLING_LINE1, BILLING_LINE2, BILLING_CITY, BILLING_STATE,
        BILLING_POSTAL_CODE, BILLING_COUNTRY }
    object CustomData { LAYOUT, MATCH, LEGACY_KEY, SAVE_GROUP, FIELDS }
    val RESERVED_EXACT: List<String>; val RESERVED_PREFIXES: List<String>
    const val CARD_LAYOUT = "CreditCard"; const val SAVE_GROUP_NAME = "FSB"; const val HIDE_ENTRY_KEY = "BrowserHideEntry"
    const val EXTRA_URL_PREFIX = "KP2A_URL"; const val ANDROID_APP_SCHEME = "androidapp://"
    val BRAND_LABELS: Map<String, String>
    const val MAX_TITLE_LENGTH = 200; const val MAX_USERNAME_LENGTH = 320; const val MAX_NAME_LENGTH = 200
    val PACKAGE: Regex                                           // copied from PhoneVault.kt:132
    fun jsTrim(text: String): String
    fun fieldText(fields: Map<String, String>, name: String): String
    fun firstText(fields: Map<String, String>, names: List<String>): String
    fun customDataValue(customData: Map<String, String>, key: String): String
    fun clip(text: String, max: Int): String
    fun textOf(fields: EntryFields): Map<String, String>
    fun cardDigits(text: String): String
    fun luhnValid(digits: String): Boolean
    fun isCardNumber(text: String): Boolean
    fun detectBrand(text: String): String                        // "visa" ... or "unknown"
    fun brandFromLabel(text: String): String
    fun cardNumberOf(fields: Map<String, String>, marked: Boolean): String
    fun isCardLayout(customData: Map<String, String>): Boolean
    fun parseExpiry(text: String): Expiry?
    fun pad2(number: Int): String
    fun endOfMonth(month: Int, year: Int): java.time.Instant
    fun expiryOf(fields: Map<String, String>, expiresAt: java.time.Instant?): Expiry?
    fun expiryOf(view: EntryView): Expiry?
    fun expiryText(expiry: Expiry): String                       // MM/YYYY
    fun siteUrls(fields: Map<String, String>): List<String>
    fun appsOf(fields: Map<String, String>): List<String>        // validated packages; may be empty
    fun withApp(fields: EntryFields, app: String): EntryFields   // the write rule; VaultInvalid("app")
    fun classify(fields: Map<String, String>, customData: Map<String, String>): VaultKind?   // null = "other"
    fun isHiddenFromAgents(customData: Map<String, String>): Boolean
    fun isAgentVisible(view: EntryView): Boolean
    fun inDeniedGroup(groupIds: List<String>, denied: Set<String>): Boolean
    fun hexId(uuid: java.util.UUID): String                      // 32 lowercase hex
    fun viewsOf(db: KeePassDatabase): List<EntryView>
    fun loginMetadata(view: EntryView): LoginMetadata
    fun brandOf(fields: Map<String, String>, number: String): String
    fun defaultCardTitle(brand: String, last4: String): String
    fun holdsCardNumber(text: String, number: String): Boolean
    fun cardMetadata(view: EntryView): CardMetadata
    fun cardNumber(view: EntryView): String                      // cardNumberOf(view.fields, marked = true)
    fun cardValue(view: EntryView, field: CardField): String     // "" when absent; expiry MM/YY
    fun writeLogin(entry: Entry, input: LoginInput): Entry
    fun writeCard(entry: Entry, input: CardInput, legacy: Boolean = false): Entry
    fun findSaveGroup(db: KeePassDatabase): Group?
    fun saveGroup(db: KeePassDatabase): Pair<KeePassDatabase, java.util.UUID>
    fun createLogin(db: KeePassDatabase, input: LoginInput, group: java.util.UUID? = null): Created
    fun createCard(db: KeePassDatabase, input: CardInput, legacy: Boolean = false, group: java.util.UUID? = null): Created
}
```

`VaultInvalid` field names: `cardNumber`, `expiry`, `cvv`, `pin`, `app` and `group`.

`KdbxHeaderCheck.kt`:
```kotlin
internal data class KdfInfo(val name: String, val rounds: Long? = null, val memoryBytes: Long? = null,
    val iterations: Long? = null, val parallelism: Long? = null, val argon2Version: Long? = null,
    val hasSecretKey: Boolean = false)
internal data class HeaderInfo(val versionMajor: Int, val versionMinor: Int, val cipher: String, val kdf: KdfInfo) {
    val version: String }
internal object KdbxHeaderCheck {
    sealed interface Verdict { data class Ok(val info: HeaderInfo) : Verdict; data class Refused(val reason: String) : Verdict }
    object Limits { MAX_FILE_BYTES, MAX_KEY_FILE_BYTES, MAX_ARGON2_MEMORY_BYTES, MAX_ARGON2_ITERATIONS,
        MAX_ARGON2_PARALLELISM, MAX_AES_ROUNDS }
    const val INTERNAL_MAX_AES_ROUNDS = 1000L; const val ARGON2_VERSION = 0x13L
    fun check(bytes: ByteArray, own: Boolean, maxArgon2Bytes: Long = Runtime.getRuntime().maxMemory() / 2): Verdict
    fun inspect(bytes: ByteArray): HeaderInfo                    // throws internally; use check()
}
```

The reasons are `too_large`, `not_kdbx`, `version`, `corrupt`, `cipher`, `kdf`, `kdf_limits`, `kdf_lanes` and `argon2_version`, plus `unexpected_header` in own mode. None is a bridge code.

`VaultFile.kt`:
```kotlin
internal class VaultUnreadable(val reason: String) : Exception(reason)   // header reason, bad_key or corrupt
internal object VaultFile {
    const val NAME = "fsb-phone-vault.kdbx"
    const val TEMP_NAME = "fsb-phone-vault.kdbx.tmp"
    const val KEY_BYTES = 32
    fun create(key: ByteArray, random: SecureRandom = SecureRandom()): KeePassDatabase
    fun open(bytes: ByteArray, key: ByteArray): KeePassDatabase          // own-file mode
    fun decode(bytes: ByteArray, credentials: Credentials, own: Boolean,
        decoder: (ByteArray, Credentials) -> KeePassDatabase = ::kotpassDecode): KeePassDatabase
    fun kotpassDecode(bytes: ByteArray, credentials: Credentials): KeePassDatabase
    fun encode(db: KeePassDatabase, random: SecureRandom = SecureRandom()): ByteArray
    fun save(db: KeePassDatabase, dir: File, random: SecureRandom = SecureRandom()): String   // SHA-256 hex
    fun digest(bytes: ByteArray): String
    fun views(db: KeePassDatabase): List<EntryView>
}
```

`VaultIndex.kt` (`org.json` only):
```kotlin
internal data class IndexEntry(val id: String, val apps: List<String>, val kind: VaultKind, val title: String,
    val username: String, val group: String, val groupId: String, val groupIds: List<String>, val hidden: Boolean,
    val cardBrand: String = "", val last4: String = "", val holder: String = "", val expiry: String = "",
    val has: Set<String> = emptySet()) {
    fun metadata(app: String): Map<String, String>   // login: id, package, title, username, group
}                                                    // card: id, package, title, cardBrand, last4, cardholderName, expiryMonth, expiryYearLast2
internal data class VaultIndex(val digest: String, val entries: List<IndexEntry>) {
    fun agentEntries(app: String, kind: VaultKind, denied: Set<String>): List<IndexEntry>
    fun toJson(): String
    companion object {
        const val KEY = "vault.key"; const val INDEX = "vault.index"; const val DENIED = "vault.denied"
        const val AGENT_LOGINS = "vault.agent.logins"; const val AGENT_CARDS = "vault.agent.cards"
        val EMPTY: VaultIndex
        fun build(views: List<EntryView>, digest: String): VaultIndex
        fun fromJson(text: String?): VaultIndex      // EMPTY on null, bad JSON, another version or a bad entry
    }
}
```

## Task 2

One fingerprint per operation: the key wrap, the operation sequence, the store, the controller, the switches, the migration and the settings screen.

### Commits

| Commit | Message |
|---|---|
| `5c7f1ea` | feat(quick-261216-4ct): unlock the vault file with one fingerprint per operation |
| `308b9d4` | feat(quick-261216-4ct): move saved entries into the new vault from settings |
| `5d28801` | docs(quick-261216-4ct): describe the vault file in the readme and log its device checks |

None has a Co-Authored-By or any other trailer. None deletes a file. Each one left the full Gradle run green: `5c7f1ea` was built and tested with a settings screen that had no move row yet, and `308b9d4` added the row.

### Files

Created:
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultKeyWrap.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFillCheck.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultMigration.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultMigrationTest.kt`

Modified:
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/PhoneVault.kt`: shrunk to the legacy reader. `newEntry`, `encryptOperation`, `store`, `MAX_ENTRIES`, `key()` and the `packageName` and `cardNumber` regexes are gone; `VaultEntry.metadata()` is gone.
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt`: five entries, `vault_logins_disabled`, `vault_cards_disabled`, `vault_unreadable`, `vault_key_invalidated` and `vault_field_empty`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt`
- `README.md` (line 267) and `android/DEVICE-GAP.md` (a new last entry).

Not touched: `OverlayBadge.kt`, `IndicatorTest.kt`, `ConsentActivity.kt`, `schema-bridge.ts`, and `.planning/research/STACK.md` (its Task 1 lines are still uncommitted).

### Tests

- Full run, `./gradlew :app:testDebugUnitTest :app:assembleDebug`: **BUILD SUCCESSFUL**. It ran 58 suites and 520 tests, with 0 failures, 0 errors and 1 skip (the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`). The forbidden scan was clean (12 needles).
- The plan's whole Task 2 verify command passed, its three greps included.
- `node --import tsx --test vendor/fsb/mcp/test/phone-refusal-words.test.ts`: 5 pass, 0 fail. It reads the five new entries.
- Suites:

  | Suite | Tests |
  |---|---|
  | `VaultSequenceTest` (new) | 25 |
  | `VaultMigrationTest` (new) | 8 |
  | `VaultSafetyTest` (was 4) | 12 |
  | `ResultWordsTest` | 12 |
  | `ScreenCaptureTest` | 5 |

- The `<verification>` gates 3 to 8 hold on `13a2eaf..HEAD`: no forbidden word, no file owned by another chat, no trailer, no emoji, every subject in the `type(quick-261216-4ct): ` form, and `schema-bridge.ts` unchanged.
- Nothing was installed on or run against a phone, and `adb` was not used.

### Deviations

1. **[Rule 2] Two pure helpers in `VaultStore.kt`: `VaultOps` and `VaultEntryRules`.**
   - `VaultOps` holds the settings screen's operations (`addLogin`, `addCard`, `delete`). Then the screen never calls kotpass's `removeEntry` itself, and `VaultSequenceTest` runs the real remove.
   - `delete` changes nothing for an id the file does not hold, because kotpass's `removeEntry` would still record a deleted object.
   - `VaultEntryRules` holds the add-entry checks. It runs FSB's own writer on a blank entry, so the screen refuses a bad card number, expiry or security code before the prompt, by the same rule `createCard` applies.
   - The earlier vault refused control characters in the password only. These rules refuse them in the username and the title too.
2. **[Rule 2] The stale-index rule covers a missing file.** The plan calls the index stale only when the file exists and its digest differs. With no file, an index that is not `VaultIndex.EMPTY` is stale as well, and a run rebuilds it as empty. Otherwise an index would keep listing entries after its file was gone.
3. **Outcomes the plan left open:**
   - An exception from `wrap` gives `Failed(OpError)`, with nothing written.
   - An exception from `readFile` gives `Failed(Unreadable)`. The Android port refuses a file over FSB's 25 MiB limit before it reads it.
   - `commitIndex` returning false after a changed file is written gives `Failed(OpError)`. The file is then newer than the index, and the next run rebuilds the index from the digest.
   - On a read-only run, a failed rebuild of a stale index does not fail the run, but it does stop any legacy removal.
   - An exception from `removeLegacy` leaves the run `Done`. The old keys stay, and a later move deletes them.
4. **[Rule 2] `PhoneVault.remove(id)` refuses any key that is not a dashed UUID.** A bug can then never delete `vault.key`, `vault.index` or a switch.
5. **The move skips a legacy entry it cannot decrypt.** A cancel, a closed screen, or an invalidated Keystore key still stops the whole move, and deletes nothing. An entry that is gone, or whose ciphertext does not decrypt, is skipped instead. Its key stays, and the row still counts it. The other entries move.
6. **Values never print.** `LegacyRecord` is a data class whose `toString` leaves out the username and the value. `FillValues.toString` is `"FillValues"`.
7. **Placement.**
   - `KeyStep` is a top-level type in `VaultStore.kt`. `KeyChoice` is nested, as `VaultSequence.KeyChoice`.
   - `VaultPorts`, `OpResult`, `VaultFailure` and `Outcome` are top-level in `VaultSequence.kt`.
   - `fillCheck` is a top-level function in `VaultFillCheck.kt`.
8. **The denied set is stored as a JSON array string under `vault.denied`.** Entries that are not 32 lowercase hex digits are ignored, and at most 10000 are kept. Unit 4 writes it.
9. **What the controller keeps.** An exception in `authenticate` other than `KeyPermanentlyInvalidatedException` still answers `vault_not_unlocked`, as before.
10. **The fill's values.** The username and password are read raw, as FSB's `loginSecrets` reads them, not trimmed. A card's number is `VaultModel.cardNumber(view)`.

### Facts Task 3 must keep

- `VaultSafetyTest.theEmptyFieldRefusalAlwaysCarriesItsFieldNames` holds three things about `VaultController.kt`:
  - it has exactly one `"vault_field_empty"` literal, `finish(fill, "vault_field_empty", check.unfilled)`;
  - `failure` adds `"unfilled" to unfilled`;
  - the file never says `write = true`.

  A pre-fingerprint `vault_field_empty` refusal in `handle()` changes that count. Update the assertion with it.
- `VaultSequenceTest.theStoreRunsEveryOperationOnOneThreadThroughTheSequence` fails if `VaultController.kt` or `VaultActivity.kt` contains any of `VaultFile.save(`, `commitKeyIfAbsent(`, `removeLegacy(` or `.remove(`. That includes `map.remove(`.
- `VaultSafetyTest.nothingSavedIsAnEmptyListAndAFillStillFails` pins this order in `handle()`:
  1. the `blocked` line;
  2. the logins switch line;
  3. the cards switch line;
  4. `val choices = VaultStore.index(service).agentEntries(target.app, kind, VaultStore.denied(service))`;
  5. the list branch;
  6. the empty list;
  7. `failure("vault_empty")`.

  The return line must contain `choices.map { it.metadata(target.app) }`.

### Public names and signatures (package `com.fullselfbrowsing.phone.vault`, all `internal`)

`VaultController.kt` (private members Task 3 edits):
```kotlin
private fun failure(code: String, unfilled: List<String>? = null): HandleResult   // adds "unfilled" to the payload when non-null
private fun finish(fill: Fill, error: String?, unfilled: List<String>? = null)    // passes unfilled to failure
private fun open(fill: Fill, step: KeyStep.Ready, authenticated: Cipher)           // VaultStore.run with fillCheck; maps FillCheck to codes
private fun awaitForeground(fill: Fill, values: FillValues, returnBy: Long)
private fun apply(fill: Fill, values: FillValues)                                  // rememberVaultValue, username write, value write, recordManualStep
private fun checkFields(fill: Fill): Boolean                                       // unchanged
private data class Fill(val replyId: String, val entry: IndexEntry, val target: VaultForeground, val input: VaultFillInput,
    val generation: Long, val deadline: Long, val cancel: CancellationSignal = CancellationSignal(),
    var waitingForApproval: Boolean = false, var startedBiometrics: Boolean = false, var finishedBiometrics: Boolean = false)
internal data class VaultFillInput(val entryId: String, val ref: String, val usernameRef: String?) {
    companion object { fun parse(args: JSONObject, kind: VaultKind): VaultFillInput? }  // unchanged: card allows payment_method_id and ref only
}
```
In `begin()`, a card's gate sheet gets `fill.entry.title` as its details. The biometric subtitle is `"${fill.target.app}  ${fill.entry.title}"`.

`VaultFillCheck.kt`:
```kotlin
internal data class VaultSwitches(val agentLogins: Boolean = true, val agentCards: Boolean = true)
internal class FillValues(val username: String, val secret: String)               // card: username "", secret = number
internal sealed interface FillCheck {
    data class Ready(val values: FillValues) : FillCheck
    data object Missing : FillCheck
    data object LoginsOff : FillCheck
    data object CardsOff : FillCheck
    data class Empty(val unfilled: List<String>) : FillCheck                      // "username", "password" / "number"
}
internal fun fillCheck(views: List<EntryView>, id: String, kind: VaultKind, app: String, denied: Set<String>,
    switches: VaultSwitches, wantUsername: Boolean): FillCheck
```

`VaultStore.kt`:
```kotlin
internal sealed interface KeyStep {
    data class Ready(val cipher: Cipher, val wrapping: Boolean) : KeyStep
    data object Refused : KeyStep
}
internal object VaultStore {
    const val MAX_DENIED = 10_000
    fun prefs(context: Context): SharedPreferences                                 // PhoneVault.PREFS
    fun index(context: Context): VaultIndex
    fun denied(context: Context): Set<String>
    fun switches(context: Context): VaultSwitches
    internal fun deniedOf(text: String?): Set<String>
    fun operationCipher(context: Context, write: Boolean): KeyStep                 // KeyPermanentlyInvalidatedException propagates
    fun <T> run(context: Context, ready: KeyStep.Ready, authenticated: Cipher,
        op: (KeePassDatabase) -> OpResult<T>, done: (Outcome<T>) -> Unit)         // op on the fsb-vault thread, done on main
}
internal object VaultOps {
    fun addLogin(input: LoginInput): (KeePassDatabase) -> OpResult<String>         // value = new entry id
    fun addCard(input: CardInput): (KeePassDatabase) -> OpResult<String>
    fun delete(id: String): (KeePassDatabase) -> OpResult<Boolean>
}
internal object VaultEntryRules {
    const val MAX_PASSWORD_LENGTH = 512
    fun appAllowed(app: String): Boolean
    fun login(app: String, title: String, username: String, password: String, label: String?): LoginInput?
    fun card(app: String, number: String, holder: String, expiry: String, cvv: String): CardInput?
}
```

`VaultSequence.kt`:
```kotlin
internal interface VaultPorts { hasKey(); hasFile(); newKey(): ByteArray; unwrap(): ByteArray; wrap(key: ByteArray): String;
    commitKeyIfAbsent(blob: String): Boolean; readFile(): ByteArray?; writeFile(db: KeePassDatabase): String;
    readIndex(): VaultIndex; commitIndex(index: VaultIndex): Boolean; removeLegacy(ids: List<String>): Boolean }
internal data class OpResult<T>(val value: T, val changed: KeePassDatabase? = null, val legacyIds: List<String> = emptyList())
internal enum class VaultFailure { Unreadable, KeyRace, OpError }
internal sealed interface Outcome<out T> {
    data class Done<T>(val value: T) : Outcome<T>
    data class Failed(val failure: VaultFailure) : Outcome<Nothing>
}
internal object VaultSequence {
    enum class KeyChoice { Unwrap, Wrap, Refused }
    fun keyChoice(hasKey: Boolean, hasFile: Boolean, write: Boolean): KeyChoice
    fun <T> run(ports: VaultPorts, wrapping: Boolean, op: (KeePassDatabase) -> OpResult<T>): Outcome<T>
}
```

`VaultKeyWrap.kt` (Android only):
```kotlin
internal object VaultKeyWrap {
    const val WRAP_AAD = "fsb.phone.vault.key\nv1"
    internal fun key(create: Boolean): SecretKey                                  // alias fsb.phone.vault.aes, spec unchanged
    fun wrapOperation(): Cipher                                                    // ENCRYPT
    fun unwrapOperation(prefs: SharedPreferences): Cipher                          // DECRYPT with the stored IV
    fun wrap(cipher: Cipher, vaultKey: ByteArray): String                          // {iv, data} JSON, not committed
    fun unwrap(cipher: Cipher, prefs: SharedPreferences): ByteArray
}
```

`VaultMigration.kt` and `PhoneVault.kt`:
```kotlin
internal data class LegacyRecord(val id: String, val app: String, val kind: VaultKind, val username: String, val value: String)
internal object VaultMigration {
    fun legacyKeys(keys: Collection<String>): List<String>
    fun migrate(db: KeePassDatabase, records: List<LegacyRecord>, label: (String) -> String?): OpResult<Int>
}
internal class PhoneVault(context: Context) {
    fun entries(app: String? = null, kind: VaultKind? = null): List<VaultEntry>
    fun decryptOperation(entry: VaultEntry): Cipher
    fun use(entry: VaultEntry, cipher: Cipher, fill: (String, String) -> Boolean): Boolean
    fun remove(id: String): Boolean
    companion object { internal const val PREFS = "fsb-phone-vault" }
}
```

### Device checks logged

The new last entry of `android/DEVICE-GAP.md` names these checks, none run on a phone:
- kotpass on ART;
- one fingerprint per fill, add, remove and move;
- a move of real legacy entries, including whether a new prompt shows cleanly right after the last one;
- `KeyPermanentlyInvalidatedException` after a new enrollment;
- the time a fill takes to open the file.

## Task 3

Card fields end to end: the server's `fields` map, the phone's field kinds, a one-time-code rule for each kind, the empty-field refusal and redaction.

### Commits

| Commit | Message |
|---|---|
| `5fde44f` | feat(quick-261216-4ct): let use_payment_method name a card's other fields on the phone |
| `612b2c1` | feat(quick-261216-4ct): fill a card's other fields from one approval and one fingerprint |

Neither commit has a Co-Authored-By trailer or any other trailer, and neither deletes a file. `5fde44f` touches only the vendored server, so the Android build was unaffected. Both suites and tsc were green after each commit.

### Files

Created:
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/VaultFieldRules.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/project/VaultFieldRulesTest.kt`

Modified:
- `vendor/fsb/mcp/src/tools/vault.ts`: the exported `phoneCardFields` (a `z.preprocess` over a strict object of ten `phoneRef()` keys), and `fields` on `use_payment_method`. Upstream's tool description is unchanged.
- `vendor/fsb/mcp/src/phone/parity-tools.ts`:
  - exports `CARD_FIELD_KEYS`, `CardFieldKey`, `CARD_FIELDS_DESCRIPTION` and `validCardFields`;
  - adds `cardFields` (`type` and `description` only) to `use_payment_method`, which validates with `validIdAndRefs(...) && validCardFields(payload)`;
  - rewords the three descriptions as the plan gives them.
- `vendor/fsb/mcp/src/phone/adapt.ts`: `PHONE_ONLY_VAULT_KEYS = ['ref', 'username_ref', 'fields']`.
- `vendor/fsb/mcp/test/phone-adapt.test.ts`: five new tests.
- `android/.../project/LiveTree.kt`:
  - the `VaultField` enum and the companion's two regexes are gone;
  - `vaultField` keeps every node check, then calls `vaultFieldAccepts(field, label, node.isPassword, numberClass)`.
- `android/.../safety/TypedSecrets.kt`: `rememberVaultValue(text, digits = false, standalone = false)`, and `redactVault` hides a standalone value only when the trimmed text equals it.
- `android/.../vault/VaultFillCheck.kt`:
  - `FillValues.extras`, and the `wanted` parameter on `fillCheck`;
  - new helpers `fieldKind`, `cardApprovalDetails`, `MIN_SUBSTRING_SECRET` and `rememberCard`.
- `android/.../vault/VaultController.kt`:
  - `VaultFillInput.fields`, checked by the same rules as the server;
  - the refusal before the fingerprint, the field-kind checks, the sheet details, `wanted` passed to the check after the open, and the writes in `CardField` order.
- `android/.../vault/VaultSafetyTest.kt`: the count assertion is replaced, and five tests are new.

Not changed:
- `act/ResultWords.kt`. The `vault_field_empty` words already cover a card's `fields` as well as a login's password and a card's number. They name `unfilled`, end each sentence with a full stop, and use no phrase from `REMAPPED`. No new code was added.
- `schema-bridge.ts`, `OverlayBadge.kt`, `IndicatorTest.kt`, `ConsentActivity.kt`, `.planning/research/STACK.md` (still uncommitted from Task 1), and README and DEVICE-GAP.md (neither mentions `use_payment_method`).

### Tests

- Android, `./gradlew :app:testDebugUnitTest :app:assembleDebug`: **BUILD SUCCESSFUL**. 59 suites and 530 tests ran, with 0 failures, 0 errors and 1 skip (the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`). The forbidden scan was clean (12 needles).

  | Suite | Tests |
  |---|---|
  | `VaultFieldRulesTest` (new) | 5 |
  | `VaultSafetyTest` (was 12) | 17 |
  | `ResultWordsTest` | 12 |
  | `VaultSequenceTest` | 25 |

- Server, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 45 suites and 455 tests, all passing. `phone-adapt.test.ts` went from 38 to 43 tests, and `phone-refusal-words` passes.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: clean.
- The plan's whole Task 3 verify command printed its pass line.
- The `<verification>` gates 3 to 8 hold on `13a2eaf..HEAD`:
  - no forbidden word;
  - no file owned by another chat;
  - no trailer;
  - no emoji;
  - every subject in the `type(quick-261216-4ct): ` form;
  - `schema-bridge.ts` unchanged.
- The listed JSON schema of `use_payment_method` shows `fields` as an optional object with the ten ref-pattern keys and `additionalProperties: false`. That was checked once with a throwaway script, which was then deleted.
- Nothing was installed on or run against a phone, and `adb` was not used.

### Deviations

1. **One source for the ten keys and the text.** `tools/vault.ts` imports `CARD_FIELD_KEYS` and `CARD_FIELDS_DESCRIPTION` from `phone/parity-tools.ts`, instead of repeating them. The zod object and the phone tool's declaration cannot drift apart, and a node test compares the zod shape's keys with `CARD_FIELD_KEYS`. There is precedent for the import direction: `tools/screenshots.ts` already imports from `../phone/adapt.js`. `validCardFields` is exported so the node test can call it directly.
2. **The label regexes are file-private top-level values in `VaultFieldRules.kt`, not a companion object.** `cardLabel` and `loginLabel` keep their exact text. Tests reach them only through `vaultFieldAccepts`, as the plan asks.
3. **[Rule 2] The fill's policies are pure helpers in `VaultFillCheck.kt`, so they are unit-tested:**
   - `fieldKind(CardField)`;
   - `cardApprovalDetails(title, fields)`, which gives for example "Visa 4242, with expiry, cvv";
   - `rememberCard(secrets, values)`.

   The 6-character rule for holder and billing values lives in `rememberCard`. `TypedSecrets` gained only the `standalone` mode.
4. **Partial fill on a late write failure.** The plan says writing stops at the first failed write. The number, and any extra field typed before the failure, therefore stay in the form, and the answer is `manual_entry_required`. Nothing is cleared. Every ref's label and kind are checked before the first write, both in `begin()` and again in `apply()`, so only a screen that changes mid-fill can cause this. `recordManualStep` runs once, after the number is written, as before.
5. **No PIN is ever typed.** `CardField` has no PIN key, so a card fill never types one. The standalone mode is ready for one if a key is added.
6. **Stricter tests than the plan lists:**
   - `VaultFieldRulesTest` also asserts that the body of `LiveTree.vaultField` has no `containsMatchIn`, and that `LiveTree.kt` no longer declares `VaultField`.
   - The replaced `VaultSafetyTest` assertion requires exactly one `finish(fill, "vault_field_empty", <list>)` and exactly one `failure("vault_field_empty", unfilled = <name>)`. Their sum must equal every `"vault_field_empty"` literal in `VaultController.kt`.

### Assumptions recorded

- **Expiry, binding Q2.** It is typed into a single `expiry` ref as `MM/YY`, from `VaultModel.cardValue` (for example `08/2029` becomes `08/29`). Some apps want `MM/YYYY`, or separate month and year fields. Those apps answer `manual_entry_required`, or the agent leaves the expiry out of `fields`. The tool's description says "typed as MM/YY".
- **Label regexes, research A3 with this task's changes.** All ignore case.
  - CVV: `cvv|cvc|csc|security[\s_-]*code|card[\s_-]*(?:code|verification)`. Research's bare `verification` is dropped, so "Card verification code" counts and a bare "Verification code" does not. A masked or plain field is accepted, and the number class does not matter.
  - Expiry: `exp|expiry|expiration|valid[\s_-]*thru|mm[\s/_-]*yy`, on a field that is not a password field.
  - Holder: `holder|name on card|card[\s_-]*name|name`, on a field that is not a password field, and only when the label matches neither the card-number label nor the CVV label.
  - Billing fields must not be password fields, and must match none of the card-number, CVV or expiry labels:
    - name: `name`;
    - line 1: `address|street|line[\s_-]*1`;
    - line 2: `line[\s_-]*2|apt|suite|unit|address[\s_-]*2`;
    - city: `city|town`;
    - state: `state|province|region|county`;
    - postal code: `zip|postal|post[\s_-]*code`;
    - country: `country`.
  - The one-time-code rule for each kind:
    - Password, Username, CardNumber, CardExpiry, CardHolder, and every billing kind except the postal code, refuse whatever `PasswordMask.matchesOtp` matches. That is the login refusal from before, unchanged, and includes the bare word "code".
    - CardCvv and BillingPostalCode refuse `otp|one[\s_-]*time|\bsms\b|2fa|authenticator|passcode|\bpin\b`, which is the same list without `\bcode\b` and `verification code`.
  - Password, Username and CardNumber keep their own rules exactly as before.
- **Redaction, binding Q4.**
  - The card number is remembered with `digits = true`, so it is hidden however it is spaced or dashed.
  - The CVV is standalone. A text is hidden only when, trimmed, it equals the CVV, so "$1,737.00" and "Order 7370" are kept.
  - Holder and billing values are hidden as substrings when they are 6 or more characters, and are not remembered when shorter.
  - The expiry is not remembered.
  - Passwords and usernames are remembered as before.
- **Carried from the plan, for the record.**
  - A1: a Keystore key that requires authentication is invalidated by default when a new biometric is enrolled. The key spec is unchanged, so the controller and the settings screen catch `KeyPermanentlyInvalidatedException` and answer `vault_key_invalidated`.
  - A fill when the phone holds no wrapped key answers `vault_unreadable`.
  - Research A7: the index's names-only `has` set is what allows the refusal before the fingerprint.

### Notes for the owner

- The Android 16 QPR2 `<cross-platform-transfer>` section is not covered by the vault exclusions (binding Q5, out of scope).
- Suppose the phone's Keystore key `fsb.phone.vault.aes` has already been invalidated by a new enrollment, and the phone has no wrapped vault key. Then a first write is refused, because the invalidated key is reused rather than replaced. Unit 4 decides recovery.

### Commit list for the whole task

`b8286ed`, `ba44efd`, `90a937d` (Task 1); `5c7f1ea`, `308b9d4`, `5d28801` (Task 2); `5fde44f`, `612b2c1` (Task 3).

## Review fixes

These fixes follow the deep review (`261216-4ct-REVIEW.md`, 1 critical, 7 warnings, 9 info). There is one commit per finding, and each has a test that fails without its fix. Every "fails without" claim was checked by reverting the main-source change and running the suite again. For source-reading tests the check used `--rerun`, because Gradle skips a test task whose class files did not change.

### Commits

| Commit | Finding | Message |
|---|---|---|
| `ef52301` | CR-01 | fix(quick-261216-4ct): reopen every vault save under its key before it replaces the file |
| `c8cc1be` | WR-02 | fix(quick-261216-4ct): zero every vault key copy kotpass keeps when the operation ends |
| `8867f5d` | WR-01 | fix(quick-261216-4ct): count a written vault file as saved when only its index fails |
| `d06511d` | WR-03 | fix(quick-261216-4ct): name the card by its title, brand and last four on the sheet and the prompt |
| `f0637ef` | WR-04 | fix(quick-261216-4ct): recover the vault after a new fingerprint enrollment invalidates its key |
| `8122e4e` | WR-05 | fix(quick-261216-4ct): match the card and billing field labels on whole words with exclusions |
| `f7a07fa` | WR-06 | fix(quick-261216-4ct): start each move prompt only after the previous prompt has closed |
| `0c7b147` | WR-07 | fix(quick-261216-4ct): never type a card holder that could hold the card's number |
| `2492399` | IN-08 | fix(quick-261216-4ct): leave Recycle Bin entries out of the settings list |
| `2f7bc79` | IN-03 | fix(quick-261216-4ct): make kotpass's decoder private to the vault file |
| `d52192d` | IN-06 | fix(quick-261216-4ct): turn running out of heap in a vault operation into an outcome |
| `567fcf0` | IN-07 | fix(quick-261216-4ct): spell JavaScript's space characters as escapes in isJsSpace |
| `e004feb` | IN-02 | fix(quick-261216-4ct): take only the dictionary version FSB's engine and kotpass both read |

No commit has a Co-Authored-By trailer or any other trailer. No added line holds the forbidden foreground-service word or an emoji. `OverlayBadge.kt`, `IndicatorTest.kt`, `ConsentActivity.kt` and `schema-bridge.ts` were not touched. This SUMMARY and `.planning/research/STACK.md` are left uncommitted.

### What each fix does

- **CR-01.** `VaultFile.save(db, dir, key, copies)` now follows FSB's commit, which runs `verifyInternal` (kdbx-engine.js 674-681).
  - It writes and syncs the temp file, then reads the temp file back.
  - It reopens those bytes with `open`: the own-file header check first, then the decode under the vault key.
  - It compares what FSB compares, every entry id (Recycle Bin included) and every group id (root included), and also each entry's kind.
  - It renames only on a match. Any failure deletes the temp file, keeps the old file and throws (`VaultUnreadable("verify")` on a mismatch). `VaultSequence` maps that to `Failed(OpError)` before the index and the legacy removal.
  - It returns the digest of the bytes read back.
  - `VaultPorts.writeFile` takes the key and the copies.
- **WR-02.** `KeyCopies` (in `VaultFile.kt`) hands out every key copy kotpass is given and zeroes them all at `close`.
  - `VaultFile.create`, `open` and `save` take one.
  - `VaultSequence.run(ports, wrapping, op, copies = KeyCopies())` closes it in `finally`, after the save and its reopen.
  - The test reads kotpass's private `EncryptedValue.value` by reflection: it is the same array as the copy and is all zero after the run. The database's `getBinary()` no longer gives the key.
  - A second test shows that closing too early is caught by CR-01's reopen.
- **WR-01.** Once `writeFile` returns, the run is `Done` whether `commitIndex` returns false or throws.
  - A stale index still blocks the legacy removal.
  - The next run rebuilds the index from the digest.
  - The settings screen therefore says "Entry saved."
  - The move's leftover line now reads "N saved entries stayed in the earlier vault and can be moved again." This is the wording part of IN-05.
- **WR-03.** Three new helpers in `VaultFillCheck.kt`:
  - `cardName(entry)` gives the title, then `defaultCardTitle(brand, last4)`, for example "Work card, Visa 4242". A default title is said once.
  - `cardApprovalDetails(entry, fields)` adds ". Also fills expiry, cvv." when fields are named.
  - `fillPromptDetail(entry, app)` is the prompt's subtitle.
  - All of them read the index, so no digit past the last four can show. Expiry is not shown, as the request asked.
- **WR-04.** The recovery runs in three places:
  - **`VaultRecovery.kt`** (new, pure) holds `step(invalidated, hasKey, hasFile)`, `firstWriteCipher(make, invalidated, replaceKey)` and `startNew(ResetPorts)`.
  - **No wrapped key and no file.** `operationCipher(write = true)` catches `KeyPermanentlyInvalidatedException` from `wrapOperation`. It marks the legacy entries lost, deletes the alias, makes a fresh key through `key(create = true)` (the same spec), and wraps with that key.
  - **A file or a wrapped key.** The settings screen probes the key with `VaultKeyWrap.invalidated()`, which needs no prompt. It then shows "Start a new vault" behind an `AlertDialog` that says the saved entries will be deleted. On the vault thread, `startNew` re-checks the step, then deletes the file and temp file. Next it removes the wrapped key, the index, the denied groups and both switches (which read as on again). It replaces the key last. That order leaves a state the screen recovers from wherever it is interrupted.
  - **Legacy entries.** A key that is replaced, or a `KeyPermanentlyInvalidatedException` during the move, sets `vault.legacy.lost` (`VaultIndex.LEGACY_LOST`) when legacy entries exist. The move row then says the entries cannot be moved and stay where they were, and shows no button.
  - **Words.** `vault_key_invalidated` now reads: "A new fingerprint enrollment locked the vault on this phone, and the phone can no longer unlock it, so nothing was filled." The next step is: "Tell the user. The owner can start a new vault in the FSB app on the phone, which deletes its saved entries. Do not retry the fill." The screen's sentence names the new vault too. Neither mentions an export. `ResultWordsTest` and `phone-refusal-words` pass.
  - `DEVICE-GAP.md` gains the device checks.
- **WR-05.** The expiry, holder and billing kinds now match whole words of `wordsOf(label)`.
  - `wordsOf` drops a resource id's `pkg:id/` package, splits camelCase and snake_case, lowercases, and turns every other run of characters into one space.
  - The holder and billing name refuse login labels (`loginLabel`) and company or business names.
  - Both address lines refuse email, IP, web and URL addresses. Line 1 also refuses line 2's labels.
  - The CVV refuses gift, promo, coupon, discount, voucher, loyalty, reward, redeem and referral codes. Its own pattern is unchanged and still matches anywhere, so "CVV2" and "card_cvv" still count.
  - `cardLabel` and `loginLabel` are byte for byte unchanged, and a test pins their substring behaviour.
- **WR-06.** The move's success callback now calls `afterPromptCloses { next(index + 1) }`.
  - It polls every 50 ms.
  - The next prompt, or the write's, starts once the screen has its window focus back and at least 400 ms have passed, or after 2 s whatever the focus (`PromptGap` in `VaultBiometric.kt`).
  - A finishing or destroyed screen runs `next` at once, which stops the move and drops the records.
- **WR-07.** `VaultModel.cardValue(view, Holder)` is empty when `holdsCardNumber(holder, cardNumber(view))`.
  - The index's `has` set leaves the holder out, so `handle()` refuses `vault_field_empty` with `["holder"]` before the fingerprint.
  - `fillCheck` refuses it the same way after the open.
  - `VaultIndexTest` now expects `has == {expiry, cvv}` for "Ivy 4242424242424242".
- **IN-08.** `IndexEntry.binned` (JSON key `binned`, index still `v` 1) and `VaultIndex.ownerEntries()`. The settings list leaves binned entries out. An entry hidden with BrowserHideEntry is still listed and marked.
- **IN-03.** `kotpassDecode` is `private`. The safety test checks by reflection that it is private, and that no other main source file names it.
- **IN-06.** An `OutOfMemoryError` has three outcomes:
  - in the open or the KDF, `Unreadable`;
  - in the save, `OpError`, with the old file kept;
  - anything left over, `VaultStore.run` maps to `Unreadable`, and it always posts `done`.
- **IN-07.** `isJsSpace` uses `\u` escapes. A test trims each JavaScript space character and checks that the source holds none of them raw.
- **IN-02.** The behaviour does not change, because the review's premise was wrong:
  - FSB's engine runs kdbxweb's `VarDictionary.readVersion`, which refuses a major of 0 or over 1.
  - kotpass compares signed shorts, so it takes 0, 1 and 0x80 to 0xFF.
  - Only 1 opens in both, and the check already took only 1. It now reads `major != 1` with a comment.
  - Tests pin 0, 0x80, 0xFF and 2 as refused, and 1 with minor 0 or 0xFF as taken. They would fail if the review's suggested `major > 1` rule were applied.

### Choices past the letter of the request

- "Start a new vault" also clears the denied-group set. Its ids belong to the deleted file's groups.
- The holder and billing name also refuse "Company name" and "Business name". Line 1 also refuses "Address line 2". The address lines also refuse web and URL addresses. These are near misses from the review's table.
- `wordsOf` drops a resource id's package, so a package such as `com.city.shop` does not make a field look like a city.
- Whole-word matching no longer finds a kind inside an all-lowercase run of words, such as `addressline1` or `billingcity`. Snake_case, camelCase and spaced labels still match.

### Interface changes

```kotlin
internal class KeyCopies : AutoCloseable { fun of(key: ByteArray): ByteArray; internal val taken: List<ByteArray>; override fun close() }
VaultFile.create(key: ByteArray, copies: KeyCopies, random: SecureRandom = SecureRandom())
VaultFile.open(bytes: ByteArray, key: ByteArray, copies: KeyCopies)
VaultFile.save(db, dir, key, copies, random = SecureRandom(), encoder = ::encode): String   // digest of the bytes read back
private fun VaultFile.kotpassDecode(...)                                                     // was internal
VaultPorts.writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String
VaultSequence.run(ports, wrapping, op, copies: KeyCopies = KeyCopies())                     // a trailing lambda now binds to copies: name op
internal object VaultRecovery { enum class Step { None, ReplaceKey, OfferNewVault }; fun step(...); fun <C> firstWriteCipher(...); interface ResetPorts; fun startNew(ports): Boolean }
VaultKeyWrap.invalidated(): Boolean; VaultKeyWrap.replaceKey()
VaultStore.recoveryStep(context); legacyLost(context); markLegacyLost(context); startNewVault(context, done)
VaultIndex.LEGACY_LOST = "vault.legacy.lost"; IndexEntry.binned; VaultIndex.ownerEntries()
cardName(entry: IndexEntry); cardApprovalDetails(entry: IndexEntry, fields); fillPromptDetail(entry, app)   // was cardApprovalDetails(title, fields)
internal object PromptGap { POLL_MS = 50; MIN_MS = 400; MAX_MS = 2000; fun ready(hasFocus, sinceSuccessMs) }
internal fun wordsOf(label: String): String                                                 // VaultFieldRules.kt
```

### What these fixes supersede above

- Task 2, deviation 3: `commitIndex` failing after a written file now gives `Done`, not `Failed(OpError)`.
- Task 3, the label regexes: these are replaced as described under WR-05.
- Task 3, `cardApprovalDetails(title, fields)` and the subtitle `"${app}  ${title}"`: see WR-03.
- Notes for the owner, the invalidated key before the first write: this is no longer a dead end (WR-04).
- CONTEXT's "restore it from a `.kdbx` export" wording for `vault_key_invalidated`: there is no export yet, so the words point to starting a new vault. The file is still never deleted automatically; only the owner's confirmation in the dialog deletes it.

### Tests

- Android, `./gradlew :app:testDebugUnitTest :app:assembleDebug`, also with `--rerun` on the test task: **BUILD SUCCESSFUL**. 60 suites and 555 tests, with 0 failures, 0 errors and 1 skip (the existing `LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`). The forbidden scan was clean (12 needles). Before the fixes: 59 suites and 530 tests.

  | Suite | Tests |
  |---|---|
  | `VaultFileTest` | 11 (was 7) |
  | `VaultSequenceTest` | 29 (was 25) |
  | `VaultSafetyTest` | 21 (was 17) |
  | `VaultRecoveryTest` (new) | 7 |
  | `VaultFieldRulesTest` | 9 (was 5) |
  | `VaultModelTest` | 24 (was 23) |
  | `KdbxHeaderCheckTest` | 8 (was 7) |
  | `VaultIndexTest` | 8 |
  | `ResultWordsTest` | 12 |

- Server, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 45 suites and 455 tests, all passing, `phone-refusal-words` included.
- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: clean.
- Nothing was installed on or run against a phone, and `adb` was not used.

### Deferred

As the fix request asked, these are left for later:
- **IN-01:** the directory sync after the rename.
- **IN-04:** the GZip and XML size limits on import. Unit 4 handles these.
- **IN-05:** a repeated move still prompts once for each entry already moved. Only its leftover line was reworded, in `8867f5d`.
- **IN-09:** the tests that pin exact source lines. Some fixes add source checks of their own: the controller's card naming, the move's prompt gap, the recovery wiring and the settings list. These share that weakness.

### Device checks still open

These are logged in `android/DEVICE-GAP.md`:
- the "Start a new vault" flow after a real new enrollment;
- the first save that replaces an invalidated key;
- whether the move's next prompt shows cleanly after the focus returns.
