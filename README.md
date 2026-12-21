<div align="center">

<h1 align="center">
  <a href="https://full-selfbrowsing.com">
    <picture>
      <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-dark.svg#still">
      <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="docs/assets/fsb-logo-light.svg#still">
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fsb-logo-dark.svg">
      <img src="docs/assets/fsb-logo-light.svg" alt="FSB · Full Self Browsing" width="200" height="100">
    </picture>
  </a>
</h1>

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="android/app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 or later, API 30"></a>
  <a href="docs/android-distribution.md"><img src="https://img.shields.io/badge/Install-ADB-0078D4?style=for-the-badge" alt="Install over ADB"></a>
  <a href="vendor/fsb/mcp"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="The fsb-mcp-server this repository builds"></a>
</p>
<p align="center">
  <a href="https://github.com/fullselfbrowsing/FSB-for-Android"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB-for-Android?style=flat-square&amp;logo=github&amp;label=Stars" alt="Stars on GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB-for-Android/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB-for-Android?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB-for-Android/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB-for-Android?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
  <a href="https://github.com/fullselfbrowsing/FSB-for-Android/commits"><img src="https://img.shields.io/github/last-commit/fullselfbrowsing/FSB-for-Android?style=flat-square&amp;logo=github&amp;label=Last%20Commit" alt="Last commit"></a>
</p>

**FSB for Android lets your AI agent use the Android phone next to you, with the same tools it uses in your browser.**

[Connect your agent](#connect-your-agent) · [Install on your phone](#put-fsb-on-your-phone) · [First task](#try-it-in-your-agent) · [Architecture](#architecture) · [Safety](#safety) · [Status](#status)

</div>

FSB for Android is the phone twin of [Full Self Browsing](https://github.com/fullselfbrowsing/FSB). The agent reads the phone as it reads a tab: a text snapshot of the screen with `eN` refs, and the same tool names. The phone is one more entry in `list_browsers`, reached over the USB cable or the same Wi-Fi. It is an Android accessibility service app plus a phone backend in `fsb-mcp-server`, not a second agent protocol.

## Connect your agent

The phone needs the server built from this repository. `npx fsb-mcp-server@latest` does not carry the phone work yet. Use Node.js 24. From the repository root:

```sh
npm ci --prefix vendor/fsb/mcp
npm run build --prefix vendor/fsb/mcp
```

Then point your client at `vendor/fsb/mcp/build/index.js` over stdio, with no flag. Replace `/absolute/path/to/FSB-for-Android` with where you cloned this repository.

<details open>
<summary><strong>Choose your client</strong></summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
claude mcp add --scope user fsb -- node /absolute/path/to/FSB-for-Android/vendor/fsb/mcp/build/index.js
```

Open `/mcp` and look for `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.fsb]
command = "node"
args = ["/absolute/path/to/FSB-for-Android/vendor/fsb/mcp/build/index.js"]
```

Start a fresh Codex session. In the CLI, open `/mcp` and find `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

Add this to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "fsb": {
      "command": "node",
      "args": ["/absolute/path/to/FSB-for-Android/vendor/fsb/mcp/build/index.js"]
    }
  }
}
```

Reload Cursor and open MCP tools in Cursor Settings.

</details>
<details>
<summary><strong>More clients</strong> · Claude Desktop, VS Code, and other stdio hosts</summary>

**Claude Desktop** and most JSON-based clients take the Cursor block above.

**VS Code** uses the `servers` root key and `type: "stdio"`:

```json
{
  "servers": {
    "fsb": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/FSB-for-Android/vendor/fsb/mcp/build/index.js"]
    }
  }
}
```

**Any other host:** add `node /absolute/path/to/FSB-for-Android/vendor/fsb/mcp/build/index.js` as a stdio MCP server command.

</details>
</details>

This build also serves your browser, and the FSB extension keeps working beside the phone. If your client already has an `fsb` entry from FSB, replace it with this one rather than adding a second. Once the client reloads, look for `fsb` and `pair_phone` in its MCP tools. [Client config formats](vendor/fsb/mcp/docs/clients.md)

## Put FSB on your phone

You need a phone on Android 11 or later with USB debugging on, `adb` from Android SDK Platform Tools on your PATH, and JDK 17 with the Android SDK to build the app. There is no published APK yet, so build it from this repository. Keep your agent running, because its server opens the listener the phone dials. Plug the phone in and accept its **Allow USB debugging** dialog. From the repository root:

```sh
(cd android && ./gradlew :app:assembleDebug)
node vendor/fsb/mcp/build/index.js install --phone
```

The installer installs `android/app/build/outputs/apk/debug/app-debug.apk` and sets up the cable mapping. It then prints a pairing QR that works once and expires after 60 seconds. With more than one device attached, add `--serial` with a serial from `adb devices`. Use `--apk` to name another APK.

On the phone, open FSB for Android and choose **Scan pairing QR**. The review screen names this computer’s address for a Wi-Fi code. Check it, then choose **Allow pairing**. Turn on Full Self Browsing under **Settings → Accessibility**, and review its consent screen. If Android blocks it, open **Settings → Apps → Full Self Browsing → App info → ⋮ → Allow restricted settings** first. [Android Help](https://support.google.com/android/answer/12623953)

A pairing lasts 60 days, or until you stop the agent or remove the pairing.

The app’s own screens are portrait only and stay upright when you turn the phone. The approval sheet shown over another app leaves that app’s orientation alone.

<details>
<summary><strong>Pair over Wi-Fi</strong> · the default for a phone</summary>

The QR from `install --phone` is a Wi-Fi code when the phone and this computer are on the same network. After pairing, unplug the cable. For a fresh code later, run:

```sh
node vendor/fsb/mcp/build/index.js pair --phone
```

The phone connects to the listener on port 7227 over TLS, and accepts only the certificate whose fingerprint the QR carries. The listener takes private network addresses only. Add `--host 192.168.1.23` when a VPN hides the Wi-Fi address. Guest and corporate Wi-Fi often block traffic between devices, so use the cable there. [Wi-Fi pairing and troubleshooting](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Pair over the USB cable</strong> · <code>--usb</code></summary>

```sh
node vendor/fsb/mcp/build/index.js pair --phone --usb
```

The phone dials its own port 7225, and `adb reverse tcp:7225 tcp:7228` carries that to the cable listener on this computer. Do not map the phone to port 7225 on this computer by hand. That is the browser hub, and any app on the phone could reach it. Check the mapping with `adb reverse --list`. [Cable details](docs/android-distribution.md#install-over-adb)

</details>
<details>
<summary><strong>Pair from your agent’s chat</strong> · <code>pair_phone</code></summary>

Ask your agent to pair a phone. `pair_phone` returns the QR as an image and as text in the conversation. It takes `mode: "wifi"` or `mode: "usb"`, and the code still works once and expires after 60 seconds. The phone still asks you to choose **Allow pairing**. [Pair from chat](docs/android-distribution.md#pair-from-chat)

</details>

## Try it in your agent

```text
On my phone, open Settings and tell
me which Android version it runs.
```

The agent finds the phone, opens an app, reads the screen, and taps by ref. Open each call to see what it sends. This example uses Claude Code. Use `Codex` or `Cursor` for `client` in those apps.

<details>
<summary><strong>Find the phone</strong> · <code>list_browsers</code></summary>

The phone is listed beside your browsers with `kind: "android"`, a key like `android-1a2b3c4d`, and the app in front. It is never the default, so the agent names it once.

```json
{}
```

</details>
<details>
<summary><strong>Open the app</strong> · <code>open_tab</code></summary>

On a phone, apps are tabs. `app://` and a package name opens an app. Naming `browser: "android"` moves the session to the phone, and later calls that name no browser stay there.

```json
{"url":"app://com.android.settings","browser":"android","client":"Claude","visual_reason":"Checking the Android version"}
```

</details>
<details>
<summary><strong>Read the screen</strong> · <code>get_page_snapshot</code></summary>

The snapshot is the phone’s accessibility tree in FSB’s markdown grammar. Text from the app is wrapped in untrusted-content markers. Abridged:

```text
<<untrusted-content>># Settings
> App: com.android.settings (Settings) | Activity: .FrameLayout | Scroll: scrollable | Keyboard: hidden | Viewport: unknown | Focus: none

## Main Content
`e4` button "Connections"
`e18` button "About phone"
<</untrusted-content>>
```

</details>
<details>
<summary><strong>Tap by ref</strong> · <code>click</code></summary>

A ref from the snapshot works as the selector. One more snapshot reads the version line.

```json
{"selector":"e18","client":"Claude","visual_reason":"Opening About phone"}
```

</details>

### What else can I ask my agent to do?

| Give the agent a task | What the phone supplies |
| --- | --- |
| “Search Maps for a coffee shop near me.” | `search_capabilities`, then `invoke_capability`. The phone asks you to approve each one. |
| “Sign me in to this app with my saved login.” | `fill_credential` with the field’s `ref`. It fills while the phone is unlocked, with no prompt, and the secret never leaves the phone. |
| “Tell me when this delivery status changes.” | `trigger`, a watch on a ref or resource ID. The agent checks `get_trigger_status` later. |
| “Show me what you did on my phone.” | The Sessions tab on the phone plays each session back and can save it to your gallery as a video. The agent sees `list_sessions` and `get_session_detail`. |

<details>
<summary><strong>How the browser tools map to a phone</strong></summary>

| Want | Call |
| --- | --- |
| Open an app | `open_tab` or `navigate` with `app://<package>`, or an `https` link |
| See open apps | `list_tabs` with `browser: "android"` |
| Switch app | `switch_tab` with a window id |
| Recent apps, home | `press_key` with `recents` or `home`. `close_tab` goes home |
| Back | `go_back` |
| Press a control by its name | `click` with `text` |
| Choose from a list | `select_option` |
| Long press | `right_click` |
| Settings pages, shortcuts, share | `search_capabilities`, then `invoke_capability` |
| See the pixels, or one element’s | `capture_screenshot` |
| FSB’s own settings on the phone | `settings` |

A phone refuses `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, and `refresh` with `TOOL_NOT_ON_PHONE`, plus a hint that names what to use instead. It also refuses the task runner (`run_task`, `stop_task`, `get_task_status`) and the two replay tools. Nothing is sent to the phone. [The phone as a browser](docs/android-distribution.md#the-phone-as-a-browser) · [Capabilities and playback](docs/phone-capabilities.md)

</details>

## Architecture

Your agent chooses the action. The local MCP server routes it to the phone, through the cable listener behind `adb reverse` or the Wi-Fi listener over pinned TLS. The phone speaks the same `{id, type, payload}` envelope as the browser extension. On the phone, the FSB accessibility service projects the screen into a snapshot, or performs the gesture. The screen text and the action result travel back to the same conversation.

```mermaid
flowchart LR
    accTitle: FSB for Android connection
    accDescr: The agent starts fsb-mcp-server over stdio. The server reaches the browser extension on its loopback hub, and the phone through the cable listener behind adb reverse or the Wi-Fi listener over pinned TLS. The phone's accessibility service reads and acts in the app on screen.
    AGENT["Your agent<br/>Claude Code / Codex / Cursor"] -->|stdio| SRV["fsb-mcp-server<br/>vendor/fsb/mcp"]
    SRV <-->|"hub 127.0.0.1:7225"| EXT["FSB extension<br/>your browser"]
    SRV <-->|"cable :7228 via adb reverse"| APP["FSB for Android<br/>accessibility service"]
    SRV <-->|"Wi-Fi :7227, pinned TLS"| APP
    APP <--> SCREEN["The app on screen"]
    classDef phone fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class APP phone
```

<details>
<summary><strong>Inside the app</strong> · snapshot, actions, overlay, and vault</summary>

- **Snapshot.** The service reads the phone’s windows and writes them in FSB’s grammar: region headings, and one line with an `eN` ref per element. Password fields and one-time codes are masked from the first snapshot, and text the agent typed into such a field is masked wherever it shows.
- **Actions.** Taps, typing, scrolls, and Back are accessibility actions and gestures. Before one that sends, buys, deletes, installs, grants a permission, or changes an account, the phone asks you.
- **Overlay.** While the agent works, the phone shows the extension’s status pill, edge glow, and action highlight.
- **Vault.** Logins and cards are kept in one KeePass (.kdbx) file in FSB’s format, managed from the app’s Vault tab.
  - *Locking.* A 6-digit PIN locks the tab whenever you leave the app or the screen goes off; it never protects a key. You can also turn on fingerprint unlock of the tab, a strong (Class 3) biometric only. The PIN stays the fallback, and Change PIN and export still ask for it. The vault’s key works only while the phone is unlocked and has a screen lock.
  - *What agents get.* An agent sees ids, titles, usernames and apps, and a card’s brand, last four, holder and expiry. It never sees a password, card number or security code. It fills a login with no prompt, and a card only after you approve its sheet. It can use every saved login and card. Your lock screen PIN, kept in the same file, is never listed to it and never filled.
  - *Editing.* The tab has FSB’s login and card forms, with an app picker, the card’s type shown as you type, and FSB’s own checks. **Scan card** reads a card’s number, expiry and name with the camera, on the phone; no picture is kept, the security code is never read, and nothing is saved until you tap **Save Card**. Show displays a password or card number for 10 seconds. Edit keeps the old copy in the entry’s history.
  - *Import and export.* **Import .kdbx** opens a KeePass database with its password and an optional key file, shows what agents could use after it, and merges it into the vault or replaces it. Entries marked hidden and the recycle bin are left out. **Export .kdbx** asks for the PIN again and saves a KDBX 4.0 file with Argon2d, under a generated password of six groups of four characters or your own of at least 14; FSB and KeePass apps open it. The tab asks for a backup once entries changed since the last export.
  - *Older vaults.* A vault saved by an early build asks for one fingerprint once, in the tab, to update. Until you update it, each Show, Add, Edit, Delete, Import and Export asks for one too.
- **Recordings.** When “Record sessions” is on, the phone keeps stills and a timeline of each session for playback on the phone. FSB sends none of it anywhere. **Save to gallery** in the player makes an MP4 in `Movies/FSB`, which is outside FSB’s private storage: other apps you let read videos can read it. Swipe a session left to delete it, with 6 seconds to undo.
- **Languages.** The app reads in English and 13 more languages, chosen in Settings. What the agent receives, the audit log’s codes and the debug log stay in English.

</details>
<details>
<summary><strong>Settings</strong> · appearance, connection, recordings, safety, privacy, and help</summary>

- **Appearance.** Theme, language, where the status pill docks, animated action highlights and tap ripples.
- **Connection.** The name the terminal lists this phone under, how it is paired, its address, when the binding expires, Reconnect automatically, and Unpair this agent. Unpair never turns FSB on or off in Accessibility, and keeps the recordings, saved logins and app memory. Remove the phone on the terminal with `pair --phone --forget`.
- **Session replay.** Record sessions, stills 720 or 1080 px wide, keep recordings for 7, 30 or 90 days, a 128, 256 or 512 MB limit, and Delete all recordings.
- **Agent and safety.** Volume down ×3 kills the agent, an approval timeout of 10, 15 or 20 seconds (card payments and capabilities keep their own limits), Allow agent to wake phone, Action change reports, Standard or Sharper agent screenshots, up to 720 or 1080 px on the short edge, and Price as, the model that usage is priced at.
- **Privacy and developer.** Send anonymous usage data and Share failure diagnostics, both on until you turn them off, your install ID, and Debug mode, off until you turn it on. [What is sent](#telemetry)
- **App and data.** Notifications, Accessibility settings, Reset usage metrics and Clear app memory.
- **Help and legal.** Guides, the project’s pages, FSB’s privacy policy, open-source licences and the version.

Debug mode keeps a log of tool names, results, timings and connection events, up to 1 MB, and **Export logs** saves it where you choose. It holds no screen text, app names, typed text or secrets, and turning Debug mode off deletes it.

The agent reads every one of these choices but the language and Price as, and your app rules, with the `settings` tool. It can change only the theme, the pill’s place, highlights, ripples and the screenshot size.

Choices wait for Save, except the Notifications switch, which asks for the permission or opens Android’s notification settings at once. Unpair, Delete all recordings, Clear app memory and Reset usage metrics ask once, then run at once.

</details>
<details>
<summary><strong>Follow a call through the server</strong> · ports, sessions, and several agents</summary>

The server uses four ports on this computer:
- 7225 is the loopback hub that browser extensions dial;
- 7226 is the HTTP mode;
- 7227 is the phone’s Wi-Fi listener;
- 7228 is the phone’s cable listener.

The hub and the cable listener bind to loopback only. When several agents run on one computer, the hub process holds the phone’s listeners, and every other server process reaches the phone through it.

A call that names no browser goes to a browser. Naming `browser: "android"`, or the phone’s key, on `open_tab` or `list_tabs` moves the session to the phone until a browser is named again. Pairings are kept in `~/.fsb/phone-auth.json`, readable by your account only, apart from the browser pairing. [Distribution and installation guide](docs/android-distribution.md)

</details>

## Safety

The phone is yours, so the guardrails run on the phone, where a misled model cannot approve them.

- **Your rules for each app:** under Safeguard in the app, each app is Auto, Ask or Off, and an app you have not set follows a default you choose. Ask holds the agent’s request until you tap Grant under Safeguard or in its notification. Tapping Grant in the notification also pauses the agent until you resume it; if FSB cannot tell that you tapped it, Grant opens Safeguard instead, so only you can grant. Out of the box every app is Auto except authenticator apps, such as Google Authenticator, Authy and Duo Mobile, which start Off until you set them; nothing else is kept from the agent until you set an app to Off or Ask. An app set to Off or Ask is refused, and neither stops the agent. Apps whose package names mention a bank, a wallet or payments, and a short list of named apps such as Gmail, Google Messages, Google Authenticator and 1Password, carry a Sensitive badge as a reminder; an app without the badge can still be sensitive. The permission screen and the package installer are rows under Safeguard that stay Auto, whatever the default, until you set them, and while one is Auto every tap the agent makes in it waits for your approval. One known limit: an app set to Off or Ask can still show its notifications to the agent in the notification shade. A log of the agent’s access stays on the phone, and you can export or clear it. (Changed on 2026-12-16, quick task 261216-pn4: those apps used to start Off and stop the agent when they came to the front, and the two system screens were always blocked.)
- **You stay in charge:** a touch on the screen pauses the agent until you choose **Resume agent**, which also puts the FSB app away. Sends, purchases, deletions, installs, permission grants, and account changes wait for your approval on the phone.
- **The FSB app is yours:** the agent cannot open it, read it or tap in it. If you leave it open on the control panel and do not touch it for 15 seconds, the agent may leave it for the home screen or another app. An approval, an open Vault tab, pairing and a permission question hold every call.
- **One agent at a time:** the first agent that acts on the phone has it until its task ends or it has been quiet for two minutes. Another agent is told the phone is in use.
- **Codes are yours to type:** the agent cannot fill a one-time code. Saved logins and cards never cross the connection.
- **Kill:** press volume down three times fast (unless that is turned off in Settings), tap **Kill** on Overview, or tap the red **Kill** in FSB’s notification. Each removes the pairing and turns the accessibility service off.
- **Lock means stop:** a call that arrives while the phone is locked stops the agent the same way, unless you let the agent wake the phone (below). Unlock the phone before you hand the agent a task. Android Advanced Protection also stops it.
- **Waking and unlocking, off until you turn them on:** with **Allow agent to wake phone** on in Settings, a call that needs the screen wakes the phone instead of stopping the agent, waits 20 seconds for you to unlock it, and locks it again when the agent finishes, after 60 seconds without a call, or as soon as you touch the screen. The agent works without touch gestures there; a call that needs one is refused and the session goes on. When a touch, an approval, a dropped connection or anything else cuts the session short, the agent is told why, and its calls are refused the same way until you tap **Resume agent** in the app.
- **Your lock screen PIN:** with **Let the agent unlock this phone** on in the Vault tab, FSB also types your phone’s PIN for the agent. Weigh it first: an agent then works on your phone with nobody there, and one encrypted copy of the PIN works while the phone is locked. You type the PIN twice in the Vault tab. It shows among your logins, and no agent is told about it, can fill it, or gets it over the connection. FSB types it on the lock screen itself, at most once per wake, and turns the feature off after one failed unlock. Turning the switch off removes the copy, and so does a phone with no screen lock. An import or an edit made on a desktop never puts a PIN to use. If you change your phone’s PIN, change it in the Vault tab too, or the next unlock fails once. [Protected sessions](docs/phone-capabilities.md#protected-sessions)
- **Screen text is data:** text from apps reaches the model inside untrusted-content markers.

FSB for Android is installed over ADB, not from Google Play. Google Play’s Accessibility policy does not allow an app that carries out steps an agent plans. [Google Play decision](docs/android-distribution.md#google-play-decision)

## Telemetry

The app sends the same anonymous reports to `full-selfbrowsing.com` as FSB’s browser extension. Both are on by default.

- **Usage:** token totals by agent (Claude or Codex, for example) and model, whether an agent is using the phone, the time to the minute, and a random ID made for this install. Token counts are estimates. A client FSB does not know is sent as `unknown`.
- **Failure diagnostics:** counts of failed calls in fixed labels, such as `click` and `target_not_found`, with the app’s version and no ID.

Neither holds screen content, app names, prompts, typed text, or anything from the vault. The reports go out about every five minutes while a terminal is connected. Without one the phone sends nothing, except a single report that the app was installed.

To stop them, open **Settings** in the app, turn off **Send anonymous usage data** under **Privacy and developer**, and tap **Save**. That stops both reports and discards whatever was not sent yet. **Share failure diagnostics** turns off the second one alone. An agent can read both switches and change neither. **Install ID**, in the same place, shows the random ID, and a tap copies it: FSB needs it to delete an install’s reports. The ID is left out of backups and phone transfers, and goes when you uninstall the app or clear its data.

[FSB’s privacy policy](https://full-selfbrowsing.com/privacy#telemetry-disclosure) says how long the reports are kept, and what the server does with the network address they come from: it looks up a rough region and does not keep the address. The policy is written for the browser extension.

Google’s ML Kit reads the pairing QR and a scanned card on the phone. The pictures and what it reads stay there. The library may send Google its own [performance and usage figures](https://developers.google.com/ml-kit/android-data-disclosure), such as how long a scan took, the phone’s model and this app’s version. FSB has no switch for that.

## Status

FSB for Android is version 0.1.0 and not yet released.
- **The server:** `vendor/fsb/mcp` is upstream `fsb-mcp-server` 1.0.0, the head of [FSB pull request 212](https://github.com/fullselfbrowsing/FSB/pull/212), plus the phone backend. It moves upstream once it has been tested. [Upstream pin](vendor/fsb/UPSTREAM.md)
- **On a phone:** Wi-Fi pairing, the agent’s tools and the overlay have been used on one Samsung phone running Android 17.
- **On an emulator:** the screens of the December 2026 redesign were compared with their design there, in light and dark, and not on a phone yet.
- **Automated only:** the rest has automated tests. Every device check that has not been run is logged in [`android/DEVICE-GAP.md`](android/DEVICE-GAP.md).
- **Not yet measured:** the mirror-page spike’s [token and ref-stability table](spike/MEASUREMENTS.md) comes from fixtures, not from a phone. There is no benchmark score yet.

<details>
<summary><strong>Build and test from source</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test vendor/fsb/mcp/test/*.test.ts
```

Before its tests, the Android build runs `android/check-forbidden.mjs`. It fails on any permission or API this app must not use, such as `QUERY_ALL_PACKAGES` and screen recording. The server tests use `node --test`.

</details>

## Credits

Icons from Font Awesome Free by Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free).

## Guides

- **Use it on a phone.** [Install, pair, and troubleshoot](docs/android-distribution.md) · [Capabilities, reply sharing, and session playback](docs/phone-capabilities.md) · [Known limits](docs/android-distribution.md#known-limits)
- **Build with it.** [Device checks](android/DEVICE-GAP.md) · [Mirror-page spike](spike/README.md) · [Vendored server](vendor/fsb/UPSTREAM.md) · [Design source](design/fsb/DESIGN.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)
