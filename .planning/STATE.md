---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: Whole architecture
current_phase: 13
current_phase_name: Settings
status: verifying
stopped_at: "Phase 13 (Settings) executed (16 of 16 plans), deep-reviewed with all 9 findings fixed, Phase 12 merged in the worktree, and verified human_needed (18/18, no gaps); 10 by-hand checks are in 13-HUMAN-UAT.md; merging back into the bilbao branch waits for the owner"
last_updated: "2026-12-23T01:58:00.000Z"
last_activity: 2026-12-22 -- Phase 13 verified human_needed (18/18, no gaps); merging back into the bilbao branch waits for the owner
progress:
  total_phases: 13
  completed_phases: 9
  total_plans: 78
  completed_plans: 78
  percent: 100
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** A coding agent completes a real cross-app task on the user's own Android phone over the existing FSB MCP contract, with the accessibility tree as the snapshot and the agent's round trip as the slow part.
**Current focus:** Phase 13 — Settings

## Current Position

Phase: 13 (Settings) — VERIFYING
Plan: 16 of 16
Status: Verified human_needed (18/18, no gaps); by-hand checks in 13-HUMAN-UAT.md; merge back waits for the owner
Last activity: 2026-12-22 -- Plan 13-16 complete (Phase 12 and quick task 261222-me6 merged into the Settings branch in the worktree as ef93d63, every check green; merging back into the bilbao branch waits for the owner, and the verifier runs next)
Progress: [██████████] 100%

Phase 12 (Onboarding), merged into this branch by 13-16: 10 of 10 plans executed. The deep code review and its fixes are applied (12-REVIEW.md, 12-REVIEW-FIX.md), and verification is human_needed (12-VERIFICATION.md). The phase waits for the owner's 15 by-hand checks in 12-HUMAN-UAT.md and the phone checks in android/DEVICE-GAP.md, "Phase 12: the onboarding". Phase 11 (Redesign): all 12 plans executed, waits for the owner's phone checks. Phase 10 (One server) still waits for the owner's verification.

**Current Phase:** 13
**Current Phase Name:** Settings
**Total Phases:** 13

## Performance Metrics

**Velocity:**

- Total plans completed: 78
- Average duration: —
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| — | — | — | — |
| 1 | 1 | - | - |
| 2 | 3 | - | - |
| 3 | 10 | - | - |
| 4 | 7 | - | - |
| 5 | 2 | - | - |
| 6 | 2 | - | - |
| 7 | 2 | - | - |
| 8 | 3 | - | - |
| 9 | 3 | - | - |
| 10 | 7 | - | - |
| 11 | 12 | - | - |
| 12 | 10 | - | - |
| 13 | 16 | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: —

| Phase 08 P01 | 13min | 3 tasks | 12 files |
| Phase 08 P02 | 10min | 3 tasks | 14 files |
| Phase 08 P03 | 9min | 3 tasks | 7 files |
| Phase 10 P01 | 30min | 4 tasks | 108 files |
| Phase 10 P02 | 37min | 3 tasks | 6 files |
| Phase 10 P03 | 46min | 3 tasks | 5 files |
| Phase 10 P04 | 33min | 3 tasks | 14 files |
| Phase 10 P05 | 65min | 3 tasks | 13 files |
| Phase 10 P06 | 43min | 4 tasks | 16 files |
| Phase 10 P07 | 66min | 4 tasks | 33 files |
| Phase 12 P10 | 86min | 3 tasks | 12 files |
| Phase 13 P01 | 7min | 2 tasks | 16 files |
| Phase 13 P02 | 7min | 2 tasks | 5 files |
| Phase 13 P03 | 12min | 2 tasks | 14 files |
| Phase 13 P04 | 6min | 2 tasks | 5 files |
| Phase 13 P05 | 11min | 2 tasks | 4 files |
| Phase 13 P06 | 6min | 2 tasks | 2 files |
| Phase 13 P07 | 10min | 2 tasks | 2 files |
| Phase 13 P09 | 7min | 2 tasks | 5 files |
| Phase 13 P10 | 5min | 2 tasks | 2 files |
| Phase 13 P08 | 8min | 2 tasks | 2 files |
| Phase 13 P11 | 5min | 2 tasks | 5 files |
| Phase 13 P12 | 10min | 3 tasks | 10 files |
| Phase 13 P13 | 6min | 3 tasks | 28 files |
| Phase 13 P14 | 45min | 2 tasks | 2 files |
| Phase 13 P15 | 5min | 2 tasks | 4 files |
| Phase 13 P16 | 10min | 3 tasks | 16 files |

## Accumulated Context

### Decisions

- Milestone v1.0 covers the whole architecture except the remote phone and a task runner on the phone, which the owner dropped on 2026-12-15 (quick task 261215-v1r). There is no v2. Do not drop parity or distribution.
- Mode is YOLO. Do not stop for grey areas, plan approval, or checks only the owner can perform. Take the recommended decision.
- Log device gaps (Pixel, Samsung, a logged-in third-party app), then continue. Do not delete the requirement.
- Do not push or open a pull request to fullselfbrowsing/FSB. All code stays in this repository.
- Design source is FSB PR #173, "While We Were Here." Tokens only. Not that PR's product behavior.
- [Phase 10]: Plan 10-01: the vendored server is fsb-mcp-server 0.95.0 at 1a9abc52. The SDK pin the boundary check and the relay harness enforce is 1.32.2. bridge.ts is upstream text plus two stand-ins, and no phone can attach until plans 10-02 to 10-04 land.
- [Phase 10]: Until plan 10-03 lands, run the vendored suite with --test-force-exit. A red test in lan-listener.test.ts leaves a hub open and the runner otherwise never returns. The red tests are listed by name in 10-01-SUMMARY.md.
- [Phase 10]: OS-BASE and OS-DIFF stay open after plan 10-01. Later plans share both, and they are closed at the end of the phase.
- [Phase 10]: Plan 10-02: an authenticated phone socket is a slot of kind android in upstream's slots map, created only by _attachDevice in bridge.ts. It is never the default target, may send only answers and its own ping, and sits outside the extension pin. Sending to it is plan 10-03.
- [Phase 10]: A phone holds one of upstream's 16 browser slots. A phone that holds no slot is turned away with 1013 when slots plus extensions not yet named reach 16, the count the extension gate uses, so the hub never holds more browsers than a relay's roster lists.
- [Phase 10]: After plan 10-02 the vendored suite is 110 entries, 98 pass, 12 fail, all on the planned red list in 10-02-SUMMARY.md. It still needs --test-force-exit until plan 10-03. OS-SLOT and OS-DIFF stay open: plans 10-03 to 10-06 share them.
- [Phase 10]: Plan 10-03: every frame on its way to a phone passes one step in bridge.ts (_preparePhoneSend): the binding is re-read, the payload is narrowed, and the server stamps the device. The bridge answers agent:register for a phone itself, claims the agent against the cap, and the phone is never sent that frame. Claims end when the slot closes.
- [Phase 10]: A phone on this process's Wi-Fi listener is listed and reached in every bridge mode: hub, relay of any hub, disconnected, attached before connect resolves, and after a promotion with no extension. Known limits: a call in flight to it is rejected when the hub connection drops or the process leaves hub mode, and behind a hub that sends no roster the roster is that phone alone.
- [Phase 10]: A phone's answer is routed only when a recorded route names that phone for that id, in every mode, and a hub frame cannot settle a call to a phone its relay holds. bridge.ts differs from upstream 0.95.0 by 14 changed lines.
- [Phase 10]: After plan 10-03 the vendored suite is 156 entries, 150 pass, 6 fail, all closed by plan 10-04 and named in 10-03-SUMMARY.md. It returns without --test-force-exit. OS-SLOT, OS-RELAY, and OS-DIFF stay unchecked: OS-RELAY holds at the bridge level, no later plan lists it, and it needs checking off once plans 10-04 and 10-05 give it a tool-level path.
- [Phase 10]: Plan 10-04: a tool call routed to a phone is shaped or refused by one hook (phoneHook in phone/adapt.ts) called in both routed senders of agent-bridge.ts straight after the call is given its browser. It runs before the session registers, so a refused call sends nothing, not even agent:register, and does not move the session. agent-bridge.ts differs from upstream 0.95.0 by 12 added lines and runtime.ts by 2.
- [Phase 10]: Browser-only tools, the task runner, settings, and any message type the phone does not serve are refused with TOOL_NOT_ON_PHONE, the name of the tool, and a hint. Arguments that fit the upstream tool and not the phone (refresh-poll watches, a vault fill with no id or no ref, a site guide with no domain) are refused as invalid_arguments. The back tool is gone from the allowlist; go_back is the tool.
- [Phase 10]: fill_credential takes optional ref and username_ref and use_payment_method takes optional ref, for a phone only. The phone is sent exactly credential_id and ref (and username_ref when given). phoneHook removes those keys from a vault fill on every route that is not a phone, so a browser receives the keys upstream sends and never a ref.
- [Phase 10]: After plan 10-04 the vendored suite is 207 tests, 207 pass, 0 fail, 0 cancelled, 0 skipped, and returns without --test-force-exit, so any failure from here is new. The one red test in the repository is deploy/fsb-server/test/long-action.test.ts (plan 10-06). scripts/check-lan-interop.mjs was updated and not run; plan 10-06 runs it. OS-SLOT, OS-REFUSE, and OS-ADAPT are checked off. OS-DIFF and OS-RELAY stay open for plans 10-05 and 10-06.
- [Phase 10]: Plan 10-05: list_browsers and the Wi-Fi listener rule read the pairing file through readPhonePairings in bridge-auth.ts, which keeps no session for the process and returns no credential, because readBridgeAuthState makes a process keep the first session it reads. A connected phone's entry is built from fixed keys, with five fields copied from its mcp:get-diagnostics reply after checks; a paired phone that is away is in otherDevices.
- [Phase 10]: Plan 10-05: the Wi-Fi listener starts in the stdio server process only. startPhoneLanWhenNeeded opens it for a phone pairing that has not run out or a Wi-Fi code that is still good, and otherwise watches bridge-auth.json with fs.watchFile at one second and persistent false; --no-lan opens and watches nothing. The HTTP mode opens it only when pair_phone is called there for Wi-Fi. --phone on the server is one stderr line and nothing else.
- [Phase 10]: Plan 10-05: pair_phone learns its code was used through onPairingTokenConsumed in the same process; a timer one second after the code runs out removes the image when the code was used through another process. One chat-issued code is live at a time, calls take turns, and adb is given 15 seconds.
- [Phase 10]: Plan 10-05: pair_phone is registered in runtime.ts on the line after createServer and before annotateTools, and updates its own handle after registering, so tools/annotations.ts stays upstream's text and no stderr line about a missing annotation entry is written. runtime.ts differs from upstream by four added lines.
- [Phase 10]: Plan 10-05: the phone-only hint in list_browsers is given only when the session is in no browser; a session tied to a browser that is away keeps upstream's sentence.
- [Phase 10]: After plan 10-05 the vendored suite is 279 tests, 279 pass, 0 fail, 0 cancelled, 0 skipped, and returns without --test-force-exit. OS-LIST, OS-PAIR, OS-LAN-START, and OS-NOFLAG are checked off. OS-DIFF holds and stays open for plan 10-06. OS-RELAY stays open: a second server listing and reaching the phone is shown with the tools, a phone held by this process behind a stock hub is shown at the bridge level only, and no remaining plan lists it.
- [Phase 10]: Plan 10-06: the app answers mcp:get-diagnostics at the head of the phone tool chain with six fixed keys (kind, model, appVersion, foregroundPackage, foregroundLabel, windowCount) and no screen content, refuses with observation_unavailable while recording is blocked, takes recents and keycode_app_switch behind the protected-surface guard, and names fsb-mcp-server pair --phone and asking the agent on the pairing screen. BridgeClient.kt, GestureSink.kt, and the manifest are untouched.
- [Phase 10]: Plan 10-06: OS-DIFF and OS-PHONE are marked complete. OS-PHONE rests on JVM unit tests and source-text checks for the service function and the platform recents call; nothing was run on a phone and the by-hand check is logged in android/DEVICE-GAP.md.
- [Phase 10]: Plan 10-06: OS-BASE is left open. Its third sentence, stock browser behaviour unchanged, has a counterexample: this build's readBridgeAuthState keeps the first bridge session a process reads, where upstream's returns what the file holds. The reason is written under the requirement in REQUIREMENTS.md.
- [Phase 10]: Plan 10-06: OS-RELAY is left open. Its first sentence is shown through the tools in one test process. Its second names a stock FSB server and none was run; upstream accepts bridge-auth.json only with exactly five keys, so with one home directory a stock server rejects the file once a phone is paired. phone-held-tools.test.ts shows the part that needs no stock server: a server that does not own the hub port lists and reaches its own Wi-Fi phone through the registered tools.
- [Phase 10]: After plan 10-06 the full run is: vendored suite 281 tests, 281 pass; relay harness 34 of 34; Gradle 117 tests, 116 pass, 1 skipped by design (LanInteropTest); lint, the boundary check and its self-test, check-forbidden, and scripts/check-lan-interop.mjs all exit 0. The interop script ran the Kotlin client on the JVM against the real listener on the one-server build.
- [Phase 10]: Plan 10-06: all six plans of Phase 10 are executed and the phase is not marked complete. The code review and the phase verification are still to come, with the session write-back, the shared state file, and the two open requirements as their inputs.
- [Phase 10]: Plan 10-07: phone bindings, pairing codes, and the agent cap live in ~/.fsb/phone-auth.json (directory 0700, file 0600, replaced by rename), read and written by phone/phone-auth.ts alone. No phone path writes ~/.fsb/bridge-auth.json, and bridge-auth.ts and native-host/bootstrap.ts are byte-equal to upstream 0.95.0 again. The session a process kept, its write-back, and memoryTokens are removed.
- [Phase 10]: Plan 10-07: a one-time move takes phone keys an earlier build left in bridge-auth.json into phone-auth.json and rewrites the shared file with upstream's five keys and the same values. main() in index.ts calls it directly after parseArgs and before the command dispatch, so a serve or http start does not replace the browser session; every phone-state read runs it lazily first in a process that does not start in main(). index.ts gains 5 added lines and no changed one.
- [Phase 10]: Plan 10-07: the stdio server watches phone-auth.json, not bridge-auth.json. The binding check before a send, the Wi-Fi listener's secret lookup, the code store, and the agent cap read the phone file. Upstream's text refuses a device origin in four places, so no refusal of this build's own was kept.
- [Phase 10]: Plan 10-07: OS-BASE and OS-RELAY are ticked by the evidence rule in the plan. The OS-RELAY tick covers a phone on this process's Wi-Fi listener; a phone on the cable cannot attach while a stock server owns port 7225; a stock hub is represented by a stand-in hub and by upstream's own state functions. No real stock FSB server was run, and the by-hand step is in android/DEVICE-GAP.md.
- [Phase 10]: Plan 10-07: known limits recorded in docs/android-distribution.md: a stock serve or http start on a shared file that still holds phone keys writes a new session, and a stock stdio start writes nothing; a process of an earlier build keeps phone state in the shared file; install leaves an intact browser helper at the same version as it is; and a phone file that cannot be written at start stops the move, after which a serve or http start rotates the session as upstream does.
- [Phase 10]: After plan 10-07 the full run is: vendored suite 321 tests, 321 pass, 0 fail, 0 cancelled, 0 skipped; relay harness 34 of 34; the build, the boundary check and its self-test, check-forbidden, and scripts/check-lan-interop.mjs all exit 0. The Gradle counts from plan 10-06 stand because no file under android/app changed.
- [Phase 10]: Plan 10-07: all seven plans of Phase 10 are executed and the phase is not marked complete. The code review and the phase verification are still to come, with phone-auth.ts, the start call in index.ts, and the known limits as their inputs.
- [Quick 261215-udk]: At the owner's request on 2026-12-15, vendor/fsb follows the head of upstream PR 212, fsb-mcp-server 1.0.0 at 83b9b3bae898441ee134af7b9fc4cafd6fc0e512. The pull request is open, and its base is the 0.95.0 pin 1a9abc52. Pins are unchanged. Upstream files without phone edits are byte-equal to that head. Vendor again from main once PR 212 merges.
- [Quick 261221-3ya]: vendor/fsb follows PR 212's newer head fd37a397b57615ab6aac1486dd9a4a82f101f8b9, still 1.0.0 and still open. In upstream's new wait for a sleeping Safari an attached phone does not count as a browser, because a phone is never the default. Vendor again from main once PR 212 merges.
- [Quick 261221-5q5]: On 2026-12-21 the owner made authenticator apps the one exception to "Auto out of the box": they are Off until the owner sets the row by hand. Password managers, banks, Gmail and Messages stay Auto.
- [Quick 261221-5vr]: On 2026-12-21 the owner decided: the agent may leave FSB's own app and not open it, the settings tool on the phone changes only the theme, the pill's place, highlights, ripples and the screenshot size, and one agent at a time drives the phone. A gesture call in a session FSB unlocked is refused as gesture_blocked and the session stays open, which amends D-04 of 261216-j18.
- [Quick 261221-6gm]: A click by text and the option select_option presses are decided on the element itself, so neither skips an approval a click by ref would ask for. select_option never presses an option that needs the owner: it answers option_needs_approval with the ref. On the phone a selector is a ref, and a CSS one answers selector_not_ref.
- [Quick 261221-84k]: On 2026-12-21 the owner approved that the player draws the status pill and that a recording keeps its text: the client's name and the agent's status line, with quoted text and secrets blanked. This amends D-04 and D-09 of Phase 9. The stills and the agent's screenshots stay free of FSB's overlay, and there is no switch for it.
- [Quick 261221-8yq]: On 2026-12-21 the owner approved that the phone app reports the extension's anonymous telemetry to the same two addresses with the same payloads, with no FSB server change, and only while a terminal is connected, apart from one install announcement. Both switches start on. Task token receipts, Enterprise mode, Global Privacy Control, `/optout` and `/forget` are not ported.
- [Quick 261221-9he]: On 2026-12-21 the owner decided that `tokens_in` stays what the model read, the reverse of the extension's recorder, and that Settings shows the install ID. Erasing an install's reports and the wording of FSB's policy wait while the app is in beta.
- [Quick 261221-him]: FSB PR 212 merged on 2026-12-21 with the phone support in it, and npm's fsb-mcp-server 1.0.0 carries it, so the README installs the server with `npx`. Vendoring again from main is now due. A change to README.md is made in all 14 files, and scripts/check-readme.mjs fails until it is.
- [Quick 261221-i8r]: A phone that ends its own pairing says so in `device:unpaired`, and its record in ~/.fsb/phone-auth.json keeps `endedBy` until the next pairing or a day later. A server from before this cannot read that file meanwhile, so every MCP client is restarted after the global install is refreshed. PR 212 has merged, so this server change needs a pull request of its own against FSB's main; ask the owner first.
- [Quick 261221-i94]: On 2026-12-21 the owner decided that the Overview does not scroll and resizes to fit any phone. The graph and the spacing give way first, then the page under the header is drawn smaller, to 60%, or 50% with larger text. Only past that does it scroll, at full size, so Kill is always in reach. A part added to the Overview has to say how high it will be: no BoxWithConstraints, lazy list, FlowRow or Row weight, which ShellScreenTest forbids there.
- [Quick 261215-uvm]: Every dependency of the vendored server is bundled, as upstream's Chrome helper installer requires. qrcode, the phone work's one added dependency, joined bundleDependencies, and native-host/runtime-integrity.json is regenerated from the lock with upstream's rule. test/phone-packaging.test.ts holds the package to the contract; FSB_WRITE_RUNTIME_INTEGRITY=1 regenerates the file.
- [Quick 261215-v1r]: On 2026-12-15 the owner dropped the remote phone ("we are not doing relay server at all") and the task runner on the phone ("there will be no autopilot on the App"), and chose to remove the code. A phone pairs over the USB cable or the same Wi-Fi only. A pairing code, a pending code, or a saved binding that names any other purpose or address is refused; a saved one is deleted at start-up and before a reconnect, and never dialled. run_task, stop_task and get_task_status are refused on every phone: TOOL_ABSENT from the app, TOOL_NOT_ON_PHONE from the server, which sends nothing. deploy/fsb-server, vendor/fsb/mcp/src/relay, the remotes[] entry in server.json, the app's WakePolicy and docs/hardening/dumb-pipe.md are removed. There is no relay: do not create a Fly app, add routes to fsb-server, or deploy. The Fly app itself, upstream's browser autopilot, and Phase 10's local hub relay are unchanged.
- [Phase 11]: The owner's design of 2026-12-21 is vendored in design/fsb/phone/ and is the source for the app's screens. FSB PR #173's tokens and the overlay's motion stay as they were.
- [Phase 11]: The owner's choices: all 14 languages; no agents in the background; no blocked services row; Screenshot detail and Install ID stay beside the design's rows; the agent may use every saved login; waking and unlocking ship in every build, off by default.
- [Phase 11]: The vault's groups are gone from the app and stay in the file. An agent is kept from the recycle bin and from the lock screen PIN alone, which is matched by its FSB_DevicePin marker.
- [Phase 11]: Words live in res/values/strings.xml and are read through shell/Words.kt. The agent's answers, audit codes, recordings and logs stay in English. An app's name is read in the phone's own language in act/AppNames.kt alone.
- [Phase 11]: Google ML Kit text recognition 16.0.1 (bundled) reads a card. It adds about 46 MB to an APK with every processor type.
- [Phase 12]: The onboarding's text keeps CSS's line box and letter spacing. A tight heading reports its lines times the line height, and spaced text is moved by the share of the spacing Android puts before a line's first letter, measured once at run time; Android 15 puts none there (12-10).
- [Phase 12]: Where the onboarding differs from the owner's pictures and the pictures do not settle how it should be (the sizes on a 360 x 640 dp phone, the cue's fill in right-to-left languages), it is left as it is and raised as an owner's flag (12-10).
- [Phase 13]: Plan 13-01: the redesign's 26 new words are one block right after the settings_days plural in all 14 strings.xml files, pinned by SettingsWordsTest, so the merge with Phase 12's string deletions stays clean. No key is removed before 13-13.
- [Phase 13]: Plan 13-01: SettingsCopy.linkOver(dial) is one line with the address wrapped in leftToRight(), not a pair of parts; a caller that sets the address in mono finds leftToRight(address(dial)) in it. settings_link_over is %1$s · %2$s in every language.
- [Phase 13]: 13-02: the bridge times one mcp:ping at a time and takes the first mcp:pong after it as the answer (D-15); a ping unanswered after PING_MS is lost; no server change
- [Phase 13]: 13-02: accepted T-13-08c, a pong later than PING_MS pairs once with the next timed ping and reads low, since the pong has no id; display-only
- [Phase 13]: 13-02: pingEvery, the tick and restartPing never take the client's lock; fast 2 s pings go only to the authenticated socket, and every handshake restarts at the current rate
- [Phase 13]: 13-03: SettingsPalette holds each colour as the HTML writes it (rgba with a leading 0, so the scrim is rgba(0,0,0,0.6) and the menu shadow 0 10px 30px rgba(0,0,0,0.35)); traceGrid is the one value composed from the grid's fill and opacity attributes
- [Phase 13]: 13-03: the light Kill note colour is SettingsPalette.KILL_WARN_LIGHT (#a14f04); dark reads warningHue() at the use site; SettingsPalette's constructor is private, so only Dark and Light exist
- [Phase 13]: 13-03: the 11 ic_st_ drawables were generated from their svg lines; ic_ob_bell and ic_ob_check are reused and ic_back, ic_chevron and ic_shield_half match no design path; only ic_st_back is autoMirrored, so Back needs no autoMirror() modifier
- [Phase 13]: 13-03: SettingsMotion adds MENU_ORIGIN_X .9, PICTURE_OFF_ALPHA .38 and HUSH_LOW_ALPHA .45, and SettingsSizes adds the menu and confirm padding, switch radius and border and Back's radius, each pinned to the CSS by SettingsParityTest
- [Phase 13]: 13-04: a Settings choice is written on tap through SettingsWrites.phone/look (fresh read, one lock, then TelemetryGate.check and DebugLog.follow), launched by settingsWrite (UNDISPATCHED, NonCancellable + IO) from the panel's scope
- [Phase 13]: 13-04: the Settings stack is SettingsRoute string keys behind SettingsStack.Saver; push goes back to a route already lower down so each key is in the stack once, and restore rebuilds through push from Home
- [Phase 13]: 13-05: Settings pages are drawn from SettingsParts.kt and SettingsMenu.kt; StatusMark is lifted out of Header (unchanged); every click passes indication = null with the design's pressedWash, and FsbSwitch is drawn only while its row is one toggleable(role = Role.Switch)
- [Phase 13]: 13-05: a menu is a Popup(PopupProperties(focusable = true)) placed by the pure menuPosition (10 + 232 dp in from the row's end, 46 dp down, the drop mirrored above the row near the foot), with room around the menu for its blurred shadow; a confirm is ConfirmPanel in OverPanel, Cancel first, Back and the scrim cancel
- [Phase 13]: 13-06: On a trace box of another width the masks' px stops stay px and their percent stops follow the sweep of n x 3.5 dp, so the mask repeats with the pen; the static mask is 262 of 322 of that sweep — The research left other widths as an assumption; on the design's 322 box every value is the design's
- [Phase 13]: 13-06: The trace's step keeps floor(t / TRACE_STEP_MS); ConnectionTraceTest holds it equal to the whole-number floor(t x 92 / 4000) at every ms to 200 000 and at 100 001 large times — Keeps the plan's formula and its TRACE_STEP_MS link while ruling out a step landing early at whole seconds
- [Phase 13]: 13-06: When two beats overlap a trace column, the newest beat wins it — With the 2 s fast ping beats never overlap; a burst after a reconnect could
- [Phase 13]: 13-07: WatchRoundTrip holds the 2 s ping in LifecycleStartEffect, not the DisposableEffect D-15 names, and closes it in onStopOrDispose — A DisposableEffect lets go only when the page leaves composition, so a stopped activity would keep pinging every 2 s; LifecycleStartEffect lets go on stop and takes the hold again on start, D-15's own rule
- [Phase 13]: 13-07: The card button is 32 high inside its 1 dp border, 34 in all, with a 48 touch area centred on it, at end 16 and bottom 17 — The HTML's height is the content box, and the light Disconnected PNG measures 32 of fill and 34 outside, 17 above the card's inside edge
- [Phase 13]: 13-07: While a button shows, the card's text block keeps clear of it by the button's measured width plus 10 — In Russian, and with French's Not paired note, the words would run under the absolutely placed button at the default font; in English at the design's size the card looks as drawn
- [Phase 13]: 13-09: The Price as search field is the state-based BasicTextField with rememberTextFieldState, which is saveable — The value-based overload the plan named is deprecated in foundation 1.13; the look and the kept query are unchanged
- [Phase 13]: 13-09: The Price as row shows no value until the stored model is read, and a remembered flag lets one tap save and go back once — Before the read savedPriceAs gives (false, null), which would name each agent's default even with a model stored; two quick taps could otherwise pop past Agent and safety
- [Phase 13]: 13-09: The skeleton's pulse is the pure hushAlpha, read from one frame clock inside graphicsLayer, and stands at 1 under rememberCalm — Only drawing is invalidated, and the CSS keyframes, ease-in-out on each half and each row's -0.12 s delay are unit-tested
- [Phase 13]: 13-10: Developer reads phoneSettings().debugMode once into val debug for the switch and Export logs, so the row shows only once the log exists; the Install ID card returns before its section while no id exists; Reset and Clear keep one saveable flag per confirm
- [Phase 13]: 13-08: Nearby terminal leaves Address, Paired over and This phone empty until the host has read the binding's record (deviceId non-null), so no loopback address or android-legacy shows for a moment; the Unpair row and its confirm follow the same record
- [Phase 13]: 13-08: Round trip on Nearby terminal reads as the home card (cardRight); while reconnecting it is No answer yet with no pulse, since the pulse goes with a measured ms
- [Phase 13]: 13-08: The Language page's Same as phone row and its 14 languages are one radio group, since they are one choice
- [Phase 13]: 13-08: The theme thumb starts at the start (right in right to left), per UI-SPEC; its touch area is UI-SPEC's 50, centred on the 40 track inside the card's 56
- [Phase 13]: 13-11: Licence text keeps SettingsPage, its ScrollState and a plain column, and adds paragraphs 40 a frame while the page's end is within two screens (derivedStateOf on maxValue, value and viewportSize); ML Kit's 2.4 MB, 7,626-paragraph notices would otherwise lay out in one frame
- [Phase 13]: 13-11: Help's Discord is SettingsRow(enabled = false, onClick = null), not a control; the Prometheus mark keeps HelpScreen's fixed size (15.dp.asText() at 16) so it fits its 24 box at any text size
- [Phase 13]: 13-11: A licence entry is a local LicenceRow (title and two notes 2 apart), since SettingsRow has one note; Loading and the unreadable line follow the app's direction and only the licence paragraphs sit inside LeftToRight
- [Phase 13]: 13-12: WatchRoundTrip() is called once in SettingsHost, before SaveableStateProvider, so moving between the home and Nearby terminal keeps the same 2 s hold rather than releasing and taking it again
- [Phase 13]: 13-12: The Settings stack and its SaveableStateHolder live in ControlPanel above the player and the guided page; a page that leaves the stack has its saved state removed (settleStack), and tapping Settings on a Settings page settles to the home
- [Phase 13]: 13-12: ControlPanel also lost its unused val scope and the Toast and launch imports with the Save row; Phase 12's panel reads all three only in that row, so the 13-16 merge takes the removals cleanly
- [Phase 13]: 13-12: At the 13-16 merge, pass 12-08's guide to SettingsHost in place of { guided = true }, and settle the Settings stack to the home in 12-08's LaunchedEffect(unpairs)
- [Phase 13]: 13-13: LinkRow, LinkWords and GoesTo left ProductUi.kt with HelpScreen.kt and LicencesDialog.kt, their only callers; autoMirror stays for the onboarding
- [Phase 13]: 13-13: PillPosition.alignment() is private in ConfirmationActivity.kt, its one caller, so the approval sheet keeps the pill's edge
- [Phase 13]: 13-13: VOLUME_HINT, DELETE_FAILED, NOTHING_TO_DELETE, STANDARD, SHARPER, USB and WIFI stay, since in-file helpers main calls still read them; ic_file and ic_shield_half stay unread for the review
- [Phase 13]: 13-14: Binding expires on Nearby terminal reads "14 Feb (55 d left)" as SettingsTerminalUsb.html line 78 draws it, not the Overview tile's until caption (fix 5d0ab80)
- [Phase 13]: 13-14: border widths stay at the HTML's 1.5 dp although the design PNGs show 1 dp (Chrome floors CSS borders); the UI-SPEC's HTML number wins
- [Phase 13]: 13-14: 02/12 Price as loading is not reachable on the emulator (UsageMeter installs at service start); left for a real phone in 13-15's DEVICE-GAP, not faked
- [Phase 13]: 13-15: DEVICE-GAP's cable check names adb reverse tcp:7225 tcp:7228, the reverse install --phone sets up today, not the plan's older tcp:7225 tcp:7225
- [Phase 13]: 13-16: Phase 12 (a95c891, with quick task 261222-me6) merged into the Settings branch in the worktree as ef93d63; the Unpair effect also sends the Settings stack home, and SettingsHost takes the panel's scan and guide, so Help's Guided setup and the card's Pair open the onboarding
- [Phase 13]: 13-16: common_accessibility deleted in all 14 languages (2612767): 13-13 and 12-09 each removed the reader the other kept it for

### Roadmap Evolution

- Phase 8 added: Wi-Fi pairing. Closes TS-LAN with a TLS listener the phone pins by certificate fingerprint, a Wi-Fi QR from pair --phone, and the Android allowlist for a private wss:// dial.
- Phase 8 decisions (2026-12-11): the Wi-Fi listener is on port 7227, because 7226 is the server's own HTTP and native host port. The certificate comes from an encoder in the vendored server, with no new dependency. When the computer's address changes the phone asks for a fresh code; there is no discovery.
- Phase 9 added: Session playback. Replaces the Phase 6 action replay with look-only playback on the phone: a still at every agent action from the accessibility screenshot capability, and FSB's overlay drawn again by the player at the display's frame rate.
- Phase 9 decisions (2026-12-11): the owner rejected screen video because MediaProjection needs a consent tap per session, and set two conditions for keeping the feature: no permission prompt when recording, and overlay animation at 30 fps or better. Recordings stay on the phone; chat apps are recorded; playback is on the phone only.
- Phase 9 outcome (2026-12-11): no prompt holds by construction. The 30 fps condition is designed for and unmeasured, because no device was available; RD-PLAYBACK-FPS stays open until `adb shell dumpsys gfxinfo` is read during playback on a phone. The review excluded recordings from backup and phone-to-phone transfer.
- Phase 10 added: One server. The vendored server moves to upstream 0.95.0, a paired phone becomes a third browser kind (android) chosen with the browser argument, the running server takes no phone flag, and pair_phone shows the pairing QR as an image in chat.
- Phase 9 and Phase 10 were built at the same time, Phase 9 in the bilbao workspace and Phase 10 in the st-johns workspace, both from the end of Phase 8. Quick task 261212-li5 merged Phase 10 into the Phase 9 branch on 2026-12-12. On the merged server, get_session_replay and replay_session are listed for browsers and refused on a phone with TOOL_NOT_ON_PHONE and a hint.
- Phase 11 added (2026-12-21): Redesign. The owner redesigned the whole app and approved a 12-step plan for it. Decisions are in 11-CONTEXT.md: 14 languages last, no background agents, no "blocked services" row, Screenshot detail and Install ID kept, every saved login usable by the agent, wake and unlock in the release app and off by default.
- Phase 12 added (2026-12-22): Onboarding. The owner redesigned the first screens as a five-step onboarding (Welcome, Access, Pair, Allow, Done) and approved a plan for it. Their answers: every later pairing goes through the onboarding, it shows until it is done or skipped, Explore FSB glows and then opens Overview, and the work runs as a phase.
- Phase 12 outcome (2026-12-22): the owner's five-step onboarding is built and is the app's one pairing path: Welcome, Access, Pair with the camera inside the step, Allow and Done, with the extension's flights between them, in light and dark and in 14 languages. The old pairing page, the scanner and the Review page are deleted, with the 25 strings only they read. 12-10 compared every state it could reach with the pictures on the Android 15 emulator, fixed the headings' line box, the spaced letters and the resting planes where they differed, and found that nothing scrolls at 360 x 640 dp. Left for a phone: a pairing with a real computer (Paired, Done after a pairing and its glow), Wi-Fi with the computer out of reach, the S24's font, haptics, blur-in and the glow's cost, API 30, and TalkBack. They are in android/DEVICE-GAP.md, Phase 12.
- Phase 13 added (2026-12-22): Settings. The owner redesigned the Settings tab as a home with a live connection card and one page per topic, with no Save bar. Their answers: build it now in its own worktree beside Phase 12 and merge after Phase 12; keep Screenshot detail and Install ID in the new style; leave out Background agents and Blocked services. Decisions are in 13-CONTEXT.md.
- Phase 13 outcome (2026-12-22): the Settings tab is the owner's design, built 1:1 in the worktree branch `LakshmanTurlapati/settings-redesign`: a home with a live connection card, twelve pages, menus and confirms, no Save bar, and every choice applied on tap. The round trip is measured from the hub's existing pong, with no server change, and pings go every 2 s only while the Settings home or Nearby terminal shows (25 s otherwise). On a read-only Android 15 emulator with a made-up cable binding, the 33 reachable pictures per theme matched the design in dark and light after one fix (Binding expires), and the pings, the trace's colours, its stillness with Remove animations and a language relaunch behaved as decided. What waits for a phone is in `android/DEVICE-GAP.md`, "Phase 13: Settings".

### Pending Todos

None yet.

### Blockers/Concerns

Resolved in quick task 261215-v1r: the v1.0 audit's two open items, provider-backed task execution and FCM wiring, are closed by dropping them, not by building them. The owner dropped the remote phone and the task runner on the phone on 2026-12-15, so RD-LONGACTION, TOOL-A16, TOOL-A17 and TOOL-A18 are refusals, and RD-FCM is out of scope with the other seven remote-phone rows. Production LAN closed in Phase 8 on automated and desktop interop evidence; on-device acceptance is open. Device gaps are recorded separately. See .planning/v1.0-MILESTONE-AUDIT.md.

Resolved in plan 10-07: phone state and a browser FSB install no longer share ~/.fsb/bridge-auth.json. Phone bindings, pairing codes, and the agent cap are in ~/.fsb/phone-auth.json, and no phone path writes the shared file, which keeps upstream's five keys. The problem was present since Phase 2 and found in Phase 8. A shared file that still holds phone keys from an earlier build is moved once, at the start of the next command of this build. What remains is recorded as known limits in docs/android-distribution.md: a stock serve or http start that reaches such a file before this build has run once writes a new session, a process of an earlier build keeps phone state in the shared file until it is stopped, and a phone file that cannot be written at start stops the move. No real stock FSB server was run; the by-hand step is in android/DEVICE-GAP.md.

The signed release candidate in .context/release/ predates Phases 8 to 10 and quick task 261215-v1r. It needs a rebuild to carry Wi-Fi pairing, session playback, the one-server app changes (the mcp:get-diagnostics answer, the recents key, and the pairing copy), and the refusal of relay pairing codes and saved relay bindings.

RD-PLAYBACK-FPS is unmeasured: session playback's overlay frame rate, the owner's condition for keeping the feature, needs a phone. The six manual checks are in .planning/phases/09-session-playback/09-VALIDATION.md and android/DEVICE-GAP.md.

Resolved in quick task 261214-f7j: the pairing binding, a pending pairing code, and the vault entries are kept out of cloud backup and phone-to-phone transfer, beside the session recordings. The owner's answer on 2026-12-14 was "whichever is easy". Excluding them was chosen because a binding names one phone, and the vault's Keystore key never leaves the phone it was made on. A new phone pairs again with a fresh code. Whether a manufacturer's transfer tool honours the rules needs two phones and is in android/DEVICE-GAP.md.

Resolved in plan 10-07: a running server no longer keeps the first bridge session it reads, and nothing writes one back. This was found in plan 10-05. bridge-auth.ts is byte-equal to upstream 0.95.0, and persist in phone/pair-qr.ts writes the phone file only, so a pair --reset made while a server runs is not undone when that server pairs a phone or when pair_phone issues or cancels a code. Shown by shared-file.test.ts 'a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file'. See .planning/phases/10-one-server/deferred-items.md, items 1 and 6.

For the Phase 10 code review and verification, after plan 10-07: OS-BASE and OS-RELAY, which plan 10-06 left open, are ticked by the evidence rule in 10-07-PLAN.md, with the evidence and what was not run under each in REQUIREMENTS.md. The OS-RELAY tick covers a phone on this process's Wi-Fi listener; a phone on the cable cannot attach while a stock server owns port 7225, and a stock hub is represented by a stand-in hub and by upstream's own state functions. Nothing in Phase 10 was run on a phone, from a real MCP client, or beside a real stock FSB server; the by-hand steps are in android/DEVICE-GAP.md. The progress handlers count Phase 10 as complete because all seven plans have summaries: in plan 10-07 they ticked the Phase 10 line in ROADMAP.md, set its table row to Complete, and raised completed_phases to 9, and each was set back. The phase is not marked complete here: completed_phases leaves Phase 10 out until the owner approves it, which after the merge with Phase 9 (quick task 261212-li5) is 9 of 10.

Since quick task 261215-udk the vendored server is the head of an open upstream pull request (PR 212, 1.0.0), not a main commit. If the pull request changes before it merges, the vendored copy is behind it. Once it merges, vendor again from main so the owner's later diff is against a published version.

A re-vendor brings back upstream's runtime-integrity.json and bundle list without qrcode, and the Chrome helper then refuses the build with invalid-source-package. test/phone-packaging.test.ts fails until qrcode is back in bundleDependencies (then npm install --package-lock-only) and FSB_WRITE_RUNTIME_INTEGRITY=1 regenerates the file (quick task 261215-uvm).

Phase 12 waits for the owner's checks in 12-HUMAN-UAT.md and android/DEVICE-GAP.md, "Phase 12: the onboarding". The flags below are raised for the owner. Two were settled by the code review, and the last five came from it.

- Phase 12 owner flag: Done after Skip says "Tap Pair on Overview", but the unpaired Overview's button reads "Scan pairing QR" (the 2026-12-21 design).
- Phase 12 owner flag: The README's pairing-page captures, in all 14 languages, still show the old pairing page.
- Phase 12 owner flag: German says "WLAN" outside the onboarding, while the onboarding keeps "Wi-Fi" (D-21).
- Phase 12 owner flag: UD-25: Skip on a phone that already has a binding returns to the panel rather than showing "Set up later.". The design has no picture for that case.
- Phase 12 owner flag: The Allow facts replace TS-CONSENT's "... or the default, to Off or Ask", and Pair no longer names `fsb-mcp-server pair --phone` (OS-PHONE). Both are noted in REQUIREMENTS.md.
- Phase 12 owner flag: 12-08 removed the unpaired Overview's status line, so a failed Wi-Fi pairing no longer shows a line on Overview. It shows only on the Allow step's "Can’t find the computer".
- Phase 12 owner flag: The eyebrows in title case read unusually in Spanish, French, Portuguese, Russian and Vietnamese (12-06).
- Phase 12 owner flag: The new French and Korean strings use curly quotes where older strings use straight ones, and the Arabic pair phrase uses guillemets (12-06).
- Phase 12, settled by the code review: "Don't pair", and every other way from Allow back to Pair, now withdraws a pairing in flight (D-24, CR-51, X-01). One window stays without a new frame: a computer that stored the binding just before the phone's close reached it lists that binding until it expires.
- Phase 12 owner flag: Android's own words on Access follow stock Android, and Samsung names some differently, for example German "Eingabehilfe". The check is logged for the S24 in android/DEVICE-GAP.md, Phase 12 (12-06).
- Phase 12, settled by the code review: at 360 x 640 dp the steps are drawn at the small pictures' own scales (CR-01, D-10 amended). Measured on the emulator: Welcome .923 with its headline in two lines, Access .733 to .736, Pair .729 and Allow .741.
- Phase 12 owner flag: In right-to-left languages the rail moves to the left, but the cue's fill still grows from the left, as the design's CSS has it (`.cf{left:0}`). A reader of Hebrew or Arabic may expect it to grow from the right (12-10).
- Phase 12 owner flag: An Unpair on the computer (`pair --phone --forget`) now unpairs a connected phone at the computer's next send to it, and a binding that runs out while connected does the same (VG-01). A phone forgotten while offline is not told: the computer refuses it with the same close a slow handshake gets, so it keeps reconnecting until it is unpaired on the phone. Telling them apart needs a server change, its own pull request to FSB main (12-HUMAN-UAT.md item 1).
- Phase 12 owner flag: On Android 11 and 12 the onboarding's window is FLAG_SECURE while a read code is frozen in the finder, so for those seconds the owner's own screenshot is blocked too (IN-58). Android 13 and later are unchanged.
- Phase 12 owner flag: A code the computer refuses now reads "This code expired" (IN-54), and so do the computer's other 1008 turn-aways of a pairing socket, such as a first frame that arrives too late. Closes with 1011 and 1013 still read "Can't find the computer"; better words for them would need new strings.
- Phase 12 owner flag: A camera refused for good before this build, or blocked by device policy, offers Allow camera without the link to App info (IN-55).
- Phase 12 owner flag: In a window shorter than the design's smallest size, such as a split screen, the fixed header, rail and cue draw over a step's scrolled content. SB-01 keeps a focused control clear of them.

Phase 13's phone checks are in android/DEVICE-GAP.md, "Phase 13: Settings": first the round trip against a real computer over Wi-Fi and over the cable, then the pings' timing, real drops, Unpair, TalkBack, a Samsung, and the owner's S24 only when the owner says so. Settings was run on the emulator only, with a made-up binding and a throwaway terminal.

Phase 13's merge is done in the worktree only: 13-16 merged Phase 12's branch `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress` (at a95c891, which also carries quick task 261222-me6) into the Settings branch `LakshmanTurlapati/settings-redesign`, resolved the clashes so both phases hold, and ran every check on the merge. Merging back into the bilbao branch waits for the owner. D-04's deep code review and its fixes are done (13-REVIEW.md, 13-REVIEW-FIX.md); the verifier runs after the phase's plans through /gsd-execute-phase. Quick task 261222-me6's task 6, the Privacy screen switch on Agent and safety, is still to do once the merged branch is back on the bilbao branch: until then the privacy screen cannot be turned on from the app.

### Quick Tasks Completed

| # | Description | Date | Commit | Directory |
|---|-------------|------|--------|-----------|
| 261211-huo | Fix three review findings: camera settings stop, onDestroy recording order, pill bounce | 2026-12-11 | 5874939, c4330ce, fc4b8df | [261211-huo-fix-three-review-findings-camera-setting](./quick/261211-huo-fix-three-review-findings-camera-setting/) |
| 261212-li5 | Merge Phase 10 (one server) into this branch; name the replay tools in a phone's refusal | 2026-12-12 | cbc9bbe, 5e4b307, 1f25ed8 | [261212-li5-merge-phase-10-one-server-into-this-bran](./quick/261212-li5-merge-phase-10-one-server-into-this-bran/) |
| 261214-f7j | Keep the pairing binding, the pending pairing code and the vault entries out of backup and phone-to-phone transfer | 2026-12-14 | 852aea7 | [261214-f7j-keep-the-pairing-binding-the-pending-pai](./quick/261214-f7j-keep-the-pairing-binding-the-pending-pai/) |
| 261215-udk | Vendor the MCP server from upstream PR 212 (fsb-mcp-server 1.0.0), keeping the phone changes | 2026-12-15 | 9fa0919, d5f3c19, 9c89295 | [261215-udk-vendor-the-mcp-server-from-upstream-pr-2](./quick/261215-udk-vendor-the-mcp-server-from-upstream-pr-2/) |
| 261215-uvm | Bundle qrcode in the vendored MCP server so the Chrome helper installs from this build | 2026-12-15 | 9d40f35, 67a5bb2 | [261215-uvm-bundle-qrcode-in-the-vendored-mcp-server](./quick/261215-uvm-bundle-qrcode-in-the-vendored-mcp-server/) |
| 261215-v1r | Drop the remote phone and the phone task runner, and remove their code | 2026-12-15 | 16472c5, 1ab9add | [261215-v1r-drop-the-remote-phone-and-the-phone-task](./quick/261215-v1r-drop-the-remote-phone-and-the-phone-task/) |
| 261215-vs5 | Make the pairing scanner read the Wi-Fi pairing QR | 2026-12-15 | f36aafd, 1ddcea3 | [261215-vs5-make-the-pairing-scanner-read-the-wi-fi-](./quick/261215-vs5-make-the-pairing-scanner-read-the-wi-fi-/) |
| 261215-wu5 | Make the phone overlay behave like the Chrome extension | 2026-12-15 | f9e7221 | [261215-wu5-make-the-phone-overlay-behave-like-the-c](./quick/261215-wu5-make-the-phone-overlay-behave-like-the-c/) |
| 261216-0bo | Allow regular screenshots inside the phone app, except the vault | 2026-12-16 | 9d6e103, 841aca5 | [261216-0bo-allow-regular-screenshots-inside-the-pho](./quick/261216-0bo-allow-regular-screenshots-inside-the-pho/) |
| 261216-0kd | Make a phone on this Mac reachable from every agent: the phone listeners belong to the hub | 2026-12-16 | 9c9191b, 28a8391 | [261216-0kd-make-a-phone-on-this-mac-reachable-from-](./quick/261216-0kd-make-a-phone-on-this-mac-reachable-from-/) |
| 261216-27v | Write a README drafted like FSB's main README | 2026-12-16 | 3fe49bb | [261216-27v-write-a-readme-in-the-style-of-fsb-s-mai](./quick/261216-27v-write-a-readme-in-the-style-of-fsb-s-mai/) |
| 261216-10h | Match the phone overlay's motion 1:1 with the extension, and let the pill be dragged between the top and the bottom; then Chrome's edge glow alone, and the spins' spawn-pop, sweep and first-frame fixes | 2026-12-16 | bdbdea3, 79afdbe, b2e65ac, 1917b4b, 59e1e69, 29c4be4, 4d2d7a5, 70565b1, 5f20954, cd4c5c8, 12249cf, 48b9f8e | [261216-10h-match-the-phone-overlay-s-motion-1-1-wit](./quick/261216-10h-match-the-phone-overlay-s-motion-1-1-wit/) |
| 261216-0id | Make the phone snapshot match FSB's grammar: only lines that matter, state flags, unique refs, a stale-ref sentence, and a scroll header that reads the list | 2026-12-16 | 4bec18f, fd9bf6b, 62b9d83, 881db77, 8cdc7be, a30d613 | [261216-0id-make-the-phone-snapshot-match-fsb-s-snap](./quick/261216-0id-make-the-phone-snapshot-match-fsb-s-snap/) |
| 261216-0s3 | Make phone actions do what they say and report what changed: the list in front scrolls, gestures are awaited, the settle wait catches late changes, and the change report is real | 2026-12-16 | b14ba35, 8579260, 14f440f, de98489, 706029c | [261216-0s3-make-phone-actions-do-what-they-say-and-](./quick/261216-0s3-make-phone-actions-do-what-they-say-and-/) |
| 261216-11l | Make the phone's listings honest and useful: recent apps, one app block, settings pages that rank, an empty vault list, sessions per run with a drop grace, and memory that fills | 2026-12-16 | d0dd389, a8f29b9, 7561aa3, a5b8a26 | [261216-11l-make-the-phone-listings-honest-and-usefu](./quick/261216-11l-make-the-phone-listings-honest-and-usefu/) |
| 261216-2pi | Give every phone refusal code a reason and a next step, write a refusal that stops the agent before the stop, and answer a declined hold as confirmation_denied | 2026-12-16 | f5d9ab2, 019ce9a, ea4c324, 3dc585d, a6a4502, b8ae8ea | [261216-2pi-give-every-phone-refusal-code-a-reason-a](./quick/261216-2pi-give-every-phone-refusal-code-a-reason-a/) |
| 261216-302 | Play the showcase brand fold, "Full Self-Browsing" folding into the FSB mark, as a 2.5 s launch splash; one launch screen-recorded on the S24 Ultra | 2026-12-16 | 1bb9dab, aab98da, 111d09a, 8431d0c, 017f5bf, fa5162e, c675726 | [261216-302-play-the-showcase-brand-fold-as-a-2-5-s-](./quick/261216-302-play-the-showcase-brand-fold-as-a-2-5-s-/) |
| 261216-4ct | Make the phone vault a KeePass file in FSB's format, with one fingerprint per use: kotpass, FSB's model, one wrapped vault key, a plaintext agent index, FSB's list keys, a card fields map, and a move from the old entries; device check pending | 2026-12-16 | 468d802..83f0c90 | [261216-4ct-make-the-phone-vault-a-keepass-file-in-f](./quick/261216-4ct-make-the-phone-vault-a-keepass-file-in-f/) |
| 261216-600 | Let the owner set each app to Auto, Ask or Off, queue Ask like FSB with a Grant the agent cannot tap, and keep a redacted audit log with export; device check pending | 2026-12-16 | 95320a9..4438007 | [261216-600-let-the-owner-set-each-app-to-auto-ask-o](./quick/261216-600-let-the-owner-set-each-app-to-auto-ask-o/) |
| 261216-9nc | Open straight on the control panel, show tokens, cost, requests, success rate and binding expiry on Overview, rename the stop a red Kill Switch, make the notification red with Kill and re-post it after a swipe, and centre the version; device check pending | 2026-12-16 | 8c7105e..d4f9789 | [261216-9nc-open-straight-on-the-control-panel-show-](./quick/261216-9nc-open-straight-on-the-control-panel-show-/) |
| 261216-fhw | Fix the pairing page, control panel, vault, QR scan and reply-grant screens to portrait, leave the approval sheet free so it never rotates the app the agent drives, and pin it with a manifest test; device check pending | 2026-12-16 | 05ef86f..4371f8c | [261216-fhw-lock-the-fsb-app-to-portrait](./quick/261216-fhw-lock-the-fsb-app-to-portrait/) |
| 261216-cvu | Give the vault its own tab with FSB's vault icon, a 6-digit PIN that locks the tab only, an optional fingerprint unlock on its own key, login and card forms in FSB's order with groups, CVV, expiry and billing, KeePass .kdbx import and export that FSB's engine opens, and every shown secret kept out of the accessibility tree; device checks pending | 2026-12-16 | 7ad8a3a..f2ed0ef | [261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic](./quick/261216-cvu-give-the-vault-its-own-tab-with-fsb-s-ic/) |
| 261216-hhy | Expand the control panel's Settings tab into five groups: Appearance; Connection with the paired terminal, binding expiry, Reconnect automatically and Unpair; Sessions and storage with retention, a storage limit, Delete all recordings and Clear app memory; Agent and safety with the volume kill, a 10 to 20 s approval window that never outlives the server's wait, screenshot detail and Price as; Data and about with Reset usage metrics, notifications, Accessibility settings, every open-source licence in the app, and the centred version; device checks pending | 2026-12-16 | b0094c9..4af32a8 | [261216-hhy-expand-the-control-panel-settings-into-f](./quick/261216-hhy-expand-the-control-panel-settings-into-f/) |
| 261216-pn4 | Make every app Auto out of the box with no app blocked: Off answers app_off and Ask answers app_ask, and neither stops the agent; no_go is no longer produced; the permission controller and the package installer are switchable rows, Auto by default, where every tap raises the on-phone approval and a tap on one not in front is refused (system_screen_not_in_front); the Sensitive badge is a hint only; device checks pending | 2026-12-16 | 7776cf3..f07096d | [261216-pn4-make-every-app-auto-out-of-the-box-with-](./quick/261216-pn4-make-every-app-auto-out-of-the-box-with-/) |
| 261216-pn6 | Fill like FSB: the fingerprint is asked only at the Vault tab's door; logins fill with no prompt and cards keep the Fill your card? sheet with no fingerprint after it; the vault key is wrapped by fsb.phone.vault.key, usable only while the phone is unlocked and has a screen lock; an older vault updates once behind one fingerprint in the tab and fills answer vault_update_pending until then; VaultActivity removed; the approval sheet keeps only Decline and Allow; device checks pending | 2026-12-16 | 3819d89..b01f14d | [261216-pn6-fill-like-fsb-fingerprint-only-at-the-va](./quick/261216-pn6-fill-like-fsb-fingerprint-only-at-the-va/) |
| 261216-j18 | Protected agent sessions, debug builds only and off by default: wake an asleep or locked phone for a screen call, wait 20 s for the owner's unlock, keep a full-screen touch-to-lock layer up while the agent acts through refs, relock and verify on a touch, a raw gesture or approval, a dropped connection, another agent, a restart, task end or 60 s idle, hold every call after an interruption until Resume agent, send the agent the interruption once through the server, and a test lock screen with a synthetic PIN that Auto-Login fills; the real lock screen is never typed into; device checks pending | 2026-12-16 | 19fd358..a7b8135 | [261216-j18-protected-agent-sessions-wake-the-phone-](./quick/261216-j18-protected-agent-sessions-wake-the-phone-/) |
| 261216-tr0 | Real lock-screen PIN auto-unlock, debug builds only and off by default, stacked on j18: the device PIN is a hidden vault entry (BrowserHideEntry + FSB_DevicePin marker, added and edited in the Vault tab, never in any agent list or fill) with one copy under a no-auth key fsb.phone.lockpin.aes that works while the phone is locked, written only by the owner's Save, switch-on or Use it anyway and cleared on switch-off, no screen lock, a different build's copy or a lost vault key; on a wake the KeyguardAutoUnlock walker enters the PIN into the system bouncer (One UI ViewGroup keycaps read via their enclosed digit TextView) and presses the Samsung OK key it re-scans for after entry, pressing OK only on a positively-confirmed full entry; at most one submission per wake, a circuit breaker disables auto-unlock after any non-unlock exit, the PIN never reaches the bridge, logcat, the recording, the audit log or the usage meter; confirmed on the owner's S24 Ultra 2026-12-21 (wake, PIN, OK, unlock, relock, no failed attempt burned) | 2026-12-21 | efdfafe..70763eb | [261216-tr0-real-lock-screen-pin-auto-unlock](./quick/261216-tr0-real-lock-screen-pin-auto-unlock/) |
| 261221-3ya | Re-vendor the MCP server from upstream PR 212's new head fd37a397, still 1.0.0, keeping the phone work; an attached phone does not stop an unnamed call from waiting for a sleeping Safari | 2026-12-21 | d134101, 41f679e | [261221-3ya-re-vendor-the-mcp-server-from-upstream-p](./quick/261221-3ya-re-vendor-the-mcp-server-from-upstream-p/) |
| fast | Open the server's phone support as FSB [PR 226](https://github.com/fullselfbrowsing/FSB/pull/226), stacked on PR 212, and record it here; opened from an FSB checkout, not from this repository | 2026-12-21 | records only | - |
| 261221-59i | Show the app's launcher name on the overlay's pill when an agent writes its package in visual_reason, on the phone alone with no MCP server change; checked on the S24 ("Opening Calculator", "Switching to Settings") | 2026-12-21 | b96375a | [261221-59i-phone-overlay-pill-shows-the-app-s-name-](./quick/261221-59i-phone-overlay-pill-shows-the-app-s-name-/) |
| 261221-5q5 | Start authenticator apps Off, whatever the default, until the owner sets the row, and remember typed text as a secret only from a password or one-time-code field; first of three tasks from the UAT; phone checks after the third | 2026-12-21 | 0a5b368 | [261221-5q5-authenticator-apps-start-off-and-typed-t](./quick/261221-5q5-authenticator-apps-start-off-and-typed-t/) |
| 261221-5vr | Let the agent leave the FSB app but not open it, answer the settings tool on the phone, refuse a gesture in an unlocked session without ending it, and give the phone to one agent at a time; second of three tasks from the UAT; phone checks after the third | 2026-12-21 | f8a876c | [261221-5vr-fsb-own-screen-settings-tool-gestures-in](./quick/261221-5vr-fsb-own-screen-settings-tool-gestures-in/) |
| 261221-6gm | Make seven phone tools do what their names say: select_option, right_click, click by text, scrolls to an edge, drags near the system's edges, region and element screenshots, and navigate in one browser tab; third of three tasks from the UAT; checked on the S24, with a fix for a scroll that lost its list; four checks still open | 2026-12-21 | 86206d0, a71c6a2 | [261221-6gm-tool-fidelity-on-the-phone-real-select-o](./quick/261221-6gm-tool-fidelity-on-the-phone-real-select-o/) |
| fast | Push the settings tool for a phone and the newer refusal words to FSB [PR 212](https://github.com/fullselfbrowsing/FSB/pull/212)'s branch as 9933a1707, now that PR 226 is merged into it, and record it here | 2026-12-21 | records only | - |
| 261221-84k | Show the status pill in session playback again: the player draws it with the live pill's own code from what each action's recording keeps; older recordings play without it; not yet checked on the S24 | 2026-12-21 | 4a5a148 | [261221-84k-show-the-status-pill-in-session-playback](./quick/261221-84k-show-the-status-pill-in-session-playback/) |
| 261221-8yq | Anonymous telemetry on the phone app, the same as the extension's in PR 212: usage beats and failure diagnostics while a terminal is connected, with two switches in Settings; not yet checked on the S24 | 2026-12-21 | e273207 | [261221-8yq-anonymous-telemetry-on-the-phone-app-usa](./quick/261221-8yq-anonymous-telemetry-on-the-phone-app-usa/) |
| 261221-9he | Show the install ID in Settings, and count a read as the client its agent last named; the first reports checked on the S24, the rest cut short when the owner stopped the agent | 2026-12-21 | 88229f4 | [261221-9he-show-the-install-id-in-settings](./quick/261221-9he-show-the-install-id-in-settings/) |
| 261221-gbv | Fix the three findings of the branch review: a capability's approval in the app's language, only the supervisor's own question as the sheet's title, and the Save bar closed after every language choice; not run on a phone | 2026-12-21 | 00930bd | [261221-gbv-fix-the-review-findings-approvals-in-the](./quick/261221-gbv-fix-the-review-findings-approvals-in-the/) |
| fast | Reload the vault status when an agent switch is saved, so a switch the owner turned off does not come back on after Import or Export is cancelled; unit tests only, not run on a phone | 2026-12-21 | 8e17a41 | - |
| 261221-him | A README like FSB's: pairing and use over Wi-Fi need no USB or wireless debugging, a rotating image of the real app, `npx` install, and all 14 languages, with a script that holds the 14 files together; the translations have had no native reader | 2026-12-21 | 880be74 | [261221-him-readme-wifi-screenshots-languages](./quick/261221-him-readme-wifi-screenshots-languages/) |
| 261221-i8r | Tell the agent when the phone was unpaired or stopped: the app's last frame says why, the server ends that pairing and every call and list_browsers say to pair again; checked with the phone's own client on the desktop, not run on a phone; not upstream | 2026-12-21 | 9be2790, 37fa637 | [261221-i8r-tell-the-agent-when-the-phone-was-unpair](./quick/261221-i8r-tell-the-agent-when-the-phone-was-unpair/) |
| 261221-i94 | Fit the Overview on one screen without scrolling: the graph and the spacing give way first, then the page is drawn smaller; it scrolls only in a split screen and on small phones with very large text; checked on the Android 15 emulator, not run on a phone | 2026-12-21 | dca1b67 | [261221-i94-fit-the-overview-on-one-screen-without-s](./quick/261221-i94-fit-the-overview-on-one-screen-without-s/) |
| 261222-14t | A 15-second clip of the agent at work in the README, ending on the Overview, in light and dark and all 14 files, and the Overview captures retaken with the one-screen layout; recorded on the Android 15 emulator, not on a phone | 2026-12-22 | 971884e | [261222-14t-readme-clip-overview](./quick/261222-14t-readme-clip-overview/) |
| 261222-me6 | The agent on a phone FSB woke, 1:1 to the owner's design of 22 December 2026: an orange line that rises into a tab in place of the pill, and the privacy screen, a cover of glowing pixels that hides the app, with screenshots taken from under it on Android 14 and later; the app stays hidden at the wake, a turn, the end and Kill; Kill whole on the lock screen. Its Privacy screen switch is on Phase 13's Agent and safety page. Checked on the Android 15 emulator, not on a phone | 2026-12-22 | 8efec05 | [261222-me6-agent-on-a-locked-phone-and-the-privacy-](./quick/261222-me6-agent-on-a-locked-phone-and-the-privacy-/) |
| 261223-30e | FSB wakes the phone only when it can also unlock it: turning waking on asks for the lock screen PIN, and the two switches are one choice; a call on a phone it cannot wake is refused with the reason and the pairing stays; an unlock by the owner starts no session; a PIN that fails turns waking off after 5 s; Resume agent in the notification. In 14 languages. Checked on the Android 15 emulator, and three locked wakes and a refused call on the owner's S24 | 2026-12-23 | 1c0f7ad, 510fad5, 80c6f25 | [261223-30e-waking-the-phone-needs-a-pin-fsb-can-unl](./quick/261223-30e-waking-the-phone-needs-a-pin-fsb-can-unl/) |
| 261223-4ut | Two findings of the branch review: the injection guard no longer reads the lock screen with waking on, where a notification could stop the agent and remove the pairing, and One UI's OK key is known by its id in any language. Checked on the Android 15 emulator before and after; the Samsung key in another language is not checked on a phone | 2026-12-23 | 967016c, 1dbed2a | [261223-4ut-lock-screen-guard-and-samsung-ok-key](./quick/261223-4ut-lock-screen-guard-and-samsung-ok-key/) |

## Deferred Items

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none)* | | | |

## Session Continuity

Last session: 2026-12-23T01:44:37.151Z
Stopped at: Completed 13-16-PLAN.md: Phase 12 merged into the Settings branch in the worktree; merging back into the bilbao branch waits for the owner
Resume file: None
