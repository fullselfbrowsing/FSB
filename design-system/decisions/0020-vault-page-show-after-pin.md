# 0020. The Vault page may show one saved secret, after the PIN, for ten seconds

- Status: Accepted
- Date: 2026-11-30

## Context and problem statement

[0009](0009-secret-input-in-extension-frame.md) and DESIGN.md's accessibility rules said that no FSB surface ever shows a secret value. With the vault built into FSB, the Vault page is where people add and edit their logins and cards, and FSB may be the only place a password is kept. Without a way to read one value back, someone who forgets a password saved only in FSB would have to export the whole vault and open it in another app. The approved plan chose a guarded reveal, with "no reveal" as the alternative.

## Considered options

1. Show on the Vault page: the PIN again, then one value as text for about 10 seconds, with no clipboard copy, gone when the section is left.
2. No reveal: export the vault to read a value.
3. Reveal with a copy button, or until the person hides it again.

## Decision outcome

Chosen option 1. It asks for what an unlock asks for, so it gives nothing to someone who could not already open the vault, and wrong PINs count towards the same pause. The value is never in an attribute, where page reads, snapshots and other extensions could copy it, or in the clipboard, which other apps can read. It leaves the screen by itself.

## Consequences

- **The rule now has one exception.** 0009's "values never shown" consequence and DESIGN.md's secrets rule both point here. [vault.md](../surfaces/vault.md) rule 15 holds the detail.
- **Only the Vault page.** The vault serves `reveal` to the Vault page alone. The pill, the sheet, the side panel and every result an agent reads still never show a saved value. The sheet's eye button shows only what the person is typing.
- **How it is drawn.** The value is written as text in `.vault-secret`, which cannot be selected (`user-select: none`). Leaving the section, or the page, clears it at once.
- **The export password is different.** The password FSB suggests for an export is not a saved secret: it is shown as selectable text (`.vault-passphrase`, `user-select: all`) so it can be written down. There is still no clipboard button, and it is cleared when the dialog closes.

## Evidence

- [extension/ui/vault-page.js](../../extension/ui/vault-page.js) `SHOW_MS`, `revealEntry`, `showSecret`, `hideSecret`, `leave`
- [extension/ui/options.css](../../extension/ui/options.css) `#vault .vault-secret`, `.vault-passphrase`
- [extension/vault/vault-service.js](../../extension/vault/vault-service.js) `reveal`, which the `fsb-vault` port serves to the Vault page only (`VAULT_PAGE_ONLY`) and which counts a wrong PIN as an unlock does
- `tests/vault-options-page.test.js`, the Show checks
