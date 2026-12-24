# Quick task 261216-pn4: every app Auto out of the box, no blocked apps

Unit A of the owner's plan of 2026-12-16, "Auto out of the box, fills without a fingerprint, and the approval sheet without Stop". The plan file is `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/attachments/NLE2Z0/plan.md` (read it whole; this task is its section "Unit A"). Unit B (`261216-pn6`, fills without a fingerprint) is being built at the same time in `/private/tmp/fsb-261216-pn6`. Do not do Unit B's work here.

**Gathered:** 2026-12-16
**Status:** Ready for research and planning
**Worktree:** `/private/tmp/fsb-261216-pn4`, branch `quick-261216-pn4`, based on bilbao `e65dc51`. All work and every command run there, never in the bilbao tree.

## The ask (owner, 2026-12-16, verbatim)

- "default everything to auto instead of off (no blocked apps)"
- "out of box"

This replaces the 261216-600 decision that sensitive no-go apps start Off and that the permission controller and the package installer stay locked as Blocked. It also answers the open notification-shade question: there is no separate task, because nothing is Off unless the owner sets it.

## Today (e65dc51)

- The default for new apps is already Auto.
- `NoGoList` apps (bank, wallet and payment name fragments, Messages, Gmail, Authenticator, 1Password, LastPass, Fit, YouTube Kids, Family Link) start Off (`safety/AppAccess.kt` `modeOf`, about :80-85). While Off they answer `no_go`, and `no_go` in front stops the agent (the service's window-state stop, `PhoneAccessibilityService.kt` about :651-662: `selfDisabled = true`, `stopAgent("A blocked app came to the front.")`, which revokes the pairing and turns Accessibility off).
- The permission controller and the package installer are locked as Blocked (`NoGoList.locked`, `AppAccess.locked`, :75, :324, :455) and are never switchable.
- Tapping Pay, Buy, Place order, Install or Allow already raises the approval sheet on its own (`safety/EffectClassifier.kt` about :16-38).

## Decisions (binding)

- **D-01. Every app is Auto out of the box.**
  - `AppAccess.modeOf` stops forcing `NoGoList` apps to Off. They follow the policy default, which is Auto.
  - An app the owner explicitly set to Off or Ask keeps that mode. Do not migrate or rewrite stored modes.
- **D-02. No blocked apps.**
  - `locked()` and the locked set go from `AppAccess` and `NoGoList` (:75, :324, :455 and their callers).
  - The permission controller and the package installer become plain rows, Auto by default, switchable like any app.
  - Keep `NEVER_DEFAULT` (System UI, `android`, the intent resolver) and the home-app and keyboard rules exactly as they are. Those are not "blocked apps".
- **D-03. Off and Ask only refuse.**
  - `refusal()` answers `app_off` for Off and `app_ask` for Ask, for every app, sensitive or not. It never answers `no_go`.
  - Off never stops the agent and never sets `selfDisabled`.
  - The Ask queue (refusal words, the Pending request row, the notification's Grant and Deny, Grant only by a real owner touch during a live session) stays as 261216-600 built it.
- **D-04. The Sensitive badge stays, as a hint only.**
  - `NoGoList` becomes the badge list only. Drop the `permissioncontroller` and `packageinstaller` suffixes and their exact entries.
  - Keep the bank, wallet and payment name fragments and the named apps for the badge.
  - `AppAccess.sensitive()` stays for the badge. Rename `refuses` if a clearer name helps (for example `sensitive`), and update every caller.
- **D-05. Remove the stops that only existed for `no_go`.**
  - The window-state stop goes (`PhoneAccessibilityService.kt` about :651-662), with its permission-controller exemption (:655-656). Keep the line before it that suppresses the badge.
  - The `no_go` branches in `SafetySupervisor.decide` (about :57-62, :79-83), `dispatchObservation` (about :1174-1190) and `client.onRefusal` (about :313-322) become dead. Remove them.
  - Keep the `no_go` entry in `act/ResultWords.kt`, so its words stay defined for any older server or recording that names it.
  - Do not change these stops: locked phone, pairing lost, Advanced Protection, injection, Kill, the volume chord, Kill Switch.
- **D-06. A banking app can hold a saved login.** `vault/VaultEntryRules.appAllowed` refuses only apps that are Off or Ask. It no longer refuses `NoGoList` apps. This is the only vault file this task touches. Leave every other `vault/*` and `shell/Vault*` file to Unit B.
- **D-07. Rules tab** (`shell/ControlPanel.kt` about :402-438, `shell/RulesCopy.kt`):
  - No locked rows, no "always blocked".
  - The default card's hint drops "Sensitive apps start Off…" and "always blocked".
  - The Sensitive badge stays.
- **D-08. Wording.** Each of these says that nothing is kept from the agent out of the box, only the apps the owner sets to Off or Ask:
  - The Overview "Kept from the agent" summary (`ControlPanel.kt` about :58-59, `blockedSummary`).
  - `ConsentCopy.allowedPackages`.
  - The Stopped page reason "a blocked app comes to the front" (`ConsentActivity.kt` about :171), and `PlaybackCopy`.
  - The phone prompt sentence in `vendor/fsb/mcp/src/phone/phone-prompts.ts:5`.
- **D-09. `NotificationAsk`.** Keep the runtime notification request. Remove only the logic that existed because the permission dialog was blocked (for example `ConsentActivity.awaitingNotificationPermission` and `PairScanActivity.awaitingCameraPermission` used as exemptions from the no-go stop), and only where research or review proves it has no other use. If a flag still guards something else (the touch-pause exemption, a test), keep it.
- **D-10. Tests.**
  - Update: `AppAccessTest`, `SafetySupervisorTest`, `AccessSitesTest`, `AdaptedToolsTest`, `ActionReviewTest`, `PerceptionTest`, `ProjectorTest`, `ProjectorReviewTest`, `VaultEntryRulesTest`, `RulesCopyTest`, `ConsentShellTest`, `ShellScreenTest`, `NotificationAskTest`, and any other test that pins the old behaviour.
  - New cases: Gmail, Messages and a bank app are Auto out of the box; the permission controller and the package installer are plain Auto rows and switchable; Off answers `app_off` and never sets `selfDisabled`; a sensitive app set to Off answers `app_off`, not `no_go`; nothing in the service stops the agent when an Off app comes to the front.
  - Server: if `phone-prompts.ts` changes, update or add the `node --test` case that pins its sentence.
- **D-11. Docs.** Add a dated note to each rather than deleting history:
  - README :304.
  - `.planning/REQUIREMENTS.md` TS-NOGO :54, TS-SCREENSHOT :46, TS-SELF-DISABLE :55 and TOOL-A11 :171.
  - `.planning/PROJECT.md` :23 and :64.
  - `docs/phone-capabilities.md` :28 and `docs/android-distribution.md` :143.
  - `android/DEVICE-GAP.md`: a new dated section for this task, with checks 10 and 11 of 261216-600 marked superseded.
  - State one known limit, once: an app set to Off or Ask can still show its notifications to the agent through the notification shade.
  - Line numbers are from e65dc51 and may have moved; find the passage by its words.

## Claude's discretion

- Whether `NoGoList` keeps its name or becomes something like `SensitiveApps`. A rename must keep the file count small and the diff reviewable.
- How to word the copy, within D-08: short, sentence case, no emoji, FSB's control-panel wording where FSB has the same idea.
- Whether a constant such as `AppAccess.NO_GO` stays (for `ResultWords` and old-record words) or goes, as long as nothing produces `no_go` from app access.

## Overlap with other work

- Unit B (`/private/tmp/fsb-261216-pn6`) also edits `PhoneAccessibilityService.kt` (the touch-interaction region just above the window-state stop, and vault wiring), README, REQUIREMENTS, PROJECT.md and DEVICE-GAP. Keep this task's edits to its own regions and passages. Whichever lands second rebases.
- Another chat's quick task 261216-j18 (protected sessions that wake the phone) is in flight in `/private/tmp/fsb-261216-j18`. Do not touch that worktree.

## Rules for every commit

- Messages: `feat|fix|test|docs(quick-261216-pn4): <plain sentence>`.
- No Co-Authored-By or any other trailer, ever.
- Never write the substring made of "data" followed by "Sync". No emoji anywhere. No QUERY_ALL_PACKAGES.
- Do not touch `indicator/OverlayBadge.kt`.
- Never `git add -A` or `git add .`; stage named paths.
- Nothing is run on a phone. No adb, no install.
- Gradle can report the test task as up to date when only files the tests read from the repo change. Use `--rerun-tasks` for any run you rely on.

## Verification commands

- `cd /private/tmp/fsb-261216-pn4/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: 0 failures.
- The forbidden scan the build or tests already run must stay clean.
- `cd /private/tmp/fsb-261216-pn4/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .`

## Amendments after research (orchestrator, 2026-12-16; binding)

- **A-01, replaces the second sentence of D-06.** `VaultEntryRules.appAllowed` stops refusing on app access at all. Today it refuses only `no_go` (261216-600 chose "only no_go blocks a save, so an app switched to Ask or Auto can be saved", `261216-600-PLAN.md:636`), and `no_go` no longer exists. So a banking app can hold a saved login, and an app set to Off or Ask can still hold one as 600 allowed. Fills there are still refused through `VaultController.accessCode` (`app_off`, `app_ask`). The plan's sentence "It refuses only apps that are Off or Ask" misdescribed today's rule. Do not add a new Off or Ask restriction; the owner is told in the report. DEVICE-GAP check 14 of 261216-cvu changes only in that a sensitive app now appears in the picker.
- **A-02, the two system screens are switchable rows.** The permission controller and the package installer have no launcher entry. Keep a fixed row for each screen where the locked row is today. Make it switchable like any other row, Auto by default. Setting a mode writes it for every known package name of that screen (the `com.android.*` and `com.google.android.*` variants), and reading it shows the mode of whichever is installed or stored. Do not add QUERY_ALL_PACKAGES. Use only package visibility the manifest already declares, or add explicit `<queries><package>` entries.
- **A-03, the safety net for those two screens (research Section 5).**
  - Add `EffectClassifier.systemScreen(packageName)`: `PermissionGrant` for a package ending in `.permissioncontroller`, `Install` for one ending in `.packageinstaller`, null otherwise.
  - `SafetySupervisor.decide` uses it, so any acting tap there raises the approval sheet: Allow, "While using the app", "Only this time", Install, Update, Update anyway, the uninstall OK, and the rest.
  - Reads, `capture_screenshot`, scrolls, `back` and the tools that only leave the app are not gated.
  - The owner's Allow and Install verification step depends on this.
- **A-04.** Keep both permission-ask flags (`ConsentActivity.awaitingNotificationPermission`, `PairScanActivity.awaitingCameraPermission`): they still feed `deviceUiVisible()`. Remove only the window-state exemption. Keep `NotificationAsk.due`'s service-off guard (research recommendation).
- **A-05.** Keep `AppAccess.NO_GO`, `ACCESS_CODES`, the "blocked" audit word and the `blocked_app` recording-slate value: they are stored or read by old records. Only their production goes.
- **A-06, the j18 overlap.** `dispatchObservation` around :1182 is a known text conflict with j18's `lockStops()` rewrite. Keep this task's change there minimal: delete the `no_go` branch only. The orchestrator resolves the rebase at landing.
