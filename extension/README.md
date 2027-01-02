# FSB Chrome Extension

`extension/` is the unpacked Chrome extension package for FSB v1.2.0. Install [FSB from the Chrome Web Store](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) for automatic updates. To connect an existing agent, follow the [MCP quick start](../mcp/README.md#quick-start).

## Give FSB a task

Open any website and click FSB in the toolbar. Heads up, a bar at the bottom of the page, opens: type the task and press Enter. The bar turns into a small status pill while FSB works, and the answer opens in a card above it. Press the pill to add an instruction or to stop the task. The clock button lists your conversations, and the sliders button opens the control panel. Chrome keeps extensions off some pages, such as a new tab. There the toolbar icon opens the homepage of your default search engine with Heads up on it. To open the control panel there instead, turn off Advanced Settings → Automation Behavior → Toolbar Icon.

A new install runs on Complimentary Credits, with no API key: DeepSeek V4.1 Flash for tasks and Whisper large v3 turbo for the mic, through FSB's server, with limited usage and no time limit ([decisions 0071](../design-system/decisions/0071-a-free-trial-is-the-default-provider.md) and [0086](../design-system/decisions/0086-complimentary-credits-have-no-time-limit.md)). API Configuration in the control panel shows what is left. To use another provider, choose it there, select a model, and test the connection. Hosted providers use your configured API key. LM Studio uses a reachable local model endpoint. Local CLI delegation has its own connection settings for Claude Code and Grok Build.

The Safari build has Heads up too ([decision 0063](../design-system/decisions/0063-safari-gets-the-autopilot.md)). Its engine is always an API provider: local CLI delegation and `run_task` are Chrome's. Its mic hears through FSB's Mac app and writes the words with your own OpenRouter or OpenAI key, or with Complimentary Credits without one ([decision 0066](../design-system/decisions/0066-safaris-bar-gets-the-mic.md)). On a page where Safari keeps extensions off, the toolbar icon opens the homepage of the search engine you pick in Advanced Settings, or the control panel ([decision 0070](../design-system/decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)). Either build runs MCP-only when its switch in `utils/platform-adapter.js` is set to `false` (`CHROME_BUILT_IN_AI`, `SAFARI_BUILT_IN_AI`): an agent you connect through the [MCP quick start](../mcp/README.md#quick-start) then drives the browser, the pill shows what it does, and the toolbar icon opens the control panel ([decision 0051](../design-system/decisions/0051-autopilot-back-on-in-chrome.md)).

Try “Open FSB’s About page in a new tab. Find the demo trailer and give me its title and YouTube link.” The pill shows progress while the extension reads the page. The control panel's Memory page holds your session history and what FSB has learned. Open a past session there to inspect its steps, or choose Watch to play back its page recording.

The FSB vault holds logins, one-time codes, and cards. Choose **Set Up Vault** on the Vault page and keep an encrypted backup with **Export .kdbx**. The extension fills a matching login on its site. For a card, FSB presents a confirmation before filling.

## Load Unpacked

1. Open `chrome://extensions` in Chrome or another Chromium browser.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the repository's `extension/` directory.
5. Pin FSB from Chrome's extensions menu.
6. Open any website and click FSB in the toolbar.

After code changes, reload the extension from `chrome://extensions` and refresh any open tabs so content scripts re-inject.

Copy the extension ID shown on `chrome://extensions` when pairing an unpacked build. Its ID can differ from the Chrome Web Store ID and can change if you reinstall it from another directory. Run `npx -y fsb-mcp-server@latest pair --reset` if `doctor` reports `ORIGIN_PIN_MISMATCH`, then pair the new installation. `doctor` also shows a persistent install instance ID, the extension version, and the normal-window count so you can identify which browser profile holds the bridge. With the multi-browser release, `list_browsers` identifies connected browsers and profiles. Pass its `browser` value to `open_tab`, `list_tabs`, or `run_task` to choose one for an agent. See [profile selection](../mcp/docs/browser-tools.md#several-browsers-and-profiles-on-one-server) and [release compatibility](../mcp/docs/releases.md). The MCP server and extension have independent version numbers.

In branded Chrome 137 and later, the `--load-extension` command-line flag no longer loads unpacked extensions. Use the **Load unpacked** button above. [Chrome for Testing and Chromium retain the flag](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY/m/S0ET5wPjCAAJ).

## Google Sheets Development

Google Sheets capabilities reuse an already signed-in, agent-owned spreadsheet tab. They require no Google Cloud client ID, consent prompt, token setup, or Sheets-specific MCP update. Reload the unpacked extension after changes, refresh the open Sheet, and reconnect the existing MCP bridge. See [Google Sheets signed-in session integration](../docs/google-sheets-api.md) for the bounded operation contract and UAT gates.

## Key Entry Points

| Path | Role |
|------|------|
| `manifest.json` | MV3 manifest, permissions, entry points, and web-accessible resources. |
| `background.js` | Service worker for sessions, model calls, MCP bridge handling, storage, and orchestration. |
| `background/` | Parts of the service worker. `background.js` loads each one with a line of its own. |
| `content/` | DOM analysis, action execution, messaging, lifecycle, visual feedback, and the bar. |
| `ui/` | Control panel (including the Vault page), onboarding, the frames of the bar and of the credential sheet FSB shows on pages, and shared UI behavior. |
| `ai/` | Provider integration, model discovery, tool registry, agent loop, transcripts, and state emitters. |
| `ws/` | Local MCP bridge client and MCP tool dispatcher. |
| `vault/` | The FSB vault: site matching, one-time codes, the KeePass (KDBX 4) engine, storage, the PIN and its key, the service-worker vault and fills, and the Vault page's import and export helpers. |
| `lib/` | Vendored libraries (including kdbxweb, hash-wasm's Argon2, and xmldom for the vault, listed in `lib/vault-libs.json`) plus memory and visualization subsystems. |
| `config/` | Defaults, the settings schema, and the reader for the vault of 0.9.95 and before. |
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

Triggers are local and notify-only: the browser and extension must stay open, and FSB sends no desktop/email/SMS push. See the [MCP server README](../mcp/docs/browser-tools.md#trigger-watchers) for the full tool contract.

## Debugging

- Inspect the service worker from `chrome://extensions` with **Inspect views: service worker**.
- Check the active tab console for content script logs.
- Use the control panel's Logs page for live log lines and warnings, and its Memory page for session history and each session's action results.
- If MCP calls fail, confirm the MCP bridge is connected and the active tab is not a restricted browser page.

## Manifest Notes

The extension declares permissions for tabs, scripting, storage, debugger-backed coordinate tools, web navigation, alarms, clipboard write, an offscreen document (the autopilot's model calls, sealed replays, and the microphone while voice input or voice mode listens), and broad host access. These permissions let FSB inspect and act in task tabs. Native messaging connects the extension to its local agent service.

Its content security policy for extension pages, `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`, is Chrome's default with one addition: `'wasm-unsafe-eval'` lets FSB run WebAssembly that ships in the package. The vault runs Argon2 that way, the key derivation that turns a PIN or an import password into a key, and so does the engine of the voice lock (LiteRT.js, `dist/voice/`), which tells voices apart on the user's computer. The build adds that engine only where its model file is (`assets/voice/`, not in git). Scripts still load only from the extension itself, and `eval` stays blocked.

## Local Data

The extension stores settings, analytics, memory, logs, any entries left in the old FSB vault, and legacy agent records in Chrome storage. API keys of AI providers are there too, each encrypted with AES-256; the key that opens them cannot be exported and is kept in the extension's own IndexedDB (`fsb-provider-keys`, [`utils/provider-keys.js`](utils/provider-keys.js), [decision 0075](../design-system/decisions/0075-provider-keys-are-encrypted-where-they-are-saved.md)). A voice saved for voice input's **Only me** is there as well: 192 numbers and no sound, encrypted the same way with a key of its own (`fsb-voice-print`, [`utils/voice-print-store.js`](utils/voice-print-store.js), [decision 0088](../design-system/decisions/0088-voice-can-listen-to-one-voice.md)), which goes when the voice is deleted. FSB's scripts on web pages cannot read this storage in browsers that can close it to them; the worker hands them the three settings they need ([`utils/page-settings-host.js`](utils/page-settings-host.js)). Logins, one-time codes, and cards live in the FSB vault: an encrypted KeePass (KDBX 4) database in the extension's own IndexedDB (`fsb-vault`), written only by the service worker, which keeps the two versions before each save. While the vault is unlocked, its key sits in `chrome.storage.session`, which Chrome clears when the browser closes or FSB is updated or reloaded. Uninstalling the extension or clearing extension storage can remove that local state, the vault included; **Export .kdbx** on the Vault page keeps a copy. Export settings from the control panel before destructive browser cleanup if you need to preserve local configuration.

## Public Surfaces

The extension is driven through:

- the bar on the page, opened from the toolbar icon
- control panel settings and diagnostics
- content-script visual overlay
- local WebSocket bridge for `fsb-mcp-server`

## Packaging Note

Use `npm run package:extension` from the repository root to create a Chrome Web Store-ready archive at `dist/fsb-extension-v<version>.zip`. The archive contains the contents of `extension/` at the zip root, so `manifest.json` is not nested under an extra directory. Where the voice lock's model is in the tree, the archive is named `fsb-extension-v<version>-voice-lock-trial.zip` and is not for the store: the model has no licence yet.

The legacy root `npm run package` command creates a repository-level zip and should not be used for Chrome Web Store submission packages.

[Contributor setup](../CONTRIBUTING.md) · [MCP tools](../mcp/docs/browser-tools.md) · [Showcase deployment](../showcase/README.md)
