# 0031. Logins hold more fields, and fill_credential reads the page first

- Status: Accepted
- Date: 2026-12-04

## Context and problem statement

An FSB vault login held a user name, a password and a one-time-code key, and `fill_credential` filled those three wherever the page seemed to want them. Many sign-ins ask for something else: a PIN with the user name already shown, a customer or company number, a memorable word, a security question, a date of birth, a postcode ([the catalogue](../../docs/vault-login-types.md)). Others ask for a step no vault can take: characters picked from a password, an on-screen keypad, a CAPTCHA, a QR code, an app approval. FSB could neither store the first kind nor tell an agent about the second, and its sheet asked for a user name and password whatever the page showed.

## Considered options

1. Extra KeePass string fields on the login, each with a role in the entry's custom data, and a read of the page before the vault is read, so the fill and the sheet follow what the page shows.
2. Login types chosen up front ("bank: customer number and PIN"), each with fixed fields.
3. Field selectors the person records per site, as some browser extensions do.

## Decision outcome

Chosen option: 1. Sites mix fields too freely for a fixed list of types, and KeePass already keeps any number of string fields, which KeePassXC shows and keeps on merge. Reading the page first lets FSB answer at once when there is nothing to fill, ask only for what is missing, and name a step only the user can take. Option 3 would need the person to teach FSB every site.

## Consequences

- **Storage.** Each more field is a string field: presets under fixed English names (`PIN`, `Customer number`, `Memorable word`, `Date of birth`, `Postcode`), an answer under its question, another field under the person's name for it. `FSB_Fields` = `{"v":1,"fields":[{"name","role"}]}` records the roles; fields it does not name take the role their name suggests, so `PIN` and `KPH: Customer number` from other apps work. PINs, memorable words and answers are always protected. A login holds at most 20 more fields. Names KeePass, one-time codes, cards, passkeys and KeePassXC use are refused, so a field can never add a website or turn a login into a card.
- **A login no longer needs a password.** It needs something to sign in with: a user name, password, one-time-code key or more field. A new login from the sheet still needs a secret, and no vault is made for a user name alone.
- **The page first.** `fill_credential` asks the content script what the page shows (`scanLoginFields`), which reads no value. No sign-in field answers `fill_failed` with reason `no_login_fields` before the vault is read or its PIN asked for; a page that shows only a step the user must take answers reason `needs_person` with `needsPerson`. A page that cannot answer is filled as before.
- **One fill, into named boxes.** Each value goes into the box the scan named, and only while the page shows the same fields (`page_changed`, reason `fields_changed`, otherwise). A secret goes only into an enabled text, number or password box, never a search box or a form that says it sends by GET (a form that names no method fills, as in browsers' own password managers), and never digit by digit into boxes that show it. FSB no longer fills password boxes the person cannot see.
- **The sheet asks for what is missing.** Its type step shows the page's fields, labelled by role ("PIN for this site", never "PIN", so it is not taken for the vault's). The sheet quotes the site's security question or identifier label under "Asked by this site" so a person can distinguish two identifiers. It clips the quotation and strips control and format characters. For a saved login it asks only for the missing fields, and "Add to this login" adds them. The ask never holds a saved secret: the login is read again when the person signs in.
- **Agents see no more than before.** `list_credentials` is unchanged. Fill results add `step`, `needsPerson`, `unfilled` and `typed`: roles and step names, never names or values.
- **Show** on the Vault page reveals a secret more field as it does a password: after the PIN, one value at a time, for about 10 seconds ([decision 0020](0020-vault-page-show-after-pin.md)).
- **Hidden by value.** Every secret more field FSB types is noted for the scrub, as passwords are ([decision 0021](0021-filled-secrets-hidden-by-value.md)). A date of birth typed in parts is hidden only as the whole date.
- **Not yet:** characters picked by position, on-screen keypads, backup codes, coordinate cards, sign-in forms in frames or shadow roots, autopilot's own sign-in, and the Safari port.

## Evidence

[Vault surface](../surfaces/vault.md) · [Sign-in types around the world](../../docs/vault-login-types.md) · [login-fields.js](../../extension/content/login-fields.js) · [vault-fill.js](../../extension/vault/vault-fill.js) · [vault-model.js](../../extension/vault/vault-model.js) · [vault-login-fields.test.js](../../tests/vault-login-fields.test.js) · [vault-login-extras.test.js](../../tests/vault-login-extras.test.js)
