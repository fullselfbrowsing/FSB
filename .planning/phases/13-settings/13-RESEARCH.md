# Phase 13: Settings - Research

**Researched:** 2026-12-22
**Domain:** Jetpack Compose screens copied 1:1 from an HTML design, a Canvas trace, a round-trip measure on an OkHttp WebSocket, and a page stack without a navigation library
**Confidence:** HIGH for the design's numbers and the code facts (read from the files), MEDIUM for the recommended structure (it is a recommendation, and no build was run)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### The owner's answers (2026-12-22)
- **D-01 Built now, in its own worktree, beside Phase 12.**
  - The work lives on branch `LakshmanTurlapati/settings-redesign`, in `.context/tmp/wt-settings`, made from `e72fc96` (12-05 recorded).
  - Phase 12 is still executing 12-07 to 12-10 in the bilbao tree. 12-08 and 12-09 also edit `SettingsTab.kt`, `SettingsActions.kt`, `HelpScreen.kt`, `ControlPanel.kt` and the 14 `strings.xml` files.
  - Nothing in this phase touches the bilbao tree.
  - When Phase 12's last plan lands, the last plan of this phase merges the bilbao branch into this one and resolves the clashes. It then runs every check again and merges back.
  - What 12-08 brings must hold after the merge:
    - an Unpair lands on Overview (12 D-02);
    - Help's Guided setup, and Pair, open the onboarding;
    - the strings 12-09 deleted stay deleted.
- **D-02 Screenshot detail and Install ID stay, in the new style.** The design leaves both out. Phase 11 D-04 kept them, and they are kept again.
  - **Screenshot detail** is a menu row on Agent and safety, under Calls, after Action change reports.
    - It is drawn as Session replay's Detail menu: "Standard, 720 px wide" and "Sharper, 1080 px wide, more storage".
    - Its note says that this sets the size of the picture the agent gets.
  - **Install ID** is a row in Privacy and data's Sharing card.
    - It shows the label, and the id in monospace as the row's note.
    - A tap copies it, as `InstallIdRow` does now; Android 13 and later show their own copy notice.
    - The row shows only once an id exists, as now, and its hint becomes the card's note.
- **D-03 Background agents and Blocked services are left out.** Phase 11 D-02 and D-03 still hold:
  - An ordinary app cannot run another app on a hidden display.
  - Nothing on the phone is blocked.
  - Developer is drawn without its "Experimental" heading and card.
  - Legal is drawn without its Blocked services row, and the Blocked page is not built.
  - Everything else on both pages is 1:1.
- **D-04 The work runs as this GSD phase.** It has a UI-SPEC, a deep code review with its fixes, and the verifier.

#### Fidelity
- **D-05 1:1 with the HTML.**
  - One CSS px is one dp; font sizes are sp. The README's measures are the floor:
    - page margin 24 and group gap 16;
    - card corner 12 and border 1;
    - rows at least 56 high, with 16 padding at the sides;
    - row title 15/21 medium, and note 13/18;
    - page title 24/30 semibold, and group heading 14/20 medium;
    - icon 18 high in a 24 box;
    - switch 44 x 24 with an 18 thumb;
    - trace 96 high, with its lights 3.5 apart.
  - Each state in `screens.csv` has its own page, and its PNG is the picture to match.
  - Pages taller than the screen scroll: Language at 1128, Agent and safety at 1066, Help at 1585.
- **D-06 Palette.** The design's colours are already the app's theme, set in `FsbProductTheme` in `ProductUi.kt`:
  - dark: `#000000` page, `#0a0a0a` card, `#94a3b8` muted, borders `rgba(255,255,255,.08)`, dividers `.07`, `#32251e` / `#ffb49a` / `#ccc2dc` in the tab bar;
  - light: `#fffdfb` page, `#ffffff` card, `#1f1a17` / `#675d57` text, `#af4016` accent, `#ffe6d9` / `#873811`.
  - Values the theme does not hold come from the HTML into named constants, not a new theme:
    - the menu surface: dark `#1b1b1c` with border `rgba(255,255,255,.14)` and shadow `0 10px 30px rgba(0,0,0,.35)`;
    - the dialog surface `#141414`;
    - the status dot `#22c55e`;
    - the light divider `rgba(41,29,20,.09)`;
    - the trace's colours.
  - `dynamicColor` stays false.
- **D-07 Fonts.** As everywhere else in the app:
  - The design's Roboto is the system sans.
  - Its Droid Sans Mono is `FontFamily.Monospace`.
  - The wordmark is `Wordmark()`.
  - Nothing new is bundled.
- **D-08 Icons.** The design's Font Awesome Free SVGs become vector drawables, `ic_st_*`, each crediting CC BY 4.0 in its first comment. Paths already in the app are reused (`ic_back`, `ic_chevron`, `ic_external`, `ic_help`, `ic_scale`, `ic_shield_half` and the tab bar's icons) where they match. Every new drawable is named in `design/fsb/PROVENANCE.md`.
- **D-09 The switch is FSB's, not Material's.**
  - 44 x 24, a 1.5 border, an 18 thumb at 1.5 inset.
  - Off: border `#64748b`, track `#141414`, thumb `#94a3b8`.
  - On: track and border are the accent, and the thumb is `#141110`, moved 20.
  - Light takes the light page's values.
  - It moves in 0.2 s.
  - Its role is Switch, with the row as one toggleable.
- **D-10 Menus and confirms are the design's.**
  - **A menu:**
    - It opens under its row at the right: 232 wide, 6 padding, a 12 corner, and the `pop` .14 s entrance, `cubic-bezier(.2,.8,.3,1)`, from scale .94 at a 90% / 0 origin.
    - Its items are radio items at least 48 high, with a 16 check that fades and scales in over .16 s.
    - A tap outside closes it, as does Back.
  - **A confirm:** a 320 wide panel with a 28 corner over a `rgba(0,0,0,.6)` scrim, the title 24/32, the body 14/20, and text buttons 40 high. Cancel is in the accent and the action in the danger hue (`#e57373` in dark).
- **D-11 Reduced motion** (`ValueAnimator.areAnimatorsEnabled()` false, as elsewhere): the trace stands still, and the switch, check and menu entrance change at once.

#### The home
- **D-12 Header.** The home has the wordmark, then the status at the right: an 8 dot and the 13 sp label.
  - The label comes from `overviewStatus` (`ShellScreen.kt`): Bound, Reconnecting, Disconnected, Not paired, FSB off or Paused.
  - The dot colour follows the design for each.
  - A sub-page has a 48 Back at -19, the same status, then the page title.
- **D-13 The connection card.**
  - **Bound:** the trace, "Nearby terminal", the round trip (a pulse icon and `{ms} ms`), and the address with its transport: `192.168.1.24:7227 · Wi-Fi` or `127.0.0.1:7225 · USB cable`.
    - The address comes from `SettingsCopy.address(dial)` and the transport from `SettingsCopy.transport(dial)`.
    - A tap opens Nearby terminal.
  - **Reconnecting:** the trace in grey, and "No answer yet" in place of the ms.
  - **Disconnected:** the trace in red, and a Reconnect button that does what Overview's does (`PhoneAccessibilityService.active?.reconnectNow()`). The card opens the disconnected form of Nearby terminal.
  - **Not paired:** no trace, "No terminal", "No pairing is stored on this phone.", and Pair. Pair is the panel's `scan`, the same callback as Overview's Pair, so after the merge it opens the onboarding.
  - **FSB off with a stored binding:** the stored facts without a live trace, as in the design's "Unpair, FSB off" page.
- **D-14 The lists.**
  - First card: Appearance, Language, Agent and safety, Session replay, and the Notifications switch.
    - The switch is on only while the agent notification can show (`agentNotificationShows`).
    - A tap goes through `notificationsTapped`, as now.
  - Second card: Privacy and data, Help, Legal, Developer.
    - Developer's value reads "On" while debug mode is on.
  - Then the version line, the version mark and `versionName`, letter-spaced as drawn.
- **D-15 Round trip.**
  - **No server change.** The hub already answers every phone `mcp:ping` with `{type:'mcp:pong', ts}` (`vendor/fsb/mcp/src/bridge.ts`, `_handlePhoneMessage`).
  - **Measuring:** `BridgeClient` notes when it sends a ping and takes the first `mcp:pong` after it as the answer, with one ping in flight at a time. The pong carries no id. A pong with nothing in flight is ignored. A socket that is replaced or dropped forgets what was in flight.
  - **Publishing:** `HandsetState` gets the latest round trip in ms, or null before the first answer and after a drop. It also gets the recent beats, enough for the trace.
  - **Fast pings:** while the Settings home or the Nearby terminal page is on screen and the app is in the foreground, the ping interval is 2 s. Otherwise it is 25 s, as now.
    - The screen asks for this through a `DisposableEffect` on the running service.
    - When the screen leaves, or the activity stops, the interval goes back to 25 s.
    - The first fast ping is sent at once, so the ms shows without a 2 s wait.
    - OkHttp's own 25 s `pingInterval` is not changed.
  - **Kept as they are:** UsageMeter, the failure classifier, the icon activity and the debug log keep ignoring ping and pong. Faster pings must not count as agent activity, a call, or a session.
- **D-16 The trace.**
  - A Compose `Canvas` copy of `html/Settings.html`'s trace:
    - the 322 x 96 dot grid, with lights 3.5 apart and r .9, at opacity .085 under the vertical fade mask;
    - the beat paths at their three stroke widths and opacities;
    - the side masks, the fading trail and the bright head;
    - the `pen` animation, which moves the mask 322 over 4 s in `steps(92)`.
  - One beat is drawn for each answered ping. A slow answer makes a beat later, and the ms shows the latest.
  - Colours:
    - orange `#ff6b35` while bound (light: the page's accent);
    - grey while reconnecting;
    - red `#ef4444` once disconnected;
    - each as the matching page draws it.
  - It stands still under reduced motion (D-11).

#### The pages
- **D-17 Nearby terminal.**
  - The facts card: Round trip (live), Address, Paired over (Wi-Fi or USB cable), This phone (`SettingsCopy.terminalName`), and Binding expires (`SettingsCopy.bindingExpires`, with "(55 d left)").
  - Reconnect automatically, with its note.
  - Unpair this agent: a danger row, then the confirm. The confirm has the "FSB on" or "FSB off" body (`SettingsCopy.unpairBody`, worded as the design's two pages) and calls `SettingsActions.unpair`.
  - The disconnected form drops Round trip and adds a Reconnect row.
- **D-18 Appearance.**
  - Theme is a three-part segmented control: System, Dark, Light.
  - Pill position is the two phone pictures with their labels, then the note "Choose an edge, or drag the pill during a run.". The existing `PillPositionPicker` is redrawn to the design if it differs.
  - Then a card with Animated action highlights and Tap ripples.
- **D-19 Language.**
  - "Same as phone", with the phone's language as its note.
  - "All languages": the 13 others and English, each under its own name (`Languages.nameOf`). The chosen one has a check.
  - A tap applies through `Languages.choose`.
- **D-20 Agent and safety.** In order:
  - **Kill:** Volume down ×3 kills the agent. Its note is the "notifications on" or "notifications off" form (the AgentMuted page).
  - **Approvals:** the Approval timeout menu, 10, 15 or 20 s, then its note.
  - **Locked phone:** Allow agent to wake phone, then its note.
  - **Calls:** Action change reports with its note, then Screenshot detail (D-02).
  - **Price as:** a row with the model's name, or "Each agent's default model", then the note "Applies to calls from now on.".
  - **Open accessibility settings:** a secondary button.
- **D-21 Price as.**
  - A page with a search field, then "Each agent's default model", then every priced model's name with its id in monospace. The chosen one has a check.
  - Typing filters by name or id. "No matching models" shows when nothing matches.
  - While the meter loads, the page shows the design's loading skeleton (SettingsPriceLoading).
  - A stored model the table does not price is still listed, by its id, as now.
  - A tap saves (`UsageMeter.savePriceAs`) and goes back.
- **D-22 Session replay.**
  - Record sessions.
  - Recordings: the Detail, Keep recordings for (7, 30 or 90 days) and Storage limit (128, 256 or 512 MB) menus, then "At most 30 sessions are kept. The oldest recordings go first.".
  - Delete all recordings: a danger row, then its confirm, as `SettingsActions.deleteAllRecordings` runs now, and its toast.
- **D-23 Privacy and data.**
  - **Sharing:** Send anonymous usage data and Share failure diagnostics, each with the design's note.
    - Failure diagnostics stays off and disabled while usage is off, and comes back as it was.
    - Then Install ID (D-02).
  - **On this phone:** Reset usage metrics and Clear app memory, each a danger row with its confirm and its toast.
- **D-24 Developer.** Debug mode, then Export logs with the note "Writes detailed logs for troubleshooting.".
  - Export logs works only once debug mode is saved on, as now.
  - Debug mode off deletes the log through `DebugLog.follow`.
  - There is no Experimental group (D-03).
- **D-25 Help.**
  - The existing Help rows on the new page header: Getting started, Guided setup, Support & FAQ, Project, Research, Blog, Community.
  - Guided setup stays the panel's `guide`. Phase 12 makes it the onboarding.
  - Help is now a page in the Settings stack, so the panel's `helping` flag goes.
- **D-26 Legal.**
  - Legal posture and Privacy policy: outside links (`HelpLinks.LEGAL`, `HelpLinks.PRIVACY`).
  - Open-source licences: a page.
  - Blocked services is not shown (D-03).
- **D-27 Licences.**
  - The Open-source licences page lists `OpenSourceLicences.kt`'s entries as drawn: name and version, licence, and holder.
  - An entry with a licence text opens the Licence text page, a scrolling monospace text under the licence's name.
  - These replace `LicencesDialog.kt`, and the text sources it uses are reused.

#### Behaviour
- **D-28 No Save bar.** A choice saves when it is tapped, off the main thread:
  - `PhoneAppearance.save` and `PhoneSettings.save`, which is what `SettingsDraft.save` did one store at a time;
  - `TelemetryGate.check()` after a reporting switch;
  - `DebugLog.follow()` after debug mode;
  - `UsageMeter.savePriceAs` for Price as;
  - `Languages.choose` for a language, last, since it redraws the screen.

  Then:
  - The pages read the stores through their listeners (`phoneSettings()`, `appearance()`), so a write by the agent's `settings` tool shows at once.
  - `SettingsDraft`, `savedSettings()`, the panel's `draft` and its Save/Discard row are removed.
  - The words only they used are removed: `ShellCopy.UNSAVED`, `DISCARD`, `SAVE` and `SAVED`, unless something else reads them.
  - `AgentSettings`' KDoc about "the app's own Save" is reworded.
- **D-29 The stack.**
  - `SettingsTab` keeps a saveable route: Home, Terminal, Appearance, Language, Agent, PriceAs, Replay, Privacy, Developer, Help, Legal, Licences, LicenceText(entry).
  - Back pops one page, and a page's own Back does the same.
  - The bottom tab bar shows on every page. Tapping Settings while on a Settings page goes back to the home.
  - Each page keeps its scroll. Leaving the tab and coming back returns to the page that was open.
  - The Safeguard request, the player and the onboarding keep their current routing in `ControlPanel`.
- **D-30 TalkBack.** These read as in the design's `aria` names:
  - each page title as a heading;
  - Back as "Back";
  - the card as one button that names the terminal and the round trip;
  - each menu row as "has popup";
  - each menu item as a radio item;
  - each switch row as a switch.

#### Words, records, devices
- **D-31 Languages.** Every word is in `values/strings.xml` and the 13 other folders, through `SettingsCopy`, and `LanguagesTest` passes.
  - New keys go in one block beside the `settings_` keys, so the merge with 12-09 stays small.
  - Words no longer read are deleted in all 14 folders.
  - These stay as they are: product and model names, the terminal's `pair --phone --forget` command, `android-…` names, addresses, and units' digits.
  - What the agent receives, audit codes and logs stay in English.
- **D-32 Records.**
  - A Settings section in `design/fsb/PROVENANCE.md`, with the zip's hash and the new drawables.
  - A Phase 13 section in `android/DEVICE-GAP.md`, with the checks by hand on a real phone, among them the round trip against a real computer over Wi-Fi and over USB.
  - ROADMAP and STATE.
  - No Co-Authored-By trailer, and no emoji.
- **D-33 Devices.**
  - The plan's approval allows installing and running the debug build on an emulator to compare with the PNGs.
  - Only AVD `Medium_Phone_API_35` exists, and Phase 12's 12-10 uses it too. This phase starts its own instance with `-read-only` on a port of its own, for example `-port 5584`, and drives only that serial.
  - It never runs while Phase 12's emulator check is running; check `adb devices` and Phase 12's state first.
  - The screen is sized so the area inside the system bars is 384 dp wide at 2x, and the emulator's settings are put back afterwards.
  - The owner's S24 is used only when the owner says so.

### Claude's Discretion
- How the files are split and named. Suggested: `SettingsParts.kt` (scaffold, card, rows, switch, menu, confirm), `SettingsHome.kt`, `SettingsPages.kt`, `PriceAsPage.kt`, `LicencePages.kt` and `ConnectionTrace.kt`, all in the flat `shell` package.
- How the trace is drawn in Compose: a `Canvas` with a frame clock, or a precomputed path list.
- How the fast ping is held: a counter on the service, or a flag in `BridgeClient` set through the service.
- The translations' wording.

### Deferred Ideas (OUT OF SCOPE)
- Background agents, and a Blocked services list (D-03).
- A live trace drawn from real round-trip history, beyond one beat per ping, unless the design's script asks for it.
- The README's screenshots of Settings, which change with this phase. Updating them is for the owner to ask.
</user_constraints>

<phase_requirements>
## Phase Requirements

The roadmap names no requirement IDs for Phase 13 ("Requirements: none new; the owner's design and their answers of 2026-12-22 are the contract"). The five roadmap success criteria stand in for them. [VERIFIED: .planning/ROADMAP.md lines 491-501]

| ID | Description | Research support |
|----|-------------|------------------|
| SC-1 | The home, every page, menu and confirm, and each connection state match the design's picture on a 384 dp screen in light and dark | Screen inventory, Component specs, Palette constants, Icons |
| SC-2 | A choice applies when tapped, no Save bar; Unpair, Delete all, Reset and Clear ask first | No Save bar, Confirm dialog, Writes helper |
| SC-3 | The card shows the round trip, measured about every 2 s while Settings shows; orange, grey, red trace; still with Reduce Motion | Round trip, The trace |
| SC-4 | Screenshot detail and Install ID kept in the new style; Background agents and Blocked services not shown | Agent and safety page, Privacy page |
| SC-5 | Every word in English and 13 more languages | Word map, New keys, Deleted keys |
</phase_requirements>

## Summary

The phase replaces one long Material page with a small, hand-held page stack of flat cards drawn from FSB's tokens. Everything it needs is already in the project: Compose (BOM 2026.11.01, ui 1.13.0, foundation 1.13.0, material3 1.5.0), `lifecycle-runtime-compose` 2.10.0, OkHttp 5.5.1, and the app's own `CubicBezier`, `OverPanel`, `Wordmark`, `Header`, `VersionLine` and stores. No new package is added. [VERIFIED: android/app/build.gradle.kts and the Gradle cache]

The design is exact enough to copy number for number. The trace is a sweep monitor: the dots are static and a stepped mask sweeps across them, one 3.5 dp column every 4000/92 = 43.48 ms. That makes one 46-column gap per 2 s, which is one beat per 2 s ping. The cleanest port is a pure Kotlin model that turns (now, recent answers, state) into one alpha per dot, plus a Canvas that draws it, with the grid cached. The model can be tested on the JVM against the design's paths, which this research extracted column by column. [CITED: design/fsb/settings/html/Settings.html]

The round trip needs only phone changes. The hub answers each phone ping with a pong that has no id and carries the server's own clock. So the phone has to time it on its own clock and count outstanding pings, so that it times only a ping sent with nothing else in flight. The one hard rule is that a fast ping may never reach a socket before its `device:auth` frame. Both the LAN listener and the hub's own port reject a socket whose first frame is anything else, and OkHttp queues a frame sent before the open. So fast pings go only to the authenticated socket. [VERIFIED: vendor/fsb/mcp/src/bridge.ts lines 2662-2693, lan-listener.ts lines 225-330, bridge.ts line 2418]

The biggest planning risk is the merge. About 30 source pins in 10 test files read `SettingsTab.kt`, `ControlPanel.kt`, `HelpScreen.kt` and `LicencesDialog.kt` as text. Phase 12's 12-08 rewrites the same `ControlPanel` lines this phase rewrites.

**Primary recommendation:** Keep `SettingsTab.kt` as the home file. It keeps `internal fun SettingsTab(` ending in `VersionLine`, and the four shared helpers keep their signatures. Put the parts, the pages, the trace and the stack in new files. In `ControlPanel`, give the Settings tab its own branch outside the shared scroll column. Write the round trip as a counter of outstanding pings in `BridgeClient`, fed to `HandsetState` through a new callback. Fast pings go through a service method held by `LifecycleStartEffect`.

## Architectural Responsibility Map

| Capability | Primary tier | Secondary tier | Rationale |
|------------|-------------|----------------|-----------|
| Round-trip timing (send time, pong match, reset on drop) | Phone bridge (`BridgeClient`, scheduler thread "fsb-phone") | Hub (answers only, unchanged) | Only the phone owns both ends of the measure on one clock; the pong's `ts` is the server's `Date.now()` |
| Ping interval (2 s or 25 s) | Accessibility service (`PhoneAccessibilityService`) | Compose screen (asks through an effect) | The service owns the bridge; the screen only says it is showing |
| Latest ms and recent beats | Process state (`HandsetState`) | — | Every other connection flag already lives there and is collected by the panel |
| Trace drawing | Compose UI (`ConnectionTrace.kt`) | Pure model (JVM-testable) | Drawing is per frame; the maths is testable without Android |
| Settings writes | Off-main helper (`Dispatchers.IO`) | Stores (`PhoneSettings`, `PhoneAppearance`, `UsageMeter`) | Writes touch the disk; the stores' listeners push the new values back to every open page |
| Language change | Main thread (`Languages.choose`) | System `LocaleManager` (API 33+) | It recreates the activity or sets system state |
| Page stack and scroll | `ControlPanel` (hoisted, saveable) | `SettingsTab` host | It has to survive tab switches and the recreate after a language change |
| Destructive actions | `SettingsActions` (unchanged) | Running service when present | Already routed through the service, or the files when the service is off |

## Project Constraints (from CLAUDE.md)

- Never run applications automatically. The emulator runs only under D-33's approval, and research ran nothing.
- No emoji anywhere: code, logs, markdown, strings. `SettingsCopyTest.hasEmoji` and `LanguagesTest` enforce it for strings.
- No Co-Authored-By trailer, ever (project CLAUDE.md overrides the session's attribution reminder).
- Planning docs are committed (this research was told not to commit).
- Every word in `values/strings.xml` plus 13 language folders; `LanguagesTest` fails on a missing key; agent-facing text, audit codes and logs stay English.
- Colours, type, shape and elevation come from FSB tokens; Material3 only for behaviour and layout; `dynamicColor` false; no Material You.
- Body is the system sans; technical text is the platform monospace; Poppins 100/900 for the wordmark only; no Font Awesome font (vector drawables of its SVGs are what the app already does, credited CC BY 4.0).
- Radii 8/12/18/24, 4 dp grid, motion 150/250/400 ms eased, no bounce, spring or scale-in on app screens, honour reduced motion. D-10 explicitly keeps the menu's `pop` scale-in from .94; treat it as the owner's exception for this design, like the overlay, splash and onboarding exceptions.
- Raw secrets never cross the bridge. Settings must never read `readSecret` or `readFingerprint` for display (pinned today in `SettingsCopyTest` line ~340).
- Tests are written beside the code (no TDD gate), JUnit 4.13.2, `node --test` only for the server (not touched here).
- Deep code review after the phase, with fixes.
- Device checks: log and continue when a real phone is needed and not available.
- GSD workflow: changes go through `/gsd-execute-phase`.

## Standard Stack

No new dependency. Everything below is already on the classpath. [VERIFIED: android/app/build.gradle.kts lines 43-57; ~/.gradle caches]

### Core (already present)
| Library | Version | Purpose here |
|---------|---------|--------------|
| Compose BOM | 2026.11.01 (ui 1.13.0, foundation 1.13.0, material3 1.5.0) | Canvas, Popup, BasicTextField, selectable, semantics |
| androidx.lifecycle:lifecycle-runtime-compose | 2.10.0 (transitive) | `LifecycleStartEffect` with `onStopOrDispose`, `LifecycleEventEffect` (verified in the AAR: `LifecycleStartStopEffectScope`) |
| androidx.compose.runtime saveable | via BOM | `rememberSaveable`, `rememberSaveableStateHolder`, `listSaver` |
| OkHttp | 5.5.1 | The socket (unchanged; `pingInterval` stays 25 s) |
| kotlinx.coroutines | 1.9.0 (per the licences list) | `Dispatchers.IO`, `NonCancellable` |
| JUnit | 4.13.2 | Unit tests and source pins |

### In-project helpers to reuse
| Helper | Where | Use |
|--------|-------|-----|
| `CubicBezier`, `CssMotion.EASE` | `indicator/CssMotion.kt` line 9, 40 | `pop` `(.2,.8,.3,1)`, segmented `(.2,.8,.2,1)`, switch and check `ease` |
| `OverPanel` / `LocalPanelCover` | `shell/PanelCover.kt` | Confirm dialog over the whole panel, tab bar included; TalkBack sees only the cover |
| `Header(status)` | `shell/ProductUi.kt` line 131 | Home header; its dot colours already match the design (Bound `#22C55E`, Reconnecting `warningHue()`, else muted) |
| `Wordmark()`, `VersionLine()` | `ProductUi.kt` lines 103, 338 | Home header and last line (VersionLine is pinned by PhoneDesignTest) |
| `sentences(...)` | `shell/Words.kt` line 80 | Joins two sentences with the language's own space (for the Replay note) |
| `leftToRight(text)` | `shell/Words.kt` | Keeps the address and the `android-…` name in order in Hebrew and Arabic |
| `phoneSettings()`, `appearance()` | `PhoneSettings.kt` line 149, `PhoneAppearance.kt` line 43 | Listener-backed reads; a write by the agent's `settings` tool shows at once |
| `MemoryPrefs`, `ContextWrapper(null)` fake | `test/.../shell/PhoneSettingsTest.kt`, `TelemetryGateTest.kt` line 89 | JVM tests of the write helper |

### Alternatives considered
| Instead of | Could use | Tradeoff |
|------------|-----------|----------|
| Hand-held route list | `androidx.navigation:navigation-compose` | A new dependency, its own back stack and transitions, and a clash with the panel's existing hand routing. Not worth it for 13 flat pages. |
| `Popup` with own surface | Material3 `DropdownMenu` | DropdownMenu's own entrance animation, minimum width and tonal colours would have to be fought; the design's `pop` is specific |
| `OverPanel` confirm | Compose `Dialog` / `AlertDialog` | A Dialog is a separate window with the platform's dim, not exactly `rgba(0,0,0,.6)`; AlertDialog carries Material's shape and type |
| Per-dot alpha model | Offscreen layers with `BlendMode.DstIn` gradients (a literal CSS mask port) | Both work; the model is testable on the JVM against the design's numbers, which is what the verifier needs |

**Installation:** none.

## Package Legitimacy Audit

Not applicable: the phase installs no external package. slopcheck was not run because nothing is installed.

## Screen inventory

The pages are all 384 wide. `main` has padding 24 and a gap of 16 between sections; the tab bar is 80 high. Numbers are dp and sp. Where light differs it is given after a slash. [CITED: design/fsb/settings/html/*.html]

### Shared frame
- Home header: `Wordmark()` (Poppins 24, glyph 21) left. Status right: 8 dot, gap 7, label 13/24 muted.
- Sub-page header: a column with gap 10.
  - A 34-high row holds a 48 x 48 Back (radius 24, margin-left -19) and the status at the right.
    - The Back icon is a chevron-left, 10.6 x 17, viewBox 320 x 512, filled `#f1f5f9` / `#1f1a17`, aria-label "Back".
  - Then the h1: 24/30, weight 600, letter-spacing -0.2.
- Status dot: Bound `#22c55e`; Reconnecting `#e6b844` / `#d97706`; Disconnected, Not paired and FSB off `#94a3b8` / `#675d57`. `Header()` already draws exactly these (Paused `#EAB308`, Stopped `#EF4444`). [VERIFIED: ProductUi.kt lines 131-146]
- The whole `main` scrolls, header included, between the status bar and the tab bar. This applies to Language, Agent, Help, Licences and Licence text.

### Home (`Settings.html`, 932 high)
1. Header.
2. Connection card (states below).
3. First list card. Each row has an 18-high muted icon in a 24 box, and no trailing chevron:
   - Appearance (palette);
   - Language (globe);
   - Agent and safety (terminal, 20.3 x 18);
   - Session replay (circle-play);
   - Notifications (bell 15.8 x 18), a switch row.
4. Second list card:
   - Privacy and data (user-shield 22.5 x 18);
   - Help (circle-question);
   - Legal (scale 22.5 x 18);
   - Developer (screwdriver-wrench). It carries an "On" badge while debug is on (`SettingsDebugOn`).
     - The badge: padding 1/7, 1 border, radius 6, background `#141414`, 12/16, letter-spacing .2, muted.
5. Version line: monospace 12, letter-spacing 4.71, muted, the 8 x 8 triangle, then `0.1.0`.

Muted home (`SettingsMuted`): the Notifications switch is off.

### Connection card states (home)

The card is a section with a 1 border and radius 12. The inner link has padding 6 and radius 12. Its trace box is 322 x 96, radius 7, background `#000000` / `#fbf6f1`, with an inset 1 ring `rgba(255,255,255,.05)` / `rgba(41,29,20,.06)`.

The text block has padding 10 10 6:
- Line 1: the title at 16/22, weight 600. On the right, at gap 6, 14/20, ls .1, muted: the right-side content below.
- Line 2: margin-top 3, 12/16, ls .2, muted. The address in mono with ls -0.09, then " · Wi-Fi" or " · USB cable".

| State | Header status | Trace | Title | Right side | Line 2 | Button | Card tap |
|-------|---------------|-------|-------|-----------|--------|--------|----------|
| Bound (Wi-Fi) | Bound | orange | Nearby terminal | pulse icon 15 x 15 (stroke 2.2) and `{ms} ms`, tabular figures | `192.168.1.24:7227 · Wi-Fi` | none | opens Nearby terminal |
| Bound (USB) `SettingsUsb` | Bound | orange | Nearby terminal | same | `127.0.0.1:7225 · USB cable` | none | opens Nearby terminal |
| Reconnecting | Reconnecting | grey weak beats | Nearby terminal | spinner 13 x 13 (rotating, 1.1 s linear) and "No answer yet" | address · transport | none | opens Nearby terminal (the design links it) |
| Disconnected | Disconnected | red flat | Nearby terminal | empty | address · transport | Reconnect | opens the disconnected Nearby terminal |
| Not paired | Not paired | grid only | No terminal | empty | No pairing is stored on this phone. | Pair | not a link |
| FSB off with binding | FSB off | grid only (recommended) | Nearby terminal | empty | stored address · transport | none (recommended) | opens Nearby terminal in its FSB-off form |

The button is placed absolute at right 16, bottom 17:
- 32 high, padding 0 13, radius 10, 1 border;
- 14/20, weight 500, ls .1;
- background `#141414` / `#f5f0eb`.

The FSB-off card has no picture in the design; the recommended form above follows D-13's "stored facts without a live trace". [ASSUMED]

The state mapping follows `overviewStatus` and `OverviewTab`'s card choice:
- `!bound && pairedButOff` is FSB off;
- `!bound` is Not paired;
- `reconnecting && waiting` is Disconnected;
- `reconnecting` (with or without `unreachable`) is Reconnecting;
- otherwise Bound. Paused is still bound, so the trace stays orange and the header says Paused.

[VERIFIED: ShellScreen.kt line 54, OverviewTab.kt lines 45-51]

### Nearby terminal (`SettingsTerminal`, `TerminalUsb`, `TerminalLost`, `Unpair`, `UnpairOff`)
1. Header, with h1 "Nearby terminal".
2. Facts card, with dividers running 16 to 16:
   - Round trip: a 16 x 16 pulse and the ms, 15/21 weight 400 muted. It is dropped when disconnected or FSB is off.
   - Address: mono 14/21, ls -0.22.
   - Paired over: Wi-Fi or USB cable.
   - This phone: mono `android-qzflok6h` (`SettingsCopy.terminalName(deviceId)`).
   - Binding expires: "14 Feb (55 d left)" (`SettingsCopy.bindingExpires`).
   - Disconnected form only: an accent "Reconnect" row after Binding expires.
3. Card with the Reconnect automatically switch. Below it, the note `settings_reconnect_hint`.
4. Card with the danger row "Unpair this agent". It opens the confirm.
   - The body is `unpairBody(name, serviceOn, bound)`, already worded as the two design pages. [VERIFIED: words match SettingsCopy.unpairBody and the design's Unpair and UnpairOff bodies]

### Appearance
1. h2 "Theme", then a card with padding 8/12 holding the segmented control:
   - 40 high, 1 border, radius 10. The thumb is a third of the width, spanning -1 to +1, radius 10.
   - Thumb colours: border `rgba(255,107,53,.45)` with background `#32251e` in dark; `rgba(175,64,22,.4)` with `#ffe6d9` in light.
   - It slides by 0, 100 or 200 % over .25 s, `cubic-bezier(.2,.8,.2,1)`.
   - Each label is 14/20, weight 500, role radio. Colour: off `#94a3b8` / `#675d57`, on `#ffb49a` / `#873811`.
2. h2 "Pill position", then a card holding a radiogroup (aria-label "Pill position"): centred, gap 28, padding 16 16 10.
   - Each choice is a column with gap 8 and padding 0 8 4: a picture, then "Top" or "Bottom" at 14/20.
   - The picture is 88 x 112, radius 15, 1.5 border `rgba(255,255,255,.16)` on `#000` / `rgba(41,29,20,.2)` on `#fff`. The selected border is `#ff6b35` in both themes.
   - Inside, an 85 x 109 drawing:
     - a camera dot at (42.5, 7), r 2;
     - a home bar at (30.5, 103), 24 x 2.5, rx 1.25;
     - both in `rgba(255,255,255,.22)` / `rgba(41,29,20,.24)`.
   - A pill group at (14.5, 15) for Top or (14.5, 74) for Bottom, opacity .38 off and 1 on:
     - a 55 x 22 rect, rx 10, fill `#000000` / `#201917`, stroke `#ff6b35`;
     - bars 16 x 2.6 `#f5f1ed` and 20 x 2 `#a79383`;
     - a dot at (46, 7.5), r 2.2, `#ff6b35`.
3. Note "Choose an edge, or drag the pill during a run."
4. Card with Animated action highlights and Tap ripples (switch rows).

`PillPositionPicker.kt` draws a different, older picture (one 104 x 200 phone with a stepping marker). It is replaced by the two-picture radiogroup. No test reads it. `PillPosition.alignment()` in that file is used nowhere else (`ConfirmationActivity` uses a property `.alignment`). [VERIFIED: grep]

### Language (1128 high)
1. Card: "Same as phone" radio row. Its note is the phone's language name, and it has a check.
2. h2 "All languages", then a card of 14 radio rows, each in its own language:
   - English, Español, Deutsch, Français, Português (Brasil), Bahasa Indonesia, Tiếng Việt, Русский, עברית, العربية, 日本語, 한국어, 简体中文, 繁體中文.
   - These are `Languages.all` in that order. [VERIFIED: Languages.kt lines 25-40]
3. The check is the 13.1 x 15 Font Awesome check, in the accent colour.

### Agent and safety (1066 high; `SettingsAgent`, `AgentMuted`, `Timeout`, `Model`)
1. h2 Kill: switch "Volume down ×3 kills the agent".
   - Note: `settings_volume_hint_notified`.
   - Muted form: `settings_volume_hint_unnotified` in the warning colour `#e6b844` / `#a14f04`. Warn when `!volumeKill && notificationShows == false`, as now.
2. h2 Approvals: "Approval timeout" menu row (value "20 s"), menu 10 s / 15 s / 20 s. Note `settings_approval_hint`.
3. h2 Locked phone: switch "Allow agent to wake phone", note `settings_wake_hint`.
4. h2 Calls: switch "Action change reports", note `settings_changes_hint`. Then (D-02) the "Screenshot detail" menu row, with the two two-line items and its new note. Recommendation: the Calls card holds both rows with a divider, then the Screenshot note follows below the card. [ASSUMED: layout of the added row]
5. Card: "Price as" row.
   - Its value is "Each agent's default model" or the model's name (`OverviewCopy.modelName`), then the 11 x 11 chevron-down, as drawn.
   - Note "Applies to calls from now on."
6. Card: "Open accessibility settings", an accent text row, as the HTML draws it. D-20 calls it a "secondary button", but the HTML draws a row.
   - It calls `openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), ...)` as now.

### Price as (`PriceAs`, `PriceLoading`)
1. Search field:
   - 48 high, radius 12, 1 border, background `#141414` / `#f5f0eb`, padding-start 44;
   - a 16 x 16 magnifier at start 16, top 16;
   - text 15 sp, ls .1;
   - the placeholder and label are "Search models"; the focus outline is 2 accent.
2. Card list:
   - "Each agent's default model", then each model: its name at 15/21, and its id in mono 12 (ls -0.09) inside a 13/18 note.
   - The checked row carries the 13.1 x 15 check.
   - Dividers come before each row, and the first is hidden.
3. Filter: `"$label $id".lowercase()` contains `query.trim().lowercase()`. The default row is filtered by its own words too, as in the design script. If nothing matches, one muted row "No matching models" (15/21 weight 500, min 56).
4. Loading:
   - The input is disabled. The list is one card with `role=status` and label "Loading models".
   - It has 8 rows, each min 64, with two bars 12 high (radius 6) and 9 high (radius 5) at gap 8, in `#141414` / `#f5f0eb`.
   - Bar widths: 140/96, 118/104, 126/112, 118/104, 132/104, 118/104, 118/104, 126/112.
   - `hush`: 1.4 s ease-in-out infinite, opacity 1 to .45 at 50 %, each row delayed -0.12 s more. It stands still under reduced motion.

### Session replay (`Replay`, `Detail`, `Keep`, `Limit`, `DeleteAll`)
1. Card: Record sessions switch.
2. h2 Recordings, then a card with three menu rows:
   - Detail: two-line items at min 56, "Standard" / "720 px wide" and "Sharper" / "1080 px wide, more storage". The row's value shows only "Standard" or "Sharper".
   - Keep recordings for: 7, 30 or 90 days.
   - Storage limit: 128, 256 or 512 MB.
3. Note "At most 30 sessions are kept. The oldest recordings go first.". Build it as `sentences(KEEP_HINT, STORAGE_HINT)`: both keys exist and are pinned, so no new key is needed.
4. Card: danger row "Delete all recordings", then the confirm (title, body and "Delete all" are existing keys) and the existing toasts.

### Privacy and data
1. h2 Sharing, then a card with the usage switch, then its note.
2. A section (no heading) with a card holding the failure-diagnostics switch, then its note.
   - While usage is off, the switch reads off, is disabled, and the note becomes `settings_failure_reports_off`, as now.
   - The design draws no disabled state. Recommendation: the row at alpha .5, as Help's disabled Discord row. [ASSUMED]
3. D-02 Install ID: recommended as a third section in the same pattern.
   - A card with one row: title "Install ID", and the id in mono as the note.
   - Then the hint `settings_install_id_hint` as the note below the card.
   - Shown only once an id exists, re-read on resume, as `InstallIdRow` does. [ASSUMED: placement; the design puts every Sharing control in its own card with the note under it]
4. h2 On this phone, then a card with two danger rows, "Reset usage metrics" and "Clear app memory", each with its existing confirm and toast.

### Developer (`Developer`, `Debug`)
1. Card: Debug mode switch. While debug is on, a divider and an accent "Export logs" row follow.
2. Note "Writes detailed logs for troubleshooting." (`settings_debug_hint`) in both states. The design shows the same note when on, so `settings_debug_hint_on` is no longer read.
3. No Experimental section (D-03).

### Help (1585 high)
- The rows are list cards with muted Font Awesome icons. Outside links carry the 12 x 12 external icon; Guided setup has none.
- Card 1: Getting started (`ic_rocket`), Guided setup (`ic_route`), Support & FAQ (`ic_life_ring`).
- Project: Source code (`ic_code` 22.5), Issues (`ic_bug`), Release notes (`ic_history`), Stats (`ic_chart_line`), License (`ic_gavel`).
- Research: h2 with margin 4 16 2, then the note "The other projects we are building" (margin 0 16 8).
  - Rows: Lattice (`ic_lattice` 25), Concierge (`ic_concierge` 25 x 13), PhantomStream (`ic_phantomstream` 25), and Prometheus as Poppins "PM" 15/16.
- Blog: Independent research (`ic_flask`), Webwright (`ic_webwright`), Grok Bot (`ic_robot` 15.8), All posts (a new icon). There are no captions.
- Community: X (`ic_x`), then Discord, disabled at opacity .5 with "Temporarily unavailable".
- Gone from Help: the Privacy policy tile (now only on Legal), the accent tiles, and the All posts button.

### Legal
- No icons; dividers run 16 to 16.
- Rows:
  - Legal posture, with caption "Automation, audit retention and consent", outside;
  - Privacy policy, with caption "How FSB handles data", outside;
  - Open-source licences, with caption "What FSB is built with", an inner link with no chevron.

### Open-source licences
- Each row has the name and version at 15/21 weight 500, then the licence and the holder as two notes.
- Rows come from `OpenSourceLicences.all(hasVaultGlyph)`. Keep `getIdentifier("ic_vault", "drawable", ...)`, since the glyph may not exist.
- In the design only the entries that have texts are links, and the others are plain.

### Licence text
- The h1 is the licence's name, for example "Apache License 2.0".
- Paragraphs are 13/19, ls .15, muted, gap 12, wrapping anywhere.
- The HTML draws sans paragraphs, not monospace. This conflicts with D-27's "monospace" (see Open Questions).

### Tab bar
Unchanged. It is identical to Phase 11's design, which the panel's `NavigationBar` already draws. Only the re-tap behaviour changes.

### Confirm dialog (all four)
- A scrim `rgba(0,0,0,.6)` over the whole screen, tab bar included.
- The panel is 320 wide, padding 24, radius 28, background `#141414` / `#ece6f0`.
  - The light `#ece6f0` is not in D-06; take it from the HTML.
- Body: 14/20, ls .2, muted.
- Title: 24/32, weight 400, margin-bottom 16, `#f1f5f9` / `#1f1a17`.
- Buttons sit in a right-aligned wrapping row, column gap 8, margin-top 24.
  - Each is 40 high, min 58 wide, padding 0 12, radius 24, 14/20 weight 500, with a vertical margin of 4.
  - Cancel is the accent (`#ff6b35` / `#af4016`); the action is the danger hue (`#e57373` / `#dc2626`).

### Words: map to keys

Reused keys (no change):

| Design word | Key |
|---|---|
| Nearby terminal | `common_nearby_terminal` |
| Bound, Reconnecting, Disconnected, Not paired, FSB off, Paused | `status_*` through `ShellCopy.status` |
| Appearance, Language, Agent and safety, Notifications, Theme, System, Dark, Light, Pill position, Top, Bottom, the pill note, highlights, ripples | `settings_appearance`, `settings_language`, `settings_agent`, `settings_notifications`, `settings_theme`, `settings_theme_*`, `settings_pill*`, `settings_highlights`, `settings_ripples` |
| Session replay | `common_session_replay` |
| Help, every Help row and caption | `help_*` |
| Same as phone | `settings_language_phone` |
| Address, Paired over, Binding expires, Wi-Fi, USB cable | `settings_address`, `settings_paired_over`, `settings_binding_expires`, `settings_wifi`, `settings_usb` |
| 14 Feb (55 d left) | `settings_expires_left` with `OverviewCopy` |
| Reconnect automatically and note; Unpair row, title, action, toast, body parts | `settings_reconnect*`, `settings_unpair*` |
| Reconnect (button and row), Pair | `overview_reconnect`, `overview_pair` (`OverviewCopy.RECONNECT`, `OverviewCopy.PAIR`) |
| No pairing is stored on this phone. | `settings_no_pairing` |
| Record sessions, Detail, Standard, Sharper, Keep recordings for, N days, Storage limit, N MB | `settings_record`, `settings_detail`, `settings_standard`, `settings_sharper`, `settings_keep`, `settings_days`, `settings_storage`, `size_mb` |
| Replay note | `sentences(settings_keep_hint, settings_storage_hint)` |
| Delete all and its confirm and toasts | `settings_delete_all*`, `settings_deleted_sessions`, `settings_nothing_to_delete`, `settings_delete_failed` |
| Kill and approval words, 10 s | `settings_volume*`, `settings_approval*`, `settings_seconds` |
| Wake, changes | `settings_wake*`, `settings_changes*` |
| Screenshot detail | `settings_screenshot` |
| Price as, default model, its note | `settings_price_as`, `settings_each_agent_default`, `settings_price_as_hint` |
| Loading models (label) | `settings_loading_models` |
| Usage, failure (with the "off" form), Install ID, hint, copied | `settings_usage_reports*`, `settings_failure_reports*`, `settings_install_id*` |
| Debug mode, its note, Export logs and its toasts | `settings_debug`, `settings_debug_hint`, `settings_export_logs`, `settings_logs_*` |
| Reset and Clear, with confirms and toasts | `settings_reset*`, `settings_usage_reset`, `settings_clear_memory*`, `settings_memory_cleared` |
| Legal posture and caption | `settings_legal`, `settings_legal_caption` |
| Privacy policy and caption (now on Legal) | `help_privacy`, `help_privacy_caption` |
| Open-source licences and caption | `licences_title`, `licences_caption` |
| Cancel | `common_cancel` |
| "This phone could not open..." | `settings_no_settings_page`, `settings_no_browser` |

New keys (one block beside the `settings_` keys, D-31). The names are suggestions; the English is the design's:

| Key | English | Note |
|---|---|---|
| `settings_privacy_data` | Privacy and data | home row and page title |
| `settings_developer` | Developer | home row and page title |
| `settings_legal_title` | Legal | home row and page title (`settings_legal` is "Legal posture") |
| `settings_on` | On | Developer badge |
| `settings_back` | Back | Back's label (candidates to reuse: `player_back`, `onboarding_back`) |
| `settings_round_trip` | Round trip | |
| `settings_ms` | %1$d ms | digits follow the language as `settings_seconds` does |
| `settings_this_phone` | This phone | replaces `settings_listed_as` |
| `settings_no_answer` | No answer yet | |
| `settings_no_terminal` | No terminal | |
| `settings_link_over` | %1$s · %2$s | address · transport; wrap the address in `leftToRight` |
| `settings_card_label` | e.g. "%1$s, %2$s, %3$s" | TalkBack name of the card; or build it with `common_list_comma` |
| `settings_all_languages` | All languages | |
| `settings_kill` | Kill | heading (`overview_kill` is the same word; reuse is possible) |
| `settings_approvals` | Approvals | heading |
| `settings_locked_phone` | Locked phone | heading |
| `settings_calls` | Calls | heading |
| `settings_recordings` | Recordings | heading |
| `settings_sharing` | Sharing | heading |
| `settings_on_this_phone` | On this phone | heading |
| `settings_px_wide` | %1$d px wide | menu note |
| `settings_px_wide_more` | %1$d px wide, more storage | menu note (D-02 uses it for screenshots too) |
| `settings_screenshot_note` | e.g. "Sets the size of the picture the agent gets." | D-02; wording is the UI-SPEC's call |
| `settings_open_accessibility` | Open accessibility settings | `common_accessibility` stays for other screens |
| `settings_search_models` | Search models | placeholder and label |
| `settings_no_matching_models` | No matching models | |
| `settings_close_menu` | Close the menu | TalkBack dismiss action on a menu |

Keys no longer read, to delete in all 14 folders. Check each with grep first:
- `shell_unsaved`, `shell_discard`, `shell_saved` (`vault_save` stays: `VaultCopy.SAVE` reads it);
- `settings_connection`, `settings_privacy`, `settings_data`, `settings_help`, `settings_help_caption`, `settings_listed_as`;
- `settings_detail_hint`, `settings_screenshot_hint` (replaced by the new note), `settings_debug_hint_on`;
- `help_back`, `licences_close`.

Keep `settings_loading_price_as`: `OpenSourceLicences.LOADING` reads it, and LicencesTest pins `LOADING`.

`settings_` keys stay at or above 100 (now 105; about 12 go and about 25 come). `help_` keys stay at or above 30 (now 33; `help_back` goes). [VERIFIED: grep counts; SettingsCopyTest lines 112-113 and 479-480]

## The trace

All numbers are for the design's 322 x 96 box. Every value below was read from the dot paths and masks of `Settings.html`, `SettingsLight.html`, `SettingsReconnecting*.html` and `SettingsDisconnected*.html`. [CITED: those files]

### Geometry
- Columns: x_i = 1.75 + 3.5 i, for i = 0..91 (92 columns).
- Rows: y_k = 6 + 3.5 k, for k = 0..24.
- Baseline: y = 58.5 (row 15).
- Grid:
  - circles of r .9, filled `#ffffff` at opacity .085 (dark) or `#291d14` at .1 (light);
  - under a vertical mask: alpha .2 at y 0, 1 at y 33.6 (35 %), 1 at y 62.4 (65 %), .2 at y 96, linear between.
- Beat dots: each `M x y h0` with a round cap is a circle whose diameter is the stroke width. There are three layers:

| Layer | Stroke (diameter) | Radius | Opacity |
|---|---|---|---|
| main | 2.9 | 1.45 | 1 |
| mid | 2.6 | 1.3 | .6 |
| faint | 2.2 | 1.1 | .24 |

### Shapes, by column offset within a beat
Bound: a 16-column beat. The design places beats at columns 11 and 57, 46 apart (2 s).

| Offset | main y | mid y | faint y |
|---|---|---|---|
| 0 | 55, 58.5 | none | none |
| 1 | 55 | 51.5 | 58.5 |
| 2 | 51.5 | 55 | none |
| 3 | 55, 58.5 | 51.5 | none |
| 4 | 44.5, 48, 51.5, 55, 58.5 | 62 | none |
| 5 | 27, 30.5, 34, 37.5, 41, 44.5 | none | 23.5, 48 |
| 6 | 23.5, 27, 30.5, 34, 37.5, 41, 44.5 | none | 48 |
| 7 | 44.5, 48, 51.5, 55, 58.5, 62, 65.5 | none | 69 |
| 8 | 58.5, 62 | none | 55, 65.5 |
| 9 | 55, 58.5 | none | 51.5 |
| 10 | 51.5, 55 | none | 48, 58.5 |
| 11 | 48, 51.5 | none | 55 |
| 12 | 48 | 51.5 | none |
| 13 | 51.5 | 48 | 55 |
| 14 | 51.5, 55 | none | 58.5 |
| 15 | 55, 58.5 | none | none |
| baseline column | 58.5 | none | 55, 62 |

The totals match the files: main 150 dots, mid 12, faint 146.

Reconnecting: a weak 5-column beat at the same columns (11 and 57).

| Offset | main y | mid y | faint y |
|---|---|---|---|
| 0 | 55, 58.5 | none | none |
| 1 | 55 | 51.5 | 58.5 |
| 2 | 51.5 | 55 | none |
| 3 | 55 | 51.5 | 58.5 |
| 4 | 55, 58.5 | none | none |
| baseline column | 58.5 | none | 55, 62 |

The totals are main 96, mid 6, faint 168.

Disconnected: every column is a baseline column (main 58.5; faint 55 and 62) and there is no mid layer. That is 92 and 184 dots. The faint layer is complete across all 92 columns in both themes.

### Colours
| State | Base dark | Head dark | Base light | Head light |
|---|---|---|---|---|
| Bound | `#ff6b35` | `#ffd9c7` | `#af4016` | `#702508` |
| Reconnecting | `#94a3b8` | `#f1f5f9` | `#675d57` | `#1f1a17` |
| Disconnected | `#ef4444` | `#ffa3a3` | `#dc2626` | `#991b1b` |

The head layer is a second copy of the same three layers, in the head colour.

### Masks and the pen
- **Side mask**, over the whole box, grid included: `linear-gradient(90deg, transparent 6px, #000 18px, #000 304px, transparent 316px)`. So side(x) is 0 up to 6, rises linearly to 1 at 18, is 1 to 304, and falls to 0 at 316. For a box of width W use 6, 18, W-18 and W-6. [ASSUMED for other widths]
- **Trail mask**, over the base layer: it repeats every 322, positioned at p. Let o = (x - p) mod 322:
  - trail(o) = 0 for o ≤ 20;
  - then linear: .26 at 21, .34 at 128.8 (40 %), .6 at 241.5 (75 %), 1 at 322.
- **Head mask**, over the head layer:
  - head(o) = 0 for o ≤ 289.8 (90 %);
  - then linear: .9 at 318.78 (99 %), 1 at 322.
- **Pen**: `pen 4s steps(92) -3.26s infinite` moves the mask position from 0 to 322.
  - With `steps(92)`, p = 3.5 x floor(t / 43.478 ms) mod 322. The page opens at step 74 (p = 259).
  - The static mask position, used when animation is off, is 262.
- **Alpha per dot**:
  - base = layer opacity x trail(o) x side(x);
  - head = layer opacity x head(o) x side(x), drawn over the base.
- **Check value at p = 262**:
  - The dot at column 74 (x 260.75) has o = 320.75, so trail is .994 and head is .961. It is the bright head.
  - Columns 75 to 80 (o 2.25 to 19.75) are erased.
  - Column 81 (o 23.25) has trail .262.
  - This matches the PNG `01 Settings.png`.

### How to make it live (recommendation)
- Column period T = 4000 / 92 ms = 43.478 ms. Keep the speed (3.5 dp per T), not the 4 s period, so a 2 s ping is 46 columns on every width. The column count N is floor(W / 3.5). [ASSUMED]
- Global step s(t) = floor(t / T) on `SystemClock.elapsedRealtime()`, the clock the bridge already uses in the service (`clock = SystemClock::elapsedRealtime`, PhoneAccessibilityService.kt line 275). The pen sits at p = 3.5 x (s mod N).
- At step s the pen writes column c = s mod N. That column is inside the erase gap (o = 1.75), and it shows as the head one step later.
- A beat answered at time tb starts at step sb = floor(tb / T) + 1. Column c, last written at step s_c = s - ((s - c) mod N), shows beat offset k when s_c = sb + k for some recent beat and k is 0..15. Otherwise it shows the baseline.
  - This is a pure function of (now, beat times, state). It needs no ring buffer kept in Compose, and it is testable on the JVM.
- Reconnecting draws the weak 5-column bump at synthetic steps s with s mod 46 = 11 (no pong arrives).
- Disconnected draws the baseline only.
- Not paired and FSB off draw the grid only.
- `HandsetState` keeps the last 8 answer times (elapsedRealtime) and the latest ms. The trace keeps the beats of the last sweep, so leaving to Nearby terminal and coming back redraws the same beats. [ASSUMED: 8 is enough; a 4 s sweep holds at most 3 beats at 2 s]
- Reduced motion (`!ValueAnimator.areAnimatorsEnabled()`): draw the design's static frame for the state (beats at columns 11 and 57, p = 262) and never tick. The ms text still updates.
- Ticking:
  - a `LaunchedEffect` loop on `withFrameMillis` that writes `step` into a `mutableLongStateOf` only when it changes, about 23 times a second;
  - read `step` only inside the Canvas draw lambda, so only drawing is invalidated, not composition or layout.
- Grid: draw it once per size and theme into an `ImageBitmap` inside `Modifier.drawWithCache`. That is 92 x 25 = 2300 circles; drawing them every frame is wasteful.
- Moving layer: up to about 300 base dots plus 300 head dots per frame with `drawCircle`. That is cheap.

## Component specs

| Part | Spec | Existing code |
|---|---|---|
| Page scaffold | Column with a scroll state per page, padding 24, spacing 16. Sub-page header: the Back row (34 high, Back 48 at offset -19), gap 10, h1 24/30 w600 ls -0.2 with `heading()` | New `SettingsPage(status, title, back)`; home uses `Header(status)` |
| Card | 1 border (`colors.outlineVariant`: white .08 / black .12), radius 12, background `colors.surface` (`#0A0A0A` / white) | New `SettingsCard`; `Panel` has padding 16 and spacing 8, so it does not fit |
| Divider | 1 high, white .07 / `rgba(41,29,20,.09)`; inset 0 16 0 56 in icon lists, 0 16 elsewhere | New; light value is a named constant (D-06) |
| Row | min 56, padding 10/16, gap 16; title 15/21 w500 ls .1; note 13/18 ls .15 muted, margin-top 2; pressed bg white .06 / `rgba(41,29,20,.06)` over 150 ms; focus ring 2 accent | New `SettingsRow` (not `LinkRow`, which has accent icons and spacing 12) |
| Icon box | 24 x 24, icon 18 high, muted tint, `autoMirror()` only on directional icons | — |
| Group heading | margin 4 16 8, 14/20 w500 ls .1, accent (`#ff6b35` / `#af4016`), `heading()` | New |
| Note under card | margin 8 16 0, 13/18 ls .15 muted (warn colour on the muted Kill note) | Replaces `Hint` (12/16) |
| Switch row | Row is one `toggleable(role = Role.Switch)`; FsbSwitch ignores its own pointer | Keep `Toggle` in ControlPanel for Vault and VaultDevicePin |
| FsbSwitch | Track 44 x 24, radius 12, 1.5 border; thumb 18 at 1.5 inset, moves 20; dark off: border `#64748b`, track `#141414`, thumb `#94a3b8`; on: accent track and border, thumb `#141110`; light off: border `#8b7f77`, track `#f5f0eb`, thumb `#8b7f77`; on: `#af4016`, thumb white; 200 ms `CssMotion.EASE`; snap under reduced motion | New |
| Menu row | Value 13/18 muted, gap 8, chevron-down 11 x 11; `Role.DropdownList` (TalkBack reads "drop-down list", Android's form of "has popup") | `Role.DropdownList` is in ui 1.13.0 [VERIFIED: javap on ui.aar] |
| Menu | `Popup` with a custom `PopupPositionProvider`: x = anchor end - 10 - 232 (start + 10 in RTL), y = anchor top + 46; flip above if it would leave the window. Surface 232 wide, padding 6/0, radius 12; dark `#1b1b1c`, border white .14; light white, border black .12; shadow `0 10 30 rgba(0,0,0,.35)` in both. Entrance: alpha 0 to 1, scale .94 to 1, 140 ms `CubicBezier(.2f,.8f,.3f,1f)`, origin (0.9, 0), (0.1, 0) in RTL. `PopupProperties(focusable = true)` closes on outside tap and Back | New |
| Menu item | `selectable(role = Role.RadioButton)` in a `selectableGroup()`; min 48 (56 with a note), padding 6/14, gap 12; leading 16 box with the 12.3 x 14 check, alpha 0 / scale .6 to 1 over 160 ms | New |
| Check | 13.1 x 15 in list rows, 12.3 x 14 in menus, accent | Reuse `ic_ob_check` (same path, see Pitfall 6) |
| Segmented Theme | Specs above; `selectableGroup()` and three `selectable(role = Role.RadioButton)` | Replaces `Choice` here only (`Choice` stays for Safeguard and the player) |
| Pill pictures | Two `selectable(role = Role.RadioButton)` columns, each a Canvas of the design's drawing | Replaces `PillPositionPicker` |
| Confirm | `OverPanel { }`: full-size scrim `Color(0x99000000)`, a tap on it cancels; panel specs above; `BackHandler` cancels; the action runs as now (`withContext(NonCancellable) { withContext(Dispatchers.IO) { SettingsActions.x } ; toast }`) | Replaces `DangerAction` (Material AlertDialog) |
| Price as page | `BasicTextField` styled as above; list from `meter.pricing.models()`; skeleton while `UsageMeter.install` runs on IO | Replaces `PriceAsRow` and `PriceAsDialog` |
| Language page | Rows with `Modifier.semantics { }` plus `Text(style = TextStyle(localeList = LocaleList(tag)))` so CJK glyphs and RTL shaping follow each name | Replaces `LanguageRow` and `Options` |
| Licence pages | List rows; text page reads `assets/licenses/<name>` on IO in `produceState`; a `LazyColumn` of paragraphs | Replaces `LicencesDialog.kt`; keep `getIdentifier("ic_vault", ...)` |
| Version line | `VersionLine(Modifier.align(Alignment.CenterHorizontally))` as the last call in `internal fun SettingsTab(` | Unchanged; pinned |
| Tab bar | Unchanged drawing; `onClick` gains the re-tap | `ControlPanel` lines 166-177 |

## Round trip (D-15)

### Where ping and pong are ignored today

All of these hold without change if the round trip hooks in before the metering. [VERIFIED: grep]
- `BridgeClient.accept` line 494: `if (pairingPurpose != null || type == "mcp:pong") return`. It runs before `metered`, `onInbound` (UsageMeter), `noteAsked` (onAsked/onAnswered telemetry), `serializeRequest`, `route`, `callFilter`, the lease and `IconActivity`.
- `BridgeClient.accept` line 495: `metered = type.startsWith("mcp:") && type != "mcp:ping"`.
- `UsageMeter.inbound` line 322 returns early for `mcp:ping`, `mcp:pong` and `device:paired`.
- `IconActivity.of` line 52 returns null for ping and pong.
- `FailureClassifier` line 41 `EXCLUDED` holds both.
- `CallClass` line 19: `mcp:ping` is PASS for a protected session.
- Telemetry beats run on their own 5-minute timer (`TelemetryBeat.BEAT_MS`), not on pings.
- `DebugLog` is fed only from `onResultSent`, `onAnswered` and connection events. The outgoing ping is never logged. The journal sees only metered calls through `noteAsked`.

### Measuring

**Superseded by 13-02-PLAN.md (plan check, 2026-12-22).** The bridge keeps one timed ping in flight, as D-15 says: a fast tick sends nothing while it waits, the first pong after it is its answer and is published at once, and a ping unanswered after `PING_MS` is cleared. The outstanding counter below never publishes when the round trip is longer than the 2 s interval, because fast pings keep the count above 0, and a stale pong then pairs with a newer ping. It is kept here as the record of what was first proposed. All on the injected `clock` (the service passes `SystemClock::elapsedRealtime`):
- Per connection generation, keep `outstanding: Int`, `sentAt: Long` and `measuring: Boolean`, guarded by one small lock (the tick runs on "fsb-phone", the pong on OkHttp's reader thread).
- On each ping actually sent to the authenticated socket:
  - if `outstanding == 0`, set `sentAt = clock()` and `measuring = true`;
  - then `outstanding++`.
- On a pong (in `accept`, where it is dropped today, only for the current generation and the non-pairing socket):
  - if `outstanding == 0`, ignore it (D-15);
  - else `outstanding--`, and if that brings it to 0 while `measuring`, publish `clock() - sentAt` and clear `measuring`.
  - Pongs come back in order on one TCP socket, so the pong that brings the count back to 0 belongs to the timed ping.
- Every ping is still sent, so the hub's liveness is unchanged: `heartbeatCount` and `lastHeartbeatAt` with its 90 s timeout. [VERIFIED: bridge.ts 2680-2690, liveness around 2268-2320]
- Reset to zero, and publish null, in `connect()` (new generation), `scheduleReconnect()`, `endSession()`, `unbind()` and `shutDown()`.
- Safety net: if a timed ping has waited more than `PING_MS`, reset the counters at the next tick. OkHttp's own 25 s protocol ping fails a dead socket first, so this is only belt and braces. [ASSUMED]
- Publish through a new callback beside the others, for example `var onRoundTrip: (Long?) -> Unit = {}`. The service wires it to `HandsetState`, near `onAuthSocketOpened`/`onDisconnected` (PhoneAccessibilityService.kt lines 329-363). Nothing else is told.

### The interval

- `BridgeClient` gets `@Volatile private var pingMs = PING_MS` and a method `pingEvery(ms: Long)`, `@Synchronized` like `connect`:
  - it stores the value;
  - if there is an authenticated socket, it cancels `pingTask` and schedules again with `initialDelay = 0` for the fast case (the first fast ping goes at once) and `ms` for the slow case.
- In the tick, a fast tick sends only when `webSocket === authedSocket()`.
  - A socket in its handshake, a pairing socket, or one whose first frame has not gone yet gets no fast ping.
  - The 25 s tick keeps today's rule (`webSocket === socket`), so pairing sockets behave as now.
- In `onOpen` of an auth socket (where `authOpenGeneration = generation` is set), restart the ping at once if `pingMs` is the fast value. A reconnect while Settings shows then gets its first ms right away.
- `PING_MS` stays `25_000L`; add `FAST_PING_MS = 2_000L`. `OkHttpDeviceSocket`'s `.pingInterval(BridgeClient.PING_MS, ...)` stays.
- The service holds a counter of watchers. Use `AtomicInteger`: the transition from 0 to 1 calls `bridge.pingEvery(FAST_PING_MS)`, and from 1 to 0 calls `bridge.pingEvery(PING_MS)`.
  - Expose `internal fun watchRoundTrip(): AutoCloseable`, whose close is idempotent.
  - A counter is safer than a flag because the home and Nearby terminal can both be composed for a moment during a page change.
- The screen:

```kotlin
@Composable
internal fun WatchRoundTrip() {
    val service = PhoneAccessibilityService.activeState.collectAsState().value ?: return
    // Started and resumed only while the activity is in front; stops go back to 25 s.
    LifecycleStartEffect(service) {
        val hold = service.watchRoundTrip()
        onStopOrDispose { hold.close() }
    }
}
```

  `LifecycleStartEffect` is a `DisposableEffect` that also ends on ON_STOP, which is D-15's "when the screen leaves, or the activity stops". [VERIFIED: lifecycle-runtime-compose 2.10.0 AAR contains `LifecycleStartEffectImpl` and `LifecycleStartStopEffectScope.onStopOrDispose`]

### Tests pinning the ping today
- `BridgeClientTest` line 95: `assertEquals(25_000L, BridgeClient.PING_MS)`. This stays true.
- `BridgeClientTest` lines 1003-1017 (`onlyAgentRequestsAreMeteredInbound`): a ping and a pong arrive. It asserts `inbound.isEmpty()`, that the ping's pong went out (`"p1"` and `"pong":true`), and `results.isEmpty()`. This stays true, because a pong with nothing in flight is ignored.
- `BridgeClientTest` lines 792-813 (`aStopAfterUnbindStillStopsTheRetryAndPingThread`): the scheduler starts with the socket and stops only on `shutDown`. Rescheduling must use the same scheduler and never shut it down.
- `UsageMeterTest` line 688, `IconActivityTest` line 34, `FailureClassifierTest` line 97: unchanged.

## No Save bar (D-28) and the stack (D-29)

### Every side effect of today's save, and where each goes
`SettingsDraft.save` (SettingsTab.kt lines 82-99) does, in order:
1. `look.save(context)`;
2. `phone.save(context)`;
3. `runCatching { TelemetryGate.of(context).check() }`;
4. `runCatching { DebugLog.of(context).follow(phone.debugMode) }`;
5. `if (priceAsRead) UsageMeter.savePriceAs(context, priceAs)`.

The panel then shows the `ShellCopy.SAVED` toast and, last, calls `Languages.choose(context, saving.language)` on main (ControlPanel.kt lines 155-164).

Recommended replacement: one small object, for example `SettingsWrites` in `SettingsParts.kt` or its own file. Its plain functions run on the caller's thread so the JVM can test them with `MemoryPrefs`:

```kotlin
internal object SettingsWrites {
    private val lock = Any()

    /** Read fresh, change, save; then the two followers, in SettingsDraft.save's order. */
    fun phone(context: Context, change: (PhoneSettings) -> PhoneSettings) = synchronized(lock) {
        change(PhoneSettings.read(context)).save(context)
        runCatching { TelemetryGate.of(context).check() }
        runCatching { DebugLog.of(context).follow(PhoneSettings.read(context).debugMode) }
    }

    fun look(context: Context, change: (PhoneAppearance) -> PhoneAppearance) = synchronized(lock) {
        change(PhoneAppearance.read(context)).save(context)
    }
}
```

- The screens call these through the panel's own `CoroutineScope`, with `launch { withContext(NonCancellable + Dispatchers.IO) { ... } }`. A page that pops right after a tap (Price as, a menu on a page left at once) must not cancel its own write.
- Read fresh, rather than from the page's copy. `AgentSettings` writes the whole object from the service thread (`now.look.copy(...).save(context)`), and `PhoneAppearance.savePillPosition` writes on a pill drag. A stale copy would put an older value back. [VERIFIED: AgentSettings.kt lines 35-50, PhoneAppearance.kt]
- Price as: `UsageMeter.savePriceAs(context, id)` on IO (it is `@Synchronized` and may wait on `install`), then pop. No toast, as today.
- Language: call `Languages.choose(context, tag)` on main straight from the click. It sets `LocaleManager.applicationLocales` on API 33+, or writes the pref, installs, tells the service and calls `activity.recreate()` on API 30-32. ConsentActivity declares no `configChanges`, so both paths recreate the activity. The saveable stack brings the person back to the Language page. [VERIFIED: Languages.kt lines 81-96; AndroidManifest has no configChanges on ConsentActivity]
- The "chosen" read moves to the Language page with the same two lines that `theSavedLanguageIsReadAgainAfterEveryChoice` pins today:
  - `val choices by Languages.choices.collectAsState()`;
  - `remember(LocalConfiguration.current, choices) { Languages.chosen(context) }`.
- The phone's own language for the "Same as phone" note:
  - API 33+: `LocaleManager.systemLocales.get(0)`;
  - before that: `Resources.getSystem().configuration.locales.get(0)`;
  - then `Languages.nameOf(Languages.of(tag))`, falling back to `locale.getDisplayName(locale)` when the app has no words in it. [ASSUMED]
- No "Saved" toast for ordinary choices; the switch or check is the feedback.

### Who reads what
- `Choice`: `SafeguardTab.kt` lines 107 and 245, `RecordingPlayer.kt` line 184. It stays in ControlPanel.
- `Toggle`: `VaultTab.kt` lines 988, 1021, 1023 and `VaultDevicePin.kt` line 115. It stays, and `ShellScreenTest` pins its signature.
- `ShellCopy.UNSAVED`, `DISCARD`, `SAVE`, `SAVED`: read only in ControlPanel.kt lines 153-164. Remove all four members.
  - `vault_save` stays for `VaultCopy.SAVE` (VaultCopy.kt line 234).
- `Hint` (internal): only SettingsTab. `CardScanScreen` has its own private `Hint`.
- `savedSettings()` and `SettingsDraft`: ControlPanel lines 80-81 and `TelemetryGateTest` lines 8 and 94.
- AgentSettings' KDoc (lines 13-15) says "as the app's own Save does, so an open screen follows it". Reword it to say the pages read the stores through their listeners.

### How an agent write reaches an open page
`AgentSettings` calls `PhoneAppearance.save` or `PhoneSettings.save`. The `OnSharedPreferenceChangeListener` in `appearance()` or `phoneSettings()` sets `value = read(context)`, and Compose recomposes.

Listeners registered with `registerOnSharedPreferenceChangeListener` are called on the main thread, even for an `apply()` from another thread. [ASSUMED: from Android's documented behaviour; it is how the app's existing listeners already work]

Every page must read `phoneSettings()` and `appearance()` (or values passed down from one read at the host), never a remembered copy.

### The stack
- The route is held as strings so that `rememberSaveable` can keep it without parcelize; the project has no `kotlin-parcelize` plugin [VERIFIED: build.gradle.kts plugins].
- For example `sealed interface SettingsRoute { val key: String }` with objects for the 12 pages and `data class LicenceText(val entry: String)`, encoded as `"LicenceText:<entry name>"`. Use a `listSaver` that maps keys back.
- Hoist into `ControlPanel`, beside `tab`:
  - `var settings by rememberSaveable(stateSaver = SettingsRoute.StackSaver) { mutableStateOf(listOf(SettingsRoute.Home)) }`;
  - `val pages = rememberSaveableStateHolder()`.
- Render the top route inside `pages.SaveableStateProvider(route.key) { ... }`. Each page uses `rememberScrollState()`, which is saveable, so a page underneath keeps its scroll.
  - On pop, call `pages.removeState(popped.key)`, so a page opened again starts at the top.
  - Leaving the tab keeps both the stack and the holder, because they live in ControlPanel.
- `BackHandler(tab == "Settings" && settings.size > 1) { pop() }`. The page header's Back does the same.
- Tab bar: `NavigationBarItem(tab == name, { if (name == "Settings" && tab == "Settings") settings = listOf(Home); tab = name })`. Re-tapping Settings goes to the home; arriving from another tab keeps the open page.
- `ControlPanel` layout: today every tab but Overview shares one scrolling Column with padding 24, spacing 14 and `Header(status)` (lines 137-147). Settings pages need their own header, a gap of 16 and their own scroll. So add a branch: `else if (tab == "Settings") SettingsHost(...)` that fills the same `Box(Modifier.weight(1f))`, and leave Sessions, Safeguard and Vault as they are.
- Remove: the `helping` flag and its BackHandler (D-25), `HELP` in `places`, the Save row (lines 152-165), and `saved` and `draft` (lines 80-81).
- Keep the `guided` flag and `guide(status) {...}` until the merge; 12-08 removes them. Help's Guided setup sets `guided = true` here and calls `guide()` after the merge.
- The `rulesRequest` effect keeps `watching = null; tab = "Safeguard"`. It should leave the Settings stack alone (D-29). After the merge, 12-08's `LaunchedEffect(unpairs)` should also reset the stack to Home, so the Nearby terminal page of a binding that no longer exists does not come back. [ASSUMED: desirable; flag for the merge plan]
- An Unpair confirmed on Nearby terminal pops to Home before the merge. After it, 12-08's effect takes the panel to Overview. If the binding goes away from the terminal side while Nearby terminal is open (`!bound && !pairedButOff`), the page pops itself.

## Tests that pin today's code

The exact text that will stop matching. [VERIFIED: read in this session]

| File and lines | What it asserts | What happens |
|---|---|---|
| `shell/SettingsCopyTest.kt` 101 | `SettingsCopy.DETAIL_HINT == "Sharper is 1080 px wide instead of 720 px and takes more storage."` | Breaks if the key goes; replace with the new menu notes |
| SettingsCopyTest 102 | `SCREENSHOT_HINT.startsWith("Standard is up to 720 px on the short edge, Sharper up to 1080 px.")` | Breaks when the note is replaced (D-02) |
| SettingsCopyTest 131-153 `aSaveBeforePriceAsIsReadLeavesTheStoredModelAlone` | Uses `SettingsDraft` | Compile error; rewrite against `SettingsWrites` and `UsageMeter.savePriceAs` |
| SettingsCopyTest 156-188 | `Hint(SettingsCopy.volumeHint(notificationShows), warn = !draft.phone.volumeKill && notificationShows == false)`, `NotificationsRow(notificationShows)`, `Toggle(SettingsCopy.NOTIFICATIONS, shows == true)`, one `areNotificationsEnabled` and one `getNotificationChannel` read inside IO | Repoint to the new Kill note and Notifications switch row text |
| SettingsCopyTest 190-195 | `SettingsCopy.GROUPS` order | Breaks; replace with the home's two card orders |
| SettingsCopyTest 201-248 | Privacy group steps using `draft.`; `Toggle` text in ControlPanel; InstallIdRow (`InstallIdentity(TelemetryGate.storeOf(context)).stored()`, `ClipData.newPlainText(SettingsCopy.INSTALL_ID, id)`, no `getOrCreate`); AgentSettings has no `nstallId`; in save, `phone.save` before `TelemetryGate.of(context).check()` and before `DebugLog...follow`; `DEBUG_HINT_ON` lines 214-215, 227 | Move the order pin to `SettingsWrites`; keep the Install ID pins on its new file; drop the `DEBUG_HINT_ON` pins |
| SettingsCopyTest 290-318 | SettingsTab and SettingsCopy contain none of `autoUnlock`, `saveAutoUnlock`, `LockPin`, `DevicePin`, `stopUnlocking`, `BuildConfig` | Still true; extend to every new Settings file |
| SettingsCopyTest 321-334 | `KEEP_HINT == "At most 30 sessions are kept."`, `STORAGE_HINT`, `RECONNECT_HINT`, `EACH_AGENT_DEFAULT`, `VOLUME` | Still true if the Replay note is built from the two keys |
| SettingsCopyTest 336-414 `theTabUsesTheCopy...` | Seven `Group(SettingsCopy.X)` in order; `VersionLine` after them; no `readSecret`/`readFingerprint`; `ConnectionRow` x4 with monospace; `if (paired && name != null) {`; `unpairBody(name, serviceOn, bound)`; each `SettingsActions` call once in `withContext(Dispatchers.IO)` inside `NonCancellable` with a toast; exactly 4 `withContext(NonCancellable) {`; `Toast.makeText(context.applicationContext, text, Toast.LENGTH_SHORT)`; NotificationAsk pins; `LocalActivity.current as? ConsentActivity`; `openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)` and `...ACTION_APP_NOTIFICATION_SETTINGS`; exactly 1 `startActivity(`; `if (key == UsageMeter.PRICE_AS || key == null)`; one `getSharedPreferences(UsageMeter.PREFS` in IO; `PriceAsRow(draft.priceAs, draft.priceAsRead)`; `.clickable(enabled = read, role = Role.Button)`; every `UsageMeter.install(` in IO; the `SettingsDraft` declaration; `if (priceAsRead) UsageMeter.savePriceAs(context, priceAs)`; exactly 1 `System.currentTimeMillis()` | Rewrite per file: keep the safety pins (no secret read, actions in IO plus NonCancellable, one `startActivity(`, meter install in IO); drop the draft pins |
| SettingsCopyTest 416-447 | Order of `Toggle(SettingsCopy.VOLUME, draft.phone.volumeKill)`, `Pick(SettingsCopy.APPROVAL,`, WAKE, CHANGES, `Pick(SettingsCopy.SCREENSHOT,`, `PriceAsRow(`; no English string contains "Background agents" or "Blocked services" | Rewrite the order against the Agent page; keep the D-03 check |
| SettingsCopyTest 449-482 | Help group steps in SettingsTab; 18 `HelpLinks`; each link once across SettingsTab plus HelpScreen, PRIVACY twice; `HelpCopy.SETUP_CAPTION, outside = false, onClick = guide)`; no `discord.g`; ConsentActivity has `PairingPage(null, pairFailed, scan, status, toOverview)` (12-08 changes this); at least 30 `help_` keys | Read the new files; PRIVACY becomes 1 (Legal only) |
| `shell/ShellScreenTest.kt` 336-347 | `else -> if (helping) HelpScreen({ helping = false }) { guided = true }`, `BackHandler(helping && !guided) { helping = false }`, `BackHandler(guided) { guided = false }`, `NavigationBarItem(tab == name, { helping = false; tab = name }`, rulesRequest block holds `watching = null`, `helping = false`, `guided = false`, `val places = (TABS + HELP).associateWith { rememberScrollState() }` | Rewrite for the stack |
| ShellScreenTest 349-369 | `val saved = savedSettings()`, `var draft by remember(saved) { mutableStateOf(saved) }`, `else SettingsTab(draft, binding, now, { helping = true }) { draft = it }\n`, `if (draft != saved)`, the save lambda text, no `draft.save(context)`; OverviewTab pins; `internal fun Toggle(label: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit)` | Draft pins go; OverviewTab and Toggle pins stay |
| ShellScreenTest 375-385 | `savedSettings()` body holds the two `Languages` lines; `Languages.choose` ends with `made.value++` and has no `return` | Repoint to the Language page |
| ShellScreenTest 106, 122, 173, 195, 217, 232 | Other ControlPanel pins (not re-read in detail here) | Run them; most hold |
| `shell/LicencesTest.kt` 286-299 | Reads `LicencesDialog.kt`: `getIdentifier("ic_vault", "drawable"`, no `R.drawable.ic_vault`, exactly one `assets.open(` inside `withContext(Dispatchers.IO) {`, `produceState` before IO, `DialogProperties(usePlatformDefaultWidth = false)`, `LazyColumn`, `LinkRow(R.drawable.ic_file, OpenSourceLicences.TITLE, OpenSourceLicences.CAPTION)` | Repoint to `LicencePages.kt`; drop the dialog and LinkRow pins |
| LicencesTest 301-310 | In SettingsTab.kt, `LicencesRow()` sits two lines above `VersionLine(`, once, after `Group(SettingsCopy.HELP)` | Breaks; the list moves to Legal |
| LicencesTest 314-316 | `OpenSourceLicences.CLOSE` is sentence case | Breaks if `licences_close` goes; drop CLOSE from the list |
| `shell/PhoneDesignTest.kt` 44-53 | SettingsTab.kt contains `VersionLine(Modifier.align(Alignment.CenterHorizontally)`, and nothing but braces follows it in `internal fun SettingsTab(`'s body | Holds if the home stays `internal fun SettingsTab(` in SettingsTab.kt |
| `shell/NotificationAskTest.kt` 186 | SettingsTab.kt contains `activity.askForNotificationsFromSettings()` | Holds if `notificationsTapped` stays in SettingsTab.kt |
| `shell/OnboardingWiringTest.kt` 151-154 | SettingsTab.kt: one `internal fun notificationsTapped(context: Context, activity: ConsentActivity?)`, `internal fun agentNotificationShows(): Boolean?`, `Toggle(SettingsCopy.NOTIFICATIONS, shows == true) { notificationsTapped(context, activity) }`, exactly one `startActivity(` | The Toggle line breaks; update it to the new switch row line |
| `shell/ScreenCaptureTest.kt` 45 | SettingsTab.kt does not contain "DevicePin" | Holds |
| `shell/RecordingPlayerTest.kt` 97, 127-129 | ControlPanel has `else SaveMessage(foot)`, `LifecycleEventEffect(Lifecycle.Event.ON_STOP) { bin.empty() }`, `onDispose { bin.empty() }` | Holds; do not touch those lines |
| `shell/VaultTabSourceTest.kt` 156-159, 240-243 | ControlPanel declares no `loadIcons` etc.; it has `LocalPanelCover provides cover` and `if (over != null) Modifier.clearAndSetSemantics {} else Modifier` | Holds |
| `telemetry/TelemetryGateTest.kt` 8, 94 | Imports `SettingsDraft`; `fun save(phone) = SettingsDraft(PhoneAppearance(), phone, null, priceAsRead = false).save(context)` | Compile error; use `SettingsWrites.phone(context) { phone }`. The test expects a check on every save, so call `check()` every time |
| `bridge/BridgeClientTest.kt` 95, 1003-1017, 792-813 | See the Round trip section | Holds |
| `shell/LanguagesTest.kt` | Every key in every language; names kept ("USB", "MCP", "MIT", "pair --phone --forget"...); 155 holds "Review pairing" (12-09 edits it) | New keys need all 14; "USB cable" keeps "USB" |
| `shell/OnboardingParityTest.kt` 140-151 `noOnboardingIconRepeatsAnIconTheAppHas` | No non-`ic_ob_` drawable may carry the same path as an `ic_ob_` icon | A copied bell or check as `ic_st_*` fails it; reuse `ic_ob_bell` and `ic_ob_check` |

Removing `SettingsCopy.GROUPS`, `DETAIL_HINT`, `LISTED_AS`, `DEBUG_HINT_ON`, `HELP_CAPTION`, `OpenSourceLicences.CLOSE` or `ShellCopy.SAVE` breaks the test source set's compile. That fails every unit test, so each removal and its test edits go in one task.

## Merge risk with Phase 12

What Phase 12 still changes. 12-07 has landed on the bilbao branch (`214f243`); since `e72fc96` it changed only `PhoneAccessibilityService.kt` (beginPair, lines 642-664) among the files that matter here. [VERIFIED: `git diff --stat e72fc96 LakshmanTurlapati/lakshmanturlapati/check-gsd-progress`]

| File | 12-08 / 12-09 / 12-10 change | This phase | Risk and resolution |
|---|---|---|---|
| `ControlPanel.kt` | Signature becomes `(scan, stop, rulesRequest = 0, unpairs: Long = 0L, guide: () -> Unit = {})`; `pairingStatus` and `guided` go; `unpairsSeen` and `LaunchedEffect(unpairs)` added; `BackHandler(helping)`; `HelpScreen({ helping = false }, guide)` | Removes draft, Save row and `helping`; adds the Settings branch, stack and re-tap | Certain conflict. Take 12-08's signature and effects, replace `helping = false` with the stack reset, Help page calls `guide()` |
| `SettingsTab.kt` | One comment, line 205 | Rewritten | Conflict; take ours and carry the comment's sense ("The panel then returns to Overview through HandsetState.unpairs (D-02).") onto the Unpair confirm |
| `SettingsActions.kt` | Comment lines 29-30 | Unchanged here | Clean |
| `HelpScreen.kt` | Doc lines 30-33 | Restyled | Small conflict; keep 12-08's doc words |
| `HandsetState.kt` | Doc lines 18-30 and 60-72 | Add the round-trip flows at the end of the object | Clean if added after `dismiss` |
| `PhoneAccessibilityService.kt` | PairScanActivity flags (12-08), beginPair (12-07, landed) | `watchRoundTrip()` and the `onRoundTrip` wiring near line 340 | Likely clean |
| `ShellCopy.kt` | Deletes the "Review pairing" line (about line 36) | Deletes lines 12-15 | Clean (separate hunks) |
| 14 `strings.xml` | Deletes 24 `consent_*` keys and `status_review` (around lines 34-120 in English) | Deletes `shell_*` at lines 22-24, edits around 358-506, adds one block | Clean if the new block sits inside the `settings_` region and away from lines 22-120 |
| `SettingsCopyTest.kt` | Lines 473-477 (ConsentActivity pin) | Many rewrites | Conflict in the Help/Legal test; keep 12-08's ConsentActivity line |
| `ShellScreenTest.kt` | Rewritten, adds `anUnpairLandsOnOverviewFromAnyTab` (pins `watching = null`, `helping = false`, `tab = "Overview"` between `unpairedSince(unpairs, unpairsSeen)` and `unpairsSeen = unpairs`) | Rewrites the helping and draft tests | Conflict; change that pin to the stack reset |
| `VaultTabSourceTest.kt`, `NotificationAskTest.kt`, `ScreenCaptureTest.kt` | 12-08 edits | Untouched here, or only read | Clean |
| `LanguagesTest.kt` | Line 155 | Untouched | Clean |
| `DEVICE-GAP.md`, `STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md` | 12-10 | Phase 13 sections | Conflict in records; resolve by hand |

How to keep the merge small:
1. Put new code in new files:
   - `SettingsParts.kt`;
   - `SettingsHost.kt` (route, saver, host);
   - `ConnectionCard.kt` and `ConnectionTrace.kt` (Composable, plus a pure `TraceModel`);
   - `SettingsPages.kt` (Terminal, Appearance, Language, Agent, Replay, Privacy, Developer, Legal);
   - `PriceAsPage.kt`, `LicencePages.kt`, `PillPictures.kt`;
   - `SettingsWrites.kt`;
   - `SettingsPalette.kt` (the D-06 named constants and the trace colours).
2. Keep `SettingsTab.kt` as the home plus the four shared helpers, so most pin paths stay. Delete `LicencesDialog.kt` and `PillPositionPicker.kt`.
3. Touch `ControlPanel.kt` in one plan, late, in as few hunks as possible. Draft and Save-row removal, the `helping` removal and the Settings branch should be one edit.
4. Put all new string keys in one contiguous block in each of the 14 files, right after `settings_pill_bottom` (English line 460) or after the `settings_days` plural.
5. Make the round-trip work (BridgeClient, service, HandsetState) its own plan; it shares no file with the UI plans except HandsetState.

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---------|-------------|-------------|-----|
| CSS cubic-bezier easing | A new solver | `CubicBezier` in `indicator/CssMotion.kt` | Already browser-exact and tested |
| Full-panel overlay with TalkBack isolation | A new Box at the root | `OverPanel` and `LocalPanelCover` | The panel already clears its own semantics under a cover |
| Outside-tap and Back dismissal of a menu | A full-screen transparent button | `Popup(properties = PopupProperties(focusable = true), onDismissRequest)` | Handles outside touches and Back in its own window |
| Lifecycle-aware fast ping | ON_START and ON_STOP observers by hand | `LifecycleStartEffect { onStopOrDispose { } }` | Exact semantics, already on the classpath |
| Per-page scroll memory | A map of ScrollStates in the panel | `rememberSaveableStateHolder()` plus `SaveableStateProvider(key)` | Survives tab switches and recreation; frees a popped page |
| Sentence joining in 14 languages | `"$a $b"` | `sentences(a, b)` | Japanese and Chinese join without a space |
| Bidi-safe addresses and names | Raw strings | `leftToRight(text)` | Hebrew and Arabic reorder ":" and "-" |
| Model display names | Formatting ids | `OverviewCopy.modelName(id)` | Existing rule set |
| Binding expiry text | Date maths | `SettingsCopy.bindingExpires(...)` | Existing, tested |
| Unpair confirm body | New words | `SettingsCopy.unpairBody(name, serviceOn, bound)` | Already worded as the design's two pages |

**Key insight:** almost every behaviour on these pages already exists and is tested. The phase is a re-skin plus two mechanisms (the stack, the round trip). The plans should move behaviour, not re-implement it.

## Runtime State Inventory

This is a UI rebuild plus a protocol-side timing change, not a rename. One category matters:

| Category | Items found | Action |
|----------|-------------|--------|
| Stored data | `phone-settings` and `phone-appearance` prefs keys are unchanged; `phone-usage` `priceAs` unchanged; `handset` prefs unchanged | None; no key is renamed |
| Live service config | None; the hub is not changed (D-15) | None |
| OS-registered state | The app's locale in `LocaleManager` (API 33+), unchanged in shape | None |
| Secrets and env vars | None read for display; Settings must keep not reading `readSecret` or `readFingerprint` | None |
| Build artifacts | `LicencesDialog.kt` and `PillPositionPicker.kt` deleted: stale classes vanish on a clean build | None |

## Common Pitfalls

### Pitfall 1: a fast ping before the auth frame
**What goes wrong:** the LAN listener (and the hub's own port) close a socket whose first frame is not `device:pair` or `device:auth`, so pairing or reconnect breaks while Settings is open.
**Why it happens:** `connect()` calls `startPing(opened)` before the socket opens. OkHttp queues frames sent before the open, and `OkHttpDeviceSocket.onOpen` sends `firstFrame` only on open. A 0 or 2 s first delay can therefore put a ping ahead of the auth frame.
**How to avoid:** fast ticks send only to `authedSocket()`. Restart the fast ping from the auth socket's `onOpen`.
**Warning signs:** a reconnect that fails only while Settings is showing. Close code 1008 or 1013 in the server log.

### Pitfall 2: timing the wrong ping
**What goes wrong:** with a ping in flight longer than 2 s, the next pong is matched to a newer ping, and the ms reads too low.
**How to avoid:** keep one timed ping in flight: a fast tick sends nothing while it waits, the first pong after it is its answer, and one unanswered after `PING_MS` is cleared (13-02-PLAN.md; the outstanding counter first proposed in the Round trip section is superseded).

### Pitfall 3: stale whole-object saves
**What goes wrong:** a page holding an old `PhoneSettings` saves it on a tap and puts back a value the agent's `settings` tool or a pill drag just changed.
**How to avoid:** read fresh inside the write (`SettingsWrites`), serialised by one lock.

### Pitfall 4: a write cancelled by its own page
**What goes wrong:** Price as saves and pops at once. A `rememberCoroutineScope()` of the popped page is cancelled, and the save may never run.
**How to avoid:** launch from the panel's scope with `NonCancellable + Dispatchers.IO`, as the danger actions already do.

### Pitfall 5: losing the page on a language change
**What goes wrong:** `Languages.choose` recreates ConsentActivity, and a plain `remember` stack lands on Home or Overview.
**How to avoid:** a `rememberSaveable` stack with a string saver, and `tab` is already saveable. Test the saver round trip on the JVM.

### Pitfall 6: copying an icon that `ic_ob_` already has
**What goes wrong:** `OnboardingParityTest.noOnboardingIconRepeatsAnIconTheAppHas` fails when any non-`ic_ob_` drawable carries an `ic_ob_` path.
**Why it happens:** the design's bell (Notifications) is the same path as `ic_ob_bell`, and the check (Language, Price as, menus) is the same path as `ic_ob_check`.
**How to avoid:** reuse `ic_ob_bell` and `ic_ob_check` with an explicit size. Do not create `ic_st_bell` or `ic_st_check`. [VERIFIED: full-path comparison of the design SVGs against res/drawable]

### Pitfall 7: D-08's reuse list does not all match
**What goes wrong:**
- `ic_back` is an arrow (448 x 512, 15.8 x 18), while the design's Back is a chevron-left (320 x 512, 10.6 x 17).
- `ic_chevron` is a right chevron that the design never draws (rows have no trailing chevrons).
- `ic_shield_half` is not used (Privacy and data uses user-shield).
**How to avoid:** add `ic_st_back` for the chevron-left. Reuse only the drawables with matching paths:
- `ic_help` (Help row);
- `ic_scale` (Legal);
- `ic_external`;
- the tab icons, `ic_version`;
- the Help icons (`ic_rocket`, `ic_route`, `ic_life_ring`, `ic_code`, `ic_bug`, `ic_history`, `ic_chart_line`, `ic_gavel`, `ic_concierge`, `ic_phantomstream`, `ic_robot`, `ic_x`, `ic_discord`);
- `ic_flask`, whose path is the design's magnifier, for the Price as search icon too.

[VERIFIED: path comparison]

### Pitfall 8: the card swallowing its button for TalkBack
**What goes wrong:** with `mergeDescendants` on the card, the Reconnect or Pair button merges into the card's label and cannot be reached on its own.
**How to avoid:** draw the button as a sibling over the card in a `Box` (as the HTML's absolute placement does), not inside the clickable card. Give the card a `contentDescription` built from the title, the ms or "No answer yet", the address and the transport.

### Pitfall 9: a trace that recomposes 23 times a second
**What goes wrong:** reading the step in composition recomposes the whole home every 43 ms.
**How to avoid:** hold the step in a state object read only inside `Canvas`/`drawBehind`. Cache the grid.

### Pitfall 10: reduced motion read once
**What goes wrong:** the person turns animations off while the app is open, and the trace keeps moving.
**How to avoid:** read `ValueAnimator.areAnimatorsEnabled()` again on resume, as `OnboardingScreen.kt` line 346 does with `LifecycleEventEffect(ON_RESUME)`.

### Pitfall 11: the menu's position in RTL and near the bottom
**What goes wrong:** the design's "right 10" and origin "90% 0" are LTR. A menu on a low row runs off the screen.
**How to avoid:** mirror x and the transform origin in RTL. Flip above the row when the menu would leave the window.

### Pitfall 12: tests compiling against removed members
See the note under the tests table: removals and test edits go together.

## Code Examples

### The bridge's round-trip hook (sketch, in the shape of today's code; superseded by 13-02-PLAN.md, do not copy its outstanding counter)

```kotlin
// BridgeClient.kt, beside startPing (lines 544-563). Source: this repo's current code, adapted.
private val roundTripLock = Any()
private var outstanding = 0
private var sentAt = 0L
private var timing = false
var onRoundTrip: (Long?) -> Unit = {}

private fun startPing(webSocket: WebSocket, firstDelay: Long = pingMs) {
    val every = pingMs
    pingTask = scheduler.scheduleAtFixedRate({ ping(webSocket, fast = every < PING_MS) }, firstDelay, every, TimeUnit.MILLISECONDS)
}

private fun ping(webSocket: WebSocket, fast: Boolean) {
    if (webSocket !== socket) return
    val authed = webSocket === authedSocket()
    if (fast && !authed) return // never ahead of device:auth (Pitfall 1)
    val frame = EnvelopeCodec.encode("ping-${System.currentTimeMillis()}", "mcp:ping", """{"ts":${System.currentTimeMillis()}}""")
    try {
        if (webSocket.send(frame) && authed) synchronized(roundTripLock) {
            if (outstanding == 0) { sentAt = clock(); timing = true }
            outstanding++
        }
    } catch (_: Exception) {
        webSocket.cancel()
    }
}

// In accept(), replacing `if (pairingPurpose != null || type == "mcp:pong") return`:
//   if (pairingPurpose != null) return
//   if (type == "mcp:pong") { notePong(); return }
private fun notePong() {
    val took = synchronized(roundTripLock) {
        if (outstanding == 0) return
        outstanding--
        if (outstanding == 0 && timing) { timing = false; clock() - sentAt } else null
    } ?: return
    runCatching { onRoundTrip(took) }
}

private fun forgetRoundTrip() {
    synchronized(roundTripLock) { outstanding = 0; timing = false }
    runCatching { onRoundTrip(null) }
}
```

### The confirm over the whole panel

```kotlin
// Source: shell/PanelCover.kt OverPanel, and the design's confirm.
@Composable
internal fun SettingsConfirm(title: String, body: String, action: String, cancel: () -> Unit, confirm: () -> Unit) = OverPanel {
    BackHandler(onBack = cancel)
    Box(Modifier.fillMaxSize().background(Color(0x99000000)).clickable(interactionSource = null, indication = null, onClick = cancel),
        contentAlignment = Alignment.Center) {
        Column(Modifier.width(320.dp).clip(RoundedCornerShape(28.dp)).background(SettingsPalette.dialog()).padding(24.dp)
            .semantics { paneTitle = title }) {
            Text(title, fontSize = 24.sp, lineHeight = 32.sp, modifier = Modifier.padding(bottom = 16.dp).semantics { heading() })
            Text(body, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = .2.sp, color = colors.onSurfaceVariant)
            FlowRow(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                DialogText(SettingsCopy.CANCEL, colors.primary, cancel)
                DialogText(action, dangerHue(), confirm)
            }
        }
    }
}
```

### A menu anchored under its row

```kotlin
// Source: androidx.compose.ui.window.Popup; numbers from the design's menus.
private class UnderRow(private val density: Density, private val rtl: Boolean) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val inset = with(density) { 10.dp.roundToPx() }
        val drop = with(density) { 46.dp.roundToPx() }
        val x = if (rtl) anchorBounds.left + inset else anchorBounds.right - inset - popupContentSize.width
        val below = anchorBounds.top + drop
        val y = if (below + popupContentSize.height <= windowSize.height) below else anchorBounds.top - popupContentSize.height + inset
        return IntOffset(x, y.coerceAtLeast(0))
    }
}
```

### The saveable stack

```kotlin
// Source: Compose runtime-saveable listSaver.
internal val StackSaver = listSaver<List<SettingsRoute>, String>(
    save = { stack -> stack.map { it.key } },
    restore = { keys -> keys.mapNotNull(SettingsRoute::of).ifEmpty { listOf(SettingsRoute.Home) } },
)
```

## State of the Art

| Old approach | Current approach | When changed | Impact |
|--------------|------------------|--------------|--------|
| `DisposableEffect` plus a `LifecycleEventObserver` by hand | `LifecycleStartEffect` / `LifecycleResumeEffect` | lifecycle-runtime-compose 2.7 | One call for "while started" work |
| `Modifier.clickable(indication = rememberRipple())` | `indication = null` plus own pressed state, or an `IndicationNodeFactory` | Compose 1.7 | The app already uses `indication = null` in the onboarding |
| Material `Switch` | A custom switch with `toggleable` on the row | — | Required by D-09 |

Deprecated or outdated here: `rememberRipple` (use `ripple()` or no indication); Material `AlertDialog` for these confirms (D-10).

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|-------|---------|---------------|
| A1 | The FSB-off home card shows the grid only, "Nearby terminal", empty right side, the stored address and transport, and opens Nearby terminal in its FSB-off form | Connection card states | Visual mismatch with what the owner pictures; no design exists |
| A2 | On wider phones the trace keeps 3.5 dp per 43.48 ms and the side mask uses W-18 and W-6 | The trace | Speed or edge fade differs from the owner's intent |
| A3 | Reconnecting draws synthetic weak bumps every 46 columns | The trace | The owner may want a flat grey line |
| A4 | Reduced motion draws the design's static frame, not the live beats | The trace | The static picture may be read as live data |
| A5 | Install ID is a third Sharing section with its hint as the note under its card | Privacy page | D-02's "the card's note" could mean the diagnostics card |
| A6 | Disabled failure diagnostics is drawn at alpha .5 | Privacy page | Not in the design |
| A7 | Screenshot detail sits in the Calls card after Action change reports, with its note below the card | Agent page | Layout not drawn |
| A8 | Shared-preference listeners fire on the main thread for writes from any thread | No Save bar | If not, page updates from the agent's tool would race; existing code already relies on it |
| A9 | `HandsetState` keeps the last 8 answer times | The trace | Too few would drop a beat on re-entry |
| A10 | A timed ping older than `PING_MS` resets the counters | Round trip | Harmless either way |
| A11 | Phone-language name: `Languages.nameOf(Languages.of(tag))`, else `Locale.getDisplayName` | No Save bar | A phone language the app lacks shows its own name |
| A12 | 12-08's unpair effect should also reset the Settings stack to Home | The stack | Returning to a stale Nearby terminal page after an unpair |
| A13 | Open accessibility settings is an accent text row in a card (HTML), not an outlined button | Agent page | D-20 wording says "secondary button" |

## Open Questions (RESOLVED)

All six are settled in 13-CONTEXT.md: question 1 by D-34, 2 by D-35, 3 by D-36, 4 by D-37, 5 by D-02, and 6 by D-40 (plan 13-11 widens the Font Awesome notice).

1. **Licence text: monospace (D-27) or sans paragraphs (the HTML)?**
   - What we know: `SettingsLicenceText.html` draws sans 13/19 muted paragraphs with a gap of 12; D-27 says "a scrolling monospace text"; D-05 says 1:1 with the HTML.
   - Recommendation: follow the HTML, since the verifier compares against the PNG, and have the UI-SPEC record the choice. Split each asset on blank lines into paragraphs and reflow the lines inside each.
2. **Light confirm surface.**
   - What we know: D-06 names only the dark `#141414`; the light HTML uses `#ece6f0`.
   - Recommendation: take `#ece6f0` as a named light constant.
3. **The menu's scale-in versus the project's no-scale-in rule.**
   - Recommendation: D-10 is explicit; follow it and note it in the UI-SPEC as the owner's exception.
4. **Debug-on note.**
   - What we know: `settings_debug_hint_on` ("... Turning this off deletes the logs.") disappears with the design.
   - Recommendation: follow the design. Mention it in the UI-SPEC, since it drops a stated consequence.
5. **The Screenshot detail menu's "more storage" wording** is the Replay text (D-02 locks it), though for screenshots the cost is tokens. Keep it as locked. The new note carries the meaning.
6. **Font Awesome entry in the licences list.**
   - What we know: its notice says "The vault icon is from 6.6.0".
   - Recommendation: with about 9 new `ic_st_*` icons, update the notice to cover them, and check LicencesTest's PROVENANCE checks (lines 270-283) when doing so.

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| JDK 17 | Gradle and AGP | Yes | Homebrew openjdk@17 17.0.15; default `java` is JDK 20 | Set `JAVA_HOME` to 17 if Gradle refuses 20 |
| Android SDK | Build | Yes | `ANDROID_HOME=~/Library/Android/sdk`; platforms 34, 35, 36, 37.2; build-tools 36.0.0 | — |
| `android/local.properties` | Build | No (gitignored, not in the worktree) | — | `ANDROID_HOME` is set in the shell, which Gradle uses |
| Gradle wrapper | Build and tests | Yes | `android/gradlew` | — |
| Emulator and AVD `Medium_Phone_API_35` | D-33 picture check | Yes | emulator binary present | Log and continue (CLAUDE.md) |
| adb | D-33 | Yes | platform-tools | — |
| A real computer running the hub | Round trip over Wi-Fi and USB (D-32) | Owner's machine | — | DEVICE-GAP entry |

Missing with no fallback: none.

Note: `compileSdk` is 37 minor 2 in `build.gradle.kts` (not 36 as the CLAUDE.md stack table says); platform `android-37.2` is installed. [VERIFIED: build.gradle.kts lines 8-11; sdk/platforms]

## Validation Architecture

### Test framework
| Property | Value |
|----------|-------|
| Framework | JUnit 4.13.2 on the JVM (`unitTests.isReturnDefaultValues = true`, no Robolectric), with source pins reading files under `fsb.repo.root` |
| Config file | `android/app/build.gradle.kts` (`testImplementation`, `systemProperty("fsb.repo.root", ...)`) |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.Settings*' --tests 'com.fullselfbrowsing.phone.bridge.BridgeClientTest'` (plus the touched classes) |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` |

### Phase requirements to tests
| Req | Behaviour | Type | Automated command | File exists? |
|-----|-----------|------|-------------------|-------------|
| SC-1 | Every `ic_st_*` path, viewBox, size and credit is the design's; PROVENANCE names each; no copy of an `ic_ob_` path | unit, parity | `--tests '*SettingsParityTest'` | No: Wave 0 |
| SC-1 | Palette constants equal the HTML (menu, dialog both themes, dividers, switch both themes, trace colours) | unit, parity | `--tests '*SettingsParityTest'` | No: Wave 0 |
| SC-1 | Pages are 1:1 with the PNGs in light and dark | manual (emulator, D-33) | — | DEVICE-GAP |
| SC-2 | `SettingsWrites` order (save, then check, then follow), fresh read keeps a concurrent change, every write checks telemetry | unit | `--tests '*SettingsWritesTest' --tests '*TelemetryGateTest'` | No / Yes (to edit) |
| SC-2 | No `SettingsDraft`, `savedSettings`, Save row, `ShellCopy.SAVE*`; the four danger actions in IO plus NonCancellable with a toast; one `startActivity(` | pin | `--tests '*SettingsCopyTest' --tests '*ShellScreenTest'` | Yes (to rewrite) |
| SC-2 | Stack saver round trip, pop, re-tap to Home, LicenceText key | unit | `--tests '*SettingsStackTest'` | No: Wave 0 |
| SC-3 | Round trip: one timed ping in flight, every answer published even past the 2 s interval, one unanswered after PING_MS cleared, pong with none in flight ignored, reset on replace, drop, unbind and stop, null published, fast ticks never before auth, `pingEvery` back to 25 s, ping and pong never reach `onInbound`, `onActivity` or `onAnswered` | unit | `--tests '*BridgeClientTest' --tests '*RoundTripTest'` | Partly |
| SC-3 | TraceModel: the static frame equals the design's dot lists for all three states; masks at p = 262; pen step 43.478 ms; beat placement from answer times | unit | `--tests '*ConnectionTraceTest'` | No: Wave 0 |
| SC-3 | Real round trip over Wi-Fi and USB | manual | — | DEVICE-GAP |
| SC-4 | Screenshot detail menu and Install ID present; no "Background agents" or "Blocked services" string | pin | `--tests '*SettingsCopyTest'` | Yes (to edit) |
| SC-5 | Every new key in 14 languages; names kept; sentence case; no emoji | unit | `--tests '*LanguagesTest' --tests '*SettingsCopyTest'` | Yes |

### Sampling rate
- **Per task commit:** the quick command with the touched test classes.
- **Per wave merge:** the full suite command.
- **Phase gate:** full suite green, then the emulator comparison (D-33), then `/gsd:verify-work`.

### Wave 0 gaps
- [ ] `shell/SettingsParityTest.kt`: icons, palette and measures against `design/fsb/settings/html`.
- [ ] `shell/ConnectionTraceTest.kt`: TraceModel against the extracted dot tables.
- [ ] `bridge/RoundTripTest.kt`, or new cases in `BridgeClientTest`: uses the existing `RecordingSockets` and `metered(...)` fakes and an injected clock. Make the ping body callable without the scheduler (for example `internal fun pingNow()`) so tests do not wait on real time.
- [ ] `shell/SettingsWritesTest.kt`: `MemoryPrefs` and the `ContextWrapper(null)` fake from `TelemetryGateTest`.
- [ ] `shell/SettingsStackTest.kt`.

## Security Domain

| ASVS category | Applies | Standard control |
|---------------|---------|-----------------|
| V2 Authentication | No change | `device:auth` stays the first frame; fast pings only after it (Pitfall 1) |
| V3 Session management | Yes, indirectly | A replaced or dropped socket forgets its timing; generation checks as elsewhere in `BridgeClient` |
| V4 Access control | No | — |
| V5 Input validation | Yes | The search query filters a local list only; `savePriceAs` trims and drops blanks; model ids come from the pricing table or the stored value |
| V6 Cryptography | No | — |
| V7 Errors and logging | Yes | Ping and pong are never logged or metered; the debug log keeps its current content rules |
| V8 Data protection | Yes | Settings never reads the pairing secret or fingerprint for display (keep the pin). The Install ID copy is the existing behaviour. Export logs goes through the system file picker as now |

### Known threat patterns
| Pattern | STRIDE | Mitigation |
|---------|--------|-----------|
| A frame ahead of auth breaks the LAN listener's first-frame rule | Denial of service | Fast ping only to `authedSocket()`; restart from the auth `onOpen` |
| Ping flood | Denial of service | 2 s only while the home or Nearby terminal is started and shown; 25 s otherwise; the hub has no rate limit but only updates two counters |
| Pong spoofing by another socket | Tampering | Only frames on the current, non-pairing socket of the current generation reach the hook |
| Accidental destructive tap | Repudiation | The four confirms stay; actions run through `SettingsActions` unchanged |
| A stale save overwriting the owner's or agent's newer setting | Tampering | Fresh read-modify-write under one lock |
| Secret shown on screen | Information disclosure | No `readSecret`/`readFingerprint` in Settings files (extend the existing pin) |

## Sources

### Primary (HIGH confidence)
- `design/fsb/settings/html/*.html` (vendored at `b511138`): every number, colour, word and dot path above. Extracted with read-only scripts in `/tmp/st13scripts/`.
- `design/fsb/settings/README.md`, `screens.csv`.
- Code read in this worktree:
  - `shell/SettingsTab.kt`, `ControlPanel.kt`, `ProductUi.kt`, `SettingsCopy.kt`, `ShellCopy.kt`, `PhoneSettings.kt`, `PhoneAppearance.kt`, `AgentSettings.kt`, `SettingsActions.kt`, `Languages.kt`, `PillPositionPicker.kt`, `PanelCover.kt`, `HandsetState.kt`, `OverviewTab.kt`, `ShellScreen.kt`, `HelpScreen.kt`, `LicencesDialog.kt`, `OpenSourceLicences.kt`, `UsageGraphCard.kt`;
  - `bridge/BridgeClient.kt`, `indicator/CssMotion.kt`, `indicator/IconActivity.kt`, `record/UsageMeter.kt`, `telemetry/FailureClassifier.kt`, `telemetry/TelemetryBeat.kt`, `session/CallClass.kt`, `PhoneAccessibilityService.kt`.
- Tests read: `SettingsCopyTest`, `ShellScreenTest`, `LicencesTest`, `PhoneDesignTest`, `NotificationAskTest`, `OnboardingWiringTest`, `OnboardingParityTest`, `RecordingPlayerTest`, `VaultTabSourceTest`, `TelemetryGateTest`, `LanguagesTest`, `BridgeClientTest`.
- `vendor/fsb/mcp/src/bridge.ts` lines 2662-2693 and 2418, and `lan-listener.ts` lines 225-385.
- `.planning/phases/12-onboarding/12-08-PLAN.md`, `12-09-PLAN.md`, `12-10-PLAN.md` (files_modified and pins).
- The Gradle cache: `lifecycle-runtime-compose-android` 2.10.0 AAR (`LifecycleStartEffect`), `ui-android` 1.13.0 (`Role.DropdownList`), material3 1.5.0.

### Secondary (MEDIUM confidence)
- Android behaviour of `SharedPreferences` listeners on the main thread, and `Popup` focusable dismissal. Training knowledge, consistent with how the app's existing code behaves.

### Tertiary (LOW confidence)
- None used for a recommendation.

## Metadata

**Confidence breakdown:**
- Design numbers and words: HIGH. They were read directly from the vendored HTML and cross-checked in both themes.
- Code facts and test pins: HIGH. Read with line numbers in this session.
- Round-trip design: HIGH for the constraints (first-frame rule, no id, server clock), MEDIUM for the exact class shape.
- Structure and file split: MEDIUM. It is a recommendation under the CONTEXT's discretion.
- Pitfalls: HIGH for 1, 2, 5, 6 and 7 (verified); MEDIUM for the rest.

**Research date:** 2026-12-22
**Valid until:** the merge with Phase 12 (D-01), or 2027-01-21, whichever comes first. Re-check `ControlPanel.kt` and the 14 strings files once 12-08 and 12-09 land.
