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

**FSB for Android gives your AI agent tools to use the Android phone next to you.**

<p align="center">
  <a href="https://full-selfbrowsing.com"><img src="https://img.shields.io/badge/FSB-for_Android-000000?style=for-the-badge" alt="FSB for Android"></a>
  <a href="app/build.gradle.kts"><img src="https://img.shields.io/badge/Android-11%2B-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android 11 or later"></a>
  <a href="#usb-debugging"><img src="https://img.shields.io/badge/Pair_over-Wi--Fi_or_USB-0078D4?style=for-the-badge" alt="Pair over Wi-Fi or USB"></a>
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/badge/MCP-fsb--mcp--server-ff6b35?style=for-the-badge" alt="The fsb-mcp-server package"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/fsb-mcp-server"><img src="https://img.shields.io/npm/dm/fsb-mcp-server?style=flat-square&amp;logo=npm&amp;label=npm%20downloads" alt="Monthly npm downloads of fsb-mcp-server"></a>
  <a href="https://github.com/fullselfbrowsing/FSB"><img src="https://img.shields.io/github/stars/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Stars" alt="Stars on GitHub"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/forks"><img src="https://img.shields.io/github/forks/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Forks" alt="Forks"></a>
  <a href="https://github.com/fullselfbrowsing/FSB/issues"><img src="https://img.shields.io/github/issues/fullselfbrowsing/FSB?style=flat-square&amp;logo=github&amp;label=Issues" alt="Issues"></a>
</p>

<!-- readme-languages:start -->
<p align="center">
  The app and this README are available in 15 languages.<br>
  <strong>English</strong> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.nb.md">Norsk bokmål</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.id.md">Bahasa Indonesia</a> |
  <a href="README.vi.md">Tiếng Việt</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.he.md">עברית</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.zh-TW.md">繁體中文</a>
</p>
<!-- readme-languages:end -->

<a id="screenshots"></a>
<a href="docs/assets/screenshots">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-screens-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-screens-dark.webp">
    <img src="docs/assets/readme-screens-light.webp" alt="FSB for Android, three phones at a time: the agent at work in Settings, the Overview tab and an approval, then Sessions, the player and Safeguard, then pairing, the Vault and Settings." width="100%">
  </picture>
</a>

[What is it?](#what-is-fsb-for-android) · [Connect your agent](#connect-your-agent) · [Install on your phone](#put-fsb-on-your-phone) · [Do I need USB debugging?](#usb-debugging) · [First task](#try-it-in-your-agent) · [Architecture](#architecture) · [Safety](#safety) · [Status](#status)

</div>

<a id="what-is-fsb-for-android"></a>

## What is FSB for Android?

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../docs/assets/android-demo-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/assets/android-demo-still-light.webp">
    <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="../docs/assets/android-demo-dark.avif">
    <source type="image/avif" srcset="../docs/assets/android-demo-light.avif">
    <img src="../docs/assets/android-demo-still-light.webp" alt="From the home screen, an agent opens the clock, starts a ten-minute timer and goes back home. FSB’s orange glow and status pill show each step." width="220">
  </picture>
</p>

**Your agent uses your phone the way you do: it reads the screen, taps, types and scrolls.**

AI agents like Claude Code, Codex and Cursor can work with your files and your code, and with [Full Self Browsing](https://github.com/fullselfbrowsing/FSB) they can work in your browser. Plenty of things only happen in a phone app. FSB for Android gives your agent that phone, your own, with the apps you’re already signed in to. It uses the same tool names as in the browser, and the phone is one more entry in `list_browsers`.

**What you can hand it**

- **Testing an app.** The agent walks through your build on a real phone, fills the forms and reports what broke and where.
- **Errands that live in an app.** It checks an order, a ticket or a delivery in an app that has no website.
- **Waiting.** It watches one line on a screen and can report when it changes.
- **Signing in.** It fills a saved login from the phone’s vault and never sees the password.

**Why your own phone**

- **No cable needed.** The phone pairs over Wi-Fi, with [no USB or wireless debugging](#usb-debugging).
- **You can watch, and stop it.** The phone shows a pill and a glow while the agent works. Touch the screen and it pauses.
- **Your secrets stay put.** Saved passwords and card numbers are never sent to your computer or your agent.
- **Any agent.** It works with any app that speaks MCP, the open standard AI apps use to plug in tools.

**How it fits together:** the app on your phone does the reading and tapping. A small helper on your computer, `fsb-mcp-server`, connects it to your agent. It is the same helper FSB uses for your browser, so one entry in your agent serves both.

<a id="connect-your-agent"></a>

## Connect your agent

You need Node.js 18.20 or later on the computer your agent runs on. If your agent already has FSB for the browser, run the command again: phone support came with version 1.0.0.

<details open>
<summary><strong>One command. Pick your agent.</strong><br>
  <picture>
    <source media="(max-width: 560px) and (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-compact-light.svg#still">
    <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-dark.svg#still">
    <source media="(prefers-color-scheme: light) and (prefers-reduced-motion: reduce)" srcset="../mcp/docs/assets/install-picker-light.svg#still">
    <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-compact-dark.svg">
    <source media="(max-width: 560px)" srcset="../mcp/docs/assets/install-picker-compact-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="../mcp/docs/assets/install-picker-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="../mcp/docs/assets/install-picker-light.svg">
    <img src="../mcp/docs/assets/install-picker-compact-light.svg" alt="The install command cycles through Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, OpenCode, and Cline.">
  </picture>
</summary>

<details>
<summary><strong>Claude Code</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Restart Claude Code, open `/mcp`, and look for `fsb`.

</details>
<details>
<summary><strong>Codex</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --codex
```

Start a fresh Codex session. In the CLI, open `/mcp` and find `fsb`.

</details>
<details>
<summary><strong>Cursor</strong></summary>

```sh
npx -y fsb-mcp-server@latest install --cursor
```

Reload Cursor and open MCP tools in Cursor Settings.

</details>
<details>
<summary><strong>More clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, and OpenClaw</summary>

**Claude Desktop**

```sh
npx -y fsb-mcp-server@latest install --claude-desktop
```

**VS Code**

```sh
npx -y fsb-mcp-server@latest install --vscode
```

**Antigravity**

```sh
npx -y fsb-mcp-server@latest install --antigravity
```

**OpenCode**

```sh
npx -y fsb-mcp-server@latest install --opencode
```

**Cline**

```sh
npx -y fsb-mcp-server@latest install --cline
```

**OpenClaw**

Add the following as a stdio MCP server command in your host configuration.

```sh
npx -y fsb-mcp-server@latest
```

**All supported clients**

```sh
npx -y fsb-mcp-server@latest install --all
```

</details>
</details>

Once the client reloads, look for `fsb` and `pair_phone` in its MCP tools. [All client configurations](../mcp/docs/clients.md)

<details>
<summary><strong>Run the server from this repository instead</strong></summary>

The server is in `mcp`. Use Node.js 24. From the repository root:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
```

Then point your client at `node /absolute/path/to/FSB/mcp/build/index.js` over stdio, in place of the `npx` command.

</details>

<a id="put-fsb-on-your-phone"></a>

## Put FSB on your phone

<a id="usb-debugging"></a>

### Do I need USB debugging or wireless debugging?

**No, not to pair or use FSB over Wi-Fi.** The phone and the computer talk to each other directly, so Developer options can stay off. Debugging only matters if you choose the cable, or install with `adb`:

| What you want to do | USB debugging | Wireless debugging |
| --- | --- | --- |
| **Pair and use FSB over Wi-Fi** | **Not needed** | **Not needed** |
| Install by opening the APK on the phone | Not needed | Not needed |
| Install with `adb` from the computer | Either one | Either one |
| Pair and use FSB over the USB cable | Needed | Not needed |

### Install and pair

You need Android 11 or later.

**1. Get the APK.** Download it from the [Releases page](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). It is signed, and from then on FSB [updates itself](docs/phone-capabilities.md#updates). You can also [build it yourself](docs/android-distribution.md#install-without-usb-debugging).

**2. Install it, either way:**

- **On the phone, without debugging.** Open the APK on the phone, and allow the install when Android asks. Google Play Protect can warn about it, and in some countries it can block an app opened this way. Use `adb` there.
- **From the computer, with `adb`.** Turn on USB or wireless debugging, connect the phone, and run:
  ```sh
  npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
  ```

**3. Turn on the service.** Open FSB on the phone, tap **Accessibility settings**, and turn on Full Self Browsing. If Android blocks it, open **Settings → Apps → Full Self Browsing → App info → ⋮ → Allow restricted settings** first. [Android Help](https://support.google.com/android/answer/12623953)

**4. Pair over Wi-Fi.** Put the phone and the computer on the same network and keep your agent open. Ask it to pair your phone, or print the code yourself:

```sh
npx -y fsb-mcp-server@latest pair --phone
```

On the phone, choose **Scan pairing QR**, check that the address shown is your computer’s, then choose **Allow pairing**. A code works once and expires after 60 seconds. A pairing lasts 60 days, or until you stop the agent or remove it.

<details>
<summary><strong>The phone can’t reach the computer</strong> · Wi-Fi troubleshooting</summary>

- **Same network.** Both have to be on it whenever you use FSB, not only to pair.
- **Guest and office Wi-Fi** often keep devices apart. Use your own network, or the cable.
- **Firewall.** Allow `node` to accept connections on port 7227 if your computer asks.
- **VPN.** Add `--host 192.168.1.23`, with your computer’s own Wi-Fi address.
- **A new network or address.** The phone finds the computer again by itself. If it does not, pair again with a fresh code.

The connection is encrypted, and the phone accepts only the certificate whose fingerprint the code carries. [More on Wi-Fi pairing](docs/android-distribution.md#pair-over-wi-fi)

</details>
<details>
<summary><strong>Use the USB cable instead</strong> · needs USB debugging</summary>

Turn on USB debugging, plug the phone in, accept **Allow USB debugging**, and put `adb` from the Android SDK Platform Tools on your PATH. Then run:

```sh
npx -y fsb-mcp-server@latest pair --phone --usb
```

Or ask your agent to call `pair_phone` with `mode: "usb"`. Don’t map the phone to port 7225 on the computer by hand: that is the browser hub, and any app on the phone could reach it. [Cable details](docs/android-distribution.md#install-over-adb)

</details>

<a id="try-it-in-your-agent"></a>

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

```markdown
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

<a id="what-else-can-i-ask-my-agent-to-do"></a>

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

<a id="voice"></a>

## Talk to it

The phone can also work with no computer at all. In **Settings**, under **Agent and safety**, turn on **Enable continuous voice mode**. It runs on Complimentary Credits until you connect your own [OpenRouter](https://openrouter.ai) account there, which also lets you choose the models. FSB’s notification then has a waveform button. Tap it and say what you want done. FSB starts on your first words, takes corrections while it works, and stops when you tap the pill’s stop button or say goodbye.

While voice is on, what you say and the content of the screens FSB works on go to OpenRouter: through FSB’s server with Complimentary Credits, and straight from the phone with your own key. FSB keeps no recording and no transcript of what you say. The same approvals, app rules and **Kill** hold, locking the phone ends it, and your paired agent waits until you are done. [How voice works](docs/phone-capabilities.md#voice)

<a id="architecture"></a>

## Architecture

Your agent chooses the action. The local MCP server routes it to the phone over Wi-Fi or the cable. On the phone, FSB’s accessibility service turns the screen into text, or performs the gesture, and the result travels back to the same conversation.

```mermaid
flowchart TB
    accTitle: How FSB for Android connects your agent to your phone
    accDescr: Your AI agent calls the local fsb-mcp-server over stdio. The server reaches the FSB app on the phone over encrypted Wi-Fi or the USB cable. The app’s accessibility service reads and acts in the app on screen. The same server reaches the FSB extension in your browser.
    subgraph Agent["Your AI agent"]
        Client["Claude Code · Codex · Cursor<br/>VS Code · any MCP client"]
    end
    subgraph Computer["Your computer"]
        Server["fsb-mcp-server<br/>local MCP server"]
        Browser["FSB extension<br/>your browser"]
    end
    subgraph Phone["Your Android phone"]
        direction LR
        App["FSB for Android<br/>accessibility service"]
        Screen["The app on screen<br/>your signed-in apps"]
        App <--> Screen
    end
    Client <-->|"stdio"| Server
    Server <-->|"localhost"| Browser
    Server <-->|"Wi-Fi, encrypted"| Phone
    Server <-->|"USB cable, through adb"| Phone
    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px
    class Server,App fsb
```

<details>
<summary><strong>Inside the app</strong> · snapshot, actions, overlay, vault and recordings</summary>

- **Snapshot.** The screen as text, one line with an `eN` ref per element. Password fields and one-time codes are masked.
- **Actions.** Taps, typing, scrolls and Back are accessibility actions and gestures.
- **Overlay.** The status pill, edge glow and action highlight you see while the agent works.
- **Vault.** Logins and cards in one encrypted KeePass (.kdbx) file, behind a PIN. The agent sees titles, usernames and a card’s last four digits, never a password or a full number. [The vault](docs/phone-capabilities.md#the-vault)
- **Recordings.** The Sessions tab plays back what the agent did. Recordings stay on the phone unless you save one to your gallery. [Session playback](docs/phone-capabilities.md#session-playback)
- **Settings.** Theme, 15 languages, retention, approval time, privacy switches and more. [Every setting](docs/phone-capabilities.md#settings-in-the-app)

</details>
<details>
<summary><strong>Follow a call through the server</strong> · ports, sessions, and several agents</summary>

The server uses four ports on your computer:

| Port | Use |
| --- | --- |
| 7225 | The hub that browser extensions dial |
| 7226 | The HTTP mode |
| 7227 | The phone over Wi-Fi |
| 7228 | The phone over the cable |

Only 7227 is open to your network. It accepts private addresses, and it is open only while a phone is paired or a code is waiting. A call that names no browser goes to a browser. Naming `browser: "android"` on `open_tab` or `list_tabs` moves the session to the phone until a browser is named again. [Distribution and installation guide](docs/android-distribution.md)

</details>

<a id="safety"></a>

## Safety

The phone is yours, so the guardrails run on the phone, where a misled model cannot approve them.

- **You approve what matters.** Sends, purchases, deletions, installs, permission grants and account changes wait for your tap on the phone. Only you can lift that, for saved cards too, by turning on **Bypass permissions** in Settings. Then only apps set to Off stay blocked.
- **You decide per app.** Under **Safeguard**, each app is Auto, Ask or Off, and an app you have not set follows a default you choose. Out of the box every app is Auto except authenticator apps, so set your bank, mail and messages to Off or Ask first if you want them kept out. An app set to Off or Ask can still show its notifications to the agent in the notification shade.
- **Touch to pause.** Touch the screen and the agent waits until you choose **Resume agent**.
- **Kill.** Tap **Kill** in the app or its notification, or press volume down three times fast. It ends the pairing and turns the service off.
- **Secrets stay on the phone.** A saved login fills while the phone is unlocked, with no prompt. A card fills only after you approve it. The agent cannot fill a one-time code.
- **Locked means locked.** A call that needs the phone while it is locked is refused, and the agent is told why. Its pairing stays, so it goes on once you unlock. You can let FSB wake and unlock the phone for it: turn on **Allow agent to wake phone** in Settings, which asks for your lock screen PIN first.
- **One agent at a time,** and it can never open or tap in the FSB app itself.
- **Screen text is data.** Text from apps reaches the model marked as untrusted.

[Every rule in detail](docs/phone-capabilities.md#your-rules-for-each-app) · [Why it is not on Google Play](docs/android-distribution.md#google-play-decision)

<a id="telemetry"></a>

## Telemetry

The app sends the same anonymous reports as FSB’s browser extension: estimated token totals by agent and model, plus the token total of each voice task, and counts of failed calls. They hold no screen content, app names, prompts, typed text or anything from the vault, and go out only while an agent is connected, apart from one report that the app was installed. Both are on by default. To stop them, turn off **Send anonymous usage data** in **Settings**, under **Privacy and data**. Google’s ML Kit reads the pairing QR and scanned cards on the phone, and may send Google its own usage figures. [What is sent](docs/phone-capabilities.md#telemetry) · [Privacy policy](https://full-selfbrowsing.com/privacy#telemetry-disclosure)

<a id="status"></a>

## Status

FSB for Android 0.1.0 is the first release.

- **The server** has carried phone support since `fsb-mcp-server` 1.0.0.
- **On a phone:** Wi-Fi pairing, the agent’s tools and the overlay have been used on one Samsung phone running Android 17.
- **On an emulator:** the December 2026 redesign has been checked there, in light and dark, and not on a phone yet. The screenshots above come from it, with made-up data.
- **Still to check:** the rest has automated tests, and every device check that has not been run is in [`android/DEVICE-GAP.md`](DEVICE-GAP.md).

<details>
<summary><strong>Build and test from source</strong></summary>

```sh
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
node --import tsx --test mcp/test/*.test.ts
node android/scripts/check-readme.mjs
```

The server tests need `npm ci --prefix mcp` first. The Android build also runs `android/check-forbidden.mjs`, which fails on any permission or API this app must not use.

</details>

<a id="guides"></a>

## Guides

- **Use it.** [Install, pair and troubleshoot](docs/android-distribution.md) · [Vault, settings, playback and rules](docs/phone-capabilities.md) · [Known limits](docs/android-distribution.md#known-limits) · [Full-size screenshots](docs/assets/screenshots)
- **Build with it.** [Device checks](DEVICE-GAP.md) · [Server](../mcp/README.md) · [Design source](design/DESIGN.md) · [Mirror-page spike](spike/README.md) · [Full Self Browsing](https://github.com/fullselfbrowsing/FSB)

---

Icons from Font Awesome Free by Fonticons, Inc., CC BY 4.0 (https://fontawesome.com/license/free). FSB is not affiliated with KeePassXC or KeePass.
