# FSB Chrome Extension

`extension/` is the unpacked Chrome extension package for FSB v0.9.99. Public users should install FSB from the Chrome Web Store so Chrome can apply release updates automatically. Load this directory only for local development or an urgent unreleased fix.

## Load Unpacked

1. Open `chrome://extensions` in Chrome or another Chromium browser.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the repository's `extension/` directory.
5. Pin FSB from Chrome's extensions menu.
6. Right-click the extension and choose **Open side panel**.

After code changes, reload the extension from `chrome://extensions` and refresh any open tabs so content scripts re-inject.

Copy the extension ID shown on `chrome://extensions` when pairing an unpacked build. Its ID can differ from the Chrome Web Store ID and can change if you reinstall it from another directory. Run `npx -y fsb-mcp-server@latest pair --reset` if `doctor` reports `ORIGIN_PIN_MISMATCH`, then pair the new installation. `doctor` also shows a persistent install instance ID, the extension version, and the normal-window count so you can identify which browser profile holds the bridge. One extension/profile attaches to the local bridge at a time; another profile may replace it. The MCP server and extension have independent version numbers.

In branded Chrome 137 and later, the `--load-extension` command-line flag no longer loads unpacked extensions. Use the **Load unpacked** button above. [Chrome for Testing and Chromium retain the flag](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY/m/S0ET5wPjCAAJ).

## Google Sheets Development

Google Sheets capabilities reuse an already signed-in, agent-owned spreadsheet tab. They require no Google Cloud client ID, consent prompt, token setup, or Sheets-specific MCP update. Reload the unpacked extension after changes, refresh the open Sheet, and reconnect the existing MCP bridge. See [Google Sheets signed-in session integration](../docs/google-sheets-api.md) for the bounded operation contract and UAT gates.

## Key Entry Points

| Path | Role |
|------|------|
| `manifest.json` | MV3 manifest, permissions, entry points, and web-accessible resources. |
| `background.js` | Service worker for sessions, model calls, MCP bridge handling, storage, and orchestration. |
| `canvas-interceptor.js` | MAIN-world content script loaded at `document_start`. |
| `content/` | DOM analysis, action execution, messaging, lifecycle, and visual feedback. |
| `ui/` | Popup, side panel, control panel (including the Vault page), the credential sheet FSB shows on pages, and shared UI behavior. |
| `ai/` | Provider integration, model discovery, tool registry, agent loop, transcripts, and state emitters. |
| `ws/` | Local MCP bridge client and MCP tool dispatcher. |
| `vault/` | The FSB vault: site matching, one-time codes, the KeePass (KDBX 4) engine, storage, the PIN and its key, the service-worker vault and fills, and the Vault page's import and export helpers. |
| `lib/` | Vendored libraries (including kdbxweb, hash-wasm's Argon2, and xmldom for the vault, listed in `lib/vault-libs.json`) plus memory and visualization subsystems. |
| `site-guides/` | Domain and category-specific automation guidance. |
| `config/` | Defaults, migration, and secure encrypted configuration. |
| `assets/` | Icons, logos, and screenshots. |

## Validation

Run from the repository root:

```bash
npm run validate:extension
npm test
```

`validate:extension` checks manifest sanity and JavaScript syntax across the extension tree. The Node test suite covers extension modules that can run outside Chrome, including analytics, costs, transcript storage, tool routing, MCP bridge contracts, and regression cases.

## Trigger Watchers

FSB can arm a reactive watch on one page element and report when a condition is met. MCP clients drive this through the `trigger`, `stop_trigger`, `get_trigger_status`, and `list_triggers` tools; the extension owns the watch lifecycle:

- **`live-observe`** runs an in-page mutation observer in the content script and reports changes without reloading the tab.
- **`refresh-poll`** reloads the owned tab in the background, reads the selector once the page is ready, and coalesces same-tab due watches into a single reload.
- Watches persist in `chrome.storage` and re-arm after MV3 service-worker eviction; they clean up on TTL expiry, tab close, explicit stop, timeout, or owner release.
- Conditions support `changed`, `threshold`, `delta_percent`, `equals`, `contains`, `regex`, and compound AND/OR, with hysteresis on numeric edges. A watch moves through the statuses `armed`, `needs_attention`, `blocked`, `fired`, `timed_out`, and `stopped`.
- Concurrency is bounded by `fsbTriggerCap` in the control panel (default 8, range 1–64). Armed and attention states count toward the cap; terminal states do not.

Triggers are local and notify-only: the browser and extension must stay open, and FSB sends no desktop/email/SMS push. See the [MCP server README](../mcp/README.md#trigger-watchers) for the full tool contract.

## Debugging

- Inspect the service worker from `chrome://extensions` with **Inspect views: service worker**.
- Check the active tab console for content script logs.
- Use the options page log viewer for session history, action results, and warnings.
- If MCP calls fail, confirm the MCP bridge is connected and the active tab is not a restricted browser page.

## Manifest Notes

The extension declares permissions for tabs, scripting, storage, side panel, debugger-backed coordinate tools, web navigation, alarms, clipboard write, offscreen speech-to-text, and broad host access. Those permissions support supervised browser automation and should be reviewed when adding new public behavior.

Its content security policy for extension pages, `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`, is Chrome's default with one addition: `'wasm-unsafe-eval'` lets the vault run Argon2, the key derivation that turns a PIN or an import password into a key, as WebAssembly. Scripts still load only from the extension itself, and `eval` stays blocked.

## Local Data

The extension stores settings, encrypted keys, analytics, memory, logs, any entries left in the old FSB vault, and legacy agent records in Chrome storage. Logins, one-time codes, and cards live in the FSB vault: an encrypted KeePass (KDBX 4) database in the extension's own IndexedDB (`fsb-vault`), written only by the service worker, which keeps the two versions before each save. While the vault is unlocked, its key sits in `chrome.storage.session`, which Chrome clears when the browser closes or FSB is updated or reloaded. Uninstalling the extension or clearing extension storage can remove that local state, the vault included; **Export .kdbx** on the Vault page keeps a copy. Export settings from the control panel before destructive browser cleanup if you need to preserve local configuration.

## Public Surfaces

The extension is driven through:

- side panel chat
- control panel settings and diagnostics
- content-script visual overlay
- local WebSocket bridge for `fsb-mcp-server`

## Packaging Note

Use `npm run package:extension` from the repository root to create a Chrome Web Store-ready archive at `dist/fsb-extension-v<version>.zip`. The archive contains the contents of `extension/` at the zip root, so `manifest.json` is not nested under an extra directory.

The legacy root `npm run package` command creates a repository-level zip and should not be used for Chrome Web Store submission packages.

See the root [README.md](../README.md) for full repo setup, MCP usage, and showcase deployment context.
