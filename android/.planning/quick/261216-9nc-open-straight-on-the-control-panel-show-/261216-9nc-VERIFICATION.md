---
phase: quick-261216-9nc
verified: 2026-12-16T16:25:11Z
status: human_needed
score: 11/11 must-haves verified
overrides_applied: 0
re_verification: false
human_verification:
  - test: "DEVICE-GAP 1. With the phone bound, open the app from the launcher; then unpaired; then tap Control panel and press Back; then Back while bound."
    expected: "Brand fold plays, then Overview when bound. Unpaired opens the pairing page with Accessibility settings | Control panel. Control panel opens unpaired, Rules included, Back returns to pairing. Bound, Back leaves the app."
    why_human: "Activity routing, splash and Back behaviour on a real launcher cannot be run in JVM tests."
  - test: "DEVICE-GAP 2. Look at the usage card in light and dark, run a short agent session, switch Today / 7 days / 30 days."
    expected: "135 degree orange gradient in light, flat orange in dark, white ink. Tokens, requests and cost are close to the agent's own usage report. The chips change numbers and labels."
    why_human: "Visual rendering, and live token counts through FSB MCP, need a phone and a real agent."
  - test: "DEVICE-GAP 3. Kill Switch visibility and effect."
    expected: "Shown only while FSB is on in Accessibility. Tapping it stops the agent, removes the pairing and turns FSB off."
    why_human: "Needs the accessibility service running on a device."
  - test: "DEVICE-GAP 4. Notification colour on One UI (S24 Ultra) and a Pixel (RESEARCH A2)."
    expected: "Red, reads 'Bound. Kill stops the agent and turns FSB off.', Kill action does what the Kill Switch does."
    why_human: "Vendor rendering of setColorized on a connectedDevice foreground notification."
  - test: "DEVICE-GAP 5. On Android 14+, swipe the notification away; then repeat after a Kill (RESEARCH A1)."
    expected: "It comes back at once, red and ongoing. After a Kill nothing comes back."
    why_human: "Delete intent delivery to the bound service and startForeground from it are platform behaviour."
  - test: "DEVICE-GAP 6. Turn FSB on in Accessibility."
    expected: "The notification shows at once (FOREGROUND_SERVICE_IMMEDIATE)."
    why_human: "Display timing is platform behaviour."
  - test: "DEVICE-GAP 7. Fresh install, Android 13+: first open with FSB off; and with FSB on, including a cold start."
    expected: "Permission dialog once after the splash, never again. Never shown with FSB on, and the agent is not stopped."
    why_human: "The system permission dialog cannot be driven in JVM tests."
  - test: "DEVICE-GAP 8. Settings tab version line."
    expected: "Centred, monospace, triangle glyph then the version."
    why_human: "Centring is pinned only as source text; layout needs a screen."
  - test: "DEVICE-GAP 9. A Claude Code session through FSB MCP."
    expected: "The hub stamps 'Claude'; the footnote prices at Claude Opus 4.7 list price."
    why_human: "End-to-end hub-to-phone pricing needs a live session."
  - test: "DEVICE-GAP 10. With the panel open, turn FSB on in Accessibility and come back; then turn it off."
    expected: "Kill Switch appears as soon as the service connects, and disappears when it goes."
    why_human: "Reactive service state on a device."
  - test: "DEVICE-GAP 11. Android 13+, pairing stored, FSB off: let the dialog show, press Home, turn FSB on, return from recents within 10 minutes."
    expected: "Dialog in front, agent not stopped, pairing kept. After answering, a permission screen stops the agent as before."
    why_human: "Review WR-02 path; depends on how the permission controller survives Home."
  - test: "DEVICE-GAP 12. Fresh install, Android 13+, leave the app during the splash."
    expected: "The dialog does not show until the pairing page is in front again."
    why_human: "Lifecycle gating of the ask on a device."
  - test: "DEVICE-GAP 13. Unpaired, open the panel, Scan pairing QR, scan, Allow pairing."
    expected: "Overview shows sent / expired / turn on Accessibility / Wi-Fi failed."
    why_human: "Camera scan and pairing flow."
  - test: "DEVICE-GAP 14. While bound, Pair a new terminal and pair again."
    expected: "Binding tile shows about 59 d as soon as the pairing lands."
    why_human: "Live pairing."
  - test: "DEVICE-GAP 15. After a Kill, open Control panel and go to Sessions."
    expected: "Asks for FSB to be turned on to list sessions, not 'No recorded sessions yet.'"
    why_human: "Needs a real Kill and stored recordings."
  - test: "DEVICE-GAP 16. About 360 dp wide at 130 percent font size, large token count."
    expected: "The figure shrinks to fit instead of ending in an ellipsis."
    why_human: "Text auto-size rendering."
  - test: "DEVICE-GAP 17. While paired, turn FSB off in Accessibility (not via Kill), open the panel."
    expected: "Header reads FSB off; Overview says paired but FSB is off."
    why_human: "Needs a stored binding and the service toggled on a device."
  - test: "DEVICE-GAP 18. Leave the Overview open across midnight."
    expected: "Within a minute, Today restarts from the new day."
    why_human: "Wall-clock behaviour of the one-minute tick in a live composition."
  - test: "DEVICE-GAP 19. On Android 14+, swipe the notification away several times."
    expected: "Note whether each re-post sounds or vibrates (review IN-08)."
    why_human: "Channel alert behaviour on a new post is vendor and platform dependent."
---

# Quick task 261216-9nc: Verification Report

**Goal:** On the pairing screen, Control panel in place of the vault, and the app opens straight on the control panel when bound (owner item 1). Real metrics in the orange card: tokens, cost, requests, success rate and when the pairing expires (item 2). The version centred horizontally (item 5). "Kill Switch" in place of "Stop agent" (item 7). A red, always-visible notification with a "Kill" action (item 8).
**Verified:** 2026-12-16T16:25:11Z
**Status:** human_needed
**Re-verification:** No. This is the first verification.
**Scope:** worktree `/private/tmp/fsb-261216-9nc`, branch `quick-261216-9nc`, `6f63e84..d4f9789` (22 commits). No phone, emulator or adb was used.

## Goal Achievement

### Observable Truths (PLAN must_haves)

| # | Truth | Status | Evidence |
|---|---|---|---|
| 1 | Bound opens on the Overview. Unpaired opens on the pairing page, with the row Accessibility settings and Control panel. The panel, Rules included, opens unpaired. Back leaves the panel only while unbound. The Bound page is gone. The splash is unchanged. | VERIFIED | `ConsentActivity.kt:147-170` is a `when` over `shellScreen(stopped.isNotEmpty(), qr != null, bound, panel)`. `:236-237` holds the row Accessibility settings and Control panel (`openPanel`). `:145` uses `BackHandler(backReturns(...))`. In `git diff 6f63e84`, the whole `else if (bound && qr == null) Page {...}` block is deleted. The reconnecting text, Pause/Resume, pair-failed and "Scan a fresh code" are now at `ControlPanel.kt:196-216`. The splash lines `:88-92, :101-106` are unchanged; the only addition is `:93 splashPlays = splash`. |
| 2 | `shellScreen(stopped, qrUnderReview, bound, panelRequested)` is one pure function giving Stopped, Review, Panel or Pairing. | VERIFIED | `ShellScreen.kt:11-16`. `ShellScreenTest.everyStateRoutesToItsScreen` checks all 16 rows, and `backReturnsToPairingOnlyWhileUnbound` checks 8 rows. |
| 3 | The header shows the state. The card: 135 degree #ff6b35 to #ff8c42 (flat in dark), 18 dp, white ink; tokens and cost with range labels, Requests, Success rate (100.0% with none), a full-width Binding tile, a 20% hairline, then the To agent, From agent and Screenshots breakdown. Chips default to 30 days. A footnote sits under the card. | VERIFIED (one documented addition) | Header: `ControlPanel.kt:139`, `ShellScreen.kt:29-34`. Card: `ControlPanel.kt:243-245` (`cssAngleBrush(135f, productAccent "ff6b35", productTint "ff8c42")`, flat `orange` when `luminance < .5`, `RoundedCornerShape(radiusLg = 18)`), `:247` white ink. Tiles: `:249-266`. Hairline: `:260`. Footnote: `:269`. Labels: uppercase, 12 sp, 0.5 sp letter spacing, alpha .9 (`:283`). Values are bold with auto-size up to 24 sp (`:284-285`). Chips: `:217-221`, with the default `OverviewCopy.defaultRange = Month` (`OverviewCopy.kt:44`). Binding: `OverviewCopy.kt:63-73`. Rate: `UsageMeter.kt:452-456`. The addition: the header also reads "FSB off" when a binding with time left is stored and the service is off (review IN-01, `98f6aab`). That is a fifth state beyond the four the truth lists, and it replaces "Not paired" only in that case. |
| 4 | From agent is ceil(chars/4) for every mcp frame except ping and pong, never device:paired. To agent is ceil((json - image)/4), counted only when send() returned true, at both result sites. Screenshots use the tier resize, then ceil(w/28) x ceil(h/28). | VERIFIED | `BridgeClient.kt:301-316`: device:paired and pong return early, and `metered = type.startsWith("mcp:") && type != "mcp:ping"`. Result sites: `:211 if (open.send(json)) ... onResultSent` and `:334 if (webSocket.send(json) && metered) ... onResultSent`. Maths: `UsageMeter.kt:442` (`(chars+3)/4`), `:308` (`json.length - image.length`), and `:309-312` (`jpegBounds`, `resized`, `count`). `Envelope.kt:33-46` escapes none of `/`, `+` or `=`, so the subtraction is exact. `VisionTokens` (`UsageMeter.kt:21-58`) matches the reference `resized_size` in vision-coordinates.md line for line. Independently, I recomputed all 9 pinned rows with the reference Python, and every one matched (2000x1500 standard gives 1270x952). Tiers come from vision.md: "Claude 4.7 and later", 2,576 px, 4,784. The behaviour test `BridgeClientTest.aResultIsMeteredOnlyWhenTheSocketTookItAtBothResultSites` uses a `GatedSocket` that returns false. |
| 5 | Usage lives in SharedPreferences `phone-usage`, one JSON bucket per local day and model, pruned after 30 days, with synchronized writes. Keys hold only model ids or `unknown`. | VERIFIED | `UsageMeter.kt:399 PREFS = "phone-usage"`. Key `d/<day>/<model>` (`:262`). Bucket JSON (`:247-249`). Prune (`:386-394`). `@Synchronized` on inbound, resultSent, totals and setPriceAs (`:293, :305, :325, :356`). Key validation: `MODEL ^[a-z0-9.-]+$` and `KEY` (`:405-406`). `modelInEffect` (`:367-374`) takes only the asset's mapped ids. The single process (no `android:process` in the manifest) means the Overview and the service share one meter. |
| 6 | Cost = (To agent + screenshots) x input + From agent x output, from the vendored table (Claude maps to claude-opus-4-7 at $5/$25) plus the supplement. A known priceAs overrides. Unknown models cost $0. | VERIFIED | `UsageMeter.kt:345 pricing.cost(slot.model, b.textIn + b.imageTokens, b.textOut)`. `:149-152` gives 0.0 when there is no rate. The supplement (`:165-173`) holds the seven rates in CONTEXT. Asset: `pricing_source_date` 2026-05-14 (line 2); `"Claude" -> claude-opus-4-7` (lines 224-225); opus-4-7 at 5.0/25.0 (line 33). Parity: upstream minus the one emoji `OpenClaw` key equals the asset (checked with Python). `knownPriceAs()` is at `:364`. |
| 7 | The hub stamps a top-level `client` from clientInfo at `agent:register` and strips any caller value. The phone reads the top level only, then the visual-session client, then the last model, and works with no `client`. | VERIFIED | `adapt.ts:64 phoneClientLabel`, `:84 stampPhoneClient`. In `bridge.ts:2687` the label is set at register, `:2703` reads it from the place, and `:2709` stamps it. Upstream already sends clientInfo: `runtime.ts:47 setClientInfoSupplier(() => server.server.getClientVersion())` and `agent-scope.ts:258 payload.clientInfo = clientInfo`, so the data flows. On the phone, `BridgeClient.kt:344-347` handles `clientOf`, and the null fallback is at `UsageMeter.kt:373`. Tests: `phone-slot.test.ts` (3 new) and `BridgeClientTest.theClientIsReadAtTheTopLevel...`. |
| 8 | A red #dc2626 Kill Switch shows while the service runs, with the caption, and calls `stopAgent()`. The Agent controls, Phone vault, App access and Vol tiles are gone. "Saved logins and cards" opens vault settings. | VERIFIED | `ControlPanel.kt:64-71` uses `Color(KillSwitch.RED)`, where `KillSwitch.kt:17 RED = 0xFFDC2626`. `:228 if (serviceOn) KillSwitchButton(stop)`. `serviceOn` comes from `activeState.collectAsState()` (`:98`). The stop chain: `ConsentActivity.kt:144 { PhoneAccessibilityService.active?.stopAgent() }` to `:164 ControlPanel(scan, vault, stop, ...)`. Caption: `OverviewCopy.kt:17-18`. A grep of ControlPanel and ConsentActivity finds no "Agent controls", "Phone vault", "Vol", "App access", "Per app", "Stop agent" or `StopButton`. `:227 Secondary(SAVED_LOGINS, onClick = vault)` leads to `VaultActivity` with no `AUTH_ID`, which is `VaultSettings()` (`VaultActivity.kt:77`). |
| 9 | The notification is colorized #dc2626 and immediate on 12+, with the text "<state>. Kill stops the agent and turns FSB off." and a Kill action. A swipe re-posts it through the REPOST delete intent, request code 6. | VERIFIED | `AgentNotifier.kt:76-77` (`setColor(KillSwitch.RED.toInt())`, `setColorized(true)`), `:90` (IMMEDIATE behind `S`), `:25`, `:74-75` (text), `:85` ("Kill" with the `kill` PendingIntent to `KillSwitch.ACTION`), `:62-67, :79` (`setDeleteIntent(repost)` with `KillSwitch.REPOST`), `:127 REPOST_REQUEST = 6`. Service: `PhoneAccessibilityService.kt:524-530`. Re-post guard `:1157`: `active === this && ::notifier.isInitialized && !supervisor.selfDisabled` under `notificationLock`. `stopAgent` sets `selfDisabled` under the same lock (`:1162`) before `stopForeground` (`:1177`). So only a live service re-posts. |
| 10 | POST_NOTIFICATIONS is asked at most once, on 13+, from the pairing page only, while the service is neither connected nor enabled. | VERIFIED | `NotificationAsk.kt:27-28 due(...)`. `ConsentActivity.kt:166-169` calls it only in the Pairing branch, not in Review. `:180-209`: the ask waits out the splash, then `lifecycle.withResumed`, reads all checks at that moment, and writes `ASKED_KEY` before `launch`. The enabled parse is the pure `NotificationAsk.serviceEnabled` (`:41-49`), table-tested. The manifest declares the permission (line 10). |
| 11 | Settings ends with the triangle glyph (U+25BD) plus versionName, centred, monospace, 0.4 em. | VERIFIED | `ControlPanel.kt:164-166`: `Text("▽" + versionName, Modifier.fillMaxWidth(), textAlign = TextAlign.Center, fontFamily = mono, letterSpacing = 0.4.em)`. It is the last item in the Settings branch. `mono = FontFamily.Monospace` (`ProductUi.kt:27`). |

**Score:** 11/11 truths verified.

### Owner asks to truths

| Owner item | Delivered by | Status |
|---|---|---|
| 1. Control panel in place of the vault; opens on the panel when bound or after pairing | Truths 1, 2 | VERIFIED |
| 2. Tokens, cost, requests, success rate, pairing expiry in the orange card | Truths 3-7 | VERIFIED (accuracy against a real agent: human check 2 and 9) |
| 5. Version centred | Truth 11 | VERIFIED in source (visual: human check 8) |
| 7. "Kill Switch" in place of "Stop agent" | Truth 8 | VERIFIED |
| 8. Red, always-visible notification with "Kill" | Truth 9 | VERIFIED in source (One UI colour and swipe re-post: human checks 4, 5) |

### Specific confirmations requested

| Check | Result | Evidence |
|---|---|---|
| `shellScreen` routing table; Bound page gone; its content in Overview | Confirmed | Truths 1 and 2 |
| 4 chars per token; images excluded from text; 28 px patches; standard and high-res downscale | Confirmed | Truth 4. The reference algorithm was recomputed independently. |
| Cost from the vendored table plus the supplement; unknown at $0 with a truthful footnote | Confirmed | Truth 6. Footnote at `OverviewCopy.kt:114-128`: only priced models make a price claim. `unknown` adds "Calls from an agent this phone cannot name are counted but not priced." (`:106, :124`). |
| Counting only on a successful send | Confirmed | `BridgeClient.kt:211, :334`, with a behaviour test |
| Notification red 0xFFDC2626, colorized, Kill, re-post only for a live service; the Kill Switch still calls `stopAgent()` | Confirmed | Truths 8 and 9 |
| POST_NOTIFICATIONS ask cannot make the service stop itself (WR-02) | Confirmed within the open window, with one bounded residual (see Warnings) | `PhoneAccessibilityService.kt:609-610` exempts `.permissioncontroller` while `ConsentActivity.awaitingNotificationPermission` is set. `:1184-1187`: `deviceUiVisible()` includes it, so `privateSurfaceVisible` (`:222-223`) refuses agent requests before any NO_GO path, the observation stop at `:1036-1042` included. |
| Version centred, monospace, triangle prefix | Confirmed | Truth 11 |
| No emoji | Confirmed | Scanned every added line in `git diff 6f63e84` plus SUMMARY and REVIEW for U+1F000-1FAFF, U+2600-27BF, U+2B00-2BFF, VS16 and ZWJ. The only hits were the maths ceiling brackets U+2308/2309 in CONTEXT and RESEARCH, which are not emoji. The asset has 0. |
| Forbidden foreground-service-type substring | Confirmed absent | 0 added lines in the diff, 0 in the untracked SUMMARY and REVIEW, and the `checkForbidden` Gradle task printed "forbidden scan clean (12 needles)". |
| No QUERY_ALL_PACKAGES | Confirmed | Not in the manifest. The only added mentions are rule statements in CONTEXT and RESEARCH. |
| `indicator/OverlayBadge.kt` untouched | Confirmed | `git diff --quiet 6f63e84` passes, and no commit touches it |
| No Co-Authored-By in `git log 6f63e84..HEAD` | Confirmed | 0 of 22 commits |
| SessionJournal and Diagnostics untouched (D-03) | Confirmed | Not in `git diff --stat 6f63e84` |

### Required Artifacts

| Artifact | Status | Details |
|---|---|---|
| `record/UsageMeter.kt` | VERIFIED | 458 lines; `class UsageMeter`, VisionTokens, jpegBounds, Pricing, the supplement. Wired from the service hooks (`:279-282`) and the Overview (`ControlPanel.kt:223, :240`). |
| `record/UsageStore.kt` | VERIFIED | `interface UsageStore`, `PrefsUsageStore`. Used by `UsageMeter.install` (`UsageMeter.kt:430`). |
| `assets/mcp-pricing-data.json` | VERIFIED | Upstream minus one key. Provenance and sha256 are in `vendor/fsb/UPSTREAM.md:21`. |
| `shell/ShellScreen.kt` | VERIFIED | Used by `ConsentActivity.kt:145, :147` and `ControlPanel.kt:139` |
| `shell/OverviewCopy.kt` | VERIFIED | Used throughout the Overview |
| `shell/NotificationAsk.kt` | VERIFIED | Used by `ConsentActivity.kt:193-199, :321` |
| `UsageMeterTest`, `ShellScreenTest`, `IndicatorTest` (+4), `NotificationAskTest`, `OverviewCopyTest` | VERIFIED | All green in the forced run. IndicatorTest has 0 removed lines, and the bilbao tree has no uncommitted work in it. |
| `vendor/fsb/mcp/src/phone/adapt.ts` | VERIFIED | `phoneClientLabel` and `stampPhoneClient`, wired in `bridge.ts` |

### Key Link Verification

| From | To | Status | Evidence |
|---|---|---|---|
| `BridgeClient` sendResult / accept | `UsageMeter.resultSent` | WIRED | `BridgeClient.kt:211, :334` lead to `PhoneAccessibilityService.kt:280-282` |
| `BridgeClient` accept | `UsageMeter.inbound` | WIRED | `BridgeClient.kt:316` leads to `PhoneAccessibilityService.kt:279` |
| `bridge.ts _preparePhoneSend` | `stampPhoneClient` | WIRED | `bridge.ts:2709` |
| `ConsentActivity.Shell()` | `shellScreen` | WIRED | `ConsentActivity.kt:147` |
| Overview | `UsageMeter.totals` | WIRED | `ControlPanel.kt:223` (install on IO), `:240` (`remember(changes, range, now) { meter.totals(range) }`) |
| `AgentNotifier` | `onStartCommand` REPOST | WIRED | `AgentNotifier.kt:65` leads to `PhoneAccessibilityService.kt:524` |
| Pairing branch | `NotificationAsk.due` | WIRED | `ConsentActivity.kt:167` leads to `:198` |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| AnalyticsCard tokens, cost, requests, rate | `meter.totals(range)` | Buckets written by `inbound` and `resultSent`, from live bridge frames | Yes. Same-process singleton; `version` StateFlow triggers recompute. | FLOWING |
| Cost model | `client` on the frame | Hub stamp from MCP SDK `getClientVersion()` at register | Yes | FLOWING |
| Screenshot tokens | `payload["image"]` | `PerceptionResult.toHandle()` (`PhoneAccessibilityService.kt:1303`) | Yes | FLOWING |
| Binding tile | `TokenStore.readExpiresAt()` | `produceState` keyed on `bound` and `bindingVersion` (`ControlPanel.kt:101-104`) | Yes | FLOWING |

### Behavioral Spot-Checks and Test Results

| Command | Result | Status |
|---|---|---|
| `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` | BUILD SUCCESSFUL, but the tests were UP-TO-DATE, so I reran with `--rerun` | PASS |
| `./gradlew :app:testDebugUnitTest --rerun :app:assembleDebug` | BUILD SUCCESSFUL. 76 suites, 723 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`, skipped at the base too). `checkForbidden`: clean (12 needles). APK assembled. | PASS |
| `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` (from the worktree root) | 461 tests, 46 suites, 461 pass, 0 fail | PASS |
| `npx tsc --noEmit -p .` in `vendor/fsb/mcp` | exit 0 | PASS |
| Reference resize recomputation (Python port of vision-coordinates.md `resized_size`) | All 9 pinned rows match on both tiers | PASS |
| Pricing asset parity (upstream minus the emoji key) | equal; 0 emoji | PASS |

Note: the local Node is v25.9.0, not the project's Node 24 target. The suite passed on 25.

### Probe Execution

Step 7c: SKIPPED. The plan declares no probes, and there are no `scripts/*/tests/probe-*.sh` for this task.

### Requirements Coverage

| Requirement | Description | Status | Evidence |
|---|---|---|---|
| D-01 | Routing | SATISFIED | Truths 1, 2 |
| D-02 | Overview | SATISFIED | Truths 3, 8 |
| D-03 | Meter and cost | SATISFIED | Truths 4-7 |
| D-04 | Notification | SATISFIED | Truths 9, 10 |
| D-05 | Version | SATISFIED | Truth 11 |
| D-06 | Tests | SATISFIED | UsageMeterTest, ShellScreenTest, IndicatorTest (+4), NotificationAskTest, OverviewCopyTest, BridgeClientTest (+3), phone-adapt and phone-slot `node --test` |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| (all modified files) | none | TBD / FIXME / XXX / TODO / placeholder | none | No debt markers |
| `shell/ConfirmationActivity.kt` | 119 | `Text("Stop")` on the confirmation overlay | Info | Not the red "Stop agent" button that item 7 named. It is unchanged and still calls `stopAgent()`. It is listed only in case the owner wants that control renamed too. |

### Warnings (no blockers)

1. **WR-02 has a bounded residual.** The exemption for FSB's own notification ask lasts at most `NotificationAsk.OPEN_MS`, 10 minutes (`NotificationAsk.kt:25, :34`). Suppose the dialog stays unanswered for longer than that, the owner turns FSB on in Accessibility in the meantime, and then returns to the still-pending dialog. The permission controller would then reach `AppAccess.NO_GO` at `PhoneAccessibilityService.kt:611`, and `stopAgent` would revoke the stored secret. The review's fallback, "skip the ask while a stored binding exists", was not implemented.
   - The cap is a deliberate trade-off. While the ask is open, every agent request is refused.
   - The path needs an unanswered system dialog to survive Home for more than 10 minutes.
   - Device check 11 covers the case under 10 minutes. Whether the dialog survives Home at all is platform behaviour.
   - This is not a blocker for the truth as written in the PLAN.
2. **The header has a fifth state, "FSB off".** Review IN-01 added it (`ShellScreen.kt:30`) beyond the four states the truth and D-02 list. It is intentional and more accurate than "Not paired" when a binding with time left is stored and the service is off.
3. **Some UI pins are source-text checks only.** The Kill Switch gate, the hook lambdas in the service and the version's centring are checked only as source text (review IN-06, skipped part). Their behaviour is left to device checks 3, 8 and 10.

### Info

- **IN-10 was skipped.** A forward clock jump prunes real buckets. The reasoning in REVIEW "## Fixes" holds: the loss is bounded to 30 days of counters.
- **IN-05 was half skipped.** An image that does not parse is counted as neither text nor screenshot. This matches what the hub forwards to the model.
- **The cost direction differs from FSB's recorder,** as binding answer 1 requires. The SUMMARY records it for the owner.

### Human Verification Required

All 19 checks come from `android/DEVICE-GAP.md`: section "On 2026-12-16, quick task 261216-9nc ...", items 1-9 and review-fix items 10-19. They are listed in full in the frontmatter. The ones the owner named:

1. **One UI colouring** (check 4). Is the notification red on the Galaxy S24 Ultra (RESEARCH A2)?
2. **Swipe re-post on Android 14+** (checks 5 and 19). Does it come back ongoing and red, never after a Kill (RESEARCH A1)? Does each re-post alert (IN-08)?
3. **The permission dialog** (checks 7, 11 and 12):
   - it is asked once, after the splash, only with FSB off;
   - with the dialog pending, turning FSB on does not stop the agent;
   - it does not show from the background.
4. **Live token counts through FSB MCP** (checks 2 and 9):
   - the card is close to the agent's own usage report;
   - a Claude Code session is priced at Claude Opus 4.7.

The rest are routing and Back (1), the Kill Switch (3 and 10), immediate display (6), the centred version (8), unpaired pairing feedback (13), the Binding tile after a re-pair (14), Sessions after a Kill (15), auto-size (16), "FSB off" (17) and the midnight rollover (18).

### Gaps Summary

There are no gaps. Every must-have truth is backed by code that is substantive, wired and fed with real data. The forced unit-test run, the server suite and the typecheck all pass. The status is human_needed because the owner's colour, swipe, permission-dialog and live-pricing items can only be confirmed on a phone, and none was used.

---

_Verified: 2026-12-16T16:25:11Z_
_Verifier: Claude (gsd-verifier)_
