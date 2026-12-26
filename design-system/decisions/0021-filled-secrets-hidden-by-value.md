# 0021. Filled secrets are hidden by their value, where tool output leaves FSB

- Status: Accepted
- Date: 2026-12-01

## Context and problem statement

After a vault fill, FSB has to keep the password, one-time code, card number or security code out of everything an agent or a model reads, and out of screenshots. The first guard decided what was secret by remembering the fields FSB filled and following them when a page changed them: a Show password button that swaps in a new field, Vue's `v-if`, a clone, a copy, a field that takes input while focused. Every review round found another page trick that carried a value past it, and each fix to follow one more case hid something it should not (a username equal to the password, a field that matched a short PIN by chance) or stripped a page's own `-webkit-text-security` dots. Following nodes could not converge.

## Considered options

1. Decide by value at the boundary: keep the values each fill types into a tab, and remove them from every string of every tool result and from screenshots, whichever node holds them.
2. Keep following nodes, with more cases.
3. Refuse every read on a tab after a fill.

## Decision outcome

Chosen option 1. The value is the secret, not the field, so a check of the value does not depend on what the page does with its DOM. The record lives in the service worker's memory until the tab closes or the vault is reset, and the scrub runs where results leave FSB (the MCP socket and its routes, autopilot's tool results and provider requests, replay records, logs). Screenshots draw matching fields and page text as dots for the capture only, dot fields and text the page puts in while the picture is taken, take the picture again when one slipped through, and put the page back exactly, or as the page restyled it meanwhile, so a page's own styles are never lost and nothing stays dotted.

## Consequences

- **The words are exact.** FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself, until the tab closes or the vault is reset; a security code or short PIN is hidden where it stands alone (a whole value, in quotes, or a JSON value), not where a script writes it into longer text. The page and its scripts can still read what is typed into it, and a script could transform a value before returning it. [vault.md](../surfaces/vault.md) rule 17, the MCP README, the skill's vault reference and the privacy policy say this.
- **Short values stay readable inside text.** A value of 3 to 5 characters is hidden only where it stands alone, as a whole string, in its own quotes (a snapshot's `= "737"`, an `execute_js` result's JSON) or as a bare number in JSON, so a price or an order number that contains a security code's digits reads as it is. A short value counts only on the tab it was filled on, or on every tab for a result tied to none, such as an MCP frame.
- **No time limit and no page check while the tab is open.** A fixed lifetime let a card number left on a checkout page come back in clear once it ran out. A page check that forgot what the page no longer showed did the same once the page showed it again: Back to a page Chrome kept, a checkout step that redraws its fields, a field that shows the last four until it is focused, all of which an agent can bring about with FSB's own `navigate` and `go_back`. So a value counts until its tab closes or the vault is reset, and the worker stays awake meanwhile. A long value also counts on other tabs for that long.
- **Values reach only pages of their own origin.** Each fill is noted with the origin it fills. A page call (the screenshot dots, the check after the picture, `set_attribute`'s refusal) carries the values filled into that tab on the origin its top frame shows now, and the long ones filled into another tab on that origin, to the document Chrome names as the top frame. A page of another origin is not called, so a password filled on one site never reaches another site's renderer. A value such a page shows is still scrubbed from what tools return, but a screenshot there does not dot it.
- **A selection in a filled value is hidden whole.** `select_text_range` can return any piece of a value its offsets pick, down to one character, which no rule about pieces could find. So the page sends the worker the whole text of the element it selected in, and the selection reads as `[hidden]` whenever that text shows a filled value, as `get_text` on that element would.
- **Only card numbers match with separators inside text.** A six-digit code matched with a space or hyphen between any two digits hid dates and timestamps, so a code is found inside text only as it is, and spaced only where it stands alone.
- **Cut values are found by their start.** FSB's own reads cut long field values (a snapshot to 37 characters, `type_text`'s `previousValue` to 20), so the scrub hides 6 characters or more of a long value's start where the text ends or an ellipsis follows.
- **Only content is rewritten.** Keys, an MCP frame's own id and type, and a provider request's tools, roles and ids are never touched, so a filled value that is a common word cannot break a schema or a frame.
- **Equal values are hidden too.** A page's own value that equals a filled one, such as a username that is the same as the password, reads as `[hidden]`; showing it would show the password.
- **What it does not find.** A filled value the user or an agent edited (an agent's own `press_key` or `type_text` that deletes or adds a character leaves the rest readable), a password FSB did not fill, a code split over one-digit boxes, a short value inside longer text, anything a script encodes or splits before returning it, a value a page draws as an image, on a canvas or in SVG, and, in screenshots, a value shown on a page of another origin than the one it was filled on.
- **No dots at fill time.** Fields FSB fills keep the page's own styling; the dots appear only while a screenshot is taken.
- **Nothing is followed in the page.** The content script keeps only a rule that remembers nothing: a field that looks secret now (a password box, or one the page draws as dots) reads as `[hidden]` in FSB's own page reads.

## Evidence

- [extension/vault/secret-registry.js](../../extension/vault/secret-registry.js) `note`, `noteFillMessage`, `scrub`, `scrubSelection`, `maskForCapture`, `unmaskAfterCapture`, `attributeWriteRefusal`, `secretFieldsInPage`
- [extension/utils/screenshot-capture.js](../../extension/utils/screenshot-capture.js) `capture`
- [extension/ws/mcp-bridge-client.js](../../extension/ws/mcp-bridge-client.js) `_send`, `_handleExecuteAction`; [extension/ws/mcp-tool-dispatcher.js](../../extension/ws/mcp-tool-dispatcher.js) `mcpScrubSecretValues`; [extension/ai/tool-executor.js](../../extension/ai/tool-executor.js) `autopilotScrubbedResult`; [extension/ai/loop-tools.js](../../extension/ai/loop-tools.js) `scrub` and [extension/ai/loop-provider.js](../../extension/ai/loop-provider.js) `scrubRequest` (they replaced `_al_scrubSecrets` in the old `agent-loop.js`)
- `tests/vault-read-guard.test.js`, which runs every probe page from the earlier review rounds against the value check
