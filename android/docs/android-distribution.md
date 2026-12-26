# Android distribution

The signed APK is on the [Releases page](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android), and it [updates itself](phone-capabilities.md#updates). You can also build it from this repository. How one gets published is in [Releasing](releasing.md). Install it by [opening it on the phone](#install-without-usb-debugging), with no debugging, or [over ADB](#install-over-adb).

The signed APK is for ARM processors, 64-bit and 32-bit, which phones on Android 11 and later use. An emulator on an Intel computer needs a debug build, which has the Intel libraries too.

There is one server. `fsb-mcp-server` serves browsers and phones from the same process, and it takes no phone flag. A paired phone is one of the browsers `list_browsers` shows.

The published package has carried phone support since 1.0.0, so `npx -y fsb-mcp-server@latest` works wherever this guide says `node mcp/build/index.js`, the server built from this repository. `install --phone` needs `--apk` with the path of the APK.

## Install without USB debugging

A phone needs neither USB debugging nor wireless debugging to pair or to be used over Wi-Fi: it dials the computer itself, and `adb` takes no part. Debugging is for the cable, which runs through `adb reverse`, and for installing with `adb`.

1. Download the APK from the [Releases page](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android) on the phone. To use a build of your own, which takes JDK 17 and the Android SDK, run `(cd android && ./gradlew :app:assembleDebug)` in the repository root and copy `android/app/build/outputs/apk/debug/app-debug.apk` to the phone.
2. Open it there. Android asks whether the app you opened it from, such as Files, may install apps. Allow it.
3. Open FSB, tap **Accessibility settings**, and turn on Full Self Browsing. An app installed this way usually meets Android's restricted settings first. Open **Settings → Apps → Full Self Browsing → App info → ⋮ → Allow restricted settings**, and try again.
4. [Pair over Wi-Fi](#pair-over-wi-fi).

Google Play Protect can warn about an app opened this way, and in some countries it can block one that asks for sensitive permissions. See [Distribution and verification](#distribution-and-verification). Installing with `adb` is the way round it.

A newer APK installs over an older one, and keeps the pairing and the vault, only when both were signed with the same key. A debug build is signed with the key of the computer that built it, and does not update itself.

## Install over ADB

Install Android SDK Platform Tools, put `adb` on your PATH, and enable USB debugging on your phone. Connect it to your computer and accept the device's authorization prompt. From the repository root:

```sh
npm ci --prefix mcp
npm run build --prefix mcp
adb devices
node mcp/build/index.js install --phone --serial DEVICE_SERIAL --apk /absolute/path/to/fsb-for-android.apk
```

The installer selects that serial, installs the APK, establishes `adb reverse tcp:7225 tcp:7228`, which carries the phone's own port 7225 to the cable listener on this computer's port 7228, and shows a single-use pairing QR that expires after 60 seconds. For a connected phone the QR is a Wi-Fi code, described in the next section. Add `--usb` for the cable code. An emulator always gets the cable code. Set up your MCP client to run `node /absolute/path/to/FSB/mcp/build/index.js` over stdio from the same desktop account, with no flag. A client entry written for an earlier build that still passes `--phone` to the server keeps working: the flag is accepted and ignored, and the server writes one line to stderr saying so. Open FSB for Android, choose **Scan pairing QR**, grant camera access when asked, then review the named agent and choose **Allow pairing**. If the code expires, rerun the installer for a fresh one. Use **Resume agent** after taking over the screen.

When `adb devices` lists no device in state `device`, the installer installs nothing, writes no file, says so on stderr, and exits 1. A phone listed as `unauthorized` is named, with the reminder to unlock it and accept its **Allow USB debugging** dialog.

If Android restricts accessibility for this install, open **Settings → Apps → Full Self Browsing → App info → ⋮ → Allow restricted settings**. Complete the phone's prompt, then enable Full Self Browsing under Accessibility and review its device consent screen. An ADB install can still require this tap. [Android Help](https://support.google.com/android/answer/12623953)

The reverse port mapping is the cable path and belongs to the current ADB connection. After a phone restart or lost tunnel, reconnect the phone and run `adb -s DEVICE_SERIAL reverse tcp:7225 tcp:7228`. For a new cable code run `node mcp/build/index.js pair --phone --usb`. A phone paired over Wi-Fi does not use this mapping.

Do not run `adb reverse tcp:7225 tcp:7225` by hand. That carries the phone's port to the hub itself, and the hub takes any socket on its loopback that says it is a second server process as one, with no secret asked. Any app on the phone could then dial its own port 7225, read the list of browsers and phones, and drive the phone and the browser through the hub. The cable listener on port 7228 takes a phone and nothing else: a first frame that is not a pairing code or a stored phone secret closes the socket. Check the mapping with `adb reverse --list`, which should show `tcp:7225 tcp:7228`.

Upgrading from an earlier build: the installer of every build from the app's own repository, before it moved into FSB, ran `adb reverse tcp:7225 tcp:7225`, and that mapping stays for as long as the phone stays plugged in and the adb server runs. A phone on it keeps working, because the hub port still takes a phone's pairing code and its stored secret, so nothing fails to tell you. The server tells you instead: the first time in a process that a phone comes in on the hub port, it writes one line to stderr. The line says the phone came in on the hub port through a cable mapping an earlier build set up, that any app on that phone can reach that port, and that `pair_phone` with `mode: "usb"` or `install --phone` moves the cable to port 7228. It carries no secret, no pairing code, and no device id. After an upgrade, with the phone still plugged in, run `adb reverse --list`. If it shows `tcp:7225 tcp:7225`, run `pair_phone` with `mode: "usb"`, `install --phone`, or `adb -s DEVICE_SERIAL reverse tcp:7225 tcp:7228`. The new mapping replaces the old one, and `adb reverse --list` then shows `tcp:7225 tcp:7228`.

The phone still dials its own `127.0.0.1:7225`, so the app and the pairing QR are the same as before. The cable path ends at the cable listener on port 7228 on this computer's loopback. A running server of this build opens it when this computer has a phone pairing that has not run out or a cable code that is still good, or when `pair_phone` asks for the cable, and closes it again when none of these holds and no phone is attached through it. `--no-lan` does not close it, because it is not on the network. Only one process holds it. See Known limits.

## Pair over Wi-Fi

Once the app is installed, the phone and the computer work without the cable when both are on the same Wi-Fi network. The first install still uses ADB or a manual sideload.

1. Start your agent. The MCP client runs `node /absolute/path/to/FSB/mcp/build/index.js` over stdio. The server opens its listener for the phone on port 7227 by itself: at startup when this computer already has a phone pairing that has not run out, and otherwise within about a second of a Wi-Fi pairing code being issued. On a computer with no phone it opens nothing. It closes the listener again within a few seconds of nothing needing it: no pairing that has not run out, no live Wi-Fi code, and no phone attached through it.
2. In a terminal on the same computer, from the repository root, run:

   ```sh
   node mcp/build/index.js pair --phone
   ```

   It prints a pairing QR, this computer's address, and the port.
3. On the phone, open FSB for Android and choose **Scan pairing QR**. The review screen names the computer's address on its Task line. Check that it is the address the terminal printed, then choose **Allow pairing**. The code expires after 60 seconds and works once.
4. Unplug the cable.

The connection is encrypted. The first time it runs, the server creates a key and a self-signed certificate in `~/.fsb/lan-identity.json`. The QR carries that certificate's SHA-256 fingerprint, and the phone connects only to a server that presents exactly that certificate, when it pairs and every time it reconnects. The listener accepts connections from private network addresses only. A device on the same network cannot pair without a fresh code from your terminal or from your agent, and a cable code is not accepted over Wi-Fi.

Scan only a code from your own terminal or your own agent's chat. A Wi-Fi code decides which computer on the network drives the phone.

### When the computer's address changes

The pairing code carries the computer's address as it is at that moment, and the phone saves it. On another network, or when the router hands the computer another address, that address is wrong. The phone then looks for the computer itself, and the pairing stays the same one:

1. Each time it signs in over Wi-Fi, the phone asks the server what the computer is called on a local network, and saves the answer, for example `Studio-Mac.local`. It is the name the computer's operating system answers to there. On macOS the server reads it with `scutil --get LocalHostName`, elsewhere from the hostname.
2. When the saved address stops answering, the phone asks the local networks it is on for that name: Wi-Fi, its own hotspot, USB tethering. The computer's operating system answers. The server sends nothing for this and opens nothing.
3. The phone dials the address it was told, and accepts only the certificate from its pairing code, as on every connection. The address is saved once the computer there has shown that certificate, and not before. A wrong or a forged answer costs one refused connection and nothing else.

The question names the computer, and other devices on that network can read it. So the phone asks three times after it comes onto a network: at once, a minute later, and two minutes after that. Then it asks once every ten minutes for as long as the computer stays away. Opening FSB on the phone, or tapping **Reconnect**, starts that count over. Nothing is asked while the phone is connected, over the cable, over mobile data or a VPN, or with **Reconnect automatically** off, unless you tap Reconnect.

Between two questions the phone keeps what it was told last, for as long as it stays on that network, and dials it in turn with the saved address. A computer answers to its name as soon as it is on the network, which can be minutes before you start your agent there. The phone then connects within seconds of the agent starting, without asking again.

This finds a computer on the same network as the phone and nowhere else. A network that keeps its devices apart keeps the phone from the computer whatever the address. A server from before this never says the computer's name, and a phone paired with one needs a fresh code when the address changes, as before.

Options:

- `pair --phone --usb` prints the cable code instead. The phone then dials through `adb reverse tcp:7225 tcp:7228`, which the command prints.
- `pair --phone --host 192.168.1.23` names this computer's address. Use it when a VPN hides the Wi-Fi address or the computer is on several networks. The address must be a private IPv4 address.
- `--no-lan` on the server keeps the Wi-Fi listener closed, in every server mode (stdio, `serve`, and `http`) and however the flag is written. Nothing is opened and the phone pairing file is not watched.
- `install --phone` accepts `--usb` and `--host` with the same meaning.

The HTTP mode (`serve`, or `http`) sets the listener up the way the stdio server does, from its own flags. Started with `--no-lan` it keeps the listener closed, also when `pair_phone` is called through that process.

When the phone does not connect:

- The terminal says nothing is listening on port 7227 yet. No server is running, or the one that is running was started with `--no-lan`. Start your agent, then run `pair --phone` again. A running server opens the listener about a second after it sees the code.
- The computer's firewall asks whether `node` may accept incoming connections. Allow it. The listener is TCP port 7227.
- Guest and corporate Wi-Fi often block traffic between devices on the same network. Use a network you control, or pair over the cable with `--usb`.
- The phone shows "Could not reach the computer on this Wi-Fi. Scan a fresh code." The phone dialled the computer's saved address and [looked for the computer on this network](#when-the-computers-address-changes), and found it at neither. Check that both are on the same network and that your agent is running, then open FSB on the phone, which makes it look again. If that does not help, run `pair --phone` again and scan the new code: the computer's system may not answer to a `.local` name, or the network may not carry the question.
- Only one server process holds port 7227. A second server process on the same computer waits and takes over the listener when the first exits. The phone is attached to the process that holds the port.
- Deleting `~/.fsb/lan-identity.json` makes the server create a new certificate. Every phone paired over Wi-Fi must then pair again.

The server uses four ports on this computer. Port 7225 is the loopback hub that browser extensions dial. Port 7226 is the HTTP mode and the local service. Port 7227 is the phone's Wi-Fi listener. Port 7228 is the phone's cable listener, where `adb reverse` carries the phone's own port 7225. The hub and the cable listener bind to loopback only.

Phone state has a file of its own. The phones paired with this computer, the pairing codes that are waiting, and the agent cap are in `~/.fsb/phone-auth.json`. Only the owner can read it: the file is mode 0600 and its directory is mode 0700. A symbolic link at `~/.fsb` or at the file itself is not followed: this build reads no pairing through it and writes none to it. This server does not write `~/.fsb/bridge-auth.json` when a phone pairs, when a code is issued or cancelled, or when the cap changes. A stock FSB install under the same account keeps that file as it wrote it, with its five keys, and keeps its browser pairing. A `pair --reset` replaces the browser session and removes no phone binding. This holds for the cable path and the Wi-Fi path alike.

There is one exception, and it happens once. A `bridge-auth.json` that still holds phone keys from an earlier build is rewritten with its five keys and the same five values, after the phone bindings have been stored in `phone-auth.json`. Pairing codes are carried over only when `phone-auth.json` did not exist yet, and only those that have not run out. The move is made at the start of every command of this build, `serve`, `http`, `stdio`, `pair`, `status`, and `doctor` included, before the command reads the file, so a server start does not replace the browser session. A command that moved phone keys says so in one line on stderr, with two counts. A command that finds phone keys still in the file after the move says that in one line on stderr; see Known limits. On a file with no phone keys the start reads it and writes nothing.

Every change this build makes to `phone-auth.json` holds a lock file beside it, `~/.fsb/phone-auth.lock`, so two processes of this build do not undo each other's pairings or codes. A process waits up to half a second for the lock. If it cannot take it, it writes nothing, and the command or tool that asked says the file could not be written or stored. A lock older than five seconds is taken as left behind by a process that stopped, and is removed. Each write also drops pairing codes that have run out and bindings that ran out more than a day before.

A `phone-auth.json` that this build cannot read, because it is not in this build's shape, cannot be opened, or is reached through a symbolic link, is left as it is and never replaced. Until it is fixed or removed, no phone can pair or sign in and no code is issued, and a call to a phone that is already attached is refused with `PHONE_PAIRING_UNREADABLE`: nothing is sent to the phone, and the phone stays attached.

As of 2026-12-11 the Wi-Fi path is covered by automated tests and by `node --import tsx android/scripts/check-lan-interop.mjs`, which runs the phone's own client against the real listener on one computer. It has not been run on a phone. See `android/DEVICE-GAP.md`, which also records the result of that script on the one-server build.

## Pair from chat

The server has a tool, `pair_phone`, so an agent can show the pairing code in the conversation. Ask the agent to pair a phone. The pairing screen in the app names both ways: the `fsb-mcp-server pair --phone` command and asking your agent. A published server from before 1.0.0 ignores `--phone` and prints the browser's diagnostic code instead.

`pair_phone` takes one optional argument, `mode`, which is `wifi` or `usb`. Left out, it is Wi-Fi when this computer has a local network address and USB otherwise. It needs no browser and no phone to be connected.

It returns three blocks:

- The QR as a PNG image.
- A JSON text block with `expiresAt`, `mode`, `address`, and `path`. `path` is the same PNG saved on this computer under `~/.fsb/pairing`. The directory is mode 0700 and the file is mode 0600. The file is deleted when the code is used through this process or when it runs out.
- The QR as text, for a client that shows no image. It is drawn with Unicode block characters and holds no colour codes or other control characters, only line breaks. Dark modules are the drawn blocks, so it scans as printed in a window with a light background. `node mcp/build/index.js pair --phone` in a terminal keeps the terminal rendering.

The code works once and lasts 60 seconds. Within one server process one code issued from chat is live at a time: a second call cancels the first and removes its image. Each server process keeps its own, so two MCP clients, or a client and `pair --phone` in a terminal, can each hold a live code. The phone still asks its owner to choose **Allow pairing**. The long-lived secret the phone receives when it pairs is in no tool result.

For `usb`, the tool asks its server's cable listener to open, then runs `adb reverse tcp:7225 tcp:7228` with the `adb` on PATH and no serial, so it expects one device. The phone must be plugged in with USB debugging on. Nothing the caller sends reaches adb.

When it cannot issue a code it says why and issues none: the listener is turned off because the server was started with `--no-lan`, nothing answers on port 7227, no local network address was found for `wifi`, the cable link could not be set up, nothing answers on port 7228 for `usb`, or a file under `~/.fsb` could not be written. Each Wi-Fi refusal names `mode: "usb"` as the other way. If the image cannot be made or saved after the code was stored, the code is cancelled. When even the cancellation cannot be written, the tool says so, and the code, which was never shown, runs out within a minute.

`pair_phone` is covered by automated tests with a fake phone. It has not been called from a real MCP client, and nothing has been scanned from a chat window.

## The phone as a browser

A connected phone is an entry in `list_browsers`, beside the Chrome and Safari entries. Its entry has:

| Field | Meaning |
|---|---|
| `browser` | The phone's key, `android-` and the first 8 characters of its device id |
| `kind` | `android` |
| `deviceName` | What the phone is called in Android's settings, such as "Zoe's Pixel". Its model when it has no name there, or when the app or the server is older than this |
| `model`, `appVersion` | The phone's model and the app's version |
| `foregroundApp` | The package and label of the app in front. The label is the name that app gives itself, so the server strips format characters from it and wraps it in `<<untrusted-content>>` markers, and the app sends it empty when it reads as instructions to an agent |
| `windows` | How many app windows the phone reports |
| `link` | `usb` or `wifi` |
| `bindingExpiresAt` | When the pairing runs out. `null` for a pairing with no end, and for one that is not stored |
| `bindingStored` | Whether `~/.fsb/phone-auth.json` holds this phone's pairing. `false` when it is not there or the file could not be read |
| `connectedAt`, `current` | As for a browser |
| `default` | Always `false` |
| `usage` | A short note on how the shared tools work on a phone |

A paired phone that is not connected is listed under `otherDevices` with its `deviceName`, a reason and a `usage` note:

| `reason` | Meaning |
|---|---|
| `unpaired_on_phone` | You unpaired it in the FSB app. It has to pair again |
| `stopped_on_phone` | You pressed Kill, or the app stopped the agent itself. `stoppedBy` says which: `owner_stopped`, `locked`, `advanced_protection` or `screen_injection`. FSB is off in Accessibility on the phone, and it has to be turned on there and paired again |
| `binding_expired` | The pairing ran out. It has to pair again |
| `not_connected` | The phone did not say why it left. It comes back by itself when the app connects, unless it was unpaired or stopped while it was out of reach, or by an app or server without this change |

The first two are there because the phone says so in the last frame it sends before it closes its connection, `device:unpaired`, with the reason and the time and nothing else. The server takes it only from the phone's own authenticated connection, ends that pairing in `~/.fsb/phone-auth.json`, keeps the reason in `~/.fsb/phone-endings.json`, and closes the connection. An MCP server cannot start a conversation, so the agent reads it at its next call to the phone or at `list_browsers`: what happened, that there is nothing to diagnose, and to call `pair_phone` when you want the phone back. A call the phone had not answered yet says that it may have run. No call to a phone that is away is answered with advice about a browser extension. A pairing ended this way leaves the list by itself, at the next pairing or at the first write of the file more than a day later. A phone that pairs again gets a new id.

This is in `fsb-mcp-server` 1.1.0 and later. A 1.0.0 server beside it does not open `phone-endings.json`, so it says only that such a pairing ran out, and goes on reading and pairing the other phones. Restart every MCP client after updating the server.

The phone says its name when it signs in, as `name` in `device:auth`, the first frame of every connection. So the server has it from the first connection on, also while the phone is locked or shows one of FSB's own screens, and a phone that was renamed shows its new name after it connects again. The app cuts a name to 64 characters, and sends the model in place of one that reads as instructions to an agent. The server takes out control and format characters, and keeps the name in `~/.fsb/phone-names.json`, which a 1.0.0 server does not open. The name goes from that file when its pairing is removed. It is in no log and in no usage report. `deviceName` is null for a phone that has not said its name since it was paired. It only shows which phone is which: a call names a phone by its id, since two phones can have one name.

For the other two reasons the note names the command that removes the pairing: `node mcp/build/index.js pair --phone --forget <browser>`, with the id `list_browsers` shows. That phone then has to pair again before it can be used, and if it is connected under that id it is closed at its next call. A binding that ran out is removed at the first write of the pairing file more than a day after it ran out. A binding that never ran out and is no longer used stays until it is removed this way.

A phone is never the default target, and `default` in `list_browsers` never names one. A call that names no browser goes to a browser, as before. To work on the phone, name it once: `open_tab` with `browser: "android"`, or with the phone's key, moves the session to the phone. Later calls in that session that name no browser stay on the phone. Naming a browser moves the session back. `list_tabs` with `browser: "android"` reads the phone's open apps and moves the session to the phone, as `open_tab` does. With only a phone attached and the session in no browser, a call that names no browser is refused with `BROWSER_NOT_CONNECTED`, and the hint names `browser: "android"`.

The tool names are the browser's. On a phone they mean:

| Want | Call |
|---|---|
| Open an app | `open_tab` or `navigate` with `app://<package>`, or an `https` link |
| See open apps | `list_tabs` with `browser: "android"` |
| Switch app | `switch_tab` with a window id |
| Recent apps, home | `press_key` with `recents` or `home`; `close_tab` goes home |
| Back | `go_back` |
| Press a control by its name | `click` with `text` |
| Choose from a list | `select_option` with the option's text as `value` |
| Long press | `right_click` |
| Settings pages, shortcuts, share | `search_capabilities`, then `invoke_capability` |
| FSB's own settings on the phone | `settings`; it changes only the safe ones |
| Browser-only tools | Refused with `TOOL_NOT_ON_PHONE` and a hint; nothing is sent |

The browser-only tools are `hover`, `execute_js`, `upload_file`, `drop_file`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, and `refresh`. The task runner (`run_task`, `stop_task`, `get_task_status`) and the two replay tools `get_session_replay` and `replay_session` are refused on a phone the same way. A phone's recordings are watched on the phone, so the hint for a replay tool names `list_sessions`, `get_session_detail` and `get_logs`. A refused call sends nothing to the phone and nothing to any browser. The separate `back` tool an earlier build had is gone. `go_back` does the same thing.

`capture_screenshot` on a phone returns the screen, or the part of it that `region` or `element` mode asks for, as the JPEG or PNG image the app sends. An answer whose image is missing, or whose bytes are not of the type it names, is returned as the error `SCREENSHOT_CAPTURE_FAILED` and not as an image. A browser's screenshot is read as before.

The vault tools take one more argument on a phone. `fill_credential` takes `ref`, and optionally `username_ref`, and `use_payment_method` takes `ref`: the field to fill, named by its ref in the phone's snapshot. A phone call without `ref` is refused with `invalid_arguments`. A browser never receives these arguments.

The tool descriptions are the browser's. An agent learns the phone's meaning from the `usage` note in `list_browsers`, from the hint on a refused call, and from the `phone-automation-guide` prompt.

The details in the phone's entry come from the app. An app build from before this change does not answer the question, and is listed with `deviceName`, `model`, `appVersion`, `foregroundApp`, and `windows` as null. It also answers `press_key` with `recents` with `key_unavailable`. A current build answers the question without reading the screen, so asking it never trips the app's screen guard and never stops the agent. It is listed without the details, but with its `deviceName`, while the phone is locked, while one of the app's own consent, pairing, or vault screens is open, while it is carrying out a capability, a recording, or an action you approved on the phone, or while an app you set to Off is in front. While one set to Ask is in front it is listed without that app's name. A phone whose agent is stopped has closed its connection and is listed under `otherDevices` as `not_connected`. Since 2026-12-16 (quick task 261216-pn4) no app in front stops the agent; before, a blocked app did. The answer carries no text from a window.

## Known limits

In this section a stock FSB server is a published one from before 1.0.0, without phone support.

- A stock FSB server that owns port 7225 refuses a phone's socket there. The cable no longer goes to that port: it ends at this build's cable listener on port 7228, so with a stock server owning port 7225 a phone on the cable can now pair, as a phone on Wi-Fi can. This has not been verified by a run.
- A stock FSB server attached to this build's hub as a second process does not list the phone. It sees its browsers as before.
- A phone on Wi-Fi belongs to the process that holds port 7227, and a phone on the cable to the process that holds port 7228. That process lists it and reaches it whether or not it owns port 7225. It does not pass the phone up to the hub, so other server processes on the computer see the phone only when the process holding its listener is also the hub.
- The combination of this build and a real stock FSB server on one computer has still not been run. The tests use this build's own hub, a stand-in hub, and the server's own functions for the browser pairing file. The shared state file is no longer the known problem with that combination: phone state is in `~/.fsb/phone-auth.json`, and `~/.fsb/bridge-auth.json` is left as a stock server writes it. The check to make by hand is in `android/DEVICE-GAP.md`.
- A stock FSB server that starts with `serve` or `http` while `~/.fsb/bridge-auth.json` still holds phone keys does not accept the file, and writes a new session with no bound extension and no phone keys. The browser pairing is replaced, and the phones must be paired again. This can happen only while the file still holds phone keys: the first command of this build that can move them out does so, and an item below says when it cannot. It is the server's behaviour for a file it does not accept, and it was already so before this change. A stock server started over stdio writes nothing in that case. It reads the file as no session, so it lets the browser extension in without the authority its pairing gives until the file holds five keys again.
- A server process of a build from before this change still keeps phone state in `~/.fsb/bridge-auth.json`. This build moves what it finds there at its next start. Until that old process is stopped, a pairing code issued by this build is unknown to it, so a cable pairing through a hub of the old build is refused.
- The browser helper that `install` sets up starts `serve` from its own installed copy of the package. `install` leaves an intact helper at the same version as it is, and a build from this repository carries the version number of the last release until it is raised. A helper set up by a stock install, or by an earlier build of this repository, keeps its copy, and the two items above apply to the server it starts. The helper itself only reads `~/.fsb/bridge-auth.json`, and answers that no session is available for a file it does not accept.
- If the phone keys in `~/.fsb/bridge-auth.json` cannot be moved when a command starts, for example because a directory or a symbolic link is at `~/.fsb/phone-auth.json`, that file is one this build cannot read, or another process holds its lock throughout, `~/.fsb/bridge-auth.json` is left with its phone keys in it, and the command says so in one line on stderr. The line names what kept them there and what to do for that cause, for example to move an unreadable `~/.fsb/phone-auth.json` aside, and it carries no value from either file. The same happens when `~/.fsb/bridge-auth.json` is not in the shape an earlier build of this repository wrote, in which case its phone keys are not moved at all. A `serve` or `http` start of this build then does not start, and exits 1: it would replace that file, and the phone keys would be lost. `stdio`, `pair`, `status`, and `doctor` go on and write nothing to that file, and a phone whose keys are still there is not known to them. Every start tries the move again.
- A phone holds one of the hub's 16 slots, shared with browsers. A phone that finds the hub full is closed with code 1013. A pairing attempt on a full hub is closed the same way before its code is spent, so the code is still good within its 60 seconds.
- A call in flight to a phone this process holds on its Wi-Fi or cable listener goes on when this process loses its connection to the hub, stops being the hub, or hands the hub over, and the phone's answer settles it. A call in flight to a phone that another process holds, reached through the hub, is rejected when this process loses its connection to that hub. That phone stays attached there, and the next call reaches it. A phone that came in on the hub port itself is closed, with the calls in flight to it, when its process stops being the hub.
- Behind a hub that sends no browser list, a process that holds a phone lists that phone alone. The hub's one browser cannot be named there. A call that names no browser still reaches it, unless the session is on the phone or the client was set up to start there. If that hub says it has no browser, such a call is told that only the phone is there.
- `status` and `doctor` describe a phone in a browser extension's words. With only a phone attached they say no extension is connected (`Ext: no`), and list the phone as `Browser android-<key>: extension version unknown, paired`. `wait-for-extension` does not count a phone as an extension.
- If the socket is turned away, or closes before the phone is sent its secret, the binding the code made is removed again, and the phone pairs again with a new code. If the secret was sent and the phone did not keep it, the binding stays. It shows under `otherDevices` as `not_connected` until it is removed with `pair --phone --forget`, or until the first write of the pairing file more than a day after it runs out at 60 days.
- When the session is on the phone, the top-level `default` in `list_browsers` still names a browser, the one a session in no browser would reach, or is null when only phones are attached. It does not say where this session's calls that name no browser go: the top-level `current` and the phone's `current: true` say that, and with more than one entry the hint says the session stays on the phone.
- `run_task`, `stop_task` and `get_task_status` are refused on every phone. A terminal cannot start [the phone's voice autopilot](phone-capabilities.md#voice), which only the person holding the phone can. There is no remote phone: a phone pairs over the USB cable or the same Wi-Fi only.
- `npm install` in `mcp` reported four advisories on the server's own pins on 2026-12-11: `zod` 3.25.76 (high), `@modelcontextprotocol/sdk` 1.32.2 through `@hono/node-server` (two, moderate), and `esbuild` through the dev dependency `tsx` (low). The pins were not changed.
- Moving to a new phone does not carry the pairing, the vault or session recordings. They are kept out of backup and out of phone-to-phone transfer. A binding belongs to one phone, and the vault's key never leaves the phone it was made on. Pair the new phone with a fresh code, and save its logins and cards again. The old phone's binding shows under `otherDevices` until it is removed with `pair --phone --forget <browser>`.
- Nothing in this document's phone sections has been run on a phone. See `android/DEVICE-GAP.md`.

## Distribution and verification

ADB installs can continue without Android developer verification and do not require the advanced sideloading flow. For invitational non-ADB testing, Google's limited-distribution account supports sharing apps with a capped number of devices. Check the official FAQ for the current cap and use the documented invite flow. [Android developer verification FAQ](https://developer.android.com/developer-verification/guides/faq?authuser=8)

Android developer verification initially applies in Brazil, Indonesia, Singapore, and Thailand on certified devices, with broader rollout scheduled for 2027 and beyond. [Android developer verification](https://developer.android.com/developer-verification/guides)

Google's separately announced Play Protect enhanced fraud protection pilots covered Singapore, Brazil, Hong Kong, India, Kenya, Nigeria, the Philippines, South Africa, Thailand, and Vietnam. Those pilots address Internet-sourced sideloads involving sensitive permissions. [Google Play Protect pilot announcement](https://blog.google/security/how-we-kept-google-play-android-app-ecosystem-safe-2024/)

## Google Play decision

Keep this autonomous agent off Google Play. The current product uses Android Accessibility to carry out steps planned by an agent. Google Play's rules prohibit that use for apps in this category. A future deterministic scripted app would need its own product decision. [Google Play Accessibility policy](https://support.google.com/googleplay/android-developer/answer/10964491)
