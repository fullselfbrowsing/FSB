# Phase 13: Settings - Context

**Gathered:** 2026-12-22
**Status:** Ready for planning
**Source:** PRD Express Path (the owner's approved plan of 2026-12-22, `/Users/lakshmanturlapati/.claude/plans/goofy-percolating-toucan.md`, and their three answers)

<domain>
## Phase boundary

The Settings tab (`SettingsTab.kt`) is one long scrolling page of seven groups, drawn with Material chips, switches and dialogs. Every choice goes into a draft that the control panel's Save bar saves. The owner redesigned it, and wants it built 1:1:
- a home with the wordmark and the connection status, a live connection card, and two short lists;
- one page for each topic;
- every choice applied when it is tapped, with no Save bar;
- Unpair, Delete all recordings, Reset usage metrics and Clear app memory ask first.

The design has 70 screens, 35 dark and 35 light. The layout follows OpenCode's phone app settings; the colours, type, icons, corners and switch are FSB's.

The design is vendored in `design/fsb/settings/` (the commit after `512c0cf`, before planning), from `FSB for Android settings.zip` (SHA-256 `ed33c6ab2a0ff8b69aea779193bf81517dea5ec196f30e0abe5e6bef805e9af9`). Its PNGs and `source/` are out of git, at `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/settings-design/FSB for Android settings/`. Each screen's own page under `html/` holds every size, colour, word, icon and timing. Its script (`class Component`) holds each page's state and menus.

**In scope:**
- The Settings home and its five connection states: Bound over Wi-Fi, Bound over USB, Reconnecting, Disconnected, and Not paired, plus FSB off.
- The pages: Nearby terminal, Appearance, Language, Agent and safety, Price as, Session replay, Privacy and data, Developer, Help, Legal, Open-source licences, and Licence text.
- Every menu, confirm and state the design draws.
- The round trip that the card shows.
- The removal of the Save bar and the settings draft.
- The words in 14 languages.

**Out of scope:**
- Overview, Sessions, Safeguard, Vault and the onboarding. Phase 12 owns the onboarding and is running in parallel.
- The server: the hub already answers each phone ping.
- The README.
</domain>

<decisions>
## Implementation decisions

### The owner's answers (2026-12-22)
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
    - It is drawn as Session replay's Detail menu, with items "Standard, 720 px wide" and "Sharper, 1080 px wide". The Replay item's "more storage" is left off, because a screenshot costs tokens, not storage.
    - Its note is the existing screenshot hint, which says this sets the size of the picture the agent gets.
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

### Fidelity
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

### The home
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

### The pages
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
  - An entry with a licence text opens the Licence text page: the licence's name as the title, then the text as the HTML draws it, in sans 13/19 muted paragraphs 12 apart (D-34).
  - These replace `LicencesDialog.kt`, and the text sources it uses are reused.

### Behaviour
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

### Words, records, devices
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

### Resolved after research (2026-12-22)
These settle the research's open questions. Where a choice was open, the design's HTML wins (D-05).
- **D-34 Licence text** is drawn as `SettingsLicenceText.html` draws it: sans 13/19 muted paragraphs, 12 apart. Each licence asset is split on blank lines into paragraphs, and the lines inside each paragraph are joined. This replaces D-27's earlier "monospace".
- **D-35 Light confirm surface** is the HTML's `#ece6f0`, a named constant beside the dark `#141414`.
- **D-36 The menu's scale-in** (`pop`, from .94) is the owner's exception to the no-scale-in rule, as D-10 says. The UI-SPEC records it.
- **D-37 Debug mode's note** is the design's one note. The old "on" hint ("Turning this off deletes the logs.") goes, while the behaviour stays: turning debug mode off still deletes the log (D-24). The UI-SPEC records the dropped sentence.
- **D-38 States with no picture** are drawn from the nearest one that has a picture:
  - The FSB-off home card follows the "Unpair, FSB off" page: the stored address and transport, no trace and no ms, with the header's "FSB off".
  - The disabled Share failure diagnostics row keeps the switch's off look at the opacity the design uses for a disabled control. Where the design has none, it uses Material's .38, and the UI-SPEC names the value.
- **D-39 Install ID** sits in Sharing as a third row after the two switches. Its hint becomes the note under the Sharing card.
- **D-40 Icons that look alike are not shared blindly.**
  - The design's bell and check are exactly `ic_ob_bell` and `ic_ob_check`, so those are reused; `OnboardingParityTest` refuses a copied path.
  - `ic_back`, `ic_chevron` and `ic_shield_half` do not match the design's paths, so the design's own paths become `ic_st_*` drawables.
  - The Font Awesome notice in the licences list is updated to cover the new icons.

### Claude's Discretion
- How the files are split and named. Suggested: `SettingsParts.kt` (scaffold, card, rows, switch, menu, confirm), `SettingsHome.kt`, `SettingsPages.kt`, `PriceAsPage.kt`, `LicencePages.kt` and `ConnectionTrace.kt`, all in the flat `shell` package.
- How the trace is drawn in Compose: a `Canvas` with a frame clock, or a precomputed path list.
- How the fast ping is held: a counter on the service, or a flag in `BridgeClient` set through the service.
- The translations' wording.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### The design
- `design/fsb/settings/README.md`: how it works, and the measures.
- `design/fsb/settings/screens.csv`: all 70 screens, with their page, theme, size and files.
- `design/fsb/settings/html/Settings.html` and `SettingsLight.html`: the home, the trace and its script.
- `design/fsb/settings/html/Settings{Terminal,Appearance,Language,Agent,Replay,Privacy,Developer,Legal,Licences,LicenceText}{,Light}.html` and `Help{,Light}.html`: the pages.
- `design/fsb/settings/html/Settings{Usb,TerminalUsb,Reconnecting,Disconnected,TerminalLost,Unpaired}{,Light}.html`: the connection states.
- `design/fsb/settings/html/Settings{Timeout,Detail,Keep,Limit,PriceAs,PriceLoading,Model}{,Light}.html`: the menus and Price as.
- `design/fsb/settings/html/Settings{Unpair,UnpairOff,DeleteAll,Reset,ClearMemory,Muted,AgentMuted,Debug,DebugOn}{,Light}.html`: the confirms and other states.
- PNGs, for comparison only, outside git: `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/settings-design/FSB for Android settings/screens/{dark,light}/`.

### The code it replaces and reuses
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt`: today's tab, which is rewritten. It holds:
  - `SettingsDraft` and `savedSettings` (removed);
  - `savedPriceAs` (reused);
  - `InstallIdRow`, `ExportLogs`, `PriceAsDialog`, `LanguageRow`, `DangerAction`, `NotificationsRow`;
  - `agentNotificationShows`, `notificationsTapped`, `openPage` and `openLink`. Those four are also used by the onboarding, so they keep their names and signatures.
- `shell/ControlPanel.kt`: the Save bar, the `draft`, the `helping` stack and the tab bar. `Choice` and `Toggle` are used by other tabs too.
- `shell/SettingsActions.kt`: Unpair, Delete all recordings, Clear app memory and Reset usage metrics, all unchanged.
- `shell/SettingsCopy.kt` and `shell/ShellCopy.kt`: the words.
- `shell/PhoneSettings.kt` and `shell/PhoneAppearance.kt`: the stores and their listeners.
- `shell/AgentSettings.kt`: the agent's `settings` tool, unchanged.
- `shell/HelpScreen.kt`, `shell/HelpCopy.kt`, `shell/LicencesDialog.kt` and `shell/OpenSourceLicences.kt`.
- `shell/PillPositionPicker.kt`: the Top and Bottom pictures.
- `shell/ProductUi.kt`: `FsbProductTheme`, `Wordmark`, `Header`, `LinkRow`, `Secondary`, `VersionLine`, `dangerHue` and `mono`.
- `shell/ShellScreen.kt`: `overviewStatus`.
- `shell/OverviewTab.kt`: its Reconnect and Pair.
- `shell/HandsetState.kt`: `bound`, `reconnecting`, `waiting` and `bindingVersion`.
- `shell/Languages.kt`.
- `bridge/BridgeClient.kt`: `startPing`, `PING_MS`, the `mcp:pong` drop at the top of `accept`, and the OkHttp `pingInterval`.
- `PhoneAccessibilityService.kt`: `reconnectNow`, `active` and `activeState`.
- `vendor/fsb/mcp/src/bridge.ts` `_handlePhoneMessage`: the hub's pong, read only.

### Tests that pin today's behaviour
- `shell/SettingsCopyTest.kt`, `ShellScreenTest.kt`, `LicencesTest.kt`, `PhoneDesignTest.kt`, `NotificationAskTest.kt`, `OnboardingWiringTest.kt`, `RecordingPlayerTest.kt`, `ScreenCaptureTest.kt` and `VaultTabSourceTest.kt`. These read `SettingsTab.kt`, `ControlPanel.kt`, `HelpScreen.kt` or `LicencesDialog.kt` source, or the Save words.
- `telemetry/TelemetryGateTest.kt`.
- `shell/LanguagesTest.kt`.
- `bridge/BridgeClientTest.kt`: `PING_MS` is 25 000, and a pong is dropped.

### Records
- `design/fsb/PROVENANCE.md`, `android/DEVICE-GAP.md`, `.planning/ROADMAP.md` and `.planning/STATE.md`.
- `.planning/phases/11-redesign/11-CONTEXT.md`: D-02, D-03 and D-04 there.
- `.planning/phases/12-onboarding/12-08-PLAN.md`: what the merge must keep.
</canonical_refs>

<specifics>
## Specific Ideas

- The README says the app pings every 25 s today, and that a live trace needs a ping about every 2 s while Settings is open. That is D-15.
- The design's "Bound" header, Reconnecting header and Disconnected header use the same status words as Overview's header.
- In the design, the Not paired card's Pair and Help's Guided setup lead nowhere: the export holds only Settings and Help.
- The Price as list in the design is the app's current pricing table. The app's list comes from `meter.pricing.models()` at run time, not from the design.
- Appearance's Light link in the design's dark page only opens the light export. In the app, Theme is a real choice.
</specifics>

<deferred>
## Deferred Ideas

- Background agents, and a Blocked services list (D-03).
- A live trace drawn from real round-trip history, beyond one beat per ping, unless the design's script asks for it.
- The README's screenshots of Settings, which change with this phase. Updating them is for the owner to ask.
</deferred>
