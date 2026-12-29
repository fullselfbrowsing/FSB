# Requirements: FSB for iPhone

**Defined:** 2026-12-28
**Core Value:** A coding agent completes a real cross-app task on the user's own iPhone over the existing FSB MCP contract, with the same tools, refs and guardrails as on Android.

An Android requirement ID is reused wherever the feature is the same, so a requirement can be followed across both apps. The mapping of all 137 Android requirements is in `research/FEATURES.md`. Nothing here has been run on an iPhone: where a requirement depends on a Phase 1 answer, the question (S1 to S17) is named.

## User Stories

- As a coding-agent user with an iPhone and a Mac, I want my iPhone to pair by QR and answer FSB's existing tool names, so I do not learn a second protocol.
- As the phone's owner, I want on-phone rails a hijacked model cannot approve, so a prompt injection cannot send, pay, or read a one-time code.
- As the phone's owner, I want to see when an agent can act on my iPhone and to stop it at once, with a hardware chord iOS itself enforces.
- As the phone's owner, I want the iPhone to pair only with my own computer on the same Wi-Fi, so nothing on the internet can drive it.
- As the owner of the project, I want the iPhone and the Android phone to give an agent the same words for the same screen, so one agent prompt works on both.

## Acceptance Criteria

- Go or no-go: `spike/MEASUREMENTS.md` has an answer or an explicit "Not checked" for every Phase 1 question, each answer taken on a real iPhone.
- Server: an iPhone lists as kind `ios`, an Android phone still lists as `android` with no change to its app, and browser behaviour is unchanged.
- Read: for the same `UiNode` input, the Swift projector and the Kotlin projector produce the same text, byte for byte, on the shared vectors.
- Act: a ref miss performs no gesture, a password value never appears in a snapshot, and an open approval refuses every tool, coordinate taps included.
- Secrets: no raw secret crosses the WebSocket bridge, checked by a test that scans every frame of a fill.
- No remote path: a pairing code that names an internet address is refused, and `run_task`, `stop_task` and `get_task_status` are refused on the iPhone.
- A check that needs a second iPhone, an older iOS, or a logged-in third-party app is logged in `DEVICE-GAP.md` with an ID and a status when that thing is absent. It does not delete the requirement.

## Definition of Done

- Every v1 requirement below is implemented and checked on a real iPhone, or has a logged gap in `DEVICE-GAP.md` and the code path that would satisfy it.
- `swift test` covers the grammar, ref keys, the envelope, tool classification, the safety rules and the vault model without a phone, and the shared vectors pass in Swift and in Kotlin.
- The server's own tests, the root `npm test` chain and the Android unit tests pass with the `ios` kind in place.
- Nothing is used outside tests before the guardrail phase is done.

## v1 Requirements

### Device test

- [ ] **RD-SPIKE**: A throwaway runner in `spike/` produces `spike/MEASUREMENTS.md` with one row per question, each row an answer or "Not checked", on the owner's iPhone. The app and the packages import nothing from `spike/`, and a check fails if they do.
- [ ] **DT-S01**: The table says whether a development-signed runner starts from its icon with no cable, and whether it starts from the Mac over Wi-Fi.
- [ ] **DT-S02**: The table says whether the runner stays alive and answers through cable removal, app switches, lock and unlock, Low Power Mode and eight hours idle, and how much storage grew.
- [ ] **DT-S03**: The table says when iOS's banner is on screen, whether the phone is usable by hand under it, whether the runner can close and reopen the automation session without dying, and what holding both volume buttons does.
- [ ] **DT-S04**: The table gives read time (median and 90th percentile) and projected size on ten everyday apps, by the public call and by the private one.
- [ ] **DT-S05**: The table says whether web content is in the tree for Safari and for web views inside apps.
- [ ] **DT-S06**: The table says whether a content-keyed ref is the same for the same row after scroll-and-return in a recycled list.
- [ ] **DT-S07**: The table gives the success count out of 20 for tap by element, tap by point, long press, swipe, drag, Home, the app switcher and opening a link, and says whether a path of several points and the other `press_key` keys work.
- [ ] **DT-S08**: The table says, for each of four field kinds and four scripts, which typing method delivers the exact text. The runs are made both within ten minutes of a restart and more than thirty minutes after one, because the fault is reported to hide after a restart.
- [ ] **DT-S09**: The table gives the cost of a screenshot against a full read, as the change signal after an action.
- [ ] **DT-S10**: The table says what can be read with the screen locked, whether the display can be woken, and how the runner can tell that the phone is locked.
- [ ] **DT-S11**: The table says whether the runner can post a notification with Allow and Decline and receive the answer while another app is in front, which thread the answer arrives on, whether it arrives during an XCUITest call, and how FSB's own notification appears in the tree.
- [ ] **DT-S12**: The table says whether the runner can be signed with an App Group and a shared Keychain group and share a file and a key with the app, on the paid team and on a free Apple ID, and whether loopback between the two works if not.
- [ ] **DT-S13**: The table says whether the Local Network alert appears for the runner, and whether a socket to the Mac holds for hours with a ping every 25 s after the runner leaves the foreground.
- [ ] **DT-S14**: The table gives battery per hour idle and under a ten-minute scripted loop, and notes heat.
- [ ] **DT-S15**: The table lists the steps and time to bring the runner back after a restart with the Mac nearby, says whether the Mac remounts with no cable, whether iOS 27's "Pair with app" row exists and pairs, and whether a link from the app starts the runner as an icon tap does.
- [ ] **DT-S16**: The table says how the bundle id of the front app is found when FSB did not open it, which call opens an app by bundle id, and whether any list of apps exists.
- [ ] **DT-S17**: The table says which system surfaces can be read and touched: the system's own alerts, permission prompts, the share sheet, Control Center, Notification Center and the keyboard.
- [ ] **DT-GO**: A written go or no-go follows the stop rules. The on-phone route stops if the icon start (S1), survival (S2), acting (S7), typing by every method (S8) or knowing the front app (S16) fails. Any other failure changes a later phase and is recorded against it. The owner decides before Phase 2 starts.

### One server

- [ ] **OS-KIND**: A phone states its kind in the payload of `device:pair` and `device:auth`. An absent kind means `android`, so the shipped Android app pairs and reconnects with no change.
- [ ] **OS-KIND-STORE**: The server keeps each paired phone's kind in a side file written in the same locked write as the binding, so a phone that is not connected is still named by its kind. `phone-auth.json` keeps its keys.
- [ ] **OS-SLOT**: An authenticated iPhone socket is a slot of kind `ios` with key `ios-<first 8 characters of the device id>`. `browser: "ios"` or that key routes a session to it, and later calls in the session stay there.
- [ ] **OS-LIST**: `list_browsers` lists a connected iPhone with its browser key, kind `ios`, device name, app version, front app, window count, link type `wifi`, binding expiry and an iPhone usage note. A paired iPhone that is not connected is listed as such.
- [ ] **OS-PHONE**: The iPhone answers `mcp:get-diagnostics` with kind `ios`, model, app version, the front app's bundle id and label, and window count. The server accepts a bundle id with hyphens and digit-leading segments.
- [ ] **OS-WORDS**: Tool descriptions, hints and the usage note that name Android, packages, intents or message replies have wording for both phones. The tests that pin them are rolled in the same change.
- [ ] **OS-REFUSE**: A browser-only tool called on an iPhone is refused with `TOOL_NOT_ON_PHONE` and a hint, and nothing is sent to the phone.
- [ ] **OS-ADAPT**: The vault, trigger, memory, recording and capability tools accept the same argument names for an iPhone as for an Android phone. The conversion stays in the phone adapter.
- [ ] **OS-PAIR**: `pair_phone` pairs an iPhone with the same QR, the same 60-second single-use code and the same reply as for Android.
- [ ] **OS-LAN-START**: The server opens the Wi-Fi listener with no flag when a phone binding of either kind exists at startup or when a code is issued.
- [ ] **OS-NOFLAG**: The running server takes no phone flag and no iPhone flag.
- [ ] **OS-RELAY**: A second server process lists and reaches the iPhone through the hub. What an older server or relay process does with an `ios` phone is tested and written down.
- [ ] **OS-UNCHANGED**: Adding `ios` changes no browser or Android behaviour. The hash pin of `mcp/src/types.ts`, the CI needs line, the Kotlin test that pins the server's source, and the six tracked `mcp/build` files are rolled in the same change.

### Runner

- [ ] **TS-SERVICE**: FSB Runner is a UI-test bundle in Xcode's test host, running one test that never returns, with a screen source and a gesture sink behind Android's two seams. Deployment target iOS 26.0.
- [ ] **RUN-BUILD**: A checked-in Xcode project with an app target and a UI-test target, two local packages, and one script that builds the runner and both apps for a phone. A CI job runs `swift test`, the build and a small simulator suite on a hosted macOS runner with Xcode 27.3 selected.
- [ ] **RUN-ALIVE**: The runner starts from its Home Screen icon and stays alive in the background for at least eight hours, answering a ping every 25 s. (S1, S2)
- [ ] **RUN-SESSION**: The automation session, and with it iOS's banner, is open only while FSB works, or, if closing it ends the runner, while FSB is on, with a switch to turn FSB off. (S3)
- [ ] **RUN-SELFTEST**: At start the runner probes every private call it uses, reports each missing one by name in diagnostics and in the app, and falls back to the public route. `docs/` lists every private call with its fallback.
- [ ] **RUN-RECORD-OFF**: XCTest's own screen recording is off, checked by storage not growing over an hour of use.
- [ ] **RUN-QUEUE**: Every XCUITest call runs on one serial queue. A watchdog answers the agent with a named error before the server's 30 s wait when a call hangs, and a call against an app that left the screen is refused before it is made.
- [ ] **RUN-LOCALNET**: The runner is in front for its first dial, so iOS shows the Local Network alert, and a refusal is reported in words the owner can act on. (S13)
- [ ] **RD-FGS**: The outgoing socket lives in the runner, the process that stays alive. The runner never listens on the network.

### Contract

- [ ] **TS-ENVELOPE**: The iPhone speaks the existing `{id, type, payload}` envelope, including `mcp:execute-action`, the snapshot and read types, and `mcp:result`. It is not a new dialect.
- [ ] **TS-PING**: The iPhone sends `mcp:ping` every 25 seconds, answers the server's pings, and reconnects with backoff from 2 seconds to 30 seconds. A reconnect does not replay the last gesture.
- [ ] **TS-LAN**: The iPhone enters through the authenticated Wi-Fi listener on 7227. The hub stays loopback-only.
- [ ] **TS-QR**: A first pairing uses the single-use QR that expires in 60 seconds. The iPhone pins the leaf certificate by its SHA-256 and ignores the hostname. The binding lasts 60 days, or until revoke or wipe. The pairing secret is in the Keychain, readable after the first unlock so the runner can redial while the phone is locked.
- [ ] **TS-BRIDGE**: The server authenticates the iPhone's socket before any forward traffic, stamps the device from the server side, and keeps the browser and Android slots.
- [ ] **TS-TOOL-SURFACE**: The iPhone answers FSB's tool names. A tool with no iPhone route is absent or refused by name, never a fake success.
- [ ] **TS-QUEUE-OWNERSHIP**: The FIFO mutation queue, the read-only bypass, the ownership cap and the mandatory `visual_reason` and `client` keep working. The runner mints window handles in the existing tab shape.
- [ ] **TS-GRAMMAR**: `get_page_snapshot` emits FSB's markdown grammar: the app header, the region order, one Keyboard line, `eN` refs, and the defaults of 150 elements and 12,000 characters. The header's `Activity` field and the role and region rules get a source on iPhone that is decided once, written down, and held by the shared vectors. (S4, S5)
- [ ] **TS-DISPATCH-FIELDS**: `get_page_snapshot` returns `{success, tool, snapshot, elementCount, url, tabId}`. `url` is `app://<bundle id>/<screen>`. `tabId` is a window handle.
- [ ] **TS-REFS**: `eN` refs are keyed by app, identifier, type and label, and keep counting up. A live element must still match before acting. A miss returns `refStale` and performs no gesture. (S6)
- [ ] **TS-VERIFY**: Action tools return `hadEffect` and a `change_report` from the ported verifier. Settled is a bounded wait on a change signal that Phase 1 picks, not a fixed sleep. (S9, S4)
- [ ] **TS-STUCK**: The same snapshot hash three times stops the action, and five forces a stop. No reflective retry.
- [ ] **TS-PASSWORD-MASK**: Secure fields are masked in the first snapshot, in DOM JSON, in logs and in anything the recorder writes. A filled value does not reappear.
- [ ] **TS-DATAMARK**: Strings taken from the screen are marked as untrusted content in tool results.
- [ ] **TS-DEFECTS**: `selector:e5` resolves as a ref, `get_dom_snapshot` honours its element cap, and no persistent seen-set makes a later snapshot omit elements.
- [ ] **TS-SCREENSHOT**: The screenshot fallback fires only on zero interactive elements, expected text absent from the tree, an unchanged tree after an action that should have changed the screen, or an explicit `capture_screenshot`. JPEG, scaled as Android's. (S9, S10)
- [ ] **TS-RECORDER**: `complete_task`, `partial_task` and `fail_task` close a session with the existing agent-scoped fields. The journal's `source.device` is `ios`.
- [ ] **TS-NORETAIN**: Logs, the journal and anything that leaves the phone do not retain message bodies from messaging apps.

### Rails

- [ ] **TS-SELF-DISABLE**: The ported supervisor refuses to act when the phone is locked, an Off app is in front, the pairing is lost, FSB is stopped or paused, or the injection check flags the screen, in Android's decision order. What takes the place of Android's Advanced Protection step is decided in the guardrail phase and written down.
- [ ] **TS-NOGO**: Every app is Auto out of the box and authenticator apps are Off. An Off app answers `app_off`, an Ask app asks. Rules are keyed by bundle id. (S16)
- [ ] **APP-APPS**: The per-app list is learned from use: it starts from the apps Apple ships and grows by each app the runner sees in front. Safeguard, `list_tabs` and `open_tab` read it. (S16)
- [ ] **TS-GATES**: Sends, purchases, deletions, account and security changes and permission grants require an answer on the phone. One prompt at a time, bound to tool, app and ref, used once, with no argument a model can set. While a prompt is open the runner sends no touches at all, enforced at the single caller of the gesture sink as well as in the decision order. Allow needs an unlocked phone. (S11)
- [ ] **TS-OTP**: The agent never reads or fills a one-time code. The person types it.
- [ ] **RAIL-OWN-APP**: FSB's own app, its notifications and its prompts are never read out to the agent as targets and never touched by it.
- [ ] **RAIL-PAUSE**: Pause is a notification action and a button in the app. A paused phone answers `paused` and does not resume by itself. (S11)
- [ ] **TS-KILL**: Holding both volume buttons ends the automation session. Stop in FSB's notification and in the app ends it and deletes the pairing. (S3, S11)
- [ ] **TS-INDICATOR**: A standing FSB notification says who is driving whenever the runner is on, beside iOS's own banner. It follows the ported visual session: it changes 18 s after the agent's last call and ends at 60 s. (S3)
- [ ] **RAIL-LEASE**: One agent drives the phone at a time, by the ported 120 s lease.
- [ ] **RAIL-AUDIT**: The audit list holds the last 200 rows with Android's closed vocabularies, across both processes.
- [ ] **RD-CLASSIFIER**: The injection check can flag a fixture screen, stop the runner from acting, and explain. Unsure means refuse. The model does not decide that a screen is safe.
- [ ] **RD-DATAMARK**: Logs, session reads and capability echoes use the same untrusted-content marks as live reads.
- [ ] **RAIL-WORDS**: Every reply code Android sends has an iPhone sentence that names iPhone things, and a test fails when the two sets of codes differ.
- [ ] **TS-CONSENT**: The onboarding names what will run, that it works over the same Wi-Fi only, and how to stop it on an iPhone.

### Direct tools

- [ ] **TOOL-D01**: `click` taps the centre of the element's frame after the ref check.
- [ ] **TOOL-D02**: `double_click` sends two taps.
- [ ] **TOOL-D03**: `double_click_at` sends two taps at coordinates.
- [ ] **TOOL-D04**: `click_and_hold` presses and holds the element's centre.
- [ ] **TOOL-D05**: `click_at` taps at coordinates.
- [ ] **TOOL-D06**: `drag` sends a press, a move and a release between two points.
- [ ] **TOOL-D07**: `scroll_at` swipes at coordinates.
- [ ] **TOOL-D08**: `type_text` replaces the field's text by the method Phase 1 found to work, and reads the field back. (S8)
- [ ] **TOOL-D09**: `clear_input` empties the field through the same path. (S8)
- [ ] **TOOL-D10**: `insert_text` types at the cursor. (S8)
- [ ] **TOOL-D11**: `press_enter` sends a Return key event.
- [ ] **TOOL-D12**: `check_box` taps a switch or check box and verifies its value.
- [ ] **TOOL-D13**: `focus` taps a text field so it takes the keyboard.
- [ ] **TOOL-D14**: `select_text_range` is refused by name, because iOS has no call for it.
- [ ] **TOOL-D15**: `scroll` swipes in the asked direction.
- [ ] **TOOL-D16**: `go_back` presses the navigation bar's back button, and swipes from the left edge when there is none.
- [ ] **TOOL-D18**: `get_page_snapshot` returns the markdown projection of the front app and the system's own alerts.
- [ ] **TOOL-D19**: `read_page` returns the text walk after the same settle wait.
- [ ] **TOOL-D20**: `get_text` returns an element's label and value, marked as untrusted.
- [ ] **TOOL-D21**: `get_attribute` returns element properties and never a secure field's value.
- [ ] **TOOL-D22**: `get_site_guide` keeps its contract and is keyed by bundle id.
- [ ] **TOOL-D23**: `complete_task` closes the recorder session.
- [ ] **TOOL-D24**: `partial_task` closes the recorder session.
- [ ] **TOOL-D25**: `fail_task` closes the recorder session.
- [ ] **TOOL-D26**: `list_sessions` reads the recorder.
- [ ] **TOOL-D27**: `get_session_detail` reads one recorded session.
- [ ] **TOOL-D28**: `get_session_replay` is refused for an iPhone with nothing sent.
- [ ] **TOOL-D29**: `replay_session` is refused for an iPhone with nothing sent. Nothing on the phone re-executes a recorded action.
- [ ] **TOOL-D30**: `get_logs` returns logs without message bodies.
- [ ] **TOOL-D31**: `search_memory` searches memory keyed by bundle id.
- [ ] **TOOL-D32**: `get_memory_stats` returns the memory store's figures.
- [ ] **TOOL-D33**: `start_visual_session` answers `TOOL_REMOVED`.
- [ ] **TOOL-D34**: `end_visual_session` answers `TOOL_REMOVED`.
- [ ] **TOOL-S01**: `settings` reads and writes the keys that have an iPhone subject. A key with none answers `SETTING_UNKNOWN_KEY`, and the keys an agent may change are a named list.

### Adapted tools

- [ ] **TOOL-A01**: `drag_variable_speed` sends a path of several points, or is refused by name when the call it needs is missing. (S7)
- [ ] **TOOL-A02**: `drag_drop` drags from one element's centre to another's.
- [ ] **TOOL-A03**: `press_key` covers Home, the app switcher, Return and text keys. Back takes `go_back`'s route. A key with no iPhone route is refused, not faked. (S7)
- [ ] **TOOL-A04**: `select_option` opens the menu, sheet or picker and chooses the option by its text.
- [ ] **TOOL-A05**: `right_click` is a long press that opens the context menu.
- [ ] **TOOL-A06**: `scroll_to_top` repeats the scroll until the screen stops changing.
- [ ] **TOOL-A07**: `scroll_to_bottom` repeats the scroll until the screen stops changing.
- [ ] **TOOL-A08**: `scroll_to_element` swipes toward the element until its ref resolves on screen. (S6)
- [ ] **TOOL-A09**: `navigate` hands a link to iOS. It is not a browser navigation.
- [ ] **TOOL-A10**: `list_tabs` returns the front app and the learned app list. (S16)
- [ ] **TOOL-A11**: `open_tab` opens an app by bundle id or link and honours the per-app rules. (S16)
- [ ] **TOOL-A12**: `switch_tab` brings an app forward. (S16)
- [ ] **TOOL-A13**: `close_tab` goes Home and does not claim to close the app.
- [ ] **TOOL-A14**: `get_dom_snapshot` returns the reduced JSON projection and keeps delta encoding.
- [ ] **TOOL-A15**: `capture_screenshot` returns a viewport JPEG. `full_page`, `element` and `device_mode` are dropped.
- [ ] **TOOL-A16**: `run_task` is refused on an iPhone. There is no task loop for a terminal.
- [ ] **TOOL-A17**: `stop_task` is refused the same way.
- [ ] **TOOL-A18**: `get_task_status` is refused the same way. No handle is faked.
- [ ] **TOOL-A19**: `trigger` starts a watch on an element, polled while its app is in front.
- [ ] **TOOL-A20**: `stop_trigger` stops a watch.
- [ ] **TOOL-A21**: `get_trigger_status` reports a watch.
- [ ] **TOOL-A22**: `list_triggers` lists the watches.
- [ ] **TOOL-A23**: `list_credentials` returns ids and masked details only.
- [ ] **TOOL-A24**: `fill_credential` types the login on the phone and reads it back. The secret never crosses the socket. (S8, S12)
- [ ] **TOOL-A25**: `list_payment_methods` returns ids and masked details only.
- [ ] **TOOL-A26**: `use_payment_method` asks the owner on the phone every time and fills on the phone. (S11)
- [ ] **TOOL-A27**: `search_capabilities` searches the existing descriptor format, with service as a bundle id.
- [ ] **TOOL-A28**: `invoke_capability` opens a link, a URL scheme or a Shortcut, and asks the owner first. (S11)

### Hidden tools

- [ ] **TOOL-H01**: `hover` is refused for an iPhone with `TOOL_NOT_ON_PHONE`.
- [ ] **TOOL-H02**: `drop_file` is refused the same way.
- [ ] **TOOL-H03**: `upload_file` is refused the same way.
- [ ] **TOOL-H04**: `execute_js` is refused the same way.
- [ ] **TOOL-H05**: `set_attribute` is refused the same way.
- [ ] **TOOL-H06**: `fill_sheet` is refused the same way.
- [ ] **TOOL-H07**: `read_sheet` is refused the same way.
- [ ] **TOOL-H08**: `search` is refused the same way. An in-app search field is an ordinary ref.
- [ ] **TOOL-H09**: `go_forward` is refused the same way.
- [ ] **TOOL-H10**: `refresh` is refused the same way.

### The app

- [ ] **APP-STATE**: The app and the runner share the pairing, the rules, the audit list, the vault file and key, and sessions through an App Group and a shared Keychain group, or, if the runner cannot hold them, the runner owns all state and the app reaches it over loopback. Group ids come from the signer's team, never from the code. (S12)
- [ ] **APP-ONBOARD**: Onboarding walks the iPhone's own setup: Developer Mode, UI Automation, the runner's first start and the passcode prompt, notifications and Local Network, then pairing. The owner's designs decide how it looks.
- [ ] **APP-PAIR**: The app scans the QR that `pair_phone` shows and hands the code to the runner. A first, plain version of this screen exists as soon as the runner pairs on a phone.
- [ ] **APP-OVERVIEW**: Overview shows the connection, who is driving, and Pause and Stop.
- [ ] **APP-SAFEGUARD**: Safeguard shows the learned app list with Auto, Ask and Off for each app, and the audit list.
- [ ] **APP-SETTINGS**: Settings holds the connection card, the owner's choices and the keys the `settings` tool reads.
- [ ] **APP-LANG**: Every word the app shows comes from a String Catalog generated from Android's `strings.xml` in 14 languages, with a check that fails on a missing string, a placeholder mismatch or a missing plural category. iPhone-only words live in a second catalog.
- [ ] **RD-DESIGN**: Every surface uses FSB's tokens, generated from `design-system/tokens/*.css`. Product accent and overlay accent are not swapped. `design/PROVENANCE.md` records where each comes from.
- [ ] **BOOT-HELP**: After a restart the app and the standing notification say which step is missing: the disk image, the runner's start, or the passcode.
- [ ] **TEL-USAGE**: Telemetry, usage figures and the debug log use the same endpoints and payloads as Android, with a client label the server accepts.

### Vault

- [ ] **RD-VAULT**: `list_credentials`, `fill_credential`, `list_payment_methods` and `use_payment_method` work over a KDBX 4 file whose key is in the Keychain and usable only while the phone is unlocked. The model sees ids and masked details only. Raw secrets never cross the socket.
- [ ] **VAULT-CODEC**: FSB's own KDBX codec reads and writes the phone's own vault file with no outside library, and passes the Android test files.
- [ ] **VAULT-EXPORT**: A vault exported from Android or the extension opens on the iPhone, and an iPhone export opens there. This needs Argon2d, which no Apple framework has: the owner approves the route (vendored reference C, or our own from RFC 9106) before the vault phase starts.
- [ ] **VAULT-IOSAPP**: An entry matches an app by an `iosapp://<bundle id>` value beside `androidapp://`, so one file serves both phones.
- [ ] **VAULT-TAB**: The Vault tab adds, edits, imports and exports logins and cards behind Face ID, Touch ID or the passcode, and scans a card with the camera without keeping a picture.
- [ ] **VAULT-UNLOCK**: Who may open the vault for a fill, when the runner cannot show Face ID from the background, is decided in the vault phase and written down before any fill ships.

### Sessions

- [ ] **RD-REPLAY**: Session read tools exist, and a recorded session can be watched look-only on the phone. Nothing re-executes a recorded action.
- [ ] **RD-PLAYBACK**: The Sessions tab plays a recorded session look-only: a still at every agent action, with playback as a pure function of position. Playback cannot tap, type or send. A session exports as an MP4 to Photos.
- [ ] **RD-PLAYBACK-NOPROMPT**: Recording a session shows no permission prompt. Stills come from XCTest's screenshot call in the runner.
- [ ] **RD-PLAYBACK-FPS**: Playback renders at 30 fps or better, measured on a real iPhone or logged as unmeasured.
- [ ] **RD-PLAYBACK-GUARD**: A still is replaced by a named slate whenever FSB's own rules refuse a screenshot. Recordings stay in app storage, and only metadata crosses the bridge. Recording never causes a refused agent call.
- [ ] **RD-PLAYBACK-CAPS**: A recording stops taking stills at a byte cap and at 200 actions, and all recordings together stay under caps for size, count and age, oldest evicted first. The byte caps are derived again for JPEG or HEIC.

### Parity tools

- [ ] **RD-TRIGGERS**: `trigger`, `stop_trigger`, `get_trigger_status` and `list_triggers` give Android's replies, with the condition engine ported and the watch polled on the runner's one queue. A pattern that could run without bound is refused or bounded.
- [ ] **RD-MEMORY**: `search_memory`, `get_memory_stats` and `get_site_guide` are keyed by bundle id, with Android's store limits. Guides exist for a dozen iPhone apps the owner chooses.
- [ ] **RD-CATALOG**: `search_capabilities` and `invoke_capability` use the existing descriptor shape, backed by links, URL schemes and Shortcuts.

### Voice

- [ ] **VOICE-MIC**: The app records while a voice session is on, and the session starts without a typed task anywhere on the phone. How it starts and stays on with another app in front is settled by a device test at the start of the voice phase.
- [ ] **VOICE-LOOP**: The runner runs the loop, ported from Kotlin, and executes each step as the same frame a terminal would send, so every rail applies. Limits: 100 steps, 600 s.
- [ ] **VOICE-TOOLS**: The voice tool table is generated from FSB's registry by the existing generator with an iPhone wording table, and a test fails when it is stale.
- [ ] **VOICE-KEY**: With the owner's OpenRouter key, speech and screens go to OpenRouter only. The key is in the Keychain.
- [ ] **VOICE-TRIAL**: Without a key, voice runs on the FSB free trial under the existing contract, shown as "Complimentary Credits", with what is left as a percentage and no amount of money. Nobody is moved to the trial without turning voice on for it.
- [ ] **VOICE-PRIVACY**: What is said goes to the voice surface and to the speech service, never into a log, a recording or the audit list.
- [ ] **VOICE-SURFACE**: What shows a voice session in place of Android's pill follows the owner's design, decided before the voice phase is planned.
- [ ] **RD-LONGACTION**: There is no long-action pattern for a terminal on an iPhone, and voice is the only autopilot.

### In step with Android

- [ ] **STEP-VECTORS**: Shared JSON vectors for snapshots, change reports, guardrail decisions, the lease, the vault model and the storyboard live in one place in the repository. One Kotlin test and the Swift tests both pass them, including cases for string length in UTF-16 against whole characters, regex classes, map order and string hashes.
- [ ] **STEP-PINS**: Swift tests read `mcp/src` and pin the server's waits, close codes, tool tables and the trial contract, as the Android tests do.
- [ ] **RD-REMOTE**: There is no remote phone. A pairing code or a saved binding that names any address but a private one is refused, and a saved one is deleted.

### Restart and distribution

- [ ] **BOOT-ALONE**: After an iPhone restart FSB comes back with no computer, through iOS 27's on-phone pairing and a disk image mount from the app. Any outside tool this needs is put to the owner first.
- [ ] **DIST-SIGN**: One script builds, and one script signs both apps for the signer's own team, the nested test bundle included, with the group ids rewritten for that team. It refuses a distribution profile.
- [ ] **DIST-NOT-STORE**: A check fails the build if either app is signed for distribution or carries App Store, TestFlight or ad hoc settings.
- [ ] **DIST-EXPIRY**: The app says when its signature runs out, a week before for a paid account and a day before for a free one.
- [ ] **DIST-DOCS**: `README.md` in 14 languages, checked against each other, and docs for install and pair, what the phone can do, the private calls, and restart. They state the real costs: Developer Mode, the banner, the restart steps, and the signing limits taken from Apple's pages.
- [ ] **DIST-SITE**: The site has an iPhone page, the phone redirect sends an iPhone to it, and the support page, the privacy page and the assistant's facts no longer say there is no iPhone app. The checks that expect the old answer are rolled.
- [ ] **DIST-DECISION**: A decision record, superseding 0068, says why no Apple channel can carry the app and that the owner's team never signs for the public.
- [ ] **DIST-RELEASE**: A release workflow builds the source release. Whether it also publishes an unsigned IPA is the owner's decision, taken before the release phase is planned.

## v2 Requirements

Deferred. Tracked but not in the current roadmap, except SAF-01, which the roadmap holds as a conditional phase.

### Safari pages

- **SAF-01**: A page in Safari reads and acts through a Safari extension that reuses the extension's content scripts. Built only if DT-S05 finds web pages thin. It needs its own research: an app cannot push to an iPhone extension, so the extension must poll.

### Reach

- **REACH-01**: A Windows or Linux computer runs the server for an iPhone, with install and restart that need no Mac.
- **REACH-02**: iPad layouts.
- **REACH-03**: Speech recognised on the phone, in place of the cloud call.
- **REACH-04**: FSB's vault offered to iOS as a password provider for the owner's own typing.

## Out of Scope

Explicitly excluded. An Android ID is given where the Android app has the feature.

| Feature | Reason |
|---------|--------|
| An App Store, TestFlight, ad hoc or EU-notarized build (RD-RELEASE) | A UI-test runner must be development-signed, and notarization requires public APIs only |
| Signing for other people with the owner's team | The Program licence limits development profiles to the owner and Authorized Developers; the cap is 100 iPhones a year |
| A cable path (TS-NEARBY) | iOS has no equivalent of `adb reverse` |
| Touch to pause (TS-PAUSE) | iOS does not report the owner's touches to the runner; RAIL-PAUSE takes its place |
| Listing installed apps (TS-VISIBILITY) | Not possible since iOS 26; APP-APPS takes its place |
| Unlocking with a saved passcode, Face ID, the privacy screen | No API; a locked phone answers `locked` |
| FSB's glow, pill or approval sheet drawn over other apps | An iPhone app cannot draw over another app |
| Self-update | An installed build cannot replace itself |
| A Live Activity held by the runner | The runner cannot embed the extension one needs |
| A relay, OAuth, push wake, any remote phone | Dropped for Android on 2026-12-15; the same holds here |
| Text input for a task on the phone; `run_task`, `stop_task`, `get_task_status` on a phone | Voice is the only autopilot |
| A second protocol, a second grammar, tools only the iPhone has | Reuse is the point |
| A Mac-attached route through Xcode's device service | Only the fallback to bring to the owner if Phase 1 says no-go |
| An enterprise certificate, a jailbreak, device management | Outside Apple's terms for this use, or outside the audience |
| WebDriverAgent, Appium or Maestro as a dependency | No outside library is assumed, and they speak another protocol |
| A network listener in the runner | The runner only dials out |
| A JavaScript runtime for the voice loop | No JIT for third-party apps; a second runtime in the runner |
| Screen recording for sessions | Stills from XCTest's screenshot; XCTest's own recording has filled phones |
| Text recognition as a second read engine | Its refs could not be keyed by content; the screenshot fallback hands the picture to the agent |
| An agent that reads or fills a one-time code | The person types it |
| Rails that live in the prompt | A model need not follow a prompt |
| iOS before 26 | Not this milestone |
| Android's rules about Google's channels and its old repository (TS-REPO, TS-NOT-TOOL, TS-SDK-PIN, OS-BASE, OS-DIFF, RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION, TOOL-D17) | No iPhone subject; DIST-NOT-STORE, DIST-DOCS and DIST-DECISION are the iPhone's own counterparts |

## Traceability

Which phases cover which requirements. Filled in on 2026-12-28 from `ROADMAP.md`. Phase 12 holds only the v2 item SAF-01, so it has no row.

| Requirement | Phase | Status |
|-------------|-------|--------|
| RD-SPIKE | Phase 1 | Pending |
| DT-S01 | Phase 1 | Pending |
| DT-S02 | Phase 1 | Pending |
| DT-S03 | Phase 1 | Pending |
| DT-S04 | Phase 1 | Pending |
| DT-S05 | Phase 1 | Pending |
| DT-S06 | Phase 1 | Pending |
| DT-S07 | Phase 1 | Pending |
| DT-S08 | Phase 1 | Pending |
| DT-S09 | Phase 1 | Pending |
| DT-S10 | Phase 1 | Pending |
| DT-S11 | Phase 1 | Pending |
| DT-S12 | Phase 1 | Pending |
| DT-S13 | Phase 1 | Pending |
| DT-S14 | Phase 1 | Pending |
| DT-S15 | Phase 1 | Pending |
| DT-S16 | Phase 1 | Pending |
| DT-S17 | Phase 1 | Pending |
| DT-GO | Phase 1 | Pending |
| OS-KIND | Phase 2 | Pending |
| OS-KIND-STORE | Phase 2 | Pending |
| OS-SLOT | Phase 2 | Pending |
| OS-LIST | Phase 2 | Pending |
| OS-PHONE | Phase 2 | Pending |
| OS-WORDS | Phase 2 | Pending |
| OS-REFUSE | Phase 2 | Pending |
| OS-ADAPT | Phase 2 | Pending |
| OS-PAIR | Phase 2 | Pending |
| OS-LAN-START | Phase 2 | Pending |
| OS-NOFLAG | Phase 2 | Pending |
| OS-RELAY | Phase 2 | Pending |
| OS-UNCHANGED | Phase 2 | Pending |
| TS-SERVICE | Phase 3 | Pending |
| RUN-BUILD | Phase 3 | Pending |
| RUN-ALIVE | Phase 3 | Pending |
| RUN-SESSION | Phase 3 | Pending |
| RUN-SELFTEST | Phase 3 | Pending |
| RUN-RECORD-OFF | Phase 3 | Pending |
| RUN-QUEUE | Phase 3 | Pending |
| RUN-LOCALNET | Phase 3 | Pending |
| RD-FGS | Phase 3 | Pending |
| TS-ENVELOPE | Phase 3 | Pending |
| TS-PING | Phase 3 | Pending |
| TS-LAN | Phase 3 | Pending |
| TS-QR | Phase 3 | Pending |
| TS-BRIDGE | Phase 3 | Pending |
| TS-TOOL-SURFACE | Phase 3 | Pending |
| TS-QUEUE-OWNERSHIP | Phase 4 | Pending |
| TS-GRAMMAR | Phase 4 | Pending |
| TS-DISPATCH-FIELDS | Phase 4 | Pending |
| TS-REFS | Phase 4 | Pending |
| TS-VERIFY | Phase 5 | Pending |
| TS-STUCK | Phase 5 | Pending |
| TS-PASSWORD-MASK | Phase 4 | Pending |
| TS-DATAMARK | Phase 4 | Pending |
| TS-DEFECTS | Phase 4 | Pending |
| TS-SCREENSHOT | Phase 4 | Pending |
| TS-RECORDER | Phase 5 | Pending |
| TS-NORETAIN | Phase 5 | Pending |
| TS-SELF-DISABLE | Phase 3 | Pending |
| TS-NOGO | Phase 6 | Pending |
| APP-APPS | Phase 4 | Pending |
| TS-GATES | Phase 6 | Pending |
| TS-OTP | Phase 6 | Pending |
| RAIL-OWN-APP | Phase 4 | Pending |
| RAIL-PAUSE | Phase 5 | Pending |
| TS-KILL | Phase 3 | Pending |
| TS-INDICATOR | Phase 3 | Pending |
| RAIL-LEASE | Phase 5 | Pending |
| RAIL-AUDIT | Phase 6 | Pending |
| RD-CLASSIFIER | Phase 6 | Pending |
| RD-DATAMARK | Phase 10 | Pending |
| RAIL-WORDS | Phase 5 | Pending |
| TS-CONSENT | Phase 7 | Pending |
| TOOL-D01 | Phase 5 | Pending |
| TOOL-D02 | Phase 5 | Pending |
| TOOL-D03 | Phase 5 | Pending |
| TOOL-D04 | Phase 5 | Pending |
| TOOL-D05 | Phase 5 | Pending |
| TOOL-D06 | Phase 5 | Pending |
| TOOL-D07 | Phase 5 | Pending |
| TOOL-D08 | Phase 5 | Pending |
| TOOL-D09 | Phase 5 | Pending |
| TOOL-D10 | Phase 5 | Pending |
| TOOL-D11 | Phase 5 | Pending |
| TOOL-D12 | Phase 5 | Pending |
| TOOL-D13 | Phase 5 | Pending |
| TOOL-D14 | Phase 5 | Pending |
| TOOL-D15 | Phase 5 | Pending |
| TOOL-D16 | Phase 5 | Pending |
| TOOL-D18 | Phase 4 | Pending |
| TOOL-D19 | Phase 4 | Pending |
| TOOL-D20 | Phase 4 | Pending |
| TOOL-D21 | Phase 4 | Pending |
| TOOL-D22 | Phase 10 | Pending |
| TOOL-D23 | Phase 5 | Pending |
| TOOL-D24 | Phase 5 | Pending |
| TOOL-D25 | Phase 5 | Pending |
| TOOL-D26 | Phase 9 | Pending |
| TOOL-D27 | Phase 9 | Pending |
| TOOL-D28 | Phase 2 | Pending |
| TOOL-D29 | Phase 2 | Pending |
| TOOL-D30 | Phase 10 | Pending |
| TOOL-D31 | Phase 10 | Pending |
| TOOL-D32 | Phase 10 | Pending |
| TOOL-D33 | Phase 3 | Pending |
| TOOL-D34 | Phase 3 | Pending |
| TOOL-S01 | Phase 7 | Pending |
| TOOL-A01 | Phase 5 | Pending |
| TOOL-A02 | Phase 5 | Pending |
| TOOL-A03 | Phase 5 | Pending |
| TOOL-A04 | Phase 5 | Pending |
| TOOL-A05 | Phase 5 | Pending |
| TOOL-A06 | Phase 5 | Pending |
| TOOL-A07 | Phase 5 | Pending |
| TOOL-A08 | Phase 5 | Pending |
| TOOL-A09 | Phase 5 | Pending |
| TOOL-A10 | Phase 4 | Pending |
| TOOL-A11 | Phase 5 | Pending |
| TOOL-A12 | Phase 5 | Pending |
| TOOL-A13 | Phase 5 | Pending |
| TOOL-A14 | Phase 4 | Pending |
| TOOL-A15 | Phase 4 | Pending |
| TOOL-A16 | Phase 2 | Pending |
| TOOL-A17 | Phase 2 | Pending |
| TOOL-A18 | Phase 2 | Pending |
| TOOL-A19 | Phase 10 | Pending |
| TOOL-A20 | Phase 10 | Pending |
| TOOL-A21 | Phase 10 | Pending |
| TOOL-A22 | Phase 10 | Pending |
| TOOL-A23 | Phase 8 | Pending |
| TOOL-A24 | Phase 8 | Pending |
| TOOL-A25 | Phase 8 | Pending |
| TOOL-A26 | Phase 8 | Pending |
| TOOL-A27 | Phase 10 | Pending |
| TOOL-A28 | Phase 10 | Pending |
| TOOL-H01 | Phase 2 | Pending |
| TOOL-H02 | Phase 2 | Pending |
| TOOL-H03 | Phase 2 | Pending |
| TOOL-H04 | Phase 2 | Pending |
| TOOL-H05 | Phase 2 | Pending |
| TOOL-H06 | Phase 2 | Pending |
| TOOL-H07 | Phase 2 | Pending |
| TOOL-H08 | Phase 2 | Pending |
| TOOL-H09 | Phase 2 | Pending |
| TOOL-H10 | Phase 2 | Pending |
| APP-STATE | Phase 3 | Pending |
| APP-ONBOARD | Phase 7 | Pending |
| APP-PAIR | Phase 3 | Pending |
| APP-OVERVIEW | Phase 7 | Pending |
| APP-SAFEGUARD | Phase 7 | Pending |
| APP-SETTINGS | Phase 7 | Pending |
| APP-LANG | Phase 7 | Pending |
| RD-DESIGN | Phase 7 | Pending |
| BOOT-HELP | Phase 7 | Pending |
| TEL-USAGE | Phase 7 | Pending |
| RD-VAULT | Phase 8 | Pending |
| VAULT-CODEC | Phase 8 | Pending |
| VAULT-EXPORT | Phase 8 | Pending |
| VAULT-IOSAPP | Phase 8 | Pending |
| VAULT-TAB | Phase 8 | Pending |
| VAULT-UNLOCK | Phase 8 | Pending |
| RD-REPLAY | Phase 9 | Pending |
| RD-PLAYBACK | Phase 9 | Pending |
| RD-PLAYBACK-NOPROMPT | Phase 9 | Pending |
| RD-PLAYBACK-FPS | Phase 9 | Pending |
| RD-PLAYBACK-GUARD | Phase 9 | Pending |
| RD-PLAYBACK-CAPS | Phase 9 | Pending |
| RD-TRIGGERS | Phase 10 | Pending |
| RD-MEMORY | Phase 10 | Pending |
| RD-CATALOG | Phase 10 | Pending |
| VOICE-MIC | Phase 11 | Pending |
| VOICE-LOOP | Phase 11 | Pending |
| VOICE-TOOLS | Phase 11 | Pending |
| VOICE-KEY | Phase 11 | Pending |
| VOICE-TRIAL | Phase 11 | Pending |
| VOICE-PRIVACY | Phase 11 | Pending |
| VOICE-SURFACE | Phase 11 | Pending |
| RD-LONGACTION | Phase 11 | Pending |
| STEP-VECTORS | Phase 4 | Pending |
| STEP-PINS | Phase 3 | Pending |
| RD-REMOTE | Phase 3 | Pending |
| BOOT-ALONE | Phase 13 | Pending |
| DIST-SIGN | Phase 14 | Pending |
| DIST-NOT-STORE | Phase 3 | Pending |
| DIST-EXPIRY | Phase 14 | Pending |
| DIST-DOCS | Phase 14 | Pending |
| DIST-SITE | Phase 14 | Pending |
| DIST-DECISION | Phase 14 | Pending |
| DIST-RELEASE | Phase 14 | Pending |

**Coverage:**
- v1 requirements: 190 total
- Mapped to phases: 190
- Unmapped: 0
- By phase: 1 (19), 2 (28), 3 (25), 4 (18), 5 (38), 6 (5), 7 (10), 8 (10), 9 (8), 10 (14), 11 (8), 12 (0), 13 (1), 14 (6)

---
*Requirements defined: 2026-12-28*
*Last updated: 2026-12-28 after initial definition*
