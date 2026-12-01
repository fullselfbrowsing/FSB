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

Chosen option 1. The value is the secret, not the field, so a check of the value does not depend on what the page does with its DOM. The record lives in the service worker's memory for 30 minutes, until the tab closes or the vault is reset, and the scrub runs where results leave FSB (the MCP socket and its routes, autopilot's tool results and provider requests, replay records, logs). Screenshots draw matching fields as dots for the capture only, dot fields the page puts in while the picture is taken, take the picture again when one slipped through, and put the page back exactly, so a page's own styles are never lost and nothing stays dotted.

## Consequences

- **The words are exact.** FSB removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself (a short PIN only where it is a field's whole value); the page and its scripts can still read what is typed into it, and a script could transform a value before returning it. [vault.md](../surfaces/vault.md) rule 17, the MCP README, the skill's vault reference and the privacy policy say this.
- **Short values stay readable inside text.** A value of 3 to 5 characters is hidden only where it stands alone, as a whole string, in its own quotes (a snapshot's `= "737"`, an `execute_js` result's JSON) or as a bare number in JSON, so a price or an order number that contains a security code's digits reads as it is. A short value counts only on the tab it was filled on, or on every tab for a result tied to none, such as an MCP frame.
- **Cut values are found by their start.** FSB's own reads cut long field values (a snapshot to 37 characters, `type_text`'s `previousValue` to 20), so the scrub hides 6 characters or more of a long value's start where the text ends or an ellipsis follows.
- **Only content is rewritten.** Keys, an MCP frame's own id and type, and a provider request's tools, roles and ids are never touched, so a filled value that is a common word cannot break a schema or a frame.
- **Equal values are hidden too.** A page's own value that equals a filled one, such as a username that is the same as the password, reads as `[hidden]`; showing it would show the password.
- **What it does not find.** A filled value the user edited, a password FSB did not fill, a code split over one-digit boxes, a short value inside longer text, and anything a script encodes or splits before returning it.
- **No dots at fill time.** Fields FSB fills keep the page's own styling; the dots appear only while a screenshot is taken.
- **Nothing is followed in the page.** The content script keeps only a rule that remembers nothing: a field that looks secret now (a password box, or one the page draws as dots) reads as `[hidden]` in FSB's own page reads.

## Evidence

- [extension/vault/secret-registry.js](../../extension/vault/secret-registry.js) `note`, `noteFillMessage`, `scrub`, `maskForCapture`, `unmaskAfterCapture`, `attributeWriteRefusal`, `secretFieldsInPage`
- [extension/utils/screenshot-capture.js](../../extension/utils/screenshot-capture.js) `capture`
- [extension/ws/mcp-bridge-client.js](../../extension/ws/mcp-bridge-client.js) `_send`, `_handleExecuteAction`; [extension/ws/mcp-tool-dispatcher.js](../../extension/ws/mcp-tool-dispatcher.js) `mcpScrubSecretValues`; [extension/ai/tool-executor.js](../../extension/ai/tool-executor.js) `autopilotScrubbedResult`; [extension/ai/agent-loop.js](../../extension/ai/agent-loop.js) `_al_scrubSecrets`
- `tests/vault-read-guard.test.js`, which runs every probe page from the earlier review rounds against the value check
