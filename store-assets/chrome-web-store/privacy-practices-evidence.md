# Chrome Web Store Privacy Practices — Evidence

**Purpose:** in-repo source-of-truth documenting which checkboxes must be ticked on the Chrome Web Store Developer Dashboard Privacy Practices tab when v0.9.69 of FSB is published, with the justification for each choice and the verbatim Limited Use compliance statement. This file is referenced by the CI guard `scripts/verify-store-listing.mjs` and is the artifact the human publisher uses at publish time.

## Checkbox decisions

| Field on CWS Developer Dashboard                        | Action      | Justification |
| ------------------------------------------------------- | ----------- | ------------- |
| **Personally identifiable information**                 | **TICK**    | FSB generates a per-install UUID (`fsbInstallUuid`) which under the Chrome Web Store User Data FAQ counts as a regulated identification number even though it is never tied to a natural-person identity. We declare it transparently. |
| **Health information**                                  | DO NOT TICK | FSB never touches health data. |
| **Financial and payment information**                   | DO NOT TICK | Cards the user saves stay on the user's device, in the extension's encrypted vault: a KeePass (KDBX 4) database in the extension's own IndexedDB, encrypted with AES-256 under a random key that the user's PIN locks. FSB reads a card only to fill a checkout form after the user approves that fill, and never sends card data to FSB-operated infrastructure. The card number and security code never reach the model provider; when autopilot lists saved cards, the provider the user configured receives only each card's title, brand, last 4 digits, cardholder name, and expiry, as part of the task the user sent it. A `.kdbx` export is written only to a file the user chooses. |
| **Authentication information**                          | DO NOT TICK | From 1.1.0, API keys saved in the extension are encrypted locally with AES-256-GCM under a random key that cannot be exported ([decision 0075](../../design-system/decisions/0075-provider-keys-are-encrypted-where-they-are-saved.md)). Versions up to 1.0.0 saved them in `chrome.storage.local` without encryption, and the update encrypts them. They are never transmitted to FSB-operated infrastructure, only to the model provider the user configured. They are not part of the telemetry surface. Saved passwords and one-time-code keys stay in the same encrypted local vault and are used only to fill a sign-in form on the user's device. The vault PIN is never stored: it only unlocks the vault key (Argon2id, then AES-256-GCM), which is kept in memory-only session storage while the vault is unlocked. None of them is sent to FSB-operated infrastructure or the model provider. |
| **Personal communications**                             | DO NOT TICK | Prompts and instructions are not collected. With Complimentary Credits they pass through FSB's server to OpenRouter and are not stored or logged; see the note on Complimentary Credits below. |
| **Location**                                            | DO NOT TICK | No geolocation is collected. The request IP is hashed with a daily-rotating salt on the server for rate limiting and immediately discarded; plaintext IPs are never stored. |
| **Web history**                                         | DO NOT TICK | FSB never collects page URLs, hostnames, or any browsing history beyond ephemeral in-memory state needed to perform the current automation step. The telemetry pipeline carries zero URL data. |
| **User activity**                                       | DO NOT TICK | Mouse-movement and keystroke patterns are never sent off-device. Per-session token counts are aggregate numerical totals only, not behavioral activity logs. |
| **Website content**                                     | **TICK** from the release with Complimentary Credits | With an API key of the user's own, page content goes from the browser to the provider the user chose and never to FSB-operated infrastructure. With Complimentary Credits, the default of an install without a key, the page text a task needs passes through FSB's server to OpenRouter. The server stores and logs none of it, but the form asks what the extension handles, not only what is kept; see the note on Complimentary Credits below. |
| **Privacy Policy URL**                                  | SET to `https://full-selfbrowsing.com/privacy#telemetry-disclosure` | Anchor on the FSB website privacy page describing the telemetry surface in full. |
| **Limited Use certification**                           | **TICK**    | See Limited Use compliance statement below. The verbatim CWS-compliant phrasing is also rendered on the published privacy page (i18n IDs `@@PRIVACY_TELEMETRY_LIMITED_USE_*`). |

## Complimentary Credits

The code, the server and the records call them the trial. From the release with them ([decision 0071](../../design-system/decisions/0071-a-free-trial-is-the-default-provider.md)), an install without an API key runs tasks and voice input through FSB's server (`/api/trial`), which calls OpenRouter with FSB's key.

- **What passes through:** the user's instructions, the page text a task needs, the model's answers and the mic's audio. None of it is stored or logged by FSB's server.
- **What the server keeps:** a hash of a random trial ID, the time of the trial's first call, how much it has used and its request counts, for 400 days; monthly totals with no per-trial dimension; and for two days a count of new trials per hash of the request IP with a daily-rotating salt, never next to a trial ID.
- **What OpenRouter receives:** the content and FSB's key, without the trial ID or the IP address of the user.
- **What changes on the form:** the answer for Website content above. The owner decides the answers for Personal communications and User activity with this flow in view, and the privacy page has to carry the trial's disclosure before the build is submitted.

## Listening to one voice

A package that carries the speaker model (see the voice lock under the content security policy below) has the setting **Listen to**, under Voice Input in the Control Panel: Everyone, which is the default, Whoever starts, or Only me. A package without the model does not have it, and nothing here applies.

- **What it handles:** the mic's audio, which it compares with one voice on the user's computer. With **Whoever starts** that is the voice of the first sentence, held in memory until the talk ends. For **Only me** the user reads aloud until 20 seconds of their voice are heard, and nothing of that is sent.
- **What it keeps:** for **Only me**, 192 numbers that tell the user's voice from others, in `chrome.storage.local` (`voicePrint`), and the choice itself (`voiceListenTo`). No sound and no words. The numbers are encrypted with AES-256-GCM under a random key of their own, which cannot be exported and sits in the extension's IndexedDB. As with the API keys, that protects a copy of the settings, not a computer someone else controls. **Delete my voice** removes the numbers and the key.
- **What it sends:** nothing of its own. Neither the numbers nor how alike two voices are goes to FSB's server, to a provider, to telemetry or to an agent, and the extension's log holds how long and how loud a sentence was and the name of the verdict on it. The audio the setting lets through goes the way it goes without the setting.
- **What it does not claim:** it is a filter, not proof of who speaks. It opens neither the vault nor an account, and a recording of the voice can pass.
- **What the form asks:** it has no box that names voices or biometric data. The [user data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) wants disclosure also of data that never leaves the computer, and in the product itself for a use a person would not expect. The page **Your voice** in the Control Panel says what is kept, where, and that nothing read is sent, above the button that starts the recording. The privacy page has it at `#listen-to`, and the listing under "Data Collection". **Personally identifiable information** is ticked already; before the first package with the model is submitted, the owner decides whether that box is meant to cover a saved voice too.

## Content security policy: `'wasm-unsafe-eval'`

The manifest sets `content_security_policy.extension_pages` to `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`. That is Chrome's default policy for extension pages plus `'wasm-unsafe-eval'`, which is needed for two things, each a WebAssembly module inside the package.

- **The vault:** Argon2 key derivation, run by the vendored hash-wasm library (`extension/lib/argon2.min.js`, pinned with its npm integrity and sha256 in `extension/lib/vault-libs.json`). Argon2id turns the user's PIN into the key that unlocks the vault; Argon2 also opens KeePass databases the user imports that were saved with it, and protects the `.kdbx` exports the user makes. The module is inside that script.
- **The voice lock:** the model that tells the user's voice from others, run on the user's computer by Google's LiteRT.js (`extension/dist/voice/`, which the build copies from the npm package `@litertjs/core` at the exact version in `package.json`). It starts only when the user records their voice in the Control Panel, or talks to FSB with **Listen to** set to one voice. It uses the processor, not the graphics card, and sends nothing anywhere. A package built without the model file (`extension/assets/voice/`) has neither this module nor the setting.

Both modules are read from the package, so no code is fetched from a server and no remote code runs. Scripts still load only from the extension (`'self'`), and JavaScript `eval` and `new Function` stay blocked.

## Limited Use compliance statement (verbatim)

> "FSB's anonymous usage telemetry is used only to compute aggregate usage statistics displayed publicly at full-selfbrowsing.com/stats. The data is never sold, never shared with third parties, never used for advertising, and never used to train any machine-learning models. This commitment satisfies the Chrome Web Store's Limited Use requirement."

This exact phrasing appears in three places:
1. The published privacy page at `https://full-selfbrowsing.com/privacy#telemetry-disclosure` (i18n trans-unit `@@PRIVACY_TELEMETRY_LIMITED_USE_TEXT`).
2. The CWS listing-copy.md "Data Collection" section.
3. This evidence file (above).

No paraphrasing or word-by-word substitution of the "never sold / shared / used for advertising / used to train ML models" clause is permitted.

## Screenshots to capture at publish time

The human publisher should capture the following screenshots from the live CWS Developer Dashboard Privacy Practices tab once the form is filled but BEFORE submitting, and store them next to this file:

- `screenshots/privacy-01-data-types.png` — full "Single Purpose" / "What user data does your extension handle?" section showing the "Personally identifiable information" box ticked and all other Personal Data boxes unticked.
- `screenshots/privacy-02-data-use.png` — the "How will the collected data be used?" radio buttons showing only telemetry-aggregation-related uses ticked.
- `screenshots/privacy-03-policy-url.png` — the Privacy Policy URL field populated with `https://full-selfbrowsing.com/privacy#telemetry-disclosure`.
- `screenshots/privacy-04-limited-use.png` — the Limited Use certification checkbox in the ticked state.
- `screenshots/privacy-05-final-summary.png` — the final review/confirmation screen before submitting.

These screenshots provide an audit trail; the in-repo source-of-truth for what they should depict is the table above.

## Workflow at publish time

1. Open the Chrome Web Store Developer Dashboard for the FSB item.
2. Navigate to the Privacy Practices tab.
3. Tick **Personally identifiable information** under "What user data does your extension handle?".
4. Provide the Privacy Policy URL: `https://full-selfbrowsing.com/privacy#telemetry-disclosure`.
5. Tick the **Limited Use** certification.
6. Save the Privacy Practices tab.
7. Capture the five screenshots listed above and commit them into `store-assets/chrome-web-store/screenshots/`.
8. Submit the listing.

## Cross-references

- Privacy policy section: `showcase/angular/src/app/pages/privacy/privacy-page.component.html` (anchor `#telemetry-disclosure`).
- Listening to one voice: the same page (anchor `#listen-to`), and `extension/utils/voice-print-store.js`.
- CWS listing copy: `store-assets/chrome-web-store/listing-copy.md` (section "Data Collection").
- Backend opt-out + erasure endpoints: Phase 273 (`POST /api/telemetry/forget`, `Sec-GPC` header support).
- Extension toggle (kill switch): Phase 269 (Control Panel → Advanced Settings → "Send anonymous usage data").
- /stats publication: Phase 274 (`fsbtelemetry` service + showcase /stats page).
- CI guard for this document: `scripts/verify-store-listing.mjs`.

## Failure diagnostics

The separate failure receiver aggregates bounded labels and counts by release, kind of browser or device, install source (a store or a development copy) and UTC day for 90 days. The labels name the operation, whether Autopilot or a connected agent ran it, the stage at which it failed, how its target was named (by a selector, by a reference or by coordinates, never which), for `close_tab` whether closing the active tab was asked for, the cause and the recovery status. It bypasses application request logging, IP hashing and location enrichment. All it writes to the server's log is how many batches it refused in a minute, under a fixed word for the reason, with nothing from the request. Enterprise Mode, Global Privacy Control and either telemetry opt-out suppress diagnostics. Fly Proxy may retain client IP addresses in sampled troubleshooting traces for up to 60 days. [Fly infrastructure disclosure](https://fly.io/legal/security-questionnaire/)
