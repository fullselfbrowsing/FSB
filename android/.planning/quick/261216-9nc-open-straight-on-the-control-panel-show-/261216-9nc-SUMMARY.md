---
quick_id: 261216-9nc
status: complete
verification: human_needed
date: 2026-12-16
---

# Quick task 261216-9nc: open straight on the control panel, show real tokens and cost, and name the stop a Kill Switch

Unit 1 of the owner's plan of 2026-12-16: items 1, 2, 5, 7 and 8.

## What changed

- **Routing.** The app opens on the control panel whenever the phone is bound. The pairing page's second button is "Control panel" instead of the vault. The old Bound page is gone; its reconnecting text, Pause and Resume, and "Scan a fresh code" now sit on Overview.
- **Usage card.** The orange card shows total tokens, total cost, requests, success rate and the binding's time left, for Today, 7 days or 30 days, with a To agent / From agent / Screenshots breakdown and a footnote on how the figures are estimated.
- **Meter.** Each agent call is counted at the bridge, only when its result was sent:
  - text at 4 characters per token, with the screenshot left out;
  - screenshots in 28 px patches after Anthropic's resize rule for the priced model's tier.

  Prices come from FSB's table plus the current Claude models. The hub now stamps the agent's client name on each frame it sends a phone.
- **Kill Switch.** "Stop agent" is now a red Kill Switch, and still calls the same stop.
- **Notification.** The notification is red, with a Kill action. It comes back after a swipe while the service is live. The pairing page asks once for the notification permission.
- **Version.** It is centred, in monospace, with the triangle prefix.

## Review and verification

- **Review** (`261216-9nc-REVIEW.md`): 0 critical, 7 warnings, 10 info items.
  - All seven warnings are fixed (commits `54f8e18..d4f9789`).
  - IN-05, IN-06 and IN-08 are fixed in part. IN-10, pruning after a clock jump, is skipped; the reasons are in the review's Fixes section.
- **Verification** (`261216-9nc-VERIFICATION.md`): human_needed, 11/11 must-haves.
- **Tests:** 723 Android unit tests (1 skipped, as at the base) and 461 server tests pass, and the server type-checks clean.
- **Residual risk from WR-02:** FSB's own notification ask is exempt from the stop for 10 minutes at most. If the owner leaves that dialog unanswered for longer, turns FSB on in the meantime, and then returns to it, the permission screen in front still stops the agent and ends the pairing.
- **Not changed:** the "Stop" button on the approval sheet during an agent action keeps its name. The owner asked only about "Stop agent".


## Task 1

The phone now counts the tokens and cost of each agent call at the bridge and keeps them per local day and model. Text is counted at 4 characters per token. Screenshots are counted with Anthropic's resize rule for the priced model's tier. Prices come from FSB's own table plus current Claude models. The hub now stamps the agent's client label on every frame it sends a phone. The meter is installed and wired, but has no UI yet; Task 2 adds it to the Overview.

### Commits

| Commit | Subject |
|---|---|
| `8c7105e` | feat(quick-261216-9nc): stamp the agent's client name on each frame the hub sends a phone |
| `fbfa296` | feat(quick-261216-9nc): count the tokens and cost of each agent call on the phone |

No commit has a trailer. Base for the diff gates: `6f63e84`.

### Files

Created:
- `android/app/src/main/assets/mcp-pricing-data.json`
- `android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageStore.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/record/UsageMeter.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/record/UsageMeterTest.kt`

Modified:
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`: the two hooks, the two result sites and `clientOf`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`: the import, the two hook lambdas after `client.onActivity`, and `observationHandler.post { UsageMeter.install(this) }`. Nothing else changed.
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt`: three tests, a `GatedSocket` and a `metered(...)` helper. `TestSocket` is unchanged.
- `vendor/fsb/mcp/src/phone/adapt.ts`
- `vendor/fsb/mcp/src/bridge.ts`
- `vendor/fsb/mcp/test/phone-adapt.test.ts`
- `vendor/fsb/mcp/test/phone-slot.test.ts`
- `vendor/fsb/UPSTREAM.md`

Not changed (each is checked with `git diff --quiet 6f63e84`):
- `agent-scope.ts`
- `vendor/fsb/mcp/data/mcp-pricing-data.json`
- `OverlayBadge.kt`
- `IndicatorTest.kt`

### Test counts

| Suite | Result |
|---|---|
| Android, `./gradlew :app:testDebugUnitTest :app:assembleDebug` | 73 suites, 689 tests, 0 failures, 0 errors, 1 skipped (already skipped at the base). The build is green and `check-forbidden.mjs` is clean (12 needles). |
| `UsageMeterTest` (new) | 21 tests, 0 failures |
| `BridgeClientTest` | 25 tests (22 before, 3 new), 0 failures |
| Server, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 460 tests in 46 suites, 460 pass, 0 fail. Four are new: two in `phone-adapt`, two in `phone-slot`. |
| Typecheck, `npx tsc --noEmit -p .` in `vendor/fsb/mcp` | clean |

The plan's whole `<verify>` command was run after both commits and printed VERIFY-PASSED.

I also ran two mutation checks and restored the file after each:
- Making `sendResult` call `onResultSent` even when `send()` returns false fails `BridgeClientTest`.
- Making `stampPhoneClient` a no-op fails both new `phone-slot` tests.

### Public names as committed (what Tasks 2 and 3 grep for)

Package `com.fullselfbrowsing.phone.record`. Import each name on its own; never use `record.*`.

```kotlin
interface UsageStore { fun read(): Map<String, String>; fun write(key: String, value: String); fun remove(keys: Collection<String>) }
class PrefsUsageStore(private val prefs: SharedPreferences) : UsageStore

internal object VisionTokens {
    data class Tier(val maxEdge: Int, val maxTokens: Int)
    val STANDARD = Tier(1568, 1568); val HIGH_RESOLUTION = Tier(2576, 4784)
    fun count(w: Int, h: Int): Int
    fun resized(w: Int, h: Int, tier: Tier): Pair<Int, Int>
    fun tierFor(model: String): Tier
}
internal fun jpegBounds(base64: String): Pair<Int, Int>?          // width to height

class Pricing internal constructor(val sourceDate: String, rows, clients) {
    data class Rate(val inputPerMTok: Double, val outputPerMTok: Double, val sourceDate: String)
    val sourceDate: String                                        // "2026-05-14" from the asset
    fun rate(model: String): Rate?
    fun modelFor(client: String?): String?
    fun cost(model: String, input: Long, output: Long): Double
    fun models(): List<String>                                    // sorted, de-duplicated
    companion object { const val SUPPLEMENT_DATE = "2026-12-16"; fun parse(json: String): Pricing }
}

enum class UsageRange(val days: Int) { Today(1), Week(7), Month(30) }
data class UsageTotals(val textIn: Long, val textOut: Long, val imageTokens: Long, val screenshots: Long,
    val requests: Long, val ok: Long, val costUsd: Double, val models: Set<String>) { val tokens: Long }

class UsageMeter(store: UsageStore, val pricing: Pricing, clock: () -> Long = System::currentTimeMillis,
    zone: () -> ZoneId = { ZoneId.systemDefault() }) {
    val version: StateFlow<Long>
    fun inbound(id: String?, type: String, chars: Int, client: String?)
    fun resultSent(id: String, success: Boolean, json: String, image: String?)
    fun totals(range: UsageRange): UsageTotals
    fun priceAs(): String?
    fun setPriceAs(model: String?)
    companion object {
        const val PREFS = "phone-usage"; const val PRICE_AS = "priceAs"; const val UNKNOWN = "unknown"
        const val ASSET = "mcp-pricing-data.json"
        @Volatile var current: UsageMeter?                        // private set
        fun install(context: Context): UsageMeter                 // reads and prunes before it returns: off the main thread only
        internal fun use(meter: UsageMeter?)                      // tests
        fun textTokens(chars: Int): Long
        fun formatTokens(n: Long): String                         // "1,234,567"
        fun formatCost(usd: Double): String                       // "$1.2346"
        fun formatRate(ok: Long, requests: Long): String          // "100.0%" with no requests
    }
}
```

`bridge/BridgeClient.kt`:
```kotlin
var onInbound: ((id: String?, type: String, chars: Int, client: String?) -> Unit)? = null
var onResultSent: ((id: String, result: HandleResult, json: String) -> Unit)? = null
```

`vendor/fsb/mcp/src/phone/adapt.ts`:
```ts
export function phoneClientLabel(clientInfo: unknown): string | null
export function stampPhoneClient<T extends Record<string, unknown>>(frame: T, client: string | null): T
```

`vendor/fsb/mcp/src/bridge.ts`: `interface AgentPlace { owner: string; lastUsedAt: number; client: string | null }`.

### Cost direction (binding answer 1)

Cost is counted from the model's side:
- The input is the To agent text plus the screenshot tokens, priced at the input rate.
- The output is the From agent text, priced at the output rate.
- In a bucket, `textIn` is the To agent text: the results the phone sent, which the model reads.
- `textOut` is the From agent text: the request frames the phone received, which the model wrote.

FSB's recorder (`mcp-pricing.js estimateMcpCost`) prices the other way. It counts the tool request as input (`tin`) and the result as output (`tout`). So the same call gives different numbers on the phone and in FSB.

### Pins and choices recorded

- **1270x952 (binding answer 5).** For 2000x1500 on the standard tier, the reference code gives 1270x952 and the Vision docs table prints 1269x952. Both cost 1,564 tokens. The KDoc on `VisionTokens` and a comment in the test row say so, and the test asserts 1270x952.
- **The emoji key (binding answer 4).** The asset is the vendored upstream table with one 5-line block removed: the second `OpenClaw` key in `client_default_model`, whose name ends in an emoji. Nothing else changed, the final newline included.
  - The parity test rebuilds the asset from upstream and asserts that it contains no code point in U+1F000 to U+1FAFF or U+2600 to U+27BF.
  - `UPSTREAM.md` records the removal and the sha256.
  - `Pricing.modelFor` compares labels by ASCII letters and digits, so "OpenClaw" followed by any symbol still maps to claude-sonnet-4-6.
- **Haiku 5.5's long-prompt rate (binding answer 6).** It is ignored. The supplement carries the base rate, $0.10 / $0.50, and a comment names the $0.50 / $2.50 rate for prompts over 100k tokens.
- **Prices were re-checked** on 2026-12-16 against platform.claude.com/docs/en/about-claude/pricing.md, which was reachable. All seven supplement rates match the plan:
  - Opus 5.5: $4 / $20
  - Opus 5: $5 / $25
  - Opus 4.8: $5 / $25
  - Sonnet 5.5: $2 / $10
  - Sonnet 5: $2 / $10 (now the standard price)
  - Haiku 5.5: $0.10 / $0.50
  - Fable 5.2: $8 / $40

### Deviations

1. **`resultSent` falls back to the Price as model before the last model.** The plan's fallback was `pending.remove(id) ?: lastModel ?: UNKNOWN`. The committed one is `pending.remove(id) ?: knownPriceAs() ?: lastModel ?: UNKNOWN`. Without it, a result whose request id was evicted or never seen would go back to a client default while Price as is set. That breaks the truth "a stored priceAs model, when set and known, replaces the client default". Nothing changes when Price as is unset.
2. **The model id must also match `^[a-z0-9.-]+$`.** Both the Price as model and the client default are checked before either becomes a bucket key; otherwise the meter falls through to the last model or `unknown`. This keeps the key rule true even if a later asset carries an odd id. Every current id passes.
3. **`setPriceAs` changes slightly.** It trims its argument, and a blank value removes the key, as null does. A model with no price is stored and ignored when used, as the behavior says. It also moves `version` on, so the Overview recomputes.
4. **`clientOf` caps at `VisualCall.MAX_CLIENT` (64)**, so `BridgeClient.kt` imports `com.fullselfbrowsing.phone.indicator.VisualCall`. The plan said "capped at 64"; this reuses that constant.
5. **I updated the doc comment above `_preparePhoneSend` in `bridge.ts`.** Points 2 and 5 now describe the client label. The plan did not mention this, but the comment otherwise no longer matched the code.
6. **I did not use `JSONObject.keySet()` in the test.** The test classpath compiles against Android's `org.json`, which lacks it, so the test uses `keys().asSequence().toSet()`. This is not a behavior change.

None of these changes a name or signature in the plan's interfaces block. `Pricing`'s constructor, which the plan left as `(...)`, is `internal constructor(sourceDate, rows, clients)`. `sofBounds` is private, as the plan said.

### Known biases (in what the meter counts)

- From agent counts the whole inbound frame. That includes fields the hub adds (`agentId`, `recordingCallId`, `device`, the new `client` and others), which the agent never wrote.
- To agent counts the `{"id","type":"mcp:result","payload":...}` wrapper, which the MCP client strips. On a refusal it also counts the `error` and `recoveryHint` words from `ResultWords`.
- Only `payload["image"]` counts as a screenshot, and only when its JPEG header parses. The placeholder "jpeg" counts as text and is not a screenshot.
- A result counts when OkHttp enqueued it (`send()` returned true), not when it was delivered.
- Text is counted at 4 characters per token, whatever the model's tokenizer. The asset itself notes that Opus 4.7's tokenizer uses up to 35% more tokens.
- Frames that arrive before `UsageMeter.install` finishes on the observation thread are not counted, because `UsageMeter.current` is still null.
- Diagnostics frames carry no `agentId`, so they get no client stamp and are priced at the last model seen, or at `unknown`.

## Task 2

The app now opens on the control panel whenever the phone is bound. One pure function, `shellScreen`, picks the screen. The Bound page is deleted. On the pairing page the second button is now Control panel, so the panel, Rules tab included, opens without a pairing. This resolves 600's deferred IN-01.

The Overview now carries:
- the binding's state, with Pause and Resume;
- range chips;
- the usage card, fed by the Task 1 meter, with the binding's time left;
- a footnote on how the numbers are estimated and priced;
- Saved logins and cards;
- the red Kill Switch, while the accessibility service runs;
- the "Kept from the agent" facts.

The version in Settings is now centred.

### Commits

| Commit | Subject |
|---|---|
| `929f539` | feat(quick-261216-9nc): open straight on the control panel and show usage, binding and the kill switch on its overview |

There is no trailer. The commit deletes no tracked file. The plan's `<verify>` chain was run after the commit and printed VERIFY-PASSED.

### Files

Created:
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewCopy.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OverviewCopyTest.kt`

Modified:
- `shell/ConsentActivity.kt`. Only `Shell()` changed, plus the new `PairingPage` and three imports that became unused. `onCreate`, the splash lines, `onStart`, `onStop`, `onNewIntent`, `openRulesFrom`, `authorizePair` and the companion are byte for byte as before.
- `shell/ControlPanel.kt`:
  - `StopButton` became `KillSwitchButton`.
  - The `ControlPanel` signature changed.
  - The Overview was rebuilt.
  - The version line changed.
  - Everything from `Sessions` down is unchanged.
- `shell/ProductUi.kt`: `cssAngleBrush`, and `"Reconnecting" -> warningHue()` in `Header`'s dot.
- `shell/PhoneDesignTest.kt`: `theVersionIsCentredWithNoSpaceAfterTheGlyph`.
- `shell/ConsentShellTest.kt`: `theBlockedSummarysLabelPromisesOnlyWhatTheRulesDo` now reads ControlPanel.kt for the row. It asserts that neither source file says "Never opened by the agent". The README assertions are unchanged.

Not edited (`git diff --quiet 6f63e84`):
- `OverlayBadge.kt`
- `IndicatorTest.kt`
- `BrandFoldParityTest.kt`
- `RecordingPlayerTest.kt`
- `RulesLoadTest.kt`
- `RulesCopyTest.kt`

### Test counts

| Suite | Result |
|---|---|
| Android, `./gradlew :app:testDebugUnitTest :app:assembleDebug` | 75 suites, 704 tests, 0 failures, 0 errors, 1 skipped (the same one as at the base). The build is green and `check-forbidden.mjs` is clean (12 needles). There are no compiler warnings in the files this task touched. |
| `ShellScreenTest` (new) | 6 tests: all 16 routing rows, the unpaired Rules row, 8 `backReturns` rows, `overviewStatus`, and the ConsentActivity and ControlPanel source pins |
| `OverviewCopyTest` (new) | 8 tests: binding value and caption, labels, chips and the default, images, `modelName`, `priceDate`, the footnote against the real asset, and the Kill Switch and status copy |
| `PhoneDesignTest` | 5 tests (4 before, 1 new) |
| `ConsentShellTest` | 12 tests, the same count, one of them edited |
| `BrandFoldParityTest`, `RulesLoadTest`, `RecordingPlayerTest`, `RulesCopyTest` | 17, 3, 9 and 11 tests, all green and unedited |
| Server, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 460 tests in 46 suites, 460 pass, 0 fail (not touched by this task) |

### Overview layout, top to bottom

1. **`Header(overviewStatus(bound, reconnecting, paused))`** reads Bound, Paused, Reconnecting or Not paired. Reconnecting's dot uses `warningHue()`. Not paired's dot uses `onSurfaceVariant`.
2. **`Hero("Control ", "panel")`**, unchanged.
3. **A `Panel`.**
   - Bound: the agent label (22 sp) and the status sentence: `ConsentCopy.reconnectingText(unreachable)`, `OverviewCopy.PAUSED` or `OverviewCopy.BOUND`. Then Resume agent (Primary) or Pause agent (Secondary).
   - Unbound: `OverviewCopy.NOT_PAIRED` only.
4. **The pair-failed follow-ups,** under that panel and only while bound, as they were on the Bound page:
   - `Text(ConsentCopy.pairFailed)`;
   - `Primary("Scan a fresh code")`.
5. **`Choice` chips:** Today, 7 days, 30 days.
   - `rememberSaveable` holds the `UsageRange` name. The default is `OverviewCopy.defaultRange` (Month).
   - A saved name that does not match falls back to the default.
6. **The usage card**, or "Loading usage." while the meter installs on `Dispatchers.IO`.
   - The card is a `cssAngleBrush(135f, #ff6b35 to #ff8c42)` in light and flat `orange` when `colors.background.luminance() < .5f`, with 18 dp corners, 20 dp padding and white ink.
   - It shows, in order:
     - the range's tokens and cost;
     - Requests and Success rate;
     - the full-width Binding tile: the value, then "until 14 Feb" when there is time left;
     - a white 20% hairline;
     - the To agent, From agent and Screenshots breakdown, with "N images" under Screenshots.
7. **The footnote**, 12 sp `onSurfaceVariant`, directly under the card.
8. **"Pair a new terminal"** (Secondary) when bound, or **"Scan pairing QR"** (Primary) when not.
9. **"Saved logins and cards"**, which opens `VaultActivity` in settings mode.
10. **The Kill Switch**, only while `serviceOn`. `serviceOn` is re-read on every `ON_RESUME`.
11. **`Facts("Kept from the agent" to blockedSummary)`.** The row moved here from the deleted Bound page; 600's IN-08 label is kept.

### New copy

- `OverviewCopy.NOT_PAIRED` is new wording: "Not paired. Scan the pairing QR your terminal prints to bind this phone."
- `OverviewCopy.PAUSED` and `OverviewCopy.BOUND` are moved from the Bound page word for word.
- `KILL_SWITCH`:
  - The value is "Kill Switch", the owner's capitals.
  - `KILL_SWITCH_CAPTION`: "Stops the agent, ends the pairing and turns FSB off in Accessibility. Volume down ×3 does the same."
- `SAVED_LOGINS`: "Saved logins and cards".
- Labels:
  - Today: "Tokens today" and "Cost today".
  - 7 days: "Tokens (7 days)" and "Cost (7 days)".
  - 30 days: "Tokens (30 days)" and "Cost (30 days)".
  - Fixed labels: "Requests", "Success rate", "Binding", "To agent", "From agent" and "Screenshots".
- The footnote starts "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. ". It then says one of these:
  - With one priced model: "Priced at Claude Opus 4.7 list price as of 14 May 2026."
  - Otherwise: "Priced at each agent’s default model list price as of 14 May 2026."

### Removed

- The Bound page, with its Agent, Wordmark and Phone row, its "Kill switch" fact, its "Control panel" and "Phone vault" buttons, and its `StopButton`.
- From the Overview:
  - the old orange card with dark ink;
  - its three tiles: Binding, "Per app" under App access, and "Vol − ×3" under Kill switch;
  - "Agent controls";
  - "Phone vault".
- The `paused` and `back` parameters of `ControlPanel`, and its once-per-composition `expiry` and `daysLeft` reads.

### Deviations

1. **`AnalyticsCard` also draws the footnote.** It emits the card, then the footnote `Text`, into the Overview's column. The totals are computed inside `AnalyticsCard`, as the plan asked, and the footnote needs `totals.models`. On screen it sits where step d puts it. While the meter is still loading there is no footnote.
2. **Tiles have no background of their own.** They sit flat on the gradient, as FSB's hero metrics do. They are drawn by a private `Metric(label, value, modifier, caption, small)` composable. Values are capped at one line with an ellipsis.
3. **Additions to `OverviewCopy`:**
   - `defaultRange`, so the test can pin "30 days by default".
   - `images(n)` groups thousands with `UsageMeter.formatTokens`, so 1200 reads "1,200 images".
4. **The footnote with an unreadable asset.** `Pricing.parse("{}")` has an empty `sourceDate`, so the footnote then ends "list price." rather than "as of .". Every real case gives the dates the plan named.
5. **The pair-failed follow-ups sit under the status `Panel`, not inside it,** as they did on the Bound page.
6. **Extra pins beyond the plan's list:**
   - `ShellScreenTest` also checks `Header(overviewStatus(bound, reconnecting, paused))`, `.totals(range)`, both branch lines and `EXTRA_OPEN_RULES`.
   - It checks that the Bound page's "Control panel" button and its "Kill switch" fact are gone.
   - `PhoneDesignTest` writes the glyph as `▽` in its pins. The string compared is the same.

No name or signature in the plan's interfaces block changed.

### Names Task 3 needs (as committed)

- **The Pairing branch** in `ConsentActivity.Shell()`, the only branch Task 3's ask effect goes into. It is exactly:
  ```kotlin
  ShellScreen.Pairing -> PairingPage(null, pairFailed, scan) { panel = true }
  ```
  The Review branch is separate: `ShellScreen.Review -> PairingPage(qr, pairFailed, scan) { panel = true }`.
- **The two helpers:**
  - `@Composable private fun PairingPage(qr: ParsedQr?, pairFailed: Boolean, scan: () -> Unit, openPanel: () -> Unit)`, a member of `ConsentActivity`.
  - `Shell()` still takes zero parameters. It collects only `bound`, `stopped` and `pairFailed`.
- **The stop lambda** is unchanged: `val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }`.
- **In `shell/ShellScreen.kt`:**
  - `internal enum class ShellScreen { Stopped, Review, Panel, Pairing }`
  - `internal fun shellScreen(stopped: Boolean, qrUnderReview: Boolean, bound: Boolean, panelRequested: Boolean): ShellScreen`
  - `internal fun backReturns(qrUnderReview: Boolean, panelRequested: Boolean, bound: Boolean): Boolean`
  - `internal fun overviewStatus(bound: Boolean, reconnecting: Boolean, paused: Boolean): String`, which gives "Not paired", "Reconnecting", "Paused" or "Bound".
- **In `shell/ControlPanel.kt`:**
  - `@Composable internal fun ControlPanel(scan: () -> Unit, vault: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0)`
  - `@Composable internal fun KillSwitchButton(stop: () -> Unit)`. It is a `Column` with `Button(stop, ...)` in `Color(0xFFDC2626)` and the caption under it.
  - The `serviceOn` / `LifecycleEventEffect(Lifecycle.Event.ON_RESUME)` lines live inside the private `Overview`.
- **In `shell/OverviewCopy.kt`** (`internal object OverviewCopy`), the constants:
  - `KILL_SWITCH`, `KILL_SWITCH_CAPTION`, `SAVED_LOGINS`, `NOT_PAIRED`, `PAUSED`, `BOUND`;
  - `ranges` and `defaultRange`.

  And the functions:
  - `tokensLabel(range)`, `costLabel(range)`;
  - `bindingValue(expiresAt, hasSecret, now)`, `bindingCaption(expiresAt, hasSecret, now, zone)`;
  - `images(n)`, `modelName(id)`, `priceDate(iso)`, `footnote(models, pricing)`.
- **In `shell/ProductUi.kt`:** `internal fun cssAngleBrush(degrees: Float, colors: List<Color>): Brush`.
- **For the README and the device-gap log:**
  - The pairing page's row reads "Accessibility settings" | "Control panel".
  - The red button reads "Kill Switch", with the caption above. The old "Stop agent" label is gone from the app.
  - "Saved logins and cards" opens the vault's settings screen.

## Task 3

Changes in this task:
- The foreground notification is now red: colorized `#dc2626`. It reads "<state>. Kill stops the agent and turns FSB off." in both the collapsed and the expanded view, and its action is labelled Kill.
- On Android 12 and up it asks to be shown at once.
- When the owner swipes it away, its delete intent sends `KillSwitch.REPOST`, and the service posts it again as the foreground notification.
- The pairing page asks for POST_NOTIFICATIONS once, on Android 13 and up, and only while FSB is off in Accessibility. Off means both:
  - not connected;
  - not listed in `Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES`.
- The README's kill switch bullet and the device-gap log are updated.

### Commits

| Commit | Subject |
|---|---|
| `1f94ec7` | feat(quick-261216-9nc): name the stop kill in a red notification that comes back after a swipe |
| `abcb5f2` | docs(quick-261216-9nc): describe the kill switch and log the device checks |

- No commit since `6f63e84` has a trailer.
- Neither commit deletes a tracked file.
- After both commits I ran the plan's whole `<verify>` chain. It printed VERIFY-PASSED.

### Files

Created:
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt`

Modified:
- **`indicator/AgentNotifier.kt`:**
  - Two top-level functions: `notificationState(bound, reconnecting, paused)` and `notificationText(state)`.
  - In `statusNotification()`:
    - the text and `BigTextStyle`;
    - `setColor(0xFFDC2626.toInt())` and `setColorized(true)`;
    - `setDeleteIntent(repost)`;
    - the action label "Kill";
    - `FOREGROUND_SERVICE_IMMEDIATE`, behind `Build.VERSION_CODES.S`.
  - `repost()`, and `private const val REPOST_REQUEST = 6`.
  - Unchanged: `CHANNEL`, the channel's name, `IMPORTANCE_DEFAULT`, `showStopped` and `openControls`.
- **`indicator/KillSwitch.kt`:** `const val REPOST = "com.fullselfbrowsing.phone.REPOST"`, with a one-line KDoc. Nothing else.
- **`PhoneAccessibilityService.kt`:**
  - In `onStartCommand`, the REPOST block sits directly after the Kill line. It runs `repostNotification()`, then `stopSelf(startId)`, then `return START_NOT_STICKY`.
  - The one-line `repostNotification()` sits next to `refreshNotification()`.
  - The Kill line, the Grant and Deny block, and the final `return START_STICKY` are untouched.
- **`shell/ConsentActivity.kt`:**
  - The `notificationAsk` launcher and `splashPlays`.
  - One line in `onCreate`, `splashPlays = splash`, directly after the splash statement.
  - `AskForNotificationsOnce()`.
  - The Pairing branch is now in braces, and calls the ask before `PairingPage(null, pairFailed, scan) { panel = true }`.
  - Three imports: `android.Manifest`, `android.content.ComponentName` and `android.content.pm.PackageManager`.
  - Untouched: the splash lines, the signature of `Shell()`, and `onStart` and `onStop`.
- **`indicator/IndicatorTest.kt`:** four added test methods, and nothing removed. See below.
- **`README.md`:** line 293 only.
- **`android/DEVICE-GAP.md`:** one dated section appended.

Not changed (checked with `git diff --quiet 6f63e84`):
- `OverlayBadge.kt`
- `BrandFoldParityTest.kt`
- `agent-scope.ts`
- the vendored `mcp-pricing-data.json`

The Settings row "Enable agent notifications" is as it was. Unit 5 adds the Settings entry.

### Where the notification tests went (CONTEXT D-06)

Before I chose, I ran this:

```
git -C /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao status --short -- android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt
```

- The output was empty: nothing uncommitted. The file's last commit there is `48b9f8e` (quick task 261216-10h).
- I ran it again just before the commit, and it was still empty.
- So the tests went into `IndicatorTest.kt` as four new methods, added before its `repoFile` helper. I changed no import and no existing line.
- `git diff 6f63e84 -- .../IndicatorTest.kt | grep -c '^-[^-]'` is 0.
- No `AgentNotifierTest.kt` was created.

The four methods:
- `theNotificationStatesTheBindingThenWhatKillDoes`: every `notificationState` row and `notificationText`.
- `theRepostActionIsItsOwnAction`: `KillSwitch.REPOST`'s value, and that it differs from `ACTION`.
- `theAgentNotificationIsRedImmediateSaysKillAndComesBackAfterASwipe`, which pins the AgentNotifier source:
  - "Kill" with `kill`, and no `"Stop"`;
  - the colour and colorized;
  - IMMEDIATE behind `S`;
  - one text for `setContentText` and `BigTextStyle`;
  - `setDeleteIntent(repost)`, and the repost intent's code, action and flags;
  - `REPOST_REQUEST = 6`;
  - `openControls` on 2;
  - RequestNotifier on 3, 4 and 5, with no `_REQUEST = 6`;
  - the channel id and importance;
  - `repost()` calling `startForeground(..., CONNECTED_DEVICE)` with `refresh()` as the fallback.
- `onlyTheLiveServiceRepostsAndTheSwipeEndsTheStartedState`, which pins the service source:
  - the REPOST route comes after the Kill line;
  - `repostNotification()` runs before `stopSelf(startId)`;
  - `START_NOT_STICKY`, with `START_STICKY` still last;
  - the one-line guard: `active === this`, `::notifier.isInitialized`, `!supervisor.selfDisabled` and `notifier.repost()`;
  - `notifier.repost()` has exactly one caller;
  - `stopAgent` sets `selfDisabled` before `stopForeground`.

`NotificationAskTest` (new, 3 tests):
- the six `due` rows from the plan, plus API 36;
- the prefs file and key; that `HandsetState` never clears that file; and that the manifest declares POST_NOTIFICATIONS;
- the ConsentActivity source pins:
  - the `RequestPermission()` launcher;
  - `splashPlays = splash`, directly after the splash statement;
  - the wait comes before both service checks;
  - the `ENABLED_ACCESSIBILITY_SERVICES`, `unflattenFromString` and `ComponentName(this@ConsentActivity, ...)` check, with no `getEnabledAccessibilityServiceList`;
  - `putBoolean(ASKED_KEY, true)` before `notificationAsk.launch(`;
  - the call sits in the Pairing branch, before `PairingPage`, and not in the Review branch;
  - `Regex("(?<!fun )AskForNotificationsOnce\\(\\)")` counts exactly 1.

Mutation checks. For each, I backed up the file, changed it, ran the test, and restored the file. `cmp` confirmed each restore matched byte for byte. Each change made the tests fail:
1. Dropping `!supervisor.selfDisabled` from `repostNotification()`.
2. Launching the dialog before the asked flag is written.
3. Replacing the connected check with `false`.
4. Labelling the action "Stop".
5. Removing `setColorized(true)`.

### Test counts

| Suite | Result |
|---|---|
| Android, `./gradlew :app:testDebugUnitTest :app:assembleDebug` | 76 suites, 711 tests, 0 failures, 0 errors, 1 skipped (the same one as at the base). Before this task: 75 suites, 704 tests. The build is green, and `check-forbidden.mjs` printed "forbidden scan clean (12 needles)". |
| `IndicatorTest` | 17 tests: 13 before, 4 new |
| `NotificationAskTest` (new) | 3 tests |
| `RequestAnswerTest`, `BrandFoldParityTest`, `ShellScreenTest` | 3, 17 and 6 tests. All green and unedited. |
| Server, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 460 tests in 46 suites: 460 pass, 0 fail. This task does not touch the server. |
| Typecheck, `npx tsc --noEmit -p .` in `vendor/fsb/mcp` | clean |

After a forced recompile (`--rerun`), the main and test Kotlin compiles show no new warnings in the touched files. The only warnings in `PhoneAccessibilityService.kt` are the `recycle()` deprecations that were already there.

### Deviations

1. **No `AccessibilityServiceInfo` import.** The plan listed it, but the enabled check reads `Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES`, as the orchestrator directed, so that import would be unused. I imported `android.content.ComponentName` instead.
2. **Kotlin's `split(':')` in place of `TextUtils.SimpleStringSplitter(':')`.** The result is the same. Each entry is also trimmed before `ComponentName.unflattenFromString`. Null or empty settings give `false`.
3. **More pins than the plan listed** (see above):
   - the request codes of RequestNotifier and `openControls`;
   - the one caller of `notifier.repost()`;
   - `stopAgent` sets `selfDisabled` before it leaves the foreground;
   - `HandsetState` never clears the prefs;
   - the manifest permission;
   - the ask is not in the Review branch.
4. **Comments added.** Neither changes a pinned line:
   - a KDoc on the line above `repostNotification()`; the function body stays on one line, as the test requires;
   - a comment above the IMMEDIATE line.

No name or signature from the plan's interfaces block changed.

### Behaviour notes

- **The re-post never revives a stopped service or a revoked pairing:**
  - `repostNotification()` acts only when `active === this`, the notifier exists, and `!supervisor.selfDisabled`.
  - `stopAgent` sets `selfDisabled` before `stopForeground`, and `onDestroy` clears `active`.
  - An instance the swipe started without a binding does nothing and stops itself (`stopSelf(startId)`, `START_NOT_STICKY`).
  - REPOST changes no pairing or agent state.
- **What the ask waits for, and when it fires:**
  - It waits `BrandFold.TOTAL_MS` (2.5 s) when the splash plays, then reads both service checks.
  - If FSB is on in Accessibility, nothing is written, and the ask is tried again on a later visit to the pairing page.
  - Once asked, it is never asked again, whatever the answer.

### Assumptions still unverified

- **A1:** that `startForeground` from the delete intent brings the notification back as the ongoing foreground one on Android 14 and up. If that call throws, `repost()` falls back to a plain `notify`.
- **A2:** that One UI colours a `connectedDevice` foreground notification with `setColorized`.

Both are listed in `android/DEVICE-GAP.md` as checks not run. A8, the display delay, no longer matters now that IMMEDIATE is set.

### Device checks

No phone or emulator was used, and `adb` was not run. The dated section in `android/DEVICE-GAP.md` lists nine checks to make by hand, all not run:
1. routing and Back;
2. the card in light and dark, and its numbers against the agent's own usage report;
3. the Kill Switch;
4. the red notification on One UI (A2);
5. the re-post after a swipe on Android 14 and up (A1);
6. the notification showing at once;
7. the permission dialog, once and never with FSB on;
8. the centred version;
9. the `Claude` stamp priced as Claude Opus 4.7.

## For the owner

- **The phone prices cost the other way round from FSB.** It takes the model's point of view: what the phone sends the agent (results and screenshots) is input, and what the agent sends the phone (tool calls) is output. FSB's recorder counts the tool request as input and the result as output. So for the same session, the phone and FSB show different costs. Results are usually much larger than requests, and the input rate is the lower one. So the phone's figure is usually lower than FSB's for the same calls.
- **One key is removed from the vendored pricing table.** The second `OpenClaw` client key ended in an emoji, so it was taken out, and nothing else changed. `vendor/fsb/UPSTREAM.md` records the removal. Any "OpenClaw" label still maps to Claude Sonnet 4.6.
- **Haiku 5.5's higher rate for prompts over 100k tokens is ignored.** The meter uses the base rate of $0.10 / $0.50 per million tokens, and the footnote says "list price".
- **The meter is an estimate, not a bill:**
  - text is counted at 4 characters per token, whatever the tokenizer;
  - screenshots are sized by Anthropic's resize rule;
  - whole frames are counted, envelope included;
  - a result counts once it is queued on the socket;
  - prices are list prices as of the table's date.

  Use the agent's own usage report for real spend.
- **Device checks.** Nothing in this task was run on a phone. `android/DEVICE-GAP.md` lists the checks to make by hand. The two that matter most:
  - whether the notification is red on the S24 Ultra;
  - whether it comes back after a swipe on Android 14 and up.

  Also check that the notification permission dialog never appears while FSB is on in Accessibility.
