# 0009. Secret input on a web page goes in an extension frame, never in the page or a shadow root

- Status: Accepted
- Date: 2026-11-24

Accepted: the credential sheet shipped with pull request #172, merged into pull request #173 (branch `while-we-were-here`).

## Context and problem statement

When an agent asks FSB to sign in and nothing is saved in the FSB vault, FSB has to let the person type a login on the page. The person must be able to do that without the page, its scripts or its session recorders seeing the keystrokes.

## Considered options

1. Fields inside an extension iframe (a web-accessible extension page), hosted in a closed shadow root promoted to the top layer.
2. Plain fields inside the overlay's closed shadow root.
3. Ask in the side panel only.

## Decision outcome

Chosen option 1. In a Chromium test, every key typed into an input inside a closed shadow root reached a listener on the page, even though the shadow root read as null. Keys typed into an extension frame reached nothing. Option 3 fails when the side panel is closed. Over MCP the side panel is usually closed, which today causes a two-minute wait.

## Consequences

- **Nonce.** The frame gets its nonce by `postMessage` to the extension origin, never in its URL. Pages can read iframe URLs from their resource-timing entries.
- **Values.** Typed values travel on a dedicated `chrome.runtime` port, not `runtime.sendMessage`, which would reach every extension context.
- **The sheet.** It pauses when the page takes focus. Sign-in stays off unless the sheet is fully visible. The site name comes from the tab URL, never from page text.
- **Values never shown.** No secret value is shown in any FSB surface, except by Show on the Vault page ([0020](0020-vault-page-show-after-pin.md)).
- **The PIN and card approval.** For the same reason, the vault's PIN and the approval of a card fill are asked in this frame too when an MCP client fills, since the side panel is usually closed then. Autopilot, and MCP servers too old to wait for the frame, ask in the side panel.
- **Scope.** The full rules are in [../surfaces/vault.md](../surfaces/vault.md).

## Evidence

- [extension/ui/credential-sheet.html](../../extension/ui/credential-sheet.html), [extension/content/vault-pill.js](../../extension/content/vault-pill.js) (pull request #172)
- The earlier vault design canvas, version 1795515086-6b34, boards CredWhere and Security (see [../sources.md](../sources.md))
