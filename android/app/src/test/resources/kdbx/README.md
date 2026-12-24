# KDBX fixtures

KeePass databases that `tests/vault-kdbx-model.test.js` and
`scripts/kdbx-interop-check.mjs` open with the FSB vault's engine
(`extension/vault/kdbx-engine.js`). What FSB should read in them is in
`tests/helpers/kdbx-fixtures.js`. Every value in them is made up.

## kdbxweb/

Copied unchanged from kdbxweb's own test files, `resources/` at the commit
tagged 2.1.1 (`9b86a035a53f1827e427a0fc081bdcccc24f4f1b`) of
https://github.com/keeweb/kdbxweb. kdbxweb is MIT-licensed, copyright (C)
2021 Antelle; its licence is in `kdbxweb/LICENSE`. The git blob ids below
match that commit's tree.

| File | Opens with | Format | Git blob |
|---|---|---|---|
| `Argon2.kdbx` | password `demo` and `demo.key` | KDBX 4.0, Argon2d, AES | `5d1881bc03f931eeabe46db2b9ca3757e65674ea` |
| `Argon2id.kdbx` | password `demo` and `demo.key` | KDBX 4.0, Argon2id, AES | `45a93b01ac167fff8e0f75ae99296467d1efb8df` |
| `Argon2ChaCha.kdbx` | password `demo` and `demo.key` | KDBX 4.0, Argon2d, ChaCha20 | `83a8571ff1f9127d5d3a43982d77ecc6560cdf95` |
| `KDBX4.1.kdbx` | password `test` | KDBX 4.1, AES-KDF, AES | `a04df49e334e9686baa0231b573a3e2140d630f7` |
| `KeyV2.kdbx` | `KeyV2.keyx` alone, no password | KDBX 3.1, AES-KDF, AES | `9b82571081f1f9a16f2dfab3ad9fdb337964c135` |
| `KeyV2.keyx` | key file, XML version 2.0 | | `6aeddae8b75f30ec406232248c619a5525226f8e` |
| `demo.key` | key file, XML version 1.0 | | `1853d79fe5ba33bc05464a05b82c4f3c820e3ed7` |
| `LICENSE` | kdbxweb's MIT licence | | `d49bdeddc43aaf39bd5ec0903e4d11c8765b9ece` |

## keepassxc/

Written by KeePassXC's own `keepassxc-cli` 2.8.0 from `keepassxc/source.xml`,
a KeePass XML file made for these tests. It holds:

- logins with an `otp` URI, a `KP2A_URL`, a protected custom attribute,
  `KeePassXC-Browser Settings`, tags, a colour and an older copy in history;
- a login marked `BrowserHideEntry` and one marked `BrowserSkipAutoSubmit`;
- a login using KeePassXC's older `TOTP Seed` and `TOTP Settings` fields;
- one card for each set of card field names FSB reads: KeePassXC's card
  layout (`KPEX_LayoutType=CreditCard` with billing fields), Strongbox's,
  KeePassDX's and the names KeePassXC's Bitwarden importer writes;
- an entry with a `Number` field that is not a card, and a note whose
  text holds a tab, U+2028 and U+0085 (written as character references).

The commands then add an attachment, add a login, move a login to the
Recycle Bin (which makes KeePassXC write KDBX 4.1) and delete another for
good (which leaves a deletion record). The key-file database gets two
logins, one with tabs in its user name and notes. kdbxweb's own XML reader
deletes tabs; FSB's engine replaces it, and these entries prove it.

| File | Opens with | Format |
|---|---|---|
| `keepassxc-password.kdbx` | password `fsb-fixture-password` | KDBX 4.1, AES-KDF, AES |
| `keepassxc-keyfile.kdbx` | password `fsb-fixture-keyfile` and `keepassxc-keyfile.keyx` | KDBX 3.1, AES-KDF, AES |
| `keepassxc-keyfile.keyx` | key file KeePassXC made, XML version 2.0 | |

To make them again with the `keepassxc-cli` on your PATH (or
`$KEEPASSXC_CLI`), and check them:

```sh
node scripts/kdbx-interop-check.mjs --write-fixtures
```

That runs these commands in an empty directory holding a copy of
`source.xml`; each `printf` feeds the prompts their answers. They are
defined once, in `keepassxcFixtureSteps()` in `tests/helpers/kdbx-fixtures.js`.

```sh
P=fsb-fixture-password
K=fsb-fixture-keyfile
printf 'attachment for the fixture\n' > note.txt
printf '%s\n%s\n' "$P" "$P" | keepassxc-cli import -q -p source.xml keepassxc-password.kdbx
printf '%s\n' "$P" | keepassxc-cli attachment-import -q keepassxc-password.kdbx Web/Example note.txt note.txt
printf '%s\n%s\n' "$P" canary-password-cli | keepassxc-cli add -q -u carol --url https://cli.example.com -p keepassxc-password.kdbx 'Web/Added by CLI'
printf '%s\n' "$P" | keepassxc-cli rm -q keepassxc-password.kdbx 'Web/Old login'
printf '%s\n' "$P" | keepassxc-cli rm -q keepassxc-password.kdbx Notes/Temp
printf '%s\n' "$P" | keepassxc-cli rm -q keepassxc-password.kdbx 'Recycle Bin/Temp'
printf '%s\n%s\n' "$K" "$K" | keepassxc-cli db-create -q -p --set-key-file keepassxc-keyfile.keyx keepassxc-keyfile.kdbx
printf '%s\n%s\n' "$K" canary-password-keyfile | keepassxc-cli add -q -k keepassxc-keyfile.keyx -u gina --url https://keyfile.example.com -p keepassxc-keyfile.kdbx 'Key file login'
printf '%s\n%s\n' "$K" canary-password-tabs | keepassxc-cli add -q -k keepassxc-keyfile.keyx -u "$(printf 'tab\tuser')" --notes "$(printf 'col1\tcol2\ncol3')" --url https://tabs.example.com -p keepassxc-keyfile.kdbx 'Tabbed login'
```

KeePassXC writes new salts, keys and times each run, so the files differ
byte for byte between runs while reading the same. CI's `kdbx-interop` job
makes them again with both of its `keepassxc-cli` builds and checks that
FSB reads them as it reads the committed copies.

## In this repository

The sections above are FSB's fixtures README, copied unchanged from
`tests/fixtures/kdbx/README.md` at FSB's upstream pin `83b9b3ba`. The phone
vault's JVM tests (`android/app/src/test/java/com/fullselfbrowsing/phone/vault/`)
load these files from the classpath as `/kdbx/...`. Every file here is a
byte-for-byte copy. `source.xml` and the scripts named above stay upstream.

### fsb-export.kdbx

Written by FSB's own engine (`extension/vault/kdbx-engine.js`) at `83b9b3ba`,
as a password export. It opens with the password `fsb fixture passphrase`.

- Format: KDBX 4.0, Argon2d (64 MiB, 2 iterations), AES.
- Group `FSB`:
  - login "Example login": `https://login.example.com/signin`, user
    `fsb-user@example.com`, password `fsb-fixture-password`, `KP2A_URL`
    `androidapp://com.example.app`, and notes;
  - card "Fixture Visa": 4242 4242 4242 4242, holder Ivy Fixture, expiry
    04/2031, CVV 987, and billing fields.
- Group `Work`:
  - login "Hidden login" with entry custom data `BrowserHideEntry` = true.
    FSB's `isAgentVisible` returns false for it.

### Passwords

From FSB's `tests/helpers/kdbx-fixtures.js` (lines 15-28) at `83b9b3ba`:

| File | Password | Key file |
|---|---|---|
| `kdbxweb/Argon2.kdbx` | `demo` | `kdbxweb/demo.key` |
| `kdbxweb/Argon2id.kdbx` | `demo` | `kdbxweb/demo.key` |
| `kdbxweb/Argon2ChaCha.kdbx` | `demo` | `kdbxweb/demo.key` |
| `kdbxweb/KDBX4.1.kdbx` | `test` | none |
| `kdbxweb/KeyV2.kdbx` | none | `kdbxweb/KeyV2.keyx` |
| `keepassxc/keepassxc-password.kdbx` | `fsb-fixture-password` | none |
| `keepassxc/keepassxc-keyfile.kdbx` | `fsb-fixture-keyfile` | `keepassxc/keepassxc-keyfile.keyx` |
| `fsb-export.kdbx` | `fsb fixture passphrase` | none |

### Licences

- `kdbxweb/` is kdbxweb's, under its MIT licence in `kdbxweb/LICENSE`.
- `keepassxc/` and `fsb-export.kdbx` are FSB's own files, under FSB's MIT
  licence, copied in `FSB-LICENSE` from `vendor/fsb/mcp/LICENSE`.
