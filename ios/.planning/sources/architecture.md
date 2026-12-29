# FSB on iPhone: an on-phone XCUITest runner, as a second phone kind

Status: the owner approved this plan on 2026-12-28. Nothing has been run on an iPhone. Every claim about device behaviour comes from Apple's documentation and headers, other projects' source, or other people's reports. Phase 1 exists to test them.

Research on 2026-12-28 corrected this document in 38 places, listed as C1 to C38 in [`../research/SUMMARY.md`](../research/SUMMARY.md). Where they differ, the research and [`../REQUIREMENTS.md`](../REQUIREMENTS.md) win. The text below is the plan as the owner approved it.

This is the source document for the iPhone app's planning, as [`android/.planning/sources/architecture.md`](../../../android/.planning/sources/architecture.md) is for Android's. It replaces that document's verdict that iOS has no route without a computer.

## Context

The owner asked how close FSB for Android can get on an iPhone, then asked for a researched plan, and said a paid Apple developer account is available.

The Android planning ruled iOS out in 13 places because no route worked without a computer attached (`android/.planning/sources/architecture.md:123-127`, `android/.planning/research/FEATURES.md:124`). That has changed. Apple's UI-testing engine (XCUITest) can be kept running on the phone itself, started from a Home Screen icon. The open-source iCTRL project does this on iOS 27.2, and two other projects do the same.

The goal: an iPhone pairs with the same `fsb-mcp-server` over Wi-Fi, shows in `list_browsers` as kind `ios`, and answers the same tools with the same snapshot grammar, refs, replies and guardrails as the Android phone. Where iOS forbids something, the plan names the replacement or leaves it out.

## Assumptions the owner accepted with the plan

1. "Paid account" means an Apple Developer Program membership on team `36L722DZ7X`, the team the Safari project already signs with.
2. "As much as we want" means no limit on research and build effort. I did not read it as a budget for paid services or as many test phones.
3. The first user is the owner, on the owner's own iPhone running iOS 27. Sideload only, as on Android. No App Store version.
4. The first setup is a Mac that runs the FSB server and has Xcode, with the iPhone on the same Wi-Fi. Restart with no computer, and Windows or Linux hosts, come later.
5. iOS's own "Automation Running" banner on screen while FSB drives is acceptable.
6. Private Apple calls may be used where public ones cannot do the job, because the app is never submitted to Apple. Each one sits behind a check that names what is missing.
7. The code lives in `ios/` in this repository, tracked with GSD in `ios/.planning/`, under the same rules as `android/AGENTS.md`.
8. No outside library or copied code is assumed. Each candidate is put to the owner when its phase starts.

## How close it gets

The phone surface has 55 live tools (57 names, of which `start_visual_session` and `end_visual_session` are retired). By area:

| Area (tools) | On iPhone |
|---|---|
| Read (6): snapshot, page, text, attribute, DOM snapshot, screenshot | Same grammar and refs. Web pages only as far as accessibility exposes them (Phase 1 decides Phase 12). |
| Pointer (9): clicks, holds, drags | Same, by coordinates. Multi-point paths need a private call. |
| Scroll (5) | Same. Edges are found by "nothing moved"; iOS has no scroll-edge action. |
| Text and controls (9): type, insert, clear, enter, key, focus, select range, check box, select option | Typing is by key events, not by setting the field. Selecting a text range has no API and may be refused. iOS 27 has a typing fault to test. |
| Navigation and tabs (6) | Tabs are apps, as on Android. No system Back: the navigation bar's button, then an edge swipe. iOS 26+ will not list installed apps, so apps are opened by bundle id, from a learned list, or through Spotlight. |
| Task (3), settings (1), memory, guides and logs (4), sessions (2) | Same. |
| Triggers (4) | Same replies; the phone polls instead of receiving events. |
| Capabilities (2) | A different catalogue: links, URL schemes and Shortcuts in place of Android intents. |
| Vault (4) | Same file format and rules. Fills are typed. |

Outside the tools:

| Android | iPhone |
|---|---|
| Pairing by QR over Wi-Fi, pinned certificate | Same |
| USB path (`adb reverse`) | None |
| Guardrail decisions, per-app rules, audit, injection check | Same logic, ported |
| Approval sheet drawn over the app | A notification with Allow and Decline; fallback a screen in the app |
| FSB's own glow and status pill | iOS's banner plus a standing FSB notification. The runner cannot hold a Live Activity. |
| Touch to pause | Not possible. Pause is a notification action and a button in the app. |
| Kill chord | Holding both volume buttons, enforced by iOS. It cannot also delete the pairing; Stop in the notification does. |
| Wake and PIN unlock | Reading while locked may work; unlocking cannot. A locked phone answers `locked`. |
| Privacy screen | Not possible |
| Self-update | Not possible; reinstall |
| Survives a restart | No. After each restart: a disk image mount, an icon tap and the passcode. |
| One APK anyone can install | No ready build can exist. Each person signs it with their own Apple ID (see Distribution). |

## How it is built

```
agent -> fsb-mcp-server (computer) -> wss, Wi-Fi, port 7227 -> FSB Runner (iPhone) -> XCUITest -> any app
                                                                FSB app (iPhone): setup, rules, vault, sessions, voice
```

- **Server.** A second phone kind, `ios`. The phone states its kind in `device:pair` and `device:auth`; an absent kind means `android`, so today's Android app keeps working. The server keeps the kind in a side file (`phone-auth.json` is strict about its keys) and keys the browser as `ios-<id>`. No second protocol and no new tools.
- **`FSBPhoneCore`**, a Swift package that imports only Foundation: envelope, pairing, projector, ref table, verifier, executor, result words, settle, lease, guardrails, visual session, journal, storyboard, vault model and codec. It keeps Android's two seams: a screen source (`ScreenCapture.Source`) and a gesture sink (`GestureSink`). It builds and tests on a Mac with no phone.
- **FSB Runner**, a UI-test bundle inside Xcode's test host, running one test that never returns. It owns everything that touches the screen: the socket to the computer, reading, acting, every guardrail decision, approval notifications, vault fills, stills and triggers. It dials out and never listens on the network.
  - One serial queue for XCUITest calls, with a watchdog that answers the agent before the server's 30 s wait. XCUITest calls cannot be cancelled.
  - Two implementations behind each seam: public API, and a private fast path. Phase 1 measures both.
  - At start it turns off XCTest's screen recording (it has filled phones with 60 to 86 GB) and runs a self-test that reports any missing private call by name.
- **FSB app**, plain SwiftUI: onboarding, QR camera, Overview, Safeguard, Vault, Sessions, Settings, and the microphone for voice.
- **Shared state.** An App Group folder and a shared Keychain group, with Darwin notifications as the change signal, if the runner can be signed with them (Phase 1, S12). Otherwise the runner owns all state and the app talks to it over loopback, as iCTRL's app does. Group ids are derived from the team at build time, never hard-coded, because signing tools rewrite them.
- **The vault stays on the phone.** The runner opens the KDBX file and types the secret itself. Nothing secret crosses the bridge. Entries match an app by an `iosapp://<bundle id>` value beside Android's `androidapp://`, so one vault file serves both phones.
- **Approvals.** While a prompt is open the runner sends no touches at all, so only a person can press Allow. Allow needs an unlocked phone. The answer is bound to the tool, app and ref and used once, as on Android.
- **Voice.** The app records and transcribes; the runner runs the loop and executes each step as the same frame a terminal would send, so every guardrail applies.
- **Runner lifetime**, set by Phase 1 (S1 to S3). Preferred: the automation session opens at the first call and closes after the visual session ends (60 s), so iOS's banner shows only while FSB works. If closing it kills the runner, the banner stays while FSB is on, and the owner turns FSB off from its notification.
- **Keeping Android and iPhone in step.** Shared JSON vectors (snapshots, change reports, guardrail decisions, lease, vault model, storyboard) that both a Kotlin test and the Swift tests must pass. Swift tests also pin the server's waits and close codes by reading `mcp/src`, as ten Android tests do.

## Stack

| Need | Choice | Why |
|---|---|---|
| Language | Swift 6 mode; SwiftUI for the app | This Mac has Swift 6.4.4 and Xcode 27.3 |
| Project | A checked-in `.xcodeproj`, an app target, a UI-test target, two local packages: `FSBPhoneCore` and `FSBAutomation` (imports XCUIAutomation, linked only into the runner) | WebDriverAgent and Maestro both do this; no project generator to approve |
| Runner pattern | `@MainActor func testRun() async throws` awaiting an agent that never finishes; the socket client is an actor; only `Sendable` values cross | XCUI types are main-actor and their calls block it for seconds, so pings stay off it |
| Socket | `NWConnection` with `NWProtocolWebSocket` and a TLS verify block that hashes the leaf certificate | ATS does not apply to Network.framework; URLSession cannot accept a self-signed leaf |
| QR, card scan | `DataScannerViewController`; `RecognizeTextRequest` plus our own card parser | In the SDK; no public card-scanning API exists |
| KDBX | Our own codec on CommonCrypto, CryptoKit and system zlib, with our own ChaCha20 (about 100 lines, RFC 8439 vectors) | FSB's own vault file uses AES-KDF (`android/.../vault/KdbxHeaderCheck.kt:107-108`), so only imports of other apps' files need Argon2. Android uses the `kotpass` library; the Swift options are one-maintainer or GPL |
| Argon2 (imports only) | Vendor the reference C (CC0 or Apache-2.0) | Owner approval needed; until then such imports are refused by name |
| Pictures and video | JPEG for the screenshot on the wire (what Android sends, `mcp/src/tools/screenshots.ts:45-57`); JPEG or HEIC for stills kept on the phone; `AVAssetWriter` for MP4; add-only Photos access | iOS cannot be shown to encode WebP; stills never leave the phone |
| Text | A Node script that turns Android's `strings.xml` (the source) into a String Catalog, with a `--check` mode in CI | No established converter exists |
| Voice loop | Port from the Kotlin sibling to Swift | No JIT for third-party apps; a JavaScript runtime would be a second runtime in a process where concurrency is already delicate |
| Deployment target | iOS 26.0 for both targets; "supported" means checked on a real phone, starting with iOS 27 | One code path for speech and Live Activity buttons; hosted simulators exist for 26 and 27 |
| CI | One job on the `xcode-27` hosted runner (it has Xcode 27.3): `swift test`, `build-for-testing`, a small simulator suite | 15 to 20 minutes a job by WebDriverAgent's own runs; macOS minutes cost about ten times Linux |

Apple's runner template (read in Xcode 27.3 on this Mac) already sets `NSAllowsArbitraryLoads`, `NSLocalNetworkUsageDescription` and `UIBackgroundModes = ["continuous"]`, and grants only `get-task-allow`. Extra keys need an edit after the build and before signing. A connection to a local address needs the Local Network permission; the alert appears only for a foreground app, and a background app with no answer yet is refused silently. So the runner must be in front for its first dial.

## Distribution

- **The owner's phones:** Xcode automatic signing on team `36L722DZ7X`, development profile. Lasts about a year.
- **Everyone else signs it themselves.** A UI-test runner must be development-signed, so no ready build can exist: not the App Store, TestFlight, ad hoc, nor EU notarization (which also requires public APIs only). The release is source, an unsigned IPA and a signing script. A free Apple ID gives 7 days and three app slots (FSB needs two); a paid one gives a year.
- **Never sign for the public with the owner's team.** The Program licence limits development profiles to the owner and Authorized Developers (section 2.1) and bars other distribution to third parties (section 7.6). The cap is 100 iPhones a year, and Apple has closed accounts over it. A few named testers are inside the terms only as Authorized Developers.
- Whether section 7.6 reaches an unsigned IPA published by a Program member was not found either way. iCTRL, UTM and StikDebug publish them openly. This is the owner's call before Phase 14, and not legal advice.

## Setup and restart (as designed; Phase 1 confirms each step)

First time: Developer Mode on; connect to the Mac once by cable and trust it; install both apps from the Mac; switch on Settings > Developer > Enable UI Automation; tap FSB Runner and enter the passcode when iOS asks; allow notifications and local network; scan the QR that `pair_phone` shows.

After each iPhone restart: the developer disk image must be mounted again, then one icon tap and the passcode (iOS asks at the first automation after each start, and it cannot be automated). The Mac mounts the image when it sees the phone. A mount with no computer is Phase 13.

## Roadmap

| # | Phase | Delivers | Exit check |
|---|---|---|---|
| 1 | Device test | Throwaway runner in `ios/spike/`, `MEASUREMENTS.md` with one row per question | Go or no-go on the rows below |
| 2 | Second phone kind | `ios` beside `android` in the server; a scripted iPhone in the server tests | Server tests pass; a scripted client lists as `ios`; Android pairing tests unchanged |
| 3 | Runner and bridge | Xcode project, two packages, build script, pinned TLS, pairing, auth, ping, reconnect, diagnostics, self-test, CI job | The owner's iPhone appears in `list_browsers` and survives lock, app switch and a Wi-Fi change |
| 4 | Read | Screen source, projector, refs, masking, limits, snapshot, text, screenshot, `list_tabs` | Shared vectors pass in Swift and Kotlin; the read bar is met on ten real apps |
| 5 | Act | Gesture sink, typing, settle, change reports, stuck watch, lease, tabs, task tools | Each acting tool passes its device check; no tool is reachable without the supervisor in the path |
| 6 | Guardrails | Decision order, approvals, per-app rules, own-app refusal, one-time-code refusal, injection check, audit, Pause, Stop, lock replies, standing notification | An agent finishes a cross-app task with one approval. Nothing is used outside tests before this phase is done |
| 7 | The app | Onboarding, pairing by QR, Overview, Safeguard, Settings and the `settings` tool, 14 languages, tokens | Screens match the owner's designs; the language check passes |
| 8 | Vault | KDBX codec, key in the Keychain, model, fill, card approval, card scan, import and export | The Android vault file opens on iPhone and back; fills never cross the bridge |
| 9 | Sessions | Journal, stills, playback, MP4 to Photos, the session tools | A recorded session plays back and exports |
| 10 | Remaining tools | Triggers by polling, memory, guides, logs, capabilities as links and Shortcuts | Every tool on the phone surface answers or refuses by name |
| 11 | Voice | Microphone in the app, speech, the loop in the runner, the tool table with iPhone wording, trial | A spoken task runs with no computer |
| 12 | Safari pages | Only if S5 finds web pages thin: a Safari extension reusing `extension/` content scripts. Needs its own research: the app cannot push to an iPhone extension, so it must poll | A page in Safari reads and acts through the extension |
| 13 | Restart with no computer | iOS 27's on-phone pairing and a disk image mount from the app | After a restart, FSB is back with no computer |
| 14 | Install, docs, site, release | Build and sign-it-yourself scripts, READMEs in 14 languages, site page and wording, release workflow | A second person installs and pairs from the docs alone |

Until Phase 7 the pairing code reaches the runner from the Mac at launch. For scale: Android went from its first plan to `android-v0.1.0` in 26 days (2026-12-01 to 2026-12-26), in 14 phases and 85 plans. About 36% of its Kotlin is platform-free logic that ports by translation; the device layer, the screens and the vault codec are new work.

## Phase 1 questions

Each row gets an answer or an explicit "Not checked" in `ios/spike/MEASUREMENTS.md` (layout of `android/.planning/phases/14-voice-autopilot/14-SPIKE.md`). The Android spike measured only fixtures and its phases later failed on a real phone, so every row runs on the owner's iPhone. A simulator run first only shakes out the code.

| # | Question | Bar |
|---|---|---|
| S1 | Does a development-signed runner start from its icon with no cable? From the Mac over Wi-Fi (`xcrun devicectl device process launch`; Appium reports that this fails on iOS 27)? | The icon start works |
| S2 | Does it stay alive and answer through cable removal, app switches, lock and unlock, Low Power Mode and eight hours idle? Does storage grow? | Alive, or a named cause |
| S3 | When is iOS's banner on screen? Can the owner use the phone by hand under it? Can the runner close and reopen the automation session without dying? What does holding both volume buttons do? | Described exactly |
| S4 | Read time and size on ten everyday apps (Settings, Messages, Mail, Maps, App Store, Photos, a SwiftUI app, a cross-platform app, a game, a Safari page), by the public call and by the private one | Median 1 s or less, 90th percentile 2.5 s or less; about 1,000 tokens or fewer after FSB's projection |
| S5 | Is web content in the tree for Safari and for web views inside apps (depth limit 62)? | Yes, or Phase 12 is needed |
| S6 | Do content-keyed refs survive scroll-and-return in a recycled list? | Same ref for the same row |
| S7 | Tap by element and by point, long press, swipe, drag, Home, app switcher, open a link | 20 of 20 each |
| S8 | Typing 40 characters of ASCII, accented, Korean and emoji text into a plain field, a multi-line field, a password field and a web input. Does the iOS 27 fault (only 3 to 4 characters arrive) show? Which fallback works: key taps, paste? | Exact text by at least one method per field |
| S9 | Cost of a screenshot against a full read, as the change signal after an action | Numbers |
| S10 | With the screen locked: what can be read, can the display be woken | Described exactly |
| S11 | Can the runner post a notification with Allow and Decline, and get the answer while another app is in front? | Yes, or approvals move into the app |
| S12 | Can the runner be signed with an App Group and a shared Keychain group, and share a file and a key with the app? | Yes, or the runner owns all state |
| S13 | Does the Local Network alert appear for the runner, and does a socket to the Mac hold for hours with a ping every 25 s after the runner leaves the foreground? | Yes |
| S14 | Battery per hour idle and under a ten-minute scripted loop; heat | Numbers |
| S15 | After a restart: steps and time with the Mac nearby (does it remount with no cable?). Does iOS 27's "Pair with app" row exist and pair? | Steps written down |
| S16 | On iOS 27: the bundle id of the front app when FSB did not open it; opening an app by bundle id (the public call is reported to throw); listing apps (reported empty) | The front app is always known |

Stop rules. If the icon start (S1) or survival (S2) fails, the on-phone route is dead; what remains is a Mac-attached route through Xcode's own device service, a smaller product to bring back to the owner. If S8 fails by every method, stop until Apple fixes typing. If S16 fails, stop: every guardrail is keyed on the app in front. Any other failure changes a later phase, not the decision.

## How the read engine maps

Apple's snapshot gives each element a type, label, value, identifier, placeholder, frame, enabled, selected and focus (`XCUIElementAttributes.h`). A mapper in `FSBAutomation` fills the same `UiNode` shape Android uses (`android/.../project/UiNode.kt`), so the ported grammar needs no change:

| FSB grammar | iPhone source |
|---|---|
| role textbox / `[password]` | TextField, SearchField, TextView / SecureTextField |
| switch, checkbox, radio, slider, progressbar, combobox | Switch and Toggle, CheckBox, RadioButton, Slider, ProgressIndicator and ActivityIndicator, Picker, PickerWheel, PopUpButton, MenuButton |
| button, link, img, text, list | Button, Cell and Key; Link; Image and Icon; StaticText; Table and CollectionView |
| heading | The navigation bar's title |
| regions | Alert, Sheet, Dialog, Popover -> Dialog; TabBar -> Navigation; NavigationBar -> Header; Toolbar -> Footer; the rest -> Main Content |
| `Keyboard: visible` | A Keyboard element in the tree; never listed |
| `Scroll: atTop / atBottom`, the below-line | ScrollBar values where present, else what moved after a swipe |
| clickable | Derived from the type; iOS has no clickable flag |
| visible | Frame inside the viewport (iCTRL's method) |
| ref key | App, identifier, type and label, as on Android, without window id or unique id |
| `App:` and `app://` | Bundle id in place of the package |
| windows | The front app plus the system's own alerts |

## Critical files

New, under `ios/`:

- `ios/AGENTS.md`, `ios/README.md`, `ios/DEVICE-GAP.md` (each check with an ID and a status), `ios/docs/` (including a list of every private call and its fallback), `ios/design/PROVENANCE.md`
- `ios/.planning/` with `sources/architecture.md` (this plan and its evidence), then GSD's own files
- `ios/spike/` (Phase 1 only, with an import ban like `android/spike/check.mjs`)
- `ios/FSB.xcodeproj`, `ios/FSB/` (the app), `ios/FSBRunner/` (the UI-test bundle), `ios/Packages/FSBPhoneCore/`, `ios/Packages/FSBAutomation/`
- `ios/scripts/` (build and sign, interop check, strings to catalog, tool-table wording, token generation)

Changed, outside `ios/`:

- Server kind, about 45 literal sites, 150 to 250 lines plus tests: `mcp/src/types.ts:161`, `mcp/src/browser-routing.ts:18-37,186`, `mcp/src/bridge.ts` (`_attachDevice` at 2572-2630 and about 22 `'android'` comparisons), `mcp/src/lan-listener.ts:296-341`, `mcp/src/phone/adapt.ts:29-31`, `mcp/src/phone/browser-entry.ts:33,128-175` (the package pattern rejects hyphens, which bundle ids may contain), `pairing-end.ts`, `forget-phone.ts`, `call-roster.ts`, `pair-tool.ts`, `phone-prompts.ts`, `mcp/src/tools/browsers.ts:40,237,241`, `mcp/src/agent-bridge.ts:188`, `mcp/src/browser-wake.ts:208,238`, plus the six tracked `mcp/build` files
- Pins to roll in the same change: `tests/extension-ui-locale.test.js:190-200` (hash of `types.ts`), `tests/mcp-native-host-packaging.test.js:1078-1083` (CI needs line)
- Shared vectors: new JSON under `android/app/src/test/resources/vectors/`, one Kotlin test that asserts them, read by the Swift tests through the repo root
- CI: `.github/workflows/ci.yml:293-337` (path filter, an `ios` job, `all-green`), `deploy.yml:8-18` (ignore `ios/**`), new `ios-build.yml` and `ios-app.yml`
- Phase 14: `showcase/angular/src/app/pages/`, `src/index.html:28-52` (the phone redirect), `support-page.component.ts:22-30`, `showcase/server/src/concierge/facts.json:6` and the three checks that expect "no iPhone app", the privacy page, 14 catalogs, a decision record that supersedes 0068, `mcp/README.md`, `mcp/docs/`, root `README*.md`, `AGENTS.md`
- Android planning: mark AF-IOS and the "no untethered route" verdict as superseded, with the date, in `android/.planning/PROJECT.md:31`, `REQUIREMENTS.md:238`, `research/FEATURES.md:124`, `sources/architecture.md:123-127,180`

## Reuse

- The wire protocol, tool names, queue and ownership as they are.
- Kotlin logic to port file by file, with its tests: `act/ActionExecutor.kt`, `act/Verifier.kt`, `act/SettledWait.kt`, `act/StuckWatch.kt`, `act/ResultWords.kt`, `act/TextTarget.kt`, `act/ScrollPaths.kt`, `act/EdgeLoop.kt`, `project/Projector.kt`, `project/RefTable.kt`, `project/Scrollers.kt`, `project/DomProjector.kt`, `safety/*` (all but two files), `session/DriverLease.kt`, `session/CallClass.kt`, `indicator/VisualSession.kt`, `record/SessionJournal.kt`, `record/Storyboard.kt`, `vault/VaultModel.kt`, `vault/KdbxHeaderCheck.kt`, `bridge/*`.
- The two seams: `android/.../project/ScreenCapture.kt` (`Source<N>`) and `android/.../act/GestureSink.kt`.
- `android/scripts/check-lan-interop.mjs` (starts the real TLS listener and hands a real code to a client) and the fake phone in `mcp/test/phone-slot.test.ts`, as models for the iPhone interop check and the scripted iPhone.
- `android/scripts/generate-autopilot-tools.mjs` with an iPhone wording table.
- `android/app/src/main/res/values*/strings.xml` (957 strings, 15 plurals, 14 languages) as the source of the String Catalog.
- `design-system/tokens/*.css` as the source of Swift tokens; `android/design/` HTML as the screen reference.
- `android/app/src/test/resources/kdbx/`, `resources/telemetry/`, `lan-cert-fixture.pem`, `android/spike/fixtures/*.json` as test data.
- `showcase/server/src/trial/contract.js` as the trial contract; the trial and telemetry endpoints have no platform check.
- Team `36L722DZ7X` and the `com.fullselfbrowsing` bundle prefix from the Safari project.
- From iCTRL (Apache-2.0), techniques only unless the owner approves a copy: the never-ending test, self-suspend, the two disablers, the bounded snapshot request, the fast touch path, the key-tap typing fallback, the serial queue with a watchdog.

## Verification

- Swift package: `swift test` in `ios/Packages/FSBPhoneCore`, on this Mac and on the `xcode-27` runner. Shared vectors must pass there and in `./gradlew :app:testDebugUnitTest`.
- Server: `npm --prefix mcp test`, then the full `npm test` chain before a push (four lanes, temp HOME).
- Wire: the iPhone interop check against the real TLS listener (refuses a wrong fingerprint, pairs, re-authenticates, keeps the LAN name, answers diagnostics as `ios`, unpairs).
- Simulator: UI tests that drive Settings and a test page in Safari, for the read and act engines. A simulator pass is not device evidence; it does not enforce Local Network privacy or have the hardware buttons.
- Device: every phase ends with numbered checks on the owner's iPhone, recorded in `ios/DEVICE-GAP.md` with ID and status. One device plan at a time.
- End to end: Claude Code with the FSB MCP server pairs the iPhone (`pair_phone`), lists it (`list_browsers`), reads a screen (`get_page_snapshot` with `browser: "ios"`), taps, types and finishes a task, with one approval on the phone.

## Risks

| Risk | What the plan does |
|---|---|
| Apple changes a private call or the disk image mount in a point release (the mount broke at iOS 26.4 and changed twice in December 2026) | Start-up self-test that names what is missing; a public-API mode behind the same seams; the README lists the iOS versions checked on a phone |
| Typing on iOS 27 | S8; three methods; every fill is read back |
| The banner is on all the time | S3; open the session only while working, else an on and off switch |
| After a restart the phone needs a computer | Phase 13, on iOS 27's on-phone pairing |
| Web pages read thin | S5 decides Phase 12 |
| A hung XCUITest call cannot be cancelled | Serial queue, watchdog, refusal of calls to apps that left the screen. A dead runner needs an icon tap |
| No ready build for other people | Sign-it-yourself only; the owner's team never signs for the public |
| Kotlin and Swift drift apart | Shared vectors and source pins in CI |
| An agent that can touch every app on a personal phone | Guardrails ship in Phase 6, before any use outside tests; the runner only dials out |
| Apps with bot detection may challenge automated touches | Cannot be fixed; documented |
| Older relay processes drop unknown kinds | Tested in Phase 2 |

## First steps

1. Scaffolding, no phone needed: `ios/.planning/sources/architecture.md` from this plan, `ios/AGENTS.md`, a row in the root `AGENTS.md` table, the dated "superseded" notes in the Android planning files. Then `/gsd-new-project --auto @.planning/sources/architecture.md` from `ios/`, with Android's settings (mode yolo, discuss, auto-advance, standard granularity, no parallel plans, deep code review). Planning docs are committed on this branch; nothing is pushed until asked.
2. Phase 1, Mac half: download the iOS simulator runtime (`xcodebuild -downloadPlatform iOS`, about 8 GB; 126 GB free), build the spike runner, run it on a simulator.
3. Phase 1, phone half, which needs the owner: the iPhone's model and iOS version; Developer Mode on; one cable connection to this Mac; present for the passcode and Local Network prompts. Nothing is installed on the phone until the owner says it is connected and ready.
4. Write `MEASUREMENTS.md`, give a go or no-go, and stop for the owner's decision before Phase 2.

## Appendix: evidence (skip on a first read)

### Android planning history

- 145 requirements, 14 phases, 85 plans, 65 quick tasks. The old verdict claimed three things (`sources/architecture.md:125`): a host tunnel is needed on iOS 27 (true for the disk image mount only), re-signing every 7 days on a free Apple ID (true; a paid account gives a year), and the runner dies when the phone locks (iCTRL reports it survives; S2 tests it).
- Lessons: the Android spike measured no phone, and the first real phone tour (2026-12-16) found the snapshot, scrolling, gesture waits and verification wrong after their phases were marked done. Safety rails ship with the first usable release. Start as another browser kind; a separate phone mode was built and undone. Phone state has its own pairing file. Never retry a gesture after a dropped socket, never use index refs, never tap the nearest node on a miss. A gate must freeze every tool, coordinate taps included. Never run two device plans at once.
- Owner decisions that also bind an iPhone: no second agent protocol; the loopback hub stays loopback-only; raw secrets never cross the bridge; sideload only; no relay; one agent at a time; voice is the only autopilot on the phone; every app Auto out of the box, authenticator apps Off; ask before adding a library; never touch the owner's phone unless asked.
- GSD resolves to the root `.planning` unless `ios/.planning/` exists first. `DEVICE-GAP.md` on Android has no status field, so open checks cannot be counted.

### The wire contract (`mcp/src/phone`, `mcp/src/bridge.ts`, `android/.../bridge`)

- QR: `{v, purpose: fsb-device-lan, token, exp (60 s), dial: wss://<private ipv4>:7227, fp}` (`mcp/src/phone/pair-qr.ts:15-31,103-123`). The phone pins the leaf certificate by SHA-256 and ignores the hostname.
- First socket: `device:pair {token}` -> `device:paired {deviceId, secret, expiresAt}` (60 days). Later sockets: header `Origin: fsb-device://<deviceId>` and first frame `device:auth {secret, origin, name?}`. Close 1008 "Pairing ended" means stop.
- `mcp:ping` every 25 s; the server drops the phone after 90 s. Backoff 2, 4, 8, 16, 30 s. `device:lan-name {}` returns a `.local` name for finding the computer again.
- Requests `{id, type, payload, device, client?, agentId?}`; answers `{id, type: "mcp:result", payload: {success, errorCode?, error?, recoveryHint?}}`. Most actions are `mcp:execute-action {tool, params, visualSession}` (30 s). Unprompted frames: `device:interruption`, `device:unpaired`.
- The phone, not the server, enforces refs, the 120 s lease, app access, approvals and interruptions.
- No kind travels on the wire today, and `mcp:get-diagnostics` must answer `kind: "android"` (`mcp/src/phone/browser-entry.ts:128-175`).

### What the Android engine produces

- Header (`project/Projector.kt:88-98`): `# <label>`, then `> App | Activity | Scroll | Keyboard | Viewport | Focus`, inside `<<untrusted-content>>` marks. Regions in order: Dialog, Navigation, Header, Main Content, Sidebar, Footer. Element line: `` `eN: role "name" [flags] = "value"` ``. Flags in order: disabled, checked, selected, password, scrollable.
- Limits: 150 elements (max 250), 12,000 characters (max 32,000), 4,096 nodes kept, 16,384 looked at.
- Refs are keyed by content and keep counting up (`project/RefTable.kt`); a live node must still match before acting, else `refStale`. `Verifier` parses the snapshot text back to build `change_report`, so Swift output must match exactly.
- Settle (`act/SettledWait.kt:70-85`): up to 1 s for a first change (2 s for app switches), 150 ms of quiet, 3 s cap, a full read every 100 ms. An iPhone read is slower, so it needs a cheaper change signal (S9).
- About 3,000 lines in `project/` and `act/` have no Android imports. No on-device read timing exists in the repo, so there is no speed baseline to copy.

### Guardrails, vault, indicator, recording

- Decision order (`safety/SafetySupervisor.kt:34-118`): absent tool, stopped, injection, paused, prompt already open, approved match, Advanced Protection, locked, pairing lost, app Off or Ask, one-time-code field, then effect.
- Approval (`safety/ConfirmationGate.kt:124-173`): one prompt at a time, 20 s, the call held open, bound to tool, app and ref, used once; Allow is dead for 700 ms; cards and capabilities get 40 s. The effect classifier is an English word list (`safety/EffectClassifier.kt`). Port what is on `main` when Phase 6 starts.
- Vault: KDBX 4.0 under a random key wrapped by a hardware key usable only while unlocked. Logins fill with no prompt, cards ask, one-time codes are never filled.
- `indicator/VisualSession.kt` is a pure state machine (leaves 18 s after the last action, ends at 60 s). Recording: stills at the first action, 900 ms after each action, and before an action when the screen changed; journal `fsb-phone-session/v1` with `source.device`, which needs an `ios` value.
- Richest tests to turn into shared vectors: VaultModelTest, VaultFieldRulesTest, KdbxHeaderCheckTest, SafetySupervisorTest, AppAccessTest, DriverLeaseTest, CallClassTest, VisualSessionTest, InjectionHookTest, StoryboardTest.

### Sizing

- Kotlin: about 62,900 lines; 59% in files using Android APIs, 19% JVM-only, 17% pure, 4% Compose-only; 51,224 test lines. UI: 90 files, 23,500 lines (onboarding 6,446, settings 5,897, vault 4,927).
- Voice: cloud Whisper for speech, a cloud chat model for the loop, 100 steps, 600 s; `autopilot/` and `voice/` are 4,942 lines, 77% with no Android import. `settings` tool: 21 keys, 5 agent-writable.
- Site and docs: the `/android` page is about 50 translation units in each of 14 catalogs; `tests/showcase-android-page.test.js:237-250` pins the redirect that sends iPhones to `/android`.

### XCUITest on a real iPhone (web research; [A] Apple, [M] maintainers, [S] several reports, [1] one report)

- Banner: drawn by the system when XCTest turns automation mode on; cannot be hidden [M]; not in screenshots [M]; tied to the session, not the process: one product closes the session after 60 s idle and its banner shows only during tasks [1]. The phone stays usable by hand [M][1].
- Holding both volume buttons ends the XCTest session [M].
- iOS asks for the passcode at the first automation after each start, and entry cannot be automated [A][S]. Face ID has no API [M].
- `testmanagerd` exists only while the developer disk image is mounted [1]. The mount is lost at restart on iOS 17 to 26.3 [S]; on 26.4+ and 27 it is a cryptex installed over a tunnel with a fresh Apple signing ticket each time, so internet is needed [1]. iOS 27 added on-phone pairing ("Pair with app"), reported working on 27.2.1 and failing on an iPhone 11 with 27.0.1 [S]; Apple documentation not found.
- Launch: Appium disabled the `devicectl` path on iOS 27 because the runner fails to background itself [M]. iCTRL starts from the icon and suspends itself; one user confirmed on 27.2.1 [1].
- Typing: every XCTest text call attaches a hardware keyboard, hiding the on-screen one [M]. Forum thread 849249: on physical iOS 27.0 and 27.0.1 only 3 to 4 characters arrive, 16 of 16; no Apple reply; no fix in the Xcode 27.2 or 27.3 notes [A]. Later, maintainers could not reproduce on iPhone 27.2 [M], and one user typed CJK on 27.2.1 [1]. Tapping key elements works [M]; paste is unverified on a phone.
- Snapshots: depth 50 by default, 62 at most; web content only as far as ARIA exposes it [M].
- XCTest records the screen during every UI test; leftovers reached 60 to 86 GB on iOS 27.2 until disabled [M]. A `testmanagerd` crash shows as a 60 s stall [M]. Battery and heat: not found.
- A runner signed with a distribution profile installs but never launches [1].

### iCTRL v1.98.26 (source read, nothing built)

- Stock XCTRunner host with one nested `.xctest`; one test that never returns; bundled XC* frameworks deleted so it binds to the phone's own copy; private `-[UIApplication suspend]` once listening; runs for hours.
- It never turns automation mode off. All its controls are notification actions, and the owner uses the phone by hand while it runs.
- Locked: reads work with the display off, screenshots are black, taps are dead.
- Read: a private bounded snapshot request (median 416 ms); public `snapshot()` is the fallback under a 2 s budget. No enabled, selected or focused state is emitted. OCR when the tree is thin.
- iOS 27: no pid-to-bundle-id lookup, so it probes known apps; `activate()` throws, so launch uses a private call; app listing has been empty since iOS 26.
- Act: private touch records (tap 50 ms); a public coordinate mode exists. `XCUIElement.tap()` is avoided (about 4 s of settling). Calls against an app that left the screen block about 16 s each.
- Hung calls: serial queue, 6 s or 15 s watchdog, breaker, a separate lane for reset. Issue #14 still hung for 8 minutes.
- Its app mounts the disk image on the phone with a 215 MB Rust library, the LocalDevVPN app, a pairing file made on a computer, and a third-party mirror of Apple's image files.
- Size: the runner folder is about 19,200 lines; the part that cannot be avoided is 2,000 to 2,500.

### Signing, distribution and companion-app APIs

- Only development profiles allow `get-task-allow` [A]. Paid: up to 100 iPhones per membership year, slots free only at renewal [A]. Free: 10 App IDs, 3 apps per device, 7 days [A]; App Groups and Keychain Sharing are available, Push and Time Sensitive Notifications are not.
- Program licence of 2026-10-29: section 2.1 (development profiles for the owner and Authorized Developers), 3.3.1(A) (no private APIs, scoped to submitted or ad hoc apps), 7.6 (no other distribution to third parties). Accounts were closed over selling device slots (2011-2012) and in an August 2025 wave. No enforcement against XCUITest tools was found.
- EU notarization applies guideline 2.5.1 (public APIs only). No regulator has opened a supported route for a cross-app agent.
- Live Activities: 8 hours, foreground start unless by intent or push; a runner cannot embed the extension one needs. Notifications: `.authenticationRequired` runs only on an unlocked phone. Starting the microphone from the background is contested; `AudioRecordingIntent` with a Live Activity worked in one device test on iOS 26.6.1.
- Loopback is outside the Local Network rules; a suspended app's listener stops serving, so the runner is the natural server if loopback is used.
- Safari extension on iPhone: "You can't send messages from a containing iOS app to your web extension's JavaScript scripts" [A]; the background script's lifetime is unreliable.

### This Mac (checked 2026-12-28)

- Xcode 27.3 (27C47), Swift 6.4.4, iPhoneOS 27.3 SDK. No simulator runtime installed. No iPhone known to `devicectl`. One code-signing identity. 126 GB free. No Xcode job in CI today.
- `devicectl` can install, launch with environment variables, post notifications, capture and restart. It cannot tap or type.

### Sources

- Apple: developer.apple.com/forums/thread/849249; Xcode 27.2 and 27.3 release notes; documentation/xcode/interacting-with-your-app-in-device-hub; technotes/tn3179-understanding-local-network-privacy; security/preventing-insecure-network-connections; activitykit/displaying-live-data-with-live-activities; usernotifications/unnotificationactionoptions; appintents/audiorecordingintent; safariservices/messaging-between-the-app-and-javascript-in-a-safari-web-extension; support/terms/apple-developer-program-license-agreement; support/compare-memberships; help/account/devices/devices-overview; app-store/review/guidelines.
- Appium and WebDriverAgent: appium.github.io/appium-xcuitest-driver (troubleshooting, run-preinstalled-wda, element-lookup, settings); github.com/appium/appium issues 23140, 23139, 22636, 18853, 15898; appium-xcuitest-driver 3140, 3164; WebDriverAgent 902, 826, 822, 1266.
- Projects: github.com/OpenMinis/iCTRL (README, source, issues 2, 13, 14, 16, 18, 19); github.com/JosssphZhou/poki; github.com/StephenDev0/StikDebug; github.com/doronz88/pymobiledevice3; github.com/droidrun/ios-autopilot/pull/21; github.com/mobile-dev-inc/Maestro; github.com/swiftlang/swift-build; github.com/actions/runner-images; github.com/shadone/KDBXKit; github.com/P-H-C/phc-winner-argon2; docs.sidestore.io; docs.getutm.app/installation/ios.
