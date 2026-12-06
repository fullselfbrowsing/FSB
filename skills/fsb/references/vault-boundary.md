# Vault boundary

Logins and credit cards live in the FSB vault, the password vault built into the FSB Chrome extension: a KeePass (KDBX 4) database on the user's device, locked with a PIN that FSB asks for once per browser session. It needs no other app and no setup, and KeePassXC users can import and export `.kdbx` files on FSB's Vault page. Passwords, one-time codes, PINs, memorable words, security answers, card numbers, and CVVs never cross into chat, tool arguments, or tool results. The model only ever sees ids, titles, site domains, usernames, group names, and whether a login has a one-time code, and for cards the title, brand, last 4 digits, cardholder name, and expiry month and year.

## The rule

1. Logins are entered through `fill_credential` ONLY. The model passes nothing secret: FSB picks the login whose saved website matches the tab's real URL. If several logins match, the call fails and returns the candidates (id, title, username, and the group that holds each, which tells apart copies of one login kept in two groups); call again with `credential_id` set to one of those ids, or to an id from `list_credentials`. When two candidates look the same, ask the user which one to use.
   - If the vault is locked, FSB asks the user for the vault PIN on the page, in an FSB frame the page cannot read, and then fills.
   - If nothing is saved for the site, FSB asks the user on the page to type a login, fills it, and saves it to the FSB vault unless they turn Save to FSB vault off (the first save also asks them to choose a PIN). A success reports `by: "you"` and `saved`, never the values. If the user declines, the call fails with `credential_not_provided`.
   - Each of those steps waits up to 2 minutes, so one call can take about 4 minutes.
   - FSB reads the page first, so a login can also fill the other fields a sign-in asks for: a site PIN, a customer, account or company number, a memorable word, a security-question answer, a date of birth or a postcode. When the saved login lacks one, FSB asks the user for just that field on the page and can add it to the login.
   - Two-step sign-ins take one call per page: the first result says `step: "identifier"`; submit, then call `fill_credential` again on the next page.
   - `unfilled` lists fields left empty (an SMS code, for example). `needsPerson` names a step only the user can take: `partial_characters` (characters picked from a password), `keypad`, `captcha`, `qr_code`, `push_approval`, `card_reader`, `passkey`, `backup_code`, `grid_card`, or a sign-in form FSB cannot reach (`iframe_login`, `shadow_login`). Tell the user and let them do it on the page.
2. One-time (TOTP) codes use the same tool. When the page shows a two-factor code field and the saved login has a one-time code (`hasOneTimeCode` in `list_credentials`), `fill_credential` fills the current code. Call it again on the code page after submitting the password.
3. Credit cards are entered through `use_payment_method` ONLY. FSB asks the user to approve every card fill on the page, showing the merchant and the card (title, brand, last 4, expiry), and asks for the vault PIN there first if the vault is locked. Pass a `payment_method_id` from `list_payment_methods`, or omit it to let the user choose the card in that prompt. FSB's prompt is the approval, so you do not need to ask for one in chat, but tell the user which merchant you are filling a card for (and which card, if you picked one). FSB fills only https pages, only while the tab stays on the site it was on, and never submits the payment.
4. No secrets in chat. The model MUST NOT ask for a password, PIN, one-time code, memorable word, security answer, or card number in chat, MUST NOT echo one, MUST NOT pass one in tool args or `type_text`, and MUST NOT log one in narration.
5. While FSB asks the user on a tab, do not click, type, or take screenshots there: those tools fail with `vault_sheet_open`. Wait for the pending vault call to report the outcome.

## Where values live and how they move

1. The user's logins and cards are in the FSB vault inside the extension, encrypted on their device. The user adds them on FSB's Vault page, imports a KeePassXC `.kdbx` file there, or saves a login they type when FSB asks on a page. FSB never syncs the vault or sends it anywhere.
2. The vault unlocks with the user's PIN, typed only in FSB's own pages or in its frame on the page, once per browser session. It locks again when the browser closes, FSB is updated or reloaded, or the user presses Lock.
3. For a fill, the extension takes the site from the agent's tab URL, finds the matching entry in the vault, and types the values into the page itself. The FSB local server (fsb-mcp-server) only relays the request and the metadata-only result.
4. The tool result reports which fields were filled, never the values. Afterwards, FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself, until the tab closes or the vault is reset; a security code or short PIN is hidden where it stands alone (a whole value, in quotes, or a JSON value), not where a script writes it into longer text. The page and its scripts can still read what is typed into it, and a script could transform a value before returning it. A filled value reads as `[hidden]` in any tool result, `execute_js` and `get_attribute` included, whichever field holds it; a screenshot of a page on the origin it was filled on draws the fields and page text holding one as dots; and `set_attribute` on a field holding one fails with `vault_field_protected`.

The values are never returned to the MCP client, the agent host, or the model.

## What agents can and cannot reach

- Entries in the vault's Recycle Bin, entries KeePassXC hides from browser extensions, and groups the user turned off for agents on the Vault page are never listed or filled.
- A login fills only on the site it was saved for. Logins saved in FSB fill on their exact host unless the user allowed subdomains, and a login saved for an https site never fills an http page (`credential_needs_https`).
- Saved cards work only while the user keeps Enable Saved Payment Methods on (`payments_disabled` otherwise).
- With no vault yet, `list_credentials` and `list_payment_methods` return empty lists. `fill_credential` still works: the user types the login on the page, and saving it creates the vault.

## Anti-patterns

```
[BAD]  type_text({ selector: "#password", text: "hunter2" })
       # secret leaks into MCP args, host logs, model context, retry buffers.
[GOOD] fill_credential({})
       # FSB picks the login saved in the FSB vault for this site.
[GOOD] fill_credential({ credential_id: "<id from list_credentials>" })
```

```
[BAD]  use_payment_method({ card_number: "4111-1111-1111-1111", cvv: "123" })
       # full PAN + CVV leak into MCP args.
[GOOD] use_payment_method({ payment_method_id: "<id from list_payment_methods>" })
[GOOD] use_payment_method({})
       # the user chooses the card in FSB's prompt on the page.
```

```
[BAD]  Ask the user to paste a password, PIN, or code into chat.
[GOOD] Call fill_credential: FSB asks the user on the page for the PIN, or for the login when none is saved.
[GOOD] Ask the user to add the login on FSB's Vault page, then call fill_credential.
```

## When a fill fails

Every vault error carries its code and ends with a reminder never to ask for a secret in chat.

- `vault_locked` from `list_credentials` or `list_payment_methods`: the list tools never ask for the PIN. Call `fill_credential`, or `use_payment_method` without `payment_method_id`, on the agent's tab instead; FSB asks for the PIN on the page. If a fill itself fails with `vault_locked`, FSB could not ask on that page: ask the user to unlock the vault on FSB's Vault page, then retry once.
- `vault_unlock_throttled` or `vault_bad_pin`: too many wrong PINs paused unlocking. Do not retry now; tell the user.
- `vault_unavailable` or `vault_storage_error`: FSB could not open its vault. Tell the user; the Vault page shows what is wrong. Do not retry in a loop.
- `vault_sheet_open`: FSB is asking the user on that tab. Wait for the pending vault call; do not click, type, or take screenshots there meanwhile.
- `credential_not_found`: nothing is saved for the site, and FSB could not ask on the page. Tell the user; they can sign in on the page themselves or add the login on FSB's Vault page, then call `fill_credential` again. Do not type credentials yourself.
- `credential_not_provided`: the user declined or did not answer the on-page sheet. Do not call `fill_credential` again on your own; ask the user how they want to continue.
- `multiple_credentials`: pass one candidate's id as `credential_id` (see rule 1).
- `credential_needs_https`: the login is saved for https and the page is http. Do not retry on this page.
- `credential_domain_mismatch`: the `credential_id` you passed is not saved for this site. Call `list_credentials` and pass a matching id, or call `fill_credential` without one.
- `payment_not_approved`: the user declined or did not answer FSB's card prompt. Do not retry the fill, and do not fill the card any other way; ask the user how to continue. With `reason: "sheet_unavailable"`, FSB could not show its prompt: check that the checkout has loaded (`read_page`), then try once more.
- `payments_disabled`: saved cards are turned off in FSB. Do not retry; the user can turn on Enable Saved Payment Methods on the Vault page, or enter the card themselves.
- `payment_method_not_found`: that card is not in the vault. Call `list_payment_methods`, or call `use_payment_method` without `payment_method_id` so the user chooses. With `reason: "no_cards"`, no card is saved at all. With `reason: "legacy_waiting"`, the user's cards are still in an earlier FSB version's vault: tell the user they can move them in on FSB's Vault page.
- `card_requires_https`: cards fill only on https pages. Do not retry on this page.
- `page_changed` or `merchant_changed`: the tab moved to another site before the fill, and nothing was filled. Check with `read_page`, and call again only if the tab is on the site the user meant. With `reason: "fields_changed"`, the sign-in form redrew while FSB filled it: let the page settle, then call again.
- `fill_failed` with `reason: "no_login_fields"`: the page shows no sign-in field. Go to the sign-in page or open its form, then call again. With `reason: "needs_person"`: the step needs the user (see `needsPerson` under rule 1); do not retry. With `reason: "nothing_to_fill"`: the saved login holds nothing this page asks for (see `unfilled`); a code sent by SMS or email comes from the user or their inbox.

Tool arguments and chat history can persist in the host. Use the vault tools for the fill,
then verify the signed-in heading or checkout state without reading secret fields.

See [Tab ownership](multi-agent-contract.md) for choosing the tab that receives the fill.
