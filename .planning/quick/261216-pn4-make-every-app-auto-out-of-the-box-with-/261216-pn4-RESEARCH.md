# Quick Task 261216-pn4: every app Auto out of the box, no blocked apps - Research

**Researched:** 2026-12-16
**Domain:** Per-app access model, safety stops, Rules tab copy, approval-sheet classifier (Kotlin app), one server prompt
**Confidence:** HIGH (every claim below was read in the worktree at `e65dc51`, except the platform button strings, which are cited from AOSP)

## Summary

Today `no_go` comes from one function: `AppAccess.refusal` (`safety/AppAccess.kt:90` for the two locked system screens, `:94` for a `NoGoList` app at Off). With D-01 to D-03 applied there, no production path produces `no_go`. That makes every `== NO_GO` comparison in the app dead: the 2 supervisor branches, the 3 service stops, 2 capability checks, 1 capability mapping, the vault save rule and the vault access mapping. `SafetySupervisor` is built in production with the default `access = AppAccess::answer` (`PhoneAccessibilityService.kt:115`). Nothing on the server, in recordings, in triggers or in the bridge produces `no_go`.

The two permission-ask flags (`ConsentActivity.awaitingNotificationPermission`, `PairScanActivity.awaitingCameraPermission`) have a second use that must stay: `deviceUiVisible()` (`PhoneAccessibilityService.kt:1330-1333`). It refuses the agent and hides the screen while FSB's own permission dialog is up. Only the exemption at `:654-656` goes.

**There is a safety gap the planner must close.** "Install" and "Allow" do raise the sheet. On the permission controller, "While using the app", "Only this time" and "Ask every time" classify as `Ordinary`. On the package installer, "Update", "Update anyway", "OK" (the uninstall confirm) and "Archive" do too. So once these screens are unblocked, the agent could grant camera, microphone or location, update an app, or uninstall one with no sheet.

**Primary recommendation:** Do the work in three tasks.
1. The access model and the stops, plus a package rule that makes a touch in `*.permissioncontroller` or `*.packageinstaller` raise the sheet.
2. The Rules tab, the copy and the server prompt.
3. Dated doc notes.

Keep `AppAccess.NO_GO`, `ACCESS_CODES` and `consentFor(NO_GO) = "blocked"`, so `VaultController` (Unit B's file) and old audit rows need no edit.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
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

### Claude's Discretion
- Whether `NoGoList` keeps its name or becomes something like `SensitiveApps`. A rename must keep the file count small and the diff reviewable.
- How to word the copy, within D-08: short, sentence case, no emoji, FSB's control-panel wording where FSB has the same idea.
- Whether a constant such as `AppAccess.NO_GO` stays (for `ResultWords` and old-record words) or goes, as long as nothing produces `no_go` from app access.

### Deferred Ideas (OUT OF SCOPE)
- Unit B (`261216-pn6`, fills without a fingerprint): `VaultKeyWrap`, `VaultController`, `VaultActivity`, `ConfirmationActivity`'s Stop, `vault_update_pending`. Do not do it here.
- Anything in `/private/tmp/fsb-261216-j18` (protected sessions).
</user_constraints>

## Project Constraints (from CLAUDE.md and CONTEXT rules)

- Commit messages: `feat|fix|test|docs(quick-261216-pn4): <plain sentence>`. No Co-Authored-By or any other trailer, ever. Stage named paths only. Never `git add -A` or `git add .`.
- No emoji anywhere. Sentence case in UI copy.
- Never write the forbidden foreground-service substring (the word "data" joined to "Sync"). No `QUERY_ALL_PACKAGES`. The `checkForbidden` Gradle task (`android/check-forbidden.mjs`) runs before `testDebugUnitTest`.
- Do not touch `indicator/OverlayBadge.kt`. No adb, no install, nothing run on a phone.
- Tests sit beside the code: JUnit 4 in `android/app/src/test`, `node --test` in `vendor/fsb/mcp/test`. No TDD gate.
- Use `--rerun-tasks` for any Gradle run you rely on, because source-reading tests can be reported up to date.

## Architectural Responsibility Map

| Capability | Primary tier | Secondary | Rationale |
|---|---|---|---|
| Per-app mode answer (`refusal`, `modeOf`) | App: `safety/AppAccess.kt` | Rules tab UI | One pure function decides; every site reads it |
| Stops (lock, pairing, Advanced Protection, injection) | App: `SafetySupervisor`, service | `BridgeClient.onRefusal` | Unchanged except removing `no_go` |
| Approval sheet trigger | App: `EffectClassifier` + `SafetySupervisor.decide` | `ConfirmationGate` | Must cover the two system screens once they are unblocked |
| Agent-facing words | App: `act/ResultWords.kt`; server: `phone-prompts.ts` | `phone-refusal-words.test.ts` | The server prints the phone's words |
| Owner-facing copy | App: `shell/*Copy.kt`, `ControlPanel.kt`, `ConsentActivity.kt` | README, docs | — |

## 1. Change map

### Core model

| Site (e65dc51) | Today | Becomes |
|---|---|---|
| `safety/NoGoList.kt:5` `systemSuffixes`, `:7-10` four system exact entries | Feed `refuses` and `locked` | Delete (D-04) |
| `NoGoList.kt:23-27` `refuses` | Exact or suffix or fragment | Fragments plus named apps only. Recommend renaming the object to `SensitiveApps` (file `SensitiveApps.kt`) and `refuses` to `matches`. Main callers are only in `AppAccess.kt`, and test callers are `AppAccessTest:363` and `SafetySupervisorTest:95-96` |
| `NoGoList.kt:29-30` `locked` | Suffix match | Delete |
| `AppAccess.kt:17-26` KDoc | "locked: always no_go ... Off for it is still no_go, which stops the agent" | Rewrite: Off is `app_off` and Ask is `app_ask` for every app; nothing stops the agent |
| `AppAccess.kt:44,47` `NO_GO`, `ACCESS_CODES` | Produced and consumed | **Keep** (discretion). `VaultController.kt:54,:373` (Unit B's file) and `PhoneAccessibilityService.kt:859` / `CapabilityController.kt:259` / `VaultController.kt:298` read them. Comment: "no longer produced by app access; kept for words and older records" |
| `AppAccess.kt:75` `locked()` | `NoGoList.locked` | Delete (D-02) |
| `AppAccess.kt:77-78` `sensitive()` | `refuses && !locked` | `SensitiveApps.matches(pkg)` |
| `AppAccess.kt:80-85` `modeOf` | `NoGoList.refuses -> Off` first | `policy.modes[pkg] ?: if (launchable) policy.default else Mode.Auto` |
| `AppAccess.kt:88-96` `refusal` | `:90` locked -> `NO_GO`; `:94` Off and sensitive -> `NO_GO` | Drop `:90`; `Mode.Off -> APP_OFF` |
| `AppAccess.kt:159-164` `consentFor` | `NO_GO -> "blocked"` | Keep (old rows; `AuditLog.CONSENTS` `:192-193` also keeps "blocked") |
| `AppAccess.kt:201-208` `answer` KDoc | "With no store this is the fixed NoGoList" | "With no store every app is Auto" |
| `AppAccess.kt:216-220` `hidden` | `NO_GO \|\| APP_OFF` | `== APP_OFF` (the `NO_GO` term is dead) |
| `AppAccess.kt:324` `setMode` | `\|\| AppAccess.locked(pkg)` returns false | Drop the term |
| `AppAccess.kt:455` `readPolicy` | Skips locked packages | Drop `&& !AppAccess.locked(pkg)` |

### Stops (D-05)

| Site | Today | Becomes |
|---|---|---|
| `SafetySupervisor.kt:6` KDoc | "no_go, app_off, app_ask" | "app_off, app_ask, or null" |
| `SafetySupervisor.kt:57-62` | Approved action in a `no_go` app: refuse `no_go` and set `selfDisabled` | Delete. `:63-67` already handles any non-null code without stopping |
| `SafetySupervisor.kt:79-83` | `no_go` refuses and sets `selfDisabled` before the stop codes | Delete. `:97-100` handles Off and Ask |
| `PhoneAccessibilityService.kt:313-321` `client.onRefusal` | Stops on `locked`, `pairing_lost`, `no_go`, `advanced_protection` | Drop `code == "no_go"` and the arm at `:317` |
| `PhoneAccessibilityService.kt:651-662` | `:652` pkg, `:653` `badge.suppress`, `:654-656` exemption, `:657-661` stop | Keep `:651-653` and `}`. Delete `:654-661`. Both `return`s go, so each window-state event now reaches the observation block at `:664`. That is harmless: `canObserveScreen()` (`:1340-1342`) already refuses while `deviceUiVisible()`, and `stills.screenChanged()` only sets a flag (`record/SessionRecording.kt:62-64`) |
| `PhoneAccessibilityService.kt:1181-1190` `dispatchObservation` | `if (locked() \|\| bridge.dropped \|\| answer == NO_GO)` with else reason "A blocked app came to the front." | Drop the `NO_GO` term and the `else ->` arm (the reason becomes locked or pairing lost). **Keep** `val answer = AppAccess.answer(pkg)` (`:1181`). `AskInFrontTest:36-37` pins `val front = pkg.takeIf { answer == null }` |
| `ConsentActivity.kt:171` Stopped page list | Includes "a blocked app comes to the front" | Remove that item (no test pins this list) |

### Dead `NO_GO` comparisons outside the stops

| Site | Today | Becomes |
|---|---|---|
| `capability/CapabilityController.kt:54` | Search refused from a `no_go` app in front | Delete the line (dead) |
| `CapabilityController.kt:90` | Invoke refused from a `no_go` app in front | Drop the `\|\| AppAccess.answer(...) == AppAccess.NO_GO` term |
| `capability/CapabilityCatalog.kt:154` | No shortcuts for a `no_go` app | Drop the term |
| `CapabilityCatalog.kt:189-195` `targetRefusal` | `NO_GO -> unavailableCode(...)` | `= AppAccess.answerTarget(definition.service)`. `unavailableCode` stays because `CapabilityController.kt:271` uses it |
| `vault/VaultStore.kt:481-482` `VaultEntryRules.appAllowed` | `answer(app) != NO_GO` | D-06: `AppAccess.answer(app) == null`. **Behaviour delta:** today a plain app set to Off or Ask *can* be saved for (600 chose this, `261216-600-PLAN.md:636`). Literal D-06 refuses those apps, so they leave the Vault tab's app picker (`shell/VaultForms.kt:409`) and import suggestions (`vault/VaultImport.kt:1062,:1344,:1500`). See Open Question 1 |
| `vault/VaultController.kt:54`, `:366-374` `accessCode` | `NO_GO <-> vault_unavailable` mapping | Dead, and the file belongs to Unit B. **Leave it.** It compiles while `NO_GO` stays. After this task it returns `app_off`/`app_ask`/null |

### Copy and UI

| Site | Today | Becomes |
|---|---|---|
| `shell/RulesCopy.kt:19-20` `DEFAULT_HINT` | "Sensitive apps ... start Off ... always blocked." | Replace with a badge explanation that ends with a full stop, for example "Apps marked Sensitive, such as banking, email and password managers, follow this default too. Set one to Off or Ask below to keep it from the agent." Or delete it, and its use at `ControlPanel.kt:411` and `RulesCopyTest:95` |
| `RulesCopy.kt:29` `BLOCKED_HINT`, `:37-38` `lockedRows` | Fixed "Blocked" rows | Delete, or turn into system rows (see Pitfall 6) |
| `RulesCopy.kt:83-88` `badge` | Blocked, Sensitive or none | `if (AppAccess.sensitive(pkg)) "Sensitive" else null` |
| `ControlPanel.kt:58-59` `blockedSummary` (shown at `:224`) | "The permission screen and the package installer, always. Banking ... until you change them under Rules." | D-08, for example "Nothing, out of the box. Only the apps you set to Off or Ask under Rules." The name `blockedSummary` is pinned by `ConsentShellTest:133` and `ShellScreenTest:145`; keep it or rename the pins too |
| `ControlPanel.kt:420-436` | `danger` hue, locked rows at `:422-425`, `locked` at `:429-432` | No "Blocked". `AccessRow` (`:529-541`) loses its `locked` param and alpha; `danger` becomes unused |
| `ControlPanel.kt:398` fact "Always asks you ... installs and permission grants" | Only true with the classifier fix (Section 5) | Keep, and close the gap |
| `shell/ConsentCopy.kt:31-33` `allowedPackages` | "... Sensitive apps start Off ... always blocked." | D-08. Keep "Auto under Rules" (`RulesCopyTest:113`) and no "no-go" (`:115`) |
| `shell/PlaybackCopy.kt:27` | "a blocked app was in front" | For example "an app kept from the agent was in front". **Do not change** `RecordingTimeline.BLOCKED_APP = "blocked_app"` (`record/RecordingTimeline.kt:80,84`). It is written into stored timelines |
| `shell/NotificationAsk.kt:3-21,:33-39` KDoc | "always blocked for the agent ... would stop the agent" | Reword: the open ask refuses agent requests through `deviceUiVisible()`. Code unchanged (Section 3) |
| `shell/ConsentActivity.kt:186-191,:224-231,:351-358`, `shell/PairScanActivity.kt:240-244` KDoc | "may come to the front without stopping the agent" | Reword to the remaining purpose: agent requests are refused while it shows |
| `act/ResultWords.kt:168-171` `no_go` | Words | Keep unchanged (D-05) |
| `ResultWords.kt:84,:135-136,:139-140,:186,:255` | Say "a blocked app" | Optional (not in D-08). Accurate rewording: "an app set to Off" for `observation_unavailable`/`recording_unavailable`. For `capability_unavailable` and `vault_unavailable`, drop it (no longer a cause). `:255` is next to Unit B's planned `vault_update_pending`, and j18 inserts at `:303+`; edit sentences in place only |
| `ShownWindows.kt:32`, `CapabilityCatalog.kt:189`, `SafetySupervisor.kt:96`, `AccessSitesTest.kt:18` | Comments naming no-go | Reword. `shell/VaultForms.kt:244` is Unit B's file; leave it |

### Server and docs

| Site | Today | Becomes |
|---|---|---|
| `vendor/fsb/mcp/src/phone/phone-prompts.ts:5` | "A confirmation, a pause, or a no-go refusal ends that attempt." | For example "A confirmation, a pause, or an app the owner set to Off or Ask ends that attempt." Must not contain `run_task`, `stop_task`, `get_task_status`, `--phone` or the word `back` (`test/phone-browser.test.ts:900-903`, `test/phone-surface.test.ts:52-54`) |
| `README.md:304` | "... start Off, and one that comes to the front while Off stops the agent. The permission screen and the package installer are always blocked." | New sentences plus a dated note. **Keep** "an app you have not set follows a default you choose" (`ConsentShellTest:138`). Good place for the one known-limit sentence (notification shade). `:305` "permission grants ... wait for your approval" is only true with the Section 5 fix |
| `.planning/REQUIREMENTS.md:46,:54,:55,:171` | TS-SCREENSHOT, TS-NOGO, TS-SELF-DISABLE, TOOL-A11 | Indented `  - 2026-12-16 note (quick 261216-pn4): ...` sub-bullets (the style at `:62,:71,:88`) |
| `.planning/PROJECT.md:23,:64` | "no-go packages", "a no-go package is in the foreground" | Inline dated note (the style at `:40,:60`); optionally a Key Decisions row (`:94-106` style) |
| `docs/phone-capabilities.md:28` | Slate reason "a blocked app in front" | Dated note. j18 inserts after `:32`, which is not adjacent |
| `docs/android-distribution.md:143` | "while a blocked app is in front ... stops the agent by itself when a blocked app comes to the front" | Dated note |
| `android/DEVICE-GAP.md` | 600 section `:180-208`; checks 10-11 at `:205-206`; cvu check 14 at `:306` ("A no-go app left Off is missing from it") | New dated paragraph and checks appended at the end. Mark 600 checks 10 and 11 superseded **and** cvu check 14 changed (D-06 makes Off **and** Ask apps leave the picker) |

## 2. Proof that `no_go` is dead after D-01 to D-03

- **Producers today.** `AppAccess.refusal:90,:94` (the only source of `NO_GO` in an answer). `SafetySupervisor.decide:61,:82` (it re-emits that answer). `VaultController.kt:54` (it maps `vault_unavailable` back to `NO_GO` for an audit row, and only when `accessCode` saw `NO_GO`). Grep shows 22 `"no_go"`/`NO_GO` hits in main. Every other hit is a comparison or a word.
- **`answer`/`answerTarget`** (`AppAccess.kt:205-214`, store `:298,:301`) all call `refusal`. With and without a store the result is `app_off`, `app_ask` or null.
- **`decide`** returns `access(pkg)` verbatim at `:66` and `:99`. In production `access = AppAccess::answer` (`PhoneAccessibilityService.kt:115` passes only gate and latch). So `BridgeClient.refused(decision.code)` (`bridge/BridgeClient.kt:196,:212,:229,:366`) can never pass `"no_go"` to `onRefusal`.
- **No other producer:** `trigger/`, `record/`, `indicator/`, `bridge/` and `Diagnostics.kt` contain no `no_go`. `ShownWindows.mask` returns `CaptureMask.Refuse(code)` with the injected answer, so it is dead too. Grep of `vendor/fsb/mcp/src` finds `no_go` nowhere, and "no-go" only in `phone-prompts.ts:5`.
- **Caveat for tests only:** `SafetySupervisor`'s `access` is injectable, so a test can still pass `"no_go"`. After the branches go, such a code is a plain refusal at `:97-100`, with no stop. `ShownWindowsTest:16,:38` injects `"no_go"` and still passes. Leave it: j18 edits that file at `:96-104`.

## 3. The two permission-ask flags

| Use | File:line | Purpose | Verdict |
|---|---|---|---|
| Window-state exemption | `PhoneAccessibilityService.kt:654-656` | Lets the permission controller come to the front without the no-go stop | **Remove** with the stop |
| `deviceUiVisible()` | `PhoneAccessibilityService.kt:1330-1333` | Feeds `client.privateSurfaceVisible` (`:239-240`, which refuses every agent call at `BridgeClient.kt:142`), `platformSink.surfaceProtected` (`:401`), the screenshot paths (`:424,:428`), `perception.sheetVisible` (`:432`), the stills FSB slate (`:919`), `recordingBlocked` (`:1029`), badge suppress (`:1252`) and `canObserveScreen` (`:1342`) | **Keep.** It stops the agent reading or tapping FSB's own permission dialog. That matters more now, because "While using the app" does not raise the sheet (Section 5) |
| Flag lifecycle | `PairScanActivity.kt:60,68,114,119,123,133,137,220,225,245`; `ConsentActivity.kt:72,85,215,220,235,239,310,316,320,350,359-360` | Set and clear | Keep |
| Touch pause | `PhoneAccessibilityService.kt:641-648` | Not used there. `localApproval` uses `PairScanActivity.showing`/`ConsentActivity.showing` only. hhy REVIEW-B suggested a flag-based exemption, and it was never built | Nothing to remove |
| `NotificationAsk.due` service-off guard | `NotificationAsk.kt:30-31`; `ConsentActivity.kt:206-212` | Only asks from the pairing page while the service is off, "because it would stop the agent" (`NotificationAsk.kt:10-14`) | Exists only for the stop, so D-09 *permits* removing it. **Recommend keeping it in this task.** Removing it changes when the owner sees a dialog, deletes `serviceEnabled` (`:53-61`) and rewrites `NotificationAskTest:12-21,:48-81,:96-130`. The Settings switch already asks with the service on. Reword its KDoc only |
| Tests | `NotificationAskTest:153-154` pins the exemption verbatim; `:155-157` pins `deviceUiVisible` | — | Change `:153-154` to `assertFalse(service.contains("pkg.endsWith(\".permissioncontroller\")"))`; keep `:155-157` |

## 4. Tests that pin the old behaviour (all fail or stop compiling unless changed)

| Test | File:line | Asserts today | Change |
|---|---|---|---|
| `lockedPackagesAreAlwaysNoGoAndCannotBeSwitched` | `AppAccessTest.kt:27-37` | The two system packages are `NO_GO`, `setMode` is false, `locked()` is true | Rewrite: Auto at default, `setMode(Off)` is true and answers `app_off`, `sensitive` is false |
| `aNoGoAppIsNoGoUntilTheOwnerSwitchesIt` | `AppAccessTest.kt:40-53` | Gmail is `NO_GO` at every default; Off gives `NO_GO` | Gmail null at default Auto; Off gives `APP_OFF`; still `sensitive`. Add Messages and `com.example.bankapp` |
| `withNoStoreTheAnswerIsTheFixedList` | `AppAccessTest.kt:351-367` | No store answers `NoGoList.refuses` | No store: every package null; `SensitiveApps.matches` still true for Gmail, bank and kids |
| `hiddenCoversNoGoAndOffButNotAsk` | `AppAccessTest.kt:369-378` | Unset Gmail hidden | Gmail not hidden; set Gmail Off and it is hidden |
| `everyRefusalWritesOneAuditRowWithItsConsentWord` | `AppAccessTest.kt:391-406` | `noteRefusal(NO_GO)` gives "blocked" | Still passes while `NO_GO` stays; optional rename to an older-record case |
| `theConsentWordForEachAnswer` | `AppAccessTest.kt:487-494` | `ACCESS_CODES == {no_go, app_off, app_ask}` | Passes if kept |
| `noGoPackagesRefuseIncludingKids` | `SafetySupervisorTest.kt:79-97` | Default supervisor: four packages give `no_go` and `selfDisabled` | Rewrite: kids/permission click allowed (no store); `selfDisabled` false |
| `theAgentCanLeaveAnOffOrAskAppButNotANoGoOne` | `SafetySupervisorTest.kt:233-252` (fixture `:200-207`) | Injected Gmail `NO_GO` gives `no_go` | Drop the Gmail half; add Gmail-as-`app_off` leaving allowed |
| `aSwitchedNoGoAppFollowsItsModeAndTheLockedOnesNeverDo` | `SafetySupervisorTest.kt:278-288` | Permission controller at Auto gives `no_go` | Permission controller at Auto is allowed (Ordinary label); at Off gives `app_off` with no stop |
| `searchOffersOnlyAppsThatAnswerAuto` | `AccessSitesTest.kt:37-43` | Unset Gmail not offered | Gmail offered out of the box |
| `anInvokeAnswersTheTargetsModeAndANoGoTargetKeepsItsCode` | `AccessSitesTest.kt:45-55` | Gmail gives the `*_unavailable` codes | Gmail null; set Off gives `app_off` |
| `theVaultAnswersTheAppsModeAndANoGoAppKeepsVaultUnavailable` | `AccessSitesTest.kt:65-73` | `accessCode(GMAIL) == "vault_unavailable"` | Gmail null; set Off gives `app_off`. Test-only edit; `VaultController` untouched |
| `onlyANoGoAnswerRefusesASave` | `AccessSitesTest.kt:75-86` | Gmail refused; OFF/ASK **allowed**; permission controller refused | D-06: Gmail allowed; OFF/ASK refused; permission controller allowed |
| `navigateRefusesKidsAndCloseTabGoesHome` | `act/AdaptedToolsTest.kt:71-94` | Navigate to permission controller and kids gives `no_go`, 0 launches | Use `AppAccess.use(store)` with an Off package to get `app_off`; reset in `@After` |
| `aRefusedActionDoesNotWaitForTheScreen` | `act/ActionReviewTest.kt:46-61` (`:58-59`) | Navigate to permission controller gives `no_go` | Same: an Off package gives `app_off`. Note `navigate` to `...packageinstaller` would now give `confirmation_pending` (the URL contains "install", `EffectClassifier.kt:25`) |
| `screenshotPredicatesCallDecideAndAGateBlocksCapture` | `act/PerceptionTest.kt:47-66` (`:64-66`) | Kids app gives 0 captures | Off package via store gives 0 captures |
| `captureBudgetLimitsBothBroadAndDeepTrees` | `project/ProjectorTest.kt:11-19` (`:15`) | `includeRoot("com.android.permissioncontroller")` is false without spending budget | An Off package via store. Otherwise `includeRoot` is true and spends the last node |
| `aViewFromARefusedAppInsideAnotherAppIsNotShown` | `project/ProjectorReviewTest.kt:156-163` | Embedded PayPal view hidden with no store | Store with that package Off |
| `aNewLoginNeedsAnAllowedAppFirst`, `anEditKeepsItsAppsAndAddsAPickedOne`, `aNewCardNeedsAnApp...` | `vault/VaultEntryRulesTest.kt:50-57,:59-65,:188-191` | `com.example.bank`/`com.example.wallet` give `CHOOSE_APP` (no store) | Drop them from the refused lists (now allowed); add a store case with an Off app refused (D-06) |
| `badgesNameTheLockedAndTheSensitiveApps` | `shell/RulesCopyTest.kt:76-81` | "Blocked" for the system packages | Both null; Gmail "Sensitive" |
| `theLockedRowsAreTheTwoSystemScreens` | `RulesCopyTest.kt:87-90` | `lockedRows` | Delete, or pin the new system rows |
| `theCopyIsPlainSentencesWithNoEmoji` | `RulesCopyTest.kt:92-110` | Lists `DEFAULT_HINT`, `BLOCKED_HINT`, `lockedRows` | Drop the removed symbols |
| `theConsentFactsDescribePerAppAccess` | `RulesCopyTest.kt:112-116` | `blockedSummary` contains "until you change them under Rules" | Pin the new wording ("Off or Ask") |
| `theBlockedSummarysLabelPromisesOnlyWhatTheRulesDo` | `shell/ConsentShellTest.kt:127-140` | Panel source contains `"Kept from the agent" to blockedSummary`; README phrase | Keep the name or update; keep the README phrase |
| Overview pins | `shell/ShellScreenTest.kt:145` | Same expression | Same |
| `theAskClosesOnEveryOutcomeAndTheServiceHonoursItOnlyWhileOpen` | `shell/NotificationAskTest.kt:133-158` (`:153-154`) | Exemption source line | Assert it is gone |
| `everyCodeTheAppSendsHasItsOwnWords` | `act/ResultWordsTest.kt:28-35` (`:31`) | Scan must find `"no_go"` sent, via the `refuse("no_go")` shape (`:251`) | **Fails once `Decision.refuse("no_go")` goes.** Replace `"no_go"` in that sanity list with a still-literal code, for example `"otp_refused"` |
| `eachSlateNamesItsReason` | `shell/RecordingPlayerTest.kt:34-45` (`:39`) | "a blocked app was in front" | New label |
| Phone prompt | `vendor/fsb/mcp/test/phone-surface.test.ts:52-54`, `phone-browser.test.ts:892-904` | No sentence pin | Add: `PHONE_PROMPT_TEXT` has no "no-go" and includes "Off or Ask" |

These were checked and are unaffected: `ShownWindowsTest` (injected codes), `DiagnosticsTest`, `AppAccessActionsTest`, `InjectionHookTest`, `IndicatorTest`, `RequestAnswerTest`, `SettingsWiringTest` (other stops), `AskInFrontTest` (if `answer` stays), `VaultImportTest`/`VaultModelTest`/`RecentAppsTest` (injected `allowed`, labels only), `RulesLoadTest:43` (source text unchanged), `check-forbidden.mjs` (no needle touched).

## 5. EffectClassifier: what raises the sheet in the two system screens

The rule chain runs from `SafetySupervisor.kt:105`, `effect = action.effect ?: EffectClassifier.classify(action.nodeLabel, action.tool)`, to `:106-117`, where a non-Ordinary effect opens the gate. The label is the node's text, or its content description when the text is blank (`ActionExecutor.kt:104`).

| Button (AOSP English) | Rule | Effect | Sheet |
|---|---|---|---|
| Install | `EffectClassifier.kt:25` (`text.contains("install")`) | Install, "Allow this installation?" | Yes |
| Allow, Allow all, Allow all the time, Allow limited access, Allow only while using the app | `:16` word regex, then `:37` `contains("allow")` | Unsure, "Review the requested action on your phone." | Yes, generic text |
| Don't allow, Cancel | Don't allow: `:37` | Unsure / Ordinary | Over-cautious, fine |
| **While using the app**, **Only this time**, **Ask every time** | no word matches, `:26-27` | **Ordinary** | **No** |
| **Update**, **Update anyway**, **OK** (uninstall confirm), **Archive**, **Restore** | no word matches | **Ordinary** | **No** |

These strings are cited from AOSP (see Sources). OEM skins such as One UI may word them differently; that is unverified.

**Gap:** once the two screens are unblocked, the agent can grant camera, microphone or location ("While using the app"), update an app, or confirm an uninstall with no sheet. That contradicts `ControlPanel.kt:398` and README `:305`.

**Recommended fix (Task 1):**
- Add `EffectClassifier.systemScreen(packageName: String?): Effect?`: `PermissionGrant` when the lowercased name ends with `.permissioncontroller`, `Install` when it ends with `.packageinstaller`. Use suffixes so `com.android.*`, `com.google.android.*` and OEM variants are all covered.
- In `decide`, use it ahead of the label for a touching tool: `isMutating(tool) && !leaves(action) && tool !in QUIET`. Here `QUIET = {"capture_screenshot", "scroll", "scrollToTop", "scrollToBottom", "scrollToElement", "cdpScrollAt", "focus"}`.
- `capture_screenshot` is **not** in `READS` (`SafetySupervisor.kt:160-169`) and reaches `decide` from `Perception.kt:112` and `BridgeClient.guardRead` (`:218-225`). A plain `isMutating` gate would hold every screenshot of those screens.
- Use the same effect in `effectName` (`:133-135`) for audit.
- Tests: in `EffectClassifierTest`, both suffixes for `com.android.` and `com.google.android.`, with null for others. In `SafetySupervisorTest`, a "While using the app" click in `com.google.android.permissioncontroller` gives `confirmation_pending` with `PermissionGrant`; "OK" in `com.google.android.packageinstaller` gives `Install`; `get_page_snapshot`, `capture_screenshot`, `scroll` and `back` there are allowed.

This rule is the replacement for the safety the lock gave. It is the only new behaviour the planner adds beyond the CONTEXT list.

## 6. Server phone files

- `vendor/fsb/mcp/src/phone/phone-prompts.ts:5` is the only server text that says "no-go". `src/phone/*` has no `no_go` handling.
- `test/phone-refusal-words.test.ts` reads every `"code" to Words(` entry in `ResultWords.kt`. It needs at least 50 entries, with `entries.length == declared.length` (`:47-55`). Keeping the `no_go` entry and editing sentences in place keeps it green. The app_off/app_ask case (`:90-108`) is unchanged.
- The prompt is phone-only (not an upstream file), so editing it does not move the upstream diff.

## 7. Pitfalls

1. **Stored modes.**
   - 600 never writes a mode at first run. `setMode` runs only from a Rules-tab tap (`ControlPanel.kt:433`) or a Grant (`AppAccess.kt:392-400`).
   - But `Choice`'s `FilterChip` calls `select` even for the already-selected chip (`ControlPanel.kt:607-610`). So an owner who tapped Off on an app that showed Off by default stored `mode.<pkg>=Off`. That stored Off survives (D-01), now as a plain `app_off`. This does not contradict "out of the box": a fresh install has no `app-access` prefs.
   - Locked packages can have no stored mode, because `setMode` refused them. `allowBackup="false"` (`AndroidManifest.xml:40`).
   - The owner's S24 may hold such entries. That cannot be checked without adb; note it in DEVICE-GAP.
2. **The no-store window.** `AppAccess.install` is posted at service start (`PhoneAccessibilityService.kt:380`). Until it runs, `answer()` is null for every app. Before this task, sensitive apps were still covered in that window. After it, an owner-set Off app is Auto in that window, as plain Off apps already were. LOW; mention it in review.
3. **`ResultWordsTest:31`** breaks as soon as `refuse("no_go")` is deleted (Section 4). It is easy to miss, because it is not a no-go test by name.
4. **`VaultEntryRules.appAllowed` delta.** Literal D-06 also refuses plain Off and Ask apps, which 600 allowed (Section 1, Open Question 1). The cvu DEVICE-GAP check 14 (`:306`) changes meaning.
5. **Rules tab ordering.**
   - App rows are sorted by label (`RulesCopy.kt:47-54`), with no section for sensitive apps. Sensitive is only a badge.
   - The locked rows were drawn first and filtered by the search (`ControlPanel.kt:422-425`).
   - After the change the badge hue is always `warning`.
6. **The system rows need package names.**
   - The permission controller and the installer have no launcher entry, so they never appear in `rows` (`ControlPanel.kt:383-386` filters to the launcher set). "Plain rows, switchable" (D-02) needs fixed rows with packages.
   - Recommend `RulesCopy.systemRows = listOf(SystemRow("Permission controller", listOf("com.google.android.permissioncontroller", "com.android.permissioncontroller")), SystemRow("Package installer", listOf("com.google.android.packageinstaller", "com.android.packageinstaller")))`. A choice writes `setMode` for each name.
   - Show `AppAccess.modeOf(first, policy, launchable = false)`: not a launcher app, so the default never covers it (`AppAccess.kt:308-314`), and its true mode is the stored one or Auto.
   - Both Google names are seen on Samsung (cited in `261216-600-RESEARCH.md:330-340`). An OEM name outside those four would not be switchable from the row, although the Section 5 suffix rule still covers its buttons. See Open Question 2.
7. **Unit B overlap in `PhoneAccessibilityService.kt`.** Unit B and j18 edit the touch block `:641-648`. This task edits `:654-661`, and `:649-653` stay unchanged between them, so a 3-way merge is clean. Do not reformat `:651-653`.
8. **j18 overlap** (`git -C /private/tmp/fsb-261216-j18 diff e65dc51...HEAD`, read-only, 11 commits):
   - **Direct conflict** at `dispatchObservation` `:1182-1186`. j18 rewrites that line to `if (lockStops() || bridge.dropped || answer == AppAccess.NO_GO)` and `locked() ->` to `lockStops() ->`, and inserts a `PHONE_ASLEEP` line above it. Resolution: keep j18's `lockStops()` and `PHONE_ASLEEP`, and drop the `NO_GO` term and the `else` reason.
   - j18 also appends to `deviceUiVisible()` `:1333` (`|| protectedSession.ownScreenShowing`). This task must not touch that line.
   - Further j18 edits, none overlapping: `stillRefusal` `:912+`, `ShownWindowsTest:96-104` (do not edit that file), README after `:308` (this task: `:304`), `docs/phone-capabilities.md` after `:32` (this task: `:28`), `ControlPanel.kt:188-206` (this task: `:58`, `:398-436`), `ResultWords.kt` insert at `:303`.
   - j18, Unit B and this task all append to the end of `DEVICE-GAP.md`. Whichever lands later keeps all three sections.
9. **Do not rename stored keys:** `RecordingTimeline.BLOCKED_APP` value `"blocked_app"`, the `AuditLog.CONSENTS` "blocked", and the `app-access` prefs keys.

## Suggested task split

1. **Access model, stops and sheet rule** (feat + tests):
   - Main: `SensitiveApps` (renamed `NoGoList`), `AppAccess`, `SafetySupervisor` (two deletions plus the system-screen effect), `EffectClassifier`, `PhoneAccessibilityService` (3 sites), `CapabilityController`/`CapabilityCatalog` dead terms, `VaultStore.kt` `appAllowed` only.
   - Tests: `AppAccessTest`, `SafetySupervisorTest`, `EffectClassifierTest`, `AccessSitesTest`, `AdaptedToolsTest`, `ActionReviewTest`, `PerceptionTest`, `ProjectorTest`, `ProjectorReviewTest`, `VaultEntryRulesTest`, `ResultWordsTest:31`, `NotificationAskTest:153-154`, plus a new source pin. The pin checks the window-state block has no `stopAgent(`/`selfDisabled = true`, the service has no "A blocked app came to the front.", and `onRefusal` names only `locked`/`pairing_lost`/`advanced_protection`.
2. **Rules tab, copy and server prompt:**
   - Main: `RulesCopy`, `ControlPanel` (`blockedSummary`, the rows, `AccessRow`), `ConsentCopy`, `ConsentActivity:171` plus KDocs, `PlaybackCopy`, `NotificationAsk`/`PairScanActivity` KDocs, optional `ResultWords` sentences, `phone-prompts.ts`.
   - Tests: `RulesCopyTest`, `ConsentShellTest`, `ShellScreenTest`, `RecordingPlayerTest`, and a new `phone-surface` prompt case.
3. **Docs:** README `:304`, REQUIREMENTS `:46,:54,:55,:171`, PROJECT `:23,:64`, `docs/phone-capabilities.md:28`, `docs/android-distribution.md:143`. Then a new DEVICE-GAP section: Gmail, Messages and a bank app Auto on a fresh install; the installer and a permission dialog never stop the agent, and their Allow, While using the app, Install, Update and OK raise the sheet; an Off app in front gives `app_off` with no stop. Mark 600 checks 10-11 superseded and cvu check 14 changed. State the notification-shade limit once.

## Validation Architecture

| Property | Value |
|---|---|
| Framework | JUnit 4.13.2 through AGP (`android/app/build.gradle.kts`); `node:test` with tsx in `vendor/fsb/mcp` |
| Quick run | `cd /private/tmp/fsb-261216-pn4/android && ./gradlew :app:testDebugUnitTest --tests '*AppAccessTest' --tests '*SafetySupervisorTest' --rerun-tasks` |
| Full suite | `cd /private/tmp/fsb-261216-pn4/android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`, then `cd /private/tmp/fsb-261216-pn4/vendor/fsb/mcp && node --import tsx --test test/*.test.ts && npx tsc --noEmit -p .` |

| Decision | Behaviour | Test |
|---|---|---|
| D-01 | Gmail, Messages, bank Auto; a stored Off is kept | `AppAccessTest` |
| D-02 | System packages switchable, Auto by default; `NEVER_DEFAULT` unchanged | `AppAccessTest`, `RulesCopyTest` |
| D-03 | Off gives `app_off`, no `selfDisabled`, sensitive included | `SafetySupervisorTest` |
| D-05 | No app-access stop in the service | New source pin plus `NotificationAskTest` |
| D-06 | Bank allowed, Off/Ask refused | `AccessSitesTest`, `VaultEntryRulesTest` |
| D-07/08 | Copy | `RulesCopyTest`, `ConsentShellTest`, `ShellScreenTest`, `RecordingPlayerTest`, `phone-surface.test.ts` |
| Section 5 | System-screen touches raise the sheet | `EffectClassifierTest`, `SafetySupervisorTest` |

Wave 0 gaps: none. The existing infrastructure covers all of these.

## Security Domain

| ASVS | Applies | Control |
|---|---|---|
| V4 Access control | Yes | Per-app modes in `AppAccess.refusal`; Grant only by an owner touch (`AppAccess.grantNow`, unchanged) |
| V5 Input validation | Yes | Package names through `PackageMemory.packagePattern` (`AppAccess.kt:444-445`, unchanged) |

| Threat | STRIDE | Mitigation |
|---|---|---|
| Agent grants itself a runtime permission, or installs, updates or uninstalls an app, now that the screens are open | Elevation of privilege | Section 5 package rule; the sheet cannot be approved by the model |
| Agent taps FSB's own permission dialog | Elevation of privilege | `deviceUiVisible()` keeps both flags (Section 3) |
| An Off app's notification text read in the shade | Information disclosure | Known limit, documented once (D-11) |

## Package Legitimacy Audit

No package is added. Nothing to audit.

## Environment Availability

JDK 17.0.15, Node 25.9.0 (the project targets 24; fine for the tests), `vendor/fsb/mcp/node_modules` present, `android/gradlew` present. No device is needed.

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|---|---|---|
| A1 | One UI uses the AOSP/Google package names and button wording for the permission and installer dialogs | 5, Pitfall 6 | Suffix rule still covers the package; a Samsung label could differ (it would still be covered by the package rule) |
| A2 | Notification rows in the shade report `com.android.systemui` as their package, so an Off app's notifications are readable | Security | Only changes the wording of the known limit |

## Open Questions

1. **D-06 scope.** Literal D-06 makes plain apps set to Off or Ask leave the vault picker, which 600 allowed. Recommendation: implement it literally (it is locked), state the delta in the SUMMARY and DEVICE-GAP, and let review raise it if unwanted.
2. **System rows.** Is a fixed two-name list per row enough for "switchable like any app"? Recommendation: yes, with the Section 5 suffix rule as the safety net for unknown OEM names.

## Sources

- Worktree `/private/tmp/fsb-261216-pn4` at `e65dc51`: every file:line above (HIGH).
- [AOSP PermissionController strings](https://android.googlesource.com/platform/packages/modules/Permission/+/refs/heads/main/PermissionController/res/values/strings.xml): "Allow", "While using the app", "Only this time", "Don't allow", "Allow all the time", "Allow limited access", "Allow only while using the app", "Ask every time" (CITED).
- [AOSP PackageInstaller strings](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/packages/PackageInstaller/res/values/strings.xml): "Install", "Update", "Update anyway", "OK", "Archive", "Restore", "Continue" (CITED).
- [Older PackageInstaller strings](https://android.googlesource.com/platform/packages/apps/PackageInstaller/+/9d84bee3076d9bdae6803031332f65f5c57f149d/res/values/strings.xml): wording history (CITED).
- `.planning/quick/261216-600-*/261216-600-RESEARCH.md:330-340`: system package variants on Samsung (CITED there).
- j18 diff, read with `git -C /private/tmp/fsb-261216-j18 diff e65dc51...HEAD` only.

**Valid until:** the next land on bilbao (line numbers move).
