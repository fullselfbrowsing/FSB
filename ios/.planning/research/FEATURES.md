# Feature Research

**Domain:** FSB for iPhone, the iPhone twin of FSB for Android: an on-phone XCUITest runner plus a SwiftUI app, as a second phone kind (`ios`) on the existing `fsb-mcp-server`
**Researched:** 2026-12-28
**Confidence:** HIGH for the mapping against the approved plan and against the Android code read in this pass (the 137 requirements, the 57 tool names, the reply codes, the settings keys, the vault's export format). MEDIUM for iOS behaviour, all of which comes from the plan's appendix or from platform knowledge and was not checked again against Apple's pages. LOW for every item marked "proposed" or "not in the source".

Nothing has been run on an iPhone. Every iPhone mechanism in this file is the plan's design or a proposal, and is written as such. Phase 1 exists to test them.

This file maps a fixed set. The target is parity with FSB for Android wherever iOS allows it. It does not invent a smaller product, and it does not repeat the platform research in `sources/architecture.md` ("the plan" below).

## How to read this file

### Five labels for a mapping

| Label | Means |
|---|---|
| same | The Android requirement's text carries over with at most the platform's noun swapped (bundle id for package). The code is the server's, a port of platform-free Kotlin, or the same primitive behind one of the two seams. |
| different mechanism | The outcome carries over and the plan names one iPhone route, but the route changes something the owner or the agent can notice. The requirement must be reworded. |
| decided by Phase 1 | The plan names two or more routes, or says the feature may be refused, and a named question (S1 to S16) picks. |
| not possible | iOS has no route. The row gives the reason, its source, and what takes its place. |
| no iPhone subject | A rule about Google's or Android's policy, or about the Android app's own history. There is nothing to port. The iPhone counterpart, if one exists, is named. |

The brief asked for four labels. The fifth is added because ten Android requirements are not blocked by iOS: they have nothing on an iPhone to be about. Counting them as "not possible" would overstate what iOS forbids.

Every row also rests on the plan's four stop rules: S1 (start from the icon), S2 (survival), S8 (typing) and S16 (the app in front). S12 (shared storage) decides where every piece of shared state lives. These five are not repeated in each row. A row is labelled "decided by Phase 1" only when a question changes what that one requirement says.

### Categories

| Category | Means | When |
|---|---|---|
| Table stakes | Needed for the first usable release: the owner pairs from the app and an agent finishes a cross-app task with one approval. | Plan phases 1 to 7 |
| Parity layer | Required in this milestone, after the first usable release. Not optional and not a later version. | Plan phases 8 to 11, 13 and 14 |
| Differentiator | What the iPhone gains or loses against the Android phone. | With the feature it belongs to |
| Anti-feature | Deliberately not built. Each has a reason. | Never |

"First use outside tests" comes one phase earlier, after the guardrails of plan phase 6, with the pairing code handed to the runner from the Mac.

### Complexity

- **small**: a port of platform-free Kotlin with its tests, or a wording table.
- **medium**: new Swift against a documented API, or a port that needs a new source for its data.
- **large**: it waits on a Phase 1 answer, needs a private call with a fallback, or needs a screen that has no Android design to copy.

## The count

Android wrote 145 requirements and has 137 in scope. The eight dropped with the remote phone on 2026-12-15 are dropped here too (see AF-REMOTE).

| Family | In scope | same | different mechanism | decided by Phase 1 | not possible | no iPhone subject |
|---|---|---|---|---|---|---|
| Contract (`TS-`) | 32 | 17 | 6 | 3 | 3 | 3 |
| One server (`OS-`) | 11 | 9 | 0 | 0 | 0 | 2 |
| Required product surfaces (`RD-`) | 22 | 11 | 6 | 0 | 1 | 4 |
| Direct tools (`TOOL-D`) | 34 | 23 | 6 | 3 | 1 | 1 |
| Adapted tools (`TOOL-A`) | 28 | 16 | 7 | 5 | 0 | 0 |
| Hidden tools (`TOOL-H`) | 10 | 10 | 0 | 0 | 0 | 0 |
| **All** | **137** | **86** | **25** | **11** | **5** | **10** |

Of the 86 "same", 15 are refusals the server already makes for any phone before anything is sent (the ten hidden tools, the three task-runner tools and the two replay tools), and 2 are the retired visual-session names, which the phone answers with `TOOL_REMOVED`. So 69 requirements carry over as working behaviour with no change of route.

## Android requirements mapped

One row for each family that maps the same way. Each ID appears once. The last column names the Phase 1 question that confirms or decides the row.

| Android IDs | Count | On iPhone | iPhone mechanism, as designed | Check |
|---|---|---|---|---|
| TS-ENVELOPE, TS-PING | 2 | same | Port of `bridge/*`: the `{id, type, payload}` envelope, a ping every 25 s, backoff from 2 s to 30 s, no replay of a gesture. The one addition is the kind in `device:pair` and `device:auth`. | S13 |
| TS-TOOL-SURFACE, TS-QUEUE-OWNERSHIP, TS-DEFECTS, TS-BRIDGE | 4 | same | The server's own. An iPhone is one more slot, and the runner mints window handles in the tab shape. | none |
| TS-GRAMMAR, TS-DISPATCH-FIELDS, TS-PASSWORD-MASK, TS-DATAMARK, TS-STUCK | 5 | same | Ported `Projector`, masks, data marks and `StuckWatch`. A mapper fills the same `UiNode`. The defaults are those in the code today, 150 elements and 12,000 characters; the requirement's 80 is an older figure. The header's `Activity` field has no iPhone source yet (see Gaps). | S4, S5 |
| TS-QR, TS-LAN | 2 | same | The Wi-Fi listener on 7227, a pinned leaf certificate, a code that works once and lasts 60 s, a binding of 60 days. It is the iPhone's only path. | S13 |
| TS-RECORDER, TS-NORETAIN | 2 | same | Ported `SessionJournal`. Its `source.device` gains the value `ios`. | none |
| TS-OTP, TS-CONSENT | 2 | same | The one-time-code refusal is ported. The onboarding's Allow step is the consent, with iPhone wording: Wi-Fi only, and how to stop on an iPhone. | none |
| TS-REFS | 1 | different mechanism | Ported `RefTable`. The key is app, identifier, type and label. iOS gives no window id and no unique id, so "uniqueId wins when present" does not carry. A miss still answers `refStale` and sends no gesture. | S6 |
| TS-SCREENSHOT | 1 | different mechanism | The four fallback triggers are ported. The capture is XCTest's screenshot, scaled and sent as JPEG. iOS has no window flag that refuses a capture, so the "secure window" error has no source; FSB's own refusals stay. An iPhone shows one app at a time, so "painted black beside another app" has no subject. iOS's banner is not in the picture. | S9, S10 |
| TS-SERVICE | 1 | different mechanism | FSB Runner: a UI-test bundle in Xcode's test host, running one test that never returns, with a screen source and a gesture sink behind Android's two seams. Deployment target iOS 26.0. | S1, S2 |
| TS-NOGO | 1 | different mechanism | `AppAccess` and `SensitiveApps` are ported: every app Auto out of the box, authenticator apps Off, `app_off` and `app_ask`. Three inputs change. The app rows come from a list learned from use. Authenticator apps are known by bundle id, or by name once the app has been seen. The two system rows have no direct twin: iOS has no package installer, and the permission screen's nearest twin is the system's own alerts (see Gaps). | S16 |
| TS-SELF-DISABLE | 1 | different mechanism | The ported supervisor decides the same causes. The act differs: a stop deletes the pairing and ends the automation session, and FSB comes back by the runner's icon, not by a settings switch. A locked phone answers `locked` and keeps its pairing. The plan names no iPhone twin for Advanced Protection (see Gaps). | S3, S10 |
| TS-KILL | 1 | different mechanism | Holding both volume buttons ends the XCTest session, and iOS enforces it. It cannot delete the pairing. Stop in FSB's notification and in the app deletes the pairing and ends the session. | S3, S11 |
| TS-VERIFY | 1 | decided by Phase 1 (S9, with S4) | `hadEffect` and `change_report` come from the ported `Verifier` unchanged. The settle wait does not carry: Android reads the whole screen every 100 ms, and an iPhone read is expected to be slower than that. S9 picks the cheaper change signal and S4 sets the timings. | S9, S4 |
| TS-GATES | 1 | decided by Phase 1 (S11) | The gate is ported: one prompt at a time, bound to tool, app and ref, used once, no argument the model can set. While a prompt is open the runner sends no touches at all. S11 decides the surface: a notification with Allow and Decline, or a screen in the FSB app. | S11 |
| TS-INDICATOR | 1 | decided by Phase 1 (S3) | iOS's own Automation Running banner plus a standing FSB notification. S3 decides whether the banner follows the visual session or stays up while FSB is on. FSB's own pill, glow, dock position and overlay motion are not possible: an iPhone app cannot draw over another app (PROJECT.md, Out of Scope). | S3, S11 |
| TS-NEARBY | 1 | not possible | The cable path: iOS has no equivalent of `adb reverse` (PROJECT.md, Out of Scope; the plan, "Outside the tools"). In its place: install from the Mac by the build and sign script, and pairing over Wi-Fi only. The exit task, a cross-app task over stdio, carries. | none |
| TS-PAUSE | 1 | not possible | iOS does not report the owner's touches to the runner (PROJECT.md, Out of Scope). In its place: Pause as a notification action and a button in the app, with the ported latch and the same `paused` reply. | S11 |
| TS-VISIBILITY | 1 | not possible | Installed apps cannot be listed since iOS 26 (PROJECT.md, Context; the plan's appendix on iCTRL). In its place: a per-app list learned from use. S16 tests the listing once more. | S16 |
| TS-REPO, TS-NOT-TOOL, TS-SDK-PIN | 3 | no iPhone subject | A rule about the repository the Android app came from, a Play enforcement flag, and a server pin already superseded. Counterpart of the second: development signing only, checked at build. | none |
| OS-NOFLAG, OS-SLOT, OS-LIST, OS-REFUSE, OS-ADAPT, OS-PAIR, OS-LAN-START, OS-RELAY, OS-PHONE | 9 | same | The server's own. The slot's kind is `ios` and its key `ios-<id>`; `browser: "ios"` routes to it; `list_browsers` and `mcp:get-diagnostics` carry kind `ios`; the link is always Wi-Fi; an absent kind means `android`. `press_key` with `recents` is the app switcher. | S7, S16 |
| OS-BASE, OS-DIFF | 2 | no iPhone subject | Records of how the server was vendored into the Android app's old repository. Counterpart: adding `ios` leaves browser and Android behaviour unchanged (the plan's Phase 2 exit check). | none |
| RD-DESIGN, RD-REMOTE, RD-LONGACTION, RD-MEMORY, RD-REPLAY, RD-CLASSIFIER, RD-DATAMARK | 7 | same | FSB's tokens, generated from `design-system/tokens/*.css`. No remote phone. The three task-runner tools stay refused. Memory is keyed by bundle id; the store ports, and the dozen guides are new text for iPhone apps. Session reads, the injection check and the data marks are ported. | S12 |
| RD-PLAYBACK, RD-PLAYBACK-FPS, RD-PLAYBACK-GUARD, RD-PLAYBACK-CAPS | 4 | same | Ported `Storyboard`, slates and caps, with a SwiftUI player. Stills are JPEG or HEIC, so the byte caps are derived again. The 30 fps figure is measured on a real iPhone. | S9, S12 |
| RD-SPIKE | 1 | different mechanism | The Phase 1 device test: a throwaway runner in `ios/spike/` and `MEASUREMENTS.md` with a row for each of S1 to S16, on the owner's iPhone, with an import ban like `android/spike/check.mjs`. | S1 to S16 |
| RD-FGS | 1 | different mechanism | The socket lives in the runner, the process that stays alive. iOS has no foreground-service type to choose. | S2, S13 |
| RD-VAULT | 1 | different mechanism | The same KDBX file, rules and four tools. The key is in the Keychain and usable only while the phone is unlocked. The runner opens the file and types the secret by key events; nothing is set into a field. Entries match an app by `iosapp://<bundle id>` beside `androidapp://`. | S8, S12 |
| RD-TRIGGERS | 1 | different mechanism | The same four tools and replies. iOS gives the runner no stream of screen events, so the runner polls: it reads the watched element on a timer while its app is in front. The condition engine is ported. | S4, S14 |
| RD-CATALOG | 1 | different mechanism | The same descriptor shape and two tools. The catalogue is links, URL schemes and Shortcuts in place of intents, deep links, app shortcuts and RemoteInput. | S7 |
| RD-PLAYBACK-NOPROMPT | 1 | different mechanism | Stills come from XCTest's screenshot call in the runner, which asks nothing. XCTest's own screen recording is turned off at start. | S9 |
| RD-RELEASE | 1 | not possible | A UI-test runner must be development-signed, so no ready signed build can exist: not the App Store, TestFlight, ad hoc, nor EU notarization (the plan, Distribution). In its place: source, a signing script and, if the owner decides so before plan phase 14, an unsigned IPA. | none |
| RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION | 4 | no iPhone subject | Rules about Google's channels. Counterparts in the iPhone's own distribution requirements: the build and sign script as the documented install, with its real costs; Apple's signing limits taken from Apple's pages and not hard-coded; a decision record, superseding 0068, on why no Apple channel can carry the app. | none |
| TOOL-D02, TOOL-D03, TOOL-D05, TOOL-D06, TOOL-D07, TOOL-D12 | 6 | same | Taps, a drag and a swipe by coordinates, and a tap that is then verified. The gesture sink sends them. | S7 |
| TOOL-D18, TOOL-D19, TOOL-D20, TOOL-D21 | 4 | same | The four reads, from the screen source. | S4, S5 |
| TOOL-D22, TOOL-D23, TOOL-D24, TOOL-D25, TOOL-D26, TOOL-D27, TOOL-D30, TOOL-D31, TOOL-D32 | 9 | same | Guides, task ends, session reads, logs and memory: ported stores, keyed by bundle id. | S12 |
| TOOL-D28, TOOL-D29 | 2 | same | The two replay tools. The server refuses them for any phone and sends nothing. | none |
| TOOL-D33, TOOL-D34 | 2 | same | The two retired visual-session names. The runner answers `TOOL_REMOVED`, as the Android app does. | none |
| TOOL-D01, TOOL-D04 | 2 | different mechanism | iOS has no click or long-click action to try first. The tap or hold goes to the centre of the element's frame by coordinates, so the element must be on screen. | S7 |
| TOOL-D11, TOOL-D13, TOOL-D15, TOOL-D16 | 4 | different mechanism | No editor action, no focus action, no scroll action and no system Back. In their place: a Return key event, a tap on a text field, a swipe, and the navigation bar's back button followed by an edge swipe. | S7, S8 |
| TOOL-D08, TOOL-D09, TOOL-D10 | 3 | decided by Phase 1 (S8) | Typing, clearing and inserting are by key events, taps on the on-screen keys, or paste. S8 says which of the three work on iOS 27 and in what order. | S8 |
| TOOL-D14 | 1 | not possible | Selecting a text range has no API (the plan, "How close it gets"). The tool is refused by name. | none |
| TOOL-D17 | 1 | no iPhone subject | The separate `back` tool was removed from the server in Android's Phase 10. `go_back` covers it. | none |
| TOOL-A02, TOOL-A05, TOOL-A06, TOOL-A07, TOOL-A13, TOOL-A14, TOOL-A15 | 7 | same | A drag between two elements, a long press, the two scroll-to-end loops, Home for `close_tab`, the DOM projection and the screenshot tool's contract. | S7, S9 |
| TOOL-A16, TOOL-A17, TOOL-A18 | 3 | same | The task runner. Refused on every phone, never faked. | none |
| TOOL-A20, TOOL-A21, TOOL-A22, TOOL-A23, TOOL-A25, TOOL-A27 | 6 | same | Trigger state reads, the two vault lists and the capability search: ported logic over state the runner holds. | S12 |
| TOOL-A01 | 1 | different mechanism | A path of several points needs a private touch call. With that call missing the tool is refused by name. | S7 |
| TOOL-A03 | 1 | different mechanism | Another key set: Home, the app switcher, Return and text keys. Back takes `go_back`'s route. | S7 |
| TOOL-A04 | 1 | different mechanism | Menus, sheets and picker wheels in place of a spinner's window. | S7 |
| TOOL-A08 | 1 | different mechanism | No show-on-screen action. Swipes toward the element's frame. | S6, S7 |
| TOOL-A09 | 1 | different mechanism | A link handed to iOS, in place of an intent. | S7, S16 |
| TOOL-A19 | 1 | different mechanism | The watch is polled (RD-TRIGGERS). | S4, S14 |
| TOOL-A24 | 1 | different mechanism | The login is typed by the runner and read back, not set. | S8, S12 |
| TOOL-A10, TOOL-A11, TOOL-A12 | 3 | decided by Phase 1 (S16) | Listing, opening and switching apps. S16 says whether the public call opens an app or a private one must, whether the app in front is always known, and whether any list of apps exists. | S16 |
| TOOL-A26, TOOL-A28 | 2 | decided by Phase 1 (S11) | Every call asks the owner first. S11 decides where the owner answers. The fill is typed; the capability is a link, a URL scheme or a Shortcut. | S11, S8 |
| TOOL-H01, TOOL-H02, TOOL-H03, TOOL-H04, TOOL-H05, TOOL-H06, TOOL-H07, TOOL-H08, TOOL-H09, TOOL-H10 | 10 | same | Refused by the server with `TOOL_NOT_ON_PHONE` and a hint, with nothing sent. Phase 12, if it is built, would be the first time any of them could mean something on an iPhone, and it is out of scope until S5 says so. | none |

## The 55 live tools on an iPhone

The tool list has 57 names for a phone. Two are retired. The 55 live ones are below, in the plan's twelve areas (6, 9, 5, 9, 6, 3, 1, 4, 2, 4, 2, 4).

The plan names one reply of its own, `locked`. The ported logic brings Android's other codes with it. Where a row gives a reply for a case Android does not have, it is my proposal, chosen from the codes the Android app already sends so that no new word is needed. Each of those is a requirements decision.

Replies that any tool can give, as on Android, and are not repeated in the rows: `refStale`, `selector_not_ref`, `invalid_arguments`, `phone_in_use`, `locked`, `paused` (for a call that changes the screen), `confirmation_pending`, `self_disabled`, `pairing_lost`, `app_off`, `app_ask`, `own_app`, `screen_unsure`, `screen_injection`, `stuck`, `force-stop` and, from the server, `device_disconnected`.

| Tool | Android ID | iPhone mechanism, as designed | When it cannot work | Check |
|---|---|---|---|---|
| `get_page_snapshot` | D18 | One read of the front app plus the system's own alerts: a bounded private request first, the public snapshot under a time budget as the fallback. Mapped to `UiNode` and projected by the ported `Projector`. | `observation_unavailable` with an FSB screen in front; `not-ready` when the read does not come back before the watchdog | S4, S5, S6 |
| `read_page` | D19 | The same read, as the text walk. | As `get_page_snapshot` | S4, S5 |
| `get_text` | D20 | The label and value of the element the ref names. | The common replies | S6 |
| `get_attribute` | D21 | Android's attribute names, answered from iOS fields: `text` and `contentDescription` from the label, `value`, `hint` from the placeholder, `resourceId` from the identifier, `className` from the element type, `checked`, `enabled`, `disabled`, `selected`, and `clickable` derived from the type. Never a password value. | `attribute_unavailable` for any other name | none |
| `get_dom_snapshot` | A14 | Ported `DomProjector` over the same nodes, with delta encoding and the advertised cap. | As `get_page_snapshot` | S4 |
| `capture_screenshot` | A15 | XCTest's screenshot, scaled to 720 or 1080 px on the short edge, sent as JPEG. `region` and `element` crop it. `full_page` and another device return the screen with a warning, as on Android. | `capture_refused` (a password or code on screen, an FSB screen, an app set to Off or Ask, more on screen than was read); the three screenshot argument codes | S9, S10 |
| `click` | D01 | Resolve the ref, check that the live element still matches, tap the centre of its frame. `text` goes through the ported `TextTarget`. | `text_not_found`, `text_ambiguous`; `not-ready` when the frame is off screen; `gesture_unconfirmed` when the call does not come back before the watchdog | S7 |
| `double_click` | D02 | Two taps at the centre of the frame. | As `click` | S7 |
| `double_click_at` | D03 | Two taps at the point. | The common replies | S7 |
| `click_and_hold` | D04 | A press held at the centre of the frame. | As `click` | S7 |
| `click_at` | D05 | A tap at the point. | The common replies | S7 |
| `right_click` | A05 | A press held longer than iOS's own touch-and-hold delay. | As `click` | S7 |
| `drag` | D06 | Press, move and release between two points. | `edge_gesture` for a point on an edge that iOS reads itself (the bottom, the top, the left); `stroke_cap` | S7 |
| `drag_variable_speed` | A01 | A path of several points through a private touch call. The public calls drag between two points only. | `TOOL_ABSENT` under its own name when the start-up self-test reports that call missing, with words that point to `drag` | S7 asks about a drag, not a path |
| `drag_drop` | A02 | A hold on the source's centre, then a drag to the target's centre. | `edge_gesture` | S7 |
| `scroll` | D15 | A swipe inside the scrolling element's frame. An edge is found by "nothing moved". | The result says the list did not move | S7, S9 |
| `scroll_at` | D07 | A swipe that starts at the point. | `edge_gesture` | S7 |
| `scroll_to_top` | A06 | Swipes for up to 3 s, until nothing moves. | Says whether the end was reached, as on Android | S7, S9 |
| `scroll_to_bottom` | A07 | The same, downward. | The same | S7, S9 |
| `scroll_to_element` | A08 | Where the element is in the tree with a frame outside the viewport, swipes toward it until it is inside. | `refStale` when the element is not in the tree, as in a list that loads its rows as they come | S6, S7 |
| `type_text` | D08 | A tap to focus, then one of three methods, with the field read back each time: XCTest key events, taps on the on-screen keys, paste. Nothing is set into the field. | `ime_unavailable` when no method leaves the exact text; `otp_refused` | S8 |
| `insert_text` | D10 | The same methods at the cursor, without clearing first. | As `type_text` | S8 |
| `clear_input` | D09 | The field's own clear button where it has one, else select all and delete, else the delete key once for each character. Read back as empty. | `ime_unavailable` | S8 |
| `press_enter` | D11 | A Return key event, else a tap on the keyboard's return key. | `not-ready` with no field in focus | S8 |
| `press_key` | A03 | `home` is the Home action. `recents` is the app switcher. `back` takes `go_back`'s route. The `dpad_` keys scroll, as on Android. `backspace`, `tab`, `space` and `escape` are key events to the focused field; no Phase 1 question covers them. | `key_unavailable`, `dropped_modifier` | S7 |
| `focus` | D13 | A tap on a text field, which brings up the keyboard. | `not-ready` on an element that takes no keyboard focus | S7 |
| `select_text_range` | D14 | None. | `TOOL_ABSENT` under its own name | none |
| `check_box` | D12 | A tap on the switch or check box, then a read of its value. No tap when it already is as asked. | `not-ready` | S7 |
| `select_option` | A04 | A tap on the control, then a tap on the option whose text matches in the menu or sheet that opens. A picker wheel is turned to the value. | `option_not_found` with the options seen, `option_needs_approval`, `text_ambiguous` | S7 |
| `go_back` | D16 | The navigation bar's back button, else a swipe from the left edge. iOS has no system Back, so this never leaves an app. | `not-ready` when the screen has neither, with words that name `press_key home` and `open_tab` | S7 |
| `navigate` | A09 | `app://<bundle id>` opens the app. A web address, a universal link or a URL scheme is handed to iOS. | `not-ready` when nothing opens it | S7, S16 |
| `list_tabs` | A10 | The windows are the front app and the system's own alerts. `recentApps` as on Android. `launchableApps` is the learned list. | Always answers. The list should say that it is learned and may be incomplete | S16 |
| `open_tab` | A11 | By bundle id: the public call, a private one if that throws, Spotlight by name last. | `not-ready` for an app it cannot find | S16 |
| `switch_tab` | A12 | Brings the app of a window handle forward by its bundle id. | `tab_unavailable` | S16 |
| `close_tab` | A13 | Home, and it says so. No force-stop is claimed. | The common replies | S7 |
| `complete_task`, `partial_task`, `fail_task` | D23, D24, D25 | Close the journal's session, free the lease, end the visual session. | The common replies | none |
| `settings` | none | The same three call shapes and three error codes. 13 of Android's 21 keys carry (below). | `SETTING_UNKNOWN_KEY`, `SETTING_READ_ONLY`, `SETTING_VALUE_INVALID` | S12 |
| `search_memory`, `get_memory_stats` | D31, D32 | The ported store, keyed by bundle id. | The common replies | S12 |
| `get_site_guide` | D22 | The same contract, with guides written for iPhone apps. | `guide_not_found` | none |
| `get_logs` | D30 | Ported. No message bodies. | The common replies | none |
| `list_sessions`, `get_session_detail` | D26, D27 | The ported journal. Of a recording they say only whether it exists, how many stills it holds and its size. | `session_not_found`, `recording_unavailable` | S12 |
| `trigger` | A19 | Arms a detached watch. The runner polls the watched element while its app is in front. The same conditions, cap of 8 and lifetime of 4 minutes. | `watch_not_supported`, `blocking_watch_not_supported`, `stable_locator_required`, `locator_unavailable`, `trigger_cap`, and the `invalid_` codes | S4, S14 |
| `stop_trigger`, `get_trigger_status`, `list_triggers` | A20, A21, A22 | The same. | `trigger_not_found` | none |
| `search_capabilities` | A27 | The same search over the iPhone's catalogue. `service` is a bundle id. | An empty result | none |
| `invoke_capability` | A28 | The owner approves, then the runner hands the link to iOS. | `capability_not_found`, `capability_unavailable`, `confirmation_denied`, `approval_expired` | S11, S7 |
| `list_credentials`, `list_payment_methods` | A23, A25 | Ids and masked details for the app in front, matched by `iosapp://<bundle id>`. | An empty list with "none saved for this app"; `vault_unavailable` | S12, S16 |
| `fill_credential` | A24 | The runner opens the vault and types the login, with no prompt while the phone is unlocked. Paste is proposed only for text that is not a vault value, because it goes through the system pasteboard. | `vault_unavailable`, `vault_empty`, `vault_entry_unavailable`, `vault_field_empty`, `manual_entry_required`, `otp_refused` | S8, S12 |
| `use_payment_method` | A26 | The owner approves the card, then the runner types it. | `vault_approval_denied`, `vault_timed_out`, `vault_approval_unavailable`, and `fill_credential`'s | S8, S11, S12 |

**The two retired names.** `start_visual_session` and `end_visual_session` reach the phone, and the runner answers `TOOL_REMOVED`, as the Android app does.

**Refused before the phone.** The server answers `TOOL_NOT_ON_PHONE` and sends nothing for `hover`, `drop_file`, `upload_file`, `execute_js`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, `refresh`, `run_task`, `stop_task`, `get_task_status`, `get_session_replay` and `replay_session`. A frame for one of them that still reaches the runner answers `TOOL_ABSENT`.

**Words.** A reply carries `error` and `recoveryHint`, which the phone supplies. Many of Android's sentences name Android's Accessibility settings, the volume-down chord, waking, or Android's edges. The iPhone needs its own sentences for the same codes, and a check that both phones send the same set of codes.

**Codes an iPhone never sends.** The protected-session family (`phone_asleep`, `phone_waking`, `gesture_blocked`, `unexpected_touch`, `approval_required`, `connection_lost`, `another_agent`, `protection_unavailable`, `screen_off`, `service_restart`, `idle_timeout`, `wake_expired`, `authentication_timeout`, `lock_not_confirmed`), `remote_input_unavailable`, `app_shortcut_unavailable`, `vault_update_pending` and `vault_not_unlocked`. The `device:interruption` frame has no iPhone sender for the same reason.

**Three conditions with no Android word.** iOS is waiting for the passcode at the first automation after a start. A private call is missing and the public route cannot do the job. The runner's queue is held by a call that cannot be cancelled. I propose `not-ready` for a read and `gesture_unconfirmed` for an action, each with a sentence that says which it was, before any new code is added.

## Android features with no requirement ID

Android's phases 11 to 14 and its quick tasks added features whose contract is the owner's designs, not a requirement ID. They need a mapping too.

| Android feature | On iPhone | Note |
|---|---|---|
| One agent at a time (a lease of two minutes, `phone_in_use`) | same | Ported `DriverLease` and `CallClass`. |
| The FSB app is the owner's (`own_app`, the control panel's 15 seconds) | different mechanism | Two bundle ids are FSB's own: the app and the runner. The app knows when it was last touched and must tell the runner (S12). |
| The `settings` tool | different mechanism | The same contract, fewer keys (below). |
| Protected sessions: waking, PIN unlock, the working layer, interruptions | not possible | Passcode entry cannot be automated and Face ID has no API (the plan's appendix). A locked phone answers `locked`. |
| The lock screen PIN kept in the vault | no iPhone subject | It exists only for the unlock above. An imported file's entry of that kind stays hidden from agents. |
| Privacy screen | not possible | It is drawn over other apps, which an iPhone app cannot do (PROJECT.md, Out of Scope). |
| Self-update | not possible | An installed build cannot replace itself (PROJECT.md, Out of Scope). Reinstall. |
| Voice autopilot | different mechanism | The app records and transcribes; the runner runs the loop. The microphone is expected to need the app in front to start, since the plan's appendix calls a background start contested. The pill has no place over other apps (see Gaps). |
| Complimentary Credits, the OpenRouter account | same | The trial's contract and endpoints have no platform check. The key is sealed in the Keychain and goes to OpenRouter only. |
| Telemetry, usage figures, Price as, Debug mode and its export | same | Pure logic and the same endpoints. |
| Save to gallery (MP4) | different mechanism | `AVAssetWriter`, with add-only access to Photos. |
| Card scan | different mechanism | Apple's on-phone text recognition and FSB's own card parser. |
| Vault import and export | different mechanism | FSB's own codec. Argon2d is needed for both (see Gaps). |
| The Vault tab's 6-digit PIN and fingerprint | different mechanism | The PIN, with Face ID or Touch ID for the tab. This is the app's own lock, not the phone's. Proposed; not in the source. |
| Sharing a reply action (`ReplyGrantActivity`) | not possible | iOS has no handoff of another app's notification reply. Not in the source; from platform knowledge. |
| App shortcuts and settings pages as capabilities | different mechanism | Shortcuts and documented links take their place. A settings page with no documented link is reached as ordinary screens. |
| 14 languages, chosen in Settings | different mechanism | A String Catalog generated from Android's `strings.xml`. iOS has its own per-app language setting; whether the app also has a picker is an owner decision. |
| The five onboarding steps | different mechanism | Welcome, Pair, Allow and Done carry. Access (FSB on in Accessibility) is replaced by the runner's setup, which has no design yet. |
| Splash, Overview, Safeguard, Sessions, Help, the connection card, "Away" and "Reconnecting" | same | The owner's designs in `android/design/`, rebuilt in SwiftUI. |

**The `settings` keys.** Thirteen carry: `theme`, `screenshotPx`, `recording`, `reconnect`, `retentionDays`, `storageMb`, `approvalSeconds`, `replayPx`, `changeReports`, `debugMode`, `usageReports`, `failureReports`, `appRules`. Eight have no iPhone subject: `pillPosition`, `highlights`, `ripples`, `volumeKill`, `autoUpdate`, `wakeForAgent`, `autoUnlock`, `privacyScreen`. The keys an agent may change fall from five to two (`theme`, `screenshotPx`), unless highlights and ripples are kept for the session player. I propose that a key with no subject is absent and answers `SETTING_UNKNOWN_KEY`, in line with "absent, not faked".

## Feature Landscape

### Table Stakes (the first usable release)

IDs are suggestions. An Android ID is reused where the feature is the same.

| ID | Feature | Why the first release needs it | Complexity and reason | Plan phase | Depends on |
|---|---|---|---|---|---|
| DT-S01 to DT-S16, DT-GO | The device test and its go or no-go | No device behaviour is known. Four answers can stop the project. | large: sixteen questions on a real phone, by the public and the private route | 1 | The owner's iPhone |
| OS-KIND | The second phone kind on the server | The server accepts only `android` in diagnostics, the roster and the listener today. | medium: about 45 literal sites, 150 to 250 lines, two pinned tests, six tracked build files | 2 | none |
| OS-WORDS | Tool descriptions and the usage note for both phones | One tool list serves every session, and its phone descriptions and `list_browsers` note name Android. | small: wording, though tests pin it | 2 | OS-KIND |
| RUN-ALIVE | The runner starts from its icon and stays alive | It is the process that holds the socket and touches the screen. | large: S1 to S3 decide it; a test that never returns and a private suspend | 3 | DT-GO |
| RUN-SESSION | Runner lifetime: when the automation session, and iOS's banner, is open | The banner is the owner's sign that FSB can act. | large: S3 picks between two designs | 3 | RUN-ALIVE |
| RUN-SELFTEST | A start-up self-test that names each missing private call | Private calls change between iOS releases. | medium: one probe for each call, and a public mode behind the same seams | 3 | RUN-ALIVE |
| RUN-RECORD-OFF | XCTest's own screen recording is off | Left on, it has filled phones with 60 to 86 GB (the plan's appendix). | small: one disabler, checked by S2's storage row | 3 | RUN-ALIVE |
| RUN-QUEUE | One serial queue for XCUITest calls, with a watchdog | A call cannot be cancelled, and the server waits 30 s. | large: a hung call must still produce an answer | 3 | RUN-ALIVE |
| TS-ENVELOPE, TS-PING, TS-LAN, TS-QR, TS-BRIDGE, OS-PHONE | Pairing and the bridge | Nothing reaches the phone without them. | medium: a port of `bridge/*` onto `NWConnection` with a pinned certificate; the runner must be in front for its first dial | 3 | OS-KIND, RUN-ALIVE |
| TS-SERVICE (read), TS-GRAMMAR, TS-REFS, TS-PASSWORD-MASK, TS-DATAMARK, TS-DISPATCH-FIELDS, TS-DEFECTS | The read engine | The snapshot is the agent's view of the phone. | large: the mapper is new, the output must match Kotlin's exactly, and S4 to S6 set its limits | 4 | Pairing, STEP-VECTORS |
| TOOL-D18 to D21, TOOL-A14, TOOL-A15, TS-SCREENSHOT | The six read tools | Same. | medium: thin once the engine exists | 4 | The read engine |
| APPS-LEARNED, TOOL-A10 | The per-app list learned from use, and `list_tabs` | iOS will not list installed apps, and every rule is keyed on an app. | medium: a new store, seeded and grown by what the runner sees | 4 | S16 |
| TS-SERVICE (act), the pointer and scroll tools | The gesture sink | The agent acts through it. | large: two routes, a private touch path and public coordinates, each measured by S7 | 5 | The read engine |
| TOOL-D08 to D11, TOOL-A03 | Typing and keys | A task that cannot type is not a task. S8 can stop the project. | large: three methods, a read-back, and a known fault on iOS 27 | 5 | The gesture sink |
| TS-VERIFY, TS-STUCK | Settle, change reports, the stuck watch | Agents read `change_report` in place of a second read. | large for the settle wait, which S9 decides; small for the rest | 5 | The read engine |
| LEASE | One agent at a time | Two agents must not work one screen. | small: a port | 5 | none |
| TOOL-A09, A11, A12, A13, TOOL-D16 | Apps as tabs, links, Back | A cross-app task opens apps. | medium: S16 picks the launch call | 5 | APPS-LEARNED |
| TS-RECORDER, TOOL-D23 to D25 | The journal and the three task ends | They close a session and free the lease. | small: a port | 5 | LEASE |
| TS-SELF-DISABLE, TS-NOGO, TS-OTP, RD-CLASSIFIER, OWN-APP | The decision order, per-app rules, the one-time-code refusal, the injection check, own-app refusal | Nothing is used outside tests before these are done. | medium: ports, with new sources for the app in front and the lock state | 6 | S10, S16, APPS-LEARNED |
| TS-GATES | Approvals bound to tool, app and ref | A model must not be able to approve its own send. | large: S11 decides the surface, and no touch may be sent while a prompt is open | 6 | The decision order |
| TS-KILL, PAUSE, TS-INDICATOR | Stop, Pause, the standing notification | The owner must see FSB and be able to stop it. | medium: notification actions, plus iOS's own chord and banner | 6 | S3, S11 |
| AUDIT | The audit list | The owner's record of what the agent reached. | small: a port | 6 | The decision order |
| RESULT-WORDS | iPhone sentences for every reply code | The agent is told what happened and what to do next. | small: a table, with a check against Android's set of codes | 5, 6 | none |
| APP-ONBOARD | Onboarding with the iPhone's own setup steps | Setup is longer than Android's: Developer Mode, UI Automation, the runner's first start, the passcode, two permissions. | large: the steps have no design yet | 7 | RUN-ALIVE |
| APP-PAIR | Pairing by QR from the app | Until then the code reaches the runner from the Mac. | medium: the camera scan is in the SDK; the handover to the runner depends on S12 | 7 | S12 |
| APP-OVERVIEW, APP-SAFEGUARD, APP-SETTINGS, TOOL-S01 | Overview, Safeguard, Settings and the `settings` tool | The owner sets the rules here. | large: three screens to the owner's designs, all on shared state | 7 | S12 |
| APP-LANG, RD-DESIGN | 14 languages, FSB's tokens | Android's bar. | medium: a converter from `strings.xml` with a check, and a token generator | 7 | none |
| STEP-VECTORS | Shared JSON vectors that a Kotlin test and the Swift tests both pass | `Verifier` parses the snapshot text back, so the two outputs must match exactly. | medium: new vectors from ten Android test classes | 4 to 6 | none |

### Parity layer (same milestone, after the first usable release)

| ID | Feature | Complexity and reason | Plan phase | Depends on |
|---|---|---|---|---|
| RD-VAULT, TOOL-A23 to A26 | The KDBX vault with typed fills, card approval, card scan, import and export | large: FSB's own codec with no library, a cipher written by hand, Argon2d, and a typed fill that is read back | 8 | Typing, TS-GATES, S12 |
| RD-REPLAY, RD-PLAYBACK and its four, TOOL-D26, D27 | Sessions: journal reads, stills, the player, MP4 to Photos | large: a new player and video writer; the stills are cheap only if S9 says so | 9 | TS-RECORDER, S9, S12 |
| RD-TRIGGERS, TOOL-A19 to A22 | Triggers by polling | medium: the engine ports; the poll shares the runner's one queue | 10 | The read engine |
| RD-MEMORY, TOOL-D22, D31, D32, TOOL-D30 | Memory, guides, logs | small for the stores; medium for a dozen guides written for iPhone apps | 10 | none |
| RD-CATALOG, TOOL-A27, A28 | Capabilities as links, URL schemes and Shortcuts | medium: a new catalogue under the same descriptor | 10 | TS-GATES |
| VOICE | Voice autopilot | large: the microphone lives in the app and the loop in the runner; background recording and the pill's replacement are open | 11 | Guardrails, LEASE, S12 |
| TELEMETRY, USAGE, DEBUG-LOG | Telemetry, usage figures, the debug log | small: ports over the same endpoints | 7 to 10 | none |

### iPhone-only features

The Android app has none of these. Each exists because of a fact about iOS.

| ID | Feature | Why it exists | Complexity and reason | Plan phase |
|---|---|---|---|---|
| RUN-SELFTEST | Start-up self-test of private calls | Apple can change a private call in a point release. The runner reports each missing call by name, in diagnostics and in the app, and falls back to the public route. | medium | 3 |
| RUN-RECORD-OFF | XCTest's recording turned off | XCTest records the screen during every UI test. | small | 3 |
| RUN-SESSION | The automation session opened only while FSB works | iOS draws a banner whenever the session is open. Android draws its own pill and has no such limit. | large | 3 |
| RUN-QUEUE | A watchdog that answers for a call that cannot be cancelled | Android's gestures are callbacks with an end. XCUITest's calls block. | large | 3 |
| APPS-LEARNED | A per-app list learned from use | iOS will not list installed apps. The list starts from the apps Apple ships and the apps the runner has seen in front, and is what Safeguard and `list_tabs` show. | medium | 4 |
| BOOT-HELP | Restart help | After each restart the disk image must be mounted again, the runner started by its icon, and the passcode entered. The app and the standing notification say which step is missing. | small | 7 |
| BOOT-ALONE | Restart with no computer | An Android phone needs one tap after a restart and no computer. This uses iOS 27's on-phone pairing and a disk image mount from the app. | large: needs its own research; the one project that does it uses a large library, a VPN app and a mirror of Apple's files, none of which has been put to the owner | 13 |
| DIST-SIGN | Sign-it-yourself packaging | No Apple channel can carry a development-signed runner, so each person builds or signs with their own Apple ID. | medium: a build script and a signing script that rewrites the group ids for the signer's team | 14 |
| DIST-EXPIRY | A notice before the signature runs out (proposed, not in the source) | A free Apple ID signs for 7 days and a paid one for a year. After that neither app starts. | small | 14 |
| APP-ONBOARD | Setup steps for Developer Mode, UI Automation, Local Network and the runner's first start | Android has one switch in Accessibility. The iPhone has five steps, and the runner must be in front for its first dial. | large | 7 |
| VAULT-IOSAPP | `iosapp://<bundle id>` beside `androidapp://` | One vault file then serves both phones. | small | 8 |
| OS-KIND | A phone that states its kind | The server has known one phone kind until now. | medium | 2 |
| STEP-VECTORS | Vectors shared by Kotlin and Swift | Two apps now implement one grammar. | medium | 4 to 6 |

### Differentiators (what the iPhone gains and loses against Android)

Gains:

| Gain | Why it matters | Complexity |
|---|---|---|
| An indicator the app cannot hide | iOS draws the banner itself while an automation session is open. | none: iOS does it |
| A kill chord the app cannot turn off | Holding both volume buttons ends the session, enforced by iOS. | none: iOS does it |
| One vault file for both phones | An entry can name an Android package and an iPhone bundle id. | small |
| No Accessibility switch to find, and no Restricted Settings step | Setup has other steps in its place, so this is a change more than a gain. | none |
| Stills with no overlay to clear | iOS's banner is not in a screenshot, and FSB draws nothing over apps. | none |
| A real close for `close_tab` would be possible | XCUITest can end another app. It is not used: `close_tab` goes Home on both phones. An owner decision could change that for both. | not built |

Losses:

| Loss | What takes its place |
|---|---|
| No ready build, and a signature that lasts 7 days on a free Apple ID | DIST-SIGN, DIST-EXPIRY |
| No cable path | Wi-Fi only |
| A restart costs a disk image mount, an icon tap and the passcode | BOOT-HELP, then BOOT-ALONE |
| No waking, no PIN unlock, no privacy screen | A locked phone answers `locked` |
| No touch to pause | Pause in the notification and the app |
| No pill, glow or approval sheet over other apps | iOS's banner, FSB's notifications |
| Kill by the chord leaves the pairing in place | Stop in the notification deletes it |
| No self-update | Reinstall |
| Typing is key by key and slower, and may be faulty on iOS 27 | Three methods and a read-back (S8) |
| No click, scroll or focus action: an element must be on screen to be used | Coordinates, and `scroll_to_element` first |
| No system Back | The navigation bar's button, an edge swipe |
| No list of installed apps | APPS-LEARNED |
| `select_text_range` is refused, and `drag_variable_speed` needs a private call | Refused by name |
| Triggers are polled, and see only the app in front | The same replies |
| No reply actions and no app shortcuts as capabilities | Links, URL schemes, Shortcuts |
| Eight settings keys, and three of the five an agent may change | The `settings` tool with 13 keys |
| Voice is expected to start in the app, not from a notification | See Gaps |
| A Mac with Xcode is needed for the first install | Windows and Linux hosts are out of this milestone |

### Anti-Features (deliberately not built)

The first fourteen are everything PROJECT.md lists as out of scope. The rest come from `ios/AGENTS.md`, from Android's own anti-features that still hold, and from this pass.

| ID | Not built | Why it gets asked for | Why not | Instead |
|---|---|---|---|---|
| AF-STORE | An App Store, TestFlight, ad hoc or EU-notarized build | It is how iPhone apps reach people. | A UI-test runner must be development-signed, and notarization requires public APIs only. | DIST-SIGN |
| AF-SIGN-FOR-OTHERS | Signing for other people with the owner's team | It would give others a ready build. | The Program licence limits development profiles to the owner and Authorized Developers, the cap is 100 iPhones a year, and Apple has closed accounts over it. | Each person signs with their own Apple ID |
| AF-CABLE | A cable path | Android has one. | iOS has no equivalent of `adb reverse`. | Wi-Fi on 7227 |
| AF-TOUCH-PAUSE | Touch to pause | Android has it. | iOS does not report the owner's touches to the runner. | Pause as a notification action and a button in the app |
| AF-UNLOCK | Unlocking with a saved passcode, Face ID, and the privacy screen | Android wakes and unlocks for an agent. | No API. Passcode entry cannot be automated. | A locked phone answers `locked` |
| AF-OVERLAY | FSB's own glow, pill or approval sheet over other apps | It is FSB's look on every other surface. | An iPhone app cannot draw over another app. | iOS's banner and FSB's notifications |
| AF-SELF-UPDATE | Self-update | Android updates itself daily. | An installed build cannot replace itself. | Reinstall; DIST-EXPIRY |
| AF-RUNNER-ACTIVITY | A Live Activity held by the runner | It would be a pill on the Lock Screen. | The runner cannot embed the extension one needs. | The standing notification |
| AF-REMOTE | A relay, OAuth, push wake, or any remote phone | An agent in the cloud could reach the phone. | Dropped for Android on 2026-12-15, and the same holds here. | The same Wi-Fi only |
| AF-TEXT-TASK | Text input for a task on the phone, and `run_task`, `stop_task`, `get_task_status` on a phone | A typed task is the obvious twin of a spoken one. | Voice is the only autopilot, as on Android. | Voice; the three tools refused |
| AF-SECOND-PROTOCOL | A second agent protocol, a second snapshot grammar, or tools only the iPhone has | `tap` and `swipe` read more naturally on a phone. | Reuse is the point. | The existing names and envelope |
| AF-MAC-ATTACHED | A Mac-attached route through Xcode's own device service | It needs no runner that stays alive. | It is the fallback to bring to the owner only if the on-phone route fails in Phase 1. | The on-phone runner |
| AF-OTHER-HOSTS | Windows or Linux hosts, iPad layouts, iOS before 26 | Reach. | Not this milestone. | A Mac, an iPhone, iOS 26 and later |
| AF-SAFARI-EXT | Safari pages through a Safari extension | Web pages may read thin through accessibility. | Built only if S5 finds them thin (plan phase 12). | The accessibility tree |
| AF-ENTERPRISE | An enterprise certificate, a jailbreak or a device-management route | Each avoids the signing limits. | Outside Apple's terms for this use, or outside the audience. | Development signing |
| AF-OUTSIDE-RUNNER | WebDriverAgent, Appium or Maestro as a dependency | They are finished runners. | No outside library is assumed, and they speak another protocol. | FSB's own runner |
| AF-LISTENER | A network listener in the runner | A server on the phone is simpler to reach. | The runner only dials out. | The outgoing socket |
| AF-JS-LOOP | A JavaScript runtime for the voice loop | The extension's loop is JavaScript. | No JIT for third-party apps, and it would be a second runtime in the runner. | A Swift port of the Kotlin loop |
| AF-SCREEN-RECORDING | Screen recording for sessions | Video is richer than stills. | It asks the owner each time, as the route Android ruled out does, and XCTest's own recording has filled phones. | Stills from XCTest's screenshot |
| AF-OCR-ENGINE | Text recognition as a second read engine (not in the source) | One open project uses it when the tree is thin. | It would be a second source of refs that cannot be keyed by content. | The screenshot fallback hands the picture to the agent |
| AF-FAKE-TOOLS | Faking a tool that has no iPhone route | A complete list looks better. | A fake success is worse than absence. | `TOOL_ABSENT` by name |
| AF-FORCE-STOP-CLAIM | `close_tab` that claims to close an app | A browser's `close_tab` closes. | It goes Home on Android and says so. | The same |
| AF-AGENT-OTP | An agent that reads or fills a one-time code | Tasks stall on a code. | The person types it. | `otp_refused` |
| AF-SECRETS-ON-WIRE | A raw secret on the bridge | It would make a fill one call. | The runner opens the vault and types the secret itself. | Ids and masked details only |
| AF-PROMPT-SAFETY | Rails that live in the prompt | Faster to build. | A model need not follow a prompt. | The decision order on the phone |
| AF-FAKE-KEYS | Settings keys kept for things an iPhone has not | A stable shape for agents. | The key would describe nothing. | Absent, `SETTING_UNKNOWN_KEY` |

## Suggested requirement categories and ID prefixes

Reuse an Android ID wherever the feature is the same, so a requirement can be followed across both apps. The two planning folders are separate, so the IDs cannot collide.

| Category | Prefix | Holds |
|---|---|---|
| Device test | `DT-` | One requirement for each of S1 to S16, and the go or no-go |
| One server | `OS-` (Android's) | `OS-KIND`, `OS-WORDS`, and the nine that carry |
| Contract | `TS-` (Android's) | The 26 `TS-` that carry or change route. TS-NEARBY, TS-PAUSE and TS-VISIBILITY go to Out of Scope with their Android IDs |
| Runner | `RUN-` | Lifetime, the automation session, the self-test, the queue and watchdog, recording off |
| Direct tools, Adapted tools, Hidden tools | `TOOL-D`, `TOOL-A`, `TOOL-H` (Android's numbers) | 54 of the 55 live tools have an Android number. `settings` has none: `TOOL-S01` |
| Required product surfaces | `RD-` (Android's) | Vault, triggers, memory, catalogue, replay, playback, classifier, design |
| The app | `APP-` | Onboarding, pairing, Overview, Safeguard, Settings, languages, the learned app list |
| Voice | `VOICE-` | The microphone, the loop, the trial, the account |
| In step with Android | `STEP-` | Shared vectors, the pinned waits and close codes, the reply-code check |
| Restart | `BOOT-` | Restart help, restart with no computer |
| Distribution | `DIST-` | The build and sign scripts, the expiry notice, docs in 14 languages, the site, the release workflow, the decision record |

## Feature Dependencies

```
DT-GO (S1, S2, S8, S16 pass)
    └──gates──> everything below

OS-KIND
    └──requires──> pairing and the bridge (TS-ENVELOPE, TS-PING, TS-LAN, TS-QR)
                       └──requires──> RUN-ALIVE ──requires──> RUN-SELFTEST, RUN-RECORD-OFF, RUN-QUEUE

STEP-VECTORS ──checks──> the read engine, the verifier, the guardrails, the lease, the vault model

The read engine (TS-GRAMMAR, TS-REFS; S4, S5, S6)
    ├──requires──> RUN-QUEUE
    ├──feeds──> TS-VERIFY (S9) ──requires──> the gesture sink (S7)
    ├──feeds──> APPS-LEARNED (S16) ──feeds──> TS-NOGO, list_tabs, open_tab, Safeguard
    └──feeds──> RD-TRIGGERS (a poll is a read)

The gesture sink
    └──requires──> typing (S8) ──requires──> fill_credential, use_payment_method, voice

The decision order (TS-SELF-DISABLE, TS-NOGO, TS-OTP, RD-CLASSIFIER, OWN-APP)
    ├──requires──> the app in front (S16), the lock state (S10)
    └──requires──> TS-GATES (S11) ──requires──> use_payment_method, invoke_capability
                       └──sits in front of──> every acting tool: none is reachable without it

RUN-SESSION (S3) ──decides──> TS-INDICATOR, TS-KILL

Shared state (S12) ──decides──> APP-PAIR, APP-SAFEGUARD, APP-SETTINGS, the settings tool,
                                the vault, sessions and stills, the audit list

TS-RECORDER ──requires──> RD-REPLAY, RD-PLAYBACK (stills: S9)
Guardrails + LEASE + typing ──requires──> VOICE
RUN-ALIVE ──requires──> BOOT-HELP ──then──> BOOT-ALONE (S15)
Everything through plan phase 11 ──requires──> DIST-SIGN, docs, site, release

AF-OVERLAY ──conflicts──> any design that needs FSB's pill over another app (the voice pill included)
AF-SAFARI-EXT ──waits on──> S5
AF-MAC-ATTACHED ──waits on──> a failed S1 or S2
```

### Dependency Notes

- **Phase 1 gates everything.** A failed S1 or S2 ends the on-phone route. A failed S8 stops the project until Apple fixes typing. A failed S16 stops it because every guardrail is keyed on the app in front.
- **The server kind comes before the runner.** The Wi-Fi listener, the roster and diagnostics accept only `android` today, so a runner has nothing to pair with until plan phase 2 lands.
- **The app list is needed earlier than the app.** Per-app rules, `list_tabs` and `open_tab` all read it. It belongs with the read engine, not with the Safeguard screen that later shows it.
- **Guardrails sit in front of the act tools, not after them.** The plan's Phase 5 exit check is that no tool is reachable without the supervisor in the path. The supervisor's skeleton is therefore part of the act work, and plan phase 6 fills it in.
- **S11 decides more than approvals.** Pause, Stop, the standing notification and the Ask grant are all notification actions. If S11 fails, all of them move into the app, and the owner must open the app to stop the agent or use iOS's chord.
- **S12 decides the shape of the app.** If the runner cannot share a folder and a Keychain group with the app, the runner owns all state and every screen in the app talks to it over loopback. The vault editor, the rules, the settings and the session player are all affected, and the app is useless while the runner is not running.
- **S9 is used twice.** It sets the settle wait after an action and the cost of a recording still. A slow screenshot changes both.
- **Triggers share the runner's one queue.** A poll is a read, and a read cannot run beside an action. If the automation session is open only while FSB works (S3), an armed trigger keeps it, and the banner, open for up to four minutes.
- **Voice depends on four things at once:** typing, the guardrails, the lease, and a way for the app and the runner to talk while the app is in the background.

## MVP Definition

### Launch With (the first usable release: plan phases 1 to 7)

- [ ] The device test, with a go (DT-)
- [ ] The second phone kind and both phones' wording on the server (OS-KIND, OS-WORDS)
- [ ] The runner: alive, self-tested, recording off, one queue with a watchdog (RUN-)
- [ ] Pairing and the bridge over Wi-Fi with a pinned certificate
- [ ] The read engine and the six read tools, with shared vectors
- [ ] The learned app list and `list_tabs`
- [ ] The gesture sink, typing, settle and change reports, the lease, apps as tabs, the task ends
- [ ] Every guardrail of plan phase 6, before any use outside tests
- [ ] The app: onboarding, pairing by QR, Overview, Safeguard, Settings, the `settings` tool, 14 languages
- [ ] Restart help (BOOT-HELP), because any restart undoes the setup

### Add After (same milestone, not optional: plan phases 8 to 11, 13, 14)

- [ ] The vault
- [ ] Sessions, playback and MP4 export
- [ ] Triggers, memory, guides, logs, capabilities
- [ ] Voice
- [ ] Restart with no computer
- [ ] Install scripts, docs, the site, the release

### Future Consideration

- [ ] Safari pages through an extension: only if S5 finds web pages thin
- [ ] Windows or Linux hosts, iPad layouts, iOS before 26: a new owner decision

## Feature Prioritization Matrix

Every row in the milestone is P1. The phase is the order.

| Feature group | User value | Cost | Priority | Plan phase |
|---|---|---|---|---|
| Device test | HIGH as a gate | HIGH | P1 | 1 |
| Second phone kind | HIGH | MEDIUM | P1 | 2 |
| Runner and bridge | HIGH | HIGH | P1 | 3 |
| Read engine and tools | HIGH | HIGH | P1 | 4 |
| Act tools, typing, settle | HIGH | HIGH | P1 | 5 |
| Guardrails | HIGH | HIGH | P1 | 6 |
| The app | HIGH | HIGH | P1 | 7 |
| Vault | HIGH | HIGH | P1 | 8 |
| Sessions | MEDIUM | HIGH | P1 | 9 |
| Triggers, memory, guides, logs, capabilities | MEDIUM | MEDIUM | P1 | 10 |
| Voice | HIGH | HIGH | P1 | 11 |
| Restart with no computer | HIGH | HIGH | P1 | 13 |
| Install, docs, site, release | HIGH | MEDIUM | P1 | 14 |
| Safari extension | unknown until S5 | HIGH | Only if S5 says so | 12 |
| Every anti-feature | none | none | Do not build | none |

## Competitor Feature Analysis

From the plan's appendix, with general knowledge of WebDriverAgent for its plainer cells. No new survey was made.

| Capability | iCTRL (read for its techniques) | WebDriverAgent and Appium | FSB for iPhone |
|---|---|---|---|
| Where the runner lives | On the phone, started from its icon | Started from a computer | On the phone, started from its icon |
| Control channel | Its own listener on the phone | A WebDriver server on the phone | The runner dials out to FSB's Wi-Fi listener and never listens |
| Reading | A bounded private snapshot; text recognition when the tree is thin; no enabled, selected or focused state | Page source in its own formats | FSB's markdown grammar with content-keyed refs, the same as Android's, with those three states |
| Guardrails | Controls are notification actions | None: a test tool | The decision order, approvals, per-app rules, on the phone |
| Secrets | Not found | Not its concern | A vault on the phone; the runner types |
| Restart | A disk image mounted on the phone with a large library, a VPN app and a mirror of Apple's files | A computer | Help first; no computer in plan phase 13, by a route still to be researched |

## Gaps

### Found wrong or missing in the source document

- **Argon2 is needed for FSB's own files.** The plan says only imports of other apps' files need Argon2, because FSB's own vault file uses AES-KDF. That file is locked with a random key held by the phone that made it, so it opens nowhere else. The file that moves between phones is an export, and Android's Export .kdbx writes Argon2d at 64 MiB and two lanes (`android/.../vault/VaultExport.kt:66,159`), as the extension's does (`extension/vault/kdbx-engine.js:124`). So the plan's Phase 8 exit check, "the Android vault file opens on iPhone and back", needs Argon2d on the iPhone to read an Android export, and to write an export that matches Android's. The owner's approval of the reference C code is needed before plan phase 8, not only for other apps' files.
- **`settings` is not "Same".** The plan's table lists it among the unchanged tools. Eight of its 21 keys have no iPhone subject, and the keys an agent may change fall from five to two.
- **The server's wording is missing from the list of changed files.** The phone tool descriptions in `mcp/src/phone/observation-tools.ts`, `capability-tools.ts` and `parity-tools.ts`, the hints in `adapt.ts`, and `PHONE_USAGE` in `browser-entry.ts` name Android, Android packages, intents, app shortcuts and message replies. One tool list serves both phones, so these need wording for both, and the iPhone needs its own usage note.
- **The read-engine table has no row for `Activity`.** The header always carries `Activity:` and `url` is `app://<app>/<activity>` (`Projector.kt:88-98,124`). iOS has no activity. Something stable must fill it, or the grammar gains its first difference between the phones.
- **No iPhone twin is named for Advanced Protection.** It is one step of the decision order. Lockdown Mode is the nearest iOS setting. One search in this pass found nothing on whether a runner works under it or how an app can tell.

The counts in the plan were checked and hold: 57 names, 55 live, and the twelve areas add up.

### Not covered by S1 to S16

- A path of several points for `drag_variable_speed`. S7 asks about a drag between two points.
- The keys of `press_key` other than Home and the app switcher.
- How the runner learns that the phone is locked. S10 asks what can be read while locked.
- Voice: starting and keeping the microphone while another app is in front, how the app and the runner talk then, and whether the screen can be kept on. The plan's appendix calls a background start contested.
- Whether opening the runner by a link from the app starts it as an icon tap does. If it does, the app can offer a Start button, and restart help becomes one tap.
- How long an armed trigger's poll may hold the automation session open.

### Owner decisions the requirements need

- The voice pill. FSB's pill cannot be drawn over other apps. The app, unlike the runner, could hold a Live Activity. That needs its own design and research.
- Whether the session player draws a pill, highlights and ripples that were never on the live screen.
- Whether a tap on one of the system's own alerts always asks for approval, as a tap on Android's permission screen does.
- Whether Apple's Passwords app, which holds one-time codes, starts Off like an authenticator app.
- Which replies the proposals above settle on, and whether any condition earns a new code.
- Designs for the setup steps that Android does not have.
- The dozen iPhone apps that get guides.
- Whether the app has its own language picker beside iOS's per-app setting.
- Whether an unsigned IPA is published (the plan leaves this to the owner before plan phase 14).

## Sources

- `ios/.planning/PROJECT.md`: scope, out of scope, constraints. HIGH.
- `ios/.planning/sources/architecture.md`: the parity tables, roadmap, Phase 1 questions, read-engine mapping, appendix. HIGH for what the project will build; its device claims are untested, as it says.
- `android/.planning/REQUIREMENTS.md`: the 137 requirements in scope. HIGH.
- `android/.planning/research/FEATURES.md`, `android/.planning/ROADMAP.md` (phases 11 to 14), `android/docs/phone-capabilities.md`, `android/AGENTS.md`, `ios/AGENTS.md`. HIGH.
- `mcp/src/phone/tool-surface.ts`, `parity-tools.ts`, `observation-tools.ts`, `recording-tools.ts`, `capability-tools.ts`, `adapt.ts`, `browser-entry.ts`: tool names, refusals, wording. HIGH.
- Android code read for facts: `act/ResultWords.kt` (reply codes), `project/Projector.kt` (header and limits), `safety/SafetySupervisor.kt` (decision order), `act/PlatformGestureSink.kt` (key names), `vault/VaultExport.kt` and `vault/KdbxHeaderCheck.kt` (export and own-file formats), `vault/VaultModel.kt`, `capability/CapabilityCatalog.kt`. HIGH.
- `extension/vault/kdbx-engine.js:124`: the extension's export format. HIGH.
- One web search on Lockdown Mode and UI automation found nothing usable. No other web research was done in this pass, as the brief asked. iOS facts not in the plan are from platform knowledge and marked as such. MEDIUM to LOW.

---
*Feature research for: FSB for iPhone*
*Researched: 2026-12-28*
