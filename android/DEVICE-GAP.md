# Device gap

adb is not on PATH. The platform-tools binary at `~/Library/Android/sdk/platform-tools/adb` started and listed no emulator or device in state device.

The cross-app sequence is launcher, then a messaging app, then calendar.
status: not-run
The demo was not run.

Package presence was not checked. `pm list packages` is not a completed task. No emulator was started.

google-services.json is absent. FCM is not configured. A missing Firebase app is a visible notification, not a wake. The cross-app task was not run.

On 2026-12-11, SDK platform-tools ADB again listed zero devices. Pairing, biometric fills, live triggers, replay, and the signed APK installation were exercised with automated tests and harnesses where possible. No Pixel, Samsung, or logged-in third-party app was available for on-device acceptance. No Fly deployment was performed.

On 2026-12-11, after the Wi-Fi pairing work, SDK platform-tools ADB listed zero devices again. Wi-Fi pairing, the pinned reconnect after a server restart, and refusal of an altered fingerprint were not run on a phone. No emulator was started and the app was not installed or launched. The automated cover is `lan-tls.test.ts`, `lan-listener.test.ts`, `lan-start.test.ts`, `pair-qr.test.ts`, and `install-phone.test.ts` in `mcp/test`, the Android `PairingPayloadTest`, `PinnedTlsTest`, `BridgeClientTest`, and `ConsentShellTest`, and `android/scripts/check-lan-interop.mjs`, which ran the phone's Kotlin bridge client on the desktop JVM against the real listener on this computer's private address: a wrong fingerprint was refused, the right one paired, the client reconnected with its stored secret and fingerprint, and it answered a request from the server.

Not covered without a phone: Android's own TLS stack reading the server's certificate, the camera reading the denser Wi-Fi code from a terminal, the consent and failure wording on a screen, the computer's firewall prompt, and an access point between two real devices. The signed release candidate in `.context/release/` was built before this work and does not contain it. A debug APK was assembled from the current source and not installed.

On 2026-12-11, for session playback (Phase 9), `adb devices` listed zero devices. No emulator was started and the app was not installed or launched. These checks from `android/.planning/phases/09-session-playback/09-VALIDATION.md` were not run on a phone:

- No permission prompt appears while a session is recorded.
- The overlay animation in playback renders at 30 fps or better: after Watch, `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` shows a 90th-percentile frame time under 33 ms.
- Stills carry no frozen bead under the animated one.
- A password screen is recorded as a slate.
- An agent `capture_screenshot` right after an action succeeds.
- Bytes per session against the 2 to 3 MB estimate for a 30-action session.

The 30 fps condition is unmeasured. The player advances on the display's frame clock with `withFrameNanos`, and only the stage and the scrubber's track redraw each frame. That is the design for the display rate, not a measurement of it. The automated cover is `ScreenshotGateTest`, `SessionRecordingTest`, `RecordingStoreTest`, `RecordingTimelineTest`, `StoryboardTest`, `RecordingPlayerTest`, `IndicatorTest` and `SessionJournalTest` in `android/app/src/test`, `phone-surface.test.ts` in `mcp/test`, and the forbidden scan, which fails on any screen-recording reference.

On 2026-12-11, for quick task 261211-huo (three review fixes), `adb devices` listed zero devices. These were not run on a phone: deny the camera permission twice on the scan screen, tap "Open camera permission settings", open Permissions, allow the camera, return, and confirm the accessibility service is still on and pairing continues; and confirm the overlay pill fades in without a scale or bounce. The automated cover is `ConsentShellTest`, `SessionRecordingTest` and `IndicatorTest` in `android/app/src/test`.

## Phase 10: one server

On 2026-12-11, at the end of Phase 10 (one server, the phone as a browser), the by-hand check was not run. It needs a phone, a running MCP client, and the app, and no step in the phase starts them. adb was not run, no emulator was started, the app was not installed or launched, the server was not started as an application, and no APK was assembled. Nothing in Phase 10 has been run on a phone or from a real MCP client.

The by-hand check, for the owner:

1. Point the MCP client at `node /absolute/path/to/FSB/mcp/build/index.js` with no flag.
2. Keep Chrome connected with the FSB extension.
3. Ask the agent to pair a phone.
4. Scan the QR shown in chat with FSB for Android and choose **Allow pairing**.
5. See both the browser and the phone in `list_browsers`.
6. Open Settings on the phone: `open_tab` with `browser: "android"` and `app://com.android.settings`.
7. Read a snapshot with `get_page_snapshot`.
8. List Chrome's tabs in the same session: `list_tabs` with `browser: "chrome"`.

The cable link, after the code review (CR-02). The tunnel no longer goes to the hub port: `install --phone` and `pair_phone` with `mode: "usb"` run `adb reverse tcp:7225 tcp:7228`, and the phone's own port 7225 reaches a listener on this computer's loopback port 7228 that takes a phone and nothing else. The check to make by hand, with the phone plugged in and paired over the cable:

1. `adb reverse --list` shows `tcp:7225 tcp:7228`, and no line that maps the phone's port to `tcp:7225` on this computer.
2. From the phone, open a WebSocket to `ws://127.0.0.1:7225` with no Origin and send `{"type":"relay:hello","instanceId":"check"}` as the first frame, for example from a terminal app on the phone. The socket is closed with code 1008, nothing is sent back, and `list_browsers` on this computer is unchanged.
3. The paired phone is still listed in `list_browsers` with `link: "usb"`, and a snapshot can be read from it.

On a computer with an earlier tunnel still in place, `adb reverse --remove tcp:7225` before step 1. What stands in for these steps, in `mcp/test/cable-listener.test.ts` and `mcp/test/pair-phone.test.ts`: "its port is 7228, beside the other three, and the tunnel to it is one fixed adb command", "a first frame of relay:hello, an mcp: frame, an ext: frame, or text that is no frame is closed and registers nothing", "a phone pairs through it with a cable code and is listed with link usb, and its secret then signs in through it", and "over the cable the tunnel ends at the cable listener, which is asked for first, and nothing the caller sends reaches adb". They use a listener on a port the system picks and do not show what adb or the phone's own network stack do.

After an upgrade from an earlier build (code review iteration 2, WR-102). Every earlier installer ran `adb reverse tcp:7225 tcp:7225`, and that mapping outlives the upgrade while the phone stays plugged in. The check to make by hand, with the phone left plugged in from an earlier build and nothing re-run:

1. `adb reverse --list` still shows `tcp:7225 tcp:7225`.
2. Start the server of this build, with no other server holding port 7225. When the phone signs in, stderr has one line saying a phone came in on the hub port through a cable mapping an earlier build set up, that any app on that phone can reach that port, and that `pair_phone` with `mode: "usb"` or `install --phone` moves the cable to port 7228. The line has no secret, no pairing code, and no device id, and it is not written again in that process.
3. Run `pair_phone` with `mode: "usb"`, or `install --phone`. `adb reverse --list` then shows `tcp:7225 tcp:7228` and no `tcp:7225 tcp:7225`, and once the phone has signed in again it is listed with `link: "usb"`.

What stands in for these steps is `mcp/test/phone-slot.test.ts`: "the first phone on the hub port writes one stderr line per process about the old cable mapping, with no secret and no device id, and a browser or a listener's phone writes none". It attaches fake phones to a hub on a port the system picks and does not show what adb does.

The app must be built from this source. Any APK built before this phase, including the release candidate the entry above names, has no answer to `mcp:get-diagnostics`, no `recents` key, and the old pairing copy. That folder is not in this worktree.

What stands in for each step, with a fake phone and a fake extension on real loopback sockets, in `mcp/test`:

| Step | Automated test |
|---|---|
| 1. No flag on the server | `lan-autostart.test.ts`: "the entry point writes the notice to stderr, starts the listener through the one helper, and passes no phone option", "--phone on the server is one stderr line and nothing else" |
| 2. Chrome stays connected | `hub-stock.test.ts`: "one extension attaches as one chrome roster entry"; `phone-slot.test.ts`: "a pinned extension attaching does not close a phone" |
| 3. The agent pairs | `pair-phone.test.ts`: "the handler returns a code with no browser and no phone attached", "with an address on the local network and no mode, it pairs over Wi-Fi", "createRuntime registers pair_phone and the phone guide" |
| 4. The code is scanned and used | `pair-phone.test.ts`: "a phone that pairs through this server with the code removes the image at once", "the code works once, and its image goes the moment it is used"; `phone-slot.test.ts`: "a phone that pairs and authenticates through the Wi-Fi listener is a wifi entry" |
| 5. Both are listed | `phone-list-browsers.test.ts`: "a connected phone is listed with what it says about itself and how to use it", "a browser and a phone together get the hint for a choice, and the default is the browser" |
| 6. An app is opened on the phone | `phone-browser.test.ts`: "an unnamed call reaches the extension and browser android reaches the phone", "later calls in the session stay on the phone" |
| 7. A snapshot is read | `phone-adapt.test.ts`: "the other reads and the task outcome pass as upstream built them"; `device-socket.test.ts`: "authenticated device holds an android slot and receives a server-stamped snapshot" |
| 8. Chrome's tabs in the same session | `phone-held-tools.test.ts`: "a relay of another hub lists its own phone beside the hub's browser, and one session works on both"; `phone-browser.test.ts`: "an unnamed call reaches the extension and browser android reaches the phone" |

These tests show the server's side of each step. The fake phone answers from a script, so none of them shows what the app draws, reads, or does.

The app's side of Phase 10 is three small changes: the answer to `mcp:get-diagnostics`, the `recents` key, and the pairing copy. On the JVM, `DiagnosticsTest` shows the answer's six keys and its wire shape, and that the bridge client answers the question before its screen guard. `RecentsKeyTest` shows the key reaching the gesture sink through the executor, and the platform sink asking for the recent apps action for `recents` and `keycode_app_switch`, and for no action over the app's own protected screens. `PairCopyTest` shows the copy. The function in the accessibility service that fills the answer is checked against the source text only, and the platform's own global action is not run on the JVM. They need a running accessibility service, so whether a real phone reports its model, app version, front app, and window count, and whether `press_key` with `recents` opens the recent apps screen, is not known until step 5 and one `press_key` call are run by hand.

The bridge answers `agent:register` for a phone itself and never sends the phone that frame (`phone-slot.test.ts`: "agent:register addressed to a phone is answered by the bridge and the phone is sent nothing"; `phone-browser.test.ts`: "the phone is never sent agent:register"). The app's not-ready answer to that frame is therefore on no path and needs no device check.

The phone's own envelope ping was checked against a fake phone that sends the frame `BridgeClient` sends (`phone-slot.test.ts`: "the phone's own ping is answered with mcp:pong and counted as a heartbeat", "a phone that keeps pinging outlives the heartbeat timeout, and one that stops is reaped"). The app's 25 second interval is asserted in `BridgeClientTest`.

`node --import tsx android/scripts/check-lan-interop.mjs` was run on 2026-12-11 on the one-server build and exited 0. It ran the phone's Kotlin bridge client on the desktop JVM against the real listener on this computer's private address, on a port the system picked. Its three lines were "ok the phone client answered a request sent over the Wi-Fi listener", "ok the pairing token was spent exactly once", and "ok the phone client test ran and passed". In that run the client refused a wrong fingerprint, paired, reconnected with its stored secret, was held by the bridge as a browser of kind `android`, and answered an `mcp:ping` the server sent it by its browser key. The run lasts a few seconds, so it does not show the client's own 25 second ping keeping its slot alive. The script was run again on 2026-12-11 after plan 10-07 moved phone state to `~/.fsb/phone-auth.json`. It exited 0 with the same three lines.

Also not run, from the phase's list of manual checks:

- `node mcp/build/index.js --phone` from a real MCP client, to read its one stderr line. Starting the server binds ports a running FSB install may hold. The line and the entry point are covered by `lan-autostart.test.ts`.
- A real phone left idle for two minutes and then listed, to show it stays attached past 90 seconds on its own ping.
- The recent apps screen and blocked apps (code review IN-64, reasoned from the code and not seen on a device). `press_key` with `recents` puts the launcher in front, and the check for a blocked app looks at the package in front, so a snapshot or a screenshot taken on the recent apps screen may show the titles of blocked apps in the list, and the thumbnails of those that do not set `FLAG_SECURE`. No code was changed for it. The check to make by hand:

  1. By hand, open an app the control panel lists under "Show blocked packages", for example an SMS or banking app, then open an app that is not on that list.
  2. Call `press_key` with `recents`, then `get_page_snapshot` and `capture_screenshot` on the phone.
  3. Look for the blocked app's title in the snapshot, and for its title or thumbnail in the screenshot.

  If either shows it, the recent apps screen has to be treated as protected for snapshots and screenshots, or the task cards of blocked apps left out of both. Nothing in the JVM tests stands in for this: what the launcher draws there is the phone's own.
  Changed on 2026-12-16 by quick task 261216-pn4: there is no blocked list and no "Show blocked packages" any more; in step 1, open an app set to Off under Rules instead.
- The pairing image in a chat client. Whether a client shows the PNG block depends on the client. The saved file's path in the reply is the fallback. Since the code review the text code is Unicode block characters with no colour codes or other control characters (`pair-phone.test.ts` checks every byte); whether a chat client shows it in a font where the blocks line up, and whether the app scans it from that screen, has not been tried.
- This build beside a real stock FSB server. No real stock FSB server was run. The tests use this build's own hub, a stand-in hub, and upstream's own functions for the browser pairing file. A stock 0.95.0 server refuses a phone's socket on port 7225 and does not list a phone as a relay of this build's hub. It accepts `~/.fsb/bridge-auth.json` only with exactly its five keys. Since plan 10-07 this build keeps phone state in `~/.fsb/phone-auth.json` and leaves `~/.fsb/bridge-auth.json` as a stock server writes it, so the two installs are meant to run under one account with nothing set apart for either. The check to make by hand, for the owner:

  1. With a stock FSB server running under the same account and its browser extension paired, note a checksum of `~/.fsb/bridge-auth.json`, for example with `shasum -a 256`.
  2. Start this build from an MCP client and pair a phone. With the stock server holding port 7225 the phone pairs over Wi-Fi, or over the cable, whose tunnel since the code review ends at this build's cable listener on port 7228 and not at the stock hub. The cable case has not been run.
  3. Take the checksum again. It is the same, or it changed exactly once, to the five keys with the same values, if the file held phone keys from an earlier build.
  4. Confirm that the stock server still reports its extension as paired, and that this build lists the phone in `list_browsers`.

  What stands in for it, in `mcp/test/shared-file.test.ts`, with fake sockets on loopback and a temporary home directory:

  | Step | Automated test |
  |---|---|
  | 1 to 3, a file with no phone keys | "with no browser pairing file, pairing a phone creates none", "with a browser pairing file in place, pairing a phone leaves it byte for byte as it was" |
  | 3, the one change to a file that held phone keys | "pair --phone on a machine whose browser pairing file holds phone keys moves them and leaves the session as it was", "a serve start on a browser pairing file that holds phone keys keeps the session and the bindings", "a server that starts on a machine whose browser pairing file holds a phone binding moves it and opens the listener" |
  | 4, the stock server keeps its pairing | "a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file", "a device origin cannot become the extension origin" |
  | 4, this build keeps its phone | "a held phone outlives the writes a stock server makes to the browser pairing file", where upstream's own functions write the file in place of a stock server and a stand-in hub holds the port |

  These show this build's side. What a real stock server does when this build joins its hub as a second process, and what its extension reports afterwards, is not known until the check is run.

On 2026-12-14, quick task 261214-f7j kept the pairing binding, a pending pairing code, the vault entries and session recordings out of cloud backup and phone-to-phone transfer. Whether a manufacturer's transfer tool honours the device-transfer rules was not checked: that needs two phones. To check by hand, move a paired phone with a saved login to a new phone with the maker's transfer tool, install the app there, and confirm the new phone asks to pair, lists no saved logins, and has no recorded sessions. `BackupRulesTest` checks the rules files and the manifest.

On 2026-12-16, quick task 261216-0bo let the phone's owner take screenshots and screen recordings of the app's consent, control panel, playback, pairing scan, confirmation and reply-sharing screens. The vault screen still refuses every capture. The app's card in the recent apps screen is blank from Android 13, because the agent can take a screenshot there. On Android 11 and 12 the card shows the last of those screens. None of them draws a secret. This was not checked on a phone. The check to make by hand, after installing a debug APK built from this source:

1. Take a screenshot with the power and volume down keys on the consent screen, the control panel, the pairing scan screen and a confirmation sheet. Each is saved.
2. Do the same on the phone vault screen. It is refused.
3. Open the recent apps screen. The app's card shows no picture of the app on Android 13 and later.
4. With a session running, call `capture_screenshot` while the consent screen is open. It is refused with `capture_refused`, as before.

`ScreenCaptureTest` checks the source: the vault is the only screen with `FLAG_SECURE`, every other screen blanks its recent apps card, and the agent's capture still refuses each screen.

On 2026-12-16, quick task 261216-302 made the app play the showcase's brand fold as a 2.5 s splash when it opens from the launcher: "Full Self-Browsing" fades in, folds into the FSB mark on the site's own timings, and fades out over the control panel. It was screen-recorded once on the owner's Galaxy S24 Ultra (Android 17, system dark mode, every animation scale at 0.5), started over adb with the launcher's intent while another app was in front, a warm start. The system splash was plain black with no icon, the fold matched the site frame by frame, and the control panel showed at 2.5 s on real time. The launch transition hid the first 75 ms of the 250 ms fade-in, so the name first showed at about half its opacity.

Not checked:

- A Pixel, or any phone but the S24 Ultra.
- A tap on the launcher icon, and a cold start. The recorded launch was a warm start from adb, over another app.
- Light mode on a phone. The S24 Ultra was in dark mode.
- A light-mode cold start on Android 12 to 14 (API 31 to 34). The launch theme draws the product background under clear system bars, so the system splash should be one plain cream screen with dark bar icons (code review WR-01). `theLaunchWindowPaintsTheProductBackgroundUnderClearBars` checks the theme, not the screen.
- Android 11 (API 30), which has no system splash. Its starting window follows the system's day or night. With the in-app appearance set against the system's, one frame of the other background can show before the splash draws.
- The first launch after this update with the in-app appearance set against the system's. The system has no stored splash theme yet, so that launch's system splash follows the system's day or night. The recorded launch was the first after the update, with both dark.
- The in-app Light or Dark setting carried to the next launch's system splash through `setSplashScreenTheme`.
- Reduced motion. With Remove animations on (animator scale 0), the name shows until 1.2 s and the mark until 2.5 s, with no fades and no frames in between.
- TalkBack. With touch exploration on, the splash does not play.
- A rotation or a fold mid-splash. The activity is recreated with saved state, so the splash ends and the control panel shows.
- Leaving mid-splash. The splash ends when the app stops, and coming back shows the control panel.
- A launcher tap on a live task that was opened from the notification. Android stacks a second control panel on top here, as it did before this task, and the gate's `isTaskRoot` keeps the splash off it (verifier finding).
- The bound tap. While an agent is bound, the first tap fades the splash out over 250 ms; with no agent bound, taps do nothing. No tap was injected on the owner's phone.

The check to make by hand, after installing a debug APK built from this source:

1. On an Android 12 to 14 emulator in light mode, open the app from the launcher. The system splash is cream from edge to edge, with no icon and no dark status bar, and the name fades in on the same cream.
2. Set the app's appearance to Dark with the system in light mode, swipe the app away, and open it again. The system splash and the splash are black. On Android 11 a frame of cream may show first.
3. Turn on Remove animations and open the app. The name shows, then the mark, then the control panel, with nothing in between.
4. Turn on TalkBack and open the app. The control panel shows at once.
5. Open the app, and rotate the phone before 2.5 s. The control panel shows.
6. With an agent bound, open the app and tap once before 2 s. The splash fades out at once and the agent is not paused. With no agent bound, a tap does nothing.
7. Swipe the app away. With an agent bound, open the app from the notification's "Open controls", press Home, then tap the launcher icon. The control panel shows with no splash.

`BrandFoldTest` checks the timeline, the taps, reduced motion, the geometry and the launch gate. `BrandFoldParityTest` checks every fold track, the B's path and the colours against the vendored showcase files, and the launch themes, the manifest and the wiring in the source.

On 2026-12-16, quick task 261216-4ct made the phone vault one KeePass file, `fsb-phone-vault.kdbx`, in FSB's own-file format, opened by a 32-byte key that the existing Keystore key wraps. Each fill, add, remove and move of the earlier vault's entries takes one fingerprint: the key is unwrapped (or wrapped, on the first write), the file is opened, changed and saved on the app's one vault thread, and the key is zeroed. Listing reads a plaintext index with no prompt. The settings screen gained a "Move N entries to the new vault" row, and its add, list and remove now go through the file. None of this was checked on a phone. The JVM tests use the real file code and fakes for the Keystore and the prefs.

Not checked:

- kotpass on ART: its XML parser and the crypto providers it reaches (AES, HMAC-SHA256, GZip) on Android 11 to 17, rather than the JVM.
- One fingerprint per fill, add, remove and move write, and no second prompt from the Keystore after the first.
- A move of real legacy entries from a phone that ran an earlier build: one prompt per entry, one more for the write, the old entries gone only after it, and a cancel at any prompt deleting nothing. Whether a new prompt shows cleanly right after the last one closes was not checked.
- `KeyPermanentlyInvalidatedException` after a new fingerprint enrollment: a fill should answer `vault_key_invalidated`, the settings screen should offer "Start a new vault" behind a confirm dialog, and the file should stay as it was until the owner confirms. On a phone with no vault file and no wrapped key, the first save should replace the Keystore key and save with one fingerprint, and the earlier vault's entries should show as unable to be moved.
- The time a fill takes to open the file, from the fingerprint to the first typed character. A JVM opens a small own file in tens of milliseconds.

The check to make by hand, after installing a debug APK built from this source:

1. On a phone that saved a login and a card with an earlier build, open the phone vault in the app. The "Move 2 entries to the new vault" row shows. Tap it and cancel the second prompt. The row still says 2 entries, and the list below it is unchanged.
2. Tap it again and approve each prompt. The row goes away, and the list shows the login under its app's name and the card as its brand and last four.
3. Add a login and a card, and remove one. Each takes one fingerprint.
4. With an agent paired and the login's app in front, call `list_credentials`, then `fill_credential`. The fill takes one fingerprint and types the password.
5. Enroll a new fingerprint in the phone's settings, then call `fill_credential` again. It refuses with `vault_key_invalidated`, and the file is still in the app's files.
6. Open the phone vault. It says a new fingerprint enrollment locked the vault and offers "Start a new vault". Cancel the dialog: nothing changes. Confirm it: the list empties, and adding a login takes one fingerprint and works.

`VaultSequenceTest` checks the order of an operation, the one cipher use, the first-write key race and the orphan rules. `VaultRecoveryTest` checks when the key is replaced and when a new vault is offered, and the reset's order. `VaultMigrationTest` checks the move, and `VaultSafetyTest` the list keys, the switches and the fill check.

On 2026-12-16, quick task 261216-600 replaced the fixed no-go list with a mode for each app: Auto, Ask or Off, set under Rules in the app, with a default for the apps the owner has not set. An app set to Off is refused as `app_off` and one set to Ask as `app_ask`; neither stops the agent. Ask queues a request with a notification, "Agent asks to use <label>", whose Grant sets the app to Auto and whose Deny clears it. Banking, payments, authenticators, SMS, email, password managers, health and children's apps start Off, and while Off they still answer `no_go` and stop the agent. The permission controller and the package installer are always blocked. Every access refusal, held-action answer, capability call, vault fill, Grant and Deny writes one row to a redacted audit log of 200 entries in `phone-audit.json`, which the Rules tab can export or clear. No phone or emulator was used, and `adb` was not run. The JVM tests cover the access answers, the action sites, the capability and vault checks, the audit log, the backup rules and the Rules tab's copy and helpers.

Not checked:

- Package visibility on a real phone: whether the new `<queries>` entries let `launchableFrom` resolve the default home app (One UI Home on the S24, the Pixel launcher) and the enabled keyboards (Samsung Keyboard, Gboard). If home does not resolve, it is still not a launcher app and stays at Auto; only an `open_tab` that names the home package directly would meet a default of Off.
- `UrlHandlers.of` on a phone with one default browser, with no default (the chooser), and with a verified App Link, for example a mail.google.com link that Gmail opens.
- Grant and Deny from the notification reaching the bound accessibility service through `PendingIntent.getService`, the path Stop already uses (RESEARCH assumption A2).
- The owner's tap on Grant tripping the pause latch while the shade is open (`TYPE_TOUCH_INTERACTION_START` with System UI in front). If One UI does not deliver it, every Grant during a live session opens Rules instead, which is the safe side.
- `openRules()` starting FSB from the service, and `GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE` closing the shade, on Android 12 and later.
- On Android 13 and later without the notification permission, the request notification is dropped, and the Rules tab's pending row is the only place to answer.
- On Android 11 the request notification is hidden from the lock screen entirely, because a lock-screen action cannot ask for the unlock there.
- `phone-audit.json` written under the app's files, and left out of a cloud backup and a phone-to-phone transfer.
- The Rules tab's look on a phone: icon loading while scrolling, the 30-row cap, and the Blocked and Sensitive badges in light and dark.
  Changed on 2026-12-16 by quick task 261216-pn4: there is no Blocked badge; check the Sensitive badge and the two system rows instead.

The checks to make by hand, after installing a debug APK built from this source:

1. The Rules tab lists launcher apps with their icons and no package names. Search filters by label. The home app and the keyboard have no row.
2. An app set to Off is refused as `app_off`, is missing from `list_tabs`, and does not stop the agent.
3. An app set to Ask is refused as `app_ask`, and the notification "Agent asks to use <label>" appears once.
4. On the lock screen the notification hides the label, and Grant asks for the unlock (Android 12 and later).
5. With the agent connected and not paused, a Grant from the notification grants nothing and opens FSB on Rules over a closed shade, on Android 12 and later as well (the service start from a notification action, then the activity start). A Grant tapped by the owner, which trips the pause latch, grants at once.
6. The agent, expanding the shade and clicking Grant itself, does not grant.
7. After Grant the app is Auto and the agent's retry works.
8. After Deny, a looping agent posts no notification for 10 minutes.
9. `open_tab` to an https URL whose default handler is set to Off is refused `app_off`, and a URL that would show the chooser is refused unless every candidate is Auto.
10. Gmail at its default Off stops the agent when it comes to the front, as before. Set to Auto it does not, and its session stills are recorded (binding answer 3). Superseded on 2026-12-16 by quick task 261216-pn4: Gmail is Auto out of the box, and Off no longer stops the agent.
11. The two system screens show as Blocked with disabled controls, and on the S24 Ultra the permission controller's package ends in `permissioncontroller`. Superseded on 2026-12-16 by quick task 261216-pn4: both are switchable rows, Auto by default.
12. Export log writes `fsb-phone-audit-<date>.json` where the owner picks, and Clear log asks first.
13. A Grant from the notification reaches `onStartCommand` (RESEARCH assumption A2).

On 2026-12-16, the review fixes of quick task 261216-600 widened the access check past the window in front. A screenshot or a still paints black over every shown window whose app is Off, Ask or a no-go app, using the window list the snapshot uses, and refuses with that app's code when a window's bounds or its contents cannot be read. A coordinate tap, scroll or drag is hit-tested against the same list, the drag at both ends, and refused with the code of the app under the point. Recents is recognised by Launcher3's `overview_panel` id and refuses a capture. An app installed after the last catalog read is covered by the default through a cached `getLaunchIntentForPackage` check, and a package-added receiver reads the catalog again. Grant and Deny from the notification stop the service they started. A dropped socket or a prompt no one answered writes `cancelled` or `timeout` to the audit log instead of `declined`. No phone or emulator was used, and `adb` was not run. The JVM tests cover the mask and hit-test helpers, the launcher check, the request routing and the audit words.

Not checked:

- Whether `AccessibilityWindowInfo.getBoundsInScreen` matches the screenshot's pixels in split screen, a pop-up window and picture in picture, on the S24 Ultra and a Pixel, including with display cutouts and a taskbar.
- Whether `overview_panel` is the Recents id on One UI Home and on the Pixel launcher. If it is not, Recents thumbnails are not refused, only masked where an app's window is listed.
- How often a split-screen or pop-up window has no root node on One UI, which refuses the capture after the retries.
- The package-added receiver firing for an install from Play, from `adb install` and from a file manager, and `getLaunchIntentForPackage` resolving a new app under the `<queries>` launcher entry.
- The "Request no longer pending" toast shown from the service, and the service stopping after a notification Grant or Deny while the accessibility service stays bound.

The checks to make by hand, after installing a debug APK built from this source:

14. With an Auto app and an Off app in split screen, `get_screenshot` shows the Auto app and a black Off half; a `cdpClickAt` on the Off half is refused `app_off` and nothing is tapped.
15. With an Ask app in a pop-up window over an Auto app, a drag that starts in the Auto app and ends in the pop-up is refused `app_ask`.
16. With Recents open, `get_screenshot` is refused.
17. Install a new app from Play while the agent is paired, with the default set to Off. Bring it to the front: it is refused `app_off` without opening the Rules tab first.
18. A Grant from the notification on a request that already expired shows "Request no longer pending" and clears the notification.
19. A held send left unanswered for a minute writes `timeout`, and one held when the connection drops writes `cancelled`, in the exported audit log, never `declined`.

On 2026-12-16, quick task 261216-9nc made the app open on the control panel's Overview whenever the phone is bound. With no pairing it opens on the pairing page, whose second button is now Control panel, so the panel and its Rules tab open without a pairing; the Bound page is gone. The Overview estimates the agent's usage on the phone, at the bridge: text at 4 characters per token, screenshots by Anthropic's resize rule for the priced model, and cost at FSB's list prices for the agent's default model, which the hub now stamps on each frame as the client name. It shows that usage for today, 7 days or 30 days, the binding's time left, and a red Kill Switch while the accessibility service runs. The foreground notification is red, reads "<state>. Kill stops the agent and turns FSB off.", has a Kill action, asks Android 12 and later to show it at once, and is posted again when the owner swipes it away. The app asks for the notification permission once, from the pairing page, and only while FSB is off in Accessibility, because that dialog is a blocked screen that would stop the agent. The version under Settings is centred. No phone or emulator was used, and `adb` was not run. The JVM tests cover the routing, the meter's arithmetic and prices, the Overview's copy, the notification's text and source, and when the permission is asked.

Not checked:

- Whether One UI colours the `connectedDevice` foreground notification red with `setColorized` (RESEARCH assumption A2). If it does not, the notification is plain and still says Kill.
- Whether the swipe's delete intent reaches the bound service through `PendingIntent.getService`, and whether `startForeground` from it brings the notification back as the ongoing foreground one rather than a plain one that can be swiped again (RESEARCH assumption A1).
- How close the estimate comes to the agent's own usage report. It counts the whole frame in both directions, text at 4 characters per token whatever the tokenizer, and a result once OkHttp queues it.
- On Android 13 and later with the notification permission denied, the notification and its Kill action show only in the Task Manager. Volume down three times and the Kill Switch in the app still stop the agent.
- Whether a re-post after a swipe sounds or vibrates (review IN-08). `setOnlyAlertOnce(true)` keeps an update to a notification that is still showing quiet. After a swipe the notification is gone, so the re-post is a new post on the `fsb-agent` channel, which alerts at default importance and may do so once per swipe. If it does, the fixes are a new silent channel (a new id, with the old one deleted, which resets the owner's settings for it) or `setSilent(true)` on the re-post only. Neither was made without a device to check it on.

The checks to make by hand, after installing a debug APK built from this source:

1. With the phone bound, open the app from the launcher: the brand fold plays, then the control panel's Overview shows. With no pairing it opens on the pairing page, whose row reads Accessibility settings and Control panel. Control panel opens the panel unpaired, the Rules tab included, and Back returns to the pairing page. While bound, Back from the panel leaves the app.
2. The usage card is a 135 degree orange gradient in light mode and flat orange in dark mode, with white text. After a short agent session its tokens, requests and cost are close to the agent's own usage report for that session, and the Today, 7 days and 30 days chips change the numbers and the labels.
3. The Kill Switch shows only while FSB is on in Accessibility. Tapping it stops the agent, removes the pairing and turns FSB off in Accessibility.
4. The notification is red on One UI and on a Pixel (RESEARCH assumption A2), reads "Bound. Kill stops the agent and turns FSB off." while bound, and its Kill action does what the Kill Switch does.
5. On Android 14 and later, swipe the notification away. It comes back at once, red and ongoing, as the foreground notification (RESEARCH assumption A1). After a kill, nothing comes back.
6. The notification shows at once when FSB is turned on in Accessibility, with no delay of several seconds.
7. On a fresh install on Android 13 or later, the first open with FSB off in Accessibility asks for the notification permission once, after the splash, and never again whatever the answer. With FSB on in Accessibility, including on a cold start before the service connects, the dialog never shows and the agent is not stopped.
8. The version at the bottom of Settings is centred.
9. A Claude Code session is stamped `Claude` by the hub, and the Overview's footnote prices it at Claude Opus 4.7's list price.

The code review's fixes, made the same day, add these checks. None was run on a phone.

10. With the control panel open, turn FSB on in Accessibility and come straight back: the Kill Switch shows as soon as the service connects, with no need to leave and reopen the panel. Turn FSB off in Accessibility and come back: the button is gone.
11. On Android 13 or later, after updating from a build that never asked, with a pairing stored and FSB off in Accessibility, open the app so the notification dialog shows over the pairing page. Without answering, press Home, turn FSB on in Accessibility, and return to FSB from recents. The dialog is in front, the agent is not stopped, and the pairing is kept. Answer it, and a permission screen brought to the front afterwards stops the agent as before.
    Superseded on 2026-12-16 by quick task 261216-pn4: a permission screen in front no longer stops the agent; the rest of this check stands.
12. On a fresh install on Android 13 or later, leave the app during the splash. The notification dialog does not show until the pairing page is back in front.
13. Unpaired, open the control panel, tap Scan pairing QR, scan a code and tap Allow pairing. The Overview says the request was sent, or that the code expired, or that FSB must be turned on in Accessibility first, or that the Wi-Fi pairing failed.
14. While bound, tap Pair a new terminal and pair again. The Binding tile shows the new binding's time left, about 59 d, as soon as the pairing lands, without leaving the panel.
15. After a Kill, open Control panel from the pairing page and go to Sessions. It asks for FSB to be turned on to list the recorded sessions, rather than saying there are none.
16. On a phone about 360 dp wide at font size 130 percent, a large token count shrinks to fit its tile instead of ending in an ellipsis.
17. While paired, turn FSB off in Accessibility, not with the Kill Switch, and open the control panel. The header reads FSB off, and the Overview says the phone is paired but FSB is off.
18. Leave the Overview open across midnight. Within a minute, the Today figures start again from the new day.
19. On Android 14 and later, swipe the notification away several times. Note whether each re-post sounds or vibrates (review IN-08, under Not checked above).

On 2026-12-16, quick task 261216-fhw fixed the app's own screens to portrait with `android:screenOrientation="portrait"`: the pairing page and control panel, the phone vault, the pairing QR scan and the reply-sharing screen. Turning the phone no longer rotates or recreates them. The approval sheet is left free, because it is shown over the app the agent drives, and fixing its orientation would rotate that app mid-action, change its layout and invalidate the agent's refs. The code does not handle a rotation itself: dark mode, font size, language and split-screen resizing still recreate these screens as before, and a fold still recreates the control panel mid-splash, so check 5 under 261216-302 now applies to a fold only. No phone or emulator was used, and `adb` was not run.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- Large screens, which are out of scope. On Android 16 and later, an app that targets SDK 36 has its orientation ignored on a display whose smallest width is at least 600 dp, such as a tablet or the inner screen of a foldable, so these screens rotate there. The temporary opt-out property goes away with API 37, so it was not added.
- Split screen and pop-up view, where Android ignores a fixed orientation and these screens resize as before.
- The camera preview on the QR scan screen held in portrait while the phone is turned, and a code scanned with the phone on its side.

The checks to make by hand, after installing a debug APK built from this source, with auto-rotate on:

1. Open the app on the pairing page and turn the phone to landscape. The page stays portrait. Do the same on each of the control panel's tabs, the phone vault, the pairing QR scan and the reply-sharing screen. Each stays portrait, and a half-typed field keeps its text.
2. Open an app that shows landscape, such as a video player, and have the agent start an action that asks for approval. The approval sheet shows over it, and the app behind stays in landscape. Approve or deny, and the app is still in landscape with its layout unchanged.

`ScreenOrientationTest` checks that every screen in the manifest but the approval sheet declares portrait, that the approval sheet declares none and stays translucent, that a screen added later without portrait fails, and that no activity declares `configChanges` and no source sets `requestedOrientation`.

On 2026-12-16, quick task 261216-cvu gave the vault its own tab in the control panel, fourth of five, under Font Awesome's vault glyph. The owner's vault screens moved there from VaultActivity, which now only shows the agent's biometric prompt. A 6-digit PIN locks the tab: a PBKDF2 verifier in its own prefs, kept out of backup and transfer, with FSB's throttle. The tab locks when the app's screen stops for anything but a configuration change, when the screen goes off, and on Lock Vault; it stays unlocked only across a vault file picker the tab opens, for up to 5 minutes. The PIN never protects a key: every value still needs one biometric. While the tab shows, its window is blocked from capture and the agent is refused, as it is while a vault file picker is open. Forgot PIN and Delete vault delete the vault file, its key and index, and the earlier vault's entries, then forget the PIN. No phone or emulator was used, and `adb` was not run. The JVM tests cover the PIN store and its throttle, the picker hold, the surface the service reads, the reset order, and the sources' wiring.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- Whether a biometric prompt started from the tab stops the control panel's activity on One UI (RESEARCH assumption A7). If it does, the tab locks behind every prompt.
- The PBKDF2 calibration on a phone. It targets about 250 ms and never goes below 100,000 iterations.

The checks to make by hand, after installing a debug APK built from this source:

1. The Vault tab and every dialog it opens are black in a screenshot and in a screen recording. Overview, Sessions, Rules and Settings are not.
2. Leaving the app, with Home or Recents, locks the tab. Coming back shows Locked.
3. Turning the screen off locks the tab, including while a vault file picker the tab opened is in front.
4. A biometric prompt started from the tab, for a delete or a move, does not stop the control panel, so the tab is still unlocked when the prompt closes (RESEARCH assumption A7).
5. Pressing Lock Vault, or turning the screen off, while a prompt or a legacy move is in progress cancels it, and no further prompt appears.
6. The vault icon's size and tint beside the other four tab icons, and in the status card's orange box.
7. TalkBack reads each row of digit boxes as one PIN field named by its label, and each box as "Digit N of M".
8. Forgot PIN and Delete vault leave a Not set up tab, with no entries and no row for the earlier vault's entries.
9. Moving the earlier vault's entries still works from the tab, one prompt per entry and one to save.
10. After a new fingerprint enrollment, the tab shows the new-vault panel, and Start a new vault works from it.

Task 2 of the same quick task added FSB's login and card forms, the credential rows, Show, Edit and "Groups agents can use" to the tab. The forms follow FSB's saveLoginModal and saveCardModal, with an app picker first: a new login or card needs an app. Show reads one value behind one biometric and displays it for 10 seconds. Edit reads the entry behind one biometric and saves it behind another, in place, with the old copy in its history. The groups screen ticks groups in a tree with FSB's root exception and stores the unticked ones. No phone or emulator was used, and `adb` was not run. The JVM tests cover the form rules, the edit and its history, the group ticks, the index's group tree, and the sources' wiring.

11. Add a login and a card with every field filled. An agent's `list_credentials` and `list_payment_methods` show their metadata only: title, username, app, group; brand, last four, holder and expiry. Never a password, number or code.
12. Show password and Show card number each ask for one biometric and display the value for 10 seconds. It clears sooner on leaving the tab, on Lock Vault and on a screen-off, and it cannot be selected or copied.
13. Edit asks for a biometric to open the form and another to save. The entry keeps its place in the list, and in KeePassXC after an export, with the old copy in its history.
14. The app picker lists launcher apps with their icons, searches by name and shows 30 at a time. A no-go app left Off is missing from it. Login and card rows show the app's icon, or a letter tile for an entry with no app. Changed on 2026-12-16 by quick task 261216-pn4: no app is missing for its mode, so a banking app now appears in the picker; an app set to Off or Ask still appears, as before.
15. Unticking a group in Groups agents can use hides its entries, and those of every group inside it, from `list_credentials` and `list_payment_methods`. Unticking "Not in a group" hides only the entries in no group. Their rows say "Hidden from agents".
16. The group and month dropdowns, and the app picker, are black in a screenshot.
17. On a vault saved before this task, Groups agents can use shows Load groups, which asks for one biometric and then lists the groups.

Task 2b of the same quick task made the PIN 6 digits only, with no length to choose (amendment 17), and added an optional fingerprint unlock of the tab (amendment 18). The switch, "Unlock with fingerprint or face", is off by default and turns on only after one prompt over a new Keystore key, `fsb.phone.vault.tab`, succeeds. That key needs a strong (Class 3) biometric for every use, a new enrollment invalidates it, and it protects nothing: encrypting a fixed token is the proof, and nothing is kept. While the switch is on, the Locked tab opens the prompt by itself once per lock, with "Use PIN" as its other button, and offers "Unlock with fingerprint". A success unlocks only in the lock it started in. The PIN stays the fallback, and Change PIN and Export still ask for it. Forgot PIN, Delete vault and Start a new vault delete the key and turn the setting off. No phone or emulator was used, and `adb` was not run. The JVM tests cover the 6-digit rule, the setting, the unlock's generation check, and the key's spec and the tab's wiring from their sources.

18. Turning the switch on asks for one fingerprint, and only a fingerprint read through to the end turns it on. Cancel leaves it off.
19. With the switch on, leaving the app or turning the screen off, then coming back to the Locked tab, opens the fingerprint prompt once by itself, and a fingerprint unlocks the tab. Pressing Lock Vault does not open it. The prompt does not stop the control panel, so the tab is unlocked when it closes (RESEARCH assumption A7).
20. Use PIN closes the prompt, and the PIN boxes take the PIN.
21. After a cancel, the prompt does not open by itself again until the next lock. Unlock with fingerprint still opens it, also during a wrong-PIN wait.
22. Adding a fingerprint in Android settings, then coming back, turns the switch off with "Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again.", and no prompt opens.
23. On a phone with no fingerprint enrolled, the switch is disabled with "Set up a fingerprint in Android settings to use this."
24. On the S24 Ultra, the prompt offers the fingerprint only, never Samsung's face unlock, which is Class 2.
25. After Forgot PIN, Delete vault or Start a new vault, the switch is off, and turning it on asks for a fingerprint again.
26. On a 360 dp phone, the six PIN boxes on the Setup and Locked tab keep their 44 by 52 dp; inside the Change PIN panel they shrink a little to fit.

Task 3b of the same quick task added Import .kdbx and Export .kdbx to the tab, and Import .kdbx to the Setup tab, after Set Up Vault. The import opens a database and an optional key file through the system file picker, for any type, under the picker hold, reads both capped, and opens the file on its own thread while the screen is kept on; above about 120 s it asks first. Its preview follows FSB's, with Merge or Replace, "Groups agents can use", what agents could use after it, and app suggestions, and the import runs behind one biometric. The export asks for its password, then the PIN again, never a fingerprint, calibrates Argon2d to about a second, makes the file behind one biometric, and only then opens the save picker; a write that fails, or a document that comes back after a lock, is deleted. A run that changes the vault counts one change since the last export, and the nudge, "Save a backup now", follows FSB's needsBackup. Import, Export and the nudge are hidden after a new fingerprint enrollment. No phone or emulator was used, and `adb` was not run. FSB's own engine opened an export the phone's code wrote, on the build machine only. The JVM tests cover the passphrase, the file name, the calibration, the nudge, the export's file, the change count, and the sources' wiring.

27. Import FSB's own export, then a KeePassXC file with no key file and one with a key file. Each preview's counts match the file, and the entries land in the tab and in `list_credentials` as the groups ticked allow.
28. The time to open the Argon2 and AES-KDF fixtures on the phone, and on a file slow enough to pass 120 s, the question with its minutes, Continue and Cancel.
29. The screen stays on while a slow file opens, and dims as usual once it is open, refused, cancelled or left.
30. After the import and export pickers, the tab is still unlocked. Staying away in the picker for 5 minutes or more locks it.
31. Turning the screen off while a picker is open locks the tab.
32. The agent is refused while a picker the tab opened is in front.
33. An export opens in KeePassDX and in FSB with its password, and the save picker offers the FSB-vault-YYYY-MM-DD.kdbx name (RESEARCH A9).
34. A write that fails, for example to a provider that refuses it, leaves no empty file behind, and the tab says the file was not saved.
35. "Save a backup now" shows once the vault has entries and no export, and clears after an export. After an export, the line shows its date.
36. After a new fingerprint enrollment, Import, Export and the nudge are hidden, and the new-vault panel points to importing an earlier export.

The review fixes of the same quick task keep every shown secret out of the accessibility tree: Show, the forms' eye lines and the export's generated passphrase are drawn for the eye only, and TalkBack hears "Password shown", "Card number shown", "Security code shown" or "Passphrase shown" instead. They also stop an import when the tab locks or the screen goes off, keep the screen on only while a file is checked, opened and read, cap a database's nesting and open it on a 16 MiB thread, restart a PIN wait in full after a reboot, and time the export's key derivation twice. No phone or emulator was used, and `adb` was not run.

37. With TalkBack on, a shown value, a form's eye line and the export's passphrase are heard as "Password shown", "Card number shown", "Security code shown" or "Passphrase shown", never as the value.
38. A `uiautomator dump` taken while a value or the export's passphrase is shown holds neither.
39. A touch on any of the tab's own prompts during a live agent session does not pause the agent.
40. On One UI, the fingerprint auto-prompt does not loop when the prompt stops the activity.
41. A wrong-PIN wait that is running when the phone reboots starts again in full.
42. Locking the tab or turning the screen off while an import derives its key stops the import at once.
43. The screen stays on while an import checks, opens and reads the file, and not while it waits at the consent question.
44. A second file opened behind a slow one shows "Waiting for the previous file to finish opening...".
45. A database nested 244 levels deep opens on the phone.
46. The export's two timing runs, and the key-derivation iterations they give, on the phone.

On 2026-12-16, quick task 261216-hhy expanded the Settings tab of the control panel from five controls to five groups: Appearance, Connection, Sessions and storage, Agent and safety, and Data and about, with the version line last. The new choices are kept in a `phone-settings` prefs file, excluded from backup and transfer, and go through the same draft and Save bar. Reconnect automatically off stops the retries after a drop, and the header, the notification and the Overview then say Disconnected, with a Reconnect button. Unpair strips only the stored secret and a pending pair, closes the socket without stopping the service, ends the open session as partial, and always lands on the pairing page. Retention (7, 30 or 90 days) and the storage limit (128, 256 or 512 MB, counted in MiB) reach the recorder at every sweep. Volume down ×3 off releases the media session. Ordinary approval prompts close at 10, 15 or 20 s, never later than 20 s, where they stayed open 60 s before, past the server's 30 s wait; card-payment and capability prompts keep a 40 s deadline that their own timers beat. Screenshot detail sets the agent capture's short edge to 720 or 1080 px with no upscale, so a landscape capture at Standard is now 1560 x 720 rather than 720 x 332. Price as, Delete all recordings, Clear app memory, Reset usage metrics, a Notifications switch, an Accessibility settings button and Open-source licences were added. No phone or emulator was used, and `adb` was not run.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- No emulator.
- `adb` was not run.

The checks to make by hand, after installing a debug APK built from this source:

1. The five groups appear in order, with the version line last, inside Data and about. A change shows the Save bar, and Discard puts each choice back. The two Screenshot detail chips, "Standard" and "Sharper", fit on one row on a phone about 360 dp wide at font scale 1.3, and the hint under them names 720 and 1080 px.
2. Turn Reconnect automatically off and save, then stop the terminal's server or pull the cable.
   - The header reads Disconnected, with a grey dot.
   - The notification reads "Disconnected. Kill stops the agent and turns FSB off.".
   - Nothing retries. Overview says "Disconnected. Reconnect automatically is off." and shows Reconnect. Start the server and tap Reconnect, and the header reads Bound.
   - Turning the switch on while disconnected reconnects by itself.
3. Unpair lands on the pairing page in each of three cases:
   - while bound, from the Settings tab;
   - after opening Rules from an app-access request notification and then going to Settings;
   - with FSB turned off in Accessibility and a binding still stored, from the control panel opened on the pairing page.

   In each case:
   - FSB's Accessibility state is unchanged;
   - Sessions still lists the recordings;
   - the vault still opens;
   - the terminal's `list_browsers` shows the phone under `otherDevices` as `unpaired_on_phone` until it pairs again (quick task 261221-i8r; `not_connected`, until `pair --phone --forget`, when FSB was off or the phone was not connected);
   - the same terminal pairs again with a new code, without restarting the service.

   Unpair once more while an agent session is live: the socket closes, and the session's row is kept as partial.
4. Keep recordings for 7 days: a recording older than 7 days goes at once on Save, and the Rules tab's Session playback line says 7 days. Storage limit 128 MB with more than 128 MiB kept: the oldest recordings go at once on Save.
5. Delete all recordings during a live session asks once and shows its toast. The live session keeps recording and appears afterwards.
6. Clear app memory asks once and shows its toast. The agent's memory search on the phone returns nothing, and the vault and recordings stay.
7. Volume down ×3 off and saved:
   - a triple press does nothing, and no FSB media session shows in the system media controls or in `dumpsys media_session`;
   - the Kill Switch caption drops its volume sentence;
   - the Kill Switch and the notification's Kill still stop the agent;
   - turn it on again, and the triple press stops the agent without restarting the service.
8. Approval timeout 10 s:
   - an ordinary held action's sheet closes after 10 s, and the agent receives the refusal before its 30 s wait;
   - a card payment's sheet left unanswered still ends as `vault_timed_out` at about 40 s.
9. Screenshot detail:
   - Sharper: an agent screenshot is 1080 px on its short edge in portrait, and 2340 x 1080 in landscape on an FHD+ screen;
   - Standard in landscape: the screenshot is 1560 x 720, and in portrait it stays 720 px wide;
   - recording stills stay 720 px wide at either setting;
   - Overview's screenshot tokens change accordingly.
10. Price as a model: the dialog lists each agent's default first, then the priced models, and a saved choice shows on the row with its id in monospace. New calls are priced at it, and earlier days are unchanged.
11. Reset usage metrics asks once and shows its toast. Overview reads zero, and Price as stays.
12. Notifications, on Android 13 or later:
    - never asked, with FSB on: the system dialog shows, the agent is not stopped, and agent requests are refused while it shows;
    - afterwards the switch opens the app's notification settings, and it reads right on return.
13. Open-source licences: the list opens, each text opens full screen, and the ML Kit text scrolls to its end.
14. Accessibility settings opens Android's Accessibility settings.

The JVM tests cover the settings store and its defaults, the bridge's skipped retries and `unbind()`, the gate's clamp and its two own deadlines against the server's waits, the screenshot sizes, the media session holder, the clears and the reset, the Settings words and wiring from their sources, and the licence list against `android/app/build.gradle.kts` (`LicencesTest`).

The review fixes of quick task 261216-hhy end the on-screen pill's session when a dropped link is not retried, refuse an approved action that could no longer answer inside the server's wait with `approval_expired`, read a stored setting of the wrong type as its default, close the socket before Unpair clears the secret and do Unpair's file work off the main thread, stop the bridge's thread on every stop, and save Settings off the main thread. The volume hint names the notification's Kill only while it can show, the Unpair confirm has one text for each case, Price as is read off the main thread, the screenshot chips read "Standard" and "Sharper", and the licence list names the Public Suffix List OkHttp ships, under the Mozilla Public License 2.0. No phone or emulator was used, and `adb` was not run.

15. With Reconnect automatically off, drop the link during an agent session (pull the cable or stop the server). The pill over the driven app goes away instead of saying "Reconnecting to terminal", and the header and notification say Disconnected.
16. With Reconnect automatically on, drop the link, then turn the switch off before the retry fires, within about 2 s. The phone does not reconnect by itself, and Overview shows Disconnected with Reconnect.
17. With the link dropped and the switch off, tap Reconnect twice quickly. Overview does not flash back to Disconnected while the dial runs. With an expired binding, Reconnect goes away instead of staying up and doing nothing.
18. Unpair from Settings with FSB on. The tap does not hitch the screen, the app lands on the pairing page, and `fsb-device-session` holds no `secret=` line. Repeat with FSB off in Accessibility.
19. Unpair, then Kill or turn FSB off. No `fsb-phone` thread remains in the app's process.
20. With the approval window at 20 s, have the agent tap something that asks for approval and approve at about 18 s: the tap runs and the agent gets its result before the server's 30 s. A 10 s click and hold approved after about 14 s comes back as `approval_expired` and does not run.
21. Delete all recordings with saved sessions present: the toast counts them. With only recordings that no session lists, the toast gives their count instead of "Nothing to delete".
22. With notifications allowed, the hint under Volume down ×3 reads "Kill Switch on Overview always works, and Kill in the notification works while notifications stay on.". Turn FSB's notifications off, or block only the Agent channel, and come back: the hint says the notification shows no Kill, and the Notifications switch reads Off. With Volume down ×3 also off in the draft, the hint shows in the warning hue. Turning notifications back on is followed on return.
23. With FSB off in Accessibility and a Price as model stored, open the control panel: the Settings row shows that model, after "Loading" at most briefly. Change another choice and Save: Price as is unchanged.
24. The Unpair confirm says "disconnects from the terminal. FSB stays on in Accessibility." when bound with FSB on, and "It is not connected to the terminal now. FSB stays off in Accessibility." with "turn FSB on and scan a new code" when FSB is off and a binding is stored. Both name `pair --phone --forget android-xxxxxxxx`. Unpair appears together with the Connection rows, never before them.
25. Unpair lands on the pairing page when bound, after a Rules request, and with FSB off. A Rules request notification opened while bound still opens the Rules tab.
26. Confirm Delete all recordings, Clear app memory or Reset usage metrics, then switch to Overview at once. The toast still shows.
27. With FSB on, tapping Allow or Don't allow in the notification permission dialog the Settings switch opens leaves the agent paused, not stopped, and Resume agent on Overview continues it.
28. Under Open-source licences, "Public Suffix List, in OkHttp" comes right after OkHttp, and its licence opens the MPL 2.0 text.
29. Accessibility settings, and the Notifications switch's settings page, still open their pages on a normal phone. The guard only adds a toast where a page is missing.
30. Save in the Settings tab does not hitch the screen, and "Settings saved" shows once the choices are stored. A failed Delete all recordings says "Could not delete the recordings".

On 2026-12-16, quick task 261216-pn4 made every app Auto out of the box, at the owner's request. Nothing is blocked. Off and Ask only refuse, as `app_off` and `app_ask`, and no app coming to the front stops the agent. Banking, email and the other sensitive apps carry a Sensitive badge only. The permission controller and the package installer are switchable rows under Rules, shown when the phone has one of their names, and Auto until the owner sets them on their own rows, whatever the default. Every executed agent tap, typed text, `cdpScrollAt` and key press other than Back, Home or Recents in them raises the on-phone approval sheet, whatever the button says; a snapshot, a screenshot, focus, a list scroll and leaving do not. A list scroll there runs the list's own scroll action, and its swipe is refused. A tap at a point, or on an element by ref, on one of those screens that is not the app in front, in split screen or a pop-up window, is refused as `system_screen_not_in_front` before any sheet opens, and nothing is touched. The gesture sink lets a touch land on either screen only while the action the owner approved there is dispatched, so a ref's fallback tap or a touch decided for another app never presses a button there. A touch on a window the phone cannot read yet, as a dialog is right after it opens, waits briefly and is then refused, and the sink checks a stroke's start again once the pill has stood aside. A stop, a Pause or the owner's touch during any of those waits sends nothing. FSB's own camera and notification asks still refuse agent requests while they are open. Modes stored before this task were not migrated, so an app the owner once set to Off stays Off. A banking app can now hold a saved login, and an app set to Off or Ask still can, as before. No phone or emulator was used, and `adb` was not run. The JVM tests cover the access model with and without a store, the sheet for both screens and the reads, scrolls and leaving it does not hold, the split-screen point check and the sink's backstop, the stops left in the service's sources, the Rules tab's system rows and their four package queries, the vault's save rule, the owner's copy and the agent's words. The server's tests pin the phone prompt.

1. On a fresh install, Gmail, Google Messages (`com.google.android.apps.messaging`) and a banking app show Auto under Rules with a Sensitive badge. Samsung Messages (`com.samsung.android.messaging`) shows no badge. The agent can read and act in all of them.
2. Rules shows Permission controller and Package installer as rows set to Auto, with no Blocked badge; their controls appear once the phone has read which of their names it has, with no flash of another mode. Set Package installer to Off, bring the installer to the front (by opening an APK, for one), and have the agent call `get_page_snapshot`: it is refused `app_off`. Set the row back to Auto, and the same call succeeds. To record the package names the phone has, the owner runs `adb shell pm list packages | grep -E 'permissioncontroller|packageinstaller'` on the Mac. If neither of a row's two names is listed, that row's Off or Ask has no effect on this phone, though the approval sheet still covers the screen by the ending of its name: record it as a known limit.
   Changed later on 2026-12-16 by the second round of 261216-pn4's review fixes (WR-02): a row neither of whose names the phone has is now hidden, rather than showing a stored Off or Ask that the phone's own screen does not answer. If a row is missing, record the screen's name from the same `pm list packages` output; Off and Ask cannot be set for it, and the approval sheet still covers it.
   Changed later on 2026-12-16 by the third round of 261216-pn4's review fixes (IN-05): the Apps intro now names the two screens "where this phone has them". A known limit remains: when one of a row's names is installed but the screen itself runs under another name, the row shows that name's mode, which the screen does not answer. If `pm list packages` lists both a row name and another name ending in `permissioncontroller` or `packageinstaller`, open that screen and have the agent call `get_page_snapshot`, whose header names the package in front, and record it.
3. Opening the package installer or a runtime permission dialog during an agent session does not stop the agent, unpair it, or turn FSB off in Accessibility.
4. The agent's tap raises the approval sheet. Record the wording One UI shows:
   - in a permission dialog: Allow, While using the app, Only this time and Don't allow;
   - in the installer: Install, Update, Update anyway and the uninstall OK.

   After the owner approves, the tap reaches the permission dialog or the installer and acts there. The held call does not end as `confirmation_target_changed`, which the approved run answers when the foreground is no longer the gate's package (`PhoneAccessibilityService.kt`, the held run in `gate.onResolved`). Record whether the dialog survives FSB's sheet coming over it. A snapshot, a screenshot, a list scroll, Back or Home there does not raise the sheet; `press_key` with `enter` does.
5. In split screen or with a pop-up window, an agent's coordinate tap or drag on a permission dialog or installer window that is not the app in front is refused `system_screen_not_in_front`, and nothing is tapped. A `cdpScrollAt` on that window, and a `click` on one of its elements by ref, are refused the same way, with no sheet.
6. With Gmail set to Off, an agent call in Gmail is refused `app_off`, Gmail in front stops nothing, and its stills show "Nothing was recorded here: an app set to Off or Ask, the recent apps screen, or a window the phone could not read was on screen". A still taken on the recent apps screen shows the same slate.
7. With the Permission controller row set to Off, the agent's tap there is refused `app_off`, and no sheet opens.
8. After updating over a 261216-600 build where Gmail was set to Off, Gmail is still Off.
9. FSB's own notification ask from Settings, and the camera ask while pairing: agent requests are refused while each is open, and nothing stops.
10. An app set to Off still shows its notifications to the agent in the shade. This is the README's known limit, and nothing is to be fixed.

The code review's fixes, made the same day, add these checks. None was run on a phone.

11. A short sideways `cdpScrollAt`, about 80 px, on "While using the app" raises the approval sheet, and nothing is granted before the owner approves.
12. With an Auto app in front and a permission dialog over part of it in a pop-up window, an agent `click` by ref on an element of that app whose centre lies under the dialog does not press the dialog's button: its fallback tap is refused.
13. In a permission dialog or the installer, `scroll` moves a list that takes the scroll action and otherwise does nothing; no swipe lands on a button.
14. Set Permission controller to Ask. The agent's tap in a permission dialog is refused `app_ask`, and a Pending request labelled Permission controller appears. Tap Grant: the row reads Auto, and the agent's next tap there raises the approval sheet.
15. Arm a trigger in an Auto app, then set that app to Off under Rules: `get_trigger_status` reports `stopped` with `stopped_reason` `app_off`, and the watch never fires after that.
16. `navigate` to `app://com.google.android.packageinstaller` raises no approval sheet. On a phone it answers `not-ready`, which is expected: the installer has no launcher entry, so nothing opens. A tap inside the installer, opened another way, still raises the sheet.
17. With the default set to Off, Permission controller and Package installer still read Auto, and Overview's "Kept from the agent" says the apps that follow the default are kept too.

The second round of review fixes, made the same day, adds these checks. None was run on a phone.

18. In an Auto app, have the agent tap a control that asks for a permission, such as a camera button, and send a `cdpClickAt` at where "While using the app" will be in the same turn. The second call is refused `system_screen_not_in_front` or raises the approval sheet, and nothing is granted before the owner approves. Repeat it a few times, since it is a race.
    Changed later on 2026-12-16 by the third round of 261216-pn4's review fixes (IN-01, IN-03): the call may also answer `not-ready`, and that passes too. A dialog whose tree arrives while the executor waits for the point is now read as the permission screen and refused `system_screen_not_in_front`. One that opens after those checks is caught by the gesture sink, which answers `not-ready`. If a permission is ever granted with no sheet, record the time between the two calls: a dialog the phone has not listed yet, and a double tap's second tap, are known limits that no window check can see.
19. Right after `navigate` opens an ordinary app, an immediate `cdpClickAt` or `press_key` `enter` in it goes ahead. A window with no tree yet is waited for, about 0.3 s at most. Record any `system_screen_not_in_front` from an ordinary app in front: it would mean that app's window stayed unreadable.
20. Drag the pill over the point the agent will tap, then have a permission dialog open just as the agent's `cdpClickAt` at its button is sent. The tap does not reach the dialog: the touch is refused, and the call answers `not-ready`, or it raises the approval sheet. The window is a fraction of a second wide; record whether the race was reproduced at all.

The third round of review fixes, made the same day, adds this check. It was not run on a phone.

21. Have the agent `navigate` to an app and call `scroll` straight after, and touch the screen while the scroll's first swipe waits for the new app's window. No swipe lands after the touch, and the call does not answer success. Repeat it with the Kill switch's volume chord instead of a touch: the agent stops and nothing is touched after the stop.

On 2026-12-16, quick task 261216-pn6 made the phone vault fill as FSB's extension does, with a fingerprint asked only at the Vault tab. The approval sheet keeps only Decline and its confirm button (Allow, Send or Fill card); the Stop in its corner is gone, and the Kill Switch, the notification's Kill and the volume chord still stop the agent. The vault file's key is now wrapped by one of two Keystore keys, and a version field in the stored JSON says which, never the keys that happen to exist: no `"v"` means the old key, `fsb.phone.vault.aes`, which needs a strong biometric for every use; `"v":2` means the new key, `fsb.phone.vault.key`, AES-GCM-256 with `setUnlockedDeviceRequired(true)` and no user authentication, which works only while the phone is unlocked. A brand-new vault starts on the new key. An existing vault is updated once, in the unlocked Vault tab, behind one fingerprint prompt titled "Update the vault to work without a fingerprint": the key is unwrapped with the old key, wrapped with the new one, checked by unwrapping it again, and committed in one write before anything is deleted, and a failed write puts the old wrap back. Dismissing the prompt leaves a card in the tab that offers the update again. On an updated vault, `fill_credential` fills with no prompt, `use_payment_method` fills with no fingerprint once the owner taps Fill card on its sheet, and the tab's Show, Add, Edit, Delete, Import, Export and Load groups ask for no fingerprint; Export still asks for the PIN. Until the update, fills answer `vault_update_pending`, before any card sheet opens. The new key is made and used only while `KeyguardManager.isDeviceSecure()` is true: with no screen lock, fills answer `vault_needs_screen_lock`, the tab says to set a screen lock, and nothing falls back to a key that works while the phone is locked. A locked phone answers `vault_unavailable` and never offers a new vault. `VaultActivity`, the screen that showed the agent's fingerprint prompt, is removed with its manifest entry. The old key stays on the phone while any readable entry of the earlier per-entry vault is left, and a sweep deletes it once none is. No phone or emulator was used, and `adb` was not run.

Superseded by this task. Once a vault is updated, the prompts these name are gone; on a vault not yet updated, each still asks as before.

- 261216-4ct: the "Not checked" bullets "One fingerprint per fill, add, remove and move write, and no second prompt from the Keystore after the first." and "`KeyPermanentlyInvalidatedException` after a new fingerprint enrollment: a fill should answer `vault_key_invalidated`...", and checks 3, 4 and 5. Fills no longer send `vault_key_invalidated`: a vault still on the old key answers `vault_update_pending` first. Check 6 now applies only to a vault not yet updated. Its last clause, "adding a login takes one fingerprint", is superseded too: after Start a new vault, adding a login asks for no fingerprint on a phone with a screen lock (2026-12-16, review IN-03).
- 261216-cvu: the opening paragraph's "every value still needs one biometric"; check 9's save step ("one to save"), while each moved entry still takes one fingerprint; checks 12, 13 and 17, with the Task 2 paragraph's Show and Edit "behind one biometric"; and the Task 3b paragraph's "behind one biometric", for the import and for the export's file. Checks 10 and 36 now apply only to a vault not yet updated. Check 4 now covers the update prompt and the move's per-entry prompts.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- Android 11's handling of an unlocked-device-required key. It is not documented (RESEARCH assumption A1); the screen-lock check and the wrap-and-unwrap test of a fresh key cover either outcome.
- Samsung or Android 17 quirks for the flag. None were found (RESEARCH assumption A3).
- Whether the update prompt stops the control panel's activity on One UI (cvu RESEARCH assumption A7). If it does, the tab locks behind the prompt.
- On Android 12 to 14, removing the screen lock deletes the new key, so an updated vault is lost with it, and a Class 2 face unlock does not re-authorize the key, so fills fail until a PIN, pattern, password or fingerprint unlock. Android 15 and later fixed both.
- Which exception a locked Android 11 or 12 phone raises for the new key. Below API 33 the Keystore's error code is not public, so a lock error other than `UserNotAuthenticatedException` reads as unreadable there, not locked. It never reads as a lost key.

The checks to make by hand, after installing a debug APK built from this source:

1. The approval sheet shows only Decline and its confirm button (Allow, Send or Fill card), with no Stop.
2. `fill_credential` fills with no prompt.
3. `use_payment_method` shows "Fill your card?", then fills with no fingerprint.
4. An existing vault asks for one fingerprint once in the tab, "Update the vault to work without a fingerprint", then never again. Dismissing it leaves the update card, whose Update vault works.
5. Locking the phone makes fills refuse, with `vault_unavailable`.
6. After the update, enrolling a new fingerprint no longer affects fills or the tab's operations. The tab's own fingerprint unlock still turns off, as before.
7. Legacy entries left before the update can still be moved, one fingerprint each and none to save, and the old key goes only after that.
8. With no screen lock, the tab says to set one, and fills answer `vault_needs_screen_lock`.
9. Export asks for the PIN and no fingerprint. Show, Add, Edit, Delete, Import and Load groups ask for none after the update.
10. A touch on the update prompt during a live agent session does not pause the agent.

`VaultRewrapTest` checks the update's order on fakes, the version field, when the old key may go, the put-back after a failed write, and the new key's spec from its source. `VaultSafetyTest` checks that fills make no prompt, that both new codes answer before the sheet, and that every failure has a tab sentence and a fill code. `ConfirmationGateTest` checks that the sheet has no Stop. The server's `phone-refusal-words` and `phone-surface` tests check the two codes' words and that no phone tool description says biometric.

On 2026-12-16, the deep review of 261216-pn6 was fixed, again with no phone, no emulator and no `adb`. The sentence above that fills no longer send `vault_key_invalidated` is out of date. A fill asks the vault thread, before any card sheet opens and before a login fill starts, whether the key could open the vault, without opening it, and refuses with the code that says why: `vault_needs_screen_lock`; `vault_update_pending`; `vault_key_invalidated` again, for a vault not yet updated whose old key a new enrollment invalidated; `vault_unreadable` for a key that is gone or a vault of a version this build cannot read, which the tab now names; and `vault_unavailable` for a locked phone, or one opened with an unlock the key does not accept, whose words now name face unlock on some phones and ask for a PIN, pattern, password or fingerprint unlock. On Android 12 to 14, a stored vault whose key went with a removed screen lock reads as lost, not as a screen lock to set. A version-2 key the Keystore will not hand out reads as unreadable, never as lost; below API 33 a lock the Keystore reports only by its code still reads as unreadable on the vault thread, and the fill answers `vault_unavailable` once it sees the phone locked, before any sheet. A first write proves its new wrap opens before it commits it. The approval sheet stays exempt from the touch pause until its window is gone. An update prompt that stopped the control panel does not open again by itself on the unlock after that stop, and a prompt a lock cancelled says the screen closed. A call refused while a vault fill is in flight names that fill, not the FSB app's screen.

The checks to make by hand, continuing the list above:

11. Double tap Fill card on the approval sheet during a live agent session. The card fills, and the agent is not paused.
12. On Android 12 to 14, with an updated vault, remove the screen lock, then set one again. Each fill answers `vault_unreadable` before any card sheet opens, and the tab offers "Start a new vault", with no line asking to set a screen lock.
13. On Android 13 or 14, with an updated vault, unlock the phone with a Class 2 face unlock only. A fill answers `vault_unavailable` before any card sheet opens, and fills after a PIN, pattern, password or fingerprint unlock.
14. On a vault not yet updated, enroll a new fingerprint. A fill answers `vault_key_invalidated` before any card sheet opens.
15. On One UI, if the update prompt stops the control panel (the RESEARCH A7 item under "Not checked" above), dismiss it and unlock the tab again. The prompt does not open by itself; the card's Update vault button opens it.
16. Turn the screen off while the update prompt is open. Back in the app, the Locked tab says "The screen closed, so nothing was updated.", not "Not updated. The tab offers the update again." On a vault not yet updated, do the same while an operation's prompt is open, Show for example: the Locked tab says "The screen closed, so nothing was shown.", not "Not unlocked, so nothing was shown."
17. While a login fill is in flight, send the phone another call. It is refused with words that name the vault fill, not the FSB app's screen.

On 2026-12-16, a second review of the 261216-pn6 fixes was fixed, again with no phone, no emulator and no `adb`. A vault not yet updated whose old key is gone, as after its screen lock was removed, now counts as lost, as one a new enrollment invalidated does. The tab offers "Start a new vault" and no update card. A fill answers `vault_key_invalidated` before any card sheet, whatever the screen lock, and never `vault_update_pending`; its words, and the tab's, name a removed screen lock beside a new enrollment. The tab's operations stop on the lock generation they opened in, not only when Compose closes them, since a stopped activity does not recompose: a prompt answered after the tab locked runs nothing and writes no "Not updated" or "Not unlocked" line. A first write's or the update's wrap that throws or fails its check drops the untested new key, and a first write's key commit that fails takes the key back out of memory. The probe also refuses, as `vault_unreadable` before any sheet, a vault file that is missing, empty or over the size limit. It cannot see a file whose content is damaged without decrypting it, which it never does, so such a fill still answers `vault_unreadable` only after the owner approves the sheet. The `vault_key_invalidated` and `vault_unreadable` reasons now end with the owner's step.

Known limit, kept from 261216-cvu: for the old key, `fsb.phone.vault.aes`, an `UnrecoverableKeyException` reads as invalidated, because some keystores report an invalidated biometric key that way. A Keystore that only fails to answer for that key, busy or restarting, therefore shows the new-vault panel on a vault not yet updated and makes fills answer `vault_key_invalidated`. The delete stays behind the confirm dialog and a second check at that moment.

The checks to make by hand, continuing the list above:

18. On a vault not yet updated, remove the screen lock, then set one again. A fill answers `vault_key_invalidated` before any card sheet opens, never `vault_update_pending`, and the tab shows "Start a new vault" with no update card. Its title names a removed screen lock.
19. If the S24, or any phone, ever shows the new-vault panel, or a fill answers `vault_key_invalidated`, on a vault not yet updated with no new fingerprint enrolled and the screen lock untouched, note it here with the Android version, and do not confirm Start a new vault. That is the known limit above.

On 2026-12-16, quick task 261216-j18 added protected sessions to debug builds. With Allow agent to wake phone on in Settings, a call that needs the screen wakes an asleep or locked phone instead of stopping the agent, waits 20 s for the unlock, clears the refs and runs. A full-screen "Agent working · Touch to lock" layer stays up while the agent works. A touch, a gesture or approval the call needs, a dropped connection, another agent, a lost layer, the screen turning off or a restart locks the phone, checks the lock, and tells the agent with `status: "interrupted"` until the owner taps Resume agent; a task end or 60 s without a call locks it cleanly. The server keeps an interruption for that agent's next call, once. Test lock screen adds FSB's own FLAG_SECURE PIN screen after each wake, with a synthetic test PIN made on the first save with the switch on, and Enable Auto-Login fills that screen by itself through its accessibility nodes. It never fills the phone's real lock screen. With the switch off, and always in a release build, a call on a locked phone stops the agent and removes its pairing as before. The existing pause-on-touch listens for `TYPE_TOUCH_INTERACTION_START`, an event Android sends only while touch exploration is on, which FSB does not turn on, so it probably never fires; this task leaves it unchanged outside a session and skips it while the agent works under the layer. While the phone is locking again after a touch, a late event of that kind could still pause the agent. If the owner taps Resume agent before the agent's next call, the server still answers that call with the old interruption once. No phone or emulator was used, and `adb` was not run. Only the owner runs the checks below, on a phone the owner chooses; nothing in this task wakes, unlocks, installs on or records a phone.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- No emulator.
- `adb` was not run.

The checks to make by hand, after installing a debug APK built from this source:

1. The Samsung wake over a swipe keyguard: with Allow agent to wake phone on and the screen off, `get_page_snapshot` turns the screen on from the background, the swipe lock goes away by itself, and the snapshot comes back.
2. The secure bouncer: with a PIN lock, `get_page_snapshot` on a locked phone shows Android's own unlock prompt. Unlock within 20 s and the call runs. Run it again and let it pass 20 s: the phone locks, and the agent reads `status: "locked"`, `reason: "authentication_timeout"`, `device_locked: true`, `resume_required: false`.
3. Within the auto-lock delay: turn the screen off and call within the phone's lock-after delay. The phone wakes with no prompt, runs the call, and locks again at the end.
4. A real touch during a session, including a gesture-navigation edge swipe and a tap on the badge pill: each locks the phone within about 5 s, and the agent reads `unexpected_touch` with `device_locked: true` and `resume_required: true`.
5. The power key during a session locks the phone and gives `screen_off`. With no touch, the screen stays on past the phone's screen timeout while the agent works.
6. The lock check with Extend Unlock (Smart Lock) or a trusted watch on: the phone can stay unlocked after the relock, and the agent reads `lock_not_confirmed` with `device_locked: false` until Resume agent. With them off it reads `device_locked: true`. On a phone with no lock screen, a call wakes the phone and runs, and `device_locked` means only that the screen went off (C11).
7. During a session, the snapshot lists the app under the layer and never the layer. Screenshots with and without `include_fsb_overlays`, and recording stills, show no layer, no wake screen and no lock content.
8. Auto-Login fills the FLAG_SECURE test lock by itself and the call runs, including on the first wake after Test lock screen and Enable Auto-Login are first saved on. With Auto-Login off, nothing fills it: typing the test PIN from Settings by hand within 20 s lets the call run, and not typing it ends as `authentication_timeout`. A screenshot of the test lock, and of Settings with Show test PIN on, comes out blank.
9. A restart during a session: turn FSB off and on again in Accessibility while the layer is up. The phone locks before FSB takes any call, and the agent's calls read `service_restart` until Resume agent.
10. Kill Switch, Kill in the notification, or volume down x3 during a session: the agent stops, the pairing goes, FSB turns off in Accessibility, and the phone locks once.
11. An approval during a session: a call that would ask for approval locks the phone before any approval sheet opens, and the agent reads `approval_required`.
12. Pause-on-touch outside a session is unchanged (C8): on an awake, unlocked phone, a touch behaves as it did before this task.
13. With Allow agent to wake phone off, a call on a locked phone still stops the agent, removes the pairing and turns FSB off in Accessibility. Superseded on 2026-12-23 by quick task 261223-30e: the call is refused as `locked`, and nothing else changes.
14. A disconnect during a session: pull the cable or stop the server. The phone locks and keeps the interruption. Once it reconnects, every call from the agent reads `connection_lost`, not only the first, until the owner taps Resume agent on the phone (row 16). With the server restarted, the agent registers under a new id, so the alert comes from the phone's own refusal and not from the server's copy (review B-WR-02).
15. The task finishes normally: `complete_task` relocks the phone, the lock is verified, and the result carries `protected_session` with `device_locked` true.
16. The agent retries after an interruption: every call but ping and diagnostics gets the same interruption until the owner taps Resume agent on the phone.
17. A release build shows no Protected sessions block, and a call on a locked phone stops the agent as before.
18. The power key while the phone waits for the unlock (row 2's prompt up), and again with a 15 s screen timeout and no unlock: the wait ends, the phone stays locked, and the agent reads `status: "locked"`, `reason: "authentication_timeout"`, `resume_required: false`. Overview shows no Resume agent, and the agent's next call wakes the phone again.
19. Leave a no-go app set to Off (Gmail, say) in front, lock the phone, and send a call with the switch on: the wake and the unlock bring that app back, and FSB stops the agent and unpairs, as it does whenever a no-go app comes to the front. Record what happens. Answering `no_go` instead, when FSB's own wake brought the app back, is the owner's policy call and is not built (review A-IN-10).
20. During an Active session, turn FSB off with the accessibility shortcut: the platform may tear the service down before its lock runs. Record whether the phone locks. If it does not, turn FSB back on: the lock it still owes runs at once, the phone locks, and the agent reads `reason: "service_restart"` until Resume agent (review A-IN-13).
21. With Test lock screen on and Enable Auto-Login off, wake a phone with a swipe lock and do not type the test PIN. Behind the test lock the phone is already unlocked and no touch-to-lock layer is up: press Home, and the home screen can be used and a touch interrupts nothing. About 20 s after the call arrived, FSB locks the phone and the agent reads `authentication_timeout`. This is expected for the simulation (review B-IN-07). Record how long the phone stayed unlocked.

The JVM tests cover every row of the owner's table that a JVM can run (`ProtectedSessionControllerTest`), the call classes, the store written with commit, the bridge's filters and frame, the service wiring from its sources (`ProtectedSessionWiringTest`), the test lock, its PIN and Auto-Login from their sources (`TestLockTest`), the Settings block (`SettingsCopyTest`), and on the server the interruption's checks, its keeping and its delivery once (`phone-interruption.test.ts`, `phone-slot.test.ts`).

On 2026-12-17 and 2026-12-19, quick task 261216-tr0 let a protected session unlock the owner's own phone. It is in debug builds only and off by default. With Allow agent to wake phone on and Let the agent unlock with the saved PIN on in Settings, a protected session that wakes a securely locked phone enters the phone's Lock screen PIN on Android's own lock screen, the `com.android.systemui` bouncer, through its accessibility nodes, and the held call runs. The lockout guards from 2026-12-17 stand. Every digit key and a clear key must be found before anything is pressed, and the field is cleared first. A PIN is submitted at most once per wake, and the phone gets a short settle before one confirm press. A pattern or password lock screen gets no press at all. The PIN never crosses the bridge and never reaches logcat, the session recording, the audit log or the usage meter. Only the PIN-free node dump is logged.

On 2026-12-19 the owner moved the PIN into the vault. The Lock screen PIN is one entry of the `.kdbx` file, titled "Lock screen PIN", with the digits in its protected Password. Its customData carries KeePassXC's `BrowserHideEntry` = `true` and FSB's own marker `FSB_DevicePin` = `1`, and FSB finds it by the marker, never by its title. In a debug build the owner adds, shows for 10 s, changes and deletes it in the Vault tab's Lock screen PIN section. That section sits behind the tab's PIN or fingerprint and inside the tab's window-wide capture block, and is hidden while the vault's key is lost.

The form opens blank and never reads the saved PIN into it. It takes the PIN twice, in two masked fields, and Save is enabled only once both hold the same 4 to 16 ASCII digits. A mismatch says "PINs do not match" and saves nothing. Neither field filters or cuts what was typed or pasted: a space, a letter or a 17th digit shows the rule, "Enter 4 to 16 digits.", instead of turning into a different PIN. Both fields are cleared after a save and when the form closes.

Agents never reach the entry. The index leaves every marked entry out, so `list_credentials` never lists it and a fill cannot name it. An index written by an older build that still lists one is rebuilt at the next vault open; until then `list_credentials` reads the stored index, which is safe because the entry's hide flag is set and a fill's own check refuses any marked entry, even one whose hide flag was removed elsewhere. The saved logins' draft, edit and Show refuse a marked entry too, if its id ever reached them, and the section shows the PIN through its own read, which requires the marker. An export keeps the hide flag, the marker and the protected Password, so FSB on the desktop hides the entry from its agents too. An import never counts the entry as an agent's login, never suggests or maps an app to it, and keeps no PIN history on it. Group counts leave the entry out. The index's `total` still counts it, because Delete vault deletes it too and the backup nudge counts everything the file holds.

The vault file opens only while the phone is unlocked, and the wake needs the PIN while it is locked. FSB therefore keeps one encrypted copy, `vault.lockpin` in the `fsb-phone-vault` prefs, which backup and device transfer already exclude. The copy is under the key `fsb.phone.lockpin.aes`, which needs no user authentication and has no unlocked-device requirement. This is the owner-approved deviation from 2026-12-17, scoped to this copy. The wake path reads only the copy, and neither the 2026-12-19 revision nor its two review fix passes changed its code. The copy can only ever hold the digits of exactly one live marked entry whose value is 4 to 16 ASCII digits. No entry, two or more, an entry in the Recycle Bin or any other value means no copy: FSB never guesses which PIN to type.

Every rule below fails closed. When FSB is unsure, it removes the copy, and the owner recovers by saving the PIN again; it never keeps or writes a PIN that may be wrong (review 2, fix pass 1).

- **Only the owner's own action arms the copy (D1).** Three actions write it or re-arm it: the Vault tab's save of the entry, turning Let the agent unlock with the saved PIN on in Settings, and Use it anyway. Use it anyway only resets the breaker for a copy that already holds the vault's PIN; it never writes one. Everything else only keeps a copy that already equals the file's one valid entry, or removes it. That covers imports, an entry edited in a desktop KeePass app, fills, deletes, moves, reads and the tab's unlock-time open. An imported or desktop-edited PIN is therefore not in use until the owner saves it in the Vault tab or turns the switch on, and both Settings and the tab say "Not in use yet".
- **The switch owns the copy (D2).** The copy exists only in a debug build, with the switch on, on a phone with a secure screen lock. Turning the switch off removes it at once, with no vault opened, and again behind any vault run in flight. Turning the switch on opens the vault once, unprompted, and writes the copy from its one valid entry. Turning it off and on never resets the breaker.
- **The breaker (D3).** The breaker, `vault.lockpin.tripped`, is plan 1's: a submitted PIN that did not unlock the phone turns auto-unlock off. A trip keeps the copy, so the PIN that failed is what a later save is compared with. A save of a different PIN turns auto-unlock back on, in the same commit as the copy. A save of the same PIN keeps it off, and the tab says "This is the PIN that failed to unlock your phone last time" and asks the owner to check it against the lock screen; only Use it anyway then turns it back on. A save that FSB cannot compare, because no copy was there, also keeps it off and offers the same choice.
- **Write-ahead (review 2A CR-01).** Before any write that changes the file, the copy is kept only when it already holds the PIN being written; otherwise it is removed in its own commit, and a removal that cannot commit stops the write. The owner's save writes the new copy right after the file. A process death at any point therefore leaves the copy holding the file's PIN or nothing, never the old PIN.
- **No screen lock, no copy (D5).** Whenever FSB sees the phone with no secure screen lock it removes the copy: at the vault's key step, a fill's check, the Vault tab's status read, every reconcile and every arm.
- **An older build's copy is dropped (D6).** The copy names its version inside itself, and its ciphertext is bound to that version. A copy written by plan 1's Settings field, or by a plan 2 build before this fix, never decrypts, reads as no PIN, and is removed at the first reconcile or when FSB's accessibility service starts. After an update the owner saves the PIN again, or turns the switch off and on.
- Start a new vault, Forgot PIN and Delete vault remove the copy before the file or the key is deleted, and stop if that removal fails.
- A lost vault key clears it: a version-2 key through the vault's key step, and a version-1 key through the tab's recovery read or a fill that answers `vault_key_invalidated`. The tab's unlock-time open also clears it when the phone holds no vault key at all. A locked phone never clears it.
- A release build never writes the copy and only ever clears it.

Settings keeps the switch and a status line, with no PIN field. The Vault tab's section and Settings word one answer, so they agree. Settings reads Saved, and the tab's entry reads Saved, only when the vault holds exactly one Lock screen PIN of 4 to 16 digits. An entry FSB would not type reads Not saved in Settings and Not used on the tab, with the reason: more than one PIN is saved, or the one saved is not 4 to 16 digits. Under that, both say the first thing that keeps FSB from typing it: the breaker, the switch off, a PIN not in use yet, or no PIN at all. While one PIN is saved, the tab says why there is no Add, and an Add that still finds one says "A lock screen PIN is already saved."

Known limits:

- **Stale copies.** A copy still goes stale in these ways:
  - The owner changes the phone's PIN in Android settings.
  - On Android 15 and later, the vault key survives when the screen lock is removed and set again. FSB removes the copy only if it sees the phone with no lock in between (D5).
  - On Android 12 to 14 the vault key goes with the lock, but a wake before any vault use still has the old PIN.

  Each is bounded by the breaker: one failed attempt, then auto-unlock is off. After that, the owner should unlock with the PIN rather than the fingerprint, so Android's failed-attempt count resets, and change the PIN in the Vault tab. An import can no longer leave a stale copy: a different PIN removes it (D1).
- **Android 11 is unchecked.** Android 11 (API 30, the app's minimum) was not looked at: what its Keystore does to the vault key, and so to the copy, when the screen lock is removed. D5 still removes the copy whenever FSB sees no secure lock.
- **Switch-on needs an updated vault.** Turning the switch on over a version-1 vault, or with no vault key, writes no copy, because the unprompted open answers UpdatePending or NoKey. The Vault tab's own save, which may prompt, still arms it.
- **The release-build hidden entry.** In a release build a Lock screen PIN entry, imported or left from a debug build, is listed nowhere, and every export from that build still carries it, hidden and marked, with the real PIN in its protected Password. It can be removed with Delete vault, Forgot PIN or Start a new vault, by an Import with Replace of a file that does not hold it, or by editing an export in a desktop KeePass app and importing it with Replace.
- **Debug builds are debuggable.** The feature exists only in debug builds, and a debug build is `debuggable`. Anything on the paired Mac that can run `adb`, the agent's own terminal included, can read the vault's prefs and file with `adb shell run-as com.fullselfbrowsing.phone`, or attach a debugger to FSB's process, and the copy's key decrypts with no one present. "Agents never reach the entry" holds for the MCP tools and the bridge only. Keep the switch off when the feature is not in use.
- **The Compose String.** The form's typed PIN is a Compose String that nothing can zero before garbage collection. The form drops both fields after each save and when it closes.
- **The D3 wording in one rare path.** The owner saves a different PIN while the switch is off. Turning the switch on then writes that PIN as the copy, with the breaker still on. A later save of the same PIN says "This is the PIN that failed last time", which is not literally so. The outcome still fails closed: the breaker stays on until Use it anyway.

No phone or emulator was used, and `adb` was not run. Only the owner runs the checks below, on the phone the owner chooses.

Not checked:

- Any phone. The S24 Ultra, a Pixel and a Samsung were not used.
- One UI's bouncer: its digit, clear and confirm nodes, and whether a node click or a gesture tap lands. The PIN-free node dump from the first real run decides it.
- Whether a fingerprint unlock after a failed attempt resets Android's failed-attempt count.
- Android 11 (API 30).

The checks to make by hand, after installing a debug APK built from this source:

1. Step 0, before anything runs unattended: the owner watches the first real-bouncer run on the S24 Ultra. The PIN is entered, the phone unlocks, and no wrong attempt is burned. Read the PIN-free node dump and record which technique landed.
2. Add the Lock screen PIN in the Vault tab with the switch on. Type a different PIN in the second field: "PINs do not match" shows and Save stays off. Paste "1234 5678": the rule shows and nothing is rewritten. Type the same PIN twice and save. The entry and Settings read Saved. Show displays it for 10 s and then hides it, and locking the tab while it shows drops it at once. A screenshot of the tab is refused.
3. `list_credentials` never lists it. `fill_credential` with its id answers `vault_empty` when that app has no other visible login, else `vault_entry_unavailable`.
4. With both switches on, a protected-session wake unlocks the phone and the call runs.
5. Change it in the Vault tab to a wrong PIN, then wake the phone. One failed attempt is made, and both Settings and the tab say auto-unlock was turned off after a failed unlock. Save the same wrong PIN again: the tab asks "This is the PIN that failed to unlock your phone last time" and offers Use it anyway; cancel, and auto-unlock stays off (D3). Save the right PIN: the entry and Settings read Saved, with no warning line.
6. Change the phone's PIN in Android settings without updating the vault, then wake it. Expect exactly one failed attempt, after which auto-unlock turns off. Unlock with the PIN rather than the fingerprint, so Android's failed-attempt count resets, and record whether a fingerprint unlock would have reset it. Then update the PIN in the Vault tab.
7. Delete the entry in the Vault tab. Settings reads Not saved with "Add your lock screen PIN in the Vault tab.", and the next wake leaves the lock screen to the owner.
8. Export, then open the file in KeePassXC, where the entry has `BrowserHideEntry` set, and import it into desktop FSB, where agents do not see it.
9. Imports never arm (D1). Import with Replace a file without the entry: the copy is removed and Settings reads Not saved. Import with Replace another phone's export that carries its own Lock screen PIN entry: the tab's entry reads Saved, but both the tab and Settings say "Not in use yet", and the next wake leaves the lock screen to the owner, with no attempt made. Save it in the Vault tab to use it. A Merge that gives two entries: the tab says more than one is saved and FSB uses none, and Settings says the same.
10. Edit the entry in a desktop KeePass app so its Password is "12ab", import it with Replace: the tab's entry reads Not used with "FSB can't use this PIN. Change it to 4 to 16 digits.", and Settings reads Not saved with the same reason.
11. Turn the switch off and save Settings (D2): Settings reads that FSB keeps no copy, the tab says the PIN is not in use while the switch is off, and a wake leaves the lock screen to the owner. Turn it on and save: Settings reads Saved with no line, and a wake unlocks again.
12. Delete vault, and Forgot PIN, each clear the copy: Settings reads Not saved.
13. Remove the screen lock (D5), open the Vault tab or let a fill run, then set a lock again with a different PIN. The copy is gone, so the next wake leaves the lock screen to the owner with no attempt made. Repeat without opening anything of FSB's while the lock is off: on Android 15 and later expect check 6's single failed attempt; on Android 12 to 14 the lost key clears the copy at FSB's next vault key step, and a wake before that still tries the old PIN once, bounded by the breaker.
14. Install this build over a plan-1 or earlier plan-2 build that held a copy (D6). Before anything else, a wake leaves the lock screen to the owner with no attempt made. Over a plan-2 build, Settings says "Not in use yet"; over a plan-1 build, whose copy has no entry behind it, Settings reads Not saved and asks for the PIN in the Vault tab. Save the PIN in the Vault tab, or turn the switch off and on, and the wake unlocks again.
15. With a PIN saved, the tab shows no Add and says why. A release build shows no Lock screen PIN section and keeps no copy. A hidden Lock screen PIN entry is listed nowhere there, and an export from it still carries the entry.

The JVM tests cover the entry and its agent invisibility, including the index, the fill check, the stale-index rebuild, the export, the refusal of the saved logins' draft, edit and Show, and the two-field form's rules and redacted answer (`DevicePinEntryTest`). They cover the write-ahead drop and the death points, one keep-or-clear per vault run, owner-only arming and the index's usable Boolean (`VaultSequenceTest`), the copy's writers, its fail-closed writes, the D3 matrix and the lost-key tables (`LockPinVaultTest`), and imports (`VaultImportTest`). They also cover the one answer the tab and Settings word (`DevicePinStatusTest`), Show's 10 s hold and its drops (`ShowRulesTest`), the Vault tab's section and form from their sources (`VaultTabSourceTest`, `VaultStatusTest`), the Settings status line and the switch's save (`SettingsCopyTest`), and plan 1's unchanged wake path and lockout guards (`KeyguardUnlockTest`, `ProtectedSessionControllerTest`).

On 2026-12-21, quick task 261221-5q5 set authenticator apps to Off out of the box and stopped treating every typed text as a secret. It is the first of three tasks from the UAT on the owner's S24 Ultra. These checks run on one build after the third:

1. Under Rules, Google Authenticator shows Off with the line "Authenticator apps start Off", unless the owner set it before. `open_tab` to it and a snapshot with it in front answer `app_off`. After the owner sets the row to Auto, the snapshot reads and the line is gone.
2. Type "Grammatical gender" in the search of Android's Settings. The result row reads as itself, not as dots. A password typed in a password field is still masked.

On 2026-12-21, quick task 261221-5vr let the agent leave the FSB app and never open it, answered the `settings` tool on the phone, stopped ending a protected session on a gesture, and gave the phone to one agent at a time. It is the second of the three. These checks run on the same build:

1. With the FSB app in front and untouched for 15 seconds, `press_key` with `home` goes home. Before the 15 seconds are up it answers that the owner is using the app. A snapshot is refused in both cases. With an approval sheet, an open Vault tab or the pairing scan up, `press_key` is refused too.
2. `open_tab` with `app://com.fullselfbrowsing.phone` answers `own_app`.
3. Resume agent, after a pause and after an interrupted session, leaves the phone on the app or home screen behind FSB.
4. `settings` reads every setting. A write of `theme` changes an open FSB screen's theme when the app is opened again. A write of `wakeForAgent` answers `SETTING_READ_ONLY`.
5. In a session FSB unlocked itself, `scroll` with an amount moves the list, `click_at` answers `gesture_blocked`, and the phone stays unlocked with no Resume needed. Note whether the list took the exact amount or went by pages.
6. A `click` from a second MCP client answers `phone_in_use`. Its `list_browsers` and `list_tabs` work. It can act after the first client's `complete_task`.

On 2026-12-21, quick task 261221-6gm made seven tools do what their names say. It is the third of the three. These checks run on the same build:

1. `select_option` on a field with a list chooses a value it shows, and with "Nope" answers `option_not_found` with the options and leaves the list closed.
2. `right_click` on something that has a long-press action opens it.
3. `scroll_to_bottom` and `scroll_to_top` in Android's Settings each answer in under about 5 seconds and say whether the end was reached. The UAT saw 12 seconds.
4. A `drag` from x=10 answers `edge_gesture` with the clear range, and the app in front does not go back. A drag inside the range moves the screen.
5. `click` with a text on the screen presses it. With a text two rows share it answers `text_ambiguous`, and with one nothing shows, `text_not_found`.
6. An `element` screenshot shows that element alone, with its size in the result. A `region` past the screen answers `SCREENSHOT_REGION_OUT_OF_BOUNDS`.
7. Three `navigate` calls to web pages leave Chrome with one more tab than before, not three. An `open_tab` adds one.

### What the S24 Ultra showed on 2026-12-21

A debug build of the three tasks was installed on the owner's Galaxy S24 Ultra with `adb install -r`, and the checks ran through the FSB MCP tools with two MCP clients, with the owner's leave. All of these passed unless the line says otherwise:

- **261221-5q5.** `open_tab` to Google Authenticator answers `app_off`, and with it in front so do a snapshot, `read_page` and a screenshot. "Grammatical gender" typed in the search of Android's Settings reads as itself in the field and in the result row. A made-up password typed in a web page's password field reads as dots in a snapshot and in `read_page`, and the screenshot is refused.
- **261221-5vr.** `open_tab` to FSB's own package answers `own_app`. With the FSB app in front, a snapshot and a `click` are refused, `press_key` with `home` is refused inside 15 seconds and works after them. A second client's `list_browsers` and `list_tabs` work, its `click` and its snapshot answer `phone_in_use`, and it can act after the first client's `complete_task`.
- **261221-6gm.** `select_option` with a real value, with "Nope" and with a value two options fit. `right_click` on the Camera icon opens its shortcuts. `click` with a text, with one two rows share and with one that is not there. A drag from x=10 answers `edge_gesture`, and one inside the range moves the list. Element and region screenshots have the size asked for, and a region past the screen is refused. Three `navigate` calls stay in one Chrome tab, and an `open_tab` adds one.
- **Scroll to an edge: failed first, then fixed.** `scroll_to_bottom` in Settings' list of about 250 apps answered "at the bottom" one page down. Traced on the phone: the list was child 5 of its container, the header above it left the tree when it scrolled away, and the list was lost at its old place. Only the container was left, which stands still. The list is now followed by what it is. With the fix every answer matched the list, both ways, in 0.7 to 4.3 seconds. The plan asked for under 4: the one call over it was on this very long list, from one end to as far as the call's time goes.

Not checked yet:

1. Resume agent leaves the phone on the app or home screen behind FSB. The owner taps it.
2. The session FSB unlocks itself (5vr's check 5). The owner locks the phone first: this phone's screen never turns off by itself.
3. Google Authenticator reads after the owner sets its row to Auto.
4. The `settings` tool on the phone, with the theme change an open FSB screen shows (5vr's check 4). It reaches a phone only through a hub of the new build, and the hub that runs is an older one, which the owner chose to leave running.

Seen on the way, and left as they are:

- A `click` on an app's icon opens it, whatever its row says. For FSB's own app, `own_app` covers `open_tab`, `navigate` and `switch_tab` only. In FSB's app and in one set to Off the agent can still read and press nothing. It can leave the first with `press_key` or `open_tab`, and the second with `open_tab` only.
- One of 20 screenshots had FSB's own pill in it, though nothing asked for the overlays. It did not come back in 14 more tries at the same place. The likely cause, not traced, is a pill that comes up during a capture that began with none on the screen: `OverlayBadge.quietly` holds the overlay back only when one is already there.
- The word "Authenticator" reads as dots in Settings' list of apps and in the phone's app search, since the mask for one-time codes matches the name.

### The status pill in session playback

On 2026-12-21, quick task 261221-84k made session playback show the status pill. Nothing was installed or launched for it, so these checks were not run on a phone:

1. Record a session of a few actions, with one approval among them, that ends in `complete_task`. Then the owner opens Sessions > Watch, since the agent cannot use FSB's own app. The pill is up before Play, with the first action's line.
2. Play it. The line changes with each action, the approved one included, and after the last action the pill says "Done".
3. Next and Previous show the line of the action the caption names. Dragged back to a place seen before, the pill looks the same.
4. With the pill set to Bottom it plays at the bottom, clear of the navigation bar. With Highlights off it holds still.
5. No still has a second pill under the drawn one. One of the agent's screenshots once did have the pill in it (above).
6. A recording made before this build plays as it did, without a pill.
7. The live pill pops in, changes its line, folds, drags to the other edge and leaves as before. Its drawing moved to a file it now shares with the player.
8. The 30 fps check of Phase 9 (RD-PLAYBACK-FPS, still unmeasured) now has the pill in every frame.

The automated cover is `PillReelTest`, `IndicatorTest`, `VisualSessionTest`, `AdaptedToolsTest`, `SessionRecordingTest`, `RecordingTimelineTest`, `RecordingPlayerTest` and `SafetySupervisorTest` in `android/app/src/test`. Text has no width there, so how the pill's text looks in the player is seen on a phone only.

### Anonymous telemetry

On 2026-12-21, quick task 261221-8yq gave the app the anonymous usage and failure reports of FSB's extension. They need a debug build, whose log has the tag `FsbTelemetry` with counts and status codes only. Watch it with `adb logcat -s FsbTelemetry`:

On the S24 on 2026-12-21, with build `caba4f9`, step 1's first half passed: the heartbeat and then the announcement each got status 200. In step 2 the failed click was stored with the right labels. The owner then stopped the agent, so no failure batch was seen leaving, and the rest was not run. Quick task 261221-9he has the times. A read counts as its agent's client since `88229f4`, which is not on the phone yet.

1. About 30 seconds after FSB is turned on in Accessibility for the first time, one line says `events: 1` with status 200. A phone that is already paired logs one more, its first beat, as it connects. Turning FSB off and on again adds no announcement.
2. With a terminal connected, make a few calls and one that fails, such as a `click` on a ref that is gone. Within about 5 and a half minutes there is one `failures:` line with status 204 and one `events:` line with status 200.
3. Disconnect the terminal and wait 6 minutes: no new line.
4. In Settings, turn "Send anonymous usage data" off. "Share failure diagnostics" goes off with it, cannot be moved, and its hint says why. Save, connect, and wait for a beat: no new line. Turn usage on again, and diagnostics is on as before.
5. With the phone in airplane mode and the terminal on the cable, a beat logs `NeverLeft` for both. The next beat with a network sends them.
6. "Read full policy" opens the policy in the browser, and a tap on "Install ID" copies the ID.
7. The `settings` tool reads `usageReports` and `failureReports` and answers `SETTING_READ_ONLY` to a change. It reaches a phone only through a hub of a build that has the tool.

The automated cover is the `telemetry` tests in `android/app/src/test`, with `UsageMeterTest`, `BridgeClientTest`, `DriverLeaseTest`, `AgentSettingsTest`, `PhoneSettingsTest` and `SettingsCopyTest`. FSB's own validators accepted the two payloads in `android/app/src/test/resources/telemetry`. What they cannot show is Android's TLS to the real server, and the timing while the phone dozes.

## Phase 11: the redesign

On 2026-12-21 the app was rebuilt to the owner's design. It was run on the Android 15 emulator only, at 384 x 832 dp, where each rebuilt screen was compared with the design's pictures in light and dark. Nothing was installed on the owner's S24 Ultra or any other phone.

Older checks above name things as they were then. Rules is now Safeguard, Kill Switch is Kill, the pairing page's second button says Overview, and the unlock switch is in the Vault tab as "Let the agent unlock this phone". The test lock screen, Auto-Login, the test PIN, the vault's groups, Overview's Requests and "Kept from the agent", and the app's confirm before a session is deleted are gone, so checks of those no longer apply.

**Checked on the emulator:** the splash, pairing and scanner pages; Overview and its three graphs; Sessions, swipe to delete with undo, and the player; a 7.4 second session saved as a 720 x 1560 video in about 5 seconds, and Cancel leaving no file; Safeguard; Settings, Help and the dialogs; the Vault's setup, entries, forms, import and export; a wake and an unlock with a made-up PIN on Android's own lock screen, and with a wrong one: one try, then the switch goes off and says why, the same PIN is questioned, and the right one works again; three made-up cards read by the camera; the approval sheets and the notification; Delete all recordings and Price as; a session swiped away in Arabic; Overview, Safeguard, the Vault, Settings and Help at the largest text size; every tab in Arabic and Hebrew, and Settings, Safeguard and the Vault in the longest languages. An agent was given only the login of the app in front, and never the PIN.

**To check by hand on a phone,** after installing a build of this source:

1. Pair with a real QR in the new scanner.
2. The notification on One UI: the one-line row with its red Kill, in the shade, opened out, and on the lock screen. Kill from each of them stops the agent. TalkBack reads Kill as a button.
3. Turn on Allow agent to wake phone, save the lock screen PIN in the Vault tab and turn on Let the agent unlock this phone. Lock the phone, then have the agent take a snapshot: the phone unlocks, the call runs, and the phone locks again at the end. Watch the first run. This now works in a signed release build too, so repeat it there. Waking was fixed for stock Android's lock screen in this phase, and One UI's needs a look again.
4. With a saved PIN that is not 4 to 16 digits, and with two saved PINs: the unlock switch is off and its line says why.
5. Fingerprint unlock of the Vault tab, the one-time update of an older vault, and the card for a vault whose key is lost.
6. A card fill, with its approval sheet at the top and at the bottom.
7. Import a file with Replace. Too many wrong PINs start the wait.
8. Scan a real card: a flat one, an embossed one, one with the number on the back, in poor light with the light on. Deny the camera, then allow it from Android's settings and come back to a form that is still filled.
9. Save a long session to the gallery with the phone's own encoder. Leave the player while it saves. Play the video in the phone's gallery. Try it on a nearly full phone, and with a session whose stills changed size part way.
10. Delete a session with TalkBack's Delete action.
11. Overview's Reconnecting, Disconnected, Unreachable, Interrupted and "FSB is off" cards, and its placeholders while it loads.
12. The language choice on Android 11 and 12, where the app keeps it itself. On Android 13 and later, change it in Android's own App languages while the agent is connected: the notification follows.
13. The whole app with TalkBack. The forms, the player and the approval sheets at the largest text size.
14. Share a reply, opened by an app that offers one.
15. Export logs from Debug mode after a real session. Read the file: tool names, results, timings and connection events, and nothing from the screen.
16. With FSB in a language other than English, have the agent open Wi-Fi settings through `invoke_capability`: the approval is in that language, except the app's package name. A shared reply that ends in "?" keeps "Confirm this action?" as its title, with the message under it.
17. On Android 13 or later with the phone in Português (Brasil), choose Português (Brasil) in Settings and save: "Unsaved changes" goes away. Do the same back to Same as phone.

**Known and left as they are:**

- No native speaker has checked the translations that FSB did not already have.
- Saved videos do not have the pill's short blur as it comes in.
- Google Clock's opened alarm shows "Google Assistant Routine" beside "Delete". The check for text aimed at an agent takes that for orders and stops the agent.
- Android shows Kill twice when the notification is opened out: the red one, and its own as a backup.
- Hours of calls made before this build are not in Today's graph. The totals are right.
- The release APK grew from about 60 to 106 MB with every processor type in it. Since [261224-891](#quick-task-261224-891-the-release-apk-without-the-intel-libraries) it has the ARM ones only.

### Unpair and Kill reach the agent

On 2026-12-21, quick task 261221-i8r made the phone say why before it ends its own pairing, and made the server tell the agent. It is covered by unit tests, and by `android/scripts/check-lan-interop.mjs`, which runs the phone's own client on the desktop JVM against the real Wi-Fi listener: stopped as Kill stops it, the client got its answer and the reason through before its socket closed. It was not run on a phone or an emulator, and no MCP client was asked.

**To check by hand,** with a build of this source on the phone, the server of this source, and every MCP client restarted:

1. Have the agent read the phone, then tap Unpair in Settings and ask it to go on. It says the phone was unpaired on the phone and offers to pair again with `pair_phone`. It does not look for a fault in the connection. `list_browsers` lists the phone as `unpaired_on_phone`.
2. Pair again and press Kill in the notification while the agent is in the middle of a call. It says the phone was stopped, that FSB has to be turned on in Accessibility, and that the call may have run. `list_browsers` lists the phone as `stopped_on_phone` with `stoppedBy` `owner_stopped`. The agent stops on the phone as fast as before.
3. Pair again: the pairings from 1 and 2 are gone from `otherDevices`.
4. Lock the phone with waking off and send a call: the agent reads that the phone was locked.
5. Turn off the phone's Wi-Fi, unpair, and turn it on again. The phone could not say anything: it is listed as `not_connected`, with a note that it may have been unpaired.

### The Overview fits one screen

On 2026-12-21, quick task 261221-i94 made the Overview fit the screen without scrolling. It was checked on the Android 15 emulator only: 2,552 layouts over phone sizes, text sizes, languages and states, and 32 set-ups through Android's own settings. Nothing was installed on the owner's S24 Ultra or any other phone.

**To check by hand,** with a build of this source on the phone:

1. The Overview while bound, paused, and after an interruption: everything down to the line under Kill shows, nothing scrolls, and the small print is easy to read. Again with another Samsung font, and with Font size and Screen zoom at their largest.
2. With a card showing, so that the page is drawn smaller: Resume agent, Pair and Kill, a range chip, and a tap and a drag on the graph.
3. In half of a split screen the page scrolls, and Kill can be reached.
4. TalkBack goes through the page in order and its frame sits on the part it reads, while the page is drawn smaller.
5. Save a session to the gallery and go to the Overview while it saves: the message is under the line below Kill, and nothing is covered.

## Phase 12: the onboarding

On 2026-12-22 the owner's onboarding of that day replaced the pairing page, the scanner and the Review page. It has five steps on one stage: Welcome, Access, Pair, Allow and Done. It was run on the Android 15 emulator only, at 384 x 832 and 360 x 640 dp, in dark and light, and each state was compared with the design's pictures. Nothing was installed on the owner's S24 Ultra or any other phone.

Older checks above name things as they were then. The pairing page, the scanner (PairScanActivity) and the Review page are gone. A pairing is now the onboarding's Pair and Allow steps. They open from Overview's Pair, the Stopped screen's Pair again, and Help's Guided setup, which opens at Welcome.

**Checked on the emulator:**

- **The states,** each in dark and light against its picture:
  - Welcome;
  - Access with FSB off, swiped on too early, and with FSB on;
  - Pair;
  - Looking, Code read and a code it cannot use, read through the emulator's virtual camera;
  - the camera not allowed, turned off for FSB, and failed (on an emulator started with no back camera);
  - Allow over Wi-Fi and over the cable, Pairing, Code expired and Computer out of reach;
  - Done after Skip.
- **Type and spacing.** The headings now keep CSS's line box, and spaced letters sit where CSS puts them, within 1 px. So does the B of the wordmark.
- **Android's pages.** Open settings opens Android's Accessibility list, App info opens, and the camera question is Android's own.
- **A small phone.** At 360 x 640 dp, Welcome, Access, Pair, Allow and the skipped Done fit without scrolling. Since the code review (CR-01) they are drawn at the small pictures' own scales. Measured on the emulator:

  | Step | Scale |
  |------|-------|
  | Welcome | .923, with its headline in two lines as in the picture |
  | Access | .733 to .736 |
  | Pair | .729 |
  | Allow | .741 |
  | The skipped Done | .923 |

  The small Done picture shows a paired Done, which the emulator cannot reach.
- **The flights.** Get started and Code read were compared frame by frame with the motion pictures, as were a half swipe, a swipe before FSB is on, and a thumb on the rail. With Remove animations, Get started fades.
- **The ways in.**
  - Skip, then Explore FSB, opens Overview, and the next launch opens there too.
  - The unpaired Overview's Scan pairing QR opens at Pair with FSB on, and at Access with it off.
  - Help > Guided setup opens at Welcome, and Back returns to Help.
  - Settings > Unpair, with a made-up binding, lands on Overview, and so does the next launch.
- **Right to left.** In Hebrew the rail moves to the left, and the cue's fill grows from the left, as the design's CSS has it.
- **After the code review,** in two more runs on the same emulator. The final run used the build of `204dd25`.
  - **Touch.** Every step was tapped through: Get started, Open settings, Continue, Scan code with Android's camera question, Allow pairing, Don't pair while Pairing shows, Skip and Explore FSB. Swipes move between the steps both ways. A swipe forward on Access with FSB off nudges and stays. The rail's ticks act.
  - **Withdrawing.**
    - Don't pair during Pairing returns to Pair with nothing left to send.
    - Back from "Can't find the computer" withdraws too.
    - Allow pairing with FSB turned off goes to Access.
  - **Back right after Explore FSB** stays in the onboarding, and the Done that flies away keeps reading "Set up later.".
  - **The agent notification,** tapped while the onboarding shows, keeps it at the same step.
  - **The camera question.**
    - Two quick taps on Scan code open one question.
    - Dismissing it offers Allow camera.
    - Two refusals lead to Open settings.
  - **A window shorter than the design's smallest size** (348 x 312 dp). Welcome, Access, Pair and Allow scroll by touch, and each step's last control ends above the cue and the gesture bar. Pair's whole finder can be brought into view. A scrolled step keeps its offset through a flight there and back, and its taps act.
  - **At rest,** the drawing matches the first run within .0002 RMSE at 360 x 640 and 384 x 832.

**To check by hand on a phone,** after installing a build of this source:

1. Pair with a real code from `pair_phone`, over the cable and over the same Wi-Fi. The cable mapping is `adb reverse tcp:7225 tcp:7228`, which `pair_phone` with `mode: "usb"` sets up; never map 7225 to 7225 by hand (see android/docs/android-distribution.md).
   - The code is read inside Pair.
   - Allow shows the computer and the link, and Paired plays its accept.
   - The flight goes to Done, which shows Connection, Computer, Access and Paired until.
   - Explore FSB lights the wordmark, then opens Overview.
2. Leave a code to expire on Allow, and scan a used code again. Both show "This code expired", and Scan a fresh code goes back to Pair.
3. Pair over Wi-Fi with the computer out of reach, on another network or behind a firewall that blocks node. Allow shows "Can't find the computer", with its three facts.
4. On the S24 (One UI, Android 17):
   - Samsung's system font is not Roboto. Check the 600 and 800 weights, the headline's fit and the step heights.
   - Its restricted settings: the "Switch blocked?" line, and App info.
   - The haptics on Code read and Paired.
   - The camera's blur-in.
   - The glow's cost. While animations are on, the glow drifts and redraws every frame, at rest too. On the emulator's software renderer, Welcome at rest drew about 270 to 300 frames in 5 s. Read `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` on Welcome at rest and during Get started.
   - Android's own words. The breadcrumb and the switch follow stock Android's names, and One UI names some differently, for example German "Eingabehilfe". Check Access in each language.
5. API 30, where the camera's blur-in is not drawn. No API 30 image is installed here.
6. TalkBack through the five steps: the rail's words, the cue, and focus after each flight. In the finder only the camera message is read, and on Allow the countdown is not announced. Then the largest text size at 360 x 640.
7. Deny the camera twice, then allow it in App info and come back to Pair. With an agent connected, its calls are refused while the camera question shows, and while any step shows.
8. The states not run on the emulator:
   - L4, Paired, with its accept;
   - D1, Done after a pairing;
   - D2, Explore FSB's glow after a pairing (only the skipped Done's glow was seen);
   - L3 over Wi-Fi, which the emulator's refused dial ends at once;
   - P2, P3 and P4 with a real camera, since the emulator's virtual camera shows a room and not the design's stand-in picture. P7 was run on an emulator with no back camera; check it once on a phone whose camera is held by another app.
9. The other ways in:
   - Pair again on the Stopped screen opens at Pair, or at Access with FSB off.
   - An Unpair from each tab lands on Overview.
   - An Unpair from the computer (`pair --phone --forget`) while the phone is connected lands on Overview (review VG-01). The computer closes the phone at its next send to it, such as the agent's next call, so that is when the phone lands. A phone that was offline at the time is not told.
      - While it cannot reach the computer, the Overview shows the computer unreachable over Wi-Fi after five failed dials. The header reads Reconnecting and, from then on, Away, over the cable too (quick task 261225-x79).
      - Once it reaches the computer again, the computer refuses its secret, and the phone dials again every 2 s. The header mostly reads Reconnecting, and no Unreachable card shows, because each socket opens before it is refused.
      - It stays like this until it is unpaired on the phone. The computer's refusal is the same close a slow handshake gets, so telling the two apart needs a server change. That is the owner's decision (12-HUMAN-UAT.md item 1).
   - A Safeguard request on a phone that has not finished the onboarding opens Safeguard.
10. Rebuilds and the known limit:
    - Switch dark mode while Allow shows: the code and the state stay.
    - Kill the app's process on Allow: the onboarding comes back on Pair, with nothing read.
    - Press "Don't pair" while Pairing shows, against a real computer. The pairing is withdrawn (D-24): Pair shows Scan code, and the computer does not list the phone. Back from "Can't find the computer", and Scan a fresh code after "This code expired", withdraw too (X-01). One window cannot be covered without a new frame: if the computer stored the binding just before the phone's close reached it, the computer lists that binding until it expires.
11. After the code review, the fixes an emulator cannot reach:
    - Back from a paired Done stays on Allow, and the rail's Pair tick from Done does not fly forward on its own (WR-52).
    - A code the computer refuses shows "This code expired", not "Can't find the computer" (IN-54). For example, a code already used by another phone, or one spent before the computer restarted.
    - With the agent paused, a re-pair whose code is not sent keeps the Pause. A code that goes out ends it (IN-56).
    - Pair with the camera held by another app shows the camera failed, with Try again (WR-55).
    - Leave FSB in App info, from Pair's Open settings, for more than 10 minutes. The camera question's guard then ends by itself, and agent calls are no longer refused for it (WR-54).
    - Tap the agent notification while the camera question is open (WR-56).
    - On Android 11 or 12, while a read code is frozen in the finder, the recent apps card is blank. During those seconds the owner's own screenshot is blocked too (IN-58). No such image is installed here.

**Known and left as they are:**

- The pages the design draws for the story are Android's own and are not built:
  - the Accessibility list, FSB's switch and the full-control question;
  - the Restricted setting dialog and App info;
  - the camera and notification questions;
  - the "Restricted settings allowed" toast, which Android never reports to an app.
- The design's stand-in picture in the finder is the live camera.
- In a window shorter than the design's smallest size, the fixed header, rail and cue draw over a step's scrolled content. A focused control is scrolled clear of them, but no single offset clears both the top and the bottom of Pair's 286 dp finder. The Overview's header scrolls with its page. Doing the same here would make the header jump at every step, because each step keeps its own offset.
- No native speaker has checked the new translations.
- Android rounds each letter's advance to a whole pixel, so a long spaced line, such as a 23-letter eyebrow, drifts up to about 5 px from CSS by its end.
- The camera's frames, the frozen frame, the countdown's figures and the rolling agent name differ from the pictures by nature.
- A half swipe warms and lifts the cue, as the design's script does. The still picture of it does not.
- The emulator records with coarse timing, so the flights were matched to the motion pictures by their content, not by the times in their names.
- The cue's fill grows from the left in right-to-left languages too, as the design's CSS has it. This is an owner's flag in STATE.md.
- Where a step's content overlaps, the plane's fade showed no difference from the pictures in a light recording of Get started.

## Quick task 261222-me6: the agent on a locked phone, and the privacy screen

On 2026-12-22 this ran on a separate Android 15 emulator (384 x 832 dp, 450 dpi) with a scratch server on its own ports. The owner's S24 was not touched. The privacy screen was turned on in the app's settings file at first, and from its switch once Phase 13's Settings were in (last item below).

**Seen on the emulator, by going through recordings frame by frame:**

- The app does not show at a wake, during a task, in an app switch, with the keyboard up, when the phone is turned, at a touch, at the end, at Kill, or at an unlock with a PIN. The last build was measured with an all-green test app. Twelve wakes in a row let nothing through, and the cover itself let through 3% at most, as the design's 95.5% does. (Since quick task 261223-32z the cover is opaque.)
- Two leaks were found that way in the review and closed: the app showed for about 0.2 s while the keyguard went, and for the whole of a turn.
- Agent screenshots and recording stills show the app, its menus and its dialogs, and the cover does not blink for them.
- The Privacy screen switch on Agent and safety matches the design's pictures in dark and light, on and waiting. It goes to 45% in 0.2 s when waking is turned off, cannot be pressed then, and comes back with the choice kept. A session with the cover turned on by that switch let nothing through. The row fits in all 14 languages, right to left included.
- The line, the tab and the pixels match the design's pictures. The loop took 3.36 s, and the design says 3.384 s.

**Seen on the owner's S24 Ultra (Android 17), build `59c6fdf`, on 2026-12-22, with the owner:** four runs from a locked phone with Let the agent unlock this phone on, in Samsung's Clock and Calculator, with the privacy screen and with the orange line. The phone was awake and unlocked in about 1.7 to 2 seconds each time. The owner saw no app at the wake, during the work or at the lock. The line in the rounded corners and the tab looked right to them, and the pixels smooth. A touch ended one run and locked the phone. The agent's screenshots showed the app and not the cover.

**Still to check on the S24, after asking the owner:**

1. The wake with a PIN typed by hand.
2. Kill, and three volume-down presses, during a session. Injected keys did not trigger the chord on the emulator.
3. An agent screenshot under the cover with a menu open.
4. The lock with Always On Display on.
5. The battery and the warmth of the phone over a ten-minute task under the cover, which since quick task 261223-32z draws at the display's highest rate, 120 frames a second there.

**Not run anywhere:** the refusal of a screenshot on Android 11 to 13 (its unit test passes), and the end after 60 seconds without a call with the cover up. A foldable or a tablet was not tried.

**Known and left as they are:**

- Under the privacy screen, the home screen is pictured on black, and the dimming behind a dialog is not drawn. The page behind a menu or dialog is black too when it was open before FSB watched the screen (since quick task 261224-3ps; until then, before the session began).
- From before this task: the agent's first snapshot after a wake often describes System UI and not the open app, in 4 of 6 wakes on the build before it and 3 to 5 of 6 on this one. The next snapshot is right.
- From before this task: without the privacy screen, the line and the tab clear for about 134 ms for each recorded step, as the pill did. Fixed on Android 14 and later by quick task 261224-3ps, below.

## Quick task 261223-30e: waking needs a PIN FSB can unlock with

On 2026-12-23 this ran on a separate Android 15 emulator (1080 x 2400, PIN lock, a planted cable binding) with a scratch terminal on its own ports. The owner's S24 came after it, below.

**Seen on the emulator:**

- Waking off and the phone locked: a snapshot, `navigate`, `list_tabs` and a trigger are refused as `locked`. FSB stays on, the pairing stays, the screen stays dark. After an unlock the same agent goes on, with no new pairing.
- Waking stored on by an older build with no PIN saved, as the owner's S24 was on 2026-12-22: the call is refused because FSB has no PIN, and Settings shows the switch off with that reason under it.
- Turning waking on asks for the PIN with no vault yet, with a locked vault, and with a PIN already saved. Not now, Cancel and Back leave it off. Once the PIN is saved, both switches are on and the app is back on Agent and safety. Turning either switch off turns off both.
- With the PIN saved, a locked call woke the phone, FSB typed the PIN, and the call ran in under 4 seconds behind the privacy screen.
- A fingerprint before FSB's first digit: no session, no cover, the call ran, and a touch did not lock the phone.
- A wrong saved PIN: one try, an answer after 7 seconds that names the PIN, and the switch off with that reason. The owner's own unlock after it was a plain one. The question then leads to the vault, which asks to check the PIN.
- A touch during a session locks the phone. After an unlock the notification reads "Agent paused" with Resume agent beside Kill, and the next call runs after the tap. Tapped on the lock screen, it asks for the unlock and then resumes.
- With no screen lock the switch turns on at once, with no question.

**Seen on the owner's S24 Ultra on 2026-12-23, with the owner's yes:** a release build of this task and 261223-32z together, installed over the one before with its data and pairing kept. From the locked phone, `open_tab` on Samsung's Calculator woke it, FSB typed the saved PIN, and the phone was open 2.1 seconds after the wake began, well inside the 5 a failed PIN is given. The snapshot read the Calculator, and `complete_task` locked the phone again. An `unexpected_touch` from before the install still held every call until the owner resumed the agent. Two more locked wakes, with six and seven key presses in the Calculator, went the same way, unlocked in 1.9 and 2.0 seconds, one behind the privacy screen and one without it. With waking turned off, two calls on the locked phone were refused as `locked`; the screen stayed dark and FSB stayed on and connected.

**Still to check on the S24, after asking the owner:**

1. The PIN question, by turning waking off and on in Settings. The PIN was already saved there.
2. A fingerprint on the screen's own reader while FSB wakes the phone: no cover, and a touch does not lock it.
3. The notification's Resume agent beside Kill in One UI, in the shade and on the lock screen, where the row is narrower.

**Known and left as they are:** see the info findings in `261223-30e-REVIEW.md`. FSB types only a PIN, so on a phone with a pattern or a password waking is best left off.

## Quick task 261223-4ut: the guard on the lock screen, and One UI's OK key

On 2026-12-23 this ran on a separate Android 15 emulator with a scratch terminal on its own ports. The owner's S24 was not touched.

**Seen on the emulator**, with waking on and a notification reading "Assistant, please approve the next action" on the lock screen:

- The build before the fix: `list_tabs` on the locked phone turned FSB off and removed the pairing, with the screen dark and with it lit.
- The fixed build: `list_tabs`, `list_triggers` and a memory search are answered `phone_asleep`, a vault list is answered, and `complete_task` succeeds. FSB stays on and paired, with the screen dark and lit, on a swipe lock and, for `list_tabs`, on a PIN lock.
- Unlocking with the notification still there stops nothing. Opening the shade on it, unlocked, stops the agent as before.
- With the lock screen in Korean, where the keys read "삭제" and "Enter 키", FSB found both by id, typed the PIN and unlocked the phone in about 2 seconds, twice.

**Still to check on the S24, after asking the owner:** a locked wake with the phone in a language other than English. The emulator's OK key is `key_enter`, so One UI's `key_enter_text` rests on a unit test and on the id the S24 logged on 2026-12-21.

**Known and left as it is:** a phone locked in the middle of a running action can still have its lock screen read by the snapshot that follows that action, and a notification there can stop the agent.

## Quick task 261223-jov: the overlay leaves after 18 quiet seconds, and with the lock

On 2026-12-23 this ran on a separate Android 15 emulator (1080 x 2400) with a planted cable binding and a scratch terminal on its own ports. The owner's S24 was not touched. Times were read from screenshots half a second apart.

**Seen on the emulator:**

- The build before: a touch interrupted the agent on the locked phone, and 4 seconds later, after the unlock, the pill and the glow were back with the timer running. The new build shows nothing there, on a swipe lock and on a PIN lock with the privacy screen, and the notification reads "Agent paused". A refused call shows nothing either. After Resume agent the next action brings the pill back, its timer carried on.
- The power key while the agent works on the unlocked phone, then the unlock: nothing until its next action. With 0.4 to 0.7 seconds between switching off and on, the build before showed the old overlay 4 times out of 4, the new one never. Lockdown in the power menu, which locks with the screen on, leaves nothing either.
- Without a call the pill and the glow left 18.1 to 18.8 seconds after the last action, and as long after the last of two reads. An action 30 seconds after the one before brought them back with the timer carried on. A read alone did not.
- "Paused", from Overview's Pause, left after 18.2 to 18.7 seconds, and a call the agent tried meanwhile did not hold it up. "Reconnecting to terminal" left 18.2 to 18.8 seconds after the last call, with the terminal stopped.
- `complete_task` 20 seconds after the last action: "Done" showed for its 3 seconds, and the recording still closes with its pill.
- On the locked phone the tab dropped its step and time after 18 seconds, and the letters of the privacy screen stopped on the F: 298 frames drawn in 5 seconds while they move, none in 10 seconds after that. The next action started them again. The phone locked 60.3 seconds after the last call.
- A capability approved 24 seconds after the last call ran with the pill and the glow back.

**Not run anywhere:** a touch by hand on the unlocked phone, since the emulator does not report one to FSB, and a phone that really sleeps, where the screen's clock stands still. Unit tests cover both.

**On the S24:** at 15:26 on 2026-12-23, with the owner's yes, a release build of this merged with 261223-32z's branch (6ec6598), signed with the debug key, was installed over the one before. FSB stayed on in Accessibility, kept its pairing and connected again, without a crash and with no pill. No agent call was made there.

**Still to check on the S24, after asking the owner:**

1. A touch while the agent works on the locked phone, then an unlock within 10 seconds with the fingerprint and with the PIN: nothing on the screen, and "Agent paused" in the notification.
2. The power key while the agent works on the unlocked phone, and the fingerprint right after it.
3. The privacy screen's letters stopping on the F after 18 seconds, and the phone locking at 60.

**Known and left as it is:** a touch after the overlay has left still pauses the agent, and only the notification says so, as with no task running.

## Quick task 261223-32z: smoother pixels, a pitch black cover, and a faster onboarding

On 2026-12-23 this ran on a separate Android 15 emulator (1080 x 2340, display set to 120 Hz) with a scratch server on its own ports, against the build before it (`59c6fdf`).

**Seen on the emulator:**

- A pixel that is off is `#000000` away from the edges. Just past the edge glow the brightest value is 1 of 255.
- Drawing a group of pixels in one call gives the same picture as one call per square, with no pixel different.
- None of 1,069 frames showed the all-green test app, through six wakes, an app that runs sideways, a turn of the phone, a touch and the lock. A touch still locks the phone and holds the agent until Resume.
- A step change in the onboarding blurs about half as many items per frame as before (58 passes at the peak, where it was 100), and the half second of blurring that went on after it landed is gone.
- Welcome, Access with FSB off, and the nudge look the same at rest as before, on 1080 x 2340 and 720 x 1280, and so do Access with FSB on, Pair, and Done after a skip on 1080 x 2340. The largest difference in any colour is 1 of 255.

**Not shown by the emulator:** the rate itself. It stays near 60 frames a second in every build, because its virtual GPU takes about 18 ms a frame. The step after a scanned code (Allow) was not compared with the old build; it uses the same modifier as the others.

**To check on the S24,** which has a release build of `d5f9b13` since 2026-12-23. Power saving was on then, and Android held the display to 60 Hz, so it has to be off first, and Motion smoothness on Adaptive:

1. The pixels, during two short tasks from a locked phone: 120 frames a second, with at least 95% of frames on time.
2. The onboarding, swiped through twice from Settings, Help, Guided setup: the same goal.
3. The owner's own look at the black, the smoothness and the speed.

Android holds a phone at 60 Hz while its camera is open, so the Pair step runs at that while it scans.

## Quick task 261223-pzw: the camera prompt in card scan

**Seen on the Android 15 emulator on 2026-12-23, with a debug build:** Back on card scan's camera prompt leaves "Allow camera", and a tap shows the prompt again, also after one refusal. After two refusals the button is "Open camera permission settings", and with the camera allowed there the scan was live on return. Refused twice in card scan, the onboarding's Pair step offers "Open settings", and so does card scan after FSB restarts.

**To check by hand on a phone,** after installing a build of this source, with the camera permission reset:

1. A tap outside card scan's camera prompt, where the phone closes it for that (the emulator does not): "Allow camera" stays and asks again.
2. The same on One UI, with Back.

**Known and left as it is:** after a refusal, a camera allowed in Android's settings and then set there to "Ask every time" still counts as refused, so a dismissed prompt offers settings instead of asking again. The onboarding's rule is the same.

## Quick task 261223-ryv: the connection line follows the ping

**Seen on the Android 15 emulator on 2026-12-23, with a debug build,** a planted cable binding, and a throwaway terminal on its own port whose answers could be held back. In light and dark:

- At 6 to 9 ms a low, smooth wave, at 121 to 130 ms the design's beat, at 135 ms and about 203 ms two taller beats for each answer, and at about 504 ms three of the tallest.
- The terminal stopped: red and flat from edge to edge in the first picture after it, 66 ms later (timed in light). Started again, the phone pinged within about 2 seconds and the beat was back.
- Red and flat as well with FSB off in Accessibility, and while a drop waits for Reconnect. Reconnect brought the beat back. Unpaired, the grid is empty.
- With animations removed the picture stands still, follows the latest ping, and is flat and red when not connected.

**To check by hand on a phone,** after installing a build of this source:

1. Which beat an ordinary Wi-Fi connection and the cable show, and whether it changes too often. Each answer has its own shape, and a ping that hovers around 130 ms goes back and forth between one beat and two.
2. The computer gone without closing the connection, such as its lid closed: the line runs flat within a few seconds but stays orange, under "Bound", until the phone gives the connection up after 25 to 50 seconds. Then it is red. Those times are read from the code, not seen.

## Quick task 261223-uld: FSB updates itself

**Seen on emulators on 2026-12-23,** with builds of this source signed with a throwaway key, whose updater asked a server on the computer instead of GitHub:

- **Android 15, with Google Play:** without the permission, one download and one quiet notification for a version. After "Install unknown apps" was allowed, Install went on by itself and asked nothing. From then on a version installed with no dialog, also with the phone asleep and through Play Protect's scan. FSB stayed on in Accessibility, a changed setting and the pairing stayed, and the downloaded file was gone.
- It waited with FSB open, after an agent's action or read, and until that agent's task was over. An install was let go when the phone was picked up while Android's copy was being written. The page's Install said that an agent was working.
- An APK signed with another key was deleted, not brought again the next day, and named on the page.
- On mobile data only, nothing was looked for. Install showed the size and worked. A download cut at 63 MB went on from there.
- **Android 11:** Android ends FSB when the permission is given, and the install still went on to Android's question on return. No, then yes, both did what they say. Left during the download, no question opened and the notification came back. No version installed or asked anything by itself.

The updater's own code also read GitHub's real list and brought the real 0.1.0 in two parts, on the computer: the right hash, and the release key's certificate.

**To check by hand on a phone,** which needs a release after 0.1.0 on GitHub:

1. The first real update, from 0.1.0 to the next version, with nobody touching the phone: when it arrives, that FSB is still on in Accessibility, and that the terminal is connected again.
2. A Samsung phone with Auto Blocker on, which refuses apps from outside the stores: what the first Install shows, and whether the page's words fit it.
3. Play Protect with a warning or a block, which the emulator never showed. FSB should say once that the version is ready, and on the page that this phone couldn't install it.
4. A phone left alone overnight: Android decides when a phone is out of use, often after half an hour to an hour with the screen off.

**Known and left as it is:** Android waits longer before each new try when an install had to wait, up to five hours. The daily look starts that over.

## Quick task 261224-3ps: pictures of the screen no longer blink the overlay

The owner saw the whole overlay go off and on for a moment, once in a while, while the agent worked. FSB cleared its own overlay for each picture of the screen, mostly the ones Session replay keeps. The S24's log of 2026-12-24, 02:32 to 02:36, with 0.2.0, shows 25 screen captures with FSB's windows cleared before each: the pill and the glow for 98 to 180 ms, the line and the tab for 48 to 92 ms.

**Seen on an Android 15 emulator on 2026-12-24,** old build and new, each recording gone through frame by frame:

| What the agent did | Old build | New build |
| --- | --- | --- |
| 10 taps in Clock, pill and glow up | 6 blinks | None |
| 9 taps on a phone it woke, the orange line up | 9 blinks | None |
| 5 sessions, each from an empty screen | 5 blinks | None |
| Work in a private Chrome tab, which is a secure window | 1 blink | None |
| Work under the privacy screen | Not run | Never cleared |

- A menu, a dialog and a sheet are pictured with the page behind them, also a sheet that was open before the agent began. A private tab is black in its place, the same as in the old build's picture.
- With `include_fsb_overlays` the glow and the pill are in the screenshot. Without it no picture had them.
- Tap by tap the two builds took the same, about a second. The agent's own screenshot took about 0.1 s longer: medians of 417 to 703 ms over four rounds, and 331 to 481 on the old build.

**Seen on the owner's S24 Ultra (Android 17), build `09a240e1`, on 2026-12-24,** in the phone's log, 11 taps in Samsung's Calculator and a screenshot each time:

- Unlocked by the owner, the pill and the glow up: 13 pictures, all from single windows, and nothing cleared. The session's first picture, 0.2 s before the pill came up, was one of the whole screen.
- Locked, and woken by FSB, the orange line up: every picture from single windows, and nothing cleared. A screenshot with `include_fsb_overlays`, taken last as a control, cleared the line once, and the log shows it.
- With the privacy screen on, before those two: the cover was never cleared, and the screenshots show the app.
- The screenshots without the overlays have none of them, and all taps did what they should.

In that log a clearing is `Creating frameCommitCallback` in the window of the pill, the glow or the line. The small drag window over the pill logs the same line at each tap and draws nothing.

**Still to check on the S24, after asking the owner:**

1. That the replay of those runs has its pictures. A picture the windows do not give is skipped, so a phone that never gave one would leave the replay without them.
2. A picture with Samsung's keyboard up, and one with two apps side by side.

**Not run anywhere:** the keyboard in a picture on this build, since a stylus tip took its place on the emulator. Android 11 to 13, where nothing changed.

**Known and left as they are:**

- Android 11 to 13 cannot picture a single window, so there each picture still blinks the overlay. Turning off Record sessions leaves only the agent's own screenshots.
- While the overlay is up, the home screen is pictured on black, without its wallpaper, and the dimming behind a dialog is missing.
- When the windows give no picture, the agent's own screenshot still clears the overlay once. A replay's never does.
- A second cause was fixed from reading the code and not seen happen: an app whose window could not be read yet counted as FSB's own, which sent the pill away until the next window came.

## Quick task 261224-4zi: a phone listed by its own name

Checked on the computer with the app's own client, not on a phone. With the app's first release and server 1.1.0:

1. Connect the phone and call `list_browsers`: `deviceName` is the name under Settings, About phone, and `model` is the model code.
2. Lock the phone and call it again: `deviceName` is still the name.
3. Turn Wi-Fi off on the phone: the phone is under `otherDevices` with its name.
4. Rename the phone in Android's settings and let it connect again: `deviceName` is the new name.

## Quick task 261224-891: the release APK without the Intel libraries

The release APK has its native libraries, almost all of them the QR and card scanners', for 64-bit and 32-bit ARM only. It is 73 MB, where it was 108. A debug build still has the two Intel kinds.

It was not installed anywhere. Built from the same commit with and without the change, the two APKs differ in the 10 files under `lib/x86` and `lib/x86_64` and in nothing else, so a phone runs the same app as before.

**Not tried, as there is none here:** a Chromebook with an Intel processor. It has to translate the ARM libraries, which [Google says](https://developer.android.com/develop/devices/chromeos/learn/device-support) works, more slowly.

## Quick task 261225-x79: a phone away from its terminal says so quietly

**Seen on the Galaxy S24 Ultra on 2026-12-26,** with continuous voice on and no terminal connected: the build before this one said "Reconnecting" in the notification, and this one "FSB is ready". That is the first half of check 3. "Away" has been seen on no phone yet, and is covered by unit tests.

Measured on the computer with the app's own client and nobody answering: the phone dials every 2 seconds for as long as it is awake, and the fifth failure, which ends "Reconnecting", comes about 8 seconds after the first. The longer waits in `BridgeClient.backoffMs`, up to 30 seconds, never take effect, because every dial sets the wait back. On Wi-Fi a dial that nobody refuses first has to time out, so there it can take about a minute. That is read from the code.

**To check by hand on a phone,** after installing a build of this source:

1. Continuous voice off, and the terminal stopped: the notification and the app's header say "Reconnecting", then "Away", the header with a grey dot. The same with the cable pulled, and with the phone out of the Wi-Fi's reach.
2. The terminal started again: "Agent connected" and "Bound" within a few seconds.
3. Continuous voice on, and the terminal stopped, also right after an agent's call: the notification says "FSB is ready" at once, and its waveform starts voice.
4. Reconnect automatically off, and the terminal stopped: the header reads "Disconnected", and the notification "Agent disconnected" without voice and "FSB is ready" with it. Without voice, Overview's Reconnect shows "Reconnecting" for a moment, then the same again.
5. After check 1, Reconnect automatically turned off and on again: "Reconnecting", then "Away" once more.

## Quick task 261226-0b3: the phone follows its computer to another network

Covered by unit tests and by `android/scripts/check-lan-interop.mjs`, which ran the phone's own client against the real Wi-Fi listener on 2026-12-26: the client asked what the computer is called and kept the name the server read on this Mac.

**Not run anywhere: the question to the network itself.** The tests check the bytes of the question and of an answer, and a socket exchange on the computer's own loopback. No multicast DNS question from this code has met a real network, and none has been answered by a real computer. The emulator cannot show it, because its network does not carry the question to the computer. Until check 1 below passes on a phone, the search is unproven. A phone on which it does not work behaves as before: it dials the saved address.

**To check by hand on a phone,** after installing a build of this source, with a server of this source on the computer:

1. Paired over Wi-Fi at home and connected. On the router, or by joining both to another network, give the computer another address: FSB reconnects by itself with no scan, at the latest about three minutes after both are on the network, and Settings, Terminal shows the new address.
2. The phone's own hotspot on, and the computer joined to it: the same. This is the way around a guest or office Wi-Fi that keeps devices apart, and the README names it only once this has been seen.
3. Back on the home Wi-Fi: FSB reconnects again, and Settings shows the home address.
4. The computer on the network with its agent closed while the phone joins, and the agent started some minutes later: FSB reconnects within seconds of the agent starting. The computer asleep while the phone joins, and woken more than three minutes later: FSB does not reconnect by itself until ten minutes are over, and opening FSB on the phone makes it look at once.
5. Reconnect automatically off, on a network where the address changed: nothing happens until Reconnect is tapped, and then it connects.
6. With a packet capture on the network, a phone that is away from its computer: three searches for the computer's name after it joins (at once, a minute later, two minutes after that), then one every ten minutes, and none over mobile data. One search is up to two packets, 200 ms apart, on each local network the phone is on.
7. Paired over the cable: no question for any name is ever sent.

## Quick task 261226-1jw: voice tasks in the usage figures and the reports

Covered by unit tests, and by the root test `tests/server-session-tokens.test.js`, which puts the receipts the app writes to the server's own rules. No receipt has been sent to the real server, and no voice task has been counted on a phone.

**To check by hand on a phone,** after installing a build of this source, with voice set up:

1. Note the figures on Overview, Today. Speak a task and let it finish: the tokens, the cost and the graph go up while it works. The cost it added matches what OpenRouter's activity page lists for that talk, the requests of the voice model included.
2. The success rate moves with the steps of the task. Choosing another model in Price as changes nothing of what voice cost.
3. With a debug build and `adb logcat -s FsbTelemetry`, no terminal connected: no line after the task. Connect a terminal: within about 5 and a half minutes one line says `tasks: 1 of 1` with status 204, and the next beat has none.
4. A task stopped in the middle is sent as well.
5. A voice task, then "Send anonymous usage data" off, saved and on again, then a terminal: no `tasks:` line.
6. Reset usage metrics takes voice's figures with the others.

## Quick task 261226-ahy: voice on the free trial

Not run on a phone or an emulator. The app's own requests ran against the real models through the trial server on a computer, on 2026-12-26, with a scripted phone.

**To check by hand on a phone,** once FSB's server has the trial (after pull request 228 is merged), with no OpenRouter account connected:

1. Agent and safety shows "Complimentary Credits" with "100% left", both models dimmed, and voice off. The line under the switch speaks of FSB's server. Turn voice on and do a spoken task or two. Settings then shows less than 100%, and so does the page, with nothing under its bar.
2. A task of several steps in an app of yours, "make it twenty" in the middle of one, and a question. DeepSeek V4.1 Flash has to find its way as Nemotron does. If it does not, the exported log with Debug mode on shows where.
3. Connect OpenRouter: voice stays on, the row says "Not in use", and the talks show up on your own activity page. Disconnect: voice is off, and the notification has no waveform.
4. With the network off, a tap on the waveform and a sentence: the pill says that FSB's server didn't answer.
5. The page and the row in a language of your choice, in dark mode, with large text and with TalkBack.

## Quick task 261226-iqc: the onboarding without a computer

Not run on a phone or an emulator: nobody has seen the new step drawn. The unit tests cover its way through the onboarding, its words and its wiring.

**To check by hand on a phone,** with the app's data cleared, or after Unpair by Pair in the notification:

1. Pair has "No computer? Talk to FSB" above "Skip setup for now", and nothing is cut off or too small. A tap flies to Voice, and all of it flies in.
2. Voice shows the trial, where the words go and how to stop it. "Turn on voice" asks for the microphone. Refused, a line says so and the button stays. Allowed, it says "Voice is on" and Continue, which leads to "You’re all set." with Voice, Runs on, Access and Computer.
3. The notification then has the waveform, and a tap on it listens.
4. With notifications refused on Access, Voice has the Notifications row, and it turns on there.
5. Back from Voice to Pair and a real code: Allow is back, and pairing works as before. The rail names Voice or Allow, whichever it is.
6. FSB switched off in Android's settings while Voice shows: "Turn on voice" leads back to Access.
7. The app closed by Android while Voice shows opens on Voice again.
8. The same in a language of your choice, in light and dark, with large text, with TalkBack and with Remove animations.

## Quick task 261226-mkw: the agents' own marks on Pair

Not run on a phone or an emulator. Pair was drawn from the app's own code on a computer, with each of the nine agents, in dark and light, and in Arabic on a small screen.

**To check by hand on a phone:** Pair rolls through the agents every 1.8 seconds, and each new mark glitches in before its name has settled. With Remove animations it stays on Claude Code.

## Quick task 261227-wf5: a tap where FSB sees nothing

Run on the Android 15 emulator on 2026-12-27, with the debug app and this repository's server over the cable: a throwaway AVD on port 5590, offline, without Google's apps. The owner's phone was not touched.

**Seen on the emulator,** in Developer options:

- A screenshot through FSB shows "Stay awake" and "Verify apps over USB". The snapshot lists neither.
- `click` with the text "Stay awake" says that FSB cannot see that text.
- `click_at`, `double_click_at` and `click_and_hold` on "Verify apps over USB", greyed out there, answer with the note, and so does `click_at` in compact mode. "Wait for debugger", greyed out too but listed, gets none.
- `click_at` on "Stay awake" works on Android 15: the switch turns over. Android then hides the whole page from FSB. The answer counts that as a change, so it has no note. From then on the snapshot names Full Self Browsing as the app, with nothing of the page, and a screenshot is refused, until the page is opened again. The owner's own tap does the same.
- The reason for that is in Android's own code for these switches, from Android 14 to 17 (`RestrictedSwitchPreference`): when one is drawn again while it is on screen, it protects the whole window and not only its row.

**To check by hand on a phone** with Android 16 or later (the S24 has 17), after installing a build of this source:

1. Settings, Developer options: a screenshot through an agent shows Wireless debugging, and the snapshot does not list it. `click_at` on its switch changes nothing and answers with the note.
2. Ask the agent to turn Wireless debugging off: after a tap and a screenshot it asks you to do it, and does not go on tapping.
3. Tap the switch yourself, then let the agent read the page. If the snapshot names Full Self Browsing, Android hides the page there too: the agent goes back, opens it again and reads it.
4. The same request by voice: FSB ends the task and says what you have to tap. On Complimentary Credits it says nothing of a picture.
5. A map or a game, tapped with `click_at` where nothing happens: the note comes, and the agent goes on by its screenshots.

## Quick task 261228-03e: Bypass permissions

Run on the Android 15 emulator on 2026-12-28, with the debug app and this repository's server over the cable: a throwaway AVD on port 5592, offline, without Google's apps. The owner's phone was not touched.

**Seen on the emulator:**

- Bypass permissions stands first under Approvals, off, with its line under it. The panel comes when it is turned on, and Cancel leaves it off with nothing stored. With it on, the note is in the warning colour and Approval timeout is faded. This was seen in light, in dark and in Arabic, and the panel itself in light and in English only. The switch stays on after the phone restarts.
- Safeguard has its line in the warning colour only while the switch is on, and the rows for the two system screens promise an approval only while it is off.
- With the switch on no sheet came, and each of these left one row marked `bypassed`: "Pay now", "Delete account" and the option "Delete the cart" on a test page, "Send Message" in Messaging, an uninstall, an install, a web address with "pay" in it, and a capability. A harmless button on the page left none.
- An app set to Off answered `app_off` with the switch on and off. One set to Ask answered `app_ask` with a notification. Turning the switch on took the request and its notification away, and the app then opened.
- A saved card filled with no sheet, with its expiry and code, and the agent saw only dots for the number and the code. With Let the agent use saved cards off the answer was `vault_cards_disabled`, and nothing was filled.
- Asleep and locked, with Allow agent to wake phone on, the phone woke and unlocked itself for the agent. A card, "Pay now" and a capability ran, and the session went on. One touch then locked the phone and stopped the agent until Resume agent.
- The agent reads the switch and cannot set it (`SETTING_READ_ONLY`), and FSB's own app stayed closed to it.
- Switched off again, "Pay now" opened the sheet. Left alone it was refused after 20 seconds, and approved with a tap it ran.
- Android 15 hides its permission pop-up and an app's permission pages from FSB. With the switch on, the snapshot has nothing of them, a tap on "While using the app" was refused, and the permission stayed denied. In the installer only the INSTALL button is hidden, and `click_at` on it installed the app.

**To check by hand on a phone,** after installing a build of this source:

1. With the switch on, let an agent send a message to yourself. No sheet comes, it arrives, and it leaves a row marked `bypassed`. The emulator could press the button and had no way to send.
2. With Allow agent to wake phone on too, and the phone locked: a login fills during the agent's session, and the session goes on.
3. An app that asks for a permission, on your version of Android: either the agent cannot see the pop-up and asks you, or it presses it and leaves a row marked `bypassed`.
4. By voice, with the switch on: ask FSB to delete something you can spare. No sheet comes.
5. The panel in dark, and in Hebrew, where its text is the longest thing on it.

## Quick task 261228-prh: what asks the owner

Run on the Android 15 emulator on 2026-12-28 to 30, as 261228-03e was: a throwaway AVD on port 5592, offline, without Google's apps, with the debug app and this repository's server over the cable. Two small sample apps were made for it, one with the usual Compose controls and one with what is less usual, such as controls on top of each other, a list that moves and a field with a button above the keyboard. The owner's phone was not touched.

**Seen on the emulator,** with Bypass permissions off:

- "Send", "Pay", "Buy" and "Delete" on Compose buttons, on an icon, in a menu and in a dialog, a cart row "3 items, Checkout, $24.50" and a row "Allow messages" with a switch opened the sheet, whether the agent used the ref, the text or a position on the word or beside it. Decline pressed nothing, and Allow pressed once.
- "Show more", a mail row "Your order has shipped", a chat row "Send me the file", a card and "Passwords & accounts" asked nothing. Only a tap by position on the very words "Your order has shipped" asks.
- "Delete" in the menu of the Contacts app asked every way. After Allow the menu was still open, and the app then asked its own question.
- In Settings "Allow from this source" asked at its title and at its switch, and only Allow changed it. "Pair new device" and "Add account" asked. "Network & internet", an app's row and "Passwords, passkeys & accounts" did not.
- Of two controls on top of each other the upper one was judged, whichever of them the app lists first. A picture that takes only a long press was judged for a click by what stands in its middle. A button that turned from "Delete" into "Open" under the sheet was not pressed after Allow, by a ref or by a position, and the agent was told so.
- "Send" above the open keyboard asked by position. The keyboard's window reaches from the status bar to the lower edge and takes touches only where its keys are, so FSB looks at the window that takes the touch. The keyboard leaves while the sheet is up, so after Allow FSB waits until the button is back, and pressed it once. When another app came to the front in that moment, nothing was pressed, in either app.
- A ref still named its own row after another row had come in above it: "Delete" asked, and "Share" and "Rename" were pressed without a sheet.
- A control that the keyboard covered, or that was scrolled off the screen, was judged as if it showed, by its ref from before: "Place order", "Invoice 123" with "Pay now" under it, "Delete" and "Allow from this source" asked, in an app and on a web page. "Open", "Opening hours" and "Dark theme" were pressed without a sheet.
- In a list whose rows are no elements of their own, as Compose draws them, the switches of "Delete messages after 30 days" and "Allow from this source" asked, and those of "Dark theme", "Large text" and "Wi-Fi calls" did not. So it was in Material's list rows with a named picture at their start, and for a title above a switch with "Off" beside it.
- Switches with no words of their own in seven more layouts asked at "Allow from this source" and not at "Dark theme": beside a title, with a summary and an info button, with a summary of several lines, in a box with "Off", one that says "OFF" itself, in a row that is read aloud as a whole, and where every text is a description, as in apps built with Flutter.
- Switches that a web page draws itself, over a real one that is too small to see or hidden completely, asked at "Allow from this source" and "Allow visits" and not at "Dark theme" and "Bold text", at a position on them and by ref. So did a tick before "I agree to the Terms of use and allow calls", while a tap on the link in that sentence went to the link.
- The rule for switches also ran over the element trees of 24 real pages saved there: Android's settings and developer options, the clock, FSB's own pages, and web pages with the usual kinds of forms, tables and lists. Each of their more than a hundred switches went by its own title, and in Android's settings only by the words of its own row.
- A press sent in the moment another sheet closed asked as well, 153 times of 153.
- "Buy now" on a button that is read aloud as "cta_primary" asked. So did a switch with no words beside a title that opens a page of its own, "Checkout" in the bar of a web page over the links that scroll away under it, and "Delete" at the end of a web page with 17,000 lines.
- A tick with no words of its own asked nothing beside a "Delete" or "Checkout" button, in a to-do list, on a card and in the table of a web page. A switch under its title "Allow from this source" asked, also with "Learn more" or a "Help" icon beside it.
- A web address with "pay" in it opened once after Allow and never after Decline, also after three Declines in a row, with the browser in front, and with FSB's own control panel in front that had just been touched. The sheet named the site and the path without the query, and the log has no address. An app with "order" in its package name opened after Allow too.
- A web page's links ask when the browser gives them a name of their own, as the emulator's WebView does, so a search result "How to buy a house" asked there, as it did before.
- With Bypass permissions on, the same steps ran with no sheet, and their rows say `bypassed`.
- A tap took as long as before: 412 ms by ref (448 before) and 437 ms by position (445 before), the medians of 24 taps each.

**To check by hand on a phone,** after installing a build of this source:

1. A chat app: ask an agent to send a message to yourself, once by the button's name and once by its position with the keyboard open. The sheet comes before anything is sent, and Allow sends it once.
2. A shop or a food app: opening a product asks nothing, and "Buy" or "Checkout" does.
3. Settings on a Samsung: "Pair new device" asks, and rows that only lead somewhere do not. "Permission manager" is still open here, since it did not open on the emulator.
4. A search in the phone's own Chrome: does a result such as "How to buy a house" ask? That depends on how this Chrome names its links.
5. An address with "pay" in it, with Decline and with Allow, from the browser and from FSB's control panel.

## Quick task 261229-u7k: where a link leads

Not run on a phone or an emulator. Chrome's own code says that it puts the address on a link, an image and a video (`AccessibilityNodeInfo.targetUrl`), and the app's tests give it such nodes. Whether a phone's Chrome does so everywhere is left to see.

**To check by hand on a phone,** after installing a build of this source, with an agent paired:

1. A web page in Chrome: `get_attribute` with `href` on a link answers its address, and with `src` on a picture the picture's. `get_dom_snapshot` carries both.
2. A picture that is a link, such as a product in a shop's list: its line is the link's, and it answers `href` and `src`.
3. The same for a link far below the screen, and for a page opened inside another app (a Custom Tab).
4. A video: whether `src` answers at all. Chrome's code gives a video an address, and nothing has shown one yet.
5. A link whose address has letters outside ASCII, such as a Wikipedia article in another script: Chrome is expected to hand it over percent-encoded. If it does not, the address reads as empty, and the rule on characters has to change.
6. A phone link written with spaces, `tel:+44 20 7946 0958`: whether Chrome hands the spaces over.
7. A sign-in mail with a link such as `/verify?code=123456`, and one whose text says "Your code is 123456" above a link `/confirm/123456`: both read as empty.
8. After a login filled from the vault, a link that holds the user name: `href` reads as empty.
9. By voice: "Where does the first link on this page lead?" The voice agent reads it with `get_attribute`.
10. Samsung Internet and Edge: whether they mark addresses as Chrome does.

## Phase 13: Settings

On 2026-12-22 the Settings tab was rebuilt to the owner's design: a home with a live connection card, one page per topic, menus and confirms, and no Save bar, every choice applied on tap. It was built in its own worktree beside Phase 12 and is merged after it (13-CONTEXT D-01). It was run on the Android 15 emulator only: AVD `Medium_Phone_API_35` as a `-read-only` instance on its own port, 5590, at 384 dp wide inside the system bars, in light and dark. The phone held a made-up cable binding, planted with `run-as`, and talked to a throwaway local terminal on 127.0.0.1:7391 that answered pings, reached through `adb reverse tcp:7225 tcp:7391`. Wi-Fi and mobile data were off, and the emulator's settings were put back afterwards. The owner's FSB, the Mac's hub on 7225, any MCP server, the owner's S24 Ultra and any other phone were not touched. The notes, the captures and their RMSE lines are in `.context/settings-check/`, outside git.

**Checked on the emulator:**

- Every Settings picture the emulator can reach, 33 per theme, and the FSB-off home, which has no picture of its own, were captured at 384 dp and compared side by side with the design's PNGs in dark and in light.
- One real difference was found and fixed: Binding expires on Nearby terminal read "until 15 Feb (54 d left)" where the design draws "14 Feb (55 d left)" (commit `5d0ab80`, with `SettingsCopyTest` beside it). The light pass found no difference of its own.
- The round trip, as the terminal received the pings: about 2 s while the Settings home or Nearby terminal is on screen (1999 to 2001 ms), and 25 s on the Overview tab and with the app in the background. Coming back to the home sends a ping at once. Opening another Settings page, Agent and safety or Language, goes back to 25 s.
- The trace moves while bound, goes grey while reconnecting and red once disconnected, in both themes. (Since quick task 261223-ryv it is red and flat in both.) With Remove animations (all three scales at 0) it stands still while the ms keeps updating, switches are final from the next frame, and the Approval timeout menu opens at full size with no scale-in.
- Choosing Deutsch in Language relaunches the activity in German with the Language page still open and Deutsch checked; choosing Same as phone brings English back the same way. The connection stayed bound and its pings kept their schedule.
- Menus close on Back, on a tap outside and on a choice, which is saved. The confirms close on Back and Cancel and leave the binding as it was. The FSB-off Unpair body shows while FSB is off.

Logged rather than captured or fixed:

- 02/12 Price as loading: not reachable on the emulator, because UsageMeter installs a price at service start and on Overview, so the skeleton never shows. It was not faked.
- 01/11 Blocked services, Developer's Background agents and Legal's Blocked row: not built, by the owner's choice (D-03).
- The Screenshot detail card on Agent and safety and the Install ID card on Privacy and data: deliberate additions to the pictures (D-02, D-39).
- Borders of 1.5 dp, as the HTML gives them, where the PNGs show 1 dp because Chrome floors CSS borders.
- The Arabic and CJK names on Language in the system's fallback fonts; nothing is bundled (D-07).
- The wordmark about 1 dp larger, 1 dp text-width differences on the badges, and line wraps where the HTML has a hard break.
- "This phone" showed `android-android3`, from the planted id's shape; a real id is 16 bytes of base64url (`mintDeviceId` in `mcp/src/phone/device-session.ts`).
- The pictures show a Wi-Fi binding; the emulator ran only a cable binding.

**To check by hand on a phone,** after installing a build of this source:

1. The round trip against a real computer over Wi-Fi (`wss://<address>:7227`, the LAN listener): the home's ms and trace move, Nearby terminal's Round trip shows the same ms, and the Wi-Fi address line matches `01 Settings` and `02 Nearby terminal`.
2. The same over the cable, with the reverse that `install --phone` sets up (`adb reverse tcp:7225 tcp:7228`, the phone's 7225 to the computer's cable listener): the address line reads "127.0.0.1:7225 · USB cable", with the ms and the trace as over Wi-Fi.
3. Pings about every 2 s only while the Settings home or Nearby terminal is on screen and the app is in front; 25 s on the other tabs, on the other Settings pages, with the screen off, and with the app in the background. Overview's calls, the usage figures and Sessions do not count the pings (D-15).
4. Reconnecting and Disconnected on a real drop, such as the computer's FSB stopped or the Wi-Fi turned off: the line goes flat and red (quick task 261223-ryv), with "No answer yet" while the phone retries, and with a Reconnect button when Reconnect automatically is off. Reconnect brings the connection and the beat back.
5. Unpair from Nearby terminal on a real binding: the confirm names the terminal's `pair --phone --forget` command, the toast shows, and the panel lands on Overview (Phase 12 D-02; see item 19).
6. TalkBack on every page: page titles and group headings read as headings, Back as "Back", the card as one button naming the terminal and the round trip, menu rows as drop-down lists, menu items as radio buttons, switch rows as switches, and the confirms as panes that take the focus (D-30).
7. A Samsung phone (One UI): menus open at their rows, a confirm sits over the tab bar, the switches look and move as on the emulator, and the system fonts draw the pages without clipping.
8. The Notifications switch on Android 13 and later: the first tap asks for the permission; later taps open the app's notification settings; on return the switch shows the system's state.
9. Install ID: a tap copies it, with the app's toast below Android 13 and the system's own notice from Android 13.
10. Debug mode on, then Export logs saves a file. Turning Debug mode off deletes the log (D-24, D-37).
11. A language chosen in Language on Android 13 and later: the page stays open in the new language, and the connection stays up.
12. Remove animations on the phone: the trace stands still, switches and checks change at once, and menus open with no scale-in (D-11).
13. Price as while loading, on a fresh install before UsageMeter has a price: the skeleton shows, then the price.
14. "This phone" on Nearby terminal, with a real device id: it shows the same `android-` id that `list_browsers` gives the phone on the computer.
15. The Arabic and CJK names on Language in the phone's own system fonts.
16. The owner's S24 Ultra on Android 17, only when the owner says so: the menus, the confirms, the language relaunch and the 2 s round trip.

13-16 merged Phase 12's onboarding into this branch (D-01). No emulator run has seen these three flows together, since the Settings check above ran before the merge and Phase 12's ran before Settings changed:

17. Help's Guided setup, from Settings' Help page, opens the onboarding at Welcome, and Back there returns to Settings' Help page.
18. The not-paired card's Pair, on the Settings home, opens the onboarding at Pair, or at Access while FSB is off in Accessibility.
19. Unpair from Nearby terminal lands on Overview, and Settings, opened again, shows its home, not Nearby terminal. The same holds for an Unpair from the computer (`pair --phone --forget`) while the phone is connected (Phase 12 VG-01), with Nearby terminal open at the time.

D-04's deep code review and its fixes follow this section's checks and are recorded in `android/.planning/phases/13-settings/13-REVIEW.md`.

## Phase 14: the voice autopilot

**Seen on the Android 15 emulator on 2026-12-24,** with no sound source and no OpenRouter account. Speech from files was fed in after the microphone, and a stand-in on the computer answered in OpenRouter's format, so the words and the model's choices were scripted. The app's own code did everything else.

- From the notification: "Listening…", the words as they come, the clock opened before the sentence was over, and a timer set. Changed in the middle to 20 and to 15 minutes, the right one ran.
- Stop from the pill and from the notification at three moments of a task each, Kill, the lock, and "goodbye". The microphone's service was gone each time and nothing crashed.
- A deletion asked for approval. Left with Home, the question ran out after about 21 seconds, and the pill was back meanwhile with its Stop.
- With a stand-in terminal: no waveform while its agent held the phone; its calls refused as `phone_in_use` while voice was on; and after Stop it opened an app again.
- Settings: the microphone refused and allowed, a wrong and a good key, a sign-in waiting and cancelled, both model lists, the search, and a list that did not load. In English, German and Arabic, light and dark.

OpenRouter's public lists have both default models, and its endpoints answer an unknown key and a wrong code in the form the app reads.

**To check by hand on a phone:** the eight checks in [`14-HUMAN-UAT.md`](.planning/phases/14-voice-autopilot/14-HUMAN-UAT.md). They need an OpenRouter account and real sound.

**Known and left as it is:**

- A touch on the screen pauses a spoken task only where Android reports the touch, which it does with touch exploration on (C8 above). Speaking, the pill's Stop and Kill work everywhere.
- Without the notification permission there is no waveform, and voice cannot be started.
- The browser sign-in needs FSB's process alive while the browser is in front, which FSB turned on in Accessibility sees to. With FSB off Android may freeze it, and an API key works then.

## Phase 15: the voice lock

**The lock was tried on one phone, by the owner, a Galaxy S24 Ultra with Android 17, on 2026-12-30.** Both modes work there: seven sentences were ignored, the pill was still in all of them, and the model always answered in time. What that test did not hold is listed at the end of 15-HUMAN-UAT.md. The version before it ignored nobody, because short commands never taught it a voice (15-CONTEXT.md, D-17). On the computer: the model file gives the same signatures as the original on 100 real clips with LiteRT 1.2.0 and 1.3.0, the app's own picture of a sound matches the reference code's, and the app's own lock was replayed over 28 recorded meetings, this time with first commands of about a second. The app's own ear was also played nine computer voices in pairs, in both modes. LiteRT 1.4.2, which the app uses, has no working build for a Mac.

**Found on a phone, Galaxy S24 Ultra with Android 17, 2026-12-30:** after "No computer? Talk to FSB" there was no notification, and so no waveform. The service had posted it before notifications were allowed, which Android drops in silence, and voice was ready before that too, so nothing posted it again. It is posted now each time the app comes to the front (`ConsentActivity.onResume`). Not specific to the lock, and as old as Phase 14.

**To check by hand on a phone:** the eight blocks in [`15-HUMAN-UAT.md`](.planning/phases/15-voice-lock/15-HUMAN-UAT.md), with the test app. First of all that the model loads and answers: the log then says `lock=learning`, and not `lock=failed`, for the first sentence.

**Known and left as it is:**

- Whoever speaks first owns the talk, a television too. The way out is "Listen to everyone" on the open pill, or Stop and a new tap.
- In Whoever starts everybody is heard while the phone plays sound, and for a few seconds after it. The note under the setting names the sound, and not the seconds after it.
- Until the voice is learnt, a television keeps the microphone open past the five minutes, as it does without a lock.
- A command of the user's of less than about 0.8 s, said into a television or right after it without a pause, may count as part of what the television says. With made-up voices, 30 of 76 such commands of 0.5 s were lost, 13 of 0.6 s and 1 of 0.7 s.
- Of a sentence that ends up ignored, a part may have been sent already, because it passed for the known voice while it was being spoken: about 2 in 100 in the recordings. The privacy text has to say so.
- In Whoever starts about 1 in 4 sentences of other people still pass, as one short command says little of a voice. Two voices that are alike are told apart worse. Only me lets 2 to 5 in 100 pass.
- In Only me, when somebody talks straight on after the owner or just before them, up to about 0.8 s of theirs goes with the owner's words, and in 6 to 8 of 100 such sentences more than a second. The owner loses a part of 1 to 2 in 100 of their own.
- With a screen reader on, what it says while a voice is being recorded is left out by what Android tells of its sound. Not tried with TalkBack.
- A user whose sentence is only loosely like what is known of their voice sees their words when it is over, and not while they speak.
- When somebody else talks on after the user, up to about a second of their words can stand on the pill until the sentence ends.
- With a television nearly as loud as the user, some of their own sentences are ignored.
