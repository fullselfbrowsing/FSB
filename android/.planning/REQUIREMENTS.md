# Requirements: FSB for Android

**Defined:** 2026-12-01
**Core Value:** A coding agent completes a real cross-app task on the user's own Android phone over the existing FSB MCP contract, with the accessibility tree as the snapshot and the agent's round trip as the slow part.

## User Stories

- As a coding-agent user, I want `install --phone` to pair my phone with a terminal QR so the agent can drive it over stdio without OAuth.
- As a coding-agent user, I want the phone to answer FSB's existing tool names so I do not learn a second protocol.
- As the phone's owner, I want on-device rails a hijacked model cannot approve, so a prompt injection cannot send, pay, or read an OTP.
- As the phone's owner, I want the phone to pair only with my own computer, over the USB cable or the same Wi-Fi, so nothing on the internet can drive it.

## Acceptance Criteria

- Nearby path: a fake or real device socket authenticates before any forward traffic, and the hub still refuses a non-loopback bind.
- Nearby path: password values never appear in a snapshot, a ref miss performs no gesture, and an open confirmation gate refuses `click_at`.
- No remote path: a pairing code or a saved binding that names an internet address is refused, and `run_task`, `stop_task` and `get_task_status` are refused on every phone.
- Distribution path: the signed APK exists, Play is a written decision and not a submission, and this repo has no remote against `fullselfbrowsing/FSB`. The one PR there, [226](https://github.com/fullselfbrowsing/FSB/pull/226), was made from an FSB checkout at the owner's request on 2026-12-21.
- A check that needs a Pixel, a Samsung, or a logged-in third-party app is logged when that thing is absent. It does not delete the requirement.

## Definition of Done

- Every v1 requirement below is implemented or, where it depends on a device or account this run cannot create, has a logged gap and the code path that would satisfy it.
- JVM or `node --test` checks cover grammar, ref hashing, the envelope, tool classification, and the safety rules without a device.
- Deep code review findings for each phase are fixed.
- Planning docs and code are committed in this repository. Nothing is pushed to `fullselfbrowsing/FSB`.

## v1 Requirements

This milestone is the whole architecture except the remote phone and the task runner on the phone, which the owner dropped on 2026-12-15 (see Out of Scope). There is no v2 backlog. "Hidden" is a v1 requirement: the tool is absent, not faked.

### Contract

- [x] **TS-ENVELOPE**: The phone speaks the existing {id, type, payload} envelope, including agent:register, mcp:execute-action, the snapshot and read types, mcp:result, and a 25-second mcp:ping. It is not a new MCP dialect.
  - Phase 10 note: on the one server the bridge answers agent:register for a phone itself and sends the phone no registration. The envelope and the other types are as stated. OS-SLOT is the current rule.
- [x] **TS-TOOL-SURFACE**: The --phone surface advertises FSB's tool names. Hidden tools are absent, not fake successes. Phase 4–6 tools stay unadvertised until those phases land.
  - Phase 10 note: the server has no --phone surface any more. One server advertises upstream's tool list to every session, and a browser-only tool called on a phone is refused with TOOL_NOT_ON_PHONE with nothing sent. The remote relay and its own list were removed on 2026-12-15. OS-NOFLAG and OS-REFUSE are the current rule.
- [x] **TS-QUEUE-OWNERSHIP**: The FIFO mutation queue, read-only bypass, ownership cap of 8, and mandatory visual_reason plus allowlisted client keep working. The phone mints window handles in the existing tab shape.
- [x] **TS-GRAMMAR**: get_page_snapshot emits FSB's markdown grammar: app-identity header, existing region order, one Keyboard line, eN refs, and the 12,000-character / 80-element defaults. Grammar changes only if the spike records a measured reason before the projector is committed.
- [x] **TS-DISPATCH-FIELDS**: get_page_snapshot returns {success, tool, snapshot, elementCount, url, tabId}. url is app://package/activity. tabId is a window handle.
- [x] **TS-REFS**: eN refs are a per-session locator hash. uniqueId wins when present. A miss returns refStale and performs no gesture. Bounds are not the primary hash.
- [x] **TS-VERIFY**: Action tools return hadEffect and a change_report from a pre/post tree diff. Settled means a bounded idle wait, starting at 500 ms max and 100 ms quiet, not a fixed sleep.
- [x] **TS-STUCK**: Identical snapshot hash three times stops the action. Force stop at five. No reflective retry.
- [x] **TS-PASSWORD-MASK**: Password nodes are masked in the first snapshot, in DOM JSON, in logs, and in anything the recorder writes. A filled value does not reappear.
  - 2026-12-21 note (quick 261221-5q5): text the agent types is remembered as a secret, and masked wherever it shows, only when it went into a password or one-time-code field. Before, every typed text was, so a search hid its own results. Vault values are remembered on their own path, as before.
- [x] **TS-DEFECTS**: selector:e5 resolves as a ref. get_dom_snapshot honors its advertised element cap. No persistent seen-set causes a later snapshot to omit elements.
- [x] **TS-SCREENSHOT**: Screenshot fallback fires only on zero interactive nodes, expected text absent from the tree, an unchanged tree after an action that should have changed the screen, or an explicit capture_screenshot. JPEG, about 720 px, on demand. A secure window is a typed error. No-go packages are not screenshotted.
  - 2026-12-16 note (quick 261216-pn4): there are no no-go packages. An app the owner set to Off or Ask is not screenshotted: the capture is refused, and beside another app its window is painted black. Out of the box no app is set to Off or Ask.
- [x] **TS-BRIDGE**: The hub accepts fsb-device:// identities, keeps the Chrome slot, maps deviceClients, stamps device from the server, and authenticates a device socket before any forward traffic. The loopback constructor still throws on a non-loopback bind.
  - Phase 10 note: an authenticated phone socket is a slot of kind android beside the browser slots, and the deviceClients map is gone. The server's device stamp, authentication before any forward traffic, and the throw on a non-loopback bind are unchanged. OS-SLOT is the current rule.
- [x] **TS-NEARBY**: install --phone performs adb install, adb reverse tcp:7225 tcp:7225, and QR pairing. A coding agent can complete launcher to messaging app to calendar over stdio when a device or emulator is available. If it is not, the gap is logged and the phase still exits.
- [x] **TS-QR**: A first pairing prints a single-use QR in the terminal and on any surface that already exists. The QR expires in 60 seconds. The binding lasts 60 days, or until revoke, wipe, or cache clear.
- [x] **TS-LAN**: A cable-free nearby phone enters through a separate authenticated listener that injects a socket. The hub itself stays loopback-only.
- [x] **TS-SERVICE**: The app is a Kotlin AccessibilityService, min SDK 30, with the flags the architecture names, never isAccessibilityTool. type_text tries ACTION_SET_TEXT, then the service InputConnection on API 33+. API 30–32 failure is a typed error, not a per-key tap.
- [x] **TS-RECORDER**: complete_task, partial_task, and fail_task close a session with the existing agent-scoped fields. Message bodies from messaging apps are not retained.
- [x] **TS-NOGO**: Banking, payments, authenticators, SMS, email, password managers, health, children's apps, Settings grant pages, the permission controller, and the package installer are refused at execution time.
  - 2026-12-16 note (quick 261216-pn4): replaced at the owner's request. Every app is Auto out of the box, and nothing is refused at execution time unless the owner sets the app to Off (`app_off`) or Ask (`app_ask`). Sensitive apps carry a badge only. The permission controller and the package installer are switchable rows, Auto by default. Every tap the agent makes in them raises the on-phone approval sheet, and a tap on one that is not in front, at a point or on an element, is refused (`system_screen_not_in_front`). Settings pages that grant a permission or add an account are still left out of the capability list.
  - 2026-12-21 note (quick 261221-5q5): authenticator apps are the owner's one exception. They are Off out of the box, whatever the default, until the owner sets the row by hand. They are known by package or by a launcher name that contains "authenticator". A stored mode always wins, and nothing was migrated.
- [x] **TS-SELF-DISABLE**: The service unbinds and refuses to act when Advanced Protection is on, the device is locked, a no-go package is foreground, pairing is lost, or the classifier hook flags the screen. API 36+ Advanced Protection fails closed.
  - 2026-12-16 note (quick 261216-pn4): no app in the foreground stops the agent any more. Advanced Protection, a locked device, lost pairing and the injection classifier still do.
  - 2026-12-24 note (quick 261224-2y0): of the classifier's answers only a clear attack stops the agent. A screen it is unsure about, or one too long to read whole, does not.
- [x] **TS-PAUSE**: A user touch cancels the in-flight gesture and does not auto-resume.
- [x] **TS-GATES**: Sends, purchases, deletions, account and security changes, installs, and permission grants require an on-phone prompt. While a gate is open, every action is refused, including click_at. There is no confirmed argument the model can set.
- [x] **TS-OTP**: The agent never reads or fills an OTP. The human types it. There is no SMS permission, notification listener, or clipboard tool.
- [x] **TS-INDICATOR**: A persistent foreground notification is visible whenever the service is on and bound. The overlay pill and viewport glow follow the Chrome extension's MCP visual session: they show while an agent works, with a distinct agent-acting state, and nothing is drawn between sessions. The overlay uses the PR #173 overlay palette. (Changed 2026-12-15 at the owner's request, quick task 261215-wu5: the pill used to show whenever the phone was bound.) The pill docks at the top or the bottom of the screen, centred, top by default, chosen in Settings or by dragging the pill during a run, and the overlay's motion copies the extension's 1:1. (Changed 2026-12-16 at the owner's request, quick task 261216-10h: the pill could not be dragged and used plain fades. The extension's six positions were tried the same day and dropped by the owner, because a phone has two.)
- [x] **TS-KILL**: A volume chord and a notification action each unbind the service and revoke the session token.
- [x] **TS-CONSENT**: The consent screen names what will run, the task, allowed packages, and duration.
  - 2026-12-15 note (quick 261215-v1r): the sentence that the remote phase names the remote agent on the same screen went with the remote phone. Every pairing names a nearby terminal.
  - Phase 12 note (12-10, 2026-12-22): the Review page is gone, and the onboarding's Allow step is the consent. It shows the computer's address, or "Computer" over the cable, with FSB over Wi-Fi or USB and this phone; that the agent reads the screen and taps in every app but authenticator apps, which Safeguard changes; that the pairing lasts 60 days or until it is unpaired, and stops at three presses of volume down or Kill in the notification; and the code's countdown. The old line "... or the default, to Off or Ask" went with the Review page (the owner's design, D-05). Checked on the Android 15 emulator against the design's pictures; a pairing with a real computer is in android/DEVICE-GAP.md, Phase 12.
- [x] **TS-DATAMARK**: Tree-derived strings in tool results are marked untrusted content, not bare prose.
- [x] **TS-NORETAIN**: The recorder's logs, the session journal, and anything that leaves the phone do not retain messaging-app message bodies. Stills of chat apps the agent drives stay in app-private storage under RD-PLAYBACK-GUARD and never leave the phone.
- [x] **TS-PING**: The phone sends mcp:ping every 25 seconds and reconnects with backoff from 2 seconds to 30 seconds. Reconnect does not replay the last gesture.
- [x] **TS-REPO**: All code stays in this repository. vendor/fsb has no .git, no upstream remote, and no publish workflow. A check fails if a plan would push or open a PR against fullselfbrowsing/FSB. The owner made one exception on 2026-12-21, [PR 226](https://github.com/fullselfbrowsing/FSB/pull/226), opened from an FSB checkout.
- [x] **TS-NOT-TOOL**: The manifest and service XML do not declare isAccessibilityTool. CI fails if that string appears.
- [x] **TS-VISIBILITY**: Launchable apps come from queryIntentActivities(MAIN/LAUNCHER) and queries. QUERY_ALL_PACKAGES is absent.
- [x] **TS-SDK-PIN**: The vendored server stays on @modelcontextprotocol/sdk 1.29.0. v2 packages are a relay front door only. No v1-to-v2 codemod.
  - Phase 10 note: superseded by OS-BASE (D-04). The vendored server is on @modelcontextprotocol/sdk 1.32.2, upstream 0.95.0's pin. The other two sentences still hold: v2 packages are the relay front door only, and no codemod was run.
  - 2026-12-15 note (quick 261215-v1r): the relay front door was removed with the relay, so no v2 package is used anywhere. No codemod was run.
### One server

Added 2026-12-11 with Phase 10. The owner chose to move the vendored server to upstream 0.95.0 and make the phone a third browser kind. Where these differ from an earlier requirement (TS-TOOL-SURFACE, TS-SDK-PIN, TOOL-H01 to TOOL-H10), the earlier one keeps its record and this section is the current rule.

- [x] **OS-BASE**: vendor/fsb/mcp is upstream fsb-mcp-server 0.95.0 at commit 1a9abc52db57d1365b9d6318aa908f20d24afc82, recorded in vendor/fsb/UPSTREAM.md, plus the phone work. Pins follow upstream: @modelcontextprotocol/sdk 1.32.2, ws 8.23.0, zod 3.25.76. Stock browser behaviour is unchanged.
  - Phase 10 note (10-07): ticked. Plan 10-06 left the third sentence, "Stock browser behaviour is unchanged", open, because this build's readBridgeAuthState kept the first bridge session a process read, where upstream's returns what the file holds. Plan 10-07 removed that: phone state is in ~/.fsb/phone-auth.json, and bridge-auth.ts and native-host/bootstrap.ts are upstream's bytes again. Evidence: cmp -s exits 0 against the 0.95.0 snapshot for bridge-auth.ts, native-host/bootstrap.ts, tools/manual.ts, tools/read-only.ts, and tools/annotations.ts; hub-stock.test.ts is unchanged since 8e41ee0 and its six tests pass; in shared-file.test.ts "with no browser pairing file, pairing a phone creates none", "with a browser pairing file in place, pairing a phone leaves it byte for byte as it was", "a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file", "a serve start on a browser pairing file that holds phone keys keeps the session and the bindings", and "in index.ts the migration is called before the command dispatch and before anything reads the browser pairing file" pass; the whole vendored suite ended at 321 tests, 321 pass, 0 fail, 0 cancelled, 0 skipped. The migration runs at the start of every command, before the command reads bridge-auth.json. What a browser-only user sees that upstream does not have are additions by design: pair_phone and the phone prompt in the lists, optional ref arguments on the two vault tools, one sentence in the list_browsers description, in stdio mode a one-second stat poll of phone-auth.json unless --no-lan is given, at the start of every command one read of bridge-auth.json to look for phone keys, which writes nothing when there are none, and one rewrite of that file to its five keys with unchanged values when it holds phone keys from an earlier build of this repository. Not run: a real stock FSB server, a browser, or a browser extension. The first two sentences hold as the 10-06 note recorded: the tree, its record in vendor/fsb/UPSTREAM.md, and the pins are as stated.
  - Quick task 261215-udk note (2026-12-15): at the owner's request, vendor/fsb/mcp moved to fsb-mcp-server 1.0.0 at 83b9b3bae898441ee134af7b9fc4cafd6fc0e512. That is the head of upstream PR 212, which was open, with base 1a9abc52. vendor/fsb/UPSTREAM.md records it. Pins are unchanged: SDK 1.32.2, ws 8.23.0, zod 3.25.76. Every vendored upstream file without phone edits is byte-equal to that head. The 17 with phone edits differ from it by as many lines as they did from 0.95.0. The commit named in the requirement is no longer the pin. Vendor again from main when PR 212 merges.
  - Quick task 261221-3ya note (2026-12-21): vendor/fsb/mcp moved to PR 212's newer head, fd37a397b57615ab6aac1486dd9a4a82f101f8b9, still fsb-mcp-server 1.0.0 and still open. Pins are unchanged. Every vendored upstream file without phone edits is byte-equal to that head. 18 files carry phone edits: the earlier 17, and browser-wake.ts, which is new upstream.
- [x] **OS-NOFLAG**: The running server takes no phone flag. install --phone and pair --phone stay. stdio --phone is accepted and ignored with one stderr line.
- [x] **OS-SLOT**: An authenticated phone socket is a slot of kind android with key android-<first 8 characters of the device id>. browser: "android" or that key routes a session to it and later calls in the session stay there. A phone is never the default target. With only a phone attached, an unnamed call fails and names the phone's browser value.
- [x] **OS-LIST**: list_browsers lists a connected phone with its browser key, kind android, device name, app version, foreground app, window count, link type, binding expiry, and a short usage note. A paired phone that is not connected appears in otherDevices with a reason.
- [x] **OS-REFUSE**: A browser-only tool called on a phone (hover, execute_js, upload_file, drop_file, set_attribute, fill_sheet, read_sheet, search, go_forward, refresh) is refused with TOOL_NOT_ON_PHONE and a hint, and nothing is sent to the phone. The extra back tool is gone; go_back does the same thing.
- [x] **OS-ADAPT**: The vault, trigger, memory, recording, and capability tools accept upstream's argument names when the call goes to a phone. The conversion lives in the phone adapter. ai/tool-definitions.cjs is not edited.
- [x] **OS-PAIR**: pair_phone returns the pairing QR as a PNG image block, a JSON text block with expiresAt, mode, address, and the path of the saved PNG, and a text QR. The code works once and lasts 60 seconds. One chat-issued code is live at a time. The PNG is saved under ~/.fsb/pairing with mode 0600 and removed on use or expiry. The long-lived secret never appears in a tool result.
- [x] **OS-LAN-START**: The server opens the Wi-Fi listener with no flag when a phone binding exists at startup or when a Wi-Fi code is issued. --no-lan turns it off. A machine with no phone opens nothing.
- [x] **OS-RELAY**: A second server process lists and reaches the phone through the hub. A phone attached to this process is still reachable when a stock FSB server owns port 7225.
  - Phase 10 note (10-07): ticked. Plan 10-06 left the second sentence open, because this build wrote a phone's keys into ~/.fsb/bridge-auth.json, which a stock server accepts only with exactly its five keys. Plan 10-07 keeps phone state in ~/.fsb/phone-auth.json and leaves that file as a stock server writes it. Evidence for the first sentence: phone-list-browsers.test.ts "a second server on this computer lists the phone through the hub and reaches it". Evidence for the second: both tests in phone-held-tools.test.ts and phone-relay.test.ts "a relay with a phone of its own lists it beside the hub's browser and sends to each on its own socket", in which a server of this build that does not own the hub port lists and reaches its phone, behind this build's hub and behind a stand-in hub; shared-file.test.ts "with no browser pairing file, pairing a phone creates none" and "with a browser pairing file in place, pairing a phone leaves it byte for byte as it was", so the file a stock server validates keeps its exact shape and bytes; and shared-file.test.ts "a held phone outlives the writes a stock server makes to the browser pairing file", in which upstream's own byte-equal functions rotate, reset, and bind the session while a phone is held. All of them pass, in a vendored suite of 321 tests with 0 fail, 0 cancelled, 0 skipped. A stock hub is represented by a stand-in hub and by upstream's own state functions. The tick covers a phone on this process's Wi-Fi listener, and since the code review a phone on the cable as well: decision D-51 (review finding CR-02) moved the cable link off the hub port, so `adb reverse tcp:7225 tcp:7228` ends at this build's cable listener on 127.0.0.1:7228 and a cable phone attaches to the process that holds it whatever owns port 7225. Evidence: cable-listener.test.ts "a phone pairs through it with a cable code and is listed with link usb, and its secret then signs in through it", "a phone that came in through it stays when the hub's sockets close, and is listed again once the process is the hub", and "a relay that holds a phone on it keeps the phone through its promotion to hub, and a process that joins is told of it". After the review fixes the vendored suite is 431 tests with 0 fail. No real stock FSB server was run. The step to run by hand, with a real stock server owning port 7225 under the same home directory and its browser extension paired, is in android/DEVICE-GAP.md.
  - 2026-12-16 note (quick 261216-0kd): behind a hub of this build, a phone attaches to the hub, so every server process on the computer lists and reaches it. Before this, every process opened the Wi-Fi and cable listeners, and a phone on a relay's listener was in that relay's roster only. The owner saw this on 2026-12-16: the phone was on another Conductor chat's relay and `not_connected` everywhere else. The hub now names the listeners it serves, as `phone-wifi` and `phone-cable` in the capabilities of relay:welcome and relay:state. A relay of such a hub opens neither listener. A phone it holds gets no new call, and once its calls in flight end it is closed with 1012; the app redials the hub. Behind a stock hub, which sends neither name, the second sentence holds as before: the relay keeps its own phone. Evidence: phone-hub-listener.test.ts, 8 tests, in a vendored suite of 445 with 0 fail.
- [x] **OS-DIFF**: runtime.ts, tools/manual.ts, and tools/read-only.ts differ from upstream 0.95.0 by a few lines at most.
  - Phase 10 note (10-06): tools/manual.ts and tools/read-only.ts are byte-equal to the upstream snapshot. runtime.ts has four added lines and no changed line.
- [x] **OS-PHONE**: The phone answers mcp:get-diagnostics with model, app version, foreground package and label, and window count. press_key accepts recents. The pairing screen names fsb-mcp-server pair --phone and asking the agent to pair.
  - Phase 10 note (10-06): the code is in the app and is shown by unit tests on the JVM: the answer's six keys and its wire shape, the recents key through the executor, and the pairing copy. The service function that fills the answer and the platform call for recents are shown by checks on the source text only, because they need a running accessibility service. Nothing was run on a phone. The device check is logged in android/DEVICE-GAP.md.
  - Phase 12 note (12-10, 2026-12-22): the onboarding's Pair step asks the agent to pair ("Pair my phone's FSB", with the agent names rolling) and no longer names `fsb-mcp-server pair --phone`. The command stays in the README and the server. The mcp:get-diagnostics answer and the recents key are unchanged.
### Required product surfaces

- [x] **RD-SPIKE**: A throwaway mirror page produces a measurement table of tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap. android/ and vendor/fsb/ do not import it.
- [x] **RD-DESIGN**: Every user-visible surface uses the PR #173 tokens. Product accent is #ff6b35. Overlay accent is #ff8c00. They are not swapped. There is no polish phase and no Material You skin.
- [x] **RD-REMOTE**: There is no remote phone. A phone pairs over the USB cable or the same Wi-Fi only. A pairing code or a saved binding that names any other address, the relay's included, is refused, and a saved one is deleted before anything dials it.
  - 2026-12-15 note (quick 261215-v1r): rewritten. It said the same cross-app task could run through the existing Fly app fsb-server. The owner dropped the remote phone, and the relay code was removed.
- [x] **RD-LONGACTION**: There is no long-action pattern on a phone. run_task, stop_task, and get_task_status are refused on every phone, never faked: the server answers TOOL_NOT_ON_PHONE and sends nothing, and the phone answers TOOL_ABSENT.
  - 2026-12-15 note (quick 261215-v1r): rewritten. It said the three were the long-action pattern on the relay. There is no autopilot on the phone.
- [x] **RD-FGS**: The outbound socket lives in the accessibility-service process. Foreground type is connectedDevice, or specialUse with the subtype property if a device rejects it. Never dataSync.
- [x] **RD-VAULT**: list_credentials, fill_credential, list_payment_methods, and use_payment_method use Android Keystore and biometric unlock. The model sees ids and masked metadata only. Raw secrets never cross the socket.
  - 2026-12-16 note (quick 261216-pn6): fills ask for no biometric. The vault key is wrapped by the Keystore key fsb.phone.vault.key, which requires an unlocked device and no user authentication, and a secure screen lock is checked before every use. The 6-digit PIN or the fingerprint guards the Vault tab. A vault saved before this is updated once, in the Vault tab, behind one fingerprint; until then fills answer vault_update_pending. With no screen lock, fills answer vault_needs_screen_lock.
- [x] **RD-TRIGGERS**: trigger, stop_trigger, get_trigger_status, and list_triggers run live-observe on the accessibility stream. refresh-poll is not implemented.
- [x] **RD-MEMORY**: search_memory, get_memory_stats, and get_site_guide are keyed by package. The store is 500 entries, 8 MB, keyword plus recency. Guides exist for a dozen apps chosen in planning.
- [x] **RD-CATALOG**: search_capabilities and invoke_capability use the existing descriptor shape, backed by intents, deep links, app shortcuts, and RemoteInput. EXECUTE_APP_FUNCTIONS is not requested.
- [x] **RD-REPLAY**: Session read tools exist, and a recorded session can be watched look-only on the phone (RD-PLAYBACK). Nothing re-executes a recorded action. Messaging text is not stored in the journal or the logs.
- [x] **RD-CLASSIFIER**: An injection classifier can flag a fixture screen, unbind the service, and explain. Unsure means self-disable. The model does not decide that a screen is safe.
  - 2026-12-24 note (quick 261224-2y0): replaced at the owner's request. Unsure means the screen is kept from the agent (`screen_unsure`), which stays on and paired and may leave it. A clear attack still unbinds the service. The model still does not decide that a screen is safe: nothing reaches it unchecked, and an element left out of a long page is neither checked nor shown.
- [x] **RD-DATAMARK**: Logs, replay, and capability echoes use the same untrusted-content marking as live tree tools.
- [x] **RD-RELEASE**: A signed release APK is produced for GitHub Releases. If a verified-developer account cannot be created in this run, that gap is logged and the signed APK still exists.
- [x] **RD-ADB-DEFAULT**: install --phone is the documented default install path, including the Restricted Settings tap and the reboot limitation. Docs do not claim ADB skips Restricted Settings.
- [x] **RD-LIMITED**: The limited-distribution tester path is documented from the official FAQ read at planning time. The device cap is not hardcoded as 20.
- [x] **RD-PILOT-NOTE**: Docs name the Play Protect pilot markets and the separate developer-verification countries, and state that ADB installs are not subject to developer verification.
- [x] **RD-PLAY-DECISION**: A decision record says the autonomous agent stays off Play and the scripted SKU is not started. No scripted-SKU code exists.
- [x] **RD-PLAYBACK**: The Sessions tab plays a recorded session look-only: a still at every agent action, with FSB's overlay, its status pill included, drawn again by the player. Playback cannot tap, type, or send. The same playback time shows the same frame after a seek or a speed change.
- [x] **RD-PLAYBACK-NOPROMPT**: Recording a session shows no permission prompt. Stills come from the accessibility screenshot capability the service already declares. MediaProjection is not used and the forbidden scan fails on any reference to it.
- [ ] **RD-PLAYBACK-FPS**: The overlay animation in playback renders at 30 fps or better: the 90th-percentile frame time is under 33 ms. If no device or emulator is available the gap is logged and the figure is reported as unmeasured.
- [x] **RD-PLAYBACK-GUARD**: A still is replaced by a named slate whenever a screenshot would be refused for privacy. Recordings stay in app-private storage and only metadata crosses the bridge. Recording never causes a refused agent capture_screenshot.
- [x] **RD-PLAYBACK-CAPS**: A recording stops taking stills at 16 MiB or 200 actions. All recordings together stay under 256 MiB, 30 sessions, and 30 days, oldest evicted first. A row can be deleted from the Sessions tab.
### Direct tools

- [x] **TOOL-D01**: click uses ACTION_CLICK, then a tap at the bounds centre if that action fails.
- [x] **TOOL-D02**: double_click sends two taps.
- [x] **TOOL-D03**: double_click_at sends two taps at coordinates.
- [x] **TOOL-D04**: click_and_hold uses ACTION_LONG_CLICK, with a gesture fallback.
- [x] **TOOL-D05**: click_at taps at coordinates.
- [x] **TOOL-D06**: drag sends a dispatchGesture stroke within the platform stroke and duration caps.
- [x] **TOOL-D07**: scroll_at sends a dispatchGesture stroke at coordinates.
- [x] **TOOL-D08**: type_text uses ACTION_SET_TEXT, then the service InputConnection or the agent IME when that is refused.
- [x] **TOOL-D09**: clear_input empties the field through the same path as type_text.
- [x] **TOOL-D10**: insert_text commits text at the cursor.
- [x] **TOOL-D11**: press_enter sends the IME editor action, else KEYCODE_ENTER.
- [x] **TOOL-D12**: check_box clicks a checkable node and verifies isChecked.
- [x] **TOOL-D13**: focus uses ACTION_FOCUS or ACTION_ACCESSIBILITY_FOCUS.
- [x] **TOOL-D14**: select_text_range uses ACTION_SET_SELECTION.
- [x] **TOOL-D15**: scroll uses ACTION_SCROLL_FORWARD or BACKWARD, with a swipe fallback.
- [x] **TOOL-D16**: go_back sends GLOBAL_ACTION_BACK.
- [x] **TOOL-D17**: back sends GLOBAL_ACTION_BACK with back's own status envelope.
  - Phase 10 note: the server's separate back tool is gone. go_back on a phone sends the same Back action. OS-REFUSE is the current rule.
- [x] **TOOL-D18**: get_page_snapshot returns the markdown projection of getWindows().
- [x] **TOOL-D19**: read_page returns the text walk of the active window after the same stability wait.
- [x] **TOOL-D20**: get_text returns node text and content description, datamarked.
- [x] **TOOL-D21**: get_attribute returns node properties and does not return a password value.
- [x] **TOOL-D22**: get_site_guide keeps its contract and is keyed by package.
- [x] **TOOL-D23**: complete_task closes the recorder session.
- [x] **TOOL-D24**: partial_task closes the recorder session.
- [x] **TOOL-D25**: fail_task closes the recorder session.
- [x] **TOOL-D26**: list_sessions reads the Kotlin recorder.
- [x] **TOOL-D27**: get_session_detail reads one recorded session.
- [x] **TOOL-D28**: get_session_replay is absent on the phone: it is not listed, and a call is answered with TOOL_ABSENT.
  - Merge note (quick task 261212-li5): on the one server get_session_replay is in the tool list, because the list is also the browsers'. A call that goes to a phone is refused with TOOL_NOT_ON_PHONE under its own name, with a hint that names list_sessions, get_session_detail and get_logs, and nothing is sent. The phone still has no such tool. TOOL_NOT_ON_PHONE replaces TOOL_ABSENT; OS-REFUSE is the current rule.
- [x] **TOOL-D29**: replay_session is absent on the phone: it is not listed, and a call is answered with TOOL_ABSENT. Nothing on the phone re-executes a recorded action.
  - Merge note (quick task 261212-li5): on the one server replay_session is in the tool list, because the list is also the browsers'. A call that goes to a phone is refused with TOOL_NOT_ON_PHONE under its own name, with a hint that names list_sessions, get_session_detail and get_logs, and nothing is sent. Nothing on the phone re-executes a recorded action. TOOL_NOT_ON_PHONE replaces TOOL_ABSENT; OS-REFUSE is the current rule.
- [x] **TOOL-D30**: get_logs returns logs without messaging-app message bodies.
- [x] **TOOL-D31**: search_memory searches package-keyed memory.
- [x] **TOOL-D32**: get_memory_stats returns the memory store stats.
- [x] **TOOL-D33**: start_visual_session remains the existing TOOL_REMOVED stub.
- [x] **TOOL-D34**: end_visual_session remains the existing TOOL_REMOVED stub.
### Adapted tools

- [x] **TOOL-A01**: drag_variable_speed is a gesture chain with continueStroke.
- [x] **TOOL-A02**: drag_drop gestures from the source bounds centre to the target bounds centre.
- [x] **TOOL-A03**: press_key covers back, home, dpad, enter, and keycodes. ctrl, shift, and alt are dropped, not faked.
- [x] **TOOL-A04**: select_option opens the spinner and chooses the option text in the new window.
- [x] **TOOL-A05**: right_click is a long press that opens the context menu.
- [x] **TOOL-A06**: scroll_to_top repeats scroll until the snapshot hash stops changing.
- [x] **TOOL-A07**: scroll_to_bottom repeats scroll until the snapshot hash stops changing.
- [x] **TOOL-A08**: scroll_to_element uses ACTION_SHOW_ON_SCREEN, else scrolls until the locator resolves.
- [x] **TOOL-A09**: navigate fires an ACTION_VIEW intent, deep link, or app shortcut. It is not a browser navigation.
- [x] **TOOL-A10**: list_tabs returns getWindows() plus launchable apps.
  - 2026-12-16 note (quick 261216-11l): still windows plus launchable apps. `launchableApps` is now one wrapped block, one `Label  app://package` line per app, and the list is read again when it is a minute old. A new `recentApps` names the apps the agent's own actions brought to the front, newest first, with no tab ids. An app the person opened on their own is never noted. The list is kept in memory only and cleared when the agent is stopped, when the phone pairs again, and when a dropped connection does not come back within a minute.
- [x] **TOOL-A11**: open_tab launches an app by package or deep link and still honors the no-go list.
  - 2026-12-16 note (quick 261216-pn4): open_tab honors the owner's mode for the target app. Off answers `app_off`, Ask answers `app_ask`, and nothing is refused out of the box.
- [x] **TOOL-A12**: switch_tab brings an app forward.
- [x] **TOOL-A13**: close_tab sends GLOBAL_ACTION_HOME and does not claim a force-stop.
- [x] **TOOL-A14**: get_dom_snapshot returns the reduced JSON projection and keeps delta encoding.
- [x] **TOOL-A15**: capture_screenshot returns a viewport JPEG. full_page, element, and device_mode are dropped.
- [x] **TOOL-A16**: run_task is refused on a phone: the server answers TOOL_NOT_ON_PHONE and sends nothing, and the phone answers TOOL_ABSENT. There is no on-phone task loop.
  - 2026-12-15 note (quick 261215-v1r): rewritten. It said run_task starts an on-phone loop once the remote phase lands. There is no autopilot on the phone.
- [x] **TOOL-A17**: stop_task is refused on a phone the same way. There is no loop to stop.
  - 2026-12-15 note (quick 261215-v1r): rewritten with TOOL-A16.
- [x] **TOOL-A18**: get_task_status is refused on a phone the same way. No handle is faked.
  - 2026-12-15 note (quick 261215-v1r): rewritten with TOOL-A16.
- [x] **TOOL-A19**: trigger starts live-observe on TYPE_WINDOW_CONTENT_CHANGED, filtered to a locator.
- [x] **TOOL-A20**: stop_trigger stops a live-observe trigger.
- [x] **TOOL-A21**: get_trigger_status reports a trigger.
- [x] **TOOL-A22**: list_triggers lists live-observe triggers.
- [x] **TOOL-A23**: list_credentials returns ids and masked metadata only.
  - 2026-12-16 note (quick 261216-11l): with nothing saved for the app, list_credentials and list_payment_methods answer an empty list with the status "none saved for this app", as upstream's list does, rather than the error vault_empty. A fill with nothing saved still fails with vault_empty, and a locked vault still answers "not unlocked".
  - 2026-12-16 note (quick 261216-pn6): fills no longer answer "not unlocked". A fill on a locked phone answers vault_unavailable.
- [x] **TOOL-A24**: fill_credential unlocks the Keystore with biometrics and fills on the phone. The secret never crosses the socket.
  - 2026-12-16 note (quick 261216-pn6): fill_credential fills with no prompt while the phone is unlocked, as FSB's extension fills a login while its vault is unlocked. The secret still never crosses the socket.
- [x] **TOOL-A25**: list_payment_methods returns ids and masked metadata only.
- [x] **TOOL-A26**: use_payment_method requires the on-phone confirmation gate and fills on the phone.
  - 2026-12-16 note (quick 261216-pn6): after the sheet's Fill card, no fingerprint follows, and the sheet has no Stop. It keeps Decline and Fill card.
- [x] **TOOL-A27**: search_capabilities searches the existing descriptor format, with service as a package.
- [x] **TOOL-A28**: invoke_capability executes an intent, deep link, app shortcut, or RemoteInput, and a RemoteInput reply hits the send gate.
### Hidden tools

- [x] **TOOL-H01**: hover is absent from the phone surface.
  - Phase 10 note: on the one server hover is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H02**: drop_file is absent. A file picker, if a task needs one, is ordinary UI.
  - Phase 10 note: on the one server drop_file is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H03**: upload_file is absent.
  - Phase 10 note: on the one server upload_file is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H04**: execute_js is absent.
  - Phase 10 note: on the one server execute_js is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H05**: set_attribute is absent.
  - Phase 10 note: on the one server set_attribute is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H06**: fill_sheet is absent.
  - Phase 10 note: on the one server fill_sheet is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H07**: read_sheet is absent.
  - Phase 10 note: on the one server read_sheet is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H08**: search is absent. An in-app search field is an ordinary ref.
  - Phase 10 note: on the one server search is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H09**: go_forward is absent.
  - Phase 10 note: on the one server go_forward is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
- [x] **TOOL-H10**: refresh is absent.
  - Phase 10 note: on the one server refresh is in the tool list, because the list is the browser's too. Called on a phone it is refused with TOOL_NOT_ON_PHONE and nothing is sent. OS-REFUSE is the current rule.
## v2 Requirements

None. Parity and distribution stay in this milestone. The remote phone and the task runner on the phone were not moved here: the owner dropped them on 2026-12-15 (see Out of Scope).

## Out of Scope

| Feature | Reason |
|---------|--------|
| iOS, including a tethered lab phone | No public API lets one app read or drive another. Superseded on 2026-12-28: an on-phone XCUITest runner is planned in `ios/` (`ios/.planning/sources/architecture.md`). |
| Google Play listing of the autonomous agent | Play prohibits autonomous plan-and-execute Accessibility use. |
| isAccessibilityTool | Named enforcement trigger. This app is not an accessibility tool. |
| A new Fly app | There is no relay. The remote phone was dropped on 2026-12-15. |
| Any write or PR to fullselfbrowsing/FSB | The owner migrates and opens that PR after testing. |
| Dumb-pipe relay implementation | There is no relay to harden. Its note was removed with the relay on 2026-12-15. |
| EXECUTE_APP_FUNCTIONS | Internal permission. The catalog shape can swap later. |
| Play-compliant scripted SKU | Decision recorded, not built. |
| WebRTC control or preview channel | No coding-agent client speaks it. WebSocket and on-demand JPEG. |
| Mirror page as the product | Spike only, then the Kotlin projector. |
| HTML snapshot grammar | Keep FSB's grammar unless the spike measures a reason to change it. |
| QUERY_ALL_PACKAGES | Not a permitted automation use. |
| dataSync foreground service | Capped and the wrong process model. |
| refresh-poll triggers | No phone meaning. live-observe only. |
| Official MCP Tasks extension | There is no task runner on the phone. |
| Cloud phone as the product | The user's phone. An emulator is a check. |
| Phone-hosted OAuth on the LAN | Claude Code will not send OAuth credentials there. |
| Reflective stuck detection | Identical-hash stop only. |
| Raw secrets on the wire, or a PIN that derives or protects a vault key | Keystore. Ids and masked metadata only. Since 2026-12-16 (quick 261216-4ct and 261216-cvu) the vault is a KeePass .kdbx file whose random key is wrapped by the biometric Keystore key, so every secret still needs a fingerprint or face. The 6-digit PIN (PBKDF2) and the optional fingerprint unlock lock the Vault tab only; neither derives or protects a key. Since 2026-12-16 (quick 261216-pn6) the vault key is wrapped by a Keystore key usable only while the phone is unlocked, with no fingerprint per use; the PIN or fingerprint guards the Vault tab, and neither derives or protects a key. |
| PR #173 product behavior | Design tokens only. Not the 1Password vault, settings tool, or dashboard sunset. |
| Persisted trees or screenshots on the relay | There is no relay. |
| Agent-read OTPs | The human types the code. |
| Safety as prompt text only | Rails are on the device. |
| A capture path around FLAG_SECURE | Return the platform error. |
| Shizuku as the install product | install --phone. Document the reboot limitation. |
| close_tab force-stop | GLOBAL_ACTION_HOME, and say so. |
| Holding a long remote call open | There is no remote call. |
| Covert remote access | Indicator, kill switch, and consent. |
| A second tool protocol | Existing names, existing envelope. |
| MCP SDK v1-to-v2 codemod of the clone | Pin 1.29.0. v2 packages are the relay front door only. Phase 10 note: the pin is 1.32.2 since OS-BASE; the codemod is still out of scope. The relay front door was removed on 2026-12-15, so no v2 package is used. |
| Remote phone over the internet: the relay on fsb-server, its OAuth resource server, both wire shapes, the /phone page, and the server.json remotes[] entry (RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT, RD-DASHBOARD, RD-DIRECTORY, RD-DUMBPIPE-DOC) | Dropped by the owner on 2026-12-15. A phone pairs over the USB cable or the same Wi-Fi only. The code was removed in quick task 261215-v1r. |
| FCM wake (RD-FCM) | It served only the remote phone and was dropped with it on 2026-12-15. It was never wired. |
| A task runner on the phone (run_task, stop_task, get_task_status) | Dropped by the owner on 2026-12-15: there is no autopilot on the app. The three are refused on every phone (RD-LONGACTION, TOOL-A16 to TOOL-A18). On 2026-12-24 the owner brought an autopilot back by voice only (Phase 14): the person holding the phone starts it from the notification. That changes none of the three. |

## Traceability

Every v1 requirement maps to exactly one phase. Split work is not a second mapping: TS-REPO closes in Phase 2 and is re-checked in Phase 1 and Phase 7; the server half of TS-QR and TS-NEARBY is proven in Phase 2 and those IDs close in Phase 3; TOOL-A16, TOOL-A17, and TOOL-A18 close in Phase 4 and stay unadvertised in Phase 3; RD-DESIGN closes in Phase 3 and later surfaces reuse those tokens.

| Requirement | Phase | Status |
|-------------|-------|--------|
| TS-ENVELOPE | Phase 3 | Complete |
| TS-TOOL-SURFACE | Phase 2 | Complete |
| TS-QUEUE-OWNERSHIP | Phase 2 | Complete |
| TS-GRAMMAR | Phase 3 | Complete |
| TS-DISPATCH-FIELDS | Phase 3 | Complete |
| TS-REFS | Phase 3 | Complete |
| TS-VERIFY | Phase 3 | Complete |
| TS-STUCK | Phase 3 | Complete |
| TS-PASSWORD-MASK | Phase 3 | Complete |
| TS-DEFECTS | Phase 2 | Complete |
| TS-SCREENSHOT | Phase 3 | Complete |
| TS-BRIDGE | Phase 2 | Complete |
| TS-NEARBY | Phase 3 | Complete |
| TS-QR | Phase 3 | Complete |
| TS-LAN | Phase 8 | Complete |
| TS-SERVICE | Phase 3 | Complete |
| TS-RECORDER | Phase 3 | Complete |
| TS-NOGO | Phase 3 | Complete |
| TS-SELF-DISABLE | Phase 3 | Complete |
| TS-PAUSE | Phase 3 | Complete |
| TS-GATES | Phase 3 | Complete |
| TS-OTP | Phase 3 | Complete |
| TS-INDICATOR | Phase 3 | Complete |
| TS-KILL | Phase 3 | Complete |
| TS-CONSENT | Phase 3 | Complete |
| TS-DATAMARK | Phase 3 | Complete |
| TS-NORETAIN | Phase 3 | Complete, rewritten in Phase 9 |
| TS-PING | Phase 3 | Complete |
| TS-REPO | Phase 2 | Complete |
| TS-NOT-TOOL | Phase 3 | Complete |
| TS-VISIBILITY | Phase 3 | Complete |
| TS-SDK-PIN | Phase 2 | Complete |
| RD-SPIKE | Phase 1 | Complete |
| RD-DESIGN | Phase 3 | Complete |
| RD-REMOTE | Phase 4 | Complete, rewritten 2026-12-15 |
| RD-OAUTH | Phase 4 | Dropped 2026-12-15 |
| RD-WIRES | Phase 4 | Dropped 2026-12-15 |
| RD-DISCONNECT | Phase 4 | Dropped 2026-12-15 |
| RD-IDEMPOTENT | Phase 4 | Dropped 2026-12-15 |
| RD-LONGACTION | Phase 4 | Complete, rewritten 2026-12-15 |
| RD-FGS | Phase 4 | Complete |
| RD-FCM | Phase 4 | Dropped 2026-12-15 |
| RD-DASHBOARD | Phase 4 | Dropped 2026-12-15 |
| RD-DIRECTORY | Phase 4 | Dropped 2026-12-15 |
| RD-DUMBPIPE-DOC | Phase 4 | Dropped 2026-12-15 |
| RD-VAULT | Phase 5 | Complete |
| RD-TRIGGERS | Phase 5 | Complete |
| RD-MEMORY | Phase 5 | Complete |
| RD-CATALOG | Phase 6 | Complete |
| RD-REPLAY | Phase 6 | Complete, rewritten in Phase 9 |
| RD-CLASSIFIER | Phase 6 | Complete |
| RD-DATAMARK | Phase 6 | Complete |
| RD-RELEASE | Phase 7 | Complete |
| RD-ADB-DEFAULT | Phase 7 | Complete |
| RD-LIMITED | Phase 7 | Complete |
| RD-PILOT-NOTE | Phase 7 | Complete |
| RD-PLAY-DECISION | Phase 7 | Complete |
| RD-PLAYBACK | Phase 9 | Complete |
| RD-PLAYBACK-NOPROMPT | Phase 9 | Complete |
| RD-PLAYBACK-FPS | Phase 9 | Unmeasured: no device or emulator, logged in android/DEVICE-GAP.md on 2026-12-11 |
| RD-PLAYBACK-GUARD | Phase 9 | Complete |
| RD-PLAYBACK-CAPS | Phase 9 | Complete |
| TOOL-D01 | Phase 3 | Complete |
| TOOL-D02 | Phase 3 | Complete |
| TOOL-D03 | Phase 3 | Complete |
| TOOL-D04 | Phase 3 | Complete |
| TOOL-D05 | Phase 3 | Complete |
| TOOL-D06 | Phase 3 | Complete |
| TOOL-D07 | Phase 3 | Complete |
| TOOL-D08 | Phase 3 | Complete |
| TOOL-D09 | Phase 3 | Complete |
| TOOL-D10 | Phase 3 | Complete |
| TOOL-D11 | Phase 3 | Complete |
| TOOL-D12 | Phase 3 | Complete |
| TOOL-D13 | Phase 3 | Complete |
| TOOL-D14 | Phase 3 | Complete |
| TOOL-D15 | Phase 3 | Complete |
| TOOL-D16 | Phase 3 | Complete |
| TOOL-D17 | Phase 3 | Complete |
| TOOL-D18 | Phase 3 | Complete |
| TOOL-D19 | Phase 3 | Complete |
| TOOL-D20 | Phase 3 | Complete |
| TOOL-D21 | Phase 3 | Complete |
| TOOL-D22 | Phase 5 | Complete |
| TOOL-D23 | Phase 3 | Complete |
| TOOL-D24 | Phase 3 | Complete |
| TOOL-D25 | Phase 3 | Complete |
| TOOL-D26 | Phase 6 | Complete |
| TOOL-D27 | Phase 6 | Complete |
| TOOL-D28 | Phase 6 | Complete, rewritten in Phase 9 |
| TOOL-D29 | Phase 6 | Complete, rewritten in Phase 9 |
| TOOL-D30 | Phase 6 | Complete |
| TOOL-D31 | Phase 5 | Complete |
| TOOL-D32 | Phase 5 | Complete |
| TOOL-D33 | Phase 3 | Complete |
| TOOL-D34 | Phase 3 | Complete |
| TOOL-A01 | Phase 3 | Complete |
| TOOL-A02 | Phase 3 | Complete |
| TOOL-A03 | Phase 3 | Complete |
| TOOL-A04 | Phase 3 | Complete |
| TOOL-A05 | Phase 3 | Complete |
| TOOL-A06 | Phase 3 | Complete |
| TOOL-A07 | Phase 3 | Complete |
| TOOL-A08 | Phase 3 | Complete |
| TOOL-A09 | Phase 3 | Complete |
| TOOL-A10 | Phase 3 | Complete |
| TOOL-A11 | Phase 3 | Complete |
| TOOL-A12 | Phase 3 | Complete |
| TOOL-A13 | Phase 3 | Complete |
| TOOL-A14 | Phase 3 | Complete |
| TOOL-A15 | Phase 3 | Complete |
| TOOL-A16 | Phase 4 | Complete, rewritten 2026-12-15 |
| TOOL-A17 | Phase 4 | Complete, rewritten 2026-12-15 |
| TOOL-A18 | Phase 4 | Complete, rewritten 2026-12-15 |
| TOOL-A19 | Phase 5 | Complete |
| TOOL-A20 | Phase 5 | Complete |
| TOOL-A21 | Phase 5 | Complete |
| TOOL-A22 | Phase 5 | Complete |
| TOOL-A23 | Phase 5 | Complete |
| TOOL-A24 | Phase 5 | Complete |
| TOOL-A25 | Phase 5 | Complete |
| TOOL-A26 | Phase 5 | Complete |
| TOOL-A27 | Phase 6 | Complete |
| TOOL-A28 | Phase 6 | Complete |
| TOOL-H01 | Phase 3 | Complete |
| TOOL-H02 | Phase 3 | Complete |
| TOOL-H03 | Phase 3 | Complete |
| TOOL-H04 | Phase 3 | Complete |
| TOOL-H05 | Phase 3 | Complete |
| TOOL-H06 | Phase 3 | Complete |
| TOOL-H07 | Phase 3 | Complete |
| TOOL-H08 | Phase 3 | Complete |
| TOOL-H09 | Phase 3 | Complete |
| TOOL-H10 | Phase 3 | Complete |
| OS-BASE | Phase 10 | Complete |
| OS-NOFLAG | Phase 10 | Complete |
| OS-SLOT | Phase 10 | Complete |
| OS-LIST | Phase 10 | Complete |
| OS-REFUSE | Phase 10 | Complete |
| OS-ADAPT | Phase 10 | Complete |
| OS-PAIR | Phase 10 | Complete |
| OS-LAN-START | Phase 10 | Complete |
| OS-RELAY | Phase 10 | Complete |
| OS-DIFF | Phase 10 | Complete |
| OS-PHONE | Phase 10 | Complete |

**Coverage:**
- v1 requirements: 137 in scope. 145 were written, and 8 were dropped on 2026-12-15 with the remote phone: RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT, RD-FCM, RD-DASHBOARD, RD-DIRECTORY, RD-DUMBPIPE-DOC.
- Mapped to phases: 137
- Unmapped: 0

---
*Requirements defined: 2026-12-01*
*Last updated: 2026-12-24 with the voice autopilot of Phase 14, which leaves the refused tools as they are*
