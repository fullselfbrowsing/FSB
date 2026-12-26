---
phase: quick-261216-600
verified: 2026-12-16T14:35:42Z
status: human_needed
score: 10/10 must-have truths verified (2 artifact or key-link patterns met in their amended form)
head: 4438007
range: 6412606..HEAD
overrides_applied: 0
deferred:
  - truth: "The Rules tab, its pending rows and the audit log can be reached while the phone is not bound (review IN-01)"
    addressed_in: "Owner plan Unit 1 (quick task 261216-9nc, not yet started)"
    evidence: "Owner plan, Unit 1 'Routing, in shell/ConsentActivity.kt': shellScreen(...) returns Panel when 'bound or panelRequested'; verification: 'Unpaired, the pairing page shows Control panel.' The plan's T-600-13 already accepted this limitation for this task."
human_verification:
  - test: "Rules tab on a phone: launcher apps with icons, no package names, search by label, no row for the home app or the keyboard; Blocked and Sensitive badges in light and dark; the 30-row cap"
    expected: "As described, with icons loading off the main thread while scrolling"
    why_human: "Compose rendering and PackageManager icons need a device (DEVICE-GAP 1)"
  - test: "Set an app to Off, then drive it with the agent"
    expected: "Refused app_off, missing from list_tabs, the agent is not stopped (DEVICE-GAP 2)"
    why_human: "Needs a paired phone and a live agent session"
  - test: "Set an app to Ask, then have the agent call into it twice"
    expected: "Refused app_ask; one notification 'Agent asks to use <label>' in the fsb-requests channel (DEVICE-GAP 3)"
    why_human: "Notification posting and channel behaviour on a real phone"
  - test: "Lock the phone with a request pending"
    expected: "Lock screen shows only 'Agent asks to use an app'; Grant asks for the unlock on Android 12 and later (DEVICE-GAP 4)"
    why_human: "Lock-screen visibility and setAuthenticationRequired need a device"
  - test: "With the agent connected and not paused, tap Grant in the notification; then have the agent expand the shade and click Grant itself"
    expected: "An owner tap that trips the pause latch grants; otherwise nothing is granted and FSB opens on Rules over a closed shade, including on Android 12 and later (DEVICE-GAP 5, 6, 13; RESEARCH A2)"
    why_human: "PendingIntent.getService reaching onStartCommand, TYPE_TOUCH_INTERACTION_START from a shade tap, the Android 12 activity start from a service started by a notification action, and GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE are all platform behaviour"
  - test: "Grant, then let the agent retry; Deny, then let the agent loop on the same app"
    expected: "After Grant the app is Auto and the retry works; after Deny no notification for 10 minutes (DEVICE-GAP 7, 8)"
    why_human: "End-to-end flow with a live agent"
  - test: "open_tab to an https URL whose default handler is Off, and to one that shows the chooser; also a verified App Link such as a mail.google.com link"
    expected: "Refused app_off when the default handler is Off; a chooser URL is refused unless every candidate is Auto (DEVICE-GAP 9)"
    why_human: "Real intent resolution and package visibility through the new <queries> entries"
  - test: "Gmail at its default Off comes to the front; then set Gmail to Auto"
    expected: "At Off the agent stops as before; at Auto it does not, and its session stills are recorded (DEVICE-GAP 10, binding answer 3)"
    why_human: "Window-state events and the recorder on a device"
  - test: "Look at the two system screens in Rules, and check the S24 Ultra's permission controller package name"
    expected: "Both show Blocked with disabled controls; the package ends in permissioncontroller (DEVICE-GAP 11)"
    why_human: "Vendor package names"
  - test: "Export log and Clear log"
    expected: "Export writes fsb-phone-audit-<date>.json where the owner picks; Clear asks first (DEVICE-GAP 12)"
    why_human: "System save picker"
  - test: "Split screen with an Auto app and an Off app; an Ask pop-up window over an Auto app; Recents open"
    expected: "Screenshot paints the Off half black, a cdpClickAt there is refused app_off; a drag ending in the pop-up is refused app_ask; a screenshot with Recents open is refused (DEVICE-GAP 14 to 16)"
    why_human: "getBoundsInScreen against screenshot pixels, the overview_panel id on One UI Home and the Pixel launcher"
  - test: "With the default set to Off, install a new app from Play during a session and bring it to the front"
    expected: "Refused app_off without opening Rules first (DEVICE-GAP 17)"
    why_human: "Package-added receiver and getLaunchIntentForPackage under <queries>"
  - test: "Grant on an expired request; a held send left unanswered for a minute; a held send when the connection drops"
    expected: "'Request no longer pending' toast and the notification clears; the exported log shows timeout and cancelled, never declined (DEVICE-GAP 18, 19)"
    why_human: "Toast from the service and real timeouts and socket drops"
  - test: "Package visibility: One UI Home, the Pixel launcher, Samsung Keyboard and Gboard resolve through the new HOME and InputMethod <queries> entries"
    expected: "launchableFrom removes the home app and the keyboards from the default"
    why_human: "Package visibility differs by vendor"
---

# Quick task 261216-600: Verification Report

**Goal:** let the owner set each app to Auto, Ask or Off, queue Ask the way FSB does, and keep an audit log (Unit 2 of the owner's plan).
**Verified:** 2026-12-16T14:35:42Z, at `4438007` on `quick-261216-600`
**Status:** human_needed
**Re-verification:** No. This is the first verification.

Judged against PLAN.md's must_haves as amended by the review fixes that SUMMARY.md and REVIEW.md record (15 fixed, 4 deferred).

## Goal Achievement

### Observable Truths

| # | Truth (PLAN must_haves) | Status | Evidence |
|---|---|---|---|
| 1 | Every launcher app has a mode of Off, Ask or Auto, stored in prefs `app-access` as `default`, `mode.<pkg>` and a JSON `pending` list of `{pkg, at}`. The default is Auto and covers launcher apps only, with the home app and keyboards removed. An unloaded set fails closed, and a launch target is checked as a launcher app. | VERIFIED (amended by CR-02) | `AppAccess.kt:49-56` holds the keys. `readPolicy` (447-458) falls back to Auto. `covered()` (308-314): the home app, the keyboards and `NEVER_DEFAULT` (System UI, `android`, intent resolver) are never covered, and an empty set covers everything. CR-02 makes `answer` and `answerTarget` share `covered()`, with a cached `getLaunchIntentForPackage` check for packages missing from the set. `PlatformGestureSink.launch` can only open a package that has a launch intent. Tests: `thePrefsKeysAreDefaultModeAndPending`, `theDefaultCoversLauncherAppsOnlyAndAnUnloadedSetFailsClosed`, `theHomeAppAndTheKeyboardAreNeverCaughtByTheDefault`, `aTargetIsALauncherAppEvenWhenInstalledAfterTheLastRefresh` |
| 2 | The permission controller and the package installer always answer no_go, cannot be switched, stop the agent when they come to the front, and show as Blocked rows with their controls disabled. | VERIFIED | `refusal()` checks `locked()` first (`AppAccess.kt:90`). `setMode` and `readPolicy` refuse locked packages. In the service, the window-state check at :592 is `AppAccess.answer(pkg) == AppAccess.NO_GO`, then `stopAgent`. In `ControlPanel.kt:297-300`, `lockedRows` gets the Blocked `StatusBadge` and `Choice(enabled = false)` at alpha .6. Test: `lockedPackagesAreAlwaysNoGoAndCannotBeSwitched` |
| 3 | A NoGoList app with no override answers no_go and stops the agent as before. Set to Ask or Auto, it follows that mode and never sets selfDisabled. | VERIFIED | `modeOf` gives Off for a `NoGoList.refuses` app with no override, and `refusal` maps Off to NO_GO for it. Only the NO_GO branches set `selfDisabled` (`SafetySupervisor.kt:50-55, 72-76`). Tests: `aNoGoAppIsNoGoUntilTheOwnerSwitchesIt`, `aSwitchedNoGoAppFollowsItsModeAndTheLockedOnesNeverDo`, `noGoPackagesRefuseIncludingKids` (unchanged) |
| 4 | A plain app at Off answers app_off, and at Ask app_ask. Neither stops the agent, and both are checked after the locked, pairing-lost and advanced-protection checks. Both carry worded reasons, and app_ask's next step points at Grant in FSB, never at the notification. | VERIFIED | `SafetySupervisor.kt:77-93`: the stop codes come before the Off/Ask branch. `client.onRefusal` still stops only on locked, pairing_lost, no_go and advanced_protection. `ResultWords.kt:172-179` words both codes, and app_ask's next step says "under Rules, tap Grant", with no "notification". Tests: `theStopCodesWinOverOffAndAsk`, `offAndAskAreRefusedWithoutStoppingTheAgent`, `offAndAskTellTheAgentWhatTheOwnerCanDo`. The server's `phone-refusal-words` test passes |
| 5 | An app_ask refusal queues one request per package and posts one `fsb-requests` notification, "Agent asks to use <label>", with Grant and Deny. Grant needs device authentication on API 31 and up, and the notification is private on the lock screen. During a live session, a notification Grant grants only after an owner touch; otherwise it opens Rules and grants nothing. | VERIFIED (key link amended by WR-06) | `noteRefusal` calls `noteAsk`, which returns true only once (`AppAccess.kt:347-374`). `install` wires `onAsked` to `RequestNotifier.show`. `RequestNotifier.kt` sets the channel, title, `setAuthenticationRequired(true)` on API 31+, VISIBILITY_PRIVATE (SECRET on API 30), and a public version with no label. The service's `answerRequest` calls `AppAccess.routeRequest(..., agentSessionLive(), pauseLatch.paused)`, which uses `grantNow`. Tests: `aGrantOrDenyFromTheNotificationIsRoutedByWhetherItIsPendingAndWhoTapped`; `RequestAnswerTest` pins the call site |
| 6 | Grant (notification or Rules) sets Auto and clears the request. Deny clears it, and the package stays quiet for 10 minutes while the refusal still applies. Requests older than 24 h drop, and the list holds at most 50. | VERIFIED | `grant`, `deny`, `live` and `noteAsk` in `AppAccess.kt:347-428`, with constants at 53-56. The Rules tab calls `AppAccess.grant/deny(context, pkg)`, which goes through `resolve` and writes an audit row. Tests: `grantSetsAutoOnlyForAPendingRequest`, `denyClearsTheRequestAndKeepsThePackageQuietForTenMinutes`, `oldRequestsDropAndTheListHoldsFifty`, `aRequestPushedOutByTheCapTakesItsNotificationWithIt` |
| 7 | With an Off or Ask app in front, the leave tools with no ref pass decide(). Every package target of open_tab, navigate and switch_tab is checked. An http(s) target is checked against its resolved handler, or every candidate when the system would ask. The platform sink refuses with no handler or a refusing one. | VERIFIED | `leaves()` in `SafetySupervisor.kt:123`. `ActionExecutor.launch` (308-330) checks `installed`, then `answerTarget`, then `refusingHandler(urlHandlers(url))`. `switch_tab` uses `answerTarget`. `PlatformGestureSink.openUrl` (407-413) refuses on empty or refusing handlers. `UrlHandlers.pick` is pure. Tests: `theAgentCanLeaveAnOffAppButNotTouchIt`, `aWebAddressIsCheckedAgainstTheAppsThatWouldOpenIt`, `theDefaultHandlerAloneOpensAnAddressUnlessTheSystemWouldAsk`, `switchingToAnOffOrAskWindowIsRefused` |
| 8 | Windows and nodes of any non-Auto app never reach a snapshot, the injection scan or a trigger. no_go and app_off apps are hidden from list_tabs, recent apps and reply grants. Capability search offers only Auto apps, and an invoke checks its target. | VERIFIED | `WindowFilter.keep` drops non-null answers, and Projector, InjectionHook, LiveTriggers, Perception and WindowMapper all call it. The trigger arm refuses a non-Auto app in front. `appWindows`, `listAppWindows` (launchable and recent) and `ReplyGrant.verifiedCreator` use `AppAccess.hidden`. `CapabilityCatalog.offered` and `targetRefusal`, and the controller calls `targetRefusal` after the definition is known. CR-01 adds pixel masking and coordinate hit-testing for windows that are not in front. Tests: `theWindowFilterDropsAnAppThatIsNotAuto`, `searchOffersOnlyAppsThatAnswerAuto`, `anInvokeAnswersTheTargetsModeAndANoGoTargetKeepsItsCode`, `ShownWindowsTest` (7) |
| 9 | The audit log is a ring of 200 in `filesDir/phone-audit.json` with exactly time, package, tool, effect, consent and outcome. It is written through a temp file and a rename, excluded from both backup XMLs, and never holds typed text, values, refs, labels or shortcut ids. | VERIFIED | `AuditLog.kt`: `MAX_ENTRIES` 200, `encode` writes the six keys, and `write` goes to TEMP then `Files.move(ATOMIC_MOVE, REPLACE_EXISTING)` on the `fsb-audit` thread. WR-07 limits the tool to a closed `TOOLS` set, and `capabilityTool` reduces shortcut and reply slugs. Both XMLs exclude the file and its `.new` (3 sections). `BackupRulesTest` builds the excludes from `AuditLog.FILE/TEMP`. Tests: `theFileAndTheExportHoldExactlySixKeysPerRow`, `aPlantedValueOfLettersOnlyNeverReachesTheFileOrTheExport`, `theRingKeepsTheLastTwoHundredInOrder`, `noTempFileRemainsAfterAWrite` |
| 10 | The Rules tab shows the three kept facts, the default card, Pending requests with a count pill, Apps with search, 96 px icons at 40 dp and Off / Ask / Auto per row, and the Audit log with the last 20 rows, Show all, Export log (save picker, `fsb-phone-audit-<date>.json`, `{exportedAt, entries}`) and Clear log behind a confirmation. A Grant or a notification tap opens FSB on this tab. | VERIFIED (title amended by IN-08) | In `ControlPanel.kt`: `Rules`/`RulesLoaded` (226-316), `PendingCard` (325-397), `loadIcons` with `toBitmap(96, 96)`, `AppIcon` at 40 dp radius 12, `AuditCard` (451-506) with `CreateDocument("application/json")` and `openOutputStream(uri, "wt")` on IO, and the Clear `AlertDialog`. `ConsentActivity` reads `EXTRA_OPEN_RULES` in `onCreate` and `onNewIntent`. `ControlPanel` switches to Rules on a new `rulesRequest`. The default card is now titled "Default for apps you have not set" (IN-08, `c0eab3e`). `RulesCopyTest` has 11 cases |

**Score:** 10/10 truths verified.

### Deferred Items

| # | Item | Addressed In | Evidence |
|---|---|---|---|
| 1 | Rules, pending rows and the audit log reachable while unbound (IN-01) | Owner plan Unit 1 (quick task 261216-9nc) | Unit 1 routing returns Panel when "bound or panelRequested", and its check says "Unpaired, the pairing page shows Control panel." The plan's T-600-13 accepted this limitation for this task. |

### Required Artifacts

| Artifact | Status | Details |
|---|---|---|
| `safety/AppAccess.kt` | VERIFIED | 478 lines. Has `object AppAccess`, `AppAccessStore`, `grantNow`, `routeRequest`, `noteRefusal` and `refusingHandler`. Wired into SafetySupervisor, WindowFilter, the service, the executor, the sink, capability, vault and the Rules tab |
| `act/UrlHandlers.kt` | VERIFIED | `object UrlHandlers`. Wired in the service (`urlHandlers = { UrlHandlers.of(packageManager, it) }`) and in `PlatformGestureSink.openUrl` |
| `safety/AuditLog.kt` | VERIFIED | Contains `phone-audit.json`. Installed in `onServiceConnected`, written from noteRefusal, auditHeld, capability, vault and resolve, and read by the Rules tab |
| `indicator/RequestNotifier.kt` | VERIFIED | Contains `fsb-requests`. Called from `AppAccess.install` callbacks, `answerRequest`, `stopAgent` and `onDestroy` |
| `shell/RulesCopy.kt` | VERIFIED | Pure helpers and copy, used by ControlPanel and the service (`NO_LONGER_PENDING`) |
| `shell/ControlPanel.kt` | VERIFIED (amended) | `gsd-sdk verify.artifacts` reports "Missing pattern: Default for new apps". The title always lived in `RulesCopy.DEFAULT_TITLE`, and review fix IN-08 retitled it "Default for apps you have not set". The default card is present and wired (`Choice(...) { access.setDefault(...) }`) |
| `AppAccessTest.kt`, `AppAccessActionsTest.kt`, `AccessSitesTest.kt`, `AuditLogTest.kt`, `RulesCopyTest.kt` | VERIFIED | 30, 13, 5, 15 and 11 tests. All pass |

### Key Link Verification

`gsd-sdk query verify.key-links` could not resolve the plan's relative `from` paths, so each pattern was grepped by hand.

| From | To | Pattern | Status |
|---|---|---|---|
| SafetySupervisor.kt | AppAccess.answer | `AppAccess::answer` (line 7) | WIRED |
| WindowFilter.kt | AppAccess.answer | `AppAccess.answer(` (line 16) | WIRED. CR-02 means a package missing from the launcher set costs one cached `getLaunchIntentForPackage` per set refresh, so the read is not purely the snapshot |
| Service onAccessibilityEvent | stopAgent | `AppAccess.answer(pkg) == AppAccess.NO_GO` (592), then stopAgent (594) | WIRED |
| ActionExecutor.launch | AppAccess.refusingHandler | line 322; service wiring at 312 | WIRED |
| AppAccess.noteRefusal | AuditLog.record | `AuditLog.current?.record(` (251) | WIRED |
| RequestNotifier.kt | Service onStartCommand | `Uri.fromParts("package"` (102), getService with ACTION_GRANT/DENY | WIRED |
| Service onStartCommand | AppAccess.grantNow | Through `AppAccess.routeRequest(...)` (535), which calls `grantNow` (AppAccess.kt:154) | WIRED (amended by WR-06; the literal `AppAccess.grantNow(` is no longer in the service, and `RequestAnswerTest` pins the routed call) |
| ConsentActivity.kt | ControlPanel Rules tab | `EXTRA_OPEN_RULES` in onCreate and onNewIntent; `rulesRequest` passed (149) | WIRED |
| ControlPanel.kt | AuditLog.exportJson | `CreateDocument("application/json")` (461), `openOutputStream` on IO (465-466) | WIRED |
| BackupRulesTest | AuditLog.FILE/TEMP | lines 25-26 | WIRED |
| phone-refusal-words.test.ts | ResultWords.kt | `app_ask` entries through `textOf` | WIRED; the test passes |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| Rules: app rows | `rows` | `AppCatalog().query(packageManager)` on IO, then `launchableFrom` | Yes | FLOWING |
| Rules: modes | `policy` | `access.policy`, keyed on the prefs listener revision | Yes | FLOWING |
| Rules: pending | `pending` | `access.pending()` on IO, keyed on revision and a 30 s tick | Yes | FLOWING |
| Rules: audit rows | `entries` | `audit.recent(200)` on IO, keyed on `audit.revision` | Yes | FLOWING |
| Notification | label | `getApplicationLabel(getApplicationInfo(pkg))`, with the package as fallback | Yes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Android suite, assemble and forbidden scan | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` | BUILD SUCCESSFUL, 44 tasks executed. 72 suites, 665 tests, 0 failures, 0 errors, 1 skipped (the existing skip). "forbidden scan clean (12 needles)". `app-debug.apk` built | PASS |
| Server suite | `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 456 tests, 45 suites, 456 pass, 0 fail. Includes "an app the owner set to Off or Ask reads as the owner's choice, and Ask points at Grant in the app". Ran on Node v25.9.0, not the 24 the stack names | PASS |
| Server typecheck | `npx tsc --noEmit -p .` in `vendor/fsb/mcp` | exit 0 | PASS |

### Probe Execution

No probe is declared in PLAN or SUMMARY, and there is no `scripts/*/tests/probe-*.sh`. Skipped.

### Hard Rules (`git log 6412606..HEAD`, diff `-- . ':!.planning'`)

| Rule | Check | Result |
|---|---|---|
| The `"data""Sync"` substring | Count in the diff and in the commit messages | 0 and 0 |
| No all-packages query permission | Count in the diff; grep of `src/main` | 0 and 0 |
| No Co-Authored-By trailers | `git log --format=%B \| grep -ci co-authored-by`; `%(trailers:only)` | 0; no trailers at all |
| No emoji | Added lines and commit messages, U+1F000-1FAFF, U+2600-27BF, U+2B00-2BFF, U+FE0F | None. The only non-ASCII characters added are U+00B7, U+00D7, U+2019, U+2212 and U+25CF. The task's planning docs are clean too |
| Others' files untouched | `OverlayBadge.kt`, `IndicatorTest.kt`, `AgentNotifier.kt` in `--name-only` | Not present |
| Splash in ConsentActivity unchanged | Added or removed lines matching splash or brandfold; full diff read | 0. The diff adds only the `AppAccess` import, `rulesRequest`, `openRulesFrom` in onCreate and onNewIntent, a `LaunchedEffect`, the `rulesRequest` argument, and the IN-08 label |
| Commit subject format | `^[a-z]*(quick-261216-600): ` | Every one of the 24 commits matches |

### Requirements Coverage

| Requirement | Description | Status | Evidence |
|---|---|---|---|
| D-01 | Model, prefs keys and the pure refusal table | SATISFIED | Truths 1-4 |
| D-02 | Every call site, selfDisabled and the stop for no_go only, listings hide no_go and app_off | SATISFIED | Truths 3, 7 and 8. `NoGoList.` is called only from `AppAccess.kt` |
| D-03 | Words for app_off and app_ask; app_ask points at Grant | SATISFIED | Truth 4 |
| D-04 | `fsb-requests`, "Agent asks to use <label>", Grant and Deny to the service | SATISFIED in code; device behaviour is a human check | Truth 5 |
| D-05 | Audit ring, temp then rename, backup exclusion, fields, write points | SATISFIED | Truth 9; write points in noteRefusal, auditHeld, CapabilityController.complete, VaultController.audit and resolve |
| D-06 | Rules tab | SATISFIED in code; visuals are a human check | Truth 10 |
| D-07 | AppAccessTest, AuditLogTest, ResultWordsTest, phone-refusal-words, BackupRulesTest | SATISFIED | All present and passing |

No requirement is orphaned. The task maps to D-01 to D-07 only.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| (all added lines) | - | TODO, FIXME, XXX, TBD, HACK, PLACEHOLDER, "coming soon", "not yet implemented" | - | None found |
| `shell/ControlPanel.kt` | 280-283, 308 | `setDefault` and `setMode` run on the main thread. Their `live()` pass may make one cached `getLaunchIntentForPackage` binder call per pending package outside the launcher set | Info | Brief main-thread IPC, rare |
| `shell/ConsentActivity.kt` | 177 | Review fix IN-08 changed the label "Never opened by the agent" to "Kept from the agent". The plan allowed only the Rules-request edits in this file | Info | Recorded in SUMMARY; the splash is untouched |

### Known Risks Carried Forward (not must-have failures)

- **WR-05 (deferred, Warning).** The notification shade and heads-up notifications are System UI nodes, which answer Auto. They can show an Off or Ask app's notification content, such as email subjects and SMS codes from the default-Off Messages app, to a snapshot or screenshot. This predates the task. Truth 8 still holds as written, since it covers the app's own windows and nodes. The owner should decide whether to open the quick task the SUMMARY suggests.
- **IN-06 (deferred, Info).** The home app and the keyboards have no Rules row and answer Auto as targets. A keyboard with its own launcher activity can be opened by `open_tab` under a default of Off, and the owner cannot change that. This follows binding answer 1.
- **IN-09 (deferred, Info).** The Rules intent's `CLEAR_TOP` can finish a pairing scan in progress. While the export save picker is up, `ConsentActivity.showing` is false, so the agent is not blocked during it.
- **Flagged choices the owner may object to** (recorded in SUMMARY): a Sensitive app set to Auto records stills; an Off or Ask app in front may invoke an Auto app's capability; ref-less `back` or `go_back` can step through an Off app's back stack; `keyPress` Home or Back is not a leave tool; there is a narrow Grant race against an unrelated owner touch.

### Human Verification Required

Nothing was run on a phone, by design. `android/DEVICE-GAP.md` lists every check below as not run (items 1 to 19 and the "Not checked" bullets).

1. **Rules tab on a device:** icons, no package names, search, no home or keyboard row, badges in light and dark, the 30-row cap.
2. **Off app:** `app_off`, missing from `list_tabs`, the agent keeps running.
3. **Ask app:** `app_ask`, one "Agent asks to use <label>" notification.
4. **Lock screen:** label hidden; Grant asks for the unlock on Android 12 and later.
5. **Grant routing in a live session:** an owner tap grants. The agent's own click in the shade grants nothing and opens Rules over a closed shade. This also tests RESEARCH A2 (notification action to `onStartCommand`) and the Android 12 activity start from a service started by a notification action.
6. **Grant then retry; Deny then a looping agent:** after Grant the app is Auto; after Deny there is no notification for 10 minutes.
7. **URL handlers:** default handler at Off, the chooser case, and a verified App Link.
8. **Gmail:** at Off it stops the agent; at Auto it does not, and stills are recorded.
9. **System screens:** Blocked and disabled; the S24 Ultra's permission controller package suffix.
10. **Export and Clear** through the save picker.
11. **CR-01 on a device:** split screen masking and refusal, a pop-up drag, Recents (`overview_panel` on One UI Home and the Pixel launcher).
12. **CR-02 on a device:** a new install under a default of Off is refused at once.
13. **Stale Grant toast;** `timeout` and `cancelled` in the exported log.
14. **Package visibility:** HOME and InputMethod `<queries>` resolve One UI Home, the Pixel launcher, Samsung Keyboard and Gboard.

### Gaps Summary

No blocking gaps. All 10 must-have truths are implemented, wired and covered by passing JVM tests. I ran the Android suite (665 tests, `--rerun-tasks`), the server suite (456 tests) and the typecheck, and all passed. Every hard rule holds over `6412606..HEAD`. Two plan patterns are met in their amended form: the "Default for new apps" title, renamed by IN-08, and the literal `AppAccess.grantNow(` call in the service, moved behind `AppAccess.routeRequest` by WR-06. The remaining work is device verification, which the project rules route to `android/DEVICE-GAP.md` and which is listed above. Status is therefore `human_needed`.

---

_Verified: 2026-12-16T14:35:42Z_
_Verifier: Claude (gsd-verifier)_
