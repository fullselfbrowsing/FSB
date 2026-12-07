# 0019. Call it the FSB vault, and name KeePass only as its format and compatible apps

- Status: Accepted
- Date: 2026-11-30

## Context and problem statement

FSB's built-in vault stores a KeePass database (KDBX 4). Its `.kdbx` exports open in KeePassXC, and it imports their files ([../surfaces/vault.md](../surfaces/vault.md)). The surfaces on web pages need a name for it that nobody confuses with Chrome's own "Save password?" bubble or with another app. The Vault page has to say which format the vault keeps, and its import and export controls which file they handle. KeePassXC and KeePass are other projects. FSB does not connect to their apps, and they do not endorse it. KeePassXC's application icon is licensed under the LGPL, and no published trademark or naming policy was found for either project (keepassxc.org, the keepassxreboot/keepassxc repository and keepass.info were checked). Only nominative use is safe, then: the name, an accurate claim, and no suggestion of endorsement.

## Considered options

1. Say "FSB vault" on page surfaces. Name KeePassXC and KeePass only in plain text, as the file format and as apps that open or make the file, and let buttons name the file type.
2. Brand the feature after KeePassXC ("KeePassXC vault", "Connect KeePassXC") and show its icon.
3. Never name KeePass at all, and say only ".kdbx".

## Decision outcome

Chosen option 1, by the owner. Option 2 suggests an integration and an endorsement that do not exist, and the icon and the names belong to their projects. Option 3 hides the facts that make the vault and its exports useful: which format it keeps, and which apps open the file.

- **Web-page surfaces**, the vault pill and the credential sheet, say "FSB vault". FSB's own pages, the Vault page and the side panel, may also say "your vault" or "vault".
- **KeePassXC and KeePass** appear in plain text only, in two roles:
  - as the file format: "a KeePass database", "in the KeePass format", "This file is not a KeePass database.";
  - as apps that open or make the file: "import a .kdbx file from KeePassXC or another KeePass app", "In KeePassXC, switch it to AES-256 or ChaCha20".

  Never as a brand of FSB's vault: not "KeePassXC vault", "powered by KeePass", "KeePass integration" or "Connect KeePassXC".
- **Buttons name the file type:** "Import .kdbx", "Export .kdbx".
- **No logos, icons or colours** from either project. Vault controls use Font Awesome 6.6 ([0005](0005-font-awesome-icons-no-emoji.md)).
- **Claims stay within what is tested.** The `kdbx-interop` CI job proves KeePassXC both ways; other apps are only "other KeePass apps".
- **Not affiliated.** The repository README and the Chrome Web Store listing each carry one line: "FSB is not affiliated with KeePassXC or KeePass."

## Consequences

- **One name for the vault on every surface FSB draws on a page.** The pill and the sheet both say "FSB vault", so a person reading a page prompt knows it comes from FSB, not from the site or another app. FSB's own pages may also shorten it to "your vault" or "vault", since nothing else there could claim it.
- **Names stay as written.** KeePassXC, KeePass, KDBX, `.kdbx` and `.keyx` are in `PROTECTED` in `scripts/verify-extension-i18n.mjs`, so no extension locale translates them. Showcase copy marks them `translate="no"` like any product name ([voice-and-copy.md](../foundations/voice-and-copy.md)).
- **Harder:** the feature cannot borrow KeePassXC's familiar icon, so the copy has to explain compatibility in words.
- **Pages that changed:** [voice-and-copy.md](../foundations/voice-and-copy.md) and [iconography.md](../foundations/iconography.md) carry the rule, and [vault.md](../surfaces/vault.md) applies it under "Copy and i18n".

## Evidence

- [extension/ui/control_panel.html](../../extension/ui/control_panel.html): the format named in words, in the `#vault` intro ("in the KeePass format") and `#vaultImportTitle` ("Import a KeePass database"); the apps named, in the empty state's helper line and the export dialog's helper lines; the file type on `#vaultImportBtn`, `#vaultExportBtn` and `#vaultEmptyImportBtn`
- [extension/ui/vault-page.js](../../extension/ui/vault-page.js) `COPY`: the import refusals (`notKdbx`, `twofish`, `unsupported`, `kdfLimits`)
- [extension/ui/credential-sheet.html](../../extension/ui/credential-sheet.html) "Save to FSB vault"; [extension/content/vault-pill.js](../../extension/content/vault-pill.js), the `entry_vault_*` lines
- [scripts/verify-extension-i18n.mjs](../../scripts/verify-extension-i18n.mjs) `PROTECTED`
- [README.md](../../README.md) and [store-assets/chrome-web-store/listing-copy.md](../../store-assets/chrome-web-store/listing-copy.md), the non-affiliation line
- The `kdbx-interop` job in [.github/workflows/ci.yml](../../.github/workflows/ci.yml)
