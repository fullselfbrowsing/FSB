---
quick_id: 261216-hhy
mode: quick-full
phase: quick-261216-hhy
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
requirements: [D-01, D-02, D-03, D-04, D-05, D-06, D-07, D-08, D-09]
files_modified:
  # Task 1a: the stores
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/RecordingStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionRecording.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionJournal.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/PackageMemory.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt
  - android/app/src/main/res/xml/backup_rules.xml
  - android/app/src/main/res/xml/data_extraction_rules.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneSettingsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneDesignTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/RecordingStoreTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/SessionRecordingTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/SessionJournalTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/PackageMemoryTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/UsageMeterTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/BackupRulesTest.kt
  # Task 1b: the bridge, gate, screenshot, volume holder, service wiring and actions
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsActions.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotGrab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/Attached.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsActionsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWiringTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ScreenshotPolicyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/AttachedTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/ConfirmationGateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ShownWindowsTest.kt
  # Task 2: the Settings tab UI
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PlaybackCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RecordingPlayerTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OverviewCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt
  # Task 3: licences and docs
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencesDialog.kt
  - android/app/src/main/assets/licenses/apache-2.0.txt
  - android/app/src/main/assets/licenses/commons-lang-NOTICE.txt
  - android/app/src/main/assets/licenses/mit-kotpass.txt
  - android/app/src/main/assets/licenses/bouncycastle.txt
  - android/app/src/main/assets/licenses/go-re2j.txt
  - android/app/src/main/assets/licenses/ofl-1.1-poppins.txt
  - android/app/src/main/assets/licenses/mlkit-third-party-licenses.txt
  - design/fsb/PROVENANCE.md
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt
  - README.md
  - docs/phone-capabilities.md
  - android/DEVICE-GAP.md

must_haves:
  truths:
    - "The control panel's Settings tab shows five groups in this order: Appearance, Connection, Sessions and storage, Agent and safety, Data and about. The centred version line (a triangle glyph, then versionName, monospace, 0.4 em) stays the last line."
    - "Every choice (theme, pill position, highlights, ripples, Record sessions, Reconnect automatically, retention, storage limit, Volume down x3, approval timeout, screenshot detail, Price as) goes through the one draft and the unchanged Save bar (Unsaved changes, Discard, Save, toast 'Settings saved'). Unpair, Delete all recordings, Clear app memory and Reset usage metrics each ask once in a dialog that says what is deleted and what stays, run at once, and show their outcome in a toast."
    - "Connection shows the name the terminal lists the phone under (android- plus the first 8 lowercase letters and digits of the device id, or android-legacy), the transport (USB cable or Wi-Fi), the address in monospace, and Binding expires from TokenStore.readExpiresAt(). It never reads or shows the secret or the fingerprint."
    - "With Reconnect automatically off, a dropped socket is not retried. The header reads Disconnected, the notification reads 'Disconnected. Kill stops the agent and turns FSB off.', and Overview says 'Disconnected. Reconnect automatically is off.' with a Reconnect button that dials the stored binding once. The first connect when the service starts still happens. Turning the switch back on while disconnected reconnects."
    - "Unpair strips only the stored secret, deletes a pending pair, closes the socket through a new non-terminal BridgeClient.unbind(), ends the open session as partial, and marks the phone unbound. The app then lands on the pairing page in every case, including after Rules was opened from a request and with FSB off in Accessibility, through HandsetState.unpairs. FSB stays on in Accessibility. The vault, the recordings, app memory and usage are never deleted; closeSession() still writes the open session's journal row as partial. The same client pairs again with a new code."
    - "Retention (7, 30 or 90 days, default 30) and the storage limit (128, 256 or 512 MB, default 256) are read by RecordingStore at every sweep, and a change sweeps at once. The Rules tab's Session playback line names the chosen number of days."
    - "Delete all recordings removes every saved session row and recording, never the session being recorded. Clear app memory deletes only package-memory.tsv and its temp file. Reset usage metrics removes only the usage buckets and keeps Price as."
    - "With Volume down x3 off, the service holds no MediaSession. The Kill Switch button and the notification's Kill action still stop the agent, and the Kill Switch caption drops its volume sentence."
    - "Approval prompts offer 10, 15 or 20 s (default 20). The value is captured when a prompt opens and is never longer than ConfirmationGate.TIMEOUT_MS = 20_000. With a 5.5 s margin that stays under the server's 30 s wait in vendor/fsb/mcp/src/tools/manual.ts. use_payment_method and invoke_capability prompts keep a fixed OWN_DEADLINE_MS = 40_000. Their controllers' own 40 s and 35 s timers close them first, so an unanswered card approval still ends as vault_timed_out."
    - "Screenshot detail Standard (720 px) or Sharper (1080 px) sets the agent capture's short edge and never upscales. Recording stills keep today's width-720 rule. The Overview meter's token count stays true because it reads the JPEG's own bounds."
    - "Price as defaults to each agent's default model and applies to calls from now on. The Notifications switch asks once if never asked, under the NotificationAsk exemption, and otherwise opens the app's notification settings."
    - "Open-source licences lists every shipped component, matching the implementation lines of android/app/build.gradle.kts, plus kotpass's three bundled libraries and Poppins. The Font Awesome vault glyph is listed only when res/drawable/ic_vault.xml exists. Where each text came from is recorded in a 'Licence texts in the app' section of design/fsb/PROVENANCE.md. The phone-settings prefs file is excluded from cloud backup and device transfer."
  artifacts:
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt"
      provides: "PhoneSettings data class, prefs phone-settings, choices, sanitising read, save, phoneSettings() composable"
      contains: "internal data class PhoneSettings"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt"
      provides: "waiting, unpaired(), and the one-shot unpairs counter"
      contains: "val unpairs = MutableStateFlow(0L)"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsActions.kt"
      provides: "unpair, deleteAllRecordings, clearAppMemory, resetUsage, through the service when it runs and on the files when it does not"
      contains: "internal object SettingsActions"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt"
      provides: "autoReconnect, onReconnectSkipped, reconnectNow(), unbind()"
      contains: "fun unbind()"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt"
      provides: "TIMEOUT_MS 20_000, OWN_DEADLINE_MS 40_000 for card and capability prompts, timeoutMs supplier captured at open, remainingMs()"
      contains: "OWN_DEADLINE_MS = 40_000L"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt"
      provides: "agentSize (short edge, no upscale) and stillSize (width 720)"
      contains: "fun agentSize("
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/indicator/Attached.kt"
      provides: "Attached<T> holder that creates and releases the volume chord's MediaSession on a switch"
      contains: "internal class Attached"
    - path: "android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWiringTest.kt"
      provides: "service source pins for Task 1b and the gate margins against manual.ts and the controllers' timers"
      contains: "tools/manual.ts"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt"
      provides: "SettingsDraft, savedSettings(), SettingsTab with the five groups, ConnectionRow, confirm dialogs, Price as dialog"
      contains: "internal fun SettingsTab("
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt"
      provides: "every Settings label, hint, confirm and toast; terminalName, transport, address, bindingExpires"
      contains: "internal object SettingsCopy"
    - path: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt"
      provides: "Licence list for the dialog and LicencesTest"
      contains: "fun all(hasVaultGlyph: Boolean)"
    - path: "android/app/src/main/assets/licenses/mlkit-third-party-licenses.txt"
      provides: "ML Kit's own third-party notices, byte copy from the 17.3.0 AAR"
    - path: "design/fsb/PROVENANCE.md"
      provides: "a 'Licence texts in the app' section: each asset's source, version or tag, sha256"
      contains: "## Licence texts in the app"
  key_links:
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt"
      to: "SettingsTab"
      via: "the Settings branch under the unchanged else -> { line"
      pattern: "SettingsTab\\(draft, binding, now\\)"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "BridgeClient.autoReconnect"
      via: "the bridge lazy reads PhoneSettings at each drop"
      pattern: "autoReconnect = \\{ PhoneSettings\\.read\\(this\\)\\.reconnect \\}"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "RecordingStore"
      via: "supplier arguments read at each sweep"
      pattern: "maxAgeMs = \\{ PhoneSettings\\.read\\(this\\)\\.retentionMs \\}"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "ConfirmationGate.timeoutMs"
      via: "supplier set beside onResolved"
      pattern: "gate\\.timeoutMs = \\{ PhoneSettings\\.read\\("
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "phone-settings listener"
      via: "registered after the volume holder applies, unregistered in onDestroy"
      pattern: "\\.(un)?registerOnSharedPreferenceChangeListener\\(settingsListener\\)"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
      to: "ScreenshotGrab.grab"
      via: "shortEdge argument from PhoneSettings"
      pattern: "ScreenshotGrab\\.grab\\(this, if \\(overlays\\) null else quiet, ::captureMask, PhoneSettings\\.read\\(this\\)\\.screenshotPx\\)"
    - from: "android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt"
      to: "the pairing page"
      via: "LaunchedEffect(bound) clears a pre-pairing panel request; the unpairs counter clears it after every Unpair"
      pattern: "HandsetState\\.unpairs\\.collectAsState\\(\\)"
    - from: "android/app/src/main/res/xml/data_extraction_rules.xml"
      to: "PhoneSettings.PREFS"
      via: "exclude in cloud-backup and device-transfer"
      pattern: "phone-settings\\.xml"
    - from: "android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt"
      to: "android/app/build.gradle.kts"
      via: "every ^\\s*implementation( coordinate has a Licence entry at the same version"
      pattern: "build\\.gradle\\.kts"
---

# Quick task 261216-hhy: expand the control panel's Settings tab into five groups

Executed one task per executor run, in the order 1a, 1b, 2, 3 (amendment 15).

<objective>
Unit 5 of the plan the owner approved on 2026-12-16. The owner asked "exapnd settings.. (they are so few.. list out everything we can have there?" and picked every proposed group (CONTEXT D-01).

- The Settings tab grows from five controls to five groups: Appearance, Connection, Sessions and storage, Agent and safety, Data and about.
- New choices are kept in a new `phone-settings` prefs file beside the unchanged `phone-appearance` one, and go through the existing draft and Save bar.
- Four actions (Unpair, Delete all recordings, Clear app memory, Reset usage metrics) confirm once and run at once.
- Research found three existing bugs:
  - the approval gate outlived the server's wait. Fixed: ordinary prompts go from 60 s to at most 20 s, and card-payment and capability prompts keep a fixed 40 s that their own timers beat;
  - landscape agent screenshots were 720 px wide. Fixed by the short-edge rule;
  - the reconnect backoff never grows. Recorded only.

Purpose: the owner can see and set on the phone everything the phone decides for the agent, and can cut a pairing or clear stored data without the terminal.

Output:
- new files: `shell/PhoneSettings.kt`, `shell/SettingsActions.kt`, `shell/SettingsTab.kt`, `shell/SettingsCopy.kt`, `shell/OpenSourceLicences.kt`, `shell/LicencesDialog.kt`, `indicator/Attached.kt`;
- plumbing in the bridge, gate, recorder, memory, meter, screenshot path and service;
- licence assets, with their source recorded in `design/fsb/PROVENANCE.md`;
- tests beside each change;
- the README, `docs/phone-capabilities.md` and the device-gap log.
</objective>

<hard_rules>
Restate these to yourself before each task. They come from CONTEXT.md (D-03, D-08 and amendments 15 to 19), CLAUDE.md and the orchestrator.

- Work only in `/private/tmp/fsb-261216-hhy`, on branch `quick-261216-hhy`. Do not merge, push or rebase. The orchestrator lands the branch.
- `70da43f` below is a literal placeholder. It names the commit that holds this plan, which is HEAD before Task 1a's first commit, and the orchestrator substitutes it. If a verify line still shows the literal text, use `git log --format=%H -1 -- .planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-PLAN.md`.
- Unit 4 (quick task 261216-cvu, the Vault tab) is being built in parallel in `/private/tmp/fsb-261216-cvu`, now at `6424c86`. You may read that tree; never write to it. To keep the later rebase small (D-03):
  - the new Settings UI goes in `shell/SettingsTab.kt`;
  - in `shell/ControlPanel.kt`, keep these exactly as they are:
    - the `else -> {` line (:146) and its closing `}` (:167). Unit 4 inserts `"Vault" -> VaultTab()` directly above :146, so :146 must stay unchanged;
    - the Save bar (:170-174);
    - the `ControlPanel(` signature (:88) and the line after it (:89);
    - the Overview call (:142-143) and the Overview signature (:191-193);
    - the navigation lists (:175-180);
    - the `OverviewCopy.SAVED_LOGINS` line (:227);
    - the import block;
    - `loadIcons`, `APP_ROWS` and `AppIcon` (:526-575);
  - do not touch `shell/Vault*.kt`, `vault/*`, `shell/PinBoxes.kt`, `shell/AppIcons.kt`, `shell/ProductUi.kt`, `res/drawable/*`, `design/fsb/icons/*`, `ScreenCaptureTest.kt` or `RulesLoadTest.kt`;
  - every changed hunk must keep at least one unchanged line between it and Unit 4's hunks. Unit 4 changes:
    - `PhoneAccessibilityService.kt` at :89, :600 and :1182;
    - `ConsentActivity.kt` at :34, :143, :164 and :259-268;
    - `ShellScreenTest.kt` at :92, and inserts after :127;
    - `BackupRulesTest.kt`, after :8 and after :22;
    - both backup XMLs, after the `fsb-phone-vault.xml` lines and after comment line :9;
    - `README.md` at :268-269, and before Guides;
    - it appends to the end of `android/DEVICE-GAP.md` and of `design/fsb/PROVENANCE.md` (a `## Vault icon` section). The DEVICE-GAP and PROVENANCE appends are expected keep-both conflicts (amendment 18).
- Do not touch `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt`, `vendor/fsb/mcp` or `android/app/build.gradle.kts`. No server file changes, so no `node --test` run is due. The gate `git diff --quiet 70da43f -- vendor/fsb/mcp` proves it.
- Tests are written beside the code, with no TDD gate (CLAUDE.md). No task carries a TDD attribute. Code and its tests land in the same commit, and no commit holds a failing test. Each task commits its own steps and leaves nothing uncommitted but the SUMMARY.
- No Co-Authored-By trailer, or any other trailer, on any commit, ever. This overrides any harness default.
- Never write the foreground-service-type word that `android/check-forbidden.mjs` scans for, built there as `'data' + 'Sync'`. That covers code, identifiers, comments, docs, assets and commit messages. In any grep, build it from two halves, as `"data""Sync"`.
- Never name the all-packages query permission (`"QUERY_""ALL_""PACKAGES"`). `MediaSession` is allowed. `MediaProjection` is one of the 12 needles.
- No emoji anywhere: code, copy, comments, docs, assets or commits. The `×` sign, the `▽` glyph and typographic quotes are not emoji.
- Raw secrets never leave the token store. Settings reads `readSecret()` only to learn whether one exists, as the Overview does, and never reads `readFingerprint()`.
- Do not install on, or run anything on, a phone. No `adb`, no emulator. Device checks are written to `android/DEVICE-GAP.md` as not run.
- Commit subjects are `feat|fix|test|docs(quick-261216-hhy): <one plain sentence, first word lowercase>`. Never `git add -A` or `git add .`; stage explicit paths only. Do not commit anything under `.planning/`.
- Building needs JDK 17. Prefix every Gradle run with `export JAVA_HOME=$(/usr/libexec/java_home -v 17) && export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"`. The worktree has no `local.properties`; do not create one.
- Source-pin tests read repo files that are not Gradle task inputs, so Gradle can report the test task as up to date (D-08). Any run you rely on uses `--rerun-tasks`. For quick iteration `./gradlew :app:testDebugUnitTest --tests '<class>'` is fine; the verify line is the full run.
- Never import `com.fullselfbrowsing.phone.record.*` with a wildcard. The `record` package has a class named `Box` that shadows Compose's `Box`. Import record classes by name.
- SUMMARY: `.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md`. Task 1a creates it with a title, `## For the owner` and `## Task 1a`. Each later task adds its bullets under `## For the owner` and appends its own `## Task N` section. A task section holds:
  - its commits and files;
  - its test counts: suites, tests and failures, from `android/app/build/test-results/testDebugUnitTest`;
  - any deviations;
  - its public names as committed.

  Never stage or commit the SUMMARY.
- Line numbers in this plan are at `70da43f`; the source is unchanged from `7616e81`. Where an earlier task of this plan moved a line, find it by the symbol named here. If a committed name differs from this plan, the committed name wins and the meaning stays.
- No checkpoint and no human gate. Every task is `auto`.
</hard_rules>

<context>
@.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-CONTEXT.md
@.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-RESEARCH.md
@CLAUDE.md

Executed one task per executor run, each in a fresh context, in the order 1a, 1b, 2, 3. An executor reads `<hard_rules>`, this `<context>` and its own task only. It then reads the files and RESEARCH.md line ranges its task names under `<read_first>`. No task relies on another task's prose. Where a task uses code an earlier task committed, the task restates that interface with signatures under `<interfaces>`, and the executor confirms it with grep before use.

Path shorthands used below:
- `P` = `android/app/src/main/java/com/fullselfbrowsing/phone`
- `T` = `android/app/src/test/java/com/fullselfbrowsing/phone`
- `S` = `.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md`

Helpers already in the tree that the tasks reuse:
- `MemoryPrefs` is an in-memory `SharedPreferences` for tests. It lives in `$T/safety/AppAccessTest.kt:498`, package `com.fullselfbrowsing.phone.safety`. `$T/shell/ShellScreenTest.kt:145-165` shows how to pass it in through `object : ContextWrapper(null) { override fun getSharedPreferences(...) }`. A `ContextWrapper(null)` has no base, so code under test must not call `applicationContext` on it.
- UI helpers in `$P/shell/ProductUi.kt` (read only): `Header(status)`, `Hero`, `Panel(border, content)`, `Facts(vararg Pair<String, String>)`, `Primary(label, enabled, onClick)`, `Secondary(label, modifier, onClick)`, `dangerHue()`, `warningHue()`, `mono`, `colors` and `shape`.
- Other helpers: `Choice(options, selected, enabled, select)` is `internal` in `ControlPanel.kt:639`. `PillPositionPicker(selected, select)` is `internal` in `shell/PillPositionPicker.kt:44`.
- The server's wait for a held phone action is at `vendor/fsb/mcp/src/tools/manual.ts:185`: `const timeout = LONG_TIMEOUT_TOOLS.has(toolName) ? 150_000 : 30_000;`. The phone path does not override it (RESEARCH.md:314-397). Card fills wait 42 s on the server and capabilities 40 s (RESEARCH.md:340). Their phone controllers time out first: `VaultController.FILL_TIMEOUT_MS = 40_000` counts from before the prompt opens, and `CapabilityController.APPROVAL_MS = 35_000`. Both constants are private, so tests pin them by reading the source.
- How the server names a phone (`vendor/fsb/mcp/src/browser-routing.ts:49-53, 84-102`):
  - `android-` plus the first 8 characters of the compact device id, where compact means lowercased with everything but `[a-z0-9]` removed;
  - `android-legacy` when the id is longer than 128 characters or its compact form is shorter than 8;
  - on a collision the server lengthens the key, so the copy says "or a longer form of it".
</context>

<tasks>

<task type="auto">
  <name>Task 1a: The stores: PhoneSettings, HandsetState's waiting state and unpair counter, the recording and memory clears, the usage reset and Price as save, and the backup exclusion</name>
  <files>
    $P/shell/PhoneSettings.kt (new)
    $P/shell/HandsetState.kt
    $P/record/RecordingStore.kt
    $P/record/SessionRecording.kt
    $P/record/SessionJournal.kt
    $P/record/PackageMemory.kt
    $P/record/UsageMeter.kt
    android/app/src/main/res/xml/backup_rules.xml
    android/app/src/main/res/xml/data_extraction_rules.xml
    $T/shell/PhoneSettingsTest.kt (new)
    $T/shell/HandsetStateTest.kt (new)
    $T/shell/PhoneDesignTest.kt
    $T/record/RecordingStoreTest.kt
    $T/record/SessionRecordingTest.kt
    $T/record/SessionJournalTest.kt
    $T/record/PackageMemoryTest.kt
    $T/record/UsageMeterTest.kt
    $T/BackupRulesTest.kt
  </files>
  <read_first>
    - RESEARCH.md:272-313 (Sessions and storage), :314-397 (Agent and safety, for the approval choices only), :466-472 (pre-existing findings), :532-575 (patterns 1-3 and anti-patterns), :610-638 (the original Task 1 split), :690-704 (pitfalls 3, 5, 6), :720-762 (the PhoneSettings shape).
    - CONTEXT.md: D-01, D-02, D-05, D-06, and answers 1, 2, 13 and amendments 15, 16.
    - $P/shell/PhoneAppearance.kt:1-55 (the store and composable pattern to mirror).
    - $P/shell/HandsetState.kt:1-51.
    - $P/record/RecordingStore.kt:18-30, :60-92, :138-155. $P/record/SessionRecording.kt:40-60, :165-200. $P/record/SessionJournal.kt:28-50, :83-93, :159-186. $P/record/PackageMemory.kt:12-47, :105-130. $P/record/UsageMeter.kt:233-300, :350-440.
    - res/xml/backup_rules.xml (12 lines), res/xml/data_extraction_rules.xml (36 lines).
    - Tests: $T/BackupRulesTest.kt:1-53, $T/shell/PhoneDesignTest.kt:1-51, $T/shell/ShellScreenTest.kt:145-165, $T/safety/AppAccessTest.kt:490-530, $T/record/RecordingStoreTest.kt:1-60, $T/record/SessionRecordingTest.kt:1-66 and :250-265, and the first 60 lines of $T/record/SessionJournalTest.kt, $T/record/PackageMemoryTest.kt and $T/record/UsageMeterTest.kt.
  </read_first>
  <interfaces>
No earlier task. This task creates the names that Tasks 1b, 2 and 3 use. Write them exactly so.

```kotlin
// shell/PhoneSettings.kt
internal data class PhoneSettings(
    val reconnect: Boolean = true,
    val retentionDays: Int = 30,
    val storageMb: Int = 256,
    val volumeKill: Boolean = true,
    val approvalSeconds: Int = 20,
    val screenshotPx: Int = 720,
) {
    val retentionMs: Long      // retentionDays days in ms; 30 -> RecordingStore.MAX_AGE_MS
    val storageBytes: Long     // storageMb MiB; 256 -> RecordingStore.MAX_TOTAL_BYTES
    val approvalMs: Long       // approvalSeconds * 1000
    fun save(context: Context)
    companion object {
        const val PREFS = "phone-settings"
        const val RECONNECT = "reconnect"; const val RETENTION_DAYS = "retentionDays"; const val STORAGE_MB = "storageMb"
        const val VOLUME_KILL = "volumeKill"; const val APPROVAL_SECONDS = "approvalSeconds"; const val SCREENSHOT_PX = "screenshotPx"
        val RETENTION_CHOICES = listOf(7, 30, 90)
        val STORAGE_CHOICES = listOf(128, 256, 512)
        val APPROVAL_CHOICES = listOf(10, 15, 20)
        val SCREENSHOT_CHOICES = listOf(720, 1080)
        fun prefs(context: Context): SharedPreferences
        fun read(context: Context): PhoneSettings   // a stored value outside its choices reads as the default
    }
}
@Composable internal fun phoneSettings(): PhoneSettings

// shell/HandsetState.kt (added)
val waiting = MutableStateFlow(false)   // a drop with Reconnect automatically off: no retry is scheduled
val unpairs = MutableStateFlow(0L)      // moves on by one at each Unpair; ConsentActivity consumes it
fun unpaired()                          // no Context, no prefs write

// record (changed and added)
RecordingStore(root, now, maxRecordingBytes: Long, maxTotalBytes: () -> Long = { MAX_TOTAL_BYTES }, maxRecordings: Int, maxAgeMs: () -> Long = { MAX_AGE_MS })
@Synchronized fun RecordingStore.deleteAll(protect: Set<String>): Int
fun SessionRecording.deleteAll(): Int
@Synchronized fun SessionJournal.deleteAll(): Int ; SessionJournal.FILE = "phone-sessions.json"
@Synchronized fun PackageMemory.clear() ; PackageMemory.FILE = "package-memory.tsv"
@Synchronized fun UsageMeter.reset()
UsageMeter.Companion: @Synchronized fun savePriceAs(context: Context, model: String?)
```
  </interfaces>
  <tests>
    - PhoneSettingsTest (new, `$T/shell`):
      - The defaults equal `PhoneSettings(true, 30, 256, true, 20, 720)`.
      - 30 days equals `RecordingStore.MAX_AGE_MS`, and 256 MB equals `RecordingStore.MAX_TOTAL_BYTES`.
      - `save` then `read` round-trips over `MemoryPrefs`.
      - Sanitising: stored values of 600 seconds, 45 days, 1000 MB and 999 px all read back as the defaults.
      - Each choice list's default is one of its choices.
      - The server margin. Read `vendor/fsb/mcp/src/tools/manual.ts` through `fsb.repo.root`. With a regex, extract the default after `? 150_000 : ` and strip the underscores. Assert that it is 30000. Then assert that every `APPROVAL_CHOICES` value × 1000 + 5_500 ms is at most that wait. The 5_500 ms is 1 s to open, 1.5 s of foreground wait, and `SettledWait.MAX_MS` (RESEARCH.md:350).
    - HandsetStateTest (new, `$T/shell`):
      - `waiting` starts false.
      - `unpaired()` sets `bound`, `reconnecting`, `unreachable`, `pairFailed` and `waiting` to false. It moves `bindingVersion` and `unpairs` on by exactly one each, and leaves `stopped` and `agent` alone.
      - `paired(...)` and `stop(...)`, through a `MemoryPrefs` context, set `waiting` to false.
      - An `@After` puts every flow back to its starting value.
    - PhoneDesignTest: add `assertEquals(PhoneSettings(true, 30, 256, true, 20, 720), PhoneSettings())` beside the appearance pin at :26-29.
    - RecordingStoreTest:
      - Update the `store()` helper at :14-15 to pass `{ total }` and `{ age }`.
      - Add a test that the limits are read at each sweep: shorten `age` between two sweeps, and the old recording goes.
      - Add a test that `deleteAll(protect)` returns the count, removes every session directory that is not protected, and leaves the protected one and any non-session entry.
    - SessionRecordingTest: `deleteAll()` keeps the take that is still being recorded (an id in `unsaved`) and removes the saved ones. Follow the sweep test at :255-263.
    - SessionJournalTest: `deleteAll()` returns the row count and persists an empty list. An open session (`session()`, then `record(...)`) survives, and its later `finish(...)` writes one row.
    - PackageMemoryTest: `clear()` empties `search(null, ...)` and deletes the file and its `.new`. A `finish` after `clear()` writes nothing observed before the clear.
    - UsageMeterTest:
      - `reset()` zeroes every range's totals, removes every `d/` key from the store, keeps `PRICE_AS`, and moves `version` on.
      - `savePriceAs` sets the installed meter's `priceAs()` (D-06: Price as reaching UsageMeter).
      - With no meter installed (`use(null)`), `savePriceAs` writes and clears `PRICE_AS` in the `phone-usage` prefs through a `MemoryPrefs` context.
      - An unchanged value writes nothing.
    - BackupRulesTest: add one entry after `AuditLog.TEMP` (:26): `"sharedpref" to com.fullselfbrowsing.phone.shell.PhoneSettings.PREFS + ".xml"`. It is fully qualified, so no import line changes.
  </tests>
  <action>
Implements D-01's stored choices, D-02 (the store and backup), D-05 (the clears never reach another store), D-06 (tests) and amendment 16's counter, with binding answers 1 (choices), 2 and 13. Commit these steps with their tests as `feat(quick-261216-hhy): ...`, in one or two commits. Run the targeted tests before committing, and the full verify line at the end.

1. Create `shell/PhoneSettings.kt` exactly as in `<interfaces>`, mirroring `PhoneAppearance.kt`.
   - `save` writes all six keys with one `edit()...apply()`.
   - `read` maps a stored value outside its choice list to the default, and a missing key reads as its default (RESEARCH pattern 3).
   - `prefs` is `context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)`, with no `applicationContext`.
   - `phoneSettings()` copies `appearance()`: a remembered value, plus a listener registered in a `DisposableEffect` that re-reads on any key.
   - The kdoc says these settings are plain choices kept beside `phone-appearance`, and are excluded from backup (answer 13).
2. In `shell/HandsetState.kt`:
   - Add `val waiting = MutableStateFlow(false)`, with the kdoc "the binding dropped while Reconnect automatically is off; no retry is scheduled".
   - Add `val unpairs = MutableStateFlow(0L)`, with the kdoc "moves on by one at every Unpair, so the shell leaves the control panel for the pairing page even when bound was already false or a Rules request opened the panel (amendment 16)".
   - Add `fun unpaired()`. It sets `bound`, `reconnecting`, `unreachable`, `pairFailed` and `waiting` to false, then moves `bindingVersion` and `unpairs` on by one each. It writes no prefs, never touches `stopped`, and never calls `.clear()`; NotificationAskTest pins that HandsetState never clears.
   - `paired()` and `stop()` also set `waiting` to false.
3. Record stores:
   - `RecordingStore`:
     - `maxTotalBytes` and `maxAgeMs` become `() -> Long` suppliers, defaulting to `{ MAX_TOTAL_BYTES }` and `{ MAX_AGE_MS }`. `sweep` reads each one once at its start.
     - Add `@Synchronized fun deleteAll(protect: Set<String>): Int`. It recursively deletes every directory under `root` whose name matches `SESSION_ID` and is not in `protect`, and returns how many it deleted.
   - `SessionRecording`: add `fun deleteAll(): Int = synchronized(this) { store.deleteAll(unsaved.toSet()) }`. It takes the same lock `sweepNow` holds (Pitfall 3, D-05), and never deletes the take in progress.
   - `SessionJournal`: add `const val FILE = "phone-sessions.json"` to the companion. Add `@Synchronized fun deleteAll(): Int`:
     - it returns 0 when there are no rows;
     - otherwise it persists an empty list and, only if that succeeded, empties `records` and returns the old count;
     - it leaves `active`, `openId` and `openedAt` alone, so the session being recorded goes on (answer 2).
   - `PackageMemory`: add `const val FILE = "package-memory.tsv"` to the companion. Add `@Synchronized fun clear()`, which sets `entries` to empty, clears `visited`, and deletes `file` and its `${file.name}.new` sibling.
4. `UsageMeter`:
   - Add `@Synchronized fun reset()`. It clears `buckets`, removes from the store every key that matches `KEY` (which leaves `PRICE_AS`), and moves `changes` on. It leaves `priceAsModel`, `lastModel` and `pending` alone.
   - Add `@Synchronized fun savePriceAs(context: Context, model: String?)` to the companion. Trim the model, treating blank as null.
     - If `current` is set, call `setPriceAs` only when the value differs from `priceAs()`.
     - Otherwise read `context.getSharedPreferences(PREFS, MODE_PRIVATE)` directly (no `applicationContext`), and write or remove `PRICE_AS` only when it differs.
5. Backup (D-02, answer 13):
   - In both XML files, append `<exclude domain="sharedpref" path="phone-settings.xml" />` as the last line of each section, after the `phone-audit.json.new` line. That is both the `cloud-backup` and `device-transfer` sections of `data_extraction_rules.xml`, and the single list in `backup_rules.xml`.
   - Add one comment bullet to `data_extraction_rules.xml`, after the phone-audit bullet (:12): "phone-settings.xml: this phone's own choices, which another phone should not inherit".
   - Add the BackupRulesTest entry as in `<tests>`.
6. Create the SUMMARY with:
   - a title line;
   - `## For the owner`, with two bullets:
     - the backup premise. Among the prefs files, only the vault prefs were excluded. `phone-settings` is now excluded too, and the rule is not widened to the others;
     - 512 MB cannot bind while at most 30 recordings of up to 16 MiB are kept, and 90 days is still capped at 30 sessions. The Settings hint says so;
   - `## Task 1a`.

   Do not stage it.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-hhy && export JAVA_HOME=$(/usr/libexec/java_home -v 17) && export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" && P=android/app/src/main/java/com/fullselfbrowsing/phone && T=android/app/src/test/java/com/fullselfbrowsing/phone && S=.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md && R=android/app/build/test-results/testDebugUnitTest && (cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks) && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && for c in shell.PhoneSettingsTest shell.HandsetStateTest; do test -f "$R/TEST-com.fullselfbrowsing.phone.$c.xml" || exit 1; done && grep -q 'internal data class PhoneSettings' $P/shell/PhoneSettings.kt && grep -q 'tools/manual.ts' $T/shell/PhoneSettingsTest.kt && grep -qF 'val unpairs = MutableStateFlow(0L)' $P/shell/HandsetState.kt && grep -qF 'val waiting = MutableStateFlow(false)' $P/shell/HandsetState.kt && grep -q 'fun deleteAll(' $P/record/RecordingStore.kt && grep -q 'fun deleteAll(' $P/record/SessionRecording.kt && grep -q 'fun deleteAll(' $P/record/SessionJournal.kt && grep -q 'fun clear()' $P/record/PackageMemory.kt && grep -q 'fun reset()' $P/record/UsageMeter.kt && grep -q 'fun savePriceAs(' $P/record/UsageMeter.kt && grep -q 'deleteAll' $T/record/RecordingStoreTest.kt && grep -q 'deleteAll' $T/record/SessionRecordingTest.kt && grep -q 'deleteAll' $T/record/SessionJournalTest.kt && grep -q 'path="phone-settings.xml"' android/app/src/main/res/xml/backup_rules.xml && test "$(grep -c 'path="phone-settings.xml"' android/app/src/main/res/xml/data_extraction_rules.xml)" = 2 && grep -q 'PhoneSettings.PREFS' $T/BackupRulesTest.kt && git log 70da43f..HEAD --format=%s | grep -q '^feat(quick-261216-hhy): ' && test "$(git diff 70da43f -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 70da43f -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 70da43f -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 70da43f..HEAD --format=%B | grep -qi 'co-authored-by' && test -z "$(git log 70da43f..HEAD --format='%(trailers:only)' | tr -d '[:space:]')" && test -z "$(git log 70da43f..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-hhy\): ')" && git diff --quiet 70da43f -- $P/indicator/OverlayBadge.kt vendor/fsb/mcp android/app/build.gradle.kts && test -z "$(git diff --name-only 70da43f..HEAD -- . ':!.planning' | grep -vE "^($P/(shell/(PhoneSettings|HandsetState)|record/(RecordingStore|SessionRecording|SessionJournal|PackageMemory|UsageMeter))\.kt|android/app/src/main/res/xml/(backup_rules|data_extraction_rules)\.xml|$T/(shell/(PhoneSettingsTest|HandsetStateTest|PhoneDesignTest)|record/(RecordingStoreTest|SessionRecordingTest|SessionJournalTest|PackageMemoryTest|UsageMeterTest)|BackupRulesTest)\.kt)$")" && test -f $S && grep -q '^## For the owner' $S && grep -q '^## Task 1a' $S && ! git ls-files --error-unmatch $S >/dev/null 2>&1 && test -z "$(git log 70da43f..HEAD --format=%H -- $S)" && test -z "$(git status --porcelain --untracked-files=all | grep -v '261216-hhy-SUMMARY.md$')"</automated>
  </verify>
  <done>
The following exist and are tested:
- `PhoneSettings`, with its choices and sanitising read;
- HandsetState's `waiting`, `unpaired()` and `unpairs`;
- the record stores' `deleteAll` and `clear`, which never delete the live take;
- the meter's `reset` and `savePriceAs`;
- the backup exclusion.

The full test run, the assemble and `tsc` are green. Only Task 1a's paths are committed, with no trailers. The SUMMARY has `## For the owner` and `## Task 1a` and is untracked.
  </done>
</task>

<task type="auto">
  <name>Task 1b: The plumbing: reconnect switch, reconnectNow and unbind, the per-prompt approval gate with card and capability deadlines, the short-edge screenshot, the volume-chord holder, the service wiring, and SettingsActions</name>
  <files>
    $P/shell/SettingsActions.kt (new)
    $P/shell/ConfirmationActivity.kt
    $P/bridge/BridgeClient.kt
    $P/safety/ConfirmationGate.kt
    $P/act/ScreenshotPolicy.kt
    $P/act/ScreenshotGrab.kt
    $P/indicator/Attached.kt (new)
    $P/PhoneAccessibilityService.kt
    $T/shell/SettingsActionsTest.kt (new)
    $T/shell/SettingsWiringTest.kt (new)
    $T/act/ScreenshotPolicyTest.kt (new)
    $T/indicator/AttachedTest.kt (new)
    $T/bridge/BridgeClientTest.kt
    $T/safety/ConfirmationGateTest.kt
    $T/project/ShownWindowsTest.kt
  </files>
  <read_first>
    - RESEARCH.md:195-271 (Connection), :314-397 (Agent and safety), :466-472 (pre-existing findings), :547-575 (pattern 2 and anti-patterns), :610-638 (the original Task 1 split), :679-697 and :713-716 (pitfalls 1, 2, 4, 9), :763-791 (the reconnect skip and short-edge shapes).
    - CONTEXT.md: D-01 groups 2 and 4, D-05, D-06, answers 1, 6, 10, 11 and 12, and amendments 15, 16 and 17.
    - $P/bridge/BridgeClient.kt:40-110 (hooks, fields, backoff), :207-290 (sendResult, openPair, openAuth, connect), :365-417 (scheduleReconnect, endSession, shutDown).
    - $P/safety/ConfirmationGate.kt:1-140. $P/shell/ConfirmationActivity.kt:50-60.
    - $P/vault/VaultController.kt:80-115 and :360-365, and $P/capability/CapabilityController.kt:120-150 and :290-296. Read only, to see that their own timers fire before the gate deadline.
    - $P/act/ScreenshotPolicy.kt (whole) and $P/act/ScreenshotGrab.kt:28-166.
    - $P/indicator/VolumeChord.kt (whole), $P/indicator/KillSwitch.kt:15-35 and $P/bridge/PendingPair.kt:10-40.
    - $P/PhoneAccessibilityService.kt:
      - :1-100 (imports);
      - :105-150 (stores);
      - :200-290 (fields and bridge hooks);
      - :338-412 (start of onServiceConnected, the sweep, captureSink, and the gate's onResolved at :408);
      - :466-500 (the volume chord and the first connect);
      - :640-670 (onDestroy);
      - :840-882 (closeSession, deleteSession);
      - :1140-1216 (refreshNotification, stopAgent, companion).
    - Tests:
      - $T/bridge/BridgeClientTest.kt:100-110, :250-280, :486-511 and :670-690;
      - $T/safety/ConfirmationGateTest.kt (whole) and $T/project/ShownWindowsTest.kt:95-102;
      - $T/shell/ScreenCaptureTest.kt:55-70, read only: it requires exactly two `deviceUiVisible()` calls in the captureSink block;
      - $T/shell/ShellScreenTest.kt:145-165, for the ContextWrapper pattern.
  </read_first>
  <interfaces>
From Task 1a, committed. Confirm each with `grep -n` before use.

```kotlin
// shell/PhoneSettings.kt
internal data class PhoneSettings(reconnect: Boolean = true, retentionDays: Int = 30, storageMb: Int = 256,
    volumeKill: Boolean = true, approvalSeconds: Int = 20, screenshotPx: Int = 720) {
    val retentionMs: Long; val storageBytes: Long; val approvalMs: Long
    companion object { const val PREFS = "phone-settings"; const val RECONNECT; const val RETENTION_DAYS; const val STORAGE_MB
        const val VOLUME_KILL; const val APPROVAL_SECONDS; const val SCREENSHOT_PX
        fun prefs(context: Context): SharedPreferences; fun read(context: Context): PhoneSettings }
}
// shell/HandsetState.kt
val waiting: MutableStateFlow<Boolean>; val unpairs: MutableStateFlow<Long>; fun unpaired()
// record
RecordingStore(root, now = ..., maxRecordingBytes = ..., maxTotalBytes: () -> Long = { MAX_TOTAL_BYTES }, maxRecordings = ..., maxAgeMs: () -> Long = { MAX_AGE_MS })
RecordingStore.deleteAll(protect: Set<String>): Int ; RecordingStore.DIRECTORY = "recordings"
SessionRecording.deleteAll(): Int
SessionJournal(file: File, now = ...).deleteAll(): Int ; SessionJournal.FILE = "phone-sessions.json"
PackageMemory(file: File, now = ...).clear() ; PackageMemory.FILE = "package-memory.tsv"
UsageMeter.install(context): UsageMeter ; UsageMeter.reset() ; UsageMeter.use(meter: UsageMeter?)  // use is tests only
```

Created here, used by Task 2:

```kotlin
// shell/SettingsActions.kt
internal object SettingsActions {
    fun unpair(context: Context)                   // main thread
    fun deleteAllRecordings(context: Context): Int // off the main thread; saved sessions removed
    fun clearAppMemory(context: Context)           // off the main thread
    fun resetUsage(context: Context)               // off the main thread
}
// PhoneAccessibilityService (internal)
internal fun unpair(); internal fun reconnectNow(); internal fun deleteAllSessions(): Int; internal fun clearMemory()
// bridge/BridgeClient.kt
var autoReconnect: () -> Boolean = { true }; var onReconnectSkipped: () -> Unit = {}
internal val reconnectScheduled: Boolean; @Synchronized fun reconnectNow(): Boolean; @Synchronized fun unbind()
// safety/ConfirmationGate.kt
const val TIMEOUT_MS = 20_000L; const val OWN_DEADLINE_MS = 40_000L
var timeoutMs: () -> Long = { TIMEOUT_MS }; fun remainingMs(): Long
// act/ScreenshotPolicy.kt
fun agentSize(width: Int, height: Int, shortEdge: Int): Pair<Int, Int>; fun stillSize(width: Int, height: Int): Pair<Int, Int>
// act/ScreenshotGrab.kt
fun grab(service, quietly = null, mask = { CaptureMask.NONE }, shortEdge: Int = ScreenshotPolicy.WIDTH): String?
// indicator/Attached.kt
internal class Attached<T : Any>(private val attach: () -> T, private val release: (T) -> Unit) { var attached: T? ; private set; fun apply(on: Boolean) }
```
  </interfaces>
  <tests>
    - SettingsWiringTest (new, `$T/shell`). Source pins and margins, all read through `fsb.repo.root`. 1b edits no Task 1a test file.
      - Service pins, each an exact `contains` on `PhoneAccessibilityService.kt`:
        - `autoReconnect = { PhoneSettings.read(this).reconnect }`
        - `client.onReconnectSkipped = {`
        - `maxTotalBytes = { PhoneSettings.read(this).storageBytes }`
        - `maxAgeMs = { PhoneSettings.read(this).retentionMs }`
        - `supervisor.gate.timeoutMs = { PhoneSettings.read(app).approvalMs }`
        - `volumeKill.apply(PhoneSettings.read(this).volumeKill)`
        - `volumeKill.apply(false)`
        - `.registerOnSharedPreferenceChangeListener(settingsListener)`
        - `.unregisterOnSharedPreferenceChangeListener(settingsListener)`
        - `HandsetState.waiting.value = false`, inside both `onAuthSocketOpened` and `onServiceConnected`
        - the absence of `mediaSession`
      - The `internal fun unpair()` body (substring up to the next `\n    }\n`) contains `KillSwitch.revoke(filesDir)`, `PendingPair.FILE`, `bridge.unbind()`, `closeSession()` and `HandsetState.unpaired()`. It contains none of `disableSelf`, `stopSelf`, `stopForeground`, `shutDown`, `stills.halt`, `selfDisabled`, `vault.`, `recordings.`, `memory.` or `UsageMeter` (D-05, Pitfall 1).
      - `deleteAllSessions` contains `recorder.journal?.deleteAll()` and `stills.deleteAll()`, and no `memory.`, `KillSwitch` or `bridge.`.
      - `clearMemory` contains only `memory.clear()`.
      - Margins (answer 1, amendment 17):
        - parse `manual.ts`'s default as PhoneSettingsTest does, and assert `ConfirmationGate.TIMEOUT_MS + 5_500 <= 30_000`;
        - assert `ConfirmationGate.OWN_DEADLINE_MS` is at least the 40_000 read from `VaultController.kt`'s `FILL_TIMEOUT_MS` line and the 35_000 read from `CapabilityController.kt`'s `APPROVAL_MS` line. Both constants are private, so parse their source lines;
        - assert `VaultController.kt` contains `gate.open("use_payment_method"` and `CapabilityController.kt` contains `const val TOOL = "invoke_capability"`.
    - SettingsActionsTest (new, `$T/shell`). Offline paths only; `PhoneAccessibilityService.active` is null in unit tests. Use a temp `filesDir` through a `ContextWrapper(null)` that overrides `getFilesDir` and `getSharedPreferences`.
      - Seed it with:
        - a session file (`KillSwitch.SESSION_FILE`) with a `secret=` line and a `deviceId=` line;
        - `PendingPair.FILE`;
        - `VaultFile.NAME`;
        - a `recordings/<uuid>/timeline.json`;
        - `SessionJournal.FILE` with two rows;
        - `PackageMemory.FILE` and its `.new`;
        - a usage meter put in place with `UsageMeter.use`.
      - Unpair:
        - the secret line is gone, the deviceId line stays, and the pending pair is gone;
        - every other file is byte-identical;
        - `bound`, `reconnecting`, `unreachable`, `pairFailed` and `waiting` are false;
        - `bindingVersion` and `HandsetState.unpairs` each moved on by exactly one (amendment 16).
      - Delete all recordings returns 2. It removes the journal rows and the recording directory, and leaves the session file, the vault, memory and the pending pair identical.
      - Clear app memory deletes only the memory file and its `.new`.
      - Reset usage zeroes the meter's totals, keeps its `priceAs()`, and touches no file.
      - An `@After` calls `UsageMeter.use(null)` and resets `HandsetState`.
    - ScreenshotPolicyTest (new, `$T/act`):
      - `agentSize`:
        - 1080x2340 at 720 gives 720x1560; at 1080 it stays the same;
        - 2340x1080 at 720 gives 1560x720;
        - 1440x3120 at 1080 gives 1080x2340;
        - 600x1280 at 720 stays the same (no upscale);
        - 1080x1080 at 720 gives 720x720.
      - `stillSize` (today's behaviour): 2340x1080 gives 720x332; 1080x2340 gives 720x1560; 600x1280 gives 720x1536.
      - Tokens with `VisionTokens.count(resized(...))`: 720x1560 costs 1,456 on both `HIGH_RESOLUTION` and `STANDARD`. 1080x2340 costs 3,276 on `HIGH_RESOLUTION` and 1,456 on `STANDARD`.
    - AttachedTest (new, `$T/indicator`):
      - `apply(false)` on a fresh holder never calls `attach` (D-06: Volume down off creates no MediaSession);
      - `apply(true)` twice attaches once;
      - `apply(false)` releases once and clears `attached`;
      - `apply(true)` again attaches anew.
    - BridgeClientTest additions, following the harness at :250-280 and the stall test at :486-511:
      - With `autoReconnect = { false }` and a stored binding, a closed auth socket schedules nothing (`reconnectScheduled` false), calls `onReconnectSkipped` once, and leaves `isShutDown` false. With the default, a reconnect is scheduled.
      - `reconnectNow()` returns true and opens one socket for a stored binding. It returns false after `shutDown()` and when there is no secret.
      - `unbind()`:
        - fires `onDisconnected` once across two calls;
        - leaves `isShutDown` false;
        - does not schedule a reconnect when the old socket later reports closed;
        - after it, `openAuth` opens a new socket.
    - ConfirmationGateTest additions. The existing `now += ConfirmationGate.TIMEOUT_MS` cases keep passing.
      - A prompt closes as `TIMEOUT` at 20 s. With `timeoutMs = { 10_000 }` it closes at 10 s. `timeoutMs = { 60_000 }` is clamped to 20 s.
      - Changing `timeoutMs` while a prompt is open does not move that prompt's deadline.
      - With `timeoutMs = { 10_000 }`, prompts opened for `use_payment_method` and for `invoke_capability` are still pending at 39 s and closed at `ConfirmationGate.OWN_DEADLINE_MS` (amendment 17).
      - `remainingMs()` counts down, and is 0 with nothing pending.
    - ShownWindowsTest:99: the pinned grab expression becomes `ScreenshotGrab.grab(this, if (overlays) null else quiet, ::captureMask, PhoneSettings.read(this).screenshotPx)`.
  </tests>
  <action>
Implements D-01 groups 2 and 4 (the plumbing), D-02's actions, D-05 and D-06, with binding answers 1, 6, 10, 11 and 12 and amendments 16 and 17. Commit these steps with their tests as `feat(quick-261216-hhy): ...`, in one or two commits. A natural split is bridge, gate and screenshot first, then holder, service and actions. Run the targeted tests before each commit and the full verify line at the end.

1. `BridgeClient` (D-01 Connection; answers 10, 11 and 12):
   - Add `var autoReconnect: () -> Boolean = { true }` and `var onReconnectSkipped: () -> Unit = {}`, with kdocs, beside the other hooks at :40-50.
   - In `scheduleReconnect`, after `stopPing()` and before `failedReconnects += 1`, return early when `autoReconnect()` is false. Before returning:
     - cancel any `reconnectTask` and set it to null;
     - only when `reconnectAuth().ok`, call `onReconnectSkipped()` inside `runCatching`.

     `dropped = true` stays the first line.
   - Do not change `backoffMs`, `backoffIndex` or `connect()`. The 2 s backoff bug is recorded, not fixed (answer 11), and BridgeClientTest:107 pins `backoffMs`.
   - Add `internal val reconnectScheduled: Boolean get() = reconnectTask?.isDone == false`.
   - Add `@Synchronized fun reconnectNow(): Boolean`:
     - return false when `terminated`, when a live socket exists (`socket != null && !dropped`), or when `!reconnectAuth().ok`;
     - otherwise read `store.readDeviceId()` and `store.readSecret()`, returning false if either is null;
     - apply `store.readPurpose()` to `sessionPurpose`, as `scheduleReconnect` does;
     - return `openAuth(deviceId, secret) != null`.
   - Add `@Synchronized fun unbind()`:
     - return if `terminated`;
     - cancel `reconnectTask`, set it to null, and call `stopPing()`;
     - if `socket != null && !dropped`, call `endSession()`, so `onDisconnected` fires once;
     - set `dropped = true` and increment `connectionGeneration`;
     - take `socket`, set the field to null, and call `close(1000, "unpaired")` on it;
     - reset `backoffIndex` and `failedReconnects` to 0;
     - never set `terminated` and never touch `scheduler`, so the same client pairs again (answer 12, Pitfall 1).

     Its kdoc: "Ends the binding's socket and keeps the client usable for the next pairing. Unlike shutDown, nothing here is terminal."
2. `ConfirmationGate` (answer 1, amendment 17):
   - Change `TIMEOUT_MS` to `20_000L`. Add `const val OWN_DEADLINE_MS = 40_000L` and a private `OWN_DEADLINE_TOOLS = setOf("use_payment_method", "invoke_capability")` to the companion. Add `var timeoutMs: () -> Long = { TIMEOUT_MS }` and a private `windowMs` field, initially `TIMEOUT_MS`.
   - In `open()`, before `openedAt`, set `windowMs`:
     - `OWN_DEADLINE_MS` when `tool in OWN_DEADLINE_TOOLS`;
     - otherwise `runCatching(timeoutMs).getOrDefault(TIMEOUT_MS).coerceIn(1_000L, TIMEOUT_MS)`, captured per prompt and clamped (Pitfall 2).
   - Kdoc the two cases:
     - Card payments and capabilities keep 40 s. Their controllers' own timers fire first: `VaultController.FILL_TIMEOUT_MS` (40 s, counted from before the prompt opens) and `CapabilityController.APPROVAL_MS` (35 s). So an unanswered card approval still ends as `vault_timed_out`, under the server's 42 s and 40 s waits.
     - Every other prompt uses the owner's Settings choice, which stays under the server's 30 s wait.
   - Replace `TIMEOUT_MS` with `windowMs` in `isPending`, `refresh()` and `close()`, and update the kdoc at :60.
   - Add `fun remainingMs(): Long`. It returns 0 when nothing is pending, and otherwise `(windowMs - (now() - openedAt)).coerceAtLeast(0)`.
   - In `ConfirmationActivity.kt:57`, replace `ConfirmationGate.TIMEOUT_MS` with `gate.remainingMs()`. `gate` is the local at :54.
3. Screenshots (answer 6):
   - In `ScreenshotPolicy`, add `agentSize`:
     - the short side becomes exactly `shortEdge`;
     - the long side becomes `Math.round(long.toDouble() * shortEdge / short).toInt().coerceAtLeast(1)`;
     - when the short side is already at most `shortEdge`, return the input unchanged, so it never upscales.
   - Add `stillSize(width, height)`: width is `WIDTH`, and height is today's float expression at ScreenshotGrab.kt:159-160 copied verbatim, so stills do not change by a pixel.
   - In `ScreenshotGrab`:
     - `send(service, executor, size, deliver)` and `scaled(screenshot, size)` take a `size: (Int, Int) -> Pair<Int, Int>`;
     - `scaled` skips scaling when both dimensions already match;
     - `grab` gains a last parameter `shortEdge: Int = ScreenshotPolicy.WIDTH` and passes `{ w, h -> ScreenshotPolicy.agentSize(w, h, shortEdge) }`;
     - `still` passes `ScreenshotPolicy::stillSize`;
     - `masked()` already maps rectangles by screen and bitmap size, so it is unchanged.
4. Create `indicator/Attached.kt` as in `<interfaces>`. `apply(true)` attaches only when nothing is attached; `apply(false)` releases and sets it to null. The kdoc names its use: the volume chord's MediaSession exists only while Volume down ×3 is on.
5. Wire `PhoneAccessibilityService`. Keep every hunk at least one unchanged line away from :89, :600 and :1182, and remove no import line.
   - Imports:
     - `android.content.SharedPreferences`, in the android block;
     - `com.fullselfbrowsing.phone.indicator.Attached`, beside the VolumeChord import (around :49);
     - `com.fullselfbrowsing.phone.shell.PhoneSettings`, after :94.
   - :118 becomes `RecordingStore(File(filesDir, RecordingStore.DIRECTORY), maxTotalBytes = { PhoneSettings.read(this).storageBytes }, maxAgeMs = { PhoneSettings.read(this).retentionMs })`.
   - :117 and :144 use `SessionJournal.FILE` and `PackageMemory.FILE`.
   - Replace :208 `private var mediaSession: MediaSession? = null` with `private val volumeKill = Attached({ VolumeChord { stopAgent() }.attach(this) }, MediaSession::release)`.
   - Add a field: `private val settingsListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key -> settingChanged(key) }`. It is held strongly so it is not collected (Pitfall 4).
   - In the bridge lazy (:210-290), beside the other hooks, add:
     - `client.autoReconnect = { PhoneSettings.read(this).reconnect }`;
     - `client.onReconnectSkipped = { HandsetState.waiting.value = HandsetState.bound.value; badge.refresh(); refreshNotification() }`.
   - In `onAuthSocketOpened`, add `HandsetState.waiting.value = false`.
   - In `onServiceConnected`, after :344 `HandsetState.paused.value = false`, add `HandsetState.waiting.value = false`.
   - Beside `supervisor.gate.onResolved` (:408), add `val app = applicationContext` and `supervisor.gate.timeoutMs = { PhoneSettings.read(app).approvalMs }`. It uses the application context so the process-wide gate does not keep a dead service.
   - The grab at :396 becomes the exact ShownWindowsTest expression. The two `deviceUiVisible()` calls in that block stay as they are.
   - Replace :472-473 with `volumeKill.apply(PhoneSettings.read(this).volumeKill)`, then `PhoneSettings.prefs(this).registerOnSharedPreferenceChangeListener(settingsListener)`.
   - In `onDestroy`, replace :659-660 with `volumeKill.apply(false)` and `PhoneSettings.prefs(this).unregisterOnSharedPreferenceChangeListener(settingsListener)`.
6. Add new service methods after `deleteSession` (:877-880). Each gets a kdoc that says what it never touches (D-05).
   - `private fun settingChanged(key: String?)` runs on the main thread:
     - `VOLUME_KILL`: when `active === this && !supervisor.selfDisabled`, call `volumeKill.apply(PhoneSettings.read(this).volumeKill)`;
     - `RETENTION_DAYS` or `STORAGE_MB`: `stills.sweep { recorder.journal?.ids().orEmpty() }`;
     - `RECONNECT`: when the new value is on and `HandsetState.waiting.value` is true, call `reconnectNow()`.
   - `internal fun unpair()` runs on the main thread and does these steps in this order:
     1. `KillSwitch.revoke(filesDir)`, with no `disableSelf`;
     2. `File(filesDir, PendingPair.FILE).delete()`;
     3. `gestureSink.cancelInFlight()`;
     4. `bridge.unbind()`;
     5. `closeSession()`;
     6. `runs.clear()` and `recentApps.clear()`;
     7. `HandsetState.unpaired()`. It comes after `unbind`, whose `onDisconnected` sets `reconnecting`;
     8. `badge.endSession()`, `badge.refresh()` and `refreshNotification()`.

     It never calls anything SettingsWiringTest forbids.
   - `internal fun reconnectNow()`:
     - return if `observationHandler` is not initialized;
     - set `HandsetState.waiting.value = false`, then `refreshNotification()`;
     - post to `observationHandler`: `if (!bridge.reconnectNow()) { HandsetState.waiting.value = HandsetState.reconnecting.value; refreshNotification() }`.
   - `internal fun deleteAllSessions(): Int` calls `stills.deleteAll()` and returns `recorder.journal?.deleteAll() ?: 0` (answer 2).
   - `internal fun clearMemory()` calls only `memory.clear()`.
7. Create `shell/SettingsActions.kt`, the UI's single entry point. Each function uses `PhoneAccessibilityService.active` when it is set, and otherwise works on the files:
   - `unpair`: offline, call `KillSwitch.revoke(context.filesDir)`, delete `PendingPair.FILE`, then `HandsetState.unpaired()`;
   - `deleteAllRecordings`: offline, call `SessionJournal(File(filesDir, SessionJournal.FILE)).deleteAll()` and `RecordingStore(File(filesDir, RecordingStore.DIRECTORY)).deleteAll(emptySet())`, and return the journal's count;
   - `clearAppMemory`: offline, `PackageMemory(File(filesDir, PackageMemory.FILE)).clear()`;
   - `resetUsage`: `UsageMeter.install(context).reset()` in both cases.

   The kdoc says which thread each function expects. It also says the offline path is for a phone with FSB off in Accessibility.
8. In the SUMMARY, add three bullets under `## For the owner`, then append `## Task 1b`.
   - The approval-gate bug. The 60 s gate outlived the server's 30 s wait, so an approval given between about 30 and 60 s ran an action the agent had already been told timed out. Ordinary prompts now close at 10, 15 or 20 s (default 20, clamped). Card-payment and capability prompts keep a fixed 40 s gate deadline that their own 40 s and 35 s timers beat, so an unanswered card approval still ends as `vault_timed_out`.
   - The 2 s retry bug. `connect()` resets `backoffIndex`, so every retry waits 2 s. It is not fixed here and needs a separate quick task.
   - Landscape agent captures change from 720x332 to 1560x720 at Standard. That reads better and costs more tokens.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-hhy && export JAVA_HOME=$(/usr/libexec/java_home -v 17) && export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" && P=android/app/src/main/java/com/fullselfbrowsing/phone && T=android/app/src/test/java/com/fullselfbrowsing/phone && S=.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md && R=android/app/build/test-results/testDebugUnitTest && (cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks) && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && for c in shell.SettingsActionsTest shell.SettingsWiringTest act.ScreenshotPolicyTest indicator.AttachedTest; do test -f "$R/TEST-com.fullselfbrowsing.phone.$c.xml" || exit 1; done && grep -q 'fun unbind()' $P/bridge/BridgeClient.kt && grep -q 'fun reconnectNow(): Boolean' $P/bridge/BridgeClient.kt && grep -q 'TIMEOUT_MS = 20_000L' $P/safety/ConfirmationGate.kt && grep -q 'OWN_DEADLINE_MS = 40_000L' $P/safety/ConfirmationGate.kt && grep -q 'gate.remainingMs()' $P/shell/ConfirmationActivity.kt && grep -q 'fun agentSize(' $P/act/ScreenshotPolicy.kt && grep -qF 'autoReconnect = { PhoneSettings.read(this).reconnect }' $P/PhoneAccessibilityService.kt && grep -qF 'maxAgeMs = { PhoneSettings.read(this).retentionMs }' $P/PhoneAccessibilityService.kt && grep -qF 'gate.timeoutMs = { PhoneSettings.read(' $P/PhoneAccessibilityService.kt && grep -qF '.registerOnSharedPreferenceChangeListener(settingsListener)' $P/PhoneAccessibilityService.kt && grep -qF '.unregisterOnSharedPreferenceChangeListener(settingsListener)' $P/PhoneAccessibilityService.kt && grep -qF 'volumeKill.apply(PhoneSettings.read(this).volumeKill)' $P/PhoneAccessibilityService.kt && grep -q 'internal fun unpair()' $P/PhoneAccessibilityService.kt && ! grep -q 'mediaSession' $P/PhoneAccessibilityService.kt && grep -q 'internal object SettingsActions' $P/shell/SettingsActions.kt && grep -qF 'autoReconnect = { false }' $T/bridge/BridgeClientTest.kt && grep -qF 'unbind()' $T/bridge/BridgeClientTest.kt && grep -q 'timeoutMs' $T/safety/ConfirmationGateTest.kt && grep -q 'OWN_DEADLINE_MS' $T/safety/ConfirmationGateTest.kt && grep -q 'tools/manual.ts' $T/shell/SettingsWiringTest.kt && grep -q 'unpairs' $T/shell/SettingsActionsTest.kt && grep -q 'deleteAll' $T/record/RecordingStoreTest.kt && grep -q 'deleteAll' $T/record/SessionRecordingTest.kt && grep -q 'deleteAll' $T/record/SessionJournalTest.kt && test -z "$(git diff 70da43f -- $P/PhoneAccessibilityService.kt | grep '^-[^-]' | grep -E '^-import |VaultActivity')" && test "$(git log 70da43f..HEAD --format=%s | grep -c '^feat(quick-261216-hhy): ')" -ge 2 && test "$(git diff 70da43f -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 70da43f -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 70da43f -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 70da43f..HEAD --format=%B | grep -qi 'co-authored-by' && test -z "$(git log 70da43f..HEAD --format='%(trailers:only)' | tr -d '[:space:]')" && test -z "$(git log 70da43f..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-hhy\): ')" && git diff --quiet 70da43f -- $P/indicator/OverlayBadge.kt vendor/fsb/mcp android/app/build.gradle.kts $P/shell/ProductUi.kt $P/vault && test -z "$(git diff --name-only 70da43f -- "$P/shell/Vault*" $P/shell/PinBoxes.kt $P/shell/AppIcons.kt)" && test -z "$(git diff --name-only 70da43f..HEAD -- . ':!.planning' | grep -vE "^($P/(shell/(PhoneSettings|HandsetState|SettingsActions|ConfirmationActivity)|bridge/BridgeClient|record/(RecordingStore|SessionRecording|SessionJournal|PackageMemory|UsageMeter)|safety/ConfirmationGate|act/(ScreenshotPolicy|ScreenshotGrab)|indicator/Attached|PhoneAccessibilityService)\.kt|android/app/src/main/res/xml/(backup_rules|data_extraction_rules)\.xml|$T/(shell/(PhoneSettingsTest|HandsetStateTest|PhoneDesignTest|SettingsActionsTest|SettingsWiringTest)|act/ScreenshotPolicyTest|indicator/AttachedTest|bridge/BridgeClientTest|record/(RecordingStoreTest|SessionRecordingTest|SessionJournalTest|PackageMemoryTest|UsageMeterTest)|safety/ConfirmationGateTest|project/ShownWindowsTest|BackupRulesTest)\.kt)$")" && { for f in $T/shell/PhoneSettingsTest.kt $T/shell/HandsetStateTest.kt $T/shell/PhoneDesignTest.kt $T/BackupRulesTest.kt $T/record/RecordingStoreTest.kt $T/record/SessionRecordingTest.kt $T/record/SessionJournalTest.kt $T/record/PackageMemoryTest.kt $T/record/UsageMeterTest.kt; do for c in $(git log --format=%H 70da43f..HEAD -- $f); do ! git show --name-only --format= $c | grep -qE '(BridgeClient|ConfirmationGate|ScreenshotGrab|ScreenshotPolicy|Attached|PhoneAccessibilityService|SettingsActions)\.kt$' || exit 1; done; done; } && test -f $S && grep -q '^## Task 1a' $S && grep -q '^## Task 1b' $S && grep -q 'vault_timed_out' $S && ! git ls-files --error-unmatch $S >/dev/null 2>&1 && test -z "$(git log 70da43f..HEAD --format=%H -- $S)" && test -z "$(git status --porcelain --untracked-files=all | grep -v '261216-hhy-SUMMARY.md$')"</automated>
  </verify>
  <done>
The bridge's switch, `reconnectNow` and `unbind` exist. The gate is per-prompt, at most 20 s, with the 40 s card and capability deadline. Also in place: the short-edge capture, the `Attached` volume holder, the service wiring with its listener, and `SettingsActions`. Unpair never disables the service and never deletes the vault, the recordings, memory or usage. The new and updated tests pass in the full run, the APK assembles, and `tsc` is clean. 1b edited no Task 1a test file. Only planned paths are committed, with no trailers. The SUMMARY has `## Task 1b` and stays untracked.
  </done>
</task>

<task type="auto">
  <name>Task 2: The Settings tab: five groups in SettingsTab.kt, Disconnected wording in the header, Overview and notification, the Kill Switch caption, the Rules days line, and routing to pairing after every Unpair</name>
  <files>
    $P/shell/SettingsTab.kt (new)
    $P/shell/SettingsCopy.kt (new)
    $P/shell/ControlPanel.kt
    $P/shell/OverviewCopy.kt
    $P/shell/PlaybackCopy.kt
    $P/shell/NotificationAsk.kt
    $P/shell/ShellScreen.kt
    $P/shell/ConsentActivity.kt
    $P/indicator/AgentNotifier.kt
    $T/shell/SettingsCopyTest.kt (new)
    $T/shell/PhoneDesignTest.kt
    $T/shell/RecordingPlayerTest.kt
    $T/shell/ShellScreenTest.kt
    $T/shell/NotificationAskTest.kt
    $T/shell/OverviewCopyTest.kt
    $T/indicator/IndicatorTest.kt
  </files>
  <read_first>
    - RESEARCH.md: :171-194 (Appearance), :195-271 (Connection), :398-426 (Data and about), :532-560 (patterns 1-2), :590-606 (Unit 4 conflict map), :639-657 (this task's split), :698-719 (pitfalls 5-10) and :792-811 (copy table).
    - CONTEXT.md: D-01, D-02, D-04, answers 4, 5, 6, 8 and 12, and amendments 16, 17 and 19.
    - $P/shell/ControlPanel.kt:
      - :56-72 (KillSwitchButton);
      - :86-182 (the ControlPanel body, the settings branch, the Save bar and nav);
      - :186-230 (Overview);
      - :398-406 (Rules facts);
      - :636-652 (Choice, Toggle).
    - $P/shell/ConsentActivity.kt:135-215 (Shell, AskForNotificationsOnce, askForNotificationsIfDue) and :296-325 (companion).
    - Whole files: $P/shell/NotificationAsk.kt, $P/shell/OverviewCopy.kt (about 135 lines) and $P/shell/PlaybackCopy.kt.
    - Partial reads: $P/shell/ShellScreen.kt:20-40, $P/indicator/AgentNotifier.kt:12-28 and :60-72, $P/shell/PhoneAppearance.kt:40-55 (the composable pattern), $P/bridge/PairingPayload.kt:30-85 (LOOPBACK, lanHost) and $P/bridge/TokenStore.kt:20-35.
    - Tests:
      - $T/shell/PhoneDesignTest.kt (whole);
      - $T/shell/RecordingPlayerTest.kt:60-80;
      - $T/shell/ShellScreenTest.kt:64-143 and :190-210 (the "one clock" assertion is at :203);
      - $T/shell/NotificationAskTest.kt:80-146;
      - $T/shell/OverviewCopyTest.kt, first 40 lines;
      - $T/indicator/IndicatorTest.kt:270-300;
      - $T/project/BrandFoldParityTest.kt: grep it for `showing =` (exactly two such lines are allowed).
    - Unit 4's ControlPanel diff, read only: `git -C /private/tmp/fsb-261216-cvu diff 7616e81 6424c86 -- android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt | head -80`.
  </read_first>
  <interfaces>
From Tasks 1a and 1b, committed. Confirm each with `grep -n` before use.

```kotlin
// shell/PhoneSettings.kt (1a)
internal data class PhoneSettings(reconnect: Boolean = true, retentionDays: Int = 30, storageMb: Int = 256,
    volumeKill: Boolean = true, approvalSeconds: Int = 20, screenshotPx: Int = 720) {
    fun save(context: Context)
    companion object { const val PREFS = "phone-settings"; val RETENTION_CHOICES = listOf(7, 30, 90); val STORAGE_CHOICES = listOf(128, 256, 512)
        val APPROVAL_CHOICES = listOf(10, 15, 20); val SCREENSHOT_CHOICES = listOf(720, 1080); fun read(context: Context): PhoneSettings }
}
@Composable internal fun phoneSettings(): PhoneSettings
// shell/HandsetState.kt (1a)
val waiting: MutableStateFlow<Boolean>; val unpairs: MutableStateFlow<Long>; val bindingVersion: MutableStateFlow<Long>
// record/UsageMeter.kt (1a and existing)
UsageMeter.PREFS = "phone-usage"; UsageMeter.PRICE_AS = "priceAs"; UsageMeter.current: UsageMeter?
UsageMeter.install(context): UsageMeter   // off the main thread
UsageMeter.savePriceAs(context: Context, model: String?); meter.pricing.models(): List<String>; OverviewCopy.modelName(id): String
// shell/SettingsActions.kt (1b)
internal object SettingsActions { fun unpair(context: Context); fun deleteAllRecordings(context: Context): Int
    fun clearAppMemory(context: Context); fun resetUsage(context: Context) }
// PhoneAccessibilityService (1b)
internal fun reconnectNow()
```

Created here, used by Task 3:

```kotlin
// shell/SettingsTab.kt
internal data class SettingsDraft(val look: PhoneAppearance, val phone: PhoneSettings, val priceAs: String?) { fun save(context: Context) }
@Composable internal fun savedSettings(): SettingsDraft
@Composable internal fun SettingsTab(draft: SettingsDraft, binding: Pair<Long?, Boolean>?, now: Long, change: (SettingsDraft) -> Unit)
@Composable private fun ConnectionRow(label: String, value: String, monospace: Boolean)
// The version line stays the last statement of SettingsTab; Task 3 inserts one licences row directly above it.
```
  </interfaces>
  <tests>
    - SettingsCopyTest (new), copy:
      - `terminalName`:
        - `"3F2A9C1D-77aa-..."` gives `"android-3f2a9c1d"`;
        - an id of 7 compact characters, a null id and an id of 129 characters each give `"android-legacy"`;
        - punctuation is dropped before the 8 characters are taken.
      - `transport` and `address`:
        - null and `PairingPayload.LOOPBACK` give USB cable and `127.0.0.1:7225`;
        - `wss://192.168.1.20:7226` gives Wi-Fi and `192.168.1.20:7226`.
      - `bindingExpires` agrees with `OverviewCopy.bindingValue` and `bindingCaption` for 59 days, 5 hours, expired and no binding.
      - `deletedRecordings`: 0 gives "Nothing to delete", 1 gives "Deleted 1 saved session" and 3 gives "Deleted 3 saved sessions".
      - Choice labels: `retentionLabel(7)` is "7 days", `storageLabel(512)` is "512 MB", `approvalLabel(10)` is "10 s", and `screenshotLabel` is "Standard (720 px)" or "Sharper (1080 px)".
      - Every string constant, read by reflection:
        - is not empty;
        - has no "!";
        - starts with a capital;
        - has no emoji (build the emoji check from code points).
      - `GROUPS` is exactly the five names, in order.
      - `unpairBody(name)` contains "Accessibility stays on" and `pair --phone --forget $name`.
      - `SCREENSHOT_HINT` contains "about twice the tokens on models that read high-resolution images".
      - `PRICE_AS_HINT` is "Applies to calls from now on.".
      - `APPROVAL_HINT` does not contain "30 s" (amendment 17).
    - A new test method in SettingsCopyTest reads `$P/shell/SettingsTab.kt` and pins:
      - the five group constants, in order;
      - no `readSecret` and no `readFingerprint`;
      - `private fun ConnectionRow(label: String, value: String, monospace: Boolean)`, whose body contains `fontFamily = if (monospace) mono else null`. The calls `ConnectionRow(SettingsCopy.LISTED_AS,` and `ConnectionRow(SettingsCopy.ADDRESS,` both pass `monospace = true` (amendment 19);
      - `SettingsActions.unpair(`, `SettingsActions.deleteAllRecordings(`, `SettingsActions.clearAppMemory(` and `SettingsActions.resetUsage(`, with the last three inside `withContext(Dispatchers.IO)`;
      - `NotificationAsk.askFromSettings(` and `askForNotificationsFromSettings()`;
      - the `phone-usage` listener filters on `UsageMeter.PRICE_AS` (Pitfall 5);
      - `UsageMeter.install(` appears only inside a `withContext(Dispatchers.IO)` block.
    - PhoneDesignTest: point `theVersionIsCentredWithNoSpaceAfterTheGlyph` (:42-50) at `SettingsTab.kt`, and add that the version `Text("▽"` comes after the last group constant in the source.
    - RecordingPlayerTest:75:
      - assert `panel.contains("PlaybackCopy.kept(phoneSettings().retentionDays)")`;
      - assert `PlaybackCopy.kept(30)` equals "Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop.";
      - assert `kept(7)` names 7 days.
    - ShellScreenTest:
      - In `theHeaderNamesTheBindingsState`, add `waiting = true` rows:
        - bound and reconnecting gives Disconnected;
        - unbound still gives Not paired, and FSB off is unchanged;
        - not reconnecting gives Bound.
      - Update the pin at :124 to `Header(overviewStatus(bound, reconnecting, paused, pairedButOff, waiting))`.
      - Add one test method at the end of the class (not inside :86-97). It pins:
        - in ConsentActivity's `Shell()`: `LaunchedEffect(bound) { if (bound) panel = false }`, `val unpairs by HandsetState.unpairs.collectAsState()`, `var unpairsSeen by rememberSaveable { mutableStateOf(HandsetState.unpairs.value) }`, and a `LaunchedEffect(unpairs)` block containing `if (unpairs > unpairsSeen) panel = false` and `unpairsSeen = unpairs` (amendment 16);
        - in ControlPanel: `SettingsTab(draft, binding, now) { draft = it }` and `val saved = savedSettings()`;
        - in the Overview: `OverviewCopy.DISCONNECTED` and `PhoneAccessibilityService.active?.reconnectNow()`;
        - in KillSwitchButton: `KILL_SWITCH_CAPTION_NO_CHORD`;
        - `"Enable agent notifications"` occurs exactly once in ControlPanel.kt. The base has two: the Settings one at :159 goes and the PendingCard one at :495 stays.
      - The "one clock" assertion at :203 still passes, because SettingsTab gets `now` as a parameter.
    - NotificationAskTest:
      - `askFromSettings` is true only on SDK 33+, not granted, and never asked.
      - Pin `askForNotificationsFromSettings()` in ConsentActivity, in this order: `putBoolean(NotificationAsk.ASKED_KEY, true)`, then `notificationAskOpenedAt = SystemClock.elapsedRealtime()`, then `notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)`. A failed launch sets `notificationAskOpenedAt = 0L`.
      - The existing pins and the `AskForNotificationsOnce` count stay true.
    - OverviewCopyTest:
      - `DISCONNECTED` is "Disconnected. Reconnect automatically is off.";
      - `KILL_SWITCH_CAPTION_NO_CHORD` has no "Volume" and is a prefix of `KILL_SWITCH_CAPTION`.
    - IndicatorTest, appended test method:
      - `notificationState(bound = true, reconnecting = true, paused = false, waiting = true)` is "Disconnected";
      - unbound stays "Waiting for pairing";
      - not reconnecting ignores `waiting`;
      - `notificationText("Disconnected")` is "Disconnected. Kill stops the agent and turns FSB off.".
  </tests>
  <action>
This task implements:
- D-01, the UI for all five groups;
- D-02, one draft through the Save bar, and actions that confirm and report their outcome;
- D-03, with the UI in SettingsTab.kt and ControlPanel touched only where listed;
- D-04, the copy;
- D-06, the test updates;
- binding answers 4, 5, 6, 8 and 12, and amendments 16, 17 and 19.

Make one feat commit, or a second if the tests read more cleanly apart.

1. Create `shell/SettingsCopy.kt` (new, `internal object SettingsCopy`). Exact strings (D-04; use FSB's wording where FSB has the same setting):
   - Groups: `APPEARANCE` "Appearance", `CONNECTION` "Connection", `SESSIONS` "Sessions and storage", `AGENT` "Agent and safety", `DATA` "Data and about", and `GROUPS`, which lists them in that order.
   - Appearance: `THEME` "Theme", `HIGHLIGHTS` "Animated action highlights", `RIPPLES` "Tap ripples", which are today's labels.
   - Connection:
     - `LISTED_AS` "Listed on the terminal as", `PAIRED_OVER` "Paired over", `ADDRESS` "Address", `BINDING_EXPIRES` "Binding expires";
     - `NO_PAIRING` "No pairing is stored on this phone.";
     - `RECONNECT` "Reconnect automatically", `RECONNECT_HINT` "Off: after a drop, the phone waits until you tap Reconnect on Overview.";
     - `UNPAIR` "Unpair this phone", `UNPAIR_TITLE` "Unpair this phone?", `UNPAIRED` "Phone unpaired";
     - `fun unpairBody(name: String?)` returns "This phone forgets its pairing and disconnects from the terminal. Accessibility stays on. Your recordings, saved logins and app memory stay on this phone. To use the agent again, scan a new code." When `name` is non-null it adds " The terminal lists this phone as $name, or a longer form of it, until you run pair --phone --forget $name there." (answer 4).
   - Sessions:
     - `RECORD` "Record sessions";
     - `KEEP` "Keep recordings for", `KEEP_HINT` "At most 30 sessions are kept.";
     - `STORAGE` "Storage limit", `STORAGE_HINT` "The oldest recordings go first.";
     - `DELETE_ALL` "Delete all recordings", `DELETE_ALL_TITLE` "Delete all recordings?", `DELETE_ALL_BODY` "Every saved session and its screenshots are deleted from this phone. A session being recorded right now, your pairing, saved logins and app memory stay. This cannot be undone.";
     - `CLEAR_MEMORY` "Clear app memory", `CLEAR_MEMORY_TITLE` "Clear app memory?", `CLEAR_MEMORY_BODY` "The agent forgets what it learned about apps on this phone. Your recordings, pairing and saved logins stay. This cannot be undone.", `MEMORY_CLEARED` "App memory cleared";
     - `fun deletedRecordings(n: Int)`.
   - Agent:
     - `VOLUME` "Volume down ×3 kills the agent", `VOLUME_HINT` "Kill Switch and the notification’s Kill always work.";
     - `APPROVAL` "Approval timeout", `APPROVAL_HINT` "An action you do not approve in time is refused. Card payments and capabilities keep their own limits." (amendment 17; no single wait is claimed);
     - `SCREENSHOT` "Screenshot detail", `SCREENSHOT_HINT` "Sharper costs about twice the tokens on models that read high-resolution images." (answer 6);
     - `PRICE_AS` "Price as", `EACH_AGENT_DEFAULT` "Each agent’s default model", `PRICE_AS_HINT` "Applies to calls from now on." (answer 5).
   - Data:
     - `RESET_USAGE` "Reset usage metrics", `RESET_TITLE` "Reset usage metrics?", `RESET_BODY` "Token, cost and request counts on Overview go back to zero. Price as, recordings and app memory stay. This cannot be undone.", `USAGE_RESET` "Usage metrics reset";
     - `NOTIFICATIONS` "Notifications", `ACCESSIBILITY` "Accessibility settings";
     - `CANCEL` "Cancel", and the confirm verbs "Unpair", "Delete all", "Clear" and "Reset".
   - Functions:
     - `terminalName(deviceId: String?): String` follows the server's rule in `<context>`.
     - `transport(dial: String?)` returns "Wi-Fi" when `PairingPayload.lanHost(dial) != null`, otherwise "USB cable".
     - `address(dial: String?)` returns the dial, or `LOOPBACK` when the dial is null, with its `ws://` or `wss://` scheme removed.
     - `bindingExpires(expiresAt, hasSecret, now, zone)` returns "Expired" or "—" when `OverviewCopy.bindingValue` says so. Otherwise it returns "${bindingCaption} (${bindingValue} left)", for example "until 14 Feb (59 d left)".
     - `retentionLabel`, `storageLabel`, `approvalLabel` and `screenshotLabel` return the labels given in `<tests>`.
2. `OverviewCopy`: add `DISCONNECTED`, `RECONNECT` "Reconnect", and `KILL_SWITCH_CAPTION_NO_CHORD` "Stops the agent, ends the pairing and turns FSB off in Accessibility.". `PlaybackCopy`: add `fun kept(days: Int)`, which returns the sentence given in `<tests>`. `NotificationAsk`: add `fun askFromSettings(sdk: Int, granted: Boolean, askedBefore: Boolean) = sdk >= 33 && !granted && !askedBefore`. Its kdoc says this ask may run while the service is on, because the open-ask exemption (`ConsentActivity.awaitingNotificationPermission`) covers it.
3. Header and notification wording (answer 8):
   - In `ShellScreen.kt:29`, `overviewStatus` gains a last parameter `waiting: Boolean = false`. Its `reconnecting ->` branch reads `if (waiting) "Disconnected" else "Reconnecting"`.
   - In `AgentNotifier.kt:17`, `notificationState` gains a last parameter `waiting: Boolean = false`. Its `reconnecting ->` branch reads `if (waiting) "Disconnected" else "Reconnecting to terminal"`.
   - At AgentNotifier.kt:69, append `HandsetState.waiting.value` as the last argument, so the existing prefix pins stay true.
   - Do not touch `ProductUi.kt`. `Header` shows a grey dot for a status it does not know, and Disconnected is one (amendment 19).
4. Create `shell/SettingsTab.kt` (new).
   - `SettingsDraft.save(context)` calls `look.save(context)`, `phone.save(context)` and `UsageMeter.savePriceAs(context, priceAs)`. SharedPreferences fires listeners only for values that changed, so saving the same values is quiet.
   - `savedSettings()` builds a remembered `SettingsDraft` from `appearance()`, `phoneSettings()` and a private `savedPriceAs()` composable. `savedPriceAs()` reads `getSharedPreferences(UsageMeter.PREFS, MODE_PRIVATE).getString(UsageMeter.PRICE_AS, null)`, trimmed, with blank treated as null. Its listener reacts only when `key == UsageMeter.PRICE_AS || key == null` (Pitfall 5).
   - Add a private `ConnectionRow(label, value, monospace)` (amendment 19): a `Row` with the label weighted on the left and the value on the right, `Text(value, fontFamily = if (monospace) mono else null)`. `mono` comes from ProductUi, which is not edited.
   - `SettingsTab` lays out the five groups in a `Column` with the panel's spacing. Each group is a `Panel` with its title.
     - **Appearance.** Today's controls at :148-155, moved here exactly: the Theme `Choice`, `PillPositionPicker`, and the highlights and ripples Toggles.
     - **Connection.**
       - When `binding?.second == true`, show four rows:
         - `ConnectionRow(SettingsCopy.LISTED_AS, terminalName(id), monospace = true)`;
         - `ConnectionRow(SettingsCopy.PAIRED_OVER, transport(dial), monospace = false)`;
         - `ConnectionRow(SettingsCopy.ADDRESS, address(dial), monospace = true)`;
         - `ConnectionRow(SettingsCopy.BINDING_EXPIRES, ..., monospace = false)`.

         The dial and device id come from `TokenStore(context.filesDir).readDial()` and `readDeviceId()`, in a `produceState` keyed on `HandsetState.bindingVersion` and run inside `withContext(Dispatchers.IO)`. The expiry uses the `binding` and `now` parameters and `ZoneId.systemDefault()`.
       - Otherwise, show `NO_PAIRING`.
       - Then the `RECONNECT` Toggle with its hint.
       - Then, only when a secret exists, a danger-coloured `UNPAIR` action.
     - **Sessions and storage.**
       - The `RECORD` Toggle (`draft.look.recording`), moved here from Appearance.
       - The `KEEP` `Choice` with `KEEP_HINT`, and the `STORAGE` `Choice` with `STORAGE_HINT`.
       - The `DELETE_ALL` and `CLEAR_MEMORY` actions.
     - **Agent and safety.**
       - The `VOLUME` Toggle, the `APPROVAL` `Choice` and the `SCREENSHOT` `Choice`, each with its hint.
       - A `PRICE_AS` row showing `EACH_AGENT_DEFAULT` or `OverviewCopy.modelName(id)`, with the id in monospace, and `PRICE_AS_HINT` under it. The row opens a dialog:
         - the dialog lists `EACH_AGENT_DEFAULT` first, then `meter.pricing.models()`;
         - the meter comes from `produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }`, as on Overview. While it is null the dialog shows "Loading models.";
         - a stored model that is not in the list shows as its id;
         - choosing an entry sets `draft.priceAs` and closes the dialog.
     - **Data and about.**
       - The `RESET_USAGE` action.
       - A `NOTIFICATIONS` switch row. It shows `NotificationManager.areNotificationsEnabled()`, re-read in `LifecycleEventEffect(Lifecycle.Event.ON_RESUME)` (from `androidx.lifecycle.compose`, already used in the codebase). On tap:
         - when `NotificationAsk.askFromSettings(Build.VERSION.SDK_INT, granted, askedBefore)` is true and `LocalActivity.current as? ConsentActivity` is non-null, call its `askForNotificationsFromSettings()`;
         - otherwise start `Settings.ACTION_APP_NOTIFICATION_SETTINGS` with `EXTRA_APP_PACKAGE`.

         `askedBefore` is read from the `NotificationAsk.PREFS` file. This row replaces the old "Enable agent notifications" button in Settings.
       - `Secondary(ACCESSIBILITY)`, which starts `Settings.ACTION_ACCESSIBILITY_SETTINGS`.
       - Last, today's version `Text` from ControlPanel.kt:164-166, moved verbatim.
   - Choices write through `change(draft.copy(phone = draft.phone.copy(...)))` or `look = ...`, so the Save bar picks them up (D-02).
   - Each action is a private `DangerAction(label, title, body, confirm, run)`: a `TextButton` in `dangerHue()` that opens an `AlertDialog` in the Sessions-delete pattern (ControlPanel.kt:330-346), with a title, a body, a confirm verb and `CANCEL`. On confirm it runs, then shows a `Toast`:
     - Unpair calls `SettingsActions.unpair(context)` on the main thread, then shows `UNPAIRED`.
     - The other three run in `rememberCoroutineScope().launch { withContext(Dispatchers.IO) { ... } }`, then show `deletedRecordings(n)`, `MEMORY_CLEARED` or `USAGE_RESET` on the main thread.
   - Use `Toggle` from ControlPanel, made `internal` at :646 (Pitfall 10). That is the only change in that region.
5. In `ControlPanel.kt`, change only the lines below. Every other line and the import block stay as they are.
   - After :96, add `val waiting by HandsetState.waiting.collectAsState()`.
   - :115 becomes `val saved = savedSettings()`. :116 stays.
   - :139 becomes `Header(overviewStatus(bound, reconnecting, paused, pairedButOff, waiting))`.
   - :147-166, inside the kept `else -> {` and `}`, become the single line `SettingsTab(draft, binding, now) { draft = it }`. The Save bar's `draft.save(context)` and `draft = saved` now act on a `SettingsDraft` with their text unchanged.
   - In Overview's bound branch:
     - after `Text(agent, fontSize = 22.sp)` (:197), add `val waiting by HandsetState.waiting.collectAsState()`, so the Overview signature and call stay the same;
     - the status `Text` at :198-200 gains a first case, `if (reconnecting && waiting) OverviewCopy.DISCONNECTED else`;
     - before the Pause/Resume line, add `if (reconnecting && waiting) Primary(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }`.
   - In `KillSwitchButton` (:69), the caption becomes `if (phoneSettings().volumeKill) OverviewCopy.KILL_SWITCH_CAPTION else OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD`. Keep `Button(stop,` and `containerColor = Color(KillSwitch.RED)`.
   - The playback fact at :405 becomes `"Session playback" to PlaybackCopy.kept(phoneSettings().retentionDays))`.
   - Kotlin allows unused imports, so leave any import the move leaves unused.
6. `ConsentActivity.kt`, insertions only (amendments 16 and 12):
   - After :146 `LaunchedEffect(rulesRequest) ...`, insert these lines in this order:
     - `LaunchedEffect(bound) { if (bound) panel = false }`. It lets go of a panel opened before pairing.
     - `val unpairs by HandsetState.unpairs.collectAsState()`.
     - `var unpairsSeen by rememberSaveable { mutableStateOf(HandsetState.unpairs.value) }`.
     - A `LaunchedEffect(unpairs)` block holding `if (unpairs > unpairsSeen) panel = false`, then `unpairsSeen = unpairs`.

     A comment says each Unpair lands on the pairing page, even after Rules was opened from a request and with FSB off in Accessibility. The comment also explains the second statement: setting `unpairsSeen` unconditionally re-syncs, without routing, a counter that restarted with the process.
   - After `askForNotificationsIfDue()` ends (:209), add `internal fun askForNotificationsFromSettings()` with a kdoc. Its body, in order:
     1. write `NotificationAsk.ASKED_KEY` as true in `getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE)`;
     2. set `notificationAnswered = false`;
     3. set `notificationAskOpenedAt = SystemClock.elapsedRealtime()`;
     4. `try { notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS) }`, with `catch (_: RuntimeException)` setting `notificationAskOpenedAt = 0L` and starting the app notification settings instead.

     So the open-ask exemption covers the dialog while the service runs, and agent requests are refused while it is open (`deviceUiVisible`).
   - `Shell()` keeps zero parameters, and no `showing =` line is added (BrandFoldParityTest).
7. Update the tests listed in `<tests>`. In the SUMMARY:
   - add one bullet under `## For the owner`: Disconnected shows a grey header dot, because ProductUi was left alone for Unit 4;
   - append `## Task 2`, with commits, files, test counts and the strings as committed.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-hhy && export JAVA_HOME=$(/usr/libexec/java_home -v 17) && export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" && P=android/app/src/main/java/com/fullselfbrowsing/phone && T=android/app/src/test/java/com/fullselfbrowsing/phone && S=.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md && R=android/app/build/test-results/testDebugUnitTest && (cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks) && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && test -f "$R/TEST-com.fullselfbrowsing.phone.shell.SettingsCopyTest.xml" && grep -q 'internal fun SettingsTab(' $P/shell/SettingsTab.kt && grep -qF 'private fun ConnectionRow(' $P/shell/SettingsTab.kt && grep -qF 'fontFamily = if (monospace) mono else null' $P/shell/SettingsTab.kt && grep -qF 'SettingsTab(draft, binding, now) { draft = it }' $P/shell/ControlPanel.kt && grep -qF 'val saved = savedSettings()' $P/shell/ControlPanel.kt && grep -qF 'OverviewCopy.DISCONNECTED' $P/shell/ControlPanel.kt && grep -qF 'active?.reconnectNow()' $P/shell/ControlPanel.kt && grep -qF 'KILL_SWITCH_CAPTION_NO_CHORD' $P/shell/ControlPanel.kt && grep -qF 'PlaybackCopy.kept(phoneSettings().retentionDays)' $P/shell/ControlPanel.kt && ! grep -q 'kept on this phone for 30 days' $P/shell/ControlPanel.kt && test "$(grep -c 'Enable agent notifications' $P/shell/ControlPanel.kt)" = 1 && grep -qF 'HandsetState.waiting.value' $P/indicator/AgentNotifier.kt && grep -q 'fun askFromSettings' $P/shell/NotificationAsk.kt && grep -qF 'LaunchedEffect(bound) { if (bound) panel = false }' $P/shell/ConsentActivity.kt && grep -qF 'val unpairs by HandsetState.unpairs.collectAsState()' $P/shell/ConsentActivity.kt && grep -qF 'var unpairsSeen by rememberSaveable' $P/shell/ConsentActivity.kt && grep -qF 'if (unpairs > unpairsSeen) panel = false' $P/shell/ConsentActivity.kt && grep -q 'internal fun askForNotificationsFromSettings()' $P/shell/ConsentActivity.kt && grep -q 'unpairs' $T/shell/ShellScreenTest.kt && ! grep -qE 'readSecret|readFingerprint' $P/shell/SettingsTab.kt && ! grep -q 'waits 30 s' $P/shell/SettingsCopy.kt && test -z "$(git diff 70da43f -- $P/shell/ConsentActivity.kt | grep '^-[^-]')" && test -z "$(git diff 70da43f -- $P/shell/ControlPanel.kt | grep '^-[^-]' | grep -E 'else -> \{|draft != saved|draft = saved|draft\.save\(context\)|fun ControlPanel\(|var tab by|-> Overview\(|fun Overview\(|now: Long, scan: \(\) -> Unit|NavigationBar|SAVED_LOGINS|loadIcons|APP_ROWS|fun AppIcon|^-import ')" && test "$(grep -c '^ *else -> {$' $P/shell/ControlPanel.kt)" = "$(git show 70da43f:$P/shell/ControlPanel.kt | grep -c '^ *else -> {$')" && test "$(git diff 70da43f -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 70da43f -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 70da43f -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 70da43f..HEAD --format=%B | grep -qi 'co-authored-by' && test -z "$(git log 70da43f..HEAD --format='%(trailers:only)' | tr -d '[:space:]')" && test -z "$(git log 70da43f..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-hhy\): ')" && git diff --quiet 70da43f -- $P/indicator/OverlayBadge.kt vendor/fsb/mcp android/app/build.gradle.kts $P/shell/ProductUi.kt $P/vault && test -z "$(git diff --name-only 70da43f -- "$P/shell/Vault*" $P/shell/PinBoxes.kt $P/shell/AppIcons.kt)" && test -z "$(git diff --name-only 70da43f..HEAD -- . ':!.planning' | grep -vE "^($P/(shell/(PhoneSettings|HandsetState|SettingsActions|ConfirmationActivity|SettingsTab|SettingsCopy|ControlPanel|OverviewCopy|PlaybackCopy|NotificationAsk|ShellScreen|ConsentActivity)|bridge/BridgeClient|record/(RecordingStore|SessionRecording|SessionJournal|PackageMemory|UsageMeter)|safety/ConfirmationGate|act/(ScreenshotPolicy|ScreenshotGrab)|indicator/(Attached|AgentNotifier)|PhoneAccessibilityService)\.kt|android/app/src/main/res/xml/(backup_rules|data_extraction_rules)\.xml|$T/(shell/(PhoneSettingsTest|HandsetStateTest|PhoneDesignTest|SettingsActionsTest|SettingsWiringTest|SettingsCopyTest|RecordingPlayerTest|ShellScreenTest|NotificationAskTest|OverviewCopyTest)|act/ScreenshotPolicyTest|indicator/(AttachedTest|IndicatorTest)|bridge/BridgeClientTest|record/(RecordingStoreTest|SessionRecordingTest|SessionJournalTest|PackageMemoryTest|UsageMeterTest)|safety/ConfirmationGateTest|project/ShownWindowsTest|BackupRulesTest)\.kt)$")" && test -f $S && grep -q '^## Task 2' $S && ! git ls-files --error-unmatch $S >/dev/null 2>&1 && test -z "$(git log 70da43f..HEAD --format=%H -- $S)" && test -z "$(git status --porcelain --untracked-files=all | grep -v '261216-hhy-SUMMARY.md$')"</automated>
  </verify>
  <done>
- The Settings tab shows the five groups in order, with the version line last. Every choice goes through the unchanged Save bar.
- Connection rows use `ConnectionRow`, with the name and address in monospace.
- With Reconnect off, the header, Overview and notification read Disconnected, and Overview offers Reconnect.
- The Kill Switch caption follows the volume switch, and the Rules line names the chosen number of days.
- Every Unpair lands on the pairing page, through `LaunchedEffect(bound)` and the `unpairs` counter.
- The notifications switch asks once under the exemption, and otherwise opens the system page.
- ControlPanel keeps every line Unit 4 changes, and ConsentActivity has insertions only.
- The full run, the assemble and `tsc` are green, and the commits have no trailers.
- The SUMMARY has `## Task 2` and is untracked.
  </done>
</task>

<task type="auto">
  <name>Task 3: Open-source licences (assets, provenance in design/fsb/PROVENANCE.md, dialog, test against build.gradle.kts) and the docs: README Settings section, phone-capabilities limits, and the device-gap log</name>
  <files>
    $P/shell/OpenSourceLicences.kt (new)
    $P/shell/LicencesDialog.kt (new)
    $P/shell/SettingsTab.kt
    android/app/src/main/assets/licenses/apache-2.0.txt (new)
    android/app/src/main/assets/licenses/commons-lang-NOTICE.txt (new)
    android/app/src/main/assets/licenses/mit-kotpass.txt (new)
    android/app/src/main/assets/licenses/bouncycastle.txt (new)
    android/app/src/main/assets/licenses/go-re2j.txt (new)
    android/app/src/main/assets/licenses/ofl-1.1-poppins.txt (new)
    android/app/src/main/assets/licenses/mlkit-third-party-licenses.txt (new)
    design/fsb/PROVENANCE.md
    $T/shell/LicencesTest.kt (new)
    README.md
    docs/phone-capabilities.md
    android/DEVICE-GAP.md
  </files>
  <read_first>
    - RESEARCH.md:398-426 (Data and about), :427-465 (licence inventory), :466-472 (pre-existing findings), :658-678 (this task's split).
    - CONTEXT.md: D-01 group 5, D-07, answers 3, 7 and 9, and amendments 16 and 18.
    - android/app/build.gradle.kts:40-56 (the dependency block; `testImplementation` lines are not shipped).
    - $P/shell/SettingsTab.kt: run `grep -n 'Text("▽"' $P/shell/SettingsTab.kt`, then read the 30 lines around that match, including the Data and about panel above it.
    - design/fsb/PROVENANCE.md (34 lines; its sections are `##`). Unit 4 appends a `## Vault icon` section to the end of it; see `git -C /private/tmp/fsb-261216-cvu diff 7616e81 6424c86 -- design/fsb/PROVENANCE.md`. Also `head -5 design/fsb/fonts/poppins-license.txt`.
    - README.md:255-300. docs/phone-capabilities.md:20-34. android/DEVICE-GAP.md:255-278 (the last section, to follow its form).
    - $T/BackupRulesTest.kt:1-53, for the `fsb.repo.root` pattern.
  </read_first>
  <interfaces>
From Task 2, committed. Confirm with grep before use.

```kotlin
// shell/SettingsTab.kt
@Composable internal fun SettingsTab(draft: SettingsDraft, binding: Pair<Long?, Boolean>?, now: Long, change: (SettingsDraft) -> Unit)
// Its last statement is the version Text("▽" + ...). The Data and about panel is directly above it.
```

From Task 1b, for the docs only: the gate closes ordinary prompts at the Settings timeout (10, 15 or 20 s). Card-payment and capability prompts keep their own limits.

Created here:

```kotlin
// shell/OpenSourceLicences.kt
internal data class Licence(
    val name: String, val version: String, val licence: String, val notice: String,
    val textAssets: List<String>,   // file names under assets/licenses/, possibly empty
    val artifacts: List<String>,    // Maven coordinates as build.gradle.kts writes them, possibly empty
)
internal object OpenSourceLicences {
    const val TITLE = "Open-source licences"
    const val DIRECTORY = "licenses"
    fun all(hasVaultGlyph: Boolean): List<Licence>
}
// shell/LicencesDialog.kt
@Composable internal fun LicencesRow()   // the Secondary(TITLE) button plus its dialog state
```
  </interfaces>
  <tests>
    - LicencesTest (new, `$T/shell`), reading files through `fsb.repo.root`:
      1. **Build file.** Parse `android/app/build.gradle.kts` with a multiline regex anchored as `^\s*implementation\(`, with an optional `platform(`. Lines starting `testImplementation(` therefore never match. Every coordinate found appears verbatim in some entry's `artifacts` (answer 7). No entry lists a direct `group:artifact` at a version that differs from the build file.
      2. **Named entries.** Entries exist whose names contain each of: "Okio", "kotlinx.coroutines", "Kotlin standard library", "AndroidX", "Google Play services", "RE2/J", "ML Kit", "kotpass", "Bouncy Castle", "Apache Commons Lang 3", "Kotlin Xml Builder" and "Poppins".
      3. **Assets exist.** Every `textAssets` name exists under `android/app/src/main/assets/licenses/`, and every file there is named by some entry, so there are no orphans.
      4. **Exact bytes.** `ofl-1.1-poppins.txt` is byte-equal to `design/fsb/fonts/poppins-license.txt`. `mlkit-third-party-licenses.txt` has sha256 `e9b45ff61aa848676acbf17cc816b2bc3dbf9ae1b57b92ea4018bb0a44347614`.
      5. **Font Awesome** (answer 9). The Font Awesome entry is in `all(true)` and not in `all(false)`. `all(File(root, "android/app/src/main/res/drawable/ic_vault.xml").isFile)` contains it exactly when that file exists.
      6. **Provenance** (amendment 18). `design/fsb/PROVENANCE.md` has a `## Licence texts in the app` section that names every asset file.
      7. **Dialog source.** `LicencesDialog.kt` reads the glyph with `getIdentifier("ic_vault", "drawable"`, and reads assets only inside `withContext(Dispatchers.IO)`.
      8. **Settings row.** In `SettingsTab.kt`, `LicencesRow()` comes directly before the version `Text("▽"`.
  </tests>
  <action>
Implements D-01 group 5 (Open-source licences), D-07 (docs), binding answers 3, 7 and 9, and amendments 16 and 18.

1. **Assets.** Download everything into a fresh empty directory from `mktemp -d`, never into the repo. Copy only the final text files into `android/app/src/main/assets/licenses/`.
   - `mlkit-third-party-licenses.txt` (answer 3): `unzip -p` the entry `third_party_licenses.txt` from `~/.gradle/caches/modules-2/files-2.1/com.google.mlkit/barcode-scanning/17.3.0/*/barcode-scanning-17.3.0.aar`. Check that its sha256 matches the one in `<tests>`. The file is 1,147,454 bytes, ASCII, and covers 98 libraries. Research scanned it and found no forbidden word and no emoji.
   - `apache-2.0.txt`: the Apache License 2.0 text from kotpass tag 0.13.0, file `kotpass/src/main/java/org/apache/commons/lang3/LICENSE.txt`.
     - Fetch it with `gh api 'repos/keemobile/kotpass/contents/<path>?ref=0.13.0' -H 'Accept: application/vnd.github.raw'`.
     - Fetch `kotpass/src/main/kotlin/org/redundent/kotlin/xml/LICENSE.txt` the same way, and compare the two with `cmp`.
     - If they differ, add the second as `kotlin-xml-builder-LICENSE.txt`, use it in that entry, and note the extra file in the SUMMARY.
   - `commons-lang-NOTICE.txt`: `kotpass/src/main/java/org/apache/commons/lang3/NOTICE.txt` at the same tag. It begins "Apache Commons Lang / Copyright 2001-2024 The Apache Software Foundation".
   - `mit-kotpass.txt`: `LICENSE.txt` at the repo root, same tag ("Copyright (c) 2021 Denis T.").
   - `bouncycastle.txt`: the licence comment at the top of `kotpass/src/main/kotlin/app/keemobile/kotpass/cryptography/engines/Argon2Engine.kt` at that tag. It holds "Copyright (c) 2000-2021 The Legion Of The Bouncy Castle Inc. (https://www.bouncycastle.org)" and the MIT-style permission text. Remove the comment markers and keep the words unchanged.
   - `go-re2j.txt`: `gh api 'repos/google/re2j/contents/LICENSE?ref=re2j-1.9' -H 'Accept: application/vnd.github.raw'`.
   - `ofl-1.1-poppins.txt`: `cp design/fsb/fonts/poppins-license.txt`, a byte copy.
   - Before committing, scan every asset for the two-halves word, the all-packages permission and emoji, using the same commands as the verify line.
2. **Provenance** (answer 3, amendment 18). Append a `## Licence texts in the app` section at the end of `design/fsb/PROVENANCE.md`. Change no existing line. Unit 4's `## Vault icon` append to the same file is a keep-both conflict at rebase.
   - Open with one line: "The texts the app shows under Settings, Open-source licences, from `android/app/src/main/assets/licenses/`."
   - Then add a bullet per asset file: the file, its licence, its source (an AAR entry; or repo, tag and path; or the vendored file), and its sha256 from `shasum -a 256`.
   - End with a line saying `LicencesTest` checks the list in `OpenSourceLicences.kt` against the `implementation` lines of `android/app/build.gradle.kts`.
   - Do not touch `design/fsb/fonts` or `design/fsb/icons`.
3. **Versions of indirect libraries.** Run `(cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath)` with JDK 17. From the report, read the resolved versions of:
   - `kotlin-stdlib`;
   - `kotlinx-coroutines-android` or `-core`;
   - `okio`;
   - the `com.google.android.gms:play-services-*` artifacts;
   - the `com.google.mlkit` common and vision artifacts;
   - the main `androidx.lifecycle`, `androidx.savedstate`, `androidx.annotation` and `androidx.collection` artifacts.

   Use them as the versions below, and copy the report lines you used into the SUMMARY.
4. **`shell/OpenSourceLicences.kt`** (new), as in `<interfaces>`. `all(hasVaultGlyph)` returns, in this order:
   - Jetpack Compose. Artifacts: the BOM coordinate, `androidx.compose.ui:ui` and `androidx.compose.material3:material3`. Apache 2.0; "The Android Open Source Project"; `apache-2.0.txt`.
   - AndroidX Activity (`androidx.activity:activity-compose:1.13.0`).
   - AndroidX Core (`androidx.core:core-ktx:1.19.1`).
   - CameraX: the three 1.7.0 coordinates.
   - Other AndroidX libraries: the indirect ones from step 3, named with their versions in `notice`.
   - OkHttp (`com.squareup.okhttp3:okhttp:5.5.1`; "Square, Inc.").
   - Okio (resolved version; "Square, Inc.").
   - Kotlin standard library (resolved version; "JetBrains s.r.o. and Kotlin Programming Language contributors").
   - kotlinx.coroutines (resolved version; JetBrains).
   - RE2/J (`com.google.re2j:re2j:1.9`; Go licence, BSD-3-Clause style; "The Go Authors"; `go-re2j.txt`).
   - ML Kit barcode scanning (`com.google.mlkit:barcode-scanning:17.3.0`).
     - Licence: "ML Kit Terms of Service, https://developers.google.com/ml-kit/terms".
     - Notice: "Google LLC. ML Kit's own notices for the libraries it includes follow."
     - Asset: `mlkit-third-party-licenses.txt`.
   - Google Play services libraries ML Kit uses (resolved versions in `notice`; "Android Software Development Kit License, https://developer.android.com/studio/terms.html"; no asset).
   - kotpass (`app.keemobile:kotpass:0.13.0`; MIT; "Copyright (c) 2021 Denis T."; `mit-kotpass.txt`). Its `notice` names the three bundled libraries.
   - Bouncy Castle, in kotpass (Bouncy Castle Licence; `bouncycastle.txt`).
   - Apache Commons Lang 3, in kotpass (3.17.0; Apache 2.0; `commons-lang-NOTICE.txt` and `apache-2.0.txt`).
   - Kotlin Xml Builder, in kotpass (1.9.3; Apache 2.0; "redundent"; `apache-2.0.txt`, or its own file).
   - Poppins (wordmark weights 100 and 900; SIL Open Font License 1.1; "Copyright 2020 The Poppins Project Authors"; `ofl-1.1-poppins.txt`).
   - Only when `hasVaultGlyph`: Font Awesome Free 6.6.0, vault icon (CC BY 4.0; "Icon by Fonticons, Inc. https://fontawesome.com/license/free"; no asset). This task adds no Font Awesome file (answer 9).
5. **`shell/LicencesDialog.kt`** (new). `LicencesRow()` shows `Secondary(OpenSourceLicences.TITLE)`, which opens an `AlertDialog` listing each entry.
   - Each entry shows its name and version, then its licence and notice in the muted colour. A `TextButton` per text asset opens a viewer.
   - `hasVaultGlyph` is `context.resources.getIdentifier("ic_vault", "drawable", context.packageName) != 0`, remembered.
   - The viewer is a full-screen `Dialog(properties = DialogProperties(usePlatformDefaultWidth = false))` with a close button. It holds a `LazyColumn` of the asset's lines in monospace at 12 sp.
   - The lines are read with `context.assets.open("licenses/$name").bufferedReader().readLines()` inside `produceState` and `withContext(Dispatchers.IO)`, because the ML Kit file is 1.1 MB. The viewer shows "Loading." while it reads.
   - Copy is sentence case, with no emoji.
6. **`SettingsTab.kt`.** Insert the single line `LicencesRow()` at the end of the Data and about group, directly before the version `Text`. Change nothing else.
7. **Docs** (D-07).
   - README.md: after the `</details>` that closes "Inside the app" (:272), add a `<details>` block. Its summary is `<strong>Settings</strong> · appearance, connection, storage, safety, and about`, and it has one bullet per group:
     - **Appearance.** Theme, where the status pill docks, animated action highlights and tap ripples.
     - **Connection.** The name the terminal lists this phone under, its address, when the binding expires, Reconnect automatically, and Unpair this phone. Unpair keeps FSB on in Accessibility and keeps the recordings, saved logins and app memory. Remove the phone on the terminal with `pair --phone --forget`.
     - **Sessions and storage.** Record sessions, keep recordings for 7, 30 or 90 days, a 128, 256 or 512 MB limit, Delete all recordings, and Clear app memory.
     - **Agent and safety.** Volume down ×3 kills the agent, an approval timeout of 10, 15 or 20 seconds (card payments and capabilities keep their own limits), Standard (720 px) or Sharper (1080 px) agent screenshots, and the model usage is priced as.
     - **Data and about.** Reset usage metrics, notifications, Accessibility settings, open-source licences and the version.

     Then one line: "Choices wait for Save. Unpair, Delete all recordings, Clear app memory and Reset usage metrics ask once, then run at once."
   - README.md:295: the Kill switch bullet becomes "press volume down three times fast (unless that is turned off in Settings), tap ...", with the rest unchanged. Do not add or remove a Credits section; Unit 4 adds one.
   - docs/phone-capabilities.md:26: the limit cell becomes "The storage limit set in Settings (256 MB by default, or 128 or 512 MB), 30 sessions, and the retention set in Settings (30 days by default, or 7 or 90), oldest removed first".
   - docs/phone-capabilities.md:32: "reach 30 days" becomes "reach the retention set in Settings (30 days by default)". Add the sentence "Settings also offers Delete all recordings, which keeps a session being recorded." Line :25 (stills 720 px wide) stays true and is unchanged.
   - android/DEVICE-GAP.md: append a section at the end, in the file's form. It starts "On 2026-12-16, quick task 261216-hhy expanded the Settings tab ...", then summarizes what changed. Next comes "Not checked:": any phone (the S24 Ultra, a Pixel and a Samsung were not used), no emulator, and `adb` was not run. Then numbered checks to make by hand after installing a debug APK:
     1. The five groups appear in order. A change shows the Save bar, and Discard restores it.
     2. Reconnect off: stop the terminal's server.
        - The header reads Disconnected.
        - The notification reads "Disconnected. Kill stops the agent and turns FSB off.".
        - Overview shows Reconnect. Start the server and tap Reconnect, and the header reads Bound.
        - Turning the switch on while disconnected reconnects by itself.
     3. Unpair lands on the pairing page in each of three cases (amendment 16):
        - while bound, from the Settings tab;
        - after opening Rules from an app-access request notification and then going to Settings;
        - with FSB turned off in Accessibility and a binding still stored.

        In each case:
        - FSB's Accessibility state is unchanged;
        - Sessions still lists the recordings;
        - the vault still opens;
        - the terminal's `list_browsers` shows the phone under `otherDevices` until `pair --phone --forget`.
     4. Keep recordings for 7 days: a recording older than 7 days goes at once on Save.
     5. Delete all recordings during a live session: the live session keeps recording and appears afterwards.
     6. Clear app memory: the agent's memory search on the phone returns nothing, and the vault and recordings stay.
     7. Volume down ×3 off:
        - a triple press does nothing;
        - the Kill Switch and the notification's Kill still stop the agent;
        - turn it on again, and the triple press stops the agent.
     8. Approval timeout 10 s:
        - an ordinary held action's sheet closes after 10 s, and the agent receives the refusal before its 30 s wait;
        - a card payment's sheet left unanswered still ends as `vault_timed_out` at about 40 s.
     9. Screenshot detail:
        - Sharper: an agent screenshot is 1080 px on its short edge in portrait;
        - Standard in landscape: the screenshot is 1560x720;
        - Overview's screenshot tokens change accordingly.
     10. Price as a model: new calls are priced at it, and earlier days are unchanged.
     11. Reset usage metrics: Overview reads zero, and Price as stays.
     12. Notifications never asked, with FSB on: the system dialog shows, and the agent is not stopped. Afterwards the switch opens the app's notification settings.
     13. Open-source licences: the list opens, and the ML Kit text scrolls to its end.

     Do not run any of them.
8. **Commits and SUMMARY.**
   - Commit the code, assets, provenance and test as `feat(quick-261216-hhy): ...`.
   - Commit the README, docs and DEVICE-GAP as `docs(quick-261216-hhy): ...`.
   - In the SUMMARY, append `## Task 3` with: commits, files, test counts, each asset's sha256, the dependency-report lines used, and whether the Kotlin Xml Builder licence matched Apache 2.0. Also note that the README Credits section and the PROVENANCE `## Vault icon` section from Unit 4 stay when both units land.
  </action>
  <verify>
    <automated>cd /private/tmp/fsb-261216-hhy && export JAVA_HOME=$(/usr/libexec/java_home -v 17) && export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" && P=android/app/src/main/java/com/fullselfbrowsing/phone && T=android/app/src/test/java/com/fullselfbrowsing/phone && A=android/app/src/main/assets/licenses && S=.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md && R=android/app/build/test-results/testDebugUnitTest && (cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks) && (cd vendor/fsb/mcp && npx tsc --noEmit -p .) && test -f "$R/TEST-com.fullselfbrowsing.phone.shell.LicencesTest.xml" && grep -q 'build.gradle.kts' $T/shell/LicencesTest.kt && test "$(shasum -a 256 $A/mlkit-third-party-licenses.txt | cut -d' ' -f1)" = e9b45ff61aa848676acbf17cc816b2bc3dbf9ae1b57b92ea4018bb0a44347614 && cmp -s $A/ofl-1.1-poppins.txt design/fsb/fonts/poppins-license.txt && grep -q '^## Licence texts in the app' design/fsb/PROVENANCE.md && for f in apache-2.0.txt commons-lang-NOTICE.txt mit-kotpass.txt bouncycastle.txt go-re2j.txt mlkit-third-party-licenses.txt ofl-1.1-poppins.txt; do test -s $A/$f || exit 1; sed -n '/^## Licence texts in the app/,$p' design/fsb/PROVENANCE.md | grep -q "$f" || exit 1; done && test -z "$(git diff 70da43f -- design/fsb/PROVENANCE.md | grep '^-[^-]')" && grep -q 'LicencesRow()' $P/shell/SettingsTab.kt && grep -q 'fun all(hasVaultGlyph: Boolean)' $P/shell/OpenSourceLicences.kt && grep -q '<strong>Settings</strong>' README.md && grep -q 'unless that is turned off in Settings' README.md && grep -q 'retention set in Settings' docs/phone-capabilities.md && grep -q '261216-hhy' android/DEVICE-GAP.md && grep -qi 'with FSB turned off in Accessibility' android/DEVICE-GAP.md && test "$(git diff 70da43f -- README.md | grep -c '^-[^-]')" -le 1 && git log 70da43f..HEAD --format=%s | grep -q '^docs(quick-261216-hhy): ' && test "$(git diff 70da43f -- . ':!.planning' | grep -c "data""Sync")" = 0 && test "$(git diff 70da43f -- . ':!.planning' | grep -c "QUERY_""ALL_""PACKAGES")" = 0 && git diff 70da43f -- . ':!.planning' | grep '^+' | perl -CSD -ne 'BEGIN{$h=0} $h=1 if /[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/; END{exit $h}' && ! git log 70da43f..HEAD --format=%B | grep -qi 'co-authored-by' && test -z "$(git log 70da43f..HEAD --format='%(trailers:only)' | tr -d '[:space:]')" && test -z "$(git log 70da43f..HEAD --format=%s | grep -vE '^(feat|fix|test|docs)\(quick-261216-hhy\): ')" && git diff --quiet 70da43f -- $P/indicator/OverlayBadge.kt vendor/fsb/mcp android/app/build.gradle.kts $P/shell/ProductUi.kt $P/vault design/fsb/fonts design/fsb/icons && test -z "$(git diff --name-only 70da43f -- "$P/shell/Vault*" $P/shell/PinBoxes.kt $P/shell/AppIcons.kt android/app/src/main/res/drawable)" && test -z "$(git diff --name-only 70da43f..HEAD -- . ':!.planning' | grep -vE "^($P/(shell/(PhoneSettings|HandsetState|SettingsActions|ConfirmationActivity|SettingsTab|SettingsCopy|ControlPanel|OverviewCopy|PlaybackCopy|NotificationAsk|ShellScreen|ConsentActivity|OpenSourceLicences|LicencesDialog)|bridge/BridgeClient|record/(RecordingStore|SessionRecording|SessionJournal|PackageMemory|UsageMeter)|safety/ConfirmationGate|act/(ScreenshotPolicy|ScreenshotGrab)|indicator/(Attached|AgentNotifier)|PhoneAccessibilityService)\.kt|android/app/src/main/res/xml/(backup_rules|data_extraction_rules)\.xml|$A/[A-Za-z0-9.-]+\.txt|design/fsb/PROVENANCE\.md|README\.md|docs/phone-capabilities\.md|android/DEVICE-GAP\.md|$T/(shell/(PhoneSettingsTest|HandsetStateTest|PhoneDesignTest|SettingsActionsTest|SettingsWiringTest|SettingsCopyTest|RecordingPlayerTest|ShellScreenTest|NotificationAskTest|OverviewCopyTest|LicencesTest)|act/ScreenshotPolicyTest|indicator/(AttachedTest|IndicatorTest)|bridge/BridgeClientTest|record/(RecordingStoreTest|SessionRecordingTest|SessionJournalTest|PackageMemoryTest|UsageMeterTest)|safety/ConfirmationGateTest|project/ShownWindowsTest|BackupRulesTest)\.kt)$")" && test -f $S && grep -q '^## Task 1a' $S && grep -q '^## Task 1b' $S && grep -q '^## Task 2' $S && grep -q '^## Task 3' $S && ! git ls-files --error-unmatch $S >/dev/null 2>&1 && test -z "$(git log 70da43f..HEAD --format=%H -- $S)" && test -z "$(git status --porcelain --untracked-files=all | grep -v '261216-hhy-SUMMARY.md$')"</automated>
  </verify>
  <done>
- Settings ends with Open-source licences, then the version.
- The dialog lists every shipped component, matching the `implementation` lines of build.gradle.kts, plus kotpass's three bundled libraries. It shows each licence text from the app's assets, including the 1.1 MB ML Kit notices.
- Font Awesome is listed exactly when the vault glyph exists, and this task adds no Font Awesome file.
- Provenance is a new `## Licence texts in the app` section appended to `design/fsb/PROVENANCE.md`. `design/fsb/fonts` and `design/fsb/icons` are untouched.
- The README has the Settings section and the volume qualifier, and the capabilities doc names the configurable limits.
- DEVICE-GAP has the dated section with its unrun checks, including Unpair after a Rules request and with FSB off.
- The full run, the assemble and `tsc` are green, and the commits have no trailers.
- The SUMMARY has all four task sections and stays untracked.
  </done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Owner's tap on the Settings tab -> service state | A setting or action changes what the accessibility service does while an agent may be connected |
| Agent (over the bridge) -> phone | Agent requests keep arriving while Settings is open; the approval gate and the open-ask exemption decide what may act |
| Prefs file on disk -> PhoneSettings.read | A value from disk (an old build, a restore, a tampered file) is input |
| App data -> cloud backup and device transfer | Prefs files can leave the phone unless excluded |
| Gradle cache and GitHub -> licence assets | Downloaded third-party text enters the APK |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-hhy-01 | Elevation of privilege / Denial of service | `PhoneAccessibilityService.unpair()`, `SettingsActions.unpair` | mitigate | Unpair uses the new non-terminal `BridgeClient.unbind()`, never `shutDown()` or `stopAgent()`. Its body never calls `disableSelf`, `stopSelf`, `stopForeground`, `stills.halt`, `selfDisabled`, `vault.`, `recordings.`, `memory.` or `UsageMeter`, and SettingsWiringTest asserts each absence. SettingsActionsTest proves, offline, that only the `secret=` line and the pending pair go, and that the vault file, recordings, journal, memory and usage are byte-identical. Nothing is ever deleted; `closeSession()` writes the open session's row as partial. BridgeClientTest proves the client pairs again after `unbind()`. The `unpairs` counter lands every Unpair on the pairing page, so the owner never sees a panel that still looks paired. |
| T-hhy-02 | Tampering / Information disclosure | `SettingsActions.deleteAllRecordings`, `clearAppMemory`, `resetUsage` | mitigate | Each action reaches exactly one store: the journal plus `RecordingStore.deleteAll`, `PackageMemory.clear`, or `UsageMeter.reset`. SettingsActionsTest seeds every other store with sentinel files and asserts they are untouched. Reset keeps `PRICE_AS`. Delete all never removes the session in progress: the journal keeps `active` and `openId`, and the store protects `unsaved` under the sweep's lock (SessionRecordingTest, SessionJournalTest). |
| T-hhy-03 | Elevation of privilege | `ConfirmationGate` approval window | mitigate | Ordinary prompts:<br>- `TIMEOUT_MS` is 20_000. The chosen 10, 15 or 20 s is captured at `open()` and clamped to `TIMEOUT_MS`.<br>- So the gate never outlives the server's 30 s wait (`manual.ts:185`), and a Save during a prompt cannot extend it.<br><br>`use_payment_method` and `invoke_capability`:<br>- They keep `OWN_DEADLINE_MS` = 40_000.<br>- Their controllers' own timers fire first: 40 s counted from before the prompt opens, and 35 s. Each closes its prompt with its own result (`vault_timed_out` for a card) under the server's 42 s and 40 s waits (amendment 17).<br><br>Tests:<br>- PhoneSettingsTest and SettingsWiringTest parse `manual.ts` and the controllers' sources and assert the margins.<br>- ConfirmationGateTest covers the clamp, the per-prompt capture and the two own deadlines. |
| T-hhy-04 | Elevation of privilege | Notifications switch -> permission controller in front while the service runs | mitigate | `askForNotificationsFromSettings()` sets `notificationAskOpenedAt` before `notificationAsk.launch` and clears it if the launch fails. `awaitingNotificationPermission` therefore exempts FSB's own ask from the blocked-app stop, and `deviceUiVisible()` refuses agent requests while the ask is open (capped by `NotificationAsk.OPEN_MS`). NotificationAskTest pins the order. The `ASKED_KEY` flag makes it a single ask, not a prompt on every use. |
| T-hhy-05 | Denial of service (of a safety control) | Volume down x3 switch | mitigate | Off removes only the MediaSession (`Attached.apply(false)`). The Kill Switch button and the notification's Kill action do not read the setting: `KillSwitchButton` keeps `Button(stop,`, and the notifier is unchanged apart from the state word (ShellScreenTest pins). When off, the caption drops the volume sentence, so the owner is not told about a path that does not exist. |
| T-hhy-06 | Information disclosure | Connection rows | mitigate | Rows show only the terminal name derived from the device id, the transport, and the dial address, through `ConnectionRow`. `SettingsTab.kt` never calls `readSecret` or `readFingerprint` (a source pin and a verify grep). Whether a secret exists arrives as the Overview's existing boolean. |
| T-hhy-07 | Information disclosure | `phone-settings.xml` in backup or transfer | mitigate | Excluded in `backup_rules.xml` and in both sections of `data_extraction_rules.xml`. BackupRulesTest checks it by name, from `PhoneSettings.PREFS`. |
| T-hhy-08 | Tampering | Stored setting values | mitigate | `PhoneSettings.read` maps anything outside the offered choices to the default (PhoneSettingsTest), and the gate clamps on its own. A crafted prefs file cannot set a 10-minute approval window or a 100 GB store. |
| T-hhy-09 | Denial of service | Reconnect automatically off | accept | The owner's choice. The phone shows it (Disconnected in the header, Overview and notification) and offers Reconnect. The first connect when the service starts still happens (answer 10). |
| T-hhy-10 | Tampering | Licence assets from the cache and GitHub | mitigate | Plain text only, fetched into temp directories and then copied. The ML Kit file is pinned by sha256 in LicencesTest and in the `design/fsb/PROVENANCE.md` section. Poppins is byte-compared to the vendored file. The diff gates scan every asset for the forbidden needles and emoji. |
| T-hhy-SC | Tampering | npm/pip/cargo/Gradle installs | accept | No package is added or upgraded. `android/app/build.gradle.kts` and `vendor/fsb/mcp` are gated as unchanged with `git diff --quiet`. |
</threat_model>

<verification>
After Task 3, run from `/private/tmp/fsb-261216-hhy` with JDK 17:
- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` is green. This covers `check-forbidden.mjs` and every suite, including the new PhoneSettingsTest, HandsetStateTest, SettingsActionsTest, SettingsWiringTest, ScreenshotPolicyTest, AttachedTest, SettingsCopyTest and LicencesTest.
- `cd vendor/fsb/mcp && npx tsc --noEmit -p .` is clean. `git diff --quiet 70da43f -- vendor/fsb/mcp` holds, so no `node --test` run is due.
- Each task's verify line runs these gates against `70da43f`:
  - no "data""Sync" and no "QUERY_""ALL_""PACKAGES" in the diff;
  - no emoji added;
  - no Co-Authored-By and no trailer of any kind;
  - every subject matches `(feat|fix|test|docs)(quick-261216-hhy)`;
  - untouched: `OverlayBadge.kt`, `ProductUi.kt`, `vault/`, `Vault*`, `PinBoxes.kt`, `AppIcons.kt`, `res/drawable`, `design/fsb/fonts`, `design/fsb/icons`, `build.gradle.kts` and `vendor/fsb/mcp`;
  - only planned paths committed;
  - the SUMMARY exists, has its task sections, and was never committed;
  - nothing else is left uncommitted.
- Each verify line also proves content and wiring with greps for the key links:
  - the reconnect, retention and gate suppliers;
  - the listener pair;
  - the `unpairs` consumption;
  - `ConnectionRow`;
  - the Disconnected and Reconnect wiring;
  - the test files that hold each behaviour.
- Unit 4 rebase check: `git diff 70da43f -- android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt` removes none of the lines Unit 4 changes. `ConsentActivity.kt` has insertions only. `design/fsb/PROVENANCE.md` is append-only.
</verification>

<success_criteria>
- The Settings tab has the five groups in the D-01 order, with every item D-01 names, and the version line last.
- Each choice is saved only through the draft and the Save bar. Each action confirms once, runs at once, and reports its outcome (D-02).
- The plumbing does what each setting says:
  - Reconnect off skips the retry and offers Reconnect.
  - Unpair leaves FSB on and the data in place, and always lands on the pairing page.
  - Retention and storage reach the store at each sweep.
  - Volume off holds no MediaSession.
  - Ordinary approvals are per prompt and at most 20 s. Card and capability prompts keep their own deadlines.
  - The screenshot's short edge is 720 or 1080, with no upscale.
  - Price as reaches the meter for calls from now on.
  - The notifications ask reuses the exemption.
- These hold and are tested or met:
  - D-05 holds and is tested;
  - D-06's named tests exist;
  - D-07's README paragraph and DEVICE-GAP section exist;
  - D-08's gates pass;
  - D-03's Unit 4 boundaries hold.
- Licences:
  - the licence list matches the `implementation` lines of `build.gradle.kts` and names kotpass's bundled libraries;
  - ML Kit's notices ship as an asset, with provenance in `design/fsb/PROVENANCE.md`;
  - Font Awesome appears only with the glyph.
- SUMMARY.md, uncommitted, records:
  - the approval-gate fix: 60 s to at most 20 s for ordinary prompts, with 40 s own deadlines for card and capability prompts;
  - the unfixed 2 s retry bug;
  - the backup premise;
  - the landscape capture change;
  - the storage and retention cap notes;
  - the grey Disconnected dot.
</success_criteria>

<source_audit>
| Source | Item | Covered by |
|--------|------|------------|
| GOAL | Settings grows into five groups | Task 2 (UI), Tasks 1a and 1b (plumbing), Task 3 (licences) |
| D-01.1 | Appearance controls unchanged in behaviour | Task 2 step 4 |
| D-01.2 | Paired terminal and address, Binding expires, Reconnect automatically, Unpair | 1a step 2; 1b steps 1, 5, 6, 7; Task 2 steps 1, 4, 6 |
| D-01.3 | Record sessions, 7/30/90 days, 128/256/512 MB, Delete all, Clear app memory, Rules N days | 1a steps 1, 3; 1b steps 5-7; Task 2 steps 4, 5 |
| D-01.4 | Volume x3 switch, approval timeout, screenshot detail, Price as | 1a steps 1, 4; 1b steps 2-6; Task 2 step 4 |
| D-01.5 | Reset usage, Notifications, Accessibility settings, licences, version last | 1a step 4; 1b step 7; Task 2 steps 4, 6; Task 3 steps 1-6 |
| D-02 | PhoneSettings beside PhoneAppearance, draft and Save bar, actions with confirm and outcome, backup exclusion | 1a steps 1, 5; Task 2 steps 4, 5 |
| D-03 | SettingsTab.kt, ControlPanel touched only where listed, no Vault/PinBoxes | hard_rules; Task 2 step 5; verify gates |
| D-04 | Copy | Task 2 step 1, SettingsCopyTest |
| D-05 | Unpair, Clear memory and Delete all safety | 1a step 3; 1b steps 6, 7; SettingsActionsTest; SettingsWiringTest; T-hhy-01/02 |
| D-06 | Named tests | 1a, 1b and Task 2 `<tests>` |
| D-07 | README paragraph, DEVICE-GAP section | Task 3 step 7 |
| D-08 | Commit, word, emoji, OverlayBadge, add -A, no phone, --rerun-tasks | hard_rules; every verify |
| D-09 | Self-contained tasks, one executor each | this plan (four tasks per amendment 15) |
| Answer 1 | 10/15/20 s, default 20, test against manual.ts, SUMMARY note | 1a step 1 (PhoneSettingsTest); 1b steps 2, 8 (SettingsWiringTest) |
| Answer 2 | Delete all removes rows, never the live session | 1a step 3; 1b step 6 |
| Answer 3 | ML Kit notices as an asset with provenance | Task 3 steps 1, 2 |
| Answer 4 | Terminal's name; Unpair confirm names `pair --phone --forget` | Task 2 step 1 |
| Answer 5 | "Applies to calls from now on." | Task 2 step 1 |
| Answer 6 | Short edge, no upscale, agent only, "about twice the tokens..." copy | 1b step 3; Task 2 step 1 |
| Answer 7 | RE2/J, coroutines, indirect AndroidX and Play services, kotpass bundles, test vs build file | Task 3 steps 3, 4, LicencesTest |
| Answer 8 | Disconnected in header and notification; Overview line and Reconnect | Task 2 steps 2, 3, 5 |
| Answer 9 | Font Awesome only with ic_vault.xml; no FA files | Task 3 step 4, LicencesTest, verify |
| Answer 10 | Reconnect off only after a drop | 1b step 1 |
| Answer 11 | 2 s retry bug left, recorded | 1b steps 1, 8 |
| Answer 12 | `BridgeClient.unbind()`; `LaunchedEffect(bound)` | 1b step 1; Task 2 step 6 |
| Answer 13 | Exclude phone-settings | 1a step 5 |
| Amendment 15 | Four tasks: 1a, 1b, 2, 3; 1b pins in SettingsWiringTest | this plan; 1b `<tests>` |
| Amendment 16 | `unpairs` counter; Shell() consumes it; Unpair always lands on pairing | 1a step 2; 1b step 7 (SettingsActionsTest); Task 2 step 6 (ShellScreenTest); Task 3 step 7 (DEVICE-GAP check 3) |
| Amendment 17 | Card and capability prompts keep a 40 s own deadline; hint claims no single wait | 1b step 2, ConfirmationGateTest, SettingsWiringTest; Task 2 step 1; T-hhy-03 |
| Amendment 18 | Provenance section in design/fsb/PROVENANCE.md; narrowed gate | Task 3 step 2, verify |
| Amendment 19 | Private `ConnectionRow` in monospace; ProductUi untouched; grey dot | Task 2 steps 3, 4, SettingsCopyTest |
| RESEARCH | Pre-existing findings 1-4 | 1a step 6; 1b step 8 (SUMMARY); 1b steps 2, 3 (fixes) |
| RESEARCH | Pitfalls 1-10 | 1a step 3; 1b steps 1, 2, 5, 6; Task 2 steps 4-6; hard_rules |
</source_audit>

<output>
Task 1a creates `.planning/quick/261216-hhy-expand-the-control-panel-settings-into-f/261216-hhy-SUMMARY.md` with `## For the owner` and `## Task 1a`. Tasks 1b, 2 and 3 add their bullets under `## For the owner` and append `## Task 1b`, `## Task 2` and `## Task 3`. The file stays uncommitted; the orchestrator commits planning docs.
</output>
