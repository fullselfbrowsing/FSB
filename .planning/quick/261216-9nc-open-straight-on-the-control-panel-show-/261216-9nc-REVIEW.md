---
phase: quick-261216-9nc
reviewed: 2026-12-16T15:56:22Z
depth: deep
files_reviewed: 28
files_reviewed_list:
  - README.md
  - android/DEVICE-GAP.md
  - android/app/src/main/assets/mcp-pricing-data.json
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/record/UsageMeterTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OverviewCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PhoneDesignTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - vendor/fsb/UPSTREAM.md
  - vendor/fsb/mcp/src/bridge.ts
  - vendor/fsb/mcp/src/phone/adapt.ts
  - vendor/fsb/mcp/test/phone-adapt.test.ts
  - vendor/fsb/mcp/test/phone-slot.test.ts
findings:
  critical: 0
  warning: 7
  info: 10
  total: 17
status: issues_found
---

# Quick task 261216-9nc: Code Review Report

**Reviewed:** 2026-12-16T15:56:22Z
**Depth:** deep
**Files Reviewed:** 28
**Status:** issues_found

## Narrative Findings (AI reviewer)

## Summary

The scope is `git diff 0380de6..HEAD -- . ':!.planning'` on branch `quick-261216-9nc`: 28 files across five commits. I read it against CONTEXT D-01 to D-06, the binding answers and the SUMMARY's deviations. I traced:
- the bridge hooks into every caller of `sendResult`: the gate, the vault, capabilities and the accept path;
- the hub stamp into `stampDevice` and every reader of `client` on the phone;
- the ask into the service's no-go guard on `onAccessibilityEvent`.

I ran both suites:
- `./gradlew :app:testDebugUnitTest`: 711 tests, 0 failures, 1 skipped, and the forbidden scan is clean.
- `node --import tsx --test` on `phone-adapt` and `phone-slot`: 102 pass.

**What holds up:**
- **The token maths is a faithful port.**
  - `resized` and `fits` match Anthropic's reference Java line for line, with `(x + 27) / 28` for ceilDiv and `Math.rint` half-to-even.
  - Every row in the Vision docs passes, along with the A4 example.
  - `tierFor` handles the date suffix through backtracking.
  - Zero and extreme dimensions cannot crash or loop.
- **`jpegBounds` is bounds-safe.** It is safe on truncated, malformed and non-JPEG input, and both hooks are wrapped in `runCatching` anyway.
- **Excluding the image string is exact.** `EnvelopeCodec.escape` does not escape `/`, so `json.length - image.length` is precisely the non-image text.
- **Counting is right at both sites.** A result is counted only when `send()` returns true. Held results (`hold = true`) return before the accept-path send, so no request is counted twice. Ping, pong and `device:paired` are excluded at both layers.
- **Formatting does not depend on the locale.** All number formatting pins `Locale.US`, so no locale changes separators or digits.
- **Privacy holds.**
  - Bucket keys are validated model ids (`^[a-z0-9.-]+$`), and values are counters.
  - Nothing from the screen, typed text, refs or labels is persisted.
  - The hub label comes from a fixed set of six. Any top-level `client` the caller sent is removed, so the stamp cannot be spoofed at the top level.
  - Nothing new crosses the bridge from the phone.
- **The Kill paths still work.** The Kill Switch still calls `stopAgent()`. The notification's Kill action is still `KillSwitch.ACTION`. The Vol-down x3 path is unchanged.
- **The re-post guard is correct.** `stopAgent` sets the `@Volatile` `selfDisabled` before `stopForeground`.
- **The project rules hold.**
  - `OverlayBadge.kt` is untouched.
  - There are no emoji, no forbidden FGS-type substring and no `QUERY_ALL_PACKAGES`.
  - No commit has a Co-Authored-By trailer.

There are no blockers. The defects are in four areas:
- **Safety UI that does not react to state.** The Kill Switch can be hidden while the agent is live (WR-01).
- **The one-time notification ask has a time-of-check / time-of-use gap.** The permission dialog can come to the front after FSB is turned on. The service treats that as a no-go screen: it stops the agent, deletes any stored secret, and turns FSB off (WR-02).
- **Feedback and data that the new routing hides or leaves stale:**
  - pairing status from the unpaired panel (WR-03);
  - a footnote that claims prices it did not apply (WR-04);
  - a Binding tile that goes stale after a re-pair (WR-05);
  - a false "No recorded sessions yet." (WR-06);
  - truncated headline numbers (WR-07).
- **Tests that check the source text rather than behaviour (IN-06).**

## Warnings

### WR-01: The Kill Switch's visibility comes from a snapshot that only refreshes on ON_RESUME, so it can be hidden while the agent is live

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:203-205`

**Issue:** `serviceOn` is set once when the composable is created, and again only on `Lifecycle.Event.ON_RESUME`. `PhoneAccessibilityService.active` is not Compose state. Whenever the service connects, or reconnects, while the panel is already resumed, `serviceOn` stays `false`:
- The system rebinds the service after a crash while the owner has the panel open.
- The owner enables FSB in Accessibility and presses Back before `onServiceConnected` has run.

Meanwhile `HandsetState.bound` (a StateFlow) flips to `true`, so the header reads "Bound" and Pause works, but the red Kill Switch is missing.

The reverse also happens. If the service goes away without a stop reason while the panel is resumed, the button stays on screen. `stop` then calls `active?.stopAgent()` on null and silently does nothing.

The Bound page this replaces showed its stop button whenever `bound` was true, which was reactive. This is a regression of the in-app safety control. The notification and Vol-down x3 still work.

**Fix:** Drive visibility from reactive state, and give feedback when there is no service.
```kotlin
val bound by HandsetState.bound.collectAsState()   // already passed in
var serviceOn by remember { mutableStateOf(PhoneAccessibilityService.active != null) }
LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { serviceOn = PhoneAccessibilityService.active != null }
if (serviceOn || bound) KillSwitchButton(stop)
```
Better still, expose `active` as a `StateFlow<PhoneAccessibilityService?>` (set in `onServiceConnected`, cleared in `onDestroy`) and collect it.

### WR-02: The one-time POST_NOTIFICATIONS ask can still put the permission dialog in front of a running service, which stops the agent, deletes a stored secret and turns FSB off

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:168-182` (guard at `PhoneAccessibilityService.kt:604-609`)

**Issue:** Both service checks run once, before `notificationAsk.launch`. After that, nothing stops the service from turning on while the dialog is still pending. Two concrete paths:

1. **The owner leaves the dialog unanswered.**
   - The owner presses Home and enables FSB in Accessibility settings.
   - The owner returns to FSB from recents.
   - `GrantPermissionsActivity` is still on top of FSB's task. The service gets `TYPE_WINDOW_STATE_CHANGED` for `com.google.android.permissioncontroller`, and `AppAccess.answer(...) == NO_GO`.
   - Then `stopAgent("A blocked app came to the front.")` runs, followed by `KillSwitch.revoke(filesDir) { disableSelf() }`.
2. **The owner leaves during the splash.**
   - `LaunchedEffect(Unit)` keeps running while the activity is stopped, because the composition is still alive.
   - After `delay(BrandFold.TOTAL_MS)` it writes the flag and calls `launch`, with FSB in the background.
   - Either background-activity-start rules block the dialog, and the one and only ask is used up with nothing shown, so the red Kill notification never appears in the shade on 13+.
   - Or the dialog is queued in FSB's task and reaches the front later, as in path 1.

Neither path needs FSB to be unpaired. Say FSB was turned off in Accessibility while a binding was stored, and the ask has never run on this install, for example after updating to this build. Then path 1 deletes the stored secret: the pairing is lost.

The codebase already has the pattern for this exact dialog: `PairScanActivity.awaitingCameraPermission`, which the guard exempts at line 605. NotificationAsk's KDoc says "The service has no exemption for this dialog, and gets none." That holds only if the dialog can never outlive the check, and it can.

**Fix:** Do both of the following.
- Gate the launch on RESUMED, and re-check immediately before launching:
  ```kotlin
  LaunchedEffect(Unit) {
      if (splashPlays) delay(BrandFold.TOTAL_MS)
      lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
          if (/* re-read granted, asked, active, enabled */ due) {
              prefs.edit().putBoolean(NotificationAsk.ASKED_KEY, true).apply()
              awaitingNotificationPermission = true
              notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)
          }
          cancel() // once
      }
  }
  ```
- Add `ConsentActivity.awaitingNotificationPermission`, which works like the camera flag:
  - set it before `launch`;
  - clear it in the result callback, and when window focus returns;
  - honour it in the service's guard next to the camera flag.

  If the owner wants no exemption at all, then at least skip the ask while a stored binding exists (`TokenStore(filesDir).readSecret() != null`), so path 1 cannot delete a pairing.

### WR-03: A pairing started from the unpaired control panel loses all of its status feedback

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:133-158`, `ControlPanel.kt:183-186,200`

**Issue:** With `panel == true` and `bound == false`, the user starts on the Overview and taps "Scan pairing QR". The scanner returns, Review shows, and the user taps Allow pairing. `authorizePair` then sets `scanned = null`, and `shellScreen(false, false, false, true)` routes back to `Panel`. But `pairingStatus` is rendered only by `PairingPage`, and the Overview shows `pairFailed` only `if (bound && ...)`. So every outcome of that flow is invisible:
- "Pairing request sent."
- "This pairing code expired. Scan a fresh code.", from both the scanner callback and `authorizePair`.
- "Enable Full Self Browsing in Accessibility before the code expires." on the PendingPair path.
- A failed Wi-Fi pairing (`pairFailed`).

The user sees only "Not paired. Scan the pairing QR...", with no sign of what happened. Before this change the panel was unreachable unpaired, so these messages always appeared on the pairing page.

**Fix:** Render the same status on the unbound Overview:
```kotlin
} else {
    Text(OverviewCopy.NOT_PAIRED)
    val status = ConsentCopy.pairingStatus(pairingStatus, pairFailed)
    if (status.isNotBlank()) Text(status)
}
```
To make that possible, pass `pairingStatus` into `ControlPanel` and `Overview`. Alternatively, set `panel = false` in `authorizePair` and in the scanner callback when the phone is not bound, so the pairing page shows the result.

### WR-04: The footnote claims a list price for calls that were priced at $0

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewCopy.kt:98-104`

**Issue:** `UsageMeter.UNKNOWN` buckets cost $0 because `rate("unknown") == null`. This happens with:
- a server that sends no `client`;
- an agent whose clientInfo is not one of the six labels, such as Gemini CLI, Grok or Hermes;
- a pricing asset that failed to load.

Even so, the footnote says:
- for `models == {"unknown"}`: "Priced at each agent's default model list price as of 14 May 2026", over a "$0.0000" cost tile;
- for `{"claude-opus-5-5", "unknown"}`: "...as of 16 Dec 2026", silently covering the unpriced share.

`OverviewCopyTest.theFootnoteNamesOnePricedModelOrEachAgentsDefault` pins both of these misleading strings as correct. When the asset fails to parse, `Pricing.parse("{}")` produces the same claim, ending "list price.".

**Fix:** Name the unpriced share.
```kotlin
val unpriced = models.any { pricing.rate(it) == null }
val priced = models.filter { pricing.rate(it) != null }.toSet()
val base = /* existing one-model / each-agent sentence over `priced`, or "Not priced." when priced is empty */
return ESTIMATED + base + if (unpriced) " Calls from an agent this phone cannot name are counted but not priced." else ""
```
Update the test rows for `{UNKNOWN}` and `{opus-5-5, UNKNOWN}`.

### WR-05: After "Pair a new terminal" while bound, the Binding tile keeps the old binding's expiry

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:195-197`

**Issue:** `produceState(null, bound)` re-reads `TokenStore` only when `bound` changes.

Here is the re-pair flow while bound:
1. Scan, then Review. The panel leaves the composition.
2. Allow. `authorizePair` sets `scanned = null` straight away, and the panel recomposes.
3. `produceState` reads the old `expiresAt` before `device:paired` has arrived.
4. `device:paired` calls `store.write(...)` with the new expiry, and `HandsetState.paired` sets `bound.value = true`. That value is already true, so the StateFlow does not emit and nothing re-reads.

So the tile shows the previous terminal's time left and "until" date. If the old one was nearly expired, it says "3 h" on a fresh 60-day binding until the user leaves the panel.

**Fix:** Key the read on a signal that moves with every binding write, for example a `HandsetState.bindingVersion` that `paired()` and `stop()` increment:
```kotlin
val bindingVersion by HandsetState.bindingVersion.collectAsState()
val binding by produceState<Pair<Long?, Boolean>?>(null, bound, bindingVersion) { ... }
```
Alternatively, also re-read on `ON_RESUME` and whenever `reconnecting` changes.

### WR-06: Now that the panel is reachable with the service off, the Sessions tab claims there are no recordings

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:268,274`

**Issue:** `Sessions` reads `PhoneAccessibilityService.active?.sessionRows().orEmpty()`. Before this change the panel required `bound`, so the service was always there. Now the pairing page's "Control panel" button opens it with FSB off in Accessibility. That happens on any unpaired visit, and after a Kill, which turns FSB off.

In that state, `active` is null and the tab says "No recorded sessions yet." even when recordings exist on disk. An owner who just used the Kill Switch is told their recorded sessions are gone.

**Fix:** Tell the two cases apart:
```kotlin
val service = PhoneAccessibilityService.active
if (service == null) { Panel { Text("Turn FSB on in Accessibility to list recorded sessions.") }; return }
```
Better still, read the journal from `filesDir` without the service.

### WR-07: The headline usage numbers are cut off with an ellipsis at ordinary values and font scales

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:252-256` (used at 224-246)

**Issue:** `Metric` renders values with `maxLines = 1, overflow = TextOverflow.Ellipsis`.

On a 360 dp-wide phone, a half-width tile is about 130 dp: 360 minus 2x24 dp column padding, minus 2x20 dp card padding, minus a 12 dp gap, halved. At 24 sp bold:
- "150,000,000" already overflows at font scale 1.0.
- At font scale 1.3, "1,234,567" overflows, which is about a day of screenshot-heavy use.
- The breakdown tiles are about 78 dp each at 16 sp. "12,345,678" overflows at 1.0.

The result reads "1,234,5..." on the card's main figure. The number is the content, so this is information loss, not styling.

**Fix:** Let values shrink or wrap rather than truncate. Either:
- use `softWrap = true` without `maxLines`;
- use Compose's `autoSize = TextAutoSize.StepBased(minFontSize = 14.sp)` on `BasicText`;
- or switch to compact notation over 1M ("1.23 M") with the exact figure in `contentDescription`.

## Info

### IN-01: The header says "Not paired" next to a Binding tile that shows time left

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:183,195-197`; `ShellScreen.kt:27`

**Issue:** Suppose FSB is switched off in Accessibility without a kill. `bound` is false, but the secret and expiry stay on disk. The Overview then reads "Not paired. Scan the pairing QR your terminal prints to bind this phone." while the Binding tile shows "59 d, until 14 Feb". The owner may re-pair when turning the service back on would do.

**Fix:** When the service is off and a secret exists, say so: for example, "Paired, but FSB is off in Accessibility. Turn it on to reconnect."

### IN-02: "Success rate" can read 100.0% after failures

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt:431-432`

**Issue:** `%.1f` rounds 99.95% and above up to "100.0%". With 2,000 or more requests, one failure is invisible.

**Fix:** When `ok < requests`, cap the display at "99.9%". Alternatively, floor to one decimal.

### IN-03: The totals and the Binding countdown do not move with time

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:217,233`

**Issue:** `remember(changes, range) { meter.totals(range) }` recomputes only on a write. So "Today" keeps yesterday's numbers past midnight until the next agent call. `val now = System.currentTimeMillis()` is read during composition, so "23 h" never counts down and "Expired" never appears while the panel stays open.

**Fix:** Add a minute ticker (`produceState(System.currentTimeMillis()) { while (true) { delay(60_000); value = System.currentTimeMillis() } }`), and key both `totals` and the binding values on it.

### IN-04: Kill red is a literal instead of the design token

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:65`; `indicator/AgentNotifier.kt:76`

**Issue:** `Color(0xFFDC2626)` and `0xFFDC2626.toInt()` duplicate `FsbTokens.danger` (`"dc2626"`). The project rule is that colours come from `FsbTokens`.

**Fix:** Use `FsbTokens.color(FsbTokens.danger)`, and `FsbTokens.color(FsbTokens.danger).toArgb()` in the notifier.

### IN-05: `jpegBounds` decodes the whole string again when the prefix already proves it is not a JPEG, and an unparseable image is dropped from both counts

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt:67-71,290-294`

**Issue:**
- **The double decode.** `sofBounds` returns `null` in two different cases: when the bytes run out, and for a definite "not a JPEG" (no `FF D8`, a scan before the frame header, or a bad marker). Either way, `jpegBounds` then decodes the entire base64 a second time. The second decode cannot succeed, and it runs inside the meter's lock on the OkHttp reader thread.
- **The lost image.** `resultSent` subtracts `image.length` from the text even when `jpegBounds` returns null. An image that does not parse is therefore counted as neither text nor screenshot. Its tokens vanish rather than being estimated.

**Fix:** Have `sofBounds` return a tri-state: found, need more bytes, or not a JPEG. Retry the full decode only for "need more bytes". When an image string is present and does not parse, count it as text: subtract only when a screenshot was counted.

### IN-06: Several tests check the source text, not the behaviour they claim

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt:37-70`; `indicator/IndicatorTest.kt` (the two source tests); `shell/ShellScreenTest.kt:74-116`; `shell/PhoneDesignTest.kt:42-50`; `record/UsageMeterTest.kt`

**Issue:**
- **The safety-relevant parse is untested.** The `ENABLED_ACCESSIBILITY_SERVICES` parse (`split(':')`, `trim`, `unflattenFromString`, compared with `ComponentName`) is asserted only as substrings. No test feeds it the short form (`pkg/.PhoneAccessibilityService`), the full form, other services, whitespace, null or empty. A misparse would show the dialog while FSB is on.
- **The Kill Switch and the meter wiring are pinned only as strings.** The `serviceOn` gate and the hook lambdas in the service could be wrong in behaviour and still pass.
- **The centring test proves only that the text is present,** not that it is centred.
- **`UsageMeterTest` has no case that crosses midnight,** such as a request at 23:59 with its result after midnight, and no case where the time zone changes.

**Fix:**
- Extract `internal fun fsbEnabled(setting: String?, pkg: String, cls: String): Boolean`, which needs only string parsing and no `ComponentName`, and table-test it.
- Add meter tests that move `now` across midnight between `inbound` and `resultSent`, and that switch `zone`.

### IN-07: A REPOST on the main thread can race a `stopAgent` running on another thread

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:1142`

**Issue:** `repostNotification()` checks `!supervisor.selfDisabled` and then calls `startForeground`. `stopAgent` also runs from refusal callbacks off the main thread, and between that check and the call it can set `selfDisabled`, run `stopForeground(STOP_FOREGROUND_REMOVE)` and call `stopSelf()`. The REPOST then makes the stopped service foreground again, with a live-looking "Kill" notification, until `disableSelf()` takes effect.

The window is small. If `disableSelf` does not tear the service down, the notification persists.

**Fix:** Post the stop's notification teardown to the main thread, as `showStopped` already is, so the REPOST and the stop are ordered. Alternatively, re-check `selfDisabled` after `startForeground` and call `stopForeground(STOP_FOREGROUND_REMOVE)` if it flipped.

### IN-08: Each swipe-and-repost is a new notification that alerts again on an IMPORTANCE_DEFAULT channel

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt:33,49-53,81`

**Issue:** `setOnlyAlertOnce(true)` suppresses alerts only on updates to an existing notification. After the user dismisses it, `startForeground(ID, ...)` posts a fresh one, so the channel's default sound or vibration fires on every swipe.

**Fix:** Either:
- create the channel with `setSound(null, null)` and `enableVibration(false)`; changing settings on an existing channel needs a new channel id, plus a migration that deletes the old one;
- or accept the sound, and log it in DEVICE-GAP.

### IN-09: Re-registering without clientInfo erases the stored label

**File:** `vendor/fsb/mcp/src/bridge.ts:2681-2685`

**Issue:** An `agent:register` that carries an existing `agentId` but no `clientInfo` replaces the place with `client: null`. The agent's later calls then reach the phone unlabelled, and the meter falls back to the last model or `unknown`. A different caller that supplies the same `agentId` can also overwrite the label; that affects pricing only.

**Fix:** `client: phoneClientLabel(clientInfo) ?? slot.agentIds?.get(agentId)?.client ?? null`.

### IN-10: A forward clock jump permanently prunes every real bucket

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt:358-376`

**Issue:** `add()` prunes against `today()` from the wall clock. If the clock is set months ahead, even briefly, the next counted call deletes all 30 real days, both in memory and in prefs. Nothing recovers them when the clock is corrected.

**Fix:** Do not prune when `day` is more than one or two days past the newest stored bucket's day. Alternatively, prune only at `install()`, against the newer of today and the latest stored day.

---

_Reviewed: 2026-12-16T15:56:22Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_

## Fixes

Applied on 2026-12-16 on branch `quick-261216-9nc`, from `abcb5f2` to `d4f9789`. There are 16 commits, each titled `fix(quick-261216-9nc): ...`, with no trailer. No phone or emulator was used, and `adb` was not run. The device checks these fixes need are items 10 to 19 in `android/DEVICE-GAP.md` (commit `d4f9789`).

| Finding | Result | Commit |
|---|---|---|
| WR-01 | Fixed | `54f8e18` |
| WR-02 | Fixed | `582c382` |
| WR-03 | Fixed | `5574334` |
| WR-04 | Fixed | `1a49cb8` |
| WR-05 | Fixed | `3211508` |
| WR-06 | Fixed | `53e8cda` |
| WR-07 | Fixed | `3a7bde0` |
| IN-01 | Fixed | `98f6aab` |
| IN-02 | Fixed | `e286b53` |
| IN-03 | Fixed | `f6b098e` |
| IN-04 | Fixed | `8b643ed` |
| IN-05 | Fixed in part; the image-as-text half was skipped | `485b81f` |
| IN-06 | Fixed in part; the Compose-only pins were skipped | `582c382`, `3211508`, `98f6aab`, `aebdb32` |
| IN-07 | Fixed | `7df002b` |
| IN-08 | `setOnlyAlertOnce(true)` kept and pinned; the per-swipe alert logged as a device check | `7df002b` |
| IN-09 | Fixed | `284cc6a` |
| IN-10 | Skipped | none |

### WR-01: fixed in `54f8e18`

- `PhoneAccessibilityService.active` is now backed by a StateFlow, `activeState`. It is set in `onServiceConnected` and cleared in `onDestroy`, as before.
- The Overview collects `activeState`, so the Kill Switch shows and hides with the service while the panel is resumed. It is no longer a snapshot that only `ON_RESUME` refreshed.
- Device check 10.

### WR-02: fixed in `582c382`

**The launch.**
- The ask waits for the splash, then for `lifecycle.withResumed`. It reads every check at that moment.
- It writes the asked flag, marks the ask open, and only then launches.
- A launch that throws marks nothing open.

**The exemption.**
- `ConsentActivity.awaitingNotificationPermission` is the open window: `NotificationAsk.open(openedAt, elapsedRealtime)`.
- The service honours it next to the camera flag, in the no-go guard. It also counts it in `deviceUiVisible()`, so the agent cannot act on the dialog.

**When the exemption clears.**
- On the result (granted, denied or dismissed), once the screen has focus again, as the camera flag does.
- When the activity is destroyed other than for a rotation.
- When the activity is destroyed after the answer arrived.
- It is not saved once answered. It is restored from saved state only while still open.
- It can never outlive `NotificationAsk.OPEN_MS`, 10 minutes. An earlier clock, as after a reboot, also closes it.

**The parse.**
- The `ENABLED_ACCESSIBILITY_SERVICES` parse is now the pure `NotificationAsk.serviceEnabled(setting, pkg, cls)`.
- It is table-tested: the full and short class-name forms, other services, whitespace, `null`, empty, `":"`, an entry with no class or no package, a lookalike class, and another package.

Device checks 11 and 12.

### WR-03: fixed in `5574334`

- `ControlPanel` takes `pairingStatus`.
- The unpaired Overview shows `ConsentCopy.pairingStatus(pairingStatus, pairFailed)` under its sentence. That covers "sent", "expired", "turn on Accessibility" and the Wi-Fi failure.
- Device check 13.

### WR-04: fixed in `1a49cb8`

- Only priced models make the price claim.
- When `unknown` is in the range, the footnote adds "Calls from an agent this phone cannot name are counted but not priced."
- A named model with no price gets its own "Calls at <model> are counted but not priced."
- `{unknown}` alone, or an empty pricing table, claims no list price.
- `{claude-opus-5-5, unknown}` names Opus 5.5 and adds the unpriced sentence.
- The rows `OverviewCopyTest` had pinned were rewritten as `theFootnoteNeverClaimsAListPriceForCallsItCouldNotPrice`.

### WR-05: fixed in `3211508`

- `HandsetState.bindingVersion` moves on in `paired()`, which runs after `store.write`.
- The Binding read is keyed on `bound` and `bindingVersion`.
- It is not bumped in `stop()`. The Stopped screen replaces the panel there, and `KillSwitch.revoke` runs after `HandsetState.stop`, so a bump there would read the secret before it is removed.
- A behaviour test drives `paired()` twice through a `ContextWrapper` and `MemoryPrefs`.
- Device check 14.

### WR-06: fixed in `53e8cda`

- Sessions collects `activeState`.
- With no service it shows "Turn FSB on in Accessibility to list recorded sessions." instead of "No recorded sessions yet."
- It reloads when the service connects.
- Reading the journal from `filesDir` without the service was not done. Two `SessionJournal` instances over one file could race the service when it connects.
- Device check 15.

### WR-07: fixed in `3a7bde0`

- `Metric` values use Material3's `autoSize = TextAutoSize.StepBased(minFontSize = 10.sp, maxFontSize = 24 or 16 sp)` on one line.
- The ellipsis is kept only as the last resort, for a figure still too long at 10 sp.
- Device check 16.

### IN-01: fixed in `98f6aab`

- `OverviewCopy.pairedButOff(bound, serviceOn, expiresAt, hasSecret, now)` is true when the phone is not bound, the service is off, a secret is stored, and the expiry is still ahead. A null expiry also counts, as `reconnectAuth` allows.
- The header reads "FSB off". The Overview says "Paired, but FSB is off in Accessibility. Turn it on to reconnect."
- The binding read moved from the Overview up into `ControlPanel`, which needs it for the header.
- Device check 17.

### IN-02: fixed in `e286b53`

- `formatRate` floors to one decimal with integer arithmetic, so it does not depend on the locale.
- It reads "100.0%" only with no requests, or when every request succeeded.
- 1,999 of 2,000 reads "99.9%".
- The pinned "66.7%" for 2 of 3 is now "66.6%".

### IN-03: fixed in `f6b098e`

- A one-minute `produceState` tick in `ControlPanel` keys the totals, the Binding tile and IN-01's check.
- Device check 18.

### IN-04: fixed in `8b643ed`

- `FsbTokens.danger` is `#dc2626` only in light. The dark product hue is `darkDanger`, `#e57373`. So per the instruction, the Kill red is one named constant: `KillSwitch.RED = 0xFFDC2626`.
- The notification uses `.setColor(KillSwitch.RED.toInt())`, still exactly 0xFFDC2626.
- The Kill Switch button uses `Color(KillSwitch.RED)`.
- Tests pin the value and its relation to `FsbTokens.danger`.

### IN-05: the double decode fixed in `485b81f`; the image-as-text half skipped

**Fixed.**
- `sofBounds` returns `FrameScan.Found`, `NeedMore` or `NotJpeg`.
- `jpegBounds` decodes the whole string again only on `NeedMore`.
- A new test covers all three outcomes.

**Skipped: counting an unparsed image as text.**
- The hub never gives the model a phone image as text. `phoneImage` in `tools/screenshots.ts` turns an image that fails its JPEG or PNG signature check into `SCREENSHOT_CAPTURE_FAILED`. An image that passes the check reaches the model as an image block.
- The phone sends only JPEG.
- So counting the base64 at 4 characters per token would overstate the cost by an order of magnitude. Leaving it out matches what the model receives.

### IN-06: fixed in part

**Fixed.**
- The accessibility-setting parse is extracted and table-tested (`582c382`).
- The new behaviour tests are:
  - the open window of the notification ask (`582c382`);
  - the binding version (`3211508`);
  - `pairedButOff` (`98f6aab`);
  - a request at 23:59:30 whose result comes after midnight, and a time-zone change east then west (`aebdb32`).

**Skipped: turning the remaining Compose pins into behaviour tests.** These are the Kill Switch gate, the meter hook lambdas in the service, and the version's centring. The project has no Compose UI test or Robolectric harness, and adding one is outside this task. Those pins stay as source checks, and the device checks cover them.

### IN-07: fixed in `7df002b`

- `notificationLock` guards the re-post's check and post, and the refresh's.
- `stopAgent` sets `selfDisabled` under the same lock, before `stopForeground(STOP_FOREGROUND_REMOVE)`.
- A post already past its check finishes before the stop removes it. A later post sees the stop.

### IN-08: `setOnlyAlertOnce(true)` kept; the per-swipe alert is a device check

- `setOnlyAlertOnce(true)` was already set. It is now pinned by `IndicatorTest`.
- As the review says, it does not silence a fresh post after a swipe.
- Two fixes were not made:
  - a new silent channel, which needs a new id and resets the owner's settings for the channel;
  - `setSilent(true)` on the re-post, which moves the notification into a "silent" group whose rendering varies by vendor.

  Neither can be checked without a device.
- The question is logged under Not checked in DEVICE-GAP, and is device check 19.

### IN-09: fixed in `284cc6a`

- Re-registering keeps `phoneClientLabel(clientInfo) ?? the place's current label ?? null`.
- So a re-register with no clientInfo, with a name FSB does not map, or with only a version does not erase a known label.
- A known name still replaces it.
- There is a new `node --test` case in `phone-slot.test.ts`. It fails against the old line and passes with the fix.
- `vendor/fsb/UPSTREAM.md` notes the behaviour.

### IN-10: skipped

- The wall clock alone cannot tell a forward jump from the owner not using the agent for days.
- The suggested guard, skipping the prune when today is more than one or two days past the newest bucket, only defers the loss. The first call writes a bucket on the jumped day, and that bucket becomes the newest.
- Pruning only at `install()` against the newer of today and the newest stored day still prunes against the jumped clock.
- A guard that does protect has to keep data past the 30 days that D-03 and `daysOlderThanThirtyArePruned` specify.
- The loss is at most 30 days of usage counters, after a deliberate clock change. The fix carries more risk than the problem.

### Final test results

| Command | Result |
|---|---|
| `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`, with the test task forced to rerun | BUILD SUCCESSFUL. 723 tests, 0 failures, 0 errors, 1 skipped (711 before the fixes). Forbidden scan clean (12 needles). The debug APK was assembled. |
| `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`, from the worktree root | 461 tests, 461 pass, 0 fail. |
| `npx tsc --noEmit -p .`, in `vendor/fsb/mcp` | Exit 0. |
