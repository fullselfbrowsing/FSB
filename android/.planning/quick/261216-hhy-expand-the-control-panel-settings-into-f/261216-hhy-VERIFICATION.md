---
phase: quick-261216-hhy
verified: 2026-12-16T15:55:00-06:00
date: 2026-12-16
status: human_needed
score: 16/16 must-haves verified
overrides_applied: 0
range: 61bca3b..ef8c93d (42 commits)
human_verification:
  - test: "DEVICE-GAP 261216-hhy check 1: open Settings and look at the tab"
    expected: "Five groups in order, the version line last inside Data and about, centred; a change shows the Save bar and Discard restores it; Standard and Sharper chips fit one row at 360 dp and font scale 1.3"
    why_human: "Layout, centring and chip wrapping are visual"
  - test: "Checks 2, 15, 16, 17: Reconnect automatically off, then drop the link"
    expected: "Header and notification say Disconnected (grey dot), the pill leaves, Overview offers Reconnect, nothing retries; a double tap does not flash; switching it on reconnects"
    why_human: "Needs a live socket drop against a running server"
  - test: "Checks 3, 18, 19, 24, 25: Unpair while bound, after a Rules request, and with FSB off"
    expected: "Lands on the pairing page each time; Accessibility state unchanged; recordings, vault and memory stay; no secret= line; no fsb-phone thread after Kill; confirm text matches the case; re-pair works without a service restart"
    why_human: "Compose effect order, Accessibility state and process threads exist only on a device"
  - test: "Checks 4, 5, 21, 26, 30: retention, storage limit, Delete all recordings"
    expected: "A 7-day or 128 MB save sweeps at once; Rules says N days; a live session survives Delete all; the toast counts correctly and still shows after leaving the tab; Save does not hitch"
    why_human: "Needs real recordings on disk and a live session"
  - test: "Checks 6, 11: Clear app memory and Reset usage metrics"
    expected: "Memory search returns nothing; Overview reads zero; Price as, vault and recordings stay"
    why_human: "Needs the running service and its stores"
  - test: "Checks 7, 22: Volume down x3 off"
    expected: "Triple press does nothing and dumpsys media_session lists no FSB session; Kill Switch and notification Kill still stop the agent; caption and hint follow notification state"
    why_human: "Hardware keys and the system media-session list"
  - test: "Checks 8, 20: approval timeout"
    expected: "Ordinary sheet closes at 10 s and the agent gets the refusal before 30 s; card payment ends vault_timed_out at about 40 s; approval at 18 s of 20 s runs a tap; a 10 s hold approved after 14 s returns approval_expired"
    why_human: "Timing against the real server wait"
  - test: "Check 9: Screenshot detail"
    expected: "Sharper portrait short edge 1080; Standard landscape 1560 x 720; stills stay 720 wide; Overview tokens follow"
    why_human: "Needs real takeScreenshot output"
  - test: "Checks 10, 23: Price as"
    expected: "Dialog lists default first then priced models; new calls priced at the choice; with FSB off the stored model shows after a brief Loading and survives an unrelated Save"
    why_human: "Needs live agent calls and the usage store"
  - test: "Checks 12, 27, 29, 14: Notifications switch and Accessibility settings"
    expected: "First tap with FSB on shows the system dialog without stopping the agent (a tap pauses it until Resume); later taps open app notification settings; Accessibility settings opens"
    why_human: "System permission controller and settings activities"
  - test: "Checks 13, 28: Open-source licences"
    expected: "List opens, Public Suffix List follows OkHttp, each text opens full screen, ML Kit text scrolls to its end, Font Awesome entry present"
    why_human: "Visual and scroll behaviour of a 1.1 MB text"
---

# Quick task 261216-hhy: Settings tab in five groups - Verification Report

**Goal:** the owner's ask "exapnd settings.. (they are so few.. list out everything we can have there?", answered "all groups": grow the control panel's Settings tab into Appearance, Connection, Sessions and storage, Agent and safety, and Data and about, with every setting taking effect where it is read, and the version line centred as the last line (owner item 5).
**Verified:** 2026-12-16, worktree `/private/tmp/fsb-261216-hhy`, branch `quick-261216-hhy`, HEAD `ef8c93d`, range `61bca3b..HEAD` (42 commits, rebased onto the landed Vault tab).
**Status:** human_needed. Every must-have is met in code and tests; 30 phone-only checks remain.
**Re-verification:** No. Initial verification.

## Must-haves

Sources: PLAN.md `must_haves.truths` (12), CONTEXT D-01 to D-08 with answers 1-14 and amendments 15-19, and the orchestrator's check list. Paths below are relative to `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `android/`, `design/` or `vendor/`.

| # | Must-have | Status | Evidence |
|---|-----------|--------|----------|
| 1 | Five groups in order (Appearance, Connection, Sessions and storage, Agent and safety, Data and about), each with every item CONTEXT D-01 names | VERIFIED | `shell/SettingsTab.kt:148` Appearance (Theme, PillPositionPicker, highlights, ripples :149-154); `:157` Connection (rows :165-169, Reconnect :174, Unpair :177-184); `:187` Sessions (Record :188, Keep 7/30/90 :189, Storage 128/256/512 :191, Delete all :193, Clear memory :203); `:214` Agent (Volume :215, Approval :218, Screenshot :220, Price as :222); `:225` Data (Reset usage :226, Notifications :235, Accessibility :236, Licences :239, version :240). Group list `shell/SettingsCopy.kt:32`. Wired in `shell/ControlPanel.kt:150` `SettingsTab(draft, binding, now) { draft = it }`. |
| 2 | Version line centred, monospace, letter-spaced, last line of Data and about | VERIFIED | `shell/SettingsTab.kt:240-242`: `Text("▽" + versionName, Modifier.fillMaxWidth(), textAlign = TextAlign.Center, fontFamily = mono, letterSpacing = 0.4.em, ...)`, last statement of `Group(SettingsCopy.DATA)`. `PhoneDesignTest.theVersionIsCentredWithNoSpaceAfterTheGlyph` pins it after the last group with only closing braces after it, and absent from ControlPanel. |
| 3 | Every choice goes through one draft and the Save bar; the four actions confirm once, run at once, show their outcome | VERIFIED | `SettingsDraft` `shell/SettingsTab.kt:71-79` saves appearance, phone settings and Price as; `savedSettings()` :83. Save bar `shell/ControlPanel.kt:154-164` (Unsaved changes, Discard, Save off the main thread, toast "Settings saved"). `DangerAction` :283-301 (one AlertDialog, confirm runs at once); outcomes toast via application context, Delete/Clear/Reset under `NonCancellable` :196-233. Confirm bodies say what goes and what stays (`shell/SettingsCopy.kt:68-98, 147`). |
| 4 | Connection shows the terminal's name for the phone, transport, address in monospace, Binding expires from `TokenStore.readExpiresAt()`; never the secret or fingerprint | VERIFIED | Rows `shell/SettingsTab.kt:165-169` through private `ConnectionRow` :263-268 (`fontFamily = if (monospace) mono else null`), name and address `monospace = true`. `terminalName` `shell/SettingsCopy.kt:163-168` follows `browser-routing.ts`. Expiry from `binding` built at `shell/ControlPanel.kt:104-106` (`readExpiresAt()`). `SettingsTab.kt` has no `readSecret`/`readFingerprint` (SettingsCopyTest pin). `ProductUi.kt` unchanged (amendment 19). |
| 5 | Reconnect automatically takes effect in BridgeClient; Disconnected wording and a Reconnect button; first connect still happens; turning it on reconnects | VERIFIED | `bridge/BridgeClient.kt:54` `autoReconnect`, `:403-409` skip with no retry and `onReconnectSkipped`, `:422` re-check before a queued retry dials, `cancelRetry` :453, `reconnectNow` :465. Wired at `PhoneAccessibilityService.kt:255` `client.autoReconnect = { PhoneSettings.read(this).reconnect }` and :256-264 (sets `waiting`, ends pill session). Header `shell/ShellScreen.kt` `overviewStatus(..., waiting)`; notification `indicator/AgentNotifier.kt:20,72`; Overview `shell/ControlPanel.kt:191,195`. Switch on while waiting: `settingChanged` `PhoneAccessibilityService.kt:938-951`. Start-up dial untouched (no change to the first `openAuth`). BridgeClientTest 39/39. |
| 6 | Unpair strips the secret, closes the bridge, marks unbound, keeps Accessibility on, routes to the pairing page in every case (amendment 16, PanelHold) | VERIFIED | Service path `PhoneAccessibilityService.kt:963-988`: `bridge.unbind()` (non-terminal, `bridge/BridgeClient.kt:479-492`), `KillSwitch.revoke(filesDir)` with its no-op `disableSelf`, pending pair deleted, `closeSession()` under the request lock, `HandsetState.unpaired()`. Offline path `shell/SettingsActions.kt:32-45`. `HandsetState.unpaired()` `shell/HandsetState.kt:60-68` bumps `unpairs`. Routing `shell/ConsentActivity.kt:146-159` through `PanelHold` `shell/ShellScreen.kt:24-40` (`onUnpairs` drops the panel). No `disableSelf`, `stopSelf`, `shutDown`, `vault.`, `recordings.`, `memory.` or `UsageMeter` in the body (SettingsWiringTest). SettingsActionsTest proves other files byte-identical; ShellScreenTest drives the bound, Rules-request, FSB-off and restarted-counter cases. |
| 7 | Retention days and storage limit read by RecordingStore at every sweep; a change sweeps at once; Rules shows N days | VERIFIED | `record/RecordingStore.kt:28,30` suppliers, read once per sweep :69-70. Supplied at `PhoneAccessibilityService.kt:127-128`. Change sweeps at `:941-942` (`RETENTION_DAYS, STORAGE_MB -> stills.sweep`). Rules line `shell/ControlPanel.kt:400` `PlaybackCopy.kept(phoneSettings().retentionDays)`. RecordingStoreTest 14/14. |
| 8 | Delete all recordings removes saved rows and recordings and keeps the live session (answer 2) | VERIFIED | `PhoneAccessibilityService.kt:1013-1018` rows first, then `stills.deleteAll`; `record/SessionRecording.kt:184-185` protects `unsaved` (the live take) plus ids that still have rows, under the sweep's lock; `record/SessionJournal.kt:98-104` leaves the open session; offline `shell/SettingsActions.kt:53-59`. -1 on a failed write reads "Could not delete the recordings" (`SettingsCopy.kt:103-108`). |
| 9 | Clear app memory touches only package memory | VERIFIED | `record/PackageMemory.kt:78-84` clears entries, visited, the file and its `.new`; `PhoneAccessibilityService.kt:1024-1026` calls only `memory.clear()`; offline `shell/SettingsActions.kt:62-69`. SettingsActionsTest checks every other file is identical. |
| 10 | Reset usage metrics removes the usage buckets and keeps Price as | VERIFIED | `record/UsageMeter.kt:370-374` removes only keys matching the bucket pattern; `shell/SettingsActions.kt:75-77`. UsageMeterTest and SettingsActionsTest assert `PRICE_AS` survives. |
| 11 | Volume down x3 off holds no MediaSession; Kill Switch and the notification's Kill unaffected; caption follows | VERIFIED | `indicator/Attached.kt` holder; `PhoneAccessibilityService.kt:223` `volumeKill = Attached({ VolumeChord { stopAgent() }.attach(this) }, MediaSession::release)`, applied at :515, released at :705, toggled live at :940-941. No `mediaSession` field remains. Kill Switch caption `shell/ControlPanel.kt:66`; notifier's Kill action unchanged. AttachedTest proves `apply(false)` never attaches. |
| 12 | Approval timeout 10/15/20 s (default 20) in ConfirmationGate, clamped, under the server's 30 s with the held-start cutoff; card and capability prompts keep a 40 s own deadline (amendment 17) | VERIFIED | `safety/ConfirmationGate.kt:30` `timeoutMs`, captured per prompt and clamped `:69-73`, `TIMEOUT_MS = 20_000L` :166, `OWN_DEADLINE_MS = 40_000L` :168, `OWN_DEADLINE_TOOLS` :173, `remainingMs()` :79 used by `shell/ConfirmationActivity.kt:57`. Supplier `PhoneAccessibilityService.kt:442`. Held-start cutoff `act/HeldStart.kt:32-39`, applied `PhoneAccessibilityService.kt:467-477` (`approval_expired`). Execute-action frames naming the two own-deadline tools are refused `safety/SafetySupervisor.kt:36`. Server wait `vendor/fsb/mcp/src/tools/manual.ts:185` (`? 150_000 : 30_000`) parsed by PhoneSettingsTest and HeldStartTest. ConfirmationGateTest 9/9. |
| 13 | Screenshot detail sets the agent capture's short edge (720 or 1080, no upscale); recording stills unchanged; token count stays true | VERIFIED | `act/ScreenshotPolicy.kt:20-27` `agentSize`, `:29-35` `stillSize` (old width-720 expression). `act/ScreenshotGrab.kt:37,41` agent grab uses `agentSize(w, h, shortEdge)`; `:86` still uses `ScreenshotPolicy::stillSize`. Only agent caller passes `PhoneSettings.read(this).screenshotPx` (`PhoneAccessibilityService.kt:427`). Meter reads the JPEG's own bounds (`record/UsageMeter.kt` `resultSent` via `jpegBounds`). ScreenshotPolicyTest 4/4. |
| 14 | Price as reaches UsageMeter for calls from now on; Notifications switch asks once under the NotificationAsk exemption, otherwise opens notification settings; Accessibility settings opens | VERIFIED | `UsageMeter.savePriceAs` `record/UsageMeter.kt:456-467` sets the meter's `priceAsModel`, used by `modelInEffect` :380 and `resultSent` :308; no repricing of past buckets. Dialog `shell/SettingsTab.kt:338-374`. Notifications `shell/SettingsTab.kt:409-423` with `NotificationAsk.askFromSettings` (`shell/NotificationAsk.kt`) and `ConsentActivity.askForNotificationsFromSettings()` `shell/ConsentActivity.kt:232-245`, which marks the ask open before launch so `awaitingNotificationPermission` exempts it. Accessibility `shell/SettingsTab.kt:236-238` through the guarded `openSettingsPage` :429-433. |
| 15 | Open-source licences lists every shipped library with its text in assets, and provenance in design/fsb/PROVENANCE.md | VERIFIED | `shell/OpenSourceLicences.kt:41-101`: Compose, Activity, Core, CameraX, other AndroidX, OkHttp, Public Suffix List (MPL 2.0, `mpl-2.0.txt`), Okio, Kotlin stdlib, coroutines, RE2/J, ML Kit (with `mlkit-third-party-licenses.txt`), Play services, other indirect libraries, kotpass, Bouncy Castle, Commons Lang 3 (NOTICE plus Apache text), Kotlin Xml Builder, Poppins (OFL), and Font Awesome only when `ic_vault.xml` exists. `res/drawable/ic_vault.xml` exists and `shell/LicencesDialog.kt:53` looks it up by name, so the Font Awesome entry shows. Nine texts in `android/app/src/main/assets/licenses/`, all packaged in the APK. Every sha256 recomputed matches `design/fsb/PROVENANCE.md:45-59`; the ML Kit text matches the AAR's `third_party_licenses.txt`; Poppins is byte-equal to `design/fsb/fonts/poppins-license.txt`. Every `implementation(` line of `android/app/build.gradle.kts` is listed at its version (LicencesTest 13/13). |
| 16 | phone-settings excluded from both backup XMLs (answer 13); D-06 tests and D-07 docs present | VERIFIED | `android/app/src/main/res/xml/backup_rules.xml:13`; `data_extraction_rules.xml:29` (cloud-backup) and `:41` (device-transfer); BackupRulesTest entry from `PhoneSettings.PREFS`. Named tests exist and pass: PhoneSettingsTest, HandsetStateTest, SettingsActionsTest, SettingsWiringTest, ScreenshotPolicyTest, AttachedTest, SettingsCopyTest, LicencesTest, HeldStartTest. README Settings `<details>` block (balanced, 17 open and 17 close), `docs/phone-capabilities.md` limits, `android/DEVICE-GAP.md:349-421`. |

**Score:** 16/16 must-haves verified.

## Check outputs

### 1. Gradle tests and assemble

Command: `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`

- `BUILD SUCCESSFUL in 32s`, `44 actionable tasks: 44 executed`.
- `> Task :app:checkForbidden` printed `forbidden scan clean (12 needles)`.
- `app-debug.apk` written at 15:47 with the nine licence texts, `assets/PublicSuffixDatabase.list` and `res/drawable/ic_vault.xml`.
- Sum of `android/app/build/test-results/testDebugUnitTest/*.xml` (100 suites, timestamps from this run): **1019 tests, 0 failures, 0 errors, 1 skipped** (`bridge.LanInteropTest`, skipped as before). This matches the orchestrator's 1019 / 0 / 1.

Selected suites: PhoneSettingsTest 8, HandsetStateTest 5, SettingsActionsTest 8, SettingsWiringTest 10, ScreenshotPolicyTest 4, AttachedTest 3, SettingsCopyTest 12, LicencesTest 13, HeldStartTest 6, BridgeClientTest 39, ConfirmationGateTest 9, ShellScreenTest 17, BackupRulesTest 3, PhoneDesignTest 5, RecordingPlayerTest 9, UsageMeterTest 27, RecordingStoreTest 14. All 0 failures.

### 2. vendor/

`git diff --stat 61bca3b..HEAD -- vendor/` is empty, so the node tests and `tsc` were not required and were not run. `android/app/build.gradle.kts` is also unchanged in the range.

### Probes

No `scripts/*/tests/probe-*.sh` exists and no plan file names a probe. Not applicable.

## Rules check (61bca3b..HEAD)

| Rule | Result |
|------|--------|
| No Co-Authored-By or other trailer | 0 Co-Authored-By lines; `%(trailers:only)` empty for all 42 commits |
| Commit subject form | All 42 match `(feat\|fix\|test\|docs)(quick-261216-hhy): ` |
| "data" + "Sync" not added | 0 added lines in the diff, 0 removed, 0 in commit messages |
| No QUERY_ALL_PACKAGES | 0 outside `.planning/`; not in `AndroidManifest.xml`. The diff adds 3 mentions inside `.planning/` (CONTEXT.md and RESEARCH.md), each the rule statement "No QUERY_ALL_PACKAGES" as in CLAUDE.md, not a use of the permission |
| `indicator/OverlayBadge.kt` unchanged | `git diff --quiet` passes |
| `shell/ProductUi.kt` unchanged (amendment 19) | `git diff --quiet` passes |
| Vault tab files untouched (D-03) | No change to `shell/Vault*.kt`, `vault/*`, `PinBoxes.kt`, `AppIcons.kt`, `res/drawable`, `design/fsb/fonts`, `design/fsb/icons` |
| No emoji | 0 code points in U+1F000-1FAFF, U+2600-27BF, U+2B00-2BFF, U+FE0F or flags in added lines, and none in any changed file. Non-ASCII added: ×, ▽, ’, —, ·, ©, é, →, −, ≤, which are allowed |
| Debt markers | No TBD, FIXME, XXX, TODO or HACK added outside `.planning/` |
| Worktree | Clean before and after this verification |

## Data-flow trace

| Artifact | Data | Source | Real data | Status |
|----------|------|--------|-----------|--------|
| SettingsTab Connection rows | dial, device id | `TokenStore.readDial()/readDeviceId()` on IO, keyed on `bindingVersion` | yes | FLOWING |
| SettingsTab Binding expires | expiry, has-secret | ControlPanel `binding` from `readExpiresAt()` | yes | FLOWING |
| SettingsDraft | appearance, phone settings, Price as | `appearance()`, `phoneSettings()` prefs listeners, `savedPriceAs()` on IO | yes | FLOWING |
| Price as dialog | model list | `UsageMeter.install(context).pricing.models()` on IO | yes | FLOWING |
| Notifications switch and volume hint | notifications allowed | `NotificationManager` on IO, re-read on resume | yes | FLOWING |
| Licences dialog | texts | `assets/licenses/*` read on IO | yes | FLOWING |

## Anti-patterns and notes (no blockers)

| File | Note | Severity |
|------|------|----------|
| `shell/ConsentActivity.kt:157` | Amendment 16 asked for insertions only. Review fix B-WR-06 replaced the one `LaunchedEffect(rulesRequest)` line with a `PanelHold` call of the same behaviour; ShellScreenTest drives every case. The Vault tab has already landed, so the rebase concern behind "insertions only" is gone. | Info |
| `act/ActionExecutor.kt`, `act/HeldStart.kt`, `act/PlatformGestureSink.kt`, `safety/SafetySupervisor.kt` | Outside the plan's file list. They came from review fixes A-WR-02 and A-IN-07 (held-start cutoff, refusal of own-deadline tools in execute-action frames). Only constant visibility and a new cutoff changed; no gesture behaviour changed. | Info |
| `act/HeldStart.kt` | A design result of A-WR-02: an approved held scroll-to-edge is refused as `approval_expired` after 6.6 s, a click-and-hold after 13.85 s, and a tap after 23.28 s, so only one-gesture actions such as a tap can be approved anywhere in the 20 s window. This is deliberate and covered by device check 20. | Info |
| `assets/licenses/mlkit-third-party-licenses.txt` | Holds 8 literal U+FFFD characters from the upstream file. The bytes match the AAR's `third_party_licenses.txt` exactly, as answer 3 asks. The SUMMARY calls the file ASCII, which is not quite right. | Info |
| `shell/ControlPanel.kt:156-163` | The Save toast uses the activity context while the three actions use the application context. Harmless while the panel is on screen. | Info |

## Human verification required

All 30 checks in `android/DEVICE-GAP.md` under "On 2026-12-16, quick task 261216-hhy" (lines 349-421). None has been run: no phone, no emulator, no adb.

1. Five groups in order, version last inside Data and about; Save bar and Discard; Standard and Sharper chips fit one row at 360 dp and font scale 1.3.
2. Reconnect off: header and notification say Disconnected with a grey dot, nothing retries, Overview Reconnect works, switching on reconnects.
3. Unpair lands on the pairing page while bound, after a Rules request, and with FSB off; Accessibility, recordings, vault unchanged; `list_browsers` keeps the phone until `pair --phone --forget`; re-pair without restart; a live session's row is kept as partial.
4. 7-day retention and 128 MB limit sweep at once on Save; Rules says 7 days.
5. Delete all recordings during a live session keeps that session.
6. Clear app memory empties memory search; vault and recordings stay.
7. Volume down x3 off: no media session in `dumpsys media_session`; caption drops the volume sentence; Kill Switch and notification Kill still work; on again works without restart.
8. Approval 10 s: ordinary sheet closes at 10 s, refusal reaches the agent before 30 s; a card payment still ends `vault_timed_out` at about 40 s.
9. Screenshot detail: Sharper 1080 short edge; Standard landscape 1560 x 720; stills 720 wide; tokens follow.
10. Price as dialog order, saved choice shows with its id in monospace; new calls priced at it, earlier days unchanged.
11. Reset usage metrics: Overview zero, Price as stays.
12. Notifications on Android 13+: first ask with FSB on does not stop the agent and refuses requests while shown; later opens app notification settings.
13. Open-source licences: list, full-screen texts, ML Kit text scrolls to its end.
14. Accessibility settings opens.
15. Reconnect off during an agent session: the pill leaves.
16. Switch turned off before a queued retry: no reconnect.
17. Double tap on Reconnect does not flash; expired binding hides the button.
18. Unpair does not hitch; no `secret=` line remains; repeat with FSB off.
19. After Unpair then Kill, no `fsb-phone` thread remains.
20. Approval at 18 s of 20 s runs a tap; a 10 s hold approved after 14 s returns `approval_expired`.
21. Delete all toast counts rows, or recordings with no row.
22. Volume hint follows notification and Agent channel state; warning hue when only Kill Switch is left.
23. Price as with FSB off shows the stored model after a brief Loading and survives an unrelated Save.
24. Unpair confirm text per case, naming `pair --phone --forget android-<id>`; Unpair appears with the Connection rows.
25. Unpair routing in all three cases; a Rules notification while bound still opens Rules.
26. Action toasts still show after switching to Overview at once.
27. A tap in the notification permission dialog pauses the agent; Resume continues it.
28. Public Suffix List entry after OkHttp opens the MPL 2.0 text.
29. Accessibility and notification settings pages open; the guard only toasts where a page is missing.
30. Save does not hitch; "Settings saved" shows after storing; a failed Delete all says "Could not delete the recordings".

## Gaps

None. No must-have failed, no artifact is missing or a stub, every key link is wired, and no blocker anti-pattern was found. Status is `human_needed` only because the 30 phone checks above remain.

---

_Verified: 2026-12-16_
_Verifier: Claude (gsd-verifier)_
