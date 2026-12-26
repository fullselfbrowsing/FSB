# Android phones

The same server that drives your browsers can drive a nearby Android phone. The phone runs the FSB for Android app and connects to this computer over the USB cable or the same Wi-Fi. An agent finds it in `list_browsers` and uses the tools it already knows.

The app, [FSB for Android](https://github.com/fullselfbrowsing/FSB/tree/main/android), is in the same repository. This package does not carry it. Without a paired phone nothing here is active: the server opens no phone listener, and calls that name no browser go where they always did.

[Install the app](#install-the-app) · [Pair](#pair-a-phone) · [Use it](#use-the-phone) · [Tools on a phone](#tools-on-a-phone) · [Ports and files](#ports-and-files) · [Limits](#limits)

## Install the app

Get the APK from the [Releases page](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android). You can open it on the phone and allow the install there.

To install it from the computer instead, install the Android SDK Platform Tools so that `adb` is on your PATH, turn on USB debugging on the phone, connect it, and accept its authorization prompt. Then run:

```bash
npx -y fsb-mcp-server@latest install --phone --apk /path/to/fsb-for-android.apk
```

With several devices connected, name one with `--serial <id>`. The command installs the APK, runs `adb reverse tcp:7225 tcp:7228` for the cable, and prints a pairing code.

If Android restricts accessibility for the app, open **App info → More → Allow restricted settings** on the phone first. Then turn on Full Self Browsing under Accessibility.

## Pair a phone

Ask your agent to pair a phone. It calls `pair_phone`, which returns the code as an image, as text, and as a JSON block. Or print the code in a terminal:

```bash
npx -y fsb-mcp-server@latest pair --phone
```

On the phone, choose **Scan pairing QR**, check that the address shown is this computer's, and choose **Allow pairing**. A code works once and lasts 60 seconds. A pairing lasts 60 days.

| Option | Meaning |
|---|---|
| `--usb` | Pair over the cable instead of Wi-Fi. `pair_phone` takes `mode: "usb"`. |
| `--host <ipv4>` | This computer's private address, when a VPN or a second network hides the right one. |
| `--no-lan` | On the server: never open the Wi-Fi listener. |
| `--forget <id>` | With `pair --phone`: remove a pairing by the id `list_browsers` shows, such as `android-1a2b3c4d`. |

Scan only a code from your own terminal or your own agent. The code decides which computer drives the phone.

The Wi-Fi connection is encrypted. The server makes its own certificate the first time, and the code carries the certificate's fingerprint, so the phone connects only to that server. The listener takes private network addresses only.

## Use the phone

A connected phone is an entry in `list_browsers` with `kind: "android"` and an id such as `android-1a2b3c4d`. Its `deviceName` is the name the phone has in Android's settings, such as "Zoe's Pixel", so you can ask an agent for the phone by that name. The entry also says which app is in front, whether the link is `usb` or `wifi`, and when the pairing runs out. A paired phone that is away is listed under `otherDevices` with its name and the reason.

A phone is never chosen by default. Name it once, with `browser: "android"` or its own id in `open_tab` or `list_tabs`, and later calls in that session stay on it. Name a browser to go back.

## Tools on a phone

The names are the browser's. Refs from `get_page_snapshot` and `get_dom_snapshot` work as they do on a page. The `phone-automation-guide` prompt explains the rest to an agent.

| To | Call |
|---|---|
| Open an app | `open_tab` or `navigate` with `app://<package>` or an `https` link |
| See the open apps | `list_tabs` with `browser: "android"` |
| Switch app | `switch_tab` with a window ID |
| Go home, or see recent apps | `press_key` with `home` or `recents` |
| Go back | `go_back` |
| Press a control by its name | `click` with `text` |
| Choose from a list | `select_option` with the option's text as `value` |
| Long press | `right_click` |
| Read or change the FSB app's own settings | `settings`. The agent can change the theme, the pill's place, highlights, ripples and the screenshot size. The rest are read-only |
| Open a settings page, shortcut or share sheet | `search_capabilities`, then `invoke_capability` |
| Fill a login or a card from the phone's vault | `fill_credential` or `use_payment_method`, with `ref` naming the field |

These tools are for browsers only. On a phone they are refused with `TOOL_NOT_ON_PHONE` and a hint, and nothing is sent to it: `drop_file`, `execute_js`, `fill_sheet`, `get_session_replay`, `get_task_status`, `go_forward`, `hover`, `read_sheet`, `refresh`, `replay_session`, `run_task`, `search`, `set_attribute`, `stop_task` and `upload_file`.

`fill_credential` takes `ref` and `username_ref`, and `use_payment_method` takes `ref` and `fields`, for a phone only. A browser is never sent them. The phone fills the values itself: no password or card number passes through this server.

A server started with `--tools compact` drives a phone the same way: each tool above is an operation of `fsb_read`, `fsb_nav`, `fsb_act` or `fsb_sensitive`, under the same name, and is refused or sent exactly as the tool would be. `fsb_read {"op": "help"}` marks the operations a phone can run. The FSB for Android app needs no change for it: the phone is sent the same messages in either mode, one for each operation.

## Ports and files

| Port | Use |
|---|---|
| 7225 | The loopback hub that browser extensions dial |
| 7227 | The phone's Wi-Fi listener. Open only while a phone is paired or a Wi-Fi code is waiting |
| 7228 | The phone's cable listener, on loopback. Open only while a phone is paired or a cable code is waiting |

Do not run `adb reverse tcp:7225 tcp:7225`. It carries the phone's port to the hub itself, where any app on the phone could reach your browsers. The cable listener on 7228 takes a phone and nothing else.

Pairings are kept in `~/.fsb/phone-auth.json` and the Wi-Fi certificate in `~/.fsb/lan-identity.json`, both readable by you alone. When a phone is unpaired or stopped from its own side, the reason is kept in `~/.fsb/phone-endings.json`, so that an agent can be told. What each phone is called is in `~/.fsb/phone-names.json`, and goes when its pairing is removed. The browser pairing in `~/.fsb/bridge-auth.json` is not used for phones. Deleting the certificate means every phone paired over Wi-Fi has to pair again.

## Limits

- The phone and the computer must be on the same Wi-Fi network or joined by the cable. There is no remote connection.
- Guest and corporate Wi-Fi often block traffic between devices. Use `--usb` there.
- Your firewall may ask whether `node` may accept connections on port 7227. Allow it for Wi-Fi.
- When the computer's address changes, on another network or after the router hands out a new one, the phone finds the computer again on the network they share and keeps its pairing. It asks the network for the name this computer answers to there, which the phone learns from the server at each sign-in over Wi-Fi, and it still accepts only the certificate from its pairing code. If it does not find the computer, run `pair --phone` again and scan the new code.
- A server from before phone support cannot hold a phone. When one owns port 7225, a phone connected to a newer server beside it is listed by that newer server only.
- A phone counts as one of the hub's 16 connections.
- `status` and `doctor` describe browser extensions. They list a phone by name, but with only a phone attached they still say that no extension is connected.
