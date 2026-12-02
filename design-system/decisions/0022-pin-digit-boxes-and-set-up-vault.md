# 0022. PINs are typed into digit boxes, and the Vault page sets the vault up

- Status: Accepted
- Date: 2026-12-01

## Context and problem statement

FSB 0.9.95's PIN vault asked for the PIN in one box per digit, and its Passwords page showed a Set Up Vault step whenever no vault existed: choose a PIN length, type the PIN, type it again, press Set Up Vault. The built-in FSB vault first shipped with one masked text field for every PIN and no setup step on the Vault page; there, the first save asked for a PIN. The owner tried it and asked for PIN setup and unlock to work as they did before.

## Considered options

1. Keep one masked field and no setup step on the Vault page.
2. Digit boxes on every surface, and Set Up Vault back on the Vault page, with new PINs kept at 6 or 8 digits.
3. Option 2 with 0.9.95's 4-digit choice back.

## Decision outcome

Chosen option 2, by the owner's correction. Every PIN in FSB, on the Vault page and in its dialogs, in the side panel and in the on-page sheet, is typed into the same boxes, so a PIN looks the same wherever it is asked for. The Vault page's state with no vault is 0.9.95's setup step. New PINs stay 6 or 8 digits: a 4-digit PIN is 10,000 guesses against a copied vault file, which the vault's Argon2 cost turns into minutes, not days. A 4-digit PIN from FSB 0.9.95 still unlocks, in 4 boxes, and the page still nudges its owner to choose a longer one.

## Consequences

- **One box per digit.** `createPinInput` draws the boxes: a digit moves to the next box, Backspace in an empty box clears the one before it, and Left and Right move. A paste replaces the row from the box it lands in and empties the boxes after it, and a whole PIN replaces it from the first box, since the masked boxes would hide any digit left from before. A press on a gap, or on a box past the first empty one, lands in the first empty box, so the row is one target, and a press on a box selects its digit, so the next digit replaces it. Only the change that fills a row moves on; a digit corrected in a full row stays in the row. Each box is a masked password input, named "Digit N of M"; the row is a group named by its visible label.
- **Sizes.** Boxes are 44px wide and 52px tall on the Vault page, and 44px tall in the side panel and the sheet, where they narrow so eight fit a slim panel. The Vault page's PIN dialog widens to 480px for eight.
- **Setting up.** With no vault, the Vault page shows Choose PIN length, Enter PIN, Confirm PIN, two helper lines and Set Up Vault; nothing is sent before the button. Import .kdbx stays under it and still asks for a PIN in its dialog. The side panel and the sheet still ask for a PIN when a first login is saved there.
- **Unlocking.** The last digit sends the PIN on every surface; Unlock Vault and Enter are for a PIN typed before the page was ready. Unlock and Lock say so in a toast, as 0.9.95 did.
- **What is unchanged.** The wrong-PIN pause, Forgot PIN, Change PIN, Show, export, the idle lock and the old vault's move.

## Evidence

- [extension/ui/pin-input.js](../../extension/ui/pin-input.js) `createPinInput`
- [extension/ui/control_panel.html](../../extension/ui/control_panel.html) `#vaultSetupState`, `#vaultLockedState`; [extension/ui/vault-page.js](../../extension/ui/vault-page.js) `setupVault`, `chooseSetupLength`, `unlock`, `lock`
- [extension/ui/options.css](../../extension/ui/options.css) `.pin-digit`, `.vault-pin-block`; [extension/ui/sidepanel.css](../../extension/ui/sidepanel.css) `.vp .vp-pin`; [extension/ui/credential-sheet.css](../../extension/ui/credential-sheet.css) `.cx-pins`
- [extension/vault/vault-keys.js](../../extension/vault/vault-keys.js) `newLengths` and `unlockLengths`, unchanged
- `tests/vault-options-page.test.js`, `tests/vault-credential-sheet.test.js`, `tests/vault-autopilot-login.test.js`, `tests/vault-autopilot-cards.test.js`
