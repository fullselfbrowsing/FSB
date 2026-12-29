# Quick task 261216-4ct: context

Make the phone vault a KeePass file in FSB's format, with one fingerprint per use.

This is Unit 3 of the plan the owner approved on 2026-12-16 (`/Users/lakshmanturlapati/.claude/plans/system-instruction-you-are-working-greedy-brook.md`). It covers storage, the model, migration and the agent-facing contract. It adds no new screen: the Vault tab is Unit 4.

## Owner decisions (2026-12-16, locked)

- **KeePass:** the phone vault becomes a `.kdbx` file in FSB's format and field names.
- **Library:** kotpass (`app.keemobile:kotpass`, MIT). Use its latest stable version, 0.13.0. If kotpass cannot open the committed FSB fixture, or cannot write a file FSB's engine opens, write a thin KDBX 4 engine on BouncyCastle (`bcprov`, MIT) as a port of FSB's `kdbx-engine.js`. The owner approved adding the library outside the pinned stack: update the CLAUDE.md stack table and `.planning/research/STACK.md`.
- **What agents see, matching FSB:**
  - for logins: title, username and app;
  - for cards: brand, last four, holder and expiry.
  - Never a password, card number, CVV or PIN.
- **PIN:** it locks the Vault tab only, and that is Unit 4. Biometrics still guard every secret. Nothing in this unit derives a key from a PIN.

## Decisions taken for this unit

### D-01 Storage

- The file is `filesDir/fsb-phone-vault.kdbx`.
- Format, matching FSB's own-file settings: KDBX 4.0, AES-256 cipher, AES-KDF at 1 round. Confirm the exact settings in FSB's vault store and engine at `83b9b3ba`.
- The credential is a random 32-byte vault key used as the raw key file, the way FSB keys its own file. Confirm that kotpass and kdbxweb derive the same composite key from those 32 bytes.
- Write the file to a temp file, then rename it.

### D-02 Key wrap

- Generate the vault key with `SecureRandom`. Wrap it with the existing Keystore key `fsb.phone.vault.aes`: AES-GCM, `BIOMETRIC_STRONG`, timeout 0. Keep the existing alias and key spec.
- Keep the wrapped key (iv and data) in prefs `fsb-phone-vault` under a reserved key.
- Bind the wrap with a constant AAD, so the wrapped blob cannot be confused with a legacy entry.

### D-03 One operation, one prompt

- An operation is a fill, add, edit, delete or migration write. Each one is: a single biometric unwraps the vault key, the file opens, the operation runs, the file is saved if it changed, then the key bytes are zeroed and the database dropped.
- The first write has no wrapped key yet. It generates the key, wraps it under the one prompt (ENCRYPT), and creates the file.

### D-04 Plaintext index

The index lives in prefs `fsb-phone-vault` and is rebuilt on every save. Listing reads it with no prompt.

| Kind | Fields |
|---|---|
| Every entry | id (the KeePass entry UUID), package (or none), kind, title, username, group name and UUID, hidden flag |
| Cards, in addition | brand, last four, holder, expiry as MM/YYYY |

- The index never holds a password, card number, CVV, notes, billing fields or other custom fields.
- Port FSB's guard: a title or holder name that could hold a card number is replaced, as FSB's model does.

### D-05 Model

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

### D-06 Apps

- An entry fills only into its own app (the existing guard).
- An entry with no `androidapp://` package is never listed or filled for agents. Unit 4's UI marks it "No app" and lets the user pick one.
- `NoGoList` and the own-package refusals on save stay. Unit 2 replaces `NoGoList` with per-app access later; do not do that here.

### D-07 Migration

- Add `vault/VaultMigration.kt`.
- Legacy entries are the old per-entry ciphertexts in prefs `fsb-phone-vault`.
- Moving them takes:
  - one prompt per legacy entry to decrypt it (timeout-0 key, one IV each);
  - one prompt to write the `.kdbx`, which wraps a new key if none exists, or unwraps the existing one.
  - Only after that write succeeds are the old ciphertexts deleted.
- Legacy logins become logins titled with the app's label when known, else the package. Legacy cards become cards with the number, and holder or brand when known. Confirm what the legacy card's `username` field held in `VaultActivity`.
- Until they are moved, legacy entries are not offered to agents. This unit adds no new screen, so the existing `VaultActivity` settings screen (the only vault screen until Unit 4) gets a "Move N entries to the new vault" row when legacy entries exist.
- Adapt the rest of that screen to the new store, so it keeps working until Unit 4 replaces it: add login, add card, list and remove.

### D-08 Agent-facing parity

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

### D-09 Agent switches

- Two stored switches in prefs `fsb-phone-vault`, both on by default: "Let the agent use saved logins" and "Let the agent use saved cards". Unit 4 adds their UI.
- When a switch is off, `VaultController` refuses that kind with a worded code.
- Keep the order that `VaultSafetyTest` pins in `handle()`, and extend the test rather than loosen it.

### D-10 Header checks

- Before any KDF runs, the header is read and checked against FSB's `IMPORT_LIMITS`.
- Refuse non-KDBX files, versions FSB refuses, ciphers FSB refuses (FSB refuses Twofish, for example), and KDF parameters over the limits.
- This applies to every open; it matters most for Unit 4's import.

### D-11 Backup

- Exclude `fsb-phone-vault.kdbx` from both backup XMLs, beside the existing prefs exclusion.
- Extend `BackupRulesTest`.

### D-12 Fixtures

Copy these into `android/app/src/test/resources/`:
- `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsb-export.kdbx`, password `fsb fixture passphrase`.
- The kdbxweb and keepassxc fixtures the tests need, from `.../.context/tmp/prep/fsbvault/tests/fixtures/kdbx/`, with their licences. Their passwords are in `fsbvault/tests/helpers/kdbx-fixtures.js`.

The `.context` folder is gitignored and exists only in the bilbao workspace, so use these absolute paths.

### D-13 Write check

- A phone-written file (written by the new code in a JVM test, to a temp path) must open in FSB's own engine.
- Run `node /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/scripts/read-export.cjs /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/prep/fsbvault <file> <password>` once and log the output in the summary.
- To produce a password-keyed export for this check, a test-only helper can write one.

## Hard rules

- Work only in `/private/tmp/fsb-261216-4ct`, on branch `quick-261216-4ct`.
- Do not touch `indicator/OverlayBadge.kt`, `IndicatorTest.kt` or `shell/ConsentActivity.kt`. Other chats own them.
- Raw secrets never go on the WebSocket bridge.
- No Co-Authored-By trailer on any commit.
- Never write the substring `dataSync`. Run `android/check-forbidden.mjs` (the Gradle build runs it).
- Tests are JUnit beside the code, plus `node --test` for server changes. Build and test with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Do not install on, or run anything on, the owner's phone.
- No emoji anywhere.

## Answers to the research's open questions (orchestrator, 2026-12-16)

These are binding for the plan.

- **Q1, list outputs.** The owner chose "Match FSB", so use FSB's key names and FSB's fields. Leave out only what has no phone meaning (`domain`, `domains`, `hasOneTimeCode`).
  - `list_credentials`: `id`, `package`, `title`, `username`, `group`.
  - `list_payment_methods`: `id`, `package`, `title`, `cardBrand`, `last4`, `cardholderName`, `expiryMonth`, `expiryYearLast2`.
  - A card title passes FSB's card-number guard first.
- **Q2, expiry format.** Type `MM/YY` into a single `expiry` ref. Record this in the summary as an assumption.
- **Q3, empty fields.** The index may hold a names-only set of which card fields are present (no values), so `vault_field_empty` is refused before the fingerprint. A second check after the unwrap stays, in case the file changed.
- **Q4, redaction.**
  - Redact the number (spaced digits), plus the CVV and PIN where they stand alone.
  - Remember holder and billing values only when they are 6 or more characters, for substring redaction.
  - Do not garble prices.
- **Q5, the Android 16 cross-platform transfer section.** Out of scope. It is noted for the owner in the summary.
- **The dependency checkpoint.** There is none. The owner named kotpass, Gradle resolved `app.keemobile:kotpass:0.13.0` from Maven Central, and it ran against FSB's own engine in research. Add the dependency without a human-verify stop.
- **New refusal codes.** Each one gets one-line words in `act/ResultWords.kt`: `vault_logins_disabled`, `vault_cards_disabled`, `vault_unreadable`, `vault_field_empty`, and `vault_key_invalidated` if a separate code is used for a new enrollment.
  - The words for an invalidated key say that a new fingerprint enrollment locked the vault file, and that the owner can restore it from a `.kdbx` export.
  - Never delete the file automatically.
