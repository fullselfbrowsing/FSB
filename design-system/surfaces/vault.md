# 1Password vault

Status: current. 1Password replaced FSB's own vault in PR #172, merged into PR #173 (extension 0.9.99).

## What it is

FSB keeps no passwords or cards of its own. Logins and credit cards stay in the user's 1Password, and FSB reads one item at fill time through the FSB local server. PR #172 built this and was merged into PR #173. It replaced the control panel's separate Passwords and Payments sections and FSB's own PIN-locked vault in [`secure-config.js`](../../extension/config/secure-config.js), which now only decrypts once to move old items into 1Password.

| Surface | Where | Palette | Shown |
|---|---|---|---|
| Vault page | `#vault` in `extension/ui/control_panel.html`; `extension/ui/vault-page.js`; `extension/vault/vault-io-page.js`; `.vault-*`, `.credential-*`, `.payment-*` and `.pin-*` in `options.css` | product | in the control panel |
| Side panel prompts | `showLoginPrompt`, the card check sheet and `vaultRowSpec` in `extension/ui/sidepanel.js`; `.vp` in `sidepanel.css` | product | autopilot only |
| Vault pill | `extension/content/vault-pill.js` (`.op-*`) | overlay | fills from the FSB vault over MCP |
| Credential sheet | `extension/ui/credential-sheet.html`, `.css`, `.js` (`.os-*`, `.cx-*`) | overlay black | over MCP: to unlock the FSB vault, to type a login when none is saved, to choose a PIN when that first login is saved, and to approve a card fill |

### How secrets move

These rules outlast any layout. [Decision 0009](../decisions/0009-secret-input-in-extension-frame.md) records the input rule.

1. **One path, one machine.** Logins and cards live in the FSB vault, a KeePass (KDBX 4) database that the extension's service worker keeps in its own IndexedDB (`extension/vault/vault-service.js`). A value goes from there to the content script that types it into one page field, for MCP and autopilot alike.
2. **The agent gets metadata.** Ids, titles, usernames, saved sites, card brand and last 4; `list_payment_methods` also returns the cardholder name and expiry (`mcp/src/tools/vault.ts`). Never a password, a one-time code, a card number, a security code or the service-account token. Only the CLI writes that token, to `~/.fsb/onepassword.json` with owner-only permissions, and it never crosses the bridge (`mcp/src/onepassword/config.ts`).
3. **Vaults.** FSB reads every vault the sign-in can see except transfer vaults, unless the user limits it (`vaultScope` `all` or `listed`). New logins save to the Personal vault unless the user picks another vault or "Do not save" (`pickPersonalSaveVault`).
4. **The site comes from the tab.** `tabSite` reads `chrome.tabs.get`, never a tool argument or page text; `fill_credential` ignores its `domain` parameter. The label shown is the host, plus the scheme when the page is not https.
5. **The origin is checked three times:** before the 1Password call, after it (`sameOrigin`), and in the page, where `fillOriginRefusal` in `extension/content/actions.js` compares `location.origin` with `expectedOrigin`. A tab that moved gets nothing.
6. **https stays https.** A login saved for https is never released to an http page (`websiteMatch` in `mcp/src/onepassword/domain-match.ts`, error `credential_needs_https`). Cards are read and filled only on https (`card_requires_https`).
7. **Shared hosts are separate sites.** Each customer of github.io, vercel.app, pages.dev and the rest of `PUBLIC_SUFFIXES` is its own site. 1Password's own rules apply: `AnywhereOnWebsite`, `ExactDomain`, `Never`.
8. **No guessing.** Several matches return candidates (id, title, username) instead of a fill (`multiple_credentials`).
9. **Nothing is submitted for you.** `fillCredentialFields` and `fillPaymentFields` type the values and stop.
10. **Cards ask first.** FSB asks the user before a card from the FSB vault is read (`extension/vault/vault-fill.js`). Over MCP, from a server that sends `vaultProtocol` 2, it asks on the page, in the credential sheet's card mode: the merchant and the card, or the saved cards to choose from when the agent named none (`payment_method_id` is optional then), with a locked vault's PIN in the same step. Fill card takes no click for 700ms after the card shows, in the sheet and in the worker (`CARD_ARM_MS`). An unknown card, or no card saved, is answered at once with no sheet; a page that cannot show the sheet gets `payment_not_approved` with reason `sheet_unavailable`. An older server must name the card, and FSB asks in its side panel instead (`requestPaymentConfirmation`): one prompt at a time, its request id echoed, two minutes at most, answered only by the side panel itself. Without a `{ shown: true }` reply it settles at once as `sidepanel_unavailable`. Enable Saved Payment Methods gates both card tools (`payments_disabled`), and the pill says so when a vault exists. Autopilot has its own card tools, `list_payment_methods` and `fill_payment_method` (`AUTOPILOT_VAULT_TOOLS` in `extension/ai/tool-definitions.js`). They stay out of `TOOL_REGISTRY`, which the MCP server registers wholesale, so MCP clients keep `vault.ts`. When the vault is locked, they ask the side panel for the PIN first, in the same kind of prompt, and the worker then checks the vault's own status. A prompt names its run, and it goes away when that run ends. A run that has stopped gets no new prompt, and an approval that arrives after the run stopped fills nothing. With no vault at all, listing cards is an empty success whatever the switch says, since there is no card for it to keep back.
11. **Secret input only in an extension frame**, never in page DOM or a shadow root. In a Chromium test, keys typed into a closed shadow root reached page listeners; keys typed into an extension frame reached nothing.
12. **The nonce goes by postMessage.** On load, the pill posts `{ fsbCredentialSheet: 'hello', requestId, nonce }` to the frame's own origin. It never goes in the frame URL, which the page can read from its resource-timing entries. The page can post hellos too, so the frame tries each one in turn (up to 8 waiting), and when every one was refused it asks the pill (`'again'`), which says hello again up to 10 times.
13. **PINs and typed values ride a dedicated port.** The sheet sends a PIN once it is complete and a login once on Sign in, over `chrome.runtime.connect({ name: 'fsb-credential-sheet' })`, then clears its fields. The worker (`extension/vault/vault-fill.js`) accepts the port only from the sheet URL, in a subframe of the asking tab, with the nonce (`sheetSenderOk`); a forged hello gets `refused`. A login typed before the vault exists waits in the worker only until the PIN step ends.
14. **No secret value is shown, except by Show on the Vault page.** Every surface shows titles, usernames, sites and last 4 only. The sheet's eye button reveals only what the person is typing. On the Vault page, Show asks for the PIN again and shows one saved value as text for about 10 seconds: never in an attribute, never copied to the clipboard, and gone at once when the section is left.
15. **Nobody acts on the sheet for the user.** While it asks on a tab, tools that could click, type or take a screenshot there get `vault_sheet_open` (`sheetGuard`): every manual tool that is not read-only, and `capture_screenshot`, judged by the tool a wire verb names (`cdpCaptureScreenshot` is `capture_screenshot`); `run_task`; and `invoke_capability` for a capability that writes. Read-only tools and other tabs are left alone. `replay_session` only asks for approval in the side panel, so the person starts any replay.
16. **Filled secrets read as `[hidden]`.** Passwords, one-time codes, card numbers and security codes FSB filled, and every password box, read as `[hidden]` in FSB's own page reads (`readableValue` in `extension/content/utils.js`): values, and the attributes and HTML that snapshots and the page context copy, since pages such as React ones mirror what is typed into a field's `value` attribute (`readableAttribute`, `secretSafeOuterHTML`), plus `get_text`, `get_attribute` and triggers. Filled code, card-number and security-code fields are drawn as dots (`-webkit-text-security`). The page's own scripts, and `execute_js`, can still read them.

## Palette and tokens

- **On the page, the overlay family** ([decision 0003](../decisions/0003-overlay-accent-ff8c00.md)). The pill body is `#000000` with `#f1f5f9` text, radius 18 (20 while asking), and a 1px ring whose colour gives the meaning:

| Tone class | Means | Ring (drawn) | `--c1` (declared) |
|---|---|---|---|
| `.op.vault` | working with 1Password | white at 26% | `#e4e4e7` |
| `.op.ask` | needs you | orange at 60% | `#ff8c00` |
| `.op.guard` | refused on purpose | amber at 65% | `#f5a524` |
| `.op.err` | broken | red at 55% | `#f87171` |
| `.op.done` | done | green at 55% | `#34d399` |
| no tone | cancelled | orange at 32% | `#ff8c00` |

- **Pill details.** Filled-field chips are green (`.op-chip.ok`, text `#6ee7b7`). The track sweeps `#ff8c00` to `#ff6600`, or white in the vault tone.
- **Credential sheet.** On the pill's black: fields white at 6%, a focused field's border orange at 60%, the primary `.os-btn.go` `#ff7a1a`, focus outlines `#ffb45c`, warnings and an http site in `#fbbf24`.
- **Vault page.** The product palette through the `options.css` aliases (`--primary-color`, `--bg-secondary`, `--border-color`, `--text-*`), which come from [`product-surface.css`](../tokens/product-surface.css). The status pill is the panel's `.sync-status-pill`, `data-state` `connected`, `connecting` or `disconnected`.
- **Side panel.** `.vp` declares its own palette. Light: `--orange: #ff6b35`, `--ok: #0b7a54`, `--warn: #9a5a00`, `--err: #c23a3a`. Dark: `#34d399`, `#f5a524`, `#f87171`, and `--vault: #e4e4e7`.
- **No tokens yet.** [`overlay.css`](../tokens/overlay.css) mirrors only `visual-feedback.js`; the pill and the sheet have no `--fsb-ov-*` names yet.
- **Type.** The system stack, with the platform monospace stack of [0012](../decisions/0012-platform-mono-for-technical-text.md) for the agent name, timer and chips, and a wordmark of Poppins F and S with a drawn B at 0.68em. `@font-face` inside a shadow root is ignored, so the pill fetches the two Poppins files and registers `fsb-vault-poppins` on the document from their bytes, which works under any page `font-src` policy (`loadFonts`). The monospace text needs no web font. The side panel's `.vp` sets `--vp-mono` to `--fsb-font-mono`, and the Vault page's flow labels use `--fsb-font-mono` directly.

## Anatomy

- **Vault pill.** Host `<fsb-vault-pill>`, `data-fsb-overlay="vault-pill"`, full-viewport, closed shadow root, top layer with a `z-index: 2147483647` fallback. Only the top frame draws it (the `vaultPill` case in `extension/content/messaging.js`). While it is up, `suppressProgress` sets `visibility: hidden` on `#fsb-progress-host`, which since PR #173 hosts the [status pill](overlays.md).
  - `.op` sits 16px from the top and right. Width by mode: seed 56, head 176, text 248, vault 272, wide 304 (more than three chips), ask 300. The height is measured from the content.
  - `.op-top`, 36px tall: wordmark, divider, the MCP client's name, a `M:SS` timer.
  - `.op-text`: the status, 12.5px on 17px.
  - `.op-meta`, 30px: a key icon and a "who" line (title · username, title · last 4, or "typed by you · not sent to $CLIENT$").
  - `.op-chips`: one per kind of field filled: Username, Password, Code, Number, Expiry, CVC, Name.
  - `.op-track`: a 2px sweep along the bottom.
  - `.op-frame`: the sheet's iframe, 300 wide; the frame reports its height, clamped to 80–640.
  - `.dim`: a page wash, `rgba(20, 18, 14, 0.18)`, while asking.
- **Credential sheet.** `#sheet` stays hidden until the worker sends `init`, so a page that embeds the frame itself sees nothing.
  - Every field, button and link is 44px tall. The eye button and the save switch draw smaller, over 44px squares that take the click.
  - Unlock mode: "Unlock your FSB vault"; the site row; one masked numeric PIN field as long as the PIN; "Use the PIN from your old FSB vault" when FSB 0.9.95's vault waits and there is no vault yet; "It stays unlocked until you close the browser."; Cancel and Unlock; "Type it here instead" (logins only) and "Forgot PIN?", which opens the Vault page.
  - Type mode: "Sign in"; the site row (lock and host); "Email or username" and "Password" with an eye button; the "Save to FSB vault" switch, or "Not saved · your FSB vault is locked" with "Unlock your FSB vault instead"; Cancel and Sign in.
  - Create mode, after a typed login was filled with no vault yet: "Save this login?"; the site row; "Choose a 6-digit PIN for your FSB vault. FSB asks for it once each time you open the browser."; two masked PIN fields (Choose a PIN, Confirm PIN); "PINs do not match"; Not now and Save.
  - Card mode, for a card fill over MCP: "Fill your card?"; the merchant row; then the card row (`.cx-card`: a brand mark, the title, "•••• 4242 · 08/28"), or "Choose a card" with one radio row per saved card (`.cx-pick`, nothing chosen when there are several; the list scrolls past five), or "No cards are saved in your FSB vault." with only Close; Decline and Fill card. When the vault is locked, the step starts with "Enter your FSB vault PIN to fill it" (or the old vault's PIN line), one masked PIN field, Unlock and "Forgot PIN?", and shows the card once the vault opens. The card rows add layout only: their colours come from the field box and the text.
- **Vault page** (`#vault`, run by `vault-page.js`, which calls FSB's own vault over the `fsb-vault` port through `vault/vault-page-client.js`):
  - The two switches, Enable Auto-Login and Enable Saved Payment Methods. Each shows a line when the first saved login or card turned it on.
  - The status card `#vaultPanel`, in seven states: checking; nothing to set up (Add login, Add card, Import .kdbx; the first save asks for a PIN); the old FSB vault waiting; locked (one masked PIN field, Forgot PIN, which resets); unlocked (Import .kdbx, Export .kdbx, Groups agents can use, Lock, Change PIN, Delete vault, and the idle lock, off by default); paused (a countdown); unavailable (Try again, and Reset only when the vault file cannot be opened). It also holds the restore notice with Got it, a nudge to replace a 4-digit PIN or one kept from the old vault, and "Save a backup now".
  - "Bring over your old FSB vault": the old PIN, or its passphrase and then a new PIN, moves the entries in. Its report of what moved goes away with Lock or Delete vault, and an unlock that moves nothing more brings none back. A wrong-PIN pause holds this panel too, with its own countdown.
  - Three rule cards: Sign-in rules, Card fills, What agents see.
  - Items: Logins and Cards tabs with counts and search; Add, Edit, Delete and Show. Show asks for the PIN again and shows the value as text for 10 seconds, with no copy to the clipboard.
  - Dialogs: the login and card forms, whose edits start with the secret fields empty and keep what is saved; Choose a PIN (6 or 8 digits, typed twice); Change PIN; a confirm step for deletes and resets.
  - Import .kdbx (`vault/vault-io-page.js`): the file picker, then the database password and an optional key file; the file opens on the page, with Argon2 in a worker. Refusals are inline, each with its own copy (wrong password or key file, with the YubiKey note; not a KeePass file; Twofish, with how to switch; settings FSB can't read; key settings over FSB's limits; over 25 MB). The preview counts logins, cards, one-time codes and what FSB leaves alone, warns that agents see every imported login's title, site and username, says which of Auto-Login and Saved Payment Methods importing turns on (following the ticked groups, and counting the logins and cards agents may already use in the vault), and lists the groups agents may use as a checklist (`.vault-groups`; all but the Recycle Bin at first; a group turned off greys out the groups inside it). In a merge the top level's row reads "Not in a group, here or in your vault" and counts the vault's own top-level entries too, since its setting covers them. Each count is read out as "Entries: N". With no vault yet, Choose a PIN comes after the preview.
  - Export .kdbx: a 120-bit password FSB suggests (`.vault-passphrase`, text to write down, dashes included, with "I have saved this password"; no clipboard) or the person's own of 14 characters or more, an optional `.keyx`, and the PIN again. The file downloads as `FSB-vault-YYYY-MM-DD.kdbx`; the key file waits for its own button, since Chrome may hold back a second download nobody clicked. Closing the dialog before the key file is saved warns that the file never opens without it, and closing again leaves without it. The export counts as the last backup, and "Save a backup now" goes away, only once every file it brought is saved, and only for the newest export: each has its own id, so a page saving an export that another page has since replaced records nothing.
  - Groups agents can use: the same checklist, for the vault's groups. Changing it needs no PIN, as the two switches need none: whoever can use the unlocked Vault page can already add logins and cards and turn the switches on, so a PIN here would add a step without closing a gap.
  - Every PIN is typed in one masked numeric field, 44px tall (`createPinInput` in `pin-input.js`).
- **Side panel** (autopilot): "Unlock your FSB vault" when the vault is locked (one masked PIN field, Unlock, "Type it instead", Skip; "Use the PIN from your old FSB vault" for FSB 0.9.95's PIN), "Which account?" when several logins match, a typed "Sign in" form with "Save to FSB vault", "Save this login?" with a new 6-digit PIN typed twice when there is no vault yet, the "Fill your card?" sheet (first a PIN step, "Enter your vault PIN to fill it", when the vault is locked; "Unlock your FSB vault" with "Enter your vault PIN to see your saved cards" when the PIN is asked only to list them), "Bring over your old logins?" when the vault is open but FSB 0.9.95's vault may still hold the site's login, and one result row per outcome, in the conversation of the run it belongs to; row buttons are 44px tall. The PIN goes to the vault over the `fsb-vault` port and a typed login to the worker over `fsb-login-answer`, never `chrome.runtime.sendMessage`.

## States

**Vault pill** (`viewFor` in `vault-pill.js`; `vault-fill.js` sends each phase)

| Phase | Shows | Tone | Leaves |
|---|---|---|---|
| `checking` | "Checking your FSB vault" and the site | vault | at the next phase |
| `signing_vault`, then `filled_vault` | "Signing in" and chips, then "Filled from your FSB vault" | vault, then done | 3000ms after done |
| `filled_code` | "Entering the code", then "Filled from your FSB vault" | vault, then done | 3000ms |
| `filling_card`, then `card_filled` | "Filling card" and chips, then "Card filled · review and pay" | vault, then done | 3000ms |
| `ask` | the credential sheet; the page dims | ask | on an answer, a closed frame, or after 120000ms in one step (`STEP_TIMEOUT_MS`) or 240000ms in all (`ASK_LIFETIME_MS`); a card's PIN and its approval are a step each |
| `signing_typed`, then `filled_saved` or `filled_not_saved` | "Signing in", "typed by you · not sent to $CLIENT$", then "Filled · saved to your FSB vault" or "Filled · not saved" | vault, then done | 3000ms |
| `several` | "$COUNT$ logins match · $CLIENT$ will ask you" | ask | 4000ms |
| `not_https`, `card_needs_https` | "Not filled · page isn't https", "Not filled · cards need https" | guard | 4000ms |
| `page_changed` | "Page changed · nothing filled" | guard | 4000ms |
| `vault_locked` | "Your FSB vault is locked", "unlock it in FSB", no track | guard | 4000ms |
| `vault_error` | "Can't open your FSB vault" | err | 4000ms |
| `cancelled` | "Cancelled · nothing filled" | none | 2600ms |
| `declined` | "Declined · nothing filled", after Decline in the card mode | none | 2600ms |
| `payments_off` | "Not filled · saved cards are off" | guard | 4000ms |
| `no_cards` | "Not filled · no cards saved" | guard | 4000ms |

- **Sheet.** Unlock, Sign in and Save stay off until their fields are complete, and while the sheet is covered, paused or waiting on the worker. Fill card stays off until a card is chosen and 700ms have passed since it showed, counted again after the sheet was covered or paused. When the page takes focus, "Paused · click to keep typing" covers the sheet. "Partly covered by the page" shows while something overlaps it. A wrong PIN shows "Wrong PIN · tries left: $COUNT$"; after five, "Too many tries · wait $SECONDS$ s" counts down with the field off.
- **Vault page card** (`VAULT_VIEWS` in `options.js`). Connected: "Logged in", or "Connected" for a service account. Connecting: "Waiting for approval", "Waiting for you", "Locked", "Declined", "Not paired", "Rate limited". Disconnected: "Not connected", "Not available", "Not reachable", "Sign-in failed", "Update needed". Each state has its own line, body and action. Disconnect always asks first (`disconnectOnePassword`); for a service account the question adds that the saved token is deleted and reconnecting needs the terminal.
- **Side panel rows** (`vaultRowSpec`): "Signed in from your vault", "Signed in on $DOMAIN$" with "Saved to your vault" or "Not saved", "Skipped the sign-in", "Card filled on $DOMAIN$", "You declined the card fill" and "The card fill timed out" with "Nothing was read from your vault.", "Not filled on $DOMAIN$", "Page changed, nothing filled", "Your vault is locked" with "Open Vault settings", and "Saved cards are off" with "Turn on Enable Saved Payment Methods on the Vault page." and the same button.

## Motion

- **Pill intro.** The seed shows at once, the head at 380ms, and the latest state lands at 900ms. A phase that arrives during the intro becomes the landing state.
- **Pill morph.** Width and height take 0.52s on `cubic-bezier(0.5, 0, 0.15, 1.22)`, the status pill's growing curve; the ring 0.4s; opacity 0.26s.
- **Follow-up view.** The green "Filled" line lands 1100ms after its chips.
- **Exit.** A fade with a 14px lift and scale 0.4; the host is removed 620ms later and the status pill shows again.
- **Loops.** The track sweeps every 1.2s; content rises in over 0.42s (`fvIn`).
- **Side panel.** Fill card arms after 700ms, and a 2:00 countdown drains over 120000ms (`VP_PAYMENT_LIMIT_MS`).
- **Sheet.** Fill card arms 700ms after the card shows (`CARD_ARM_MS`); the step's two minutes run in the worker, and the pill's timer counts up as for every ask.
- **Vault page.** The path drawing pings and flows every 1.6s (`vxPing`, `vxFlow`); the move bar sweeps every 1.4s (`vxBusy`).
- **Reduced motion.** The pill drops its transitions and the rise-in; the sheet drops its rise-in and pause animation; the side panel drops `vpIn` and the sheet's slide; the Vault page stops the ping, flow and busy bar. Gaps are under Known issues.

## Copy and i18n

- **Helper.** The pill's lines go through `ov()` with the `entry_vault_*` keys, in all eight catalogs. The sheet uses `data-i18n` and `data-i18n-attr`, and the Vault page's PIN lines (`panel_*`) for its errors.
- **Gates.** [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs) has `vault-pill.js`, `credential-sheet.html` and `credential-sheet.js` in `SCOPE`. `verify-extension-i18n.mjs` has `KeePassXC`, `KeePass`, `KDBX`, `.kdbx` and `.keyx` in `PROTECTED`, so they stay as written in every locale.
- **Identifiers.** Font families registered from a content script are kebab-case (`fsb-vault-poppins`), so the gate does not read them as copy.
- **Names.** `$CLIENT$` is the MCP client's label from the tab's visual session (`_visualClientLabel` in `mcp-bridge-client.js`); with none, the copy says "your agent". The site row is `translate="no"`.
- **Voice.** One short line, then a middle dot and the reason: "Not filled · page isn't https". Say what did not happen: "nothing filled", "not saved". Paying stays with the person: "Card filled · review and pay".

## Accessibility

- **The pill is announced.** `role="status"` with `aria-live="polite"`, or `role="dialog"` while asking; named "FSB"; not `aria-hidden`, unlike the [in-page overlays](overlays.md).
- **The sheet.** A complete PIN is sent at once, and Enter after it sends nothing more. In the card mode, focus starts on Decline (on the PIN field while the vault is locked), so Enter never fills a card; the card list is a radio group named by "Choose a card"; Escape declines. Enter in the username moves to the password, and Enter there signs in. The save switch is a button with `aria-pressed`. The eye button is named "Show password" or "Hide password". Buttons, the eye, the switch and the links show a 2px `#ffb45c` focus outline; a focused field gets an orange border.
- **Covered or distracted.** Sign in stays off unless the sheet is fully visible (`IntersectionObserver` with `trackVisibility` and a 100ms delay), and typing pauses when the page takes focus (the window `blur` listener).
- **A real prompt is provable.** While the sheet asks, the toolbar icon shows its `ask` state, an orange inset ring and key dot (`drawAskBadge` in `extension/utils/action-icon.js`), which no page can draw. It outranks every other icon motion (`RANK` `ask: 5`), and its ring follows the rounded tile (`tilePath`) like every other state.
- **Not colour alone.** Every tone also changes the text.
- **Side panel.** The card sheet is `role="dialog"` with `aria-modal="true"`, and Fill card ignores clicks for its first 700ms. Focus starts on Decline, or on the PIN field in the PIN step, and Escape declines without stopping the run.

## Tests that pin it

These pin it:

- `tests/vault-credential-sheet.test.js`: the sheet port is refused for a wrong nonce, the top frame, another tab, another extension page or another extension; a second frame cannot take a bound request; unlock, wrong PINs and the pause; type, save and the create step; cancel, a closed frame, each step's timeout and a replacement ask end cleanly; the frame's masked PIN fields send once; the card mode's card row, list, empty state, PIN step and arming; every phase the worker sends has a pill view.
- `tests/vault-fill.test.js`: fills are origin-pinned and results carry no value; the sheet opens only with `vaultProtocol` 2; one-time codes; the card switch; under `vaultProtocol` 2 the sheet's card mode approves before the card is read (the named card or the user's choice, the PIN in the same step, Fill card refused in its first 700ms, decline, timeout, a closed or replaced ask, a tab that moves); an older server must name the card and is asked in the side panel; `use_payment_method` in the bridge.
- `tests/vault-read-guard.test.js`: filled secrets read as `[hidden]` and are drawn as dots; `vault_sheet_open`.
- `tests/vault-mcp-errors.test.js`: the guidance an agent reads for each vault code, and what FSB 0.9.95 sent.
- `tests/vault-autopilot-login.test.js`: autopilot sign-in from the vault: one lookup per login page, which never guesses between logins; a locked vault unlocks in the side panel over the `fsb-vault` port, then fills; with Auto-Login on, a typed save makes the vault when there is none (a fresh install stores Auto-Login off, so the hook does not run there, and the first save comes from the Vault page or an MCP fill); `BrowserSkipAutoSubmit`; no PIN, password or typed value in a runtime message; the side panel's unlock and create steps.
- `tests/vault-autopilot-cards.test.js`: autopilot's card tools reach the model but no MCP surface; the card switch and https; the side panel approves before the card is read; decline, timeout and a closed side panel; a locked vault unlocks in the side panel over the `fsb-vault` port; a stopped run fills nothing and gets no prompt; a tab that moves after the approval gets nothing; with no vault, an empty list; refusals in whole sentences; no card number, security code or PIN in a result, message, row or log.
- `tests/onepassword-broker.test.js`: site matching, vault scope, secret projection, card gating, saving, sign-in failure reasons.
- `tests/vault-list-state.test.js`: metadata-only lists. `tests/secure-config-credential-vault.test.js`: the old vault still decrypts once for the move, then is erased.
- `tests/action-icon-behavior.test.js`: the icon's fifth state, `ask`.
- The copy and i18n gates above.

## Known issues

1. **The tone colour is never drawn.** Each tone sets `--c1`, but nothing reads it; only the ring shows the state.
2. **Reduced motion still moves.** The track keeps sweeping, slowed to 2.4s.
3. **The pill blocks clicks.** `.op` takes pointer events in every mode, so even a status line covers the page's top-right corner. The status pill is click-through except its Stop button (`.pl-stop`).
4. **A fourth orange.** The sheet's primary button is `#ff7a1a`, in neither the product nor the overlay family.
5. **Two field heights in the side panel.** Its PIN boxes are 44px tall, set inline, while the typed form's username and password boxes keep `.sp-field .box` at 42px; sidepanel.css is pinned by hash.
6. **The Vault page says less than the tool returns.** Its "What agents see" card lists titles, usernames, sites and last four digits; `list_payment_methods` also returns the cardholder name and expiry. `skills/fsb/references/vault-boundary.md` already says so.
7. **Names and labels.** The frame's title is "FSB". The sheet's fields have only an `aria-label` and a placeholder, no visible label.
8. **Page-local palettes.** `.vp` and the `.vx-tag` literals (`#047857`, `#b45309`) fork the product tokens, and the credential sheet's colours are all literals; the style-literal ratchet counts them. They predate decisions [0014](../decisions/0014-product-status-colours-one-per-role.md)–[0018](../decisions/0018-brand-orange-transparencies-four-steps.md): `.vp` keeps its own red, green and amber (`#c23a3a`, `#0b7a54`, `#9a5a00`; dark `#f87171`, `#34d399`, `#f5a524`) and orange `#ff6b35` at 12%. Folding them in is a visible change with contrast trade-offs, so it waits for the owner's call.
9. **Weight.** `fsb-vault-poppins` registers the Poppins 100 file as weight 200.
10. **Covering check.** Where `isVisible` is not supported, the check falls back to plain intersection.
11. **Logins FSB 0.9.95 kept without a PIN are typed again.** With no vault yet, a fill on a site whose old login FSB could read still shows the type sheet. Saving the typed login makes the vault and brings the old logins over; Cancel leaves them for the Vault page.
12. **A page can hold the sheet off.** A page that keeps posting hellos of its own can keep the frame from connecting until the step's time runs out. Nothing it posts is accepted.

## Sources

- The code: [`vault-pill.js`](../../extension/content/vault-pill.js); [`credential-sheet.html`](../../extension/ui/credential-sheet.html), [`.css`](../../extension/ui/credential-sheet.css) and [`.js`](../../extension/ui/credential-sheet.js); [`vault-fill.js`](../../extension/vault/vault-fill.js); [`vault-service.js`](../../extension/vault/vault-service.js); [`background.js`](../../extension/background.js) (the login detection hook, `fsbServeLoginAnswerPort`); [`actions.js`](../../extension/content/actions.js) (`fillOriginRefusal`, `guardFilled`); [`utils.js`](../../extension/content/utils.js) (`readableValue`); [`messaging.js`](../../extension/content/messaging.js) (`vaultPill`); [`mcp-bridge-client.js`](../../extension/ws/mcp-bridge-client.js) (`_vaultPillHooks`); [`control_panel.html`](../../extension/ui/control_panel.html) (`#vault`), [`options.css`](../../extension/ui/options.css) and [`options.js`](../../extension/ui/options.js); [`sidepanel.js`](../../extension/ui/sidepanel.js) and [`sidepanel.css`](../../extension/ui/sidepanel.css); [`action-icon.js`](../../extension/utils/action-icon.js) (`ask`, `TILES`, `tilePath`, `RANK`, `getMotion`); [`domain-match.ts`](../../mcp/src/onepassword/domain-match.ts), [`broker.ts`](../../mcp/src/onepassword/broker.ts) and [`config.ts`](../../mcp/src/onepassword/config.ts); [`vault.ts`](../../mcp/src/tools/vault.ts); [`vault-boundary.md`](../../skills/fsb/references/vault-boundary.md).
- First read on the PR #172 branch at `c3c162888`. The merged head is `ddc3d28ab` (merge `117472425` into PR #173). After the merge, the type, the `ask` ring and every known issue but the second were checked against the merged code.
- The "FSB · 1Password vault" design canvas ([sources.md](../sources.md)): Main, VaultStates, SidePanel, Overlay, OverlayStates, CredInput, CredWhere and Security. The Notes board reviews the PR and is not a source of rules. The canvas's mock data is personal and is not copied here.
- Related: [In-page overlays](overlays.md), decisions [0003](../decisions/0003-overlay-accent-ff8c00.md), [0006](../decisions/0006-overlays-in-shadow-dom-top-layer.md) and [0009](../decisions/0009-secret-input-in-extension-frame.md).
