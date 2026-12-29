# Quick task 261216-9nc: open straight on the control panel, real tokens and cost, Kill Switch - Research

**Researched:** 2026-12-16
**Worktree:** `/private/tmp/fsb-261216-9nc`, branch `quick-261216-9nc` at `2f74a70`
**Domain:** Compose shell routing, an on-phone usage meter, Android foreground-service notifications, one hub-side stamp in the vendored MCP server
**Confidence:** HIGH for code anchors and the resize rule; MEDIUM for notification behaviour on One UI; see the Assumptions Log

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### D-01 Routing (`shell/ConsentActivity.kt`)

Add a pure `shellScreen(stopped, qrUnderReview, bound, panelRequested)`. It returns one of these screens:

| Condition | Screen |
|---|---|
| A stop reason is set and no QR is under review | `Stopped` |
| A QR is under review | `Review` |
| `bound` or `panelRequested` | `Panel` |
| Otherwise | `Pairing` |

- Delete the intermediate Bound page. Its content moves into Overview:
  - the reconnecting text;
  - Pause and Resume;
  - the pair-failed or unreachable message, with "Scan a fresh code".
- On the pairing page, the button row becomes "Accessibility settings" | "Control panel".
- Back returns from the panel to Pairing only while the phone is not bound.
- `VaultActivity` keeps only its agent-authorization mode (`AUTH_ID`). Its settings mode stays reachable until Unit 4 (the Vault tab) replaces it, because quick task 4ct put the vault migration row there. Keep a way into it from the panel, such as a "Saved logins and cards" row, until Unit 4.
- The splash from quick task 302 in `onCreate` must stay intact.

#### D-02 Overview (`shell/ControlPanel.kt`)

**Header:** Bound / Paused / Reconnecting / Not paired.

**Analytics card**
- A 135° gradient from #ff6b35 to #ff8c42 (flat #ff6b35 in dark), radius 18 dp, white ink.
- Labels are uppercase, about 12 sp, letter-spacing 0.5, alpha 0.9. Values are about 24 sp, bold.
- Tiles:

  | Tile | Value |
  |---|---|
  | Total tokens | `%,d` |
  | Total cost | `$` with 4 decimals |
  | Requests | |
  | Success rate | `%.1f%%`; "100.0%" when there are no requests |
  | Binding | Full-width: "59 d", "23 h" when under a day, "Expired" or "—", then "until 14 Feb" from `TokenStore.readExpiresAt()` |

- A breakdown row under a white 20% hairline: To agent · From agent · Screenshots.
- `Choice` chips: Today / 7 days / 30 days. The default is 30 days, and the labels change with the range, as in FSB.
- Footnote: "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. Priced at <model> list price as of <date>."

**Buttons**
- "Pair a new terminal" when bound, "Scan pairing QR" when not.
- Pause / Resume.
- **Kill Switch:** `KillSwitchButton`, #dc2626, labelled "Kill Switch".
  - Shown while `PhoneAccessibilityService.active != null`.
  - Caption: "Stops the agent, ends the pairing and turns FSB off in Accessibility. Volume down ×3 does the same."
  - It still calls `stopAgent()`.

**Remove**
- The "Agent controls" and "Phone vault" buttons.
- The "8 kinds" or "App access" tile and the "Vol − ×3" tile. 600 may rename the first; remove whichever is there.

#### D-03 Meter and cost (new `record/UsageMeter.kt`, pure, plus its store)

**Hooks in `BridgeClient`**
- `onInbound(type, chars, client)`: for every `mcp:*` request except pong, `device:paired` and ping.
- `onResultSent(result, json)`: only when `send()` returns true, at both result sites.

**Token maths**
- From agent: ceil(inbound chars / 4).
- To agent: ceil((json length − image string length) / 4).
- Screenshot tokens:
  - Read the JPEG's bounds from `payload["image"]`.
  - Downscale per the priced model's tier, keeping the aspect ratio. Port the exact rule from Anthropic's reference implementation: https://platform.claude.com/docs/en/build-with-claude/vision-coordinates.md, section "How Claude resizes and pads images".
  - Then tokens = ⌈w/28⌉ × ⌈h/28⌉.

  | Tier | Models | Long edge | Token cap |
  |---|---|---|---|
  | High-resolution | Claude 4.7 and later | 2,576 px | 4,784 |
  | Standard | All others | 1,568 px | 1,568 |

- Test rows from the Vision docs table:

  | Size | Standard | High-resolution |
  |---|---|---|
  | 200x200 | 64 | 64 |
  | 1000x1000 | 1,296 | 1,296 |
  | 1092x1092 | 1,521 | 1,521 |
  | 1920x1080 | 1456x819, 1,560 | 2,691 |
  | 2000x1500 | 1269x952, 1,564 | 3,888 |
  | 3840x2160 | 1456x819, 1,560 | 2576x1449, 4,784 |
  | 720x1600 | 1,456 | 1,508 |
  | 1080x2400 | 1,456 | 3,354 |

**Cost**
- Vendor `extension/utils/mcp-pricing-data.json` from FSB `83b9b3ba` unchanged into `android/app/src/main/assets/`, and record its provenance.
- Price = input tokens × input rate + output tokens × output rate, for the model in effect.
- The model is the MCP client's default from the table. For example, "Claude" maps to `claude-opus-4-7`.
- The client name comes from the request:
  - If the vendored server already stamps the client on phone requests, use that.
  - Otherwise add the stamp from `agent-scope` clientInfo in `vendor/fsb/mcp/src/phone/adapt.ts`, with a `node --test`.
- Unknown models cost $0, as in FSB.
- Unit 5 adds a Settings → "Price as" override. Leave a stored override key ready (`priceAs`), with no UI.
- A phone-side supplement adds current models. It lives outside the vendored file and is offered for "Price as"; the client default stays FSB's mapping. Re-check the prices against https://platform.claude.com/docs/en/about-claude/pricing.md when building. As of 2026-11-03 they were:

  | Model | Input / output, per 1M tokens |
  |---|---|
  | Opus 5.5 | $4 / $20 |
  | Opus 5 | $5 / $25 |
  | Opus 4.8 | $5 / $25 |
  | Sonnet 5.5 | $2 / $10 |
  | Sonnet 5 | $2 / $10 |
  | Haiku 5.5 | $0.10 / $0.50 |
  | Fable 5.2 | $8 / $40 |

**Store**
- SharedPreferences `phone-usage`.
- One JSON bucket per local day and model: `{textIn, textOut, imageTokens, screenshots, requests, ok}`.
- Prune after 30 days. Writes are synchronized.
- Do not touch the SessionJournal manifest or Diagnostics.

#### D-04 Notification (`indicator/AgentNotifier.kt`)

- The action is "Kill".
- `setColor(0xFFDC2626)` and `setColorized(true)`.
- `FOREGROUND_SERVICE_IMMEDIATE`.
- Text: the state, then "Kill stops the agent and turns FSB off."
- `setDeleteIntent` sends `KillSwitch.REPOST`, which re-posts the notification after a swipe (Android 14 and up).
- Ask for `POST_NOTIFICATIONS` at runtime, once, from the pairing page. Unit 5 adds the Settings entry.

#### D-05 Version

- Text: `"▽" + versionName`.
- Centred with `TextAlign.Center`, monospace, `letterSpacing = 0.4.em`.
- Placed at the bottom of Settings.

#### D-06 Tests

| Test | Covers |
|---|---|
| `UsageMeterTest` | chars/4; every Vision docs row above; day and model buckets; 30-day pruning; ranges; cost from the vendored table, with unknown models at $0; "100.0%"; counting only on a successful send |
| `ShellScreenTest` | the routing table |
| `IndicatorTest` | Kill, colorized, immediate and re-post |

- `IndicatorTest` is a file another chat edited earlier today. Check `git log` for it before editing. If another chat has uncommitted work in it in the bilbao tree, add a new test file instead.
- `PairCopyTest` and the other copy tests are updated as needed.
- The server change gets a `node --test`.

#### Hard rules (from CONTEXT.md)

- Work only in `/private/tmp/fsb-261216-9nc`, on branch `quick-261216-9nc`. Rebase onto the bilbao branch after 600 lands, before planning.
- Do not touch `indicator/OverlayBadge.kt`.
- Raw secrets never go on the bridge.
- No Co-Authored-By trailer on any commit.
- Never write the forbidden foreground-service-type substring that `android/check-forbidden.mjs` scans for.
- No `QUERY_ALL_PACKAGES`.
- No emoji.
- Tests are JUnit beside the code, plus `node --test` for server changes. Build and test with `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- Do not install on, or run anything on, the owner's phone.

### Claude's Discretion

CONTEXT.md has no "Claude's Discretion" section. The places where this research had to choose are marked "(discretion)" below. They include the unit and rounding of the Binding tile under one hour, the range label wording, the footnote's date format, and how the ask waits for the splash.

### Deferred Ideas (OUT OF SCOPE)

CONTEXT.md has no "Deferred" section. By reference to other units: the "Price as" UI and the notification Settings entry are Unit 5, and the Vault tab is Unit 4.
</user_constraints>

## Project Constraints (from CLAUDE.md)

- Sideload and ADB only. No Play submission, no `isAccessibilityTool`, no `QUERY_ALL_PACKAGES`.
- Raw secrets never traverse the WebSocket bridge. The meter stores only counts, model ids and day keys. It must never store request text, result text or agent-supplied strings as keys (see Security Domain).
- PR #173 is the visual source of truth. Product palette in the app: accent #ff6b35, tint #ff8c42, danger #dc2626. Cards are flat with no shadow, text is sentence case, and nothing uses emoji. `dynamicColor` stays false.
- The vendored server stays on upstream's pins: SDK 1.32.2, `ws` 8.23.0, zod 3.25.76. Add no dependency to `vendor/fsb/mcp`. Changes under `mcp/src/phone/` and `mcp/test/` are ours (`vendor/fsb/UPSTREAM.md`). A change to `mcp/src/bridge.ts` adds to its existing drift.
- Tests: JUnit 4.13.2 in `android/app/src/test` and `node --test` in `vendor/fsb/mcp/test`. No Jest or Vitest.
- Commits: planning docs are committed, and no commit carries a Co-Authored-By trailer. This research is not committed (orchestrator instruction).
- Device checks go in `android/DEVICE-GAP.md`: log it and continue.
- Global rules: never run apps automatically; no emoji anywhere.

## Summary

This unit touches four seams. Each has a clear anchor today.

**1. The shell.** `ConsentActivity.Shell()` is an if/else chain over six HandsetState flows plus `panel`. It has a Bound page between Pairing and `ControlPanel`.
- Replace the chain with `when (shellScreen(...))` over a pure four-value enum.
- Fold the Bound page's reconnecting text, Pause/Resume and "Scan a fresh code" into Overview.
- The splash lines in `onCreate` are pinned verbatim by `BrandFoldParityTest`, including `{ Shell() }`. So `Shell()` must keep a zero-argument call.

**2. The meter.** It belongs at the two places BridgeClient writes a result:
- `sendResult` (held results, `@Synchronized`, main or observation thread);
- the end of `accept()` (OkHttp reader thread).

Both currently drop the Boolean from `WebSocket.send`. OkHttp documents that `send` "returns true if the message was enqueued", and false when the 16 MiB buffer would overflow or the socket is closing, closed or canceled. That is the correct gate.

**3. The client label.** The vendored hub does not stamp a client name on phone frames today. clientInfo reaches the hub only inside `agent:register`, which `_preparePhoneSend` answers itself, so the phone never sees it. The only client the phone receives is `payload.visualSession.client` on action calls, and reads carry nothing.
- The stamp belongs in `bridge.ts _preparePhoneSend`: keep the label on `AgentPlace` at register, and add a top-level `client` on send.
- The pure label function lives in `phone/adapt.ts`. `agent-scope.ts` stays byte-identical to upstream.

**4. Screenshot tokens.** Use a JPEG SOF read of a base64 prefix with `java.util.Base64`, which works in pure-JVM tests, then the Anthropic reference resize, ported with integer ceil and `Math.rint`.
- The docs table row 2000x1500 says 1269x952. The reference code returns 1270x952. Both are 1,564 tokens.
- Pin tokens for every row, and pin the dimensions that the reference code returns.

**Primary recommendation:** build in three slices:
1. the meter (pure core, store, hooks, server stamp);
2. the shell and Overview (routing, analytics card, Kill Switch button, version);
3. the notification (Kill action, colorized, immediate, re-post, a one-time permission ask that only fires while the accessibility service is off).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Screen routing (Stopped / Review / Panel / Pairing) | Phone app UI (Compose, `ConsentActivity`) | — | Pure function of HandsetState flows plus local `scanned` and `panel` state |
| Overview analytics card | Phone app UI (`ControlPanel.kt`, `ProductUi.kt`) | Phone storage (`phone-usage` prefs) | Reads the meter's totals and recomposes on a version counter |
| Token and cost metering | Phone bridge (`BridgeClient` hooks) | Phone storage | Only the bridge knows the exact frame text, the result JSON and whether `send()` enqueued |
| Client label per request | MCP hub (`vendor/fsb/mcp/src/bridge.ts` + `phone/adapt.ts`) | Phone bridge (reads the top-level `client`) | clientInfo exists only on the hub (`agent:register`), and the phone never receives the register frame |
| Pricing table | Phone assets (vendored JSON) + Kotlin supplement | — | Offline, read once, no network |
| Kill notification, re-post | Phone service (`AgentNotifier`, `PhoneAccessibilityService.onStartCommand`) | — | The foreground notification belongs to the accessibility service |
| `POST_NOTIFICATIONS` ask | Phone app UI (`ConsentActivity`) | — | Activity-result API; must not run while the service is active (see Pitfall 1) |
| Version label | Phone app UI (Settings tab) | — | `PackageManager.getPackageInfo` |

## Standard Stack

No new libraries. Everything is in the build already.

| Item | Version | Use in this unit | Evidence |
|------|---------|------------------|----------|
| Compose BOM / Material3 | 2026.11.01 | Overview card, chips, buttons | `android/app/build.gradle.kts:42-44` [VERIFIED: codebase] |
| `androidx.activity:activity-compose` | 1.13.0 | `rememberLauncherForActivityResult` / `registerForActivityResult(RequestPermission())` | build.gradle.kts:45; `PairScanActivity.kt:58` uses the same contract [VERIFIED: codebase] |
| `androidx.lifecycle.compose.LifecycleEventEffect` | 2.9.4 (transitive via activity-compose runtime) | Refresh "service active" on resume | `BrandFoldSplash.kt:29,56` already imports and compiles against it [VERIFIED: codebase] |
| `java.util.Base64` | platform (API 26+) | Prefix decode of the screenshot for SOF bounds | minSdk 30; usable in JVM tests, unlike `android.util.Base64` under `isReturnDefaultValues = true` [VERIFIED: build.gradle.kts:31] |
| `java.time` (`LocalDate`, `ZoneId`, `DateTimeFormatter`) | platform (API 26+) | Day buckets, "until 14 Feb" | minSdk 30 [VERIFIED: codebase] |
| `org.json` | platform on device; `org.json:json:20240303` in tests | Parse the pricing asset and the stored buckets | build.gradle.kts:55 [VERIFIED: codebase] |
| OkHttp `WebSocket.send` | 5.5.1 | Boolean gate for counting | KDoc quoted under Code Examples [CITED: github.com/square/okhttp WebSocket.kt] |
| `node:test` + `tsx` | Node 24 target (25.9.0 local) | Server stamp tests | `node --import tsx --test vendor/fsb/mcp/test/phone-adapt.test.ts` passed: 43 tests, 0 failures [VERIFIED: run in this session] |

**Installation:** none.

## Package Legitimacy Audit

No external packages are installed by this unit. The pricing JSON is a file copied from the pinned upstream tree, not a package.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Answers to the nine questions

### Q1. Shell routing today

All anchors are at `2f74a70`. 600 shifts the line numbers, so prefer the anchors.

**`onCreate` (around lines 60-85).** The splash pins (`BrandFoldParityTest.onlyAFreshLaunchPlaysTheSplashAndTheScreenUnderItStaysShut`, contains-based):
- `BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null,`
- `var splashing by remember { mutableStateOf(splash) }`
- `Box(if (splashing) Modifier.underSplash() else Modifier) { Shell() }`
- `if (splashing) BrandFoldSplash(bound) { splashing = false }`
- `setOnExitAnimationListener { it.remove() }`
- Exactly two `^\s+showing = (true|false)$` lines (`onStart` and `onStop`).

So `Shell()` takes no parameters, and no third `showing =` line may appear.

**`Shell()` (`private fun Shell()`, line 112):**
- It collects `bound`, `paused`, `reconnecting`, `stopped`, `pairFailed` and `unreachable` from `HandsetState`.
- `var panel by rememberSaveable { mutableStateOf(false) }` (line 119).
- `val qr = scanned` comes from `PairReviewModel`.
- Lambdas: `scan`, `vault = { startActivity(Intent(this, VaultActivity::class.java)) }`, and `stop = { PhoneAccessibilityService.active?.stopAgent() }`.
- Back: `BackHandler(qr != null || panel) { if (qr != null) scanned = null else panel = false }` (line 124).

The branches, in order:
1. `if (stopped.isNotEmpty() && qr == null)` is the Stopped page. "Pair again" dismisses, sets `panel = false` and scans; "Done" dismisses.
2. `else if (panel && qr == null && bound)` calls `ControlPanel(paused, scan, vault, stop) { panel = false }` (line 143). After 600 the call becomes `ControlPanel(paused, scan, vault, stop, rulesRequest) { panel = false }`, plus a `LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }`.
3. `else if (bound && qr == null)` is **the Bound page to delete** (lines 144-175). It holds:
   - `Header(Reconnecting/Paused/Bound)`;
   - an Agent, Wordmark, Phone row;
   - `HandsetState.agent`;
   - `ConsentCopy.reconnectingText(unreachable)` or the paused or bound text;
   - Resume (`pauseLatch.clearFromResumeControl()`) or Pause (`gestureSink.cancelInFlight(); pauseLatch.trip()`);
   - `if (pairFailed && !(reconnecting && unreachable)) Text(ConsentCopy.pairFailed)`;
   - `if (pairFailed || (reconnecting && unreachable)) Primary("Scan a fresh code", onClick = scan)`;
   - `Facts("Kill switch" to "Press volume down three times fast, or tap Stop in the notification.", ...)` (line 170);
   - `Secondary("Control panel") { panel = true }`, `Secondary("Phone vault", onClick = vault)` and `StopButton(stop)` (lines 172-174).
4. `else` is the Pairing / Review page. With `qr == null` it shows `Primary("Scan pairing QR")`, then a `Row` with `Secondary("Accessibility settings", Modifier.weight(1f))` and **`Secondary("Phone vault", Modifier.weight(1f), vault)` (line 199)**. That button becomes `Secondary("Control panel", Modifier.weight(1f)) { panel = true }`. With a QR it shows "Allow pairing" and "Cancel".

**Proposed signature.** Top level in `shell/ConsentActivity.kt`, or a new `shell/ShellScreen.kt` so the test does not read the activity:

```kotlin
internal enum class ShellScreen { Stopped, Review, Panel, Pairing }

internal fun shellScreen(stopped: Boolean, qrUnderReview: Boolean, bound: Boolean, panelRequested: Boolean): ShellScreen = when {
    stopped && !qrUnderReview -> ShellScreen.Stopped
    qrUnderReview -> ShellScreen.Review
    bound || panelRequested -> ShellScreen.Panel
    else -> ShellScreen.Pairing
}
```

Call it as `shellScreen(stopped.isNotEmpty(), qr != null, bound, panel)`. Note the following:

- `bound` stays true while reconnecting. `HandsetState.paired()` sets it, `stop()` clears it, and reconnecting does not touch it. So a reconnecting phone lands on Panel, with "Reconnecting" in the header.
- Review splits out of the old Pairing branch. Both keep the same composable body, chosen by `qr != null`. The executor may keep one `PairingPage(qr)` composable for Review and Pairing to minimise churn.
- Back becomes `BackHandler(qr != null || (panel && !bound)) { if (qr != null) scanned = null else panel = false }`. When bound, Back leaves the activity (system default).
- When the phone unbinds while `panel == true`, the screen stays on Panel, showing "Not paired" and "Scan pairing QR". That matches D-01, which routes on `bound || panelRequested`. When "Pair again" on Stopped sets `panel = false`, keep that.
- The Stopped "Pair again" button and Review's "Allow pairing" stay as they are.

### Q2. Overview today, and how to draw it

**Today** (`ControlPanel(paused, scan, vault, stop, back)`, line 42):
- `expiry = remember { TokenStore(context.filesDir).readExpiresAt() }`, read once (line 45), and `daysLeft` with ceil.
- `Header(if (paused) "Paused" else "Bound")` and `Hero("Control ", "panel")`.
- The Overview card is `Column(Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(orange, Color(0xFFFF8C42))), shape)...)` with **dark ink** `Color(0xFF141110)` (lines 67-69). The radius is `shape` (12 dp) and the gradient runs corner to corner.
- The tiles are `listOf((daysLeft?.let { "$it d" } ?: "Active") to "Binding", "8 kinds" to "Blocked apps", "Vol − ×3" to "Kill switch")` (line 74; 600 renames "8 kinds" to "Per app" / "App access").
- Then `Secondary("Agent controls", onClick = back)` (line 83), "Pair a new terminal", "Phone vault" and `StopButton(stop)`.

`StopButton` (line 36) is `Button(stop, Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = shape, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626), contentColor = Color.White)) { Text("Stop agent") }`. Rename it to `KillSwitchButton`, change the label to "Kill Switch", and add the caption as a `Text` under it with `onSurfaceVariant` ink.

**ProductUi helpers available:** `orange`, `shape` (12 dp), `mono`, `colors`, `Page`, `Header` (its dot is green for Bound, yellow for Paused, red for Stopped, otherwise `onSurfaceVariant`), `Hero`, `Panel`, `Facts`, `Primary` (orange gradient), `Secondary`, `Badge`, `Wordmark`, and `Choice(options, selected, select)`, which is FilterChips; 600 adds an `enabled` parameter. 600 also adds `dangerHue()` / `warningHue()` / `StatusBadge`.
- `Header` has no "Reconnecting" dot rule. Either extend its `when` (Reconnecting to the warning hue, Not paired to `onSurfaceVariant`) or accept the default.
- `FsbTokens`: `productAccent` ff6b35, `productTint` ff8c42, `danger` dc2626, `radiusLg` 18.

**Detecting dark mode.** `FsbProductTheme` computes `dark` locally (from `appearance().theme` or `isSystemInDarkTheme()`) and does not expose it. 600's `dangerHue()` uses `colors.background.luminance() < .5f`. Reuse that: `val dark = MaterialTheme.colorScheme.background.luminance() < .5f`. Do not call `isSystemInDarkTheme()`, which ignores the in-app theme choice.

**The FSB reference** (upstream `83b9b3bae`):

| Element | Upstream source | Values |
|---|---|---|
| Hero | `extension/ui/options.css` 2414-2450 | `background: linear-gradient(135deg, var(--fsb-primary) 0%, var(--fsb-primary-tint) 100%)`; radius `--fsb-radius-lg` 18px; ink `--fsb-on-primary` #ffffff |
| Hero, dark | options.css 5147-5185 | Flat `var(--primary-color)` |
| `.metric-label` | options.css | 0.875rem, opacity .9, uppercase, letter-spacing .5px |
| `.metric-value` | options.css | 1.7rem, weight 700 |
| `.cost-breakdown` | options.css | Top border, labels `rgba(255,255,255,.9)` uppercase |
| Values | `extension/utils/analytics.js` | Tokens `toLocaleString()`, cost `'$' + toFixed(4)`, rate `toFixed(1) + '%'` |
| Range labels | analytics.js `updateTimeRangeLabels` | 24h "Tokens Today" / "Cost Today"; 7d "Tokens (7 Days)" / "Cost (7 Days)"; 30d "Tokens (30 Days)" / "Cost (30 Days)" |

[VERIFIED: git show 83b9b3bae]

Notes on the reference values:
- FSB's rate shows "0.0%" with no requests. D-02 overrides that to "100.0%".
- FSB's breakdown border is 5% white. D-02 says 20%; follow D-02.

**Range labels (discretion).** Use sentence case in source and uppercase at display, which matches FSB's text-transform:

| Range | Tokens label | Cost label |
|---|---|---|
| Today | "Tokens today" | "Cost today" |
| 7 days | "Tokens (7 days)" | "Cost (7 days)" |
| 30 days | "Tokens (30 days)" | "Cost (30 days)" |

Requests and Success rate keep fixed labels.

**135° gradient in Compose.** `Brush.linearGradient(colors)` with no offsets runs from top-left to bottom-right. That is 135° only on a square. CSS defines an angle gradient as a line through the centre at angle θ (0deg points up, clockwise), with length `|w·sin θ| + |h·cos θ|`. Use a `ShaderBrush` (Code Examples, "CSS angle gradient"). Remember the brush; it reads the size at draw time.

**Formatting.** Use `Locale.US` so the tests are deterministic:
- tokens `String.format(Locale.US, "%,d", n)`;
- cost `"$" + String.format(Locale.US, "%.4f", usd)`;
- rate `if (requests == 0) "100.0%" else String.format(Locale.US, "%.1f%%", ok * 100.0 / requests)`.

Put these in a pure `UsageCopy` object (or in `UsageMeter`) so `UsageMeterTest` can pin them.

### Q3. BridgeClient

**`accept()`** is `private fun accept(webSocket, text, dial, pin, pairingPurpose, generation)` at line 290. Anchors in order:
1. `val type = EnvelopeCodec.field(text, "type") ?: return`
2. The `if (type == "device:paired") { ... return }` block.
3. `if (pairingPurpose != null || type == "mcp:pong") return` (line 312). **Put `onInbound` right after this line.** Skip `type == "mcp:ping"`, which `handle()` answers with `mapOf("pong" to true)` at line 106.
4. `val result = serializeRequest { ... handle(text, generation) ... }`
5. Inside `try { ... }`: `if (result == null || result.hold || webSocket !== socket || dropped || (supervisor.selfDisabled && result.success)) return`, then `val id = EnvelopeCodec.field(text, "id") ?: return`, then **`webSocket.send(resultJson(id, result))` (line 329). This is result site 2.**

**Result site 1** is `@Synchronized fun sendResult(id: String, result: HandleResult, generation: Long = connectionGeneration)` (lines 205-210). It ends with `open.send(resultJson(id, result))`, returns `Unit` and ignores the Boolean. Its callers in the service are:
- `bridge.sendResult(id, HandleResult(false, "confirmation_denied"), pending.generation)` (around line 352, the `gate.onResolved` declined path, main thread);
- `bridge.sendResult(id, result, pending.generation)` (around line 367, the approved action, on the observationHandler thread).

**`send()` returns Boolean.** OkHttp's KDoc: "This method returns true if the message was enqueued. Messages that would overflow the outgoing message buffer (16 MiB) will be rejected and trigger a graceful shutdown of this web socket. This method returns false in that case, and in any other case where this web socket is closing, closed, or canceled." [CITED: square/okhttp `okhttp/src/commonJvmAndroid/kotlin/okhttp3/WebSocket.kt`]. True means enqueued, not delivered. That is the closest gate available, and it is what D-03 asks for.

**The `mcp:*` types.** Every inbound type except `device:paired`, `mcp:pong` (returned before handling) and `mcp:ping` should be metered. That covers actions, `mcp:capture-screenshot`, snapshot reads, `mcp:get-diagnostics` (sent by `list_browsers` and `doctor`) and triggers. Diagnostics frames carry no `agentId`, so they get no client stamp (see Q4) and price as unknown.

**`payload["image"]`:**
- `PhoneAccessibilityService.PerceptionResult.toHandle()` (around line 1022) maps `"image" to image, "mimeType" to mimeType`. `image` is the JPEG base64 from `act/ScreenshotGrab.kt`: quality 70, `android.util.Base64.NO_WRAP`, scaled to `ScreenshotPolicy.WIDTH = 720` with the aspect ratio kept. So a 1080x2400 screen sends 720x1600, and the S24 Ultra's 1440x3120 sends 720x1560.
- When `captureSink` is null, `Perception.capture` sets `image = image ?: "jpeg"`, a literal 4-character string that is not an image. The bounds read must return null for it.
- `resultJson` (line 444) writes strings through `EnvelopeCodec.escape`, which escapes only `\\ " \n \r \t` and control characters. Base64 contains none of them, so the image's length inside the JSON equals `image.length`. To agent is `ceil((json.length - image.length) / 4)` whenever `result.payload["image"] is String`.

**Reading bounds cheaply in pure-JVM tests.** Decode only a prefix with `java.util.Base64.getDecoder()`, then walk the JPEG markers to the first SOFn (Code Examples, "JPEG bounds"). The prefix length must be a multiple of 4 characters; 16,384 characters is 12 KiB of bytes.
- A Python prototype with PIL 12.1.1 placed SOF0 at byte 158 for baseline and progressive JPEGs at 720 wide. A 5,464-character prefix parsed 720x1600, 720x1560 and 200x200 correctly, and the literal "jpeg" gave null [VERIFIED: local prototype].
- Android's encoder may add an ICC or EXIF segment before SOF, which is why 16 KiB is suggested, with a fallback to a full decode only when the prefix ran out mid-header [ASSUMED].
- Tests build JPEG bytes by hand: SOI, an APP0 of known length, an SOF0 with chosen height and width, and EOI. Encode them with `java.util.Base64`. No `BitmapFactory` is needed.

**Threads:**

| Code path | Thread |
|---|---|
| `accept()` | OkHttp's WebSocket reader thread (synchronous in `onMessage`) |
| `serializeRequest` | `synchronized(incomingFrames)` |
| `sendResult` | Main thread (declined) or the `observationHandler` thread (approved), under BridgeClient's monitor |
| Pings | The "fsb-phone" scheduler thread |

The meter gets calls from at least three threads, so its record methods must be `@Synchronized` and its UI signal must be a `StateFlow`.

**Existing hook style.** Public `var` lambdas: `onPaired`, `onPairFailed`, `onDisconnected`, `onRefusal: ((String) -> Unit)?`, and `internal var onActivity`. Add `var onInbound: ((id: String?, type: String, chars: Int, client: String?) -> Unit)? = null` and `var onResultSent: ((id: String, result: HandleResult, json: String) -> Unit)? = null`. Wrap the call sites in `runCatching`, so a meter fault can never drop a reply.

The `id` parameter is the one addition to D-03's sketch. It lets the meter attribute a held result to the request's model. Both sites already hold `id`. If the planner prefers the exact sketch, attribute results to the last inbound model on the connection; that is correct whenever one agent drives the phone.

### Q4. Client identity

**Does the server already stamp the client on phone requests? No.** [VERIFIED: codebase]

- `agent-scope.ts` (no drift from upstream) keeps `private clientInfoSupplier` (line 52). It puts `payload.clientInfo = { name?, version? }` only on the `agent:register` frame (lines 246-258). `runtime.ts` wires `agentScope.setClientInfoSupplier(() => server.server.getClientVersion?.() ?? null)`. HTTP mode builds one runtime and AgentScope per session.
- `bridge.ts _preparePhoneSend` (line 2640) answers `agent:register` itself (`if (frame.type === 'agent:register') { ... (slot.agentIds ??= new Map()).set(agentId, { owner, lastUsedAt: Date.now() }); return { outcome: 'registered', agentId }; }`). **The phone never sees clientInfo.**
- For every other frame it returns `stampDevice({ ...frame, payload: phoneWirePayload(frame.type, frame.payload) }, deviceId)`. `phoneWirePayload` narrows `PHONE_TOOLS` payloads to their declared keys. `stampDevice` touches only top-level `device`. Other top-level keys survive: `sendAndWait` builds `{ id, ...frame }`, and `_forwardRelayFrameToPhone` strips only `browser`.
- The only client name the phone receives today is `payload.visualSession.client`. It is built by `tools/manual.ts buildVisualSessionSidecar` from `normalizeMcpVisualClientLabel(params.client)`, which is agent-declared and allowlisted in `tools/visual-session.ts`. The phone reads it in `indicator/VisualSession.kt` (`VisualCall.of(raw)`, capped at 64 characters). Reads such as `get_page_snapshot` carry no `visualSession`.
- `_preparePhoneSend` is called from both the local path (line 2742) and the relay path (line 2911, with the relay's `clientId` as `owner`). One change covers both.

**How FSB names the client** (upstream `extension/ws/mcp-tool-dispatcher.js`):
- `extractMcpClientLabel(payload)` (line 415) reads `payload.visualSession.client`, otherwise 'unknown'.
- `resolveMcpClientLabel` caches the label per agentId.
- On `agent:register` (around line 3077), `canonicalLabelFromClientInfo(clientInfo)` (line 529) maps lowercase name substrings in this order: `claude`→Claude, `codex`→Codex, `opencode`→OpenCode, `cursor`→Cursor, `antigravity`→Antigravity, `cline`→Cline; otherwise null. [VERIFIED: git show 83b9b3bae]

**How the pricing JSON keys clients to models.** `mcp-pricing-data.json` has `pricing_source_date` "2026-05-14", `pricing_policy`, `model_pricing` (30 rows; the Claude rows are opus-4-7, 4-6, 4-5, 4-1, sonnet-4-6, 4-5 and haiku-4-5) and `client_default_model`. The `client_default_model` keys are:
- Claude → `claude-opus-4-7`;
- Codex → `gpt-5.5`;
- ChatGPT → `gpt-5`;
- Perplexity, Cursor, OpenCode and OpenClaw → `claude-sonnet-4-6`;
- Antigravity → `gemini-3.1-pro`;
- Grok, Gemini, Hermes, Cline, and a second OpenClaw key whose name ends in an emoji character.

`mcp-pricing.js estimateMcpCost` looks up the explicit `model` first (source 'lookup'), then `client_default_model[client].model` (source 'fallback'), and otherwise returns cost null. The recorder floors null to 0 for the hero. The formula (line 272) is `cost = (tin / 1000000) * row.input_per_mtok + (tout / 1000000) * row.output_per_mtok`. [VERIFIED: git show 83b9b3bae]

The vendored server already carries a byte-identical copy at `vendor/fsb/mcp/data/mcp-pricing-data.json`, sha256 `082ec7a979d838907ac217578ea766204dbfb60fe1f14c8d166485a14dafcb12` [VERIFIED: shasum].

**Recommended stamp** (keeps `agent-scope.ts` pristine and leaves strict payload schemas alone, because the key is top-level):
1. `phone/adapt.ts`: add `export function phoneClientLabel(clientInfo: unknown): string | null`, a port of `canonicalLabelFromClientInfo`. Add `export function stampPhoneClient<T extends Record<string, unknown>>(frame: T, client: string | null): T`. It always deletes any caller-supplied top-level `client`, then adds the label when it is non-null.
2. `bridge.ts`: add `client: string | null` to `interface AgentPlace` (line 116). In the register branch, `.set(agentId, { owner, lastUsedAt: Date.now(), client: phoneClientLabel(payloadClientInfo) })`. In the send branch, look up `slot.agentIds?.get(carried)?.client ?? null` (the place is already fetched as `place`). Return `stampDevice(stampPhoneClient({ ...frame, payload: phoneWirePayload(...) }, client), deviceId)`.
3. Tests:
   - `phone-adapt.test.ts` (pure): each mapping, a non-string name, an unknown name gives null, and a caller-supplied `client` is stripped.
   - `phone-slot.test.ts` (hub; uses `withHub`, `hub.attach(record)`, `phone.frames`, `seedForSends`): register with `clientInfo: { name: 'claude-code' }`, then a frame with that `agentId` arrives with top-level `client: 'Claude'`. A frame without `agentId` (diagnostics) arrives with no `client`. A register with `{ name: 'test' }` stamps nothing.
   - The existing registers with `{ name: 'test' }` (`phone-relay.test.ts:509`, `phone-slot.test.ts:1939`) map to null, so existing deep-equal frame assertions are unaffected.

**On the phone, resolve the client in this order:**
1. the top-level `client` (read with `JSONObject(text).optString("client")` at the top level only, not `EnvelopeCodec.field`, which falls through to `payload` and `payload.params`);
2. `visualSession.client` via `VisualCall.of(raw)`;
3. the last label seen on this connection;
4. null, which means unknown.

Map the label to a model id through `client_default_model` (or `priceAs` when set). Store **only the model id or "unknown"** as a bucket key, never the raw agent string.

### Q5. AgentNotifier and KillSwitch

**Build today** (`indicator/AgentNotifier.kt`):
- `startBound()` creates `NotificationChannel(CHANNEL = "fsb-agent", "Agent", IMPORTANCE_DEFAULT)`, then calls `service.startForeground(ID = 7225, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)` and `badge.show`. It is called from the service around line 378 (`notifier = AgentNotifier(this, badge); notifier.startBound()`).
- `refresh()` calls `notify(ID, statusNotification())`. The service's `refreshNotification()` (line 899) posts `mainExecutor.execute { if (active === this && ::notifier.isInitialized && !supervisor.selfDisabled) notifier.refresh() }`.
- `statusNotification()` (line 32):
  - `kill = PendingIntent.getService(service, 1, Intent(service, service.javaClass).setAction(KillSwitch.ACTION), FLAG_UPDATE_CURRENT or FLAG_IMMUTABLE)`;
  - the state is "Waiting for pairing" / "Reconnecting to terminal" / "Paused" / "Bound";
  - `setContentTitle("Full Self Browsing")`, `setContentText(state)`, `setContentIntent(openControls())` (getActivity request code 2, CLEAR_TOP), `setOngoing(true)`, `setOnlyAlertOnce(true)`;
  - an action labelled `"Stop"`.
- `showStopped` uses `STOPPED_ID = 7226`.

**How `KillSwitch.ACTION` reaches the service.** `KillSwitch.ACTION = "com.fullselfbrowsing.phone.KILL"` goes through `PendingIntent.getService`, then `PhoneAccessibilityService.onStartCommand` (line 452): `if (intent?.action == KillSwitch.ACTION) stopAgent(); return START_STICKY`. `stopAgent()` (line 905) ends with `KillSwitch.revoke(...)`, `stopForeground(STOP_FOREGROUND_REMOVE)` and `stopSelf()`. 600 adds `AppAccess.ACTION_GRANT` / `ACTION_DENY` branches to `onStartCommand` and uses request codes 3, 4 and 5 in its `RequestNotifier` (channel `fsb-requests`).

**Changes:**
- **Action label "Kill".**
- **Color and colorize.** Use `setColor(0xFFDC2626.toInt())` and `setColorized(true)`. The `Notification.Builder.setColorized` docs: colorization "should only be used for high priority ongoing tasks like navigation, an ongoing call, or other similarly high-priority events", and "For most styles, the coloring will only be applied if the notification is for a foreground service notification". [CITED: developer.android.com/reference/android/app/Notification.Builder#setColorized(boolean)]. This notification is the service's `startForeground` notification, so it qualifies. Whether One UI honours it is a device check (DEVICE-GAP).
- **Immediate.** `setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)` exists only from API 31, and minSdk is 30. Guard it with `if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)` (lint NewApi otherwise). On 12+ the system may defer showing an FGS notification for up to about 10 s; notifications with action buttons are exempt anyway, and IMMEDIATE makes that explicit [CITED: developer.android.com foreground-services docs; the exemption list is ASSUMED from secondary sources].
- **Text.** Use `setContentText("$state. Kill stops the agent and turns FSB off.")` plus `Notification.BigTextStyle().bigText(sameText)`, so the second sentence is not truncated. Make the text a pure `internal fun statusText(state: String)` and the state a pure function of the three flags, so a JVM test can pin both.
- **Re-post.** On Android 14+, users can dismiss ongoing FGS notifications, except on a locked phone, "Clear all", and a few categories [CITED: developer.android.com/about/versions/14/behavior-changes-all#non-dismissable-notifications]. `setDeleteIntent` is sent "when the notification is cleared explicitly by the user" (not on app cancel) [CITED: Notification.Builder#setDeleteIntent]. Use `PendingIntent.getService(service, 6, Intent(service, service.javaClass).setAction(KillSwitch.REPOST), FLAG_UPDATE_CURRENT or FLAG_IMMUTABLE)`. **Request code 6**, because 1 and 2 are taken here and 3, 4 and 5 by 600.
- Add `const val REPOST = "com.fullselfbrowsing.phone.REPOST"` to `KillSwitch`.
- In `onStartCommand`, route `KillSwitch.REPOST` to `refreshNotification()`. If `active !== this`, a started-but-unbound instance should `stopSelf()` rather than linger.
- Does a `notify()` on the running FGS's id get the FGS flag again? AOSP applies foreground-service flags when the posted id matches the running FGS [ASSUMED, MEDIUM; from search results, not docs]. That is a device check. The fallback is to re-call `startForeground(ID, ..., CONNECTED_DEVICE)` from REPOST, which updates an already-foreground service.

**`POST_NOTIFICATIONS` from Compose.**
- The manifest already declares it (line 10). It is a runtime permission on API 33+. If it is denied, the FGS still runs, but its notification appears only in the Task Manager, not the drawer [CITED: developer.android.com/develop/ui/views/notifications/notification-permission]. Apps do not need the permission to start an FGS.
- Register at the activity level, like `PairScanActivity.kt:58`: `private val notificationAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }`.
- Launch it from a `LaunchedEffect` in the Pairing screen when a pure `NotificationAsk.due(sdk, granted, askedBefore, serviceActive)` is true: `sdk >= 33 && !granted && !askedBefore && !serviceActive`.
- Set the "asked" flag before launching (discretion: a `notificationsAsked` boolean in the `handset` prefs).
- **The `!serviceActive` condition is mandatory.** See Pitfall 1.
- Settings already offers "Enable agent notifications" when `areNotificationsEnabled()` is false (`ControlPanel.kt:114`). That entry already exists; Unit 5 may restyle it.

**What IndicatorTest asserts today** (274 lines; last commit `48b9f8e`, 2026-12-16 04:01; the bilbao tree is clean, so no uncommitted work):
- OverlayBadge colors and motion pins;
- that the badge source does not contain `KillSwitch.ACTION` ("No Stop on the pill");
- `KillSwitch.revoke`, the VolumeChord, and the key-filter flag.

It asserts **nothing** about `AgentNotifier`. Add source-based assertions, since `Notification.Builder` is stubbed in JVM tests:
- `"Kill"` is present and `"Stop"` is not;
- `setColorized(true)`, `0xFFDC2626`, `FOREGROUND_SERVICE_IMMEDIATE` behind `Build.VERSION_CODES.S`;
- `setDeleteIntent` with `KillSwitch.REPOST`;
- the service's `onStartCommand` routes `KillSwitch.REPOST`.

Pin the pure `statusText` and state functions directly. Re-check `git log` and `git status` for IndicatorTest at execution time. If another chat has uncommitted work there, put the new assertions in `indicator/AgentNotifierTest.kt`.

### Q6. Binding tile

`TokenStore(filesDir)` reads the `fsb-device-session` file:
- `readExpiresAt(): Long? = readField("expiresAt")?.toLongOrNull()` (line 26), in epoch milliseconds, 60 days from pairing per `pair-qr.ts SIXTY_DAYS_MS`;
- `readSecret()` (line 22).

`KillSwitch.revoke` deletes only the `secret=` line, **so `expiresAt` survives a kill.** The tile must show "—" when there is no secret.

The text is a pure function (discretion on the under-an-hour case):

```kotlin
internal fun bindingValue(expiresAt: Long?, hasSecret: Boolean, now: Long): String = when {
    !hasSecret || expiresAt == null -> "—"
    expiresAt <= now -> "Expired"
    expiresAt - now >= DAY_MS -> "${(expiresAt - now) / DAY_MS} d"      // floor: a fresh pairing shows "59 d"
    else -> "${maxOf(1L, (expiresAt - now) / HOUR_MS)} h"               // "23 h"; never "0 h"
}
internal fun bindingCaption(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String =
    if (!hasSecret || expiresAt == null || expiresAt <= now) "" else
        "until " + DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH).format(Instant.ofEpochMilli(expiresAt).atZone(zone))
```

- Floor, not today's ceil. A fresh 60-day binding is a few milliseconds under 60 days, so it shows "59 d", matching D-02's example.
- Re-read keyed on `bound` (`remember(bound) { ... }`), not once per composition lifetime.

### Q7. Version text

`ControlPanel.kt:120` (Settings tab, last item): `Text("▽ " + remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty() }, fontFamily = mono)`. It has a space after the glyph and is left-aligned.

The target is upstream `options.js:253-255` ``versionLabel.textContent = `▽${chrome.runtime.getManifest().version}` `` (no space). The CSS is `.version-tag { font-family: mono; letter-spacing: 0.4em }`, `.fsb-foot-ver { font-size: 0.78rem }`, centred. In Compose:

```kotlin
Text("▽" + version, Modifier.fillMaxWidth(), textAlign = TextAlign.Center, fontFamily = mono, letterSpacing = 0.4.em, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
```

`PhoneDesignTest` has **no** version pins today. It covers `secondsRemaining`, `PauseLatch`, PhoneAppearance defaults and the play icon PNG. Add a source pin: the ControlPanel source contains `"▽" + ` and `TextAlign.Center` and does not contain `"▽ "`.

### Q8. Tests to extend, and how each asserts

| Test file | Style | Change |
|---|---|---|
| `record/UsageMeterTest.kt` (new) | Pure JUnit on `UsageMeter` with a `MapStore` fake, a fixed clock and `ZoneId.of("UTC")`, plus the pricing JSON read from `fsb.repo.root` | Everything in D-06, plus asset parity with `vendor/fsb/mcp/data/mcp-pricing-data.json` (byte-equal, read as bytes or UTF-8) |
| `shell/ShellScreenTest.kt` (new) | Pure JUnit | All 16 combinations of the four Booleans against the D-01 table; Back enabled only for `qr != null` or `panel && !bound` (make that a pure `backReturns(qr, panel, bound)` too) |
| `indicator/IndicatorTest.kt` (or the new `AgentNotifierTest.kt`) | Source reads via `fsb.repo.root`, plus pure functions | Kill, colorize, immediate, re-post (Q5) |
| `shell/BrandFoldParityTest.kt` | Source contains | Must stay green; do not edit the pinned lines |
| `shell/RecordingPlayerTest.theSessionsTabOffersWatchAndAskedDelete` | Source contains on `ControlPanel.kt` | Keep the Sessions tab strings untouched |
| `shell/ConsentShellTest` | Pure on `ConsentCopy` | Keep `reconnectingText` and `pairFailed` unchanged; Overview reuses them |
| `shell/PairCopyTest` | Reads `PairScanActivity` strings only | Probably unchanged; add a pin that the pairing row says "Control panel" and has no "Phone vault", if the planner wants a copy guard |
| `shell/PhoneDesignTest` | Pure plus source | Add the version pin (Q7) |
| `bridge/BridgeClientTest` | `TestSocket.send` always returns true | Add a socket whose `send` returns false. Assert `onResultSent` is not called at either site, and is called once when true. Assert `onInbound` is not called for `mcp:ping`, `mcp:pong` or `device:paired`. |
| `vendor/fsb/mcp/test/phone-adapt.test.ts`, `phone-slot.test.ts` | `node:test` | Q4 stamp tests |
| `SessionRecordingTest`, `ScreenCaptureTest`, `DiagnosticsTest`, `ProjectorTest`, `ActionExecutorTest`, `RecentAppsTest` | Source pins on the service | Must stay green. Do not touch `onDestroy` ordering (`stills.halt()` before `bridge.shutDown()`), `deviceUiVisible()` contents, or `captureSink` |

### Q9. Risks

See Common Pitfalls. In short:
- From-agent is slightly overcounted by hub envelope fields.
- A dropped send is not counted, which is correct.
- Image characters are excluded from the text count.
- `apply()` is called once per result.
- Calls come from three threads.
- A bounds read costs microseconds.
- The permission dialog can trigger the no-go stop.

## Architecture Patterns

### System Architecture Diagram

```
 agent (MCP client) --stdio/HTTP--> fsb-mcp-server tool --> AgentScope (clientInfo on agent:register only)
                                                               |
                                                               v
                                      bridge.ts _preparePhoneSend(slot, frame)
                                       |-- agent:register --> remember AgentPlace{owner, lastUsedAt, client=phoneClientLabel(clientInfo)}  (answered on hub, never sent)
                                       |-- refused / unregistered --> error to tool
                                       '-- send --> stampDevice(stampPhoneClient({...frame, payload: phoneWirePayload}), deviceId)
                                                               |
                                              ws (adb reverse or LAN listener)
                                                               v
 phone: OkHttp reader thread --> BridgeClient.accept(text)
          |-- device:paired / mcp:pong --> return (not metered)
          |-- mcp:ping --> pong result (not metered)
          '-- other mcp:* --> onInbound(id, type, text.length, client) --> UsageMeter.pending[id] = model
                               --> serializeRequest { handle() } --> HandleResult
                                     |-- hold (confirmation) --> later: sendResult(...) on main/observation thread
                                     '-- now --> json = resultJson(id, result)
                                                 if (webSocket.send(json)) onResultSent(id, result, json)
                                                                              |
                                                                              v
                                   UsageMeter.record: textIn += ceil((json.len - image.len)/4)
                                                      image? jpegBounds -> resize(tier(model)) -> ceil(w/28)*ceil(h/28)
                                                      requests++, ok += success
                                                      bucket "d/<yyyy-MM-dd>/<model>" in prefs phone-usage, prune < today-29
                                                      version.value++ (StateFlow)
                                                                              |
                                                                              v
 ConsentActivity.Shell() -- shellScreen(stopped, qr, bound, panel) --> Panel --> ControlPanel Overview
                                                      totals(range) x pricing(model) --> analytics card
 Service notification: AgentNotifier.statusNotification() --Kill--> onStartCommand(KILL) --> stopAgent()
                                                        --swipe--> deleteIntent(REPOST) --> refreshNotification()
```

### Recommended file layout

```
android/app/src/main/
├── assets/mcp-pricing-data.json             # copied byte-for-byte from upstream 83b9b3ba
├── java/com/fullselfbrowsing/phone/
│   ├── record/UsageMeter.kt                 # pure: tiers, resize, jpegBounds, Pricing, buckets, ranges, copy formatters
│   ├── record/UsageStore.kt                 # interface + SharedPreferences("phone-usage") implementation
│   ├── shell/ShellScreen.kt                 # enum + shellScreen() + backReturns()
│   ├── shell/ConsentActivity.kt             # Shell() uses when(shellScreen(...)); Bound page removed
│   ├── shell/ControlPanel.kt                # Overview rebuilt; KillSwitchButton; version centred
│   ├── shell/ProductUi.kt                   # cssAngleBrush(); Header dot for Reconnecting
│   ├── bridge/BridgeClient.kt               # onInbound / onResultSent hooks; send() Booleans honoured
│   ├── indicator/AgentNotifier.kt           # Kill, colorized, immediate, delete intent, pure text
│   ├── indicator/KillSwitch.kt              # REPOST constant
│   └── PhoneAccessibilityService.kt         # wire hooks; onStartCommand REPOST
vendor/fsb/mcp/src/phone/adapt.ts             # phoneClientLabel, stampPhoneClient
vendor/fsb/mcp/src/bridge.ts                  # AgentPlace.client; stamp in _preparePhoneSend
vendor/fsb/UPSTREAM.md                        # provenance of the pricing asset
```

### Pattern: process singleton for the meter

600 introduces `AppAccess.install(context)`, an idempotent singleton installed from `onServiceConnected`. Mirror it:
- `UsageMeter.install(context)` returns the one instance, backed by `SharedPreferencesUsageStore(context.getSharedPreferences("phone-usage", MODE_PRIVATE))`, with the pricing parsed once from `context.assets`.
- The service calls it in `onServiceConnected` and sets the bridge hooks inside the `bridge` lazy block (lines 176-246, where `onPaired` and the others are wired).
- `ControlPanel` calls the same `install(context)` and collects `meter.version` to recompute totals.
- There is one process (no `android:process` in the manifest), so the activity and the service share the instance.

### Pattern: pure core plus thin Android shell

As in the codebase (`ConsentCopy`, `BrandFold`, `PauseLatch`), keep the arithmetic in pure Kotlin with injected `clock`, `zone` and store. The test pins the pure parts; Compose and `Notification.Builder` only read them.

### Anti-patterns to avoid

- **Passing a parameter to `Shell()`** breaks the `{ Shell() }` pin. Read activity fields instead (for example `splashPlays`, set from `val splash` in `onCreate`).
- **A third `showing =` line in ConsentActivity** breaks the parity test.
- **Reading `client` with `EnvelopeCodec.field`** falls through to `payload` and `payload.params`, so an agent-supplied `params.client` would be read as the label.
- **Agent strings as storage keys.** They are unbounded and agent-controlled. Map them to a known model id or "unknown".
- **Counting before `send()`.** It inflates the meter when the socket is closing.
- **`Math.ceilDiv`** (Java 18+) and `Math.round` / `roundToInt()` (half-up). Use `(x + 27) / 28` and `Math.rint`, exactly as the reference does.
- **`android.util.Base64` or `BitmapFactory` in the meter.** They are stubbed under `isReturnDefaultValues = true`, so the tests would silently read zeros.
- **Editing `agent-scope.ts`.** It is byte-identical to upstream today, and the stamp does not need it.
- **Changing the channel id or its importance.** A channel's importance is fixed once created; a new id would orphan the user's settings.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Image token count | Scaling to the long edge, or a home-made area rule | Port of Anthropic's `resized_size` / `count_image_tokens` | 1920x1080 goes to 1456x819, not 1568x882; the token cap usually binds first |
| Model prices | A hand-typed table for the client defaults | The vendored `mcp-pricing-data.json` asset, plus a small supplement for newer models | The owner migrates against upstream; the asset is byte-checked |
| Client label | A new naming scheme | FSB's `canonicalLabelFromClientInfo` substring order | Same labels as FSB's dashboard and `client_default_model` keys |
| Permission prompt | A custom dialog | `ActivityResultContracts.RequestPermission` | Already used for the camera |
| Day boundaries | Millisecond arithmetic on UTC | `Instant.atZone(zone).toLocalDate()` | Local days, DST-safe |
| JSON for buckets | String concatenation | `org.json.JSONObject` | Already the codebase's parser and test dependency |

## Runtime State Inventory

The rename is of UI copy ("Stop agent" to "Kill Switch", the notification action "Stop" to "Kill").

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | None. No stored value holds "Stop". The new `phone-usage` prefs are created fresh. | None |
| Live service config | The notification channel `fsb-agent` ("Agent", `IMPORTANCE_DEFAULT`) persists on installed phones | Keep the id and importance. The new look comes from the notification, not the channel |
| OS-registered state | The accessibility service registration is unchanged. Intent actions are new (`REPOST`), and `KILL` is unchanged | None |
| Secrets / env vars | None. The session file keys (`secret`, `expiresAt`) are read, not renamed | None |
| Build artifacts | None. `versionName` stays "0.1.0" | None |

Docs to update: `README.md:293` ("tap **Stop** in the notification" becomes "tap **Kill**"), and the D-02 caption. `android/DEVICE-GAP.md` gains rows for colorization on One UI and re-post after a swipe on Android 14+.

## Common Pitfalls

### Pitfall 1: the permission dialog trips the no-go stop

**What goes wrong.** The service's `onAccessibilityEvent` stops the agent on `TYPE_WINDOW_STATE_CHANGED` when a refused package comes to the front:
- today: `if (NoGoList.refuses(pkg)) { supervisor.selfDisabled = true; stopAgent(...) }`;
- after 600: `if (AppAccess.answer(pkg) == AppAccess.NO_GO)`.

The only exemption is `if (PairScanActivity.awaitingCameraPermission && pkg.endsWith(".permissioncontroller")) return`. After 600, `NoGoList.systemSuffixes` keeps `permissioncontroller` and `packageinstaller` as **locked** no-go entries (`AppAccess.locked`). So a `POST_NOTIFICATIONS` dialog shown while the service is active would revoke the pairing and turn accessibility off. This matches the owner-memory note "Locked phone unpairs".

**How to avoid.** Ask only when `PhoneAccessibilityService.active == null`. The natural first run (open app, Pairing, then Accessibility settings) satisfies this. Otherwise skip the ask, leave the flag unset, and try again on a later visit.

Do **not** add a second exemption flag. That would change the service's exemption line and `deviceUiVisible()`, which `ScreenCaptureTest` pins.

**Warning sign.** A test or manual run where the dialog appears with the service on.

### Pitfall 2: counting on a failed or skipped send

**What goes wrong.** Counting at `resultJson` time, or before the `hold` / `dropped` / `selfDisabled` returns, inflates the meter.

**How to avoid.** Change `open.send(resultJson(id, result))` to `val json = resultJson(id, result); if (open.send(json)) metered(id, result, json)`, and do the same at line 329. A BridgeClientTest socket with `send = false` proves it.

### Pitfall 3: double counting

**What goes wrong:**
- A held result counted at site 2 and again at site 1. This cannot happen today, because site 2 returns on `result.hold`.
- A ping counted.
- The same inbound counted on a retry.

**How to avoid.** Meter only after the pong/pairing return and skip `mcp:ping`. Remove `pending[id]` on the first `onResultSent`; later results for the same id fall back to the connection's last model and still count. Bound `pending` (for example, 256 entries, oldest evicted).

### Pitfall 4: image characters in the text count

**What goes wrong.** A 720x1600 JPEG at quality 70 is roughly 100-200 KB of base64, which would be 25-50k "text tokens" if left in.

**How to avoid.** Subtract `image.length` whenever `payload["image"] is String`. Count a screenshot, and its tokens, only when `jpegBounds` returns non-null. The literal "jpeg" fallback gives 0 screenshots.

### Pitfall 5: overcount from the hub envelope

**What goes wrong.** From-agent uses the inbound frame length. That includes hub-added fields such as `agentId`, `recordingCallId`, `recordingLeaseMs`, `accountingAgent` and `device`, which the agent never wrote. To agent includes the `{"id","type":"mcp:result","payload":{...}}` wrapper, which the MCP client strips.

**How to avoid.** Accept it. D-03 locks chars/4 on the frame, and the footnote already says "Estimated". Record the bias in the footnote rationale or the summary. Do not parse frames to subtract fields.

### Pitfall 6: thread safety and prefs churn

**What goes wrong.** Calls arrive from the OkHttp reader, the main thread and the observation thread. `SharedPreferences.apply()` per result queues many writes in a burst.

**How to avoid:**
- Make `record()` `@Synchronized` (or use one lock) and hold the in-memory map as the source of truth.
- Call `apply()` for the single changed key. `apply()` coalesces in memory and writes asynchronously, which is acceptable at phone request rates [ASSUMED].
- A 1-second throttle is optional.
- Prune once per day change, not on every write.

### Pitfall 7: the JPEG bounds read

**What goes wrong:**
- A prefix that is not a multiple of 4 characters throws.
- Android's encoder may place a larger APPn before SOF.
- A malformed segment length loops forever.

**How to avoid:**
- Take `minOf(len, 16384) / 4 * 4` characters.
- Catch `IllegalArgumentException`.
- Require `seg >= 2` and strict index bounds.
- Stop at SOS or EOI.
- If no SOF is found and the prefix was shorter than the string, decode the whole string once.

The cost is microseconds for 12 KiB [ASSUMED; prototype timing not measured on device].

### Pitfall 8: rebase collisions with 600

600 is executing in `/private/tmp/fsb-261216-600`. At `ced0bce` its committed diff touches the service (`AppAccess` replaces `NoGoList` checks), `BridgeClient` (the `guardRead` NoGoList lines removed) and the manifest. Its plan also covers:
- `ConsentActivity` (`EXTRA_OPEN_RULES`, `onNewIntent`, `rulesRequest`, the `ControlPanel(..., rulesRequest)` call);
- `ControlPanel` (Rules tab, `Choice(enabled)`, `rulesRequest: Int = 0` before `back`, the "Per app" / "App access" tile, new `blockedSummary`);
- `ProductUi` (`dangerHue`, `warningHue`, `StatusBadge`), `ConsentCopy`, `VaultActivity`, the backup rules, and `RequestNotifier` (codes 3, 4, 5).

Its working tree also has uncommitted edits to capability and vault files.

**How to avoid.** Plan after 600 lands, as CONTEXT says. Then re-anchor by function name:
- keep 600's `LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }`, which sets `panelRequested`;
- keep its `onStartCommand` branches;
- keep `rulesRequest` in the `ControlPanel` signature.

### Pitfall 9: the docs table and the reference disagree on one row

**What goes wrong.** For 2000x1500 Standard, the Vision table prints 1269x952. The reference code yields **1270x952**: `rint(1270 / 1.3333) = rint(952.5) = 952` (half to even), and 1271 gives 953, which costs 46 × 35 = 1,610 > 1,568. A faithful port that asserts 1269x952 fails.

**How to avoid.** Assert 1,564 tokens for that row, and assert 1270x952 as the reference dimensions. Add a comment that the docs table says 1269x952.

### Pitfall 10: `KillSwitchButton` visibility is not Compose state

**What goes wrong.** `PhoneAccessibilityService.active` is a plain companion var, so the button would not appear or disappear when the user returns from Accessibility settings.

**How to avoid.** `var serviceOn by remember { mutableStateOf(PhoneAccessibilityService.active != null) }` plus `LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { serviceOn = PhoneAccessibilityService.active != null }`. That is the same API `BrandFoldSplash.kt:56` already uses. After a kill, `HandsetState.stopped` routes to Stopped anyway.

## Code Examples

### Anthropic resize rule (quoted)

From https://platform.claude.com/docs/en/build-with-claude/vision-coordinates.md, "How Claude resizes and pads images" [CITED]:

> Claude finds the largest aspect-preserving size that satisfies both of the model's image limits:
> 1. **Edge limit:** neither side exceeds the maximum edge length (1,568 px on the standard tier, 2,576 px on the high-resolution tier).
> 2. **Visual token limit:** the image's token cost `⌈width / 28⌉ × ⌈height / 28⌉` does not exceed the model's visual token budget (1,568 tokens on the standard tier, 4,784 on the high-resolution tier).

> Claude then pads every image, resized or not, up to the next multiple of 28 pixels on the bottom and right edges

From https://platform.claude.com/docs/en/build-with-claude/vision.md, "Resolution and token cost" [CITED]:

> | High-resolution | Claude 4.7 and later models | 2,576 px | 4,784 |
> | Standard | All other models | 1,568 px | 1,568 |

> High-resolution support is automatic on the listed models and requires no beta header or client-side opt-in.

Reference Java, verbatim from the page (it uses `Math.ceilDiv`, Java 18+, which Android at minSdk 30 lacks):

```java
static Size resizedSize(int width, int height, int maxEdge, int maxTokens) {
    if (fits(width, height, maxEdge, maxTokens)) {
        return new Size(width, height);
    }
    if (height > width) {
        Size rotated = resizedSize(height, width, maxEdge, maxTokens);
        return new Size(rotated.height(), rotated.width());
    }

    // Binary search along the long edge for the largest aspect-preserving
    // size that fits. The short edge rounds half to even (Math.rint),
    // matching the live API at exact .5 ties; Math.round would round them up.
    double aspectRatio = (double) width / height;
    int lo = 1; // lo always fits
    int hi = width; // hi never fits
    while (lo + 1 < hi) {
        int mid = (lo + hi) / 2;
        if (fits(mid, shortEdge(mid, aspectRatio), maxEdge, maxTokens)) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return new Size(lo, shortEdge(lo, aspectRatio));
}

private static boolean fits(int width, int height, int maxEdge, int maxTokens) {
    return Math.ceilDiv(width, 28) * 28 <= maxEdge
        && Math.ceilDiv(height, 28) * 28 <= maxEdge
        && countImageTokens(width, height) <= maxTokens;
}

private static int shortEdge(int longEdge, double aspectRatio) {
    return Math.max((int) Math.rint(longEdge / aspectRatio), 1);
}
```

### Kotlin port (for `record/UsageMeter.kt`)

```kotlin
internal object VisionTokens {
    data class Tier(val maxEdge: Int, val maxTokens: Int)
    val STANDARD = Tier(1568, 1568)
    val HIGH_RESOLUTION = Tier(2576, 4784)

    fun count(w: Int, h: Int): Int = ((w + 27) / 28) * ((h + 27) / 28)

    private fun fits(w: Int, h: Int, t: Tier) =
        (w + 27) / 28 * 28 <= t.maxEdge && (h + 27) / 28 * 28 <= t.maxEdge && count(w, h) <= t.maxTokens

    fun resized(w: Int, h: Int, t: Tier): Pair<Int, Int> {
        if (fits(w, h, t)) return w to h
        if (h > w) { val (rh, rw) = resized(h, w, t); return rw to rh }
        val aspect = w.toDouble() / h
        fun short(long: Int) = maxOf(Math.rint(long / aspect).toInt(), 1)
        var lo = 1; var hi = w
        while (lo + 1 < hi) { val mid = (lo + hi) / 2; if (fits(mid, short(mid), t)) lo = mid else hi = mid }
        return lo to short(lo)
    }

    /** "Claude 4.7 and later" by model id: claude-<family>-<major>[-<minor>][-<yyyymmdd>]. Anything else is Standard. */
    fun tierFor(model: String): Tier {
        val m = Regex("^claude-[a-z]+-(\\d+)(?:-(\\d{1,2}))?(?:-\\d{8})?$").find(model) ?: return STANDARD
        val major = m.groupValues[1].toInt(); val minor = m.groupValues[2].toIntOrNull() ?: 0
        return if (major > 4 || (major == 4 && minor >= 7)) HIGH_RESOLUTION else STANDARD
    }
}
```

The tier mapping is consistent with the docs' "Claude 4.7 and later" and the Vision page's model list:
- claude-opus-4-7 and 4-8, opus-5 and 5-5, sonnet-5 and 5-5, haiku-5-5 and fable-5-2 are high-resolution;
- haiku-4-5-20251001, sonnet-4-6, opus-4-6, opus-4-5 and opus-4-1 are standard.

Non-Claude models such as `gpt-5.5` fall to Standard; that is an estimate, see Assumptions.

**Expected outputs** (verified with a Python port of the reference, `round` = half-to-even):

| Input | Standard | High-resolution |
|---|---|---|
| 200x200 | 200x200, 64 | 64 |
| 1000x1000 | 1,296 | 1,296 |
| 1092x1092 | 1,521 | 1,521 |
| 1920x1080 | 1456x819, 1,560 | 1920x1080, 2,691 |
| 2000x1500 | **1270x952** (docs table: 1269x952), 1,564 | 2000x1500, 3,888 |
| 3840x2160 | 1456x819, 1,560 | 2576x1449, 4,784 |
| 720x1600 | 706x1568, 1,456 | 720x1600, 1,508 |
| 1080x2400 | 706x1568, 1,456 | 1080x2400, 3,354 |
| 1075x1520 (A4 example) | 924x1307, 1,551 | 1075x1520, 2,145 |
| 720x1560 (S24 Ultra at 720 wide) | 720x1560, 1,456 | 1,456 |

The A4 row is the docs' own worked example: `resized_size(1075, 1520)` gives `(924, 1307)`. Include it as a guard.

### JPEG bounds (pure JVM)

```kotlin
private val SOF = setOf(0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF)

/** Width and height from the first SOF marker of base64 JPEG data, or null. Decodes a prefix first. */
internal fun jpegBounds(base64: String): Pair<Int, Int>? {
    val prefix = minOf(base64.length, 16_384) / 4 * 4
    sofBounds(decode(base64.substring(0, prefix)) ?: return null)?.let { return it }
    return if (prefix < base64.length) decode(base64)?.let(::sofBounds) else null
}

private fun decode(text: String): ByteArray? = try { java.util.Base64.getDecoder().decode(text) } catch (_: IllegalArgumentException) { null }

internal fun sofBounds(b: ByteArray): Pair<Int, Int>? {
    fun u(i: Int) = b[i].toInt() and 0xFF
    if (b.size < 4 || u(0) != 0xFF || u(1) != 0xD8) return null
    var i = 2
    while (i + 3 < b.size) {
        if (u(i) != 0xFF) return null
        while (i < b.size && u(i) == 0xFF) i++          // fill bytes
        if (i >= b.size) return null
        val marker = u(i++)
        if (marker == 0x01 || marker in 0xD0..0xD7) continue
        if (marker == 0xD9 || marker == 0xDA) return null
        if (i + 1 >= b.size) return null
        val length = (u(i) shl 8) or u(i + 1)
        if (length < 2) return null
        if (marker in SOF) {
            if (i + 6 >= b.size) return null
            return ((u(i + 5) shl 8) or u(i + 6)) to ((u(i + 3) shl 8) or u(i + 4))   // width, height
        }
        i += length
    }
    return null
}
```

### BridgeClient hook sites

```kotlin
// accept(), right after: if (pairingPurpose != null || type == "mcp:pong") return
val metered = type != "mcp:ping"
if (metered) runCatching { onInbound?.invoke(EnvelopeCodec.field(text, "id"), type, text.length, topLevelClient(text)) }
...
// result site 2, replacing: webSocket.send(resultJson(id, result))
val json = resultJson(id, result)
if (webSocket.send(json) && metered) runCatching { onResultSent?.invoke(id, result, json) }

// result site 1, sendResult(), replacing: open.send(resultJson(id, result))
val json = resultJson(id, result)
if (open.send(json)) runCatching { onResultSent?.invoke(id, result, json) }
```

`topLevelClient(text)` is `runCatching { JSONObject(text).optString("client").takeIf { it.isNotBlank() }?.take(64) }.getOrNull()`. Inbound frames are small, so a parse per frame is acceptable. `EnvelopeCodec.field` already parses per call.

### CSS angle gradient (`ProductUi.kt`)

```kotlin
/** CSS linear-gradient(<deg>, ...): 0deg points up, clockwise; the line spans |w sin| + |h cos| through the centre. */
internal fun cssAngleBrush(degrees: Float, colors: List<Color>): Brush = object : ShaderBrush() {
    override fun createShader(size: Size): Shader {
        val rad = Math.toRadians(degrees.toDouble())
        val dx = sin(rad).toFloat(); val dy = -cos(rad).toFloat()
        val half = (abs(size.width * dx) + abs(size.height * dy)) / 2f
        val c = size.center
        return LinearGradientShader(Offset(c.x - dx * half, c.y - dy * half), Offset(c.x + dx * half, c.y + dy * half), colors)
    }
}

// Overview card
val dark = MaterialTheme.colorScheme.background.luminance() < .5f
val heroShape = RoundedCornerShape(18.dp)
val brush = remember { cssAngleBrush(135f, listOf(Color(0xFFFF6B35), Color(0xFFFF8C42))) }
Column(Modifier.fillMaxWidth().then(if (dark) Modifier.background(orange, heroShape) else Modifier.background(brush, heroShape)).padding(20.dp)) {
    CompositionLocalProvider(LocalContentColor provides Color.White) { /* tiles */ }
}
// Label: Text(label.uppercase(Locale.US), fontSize = 12.sp, letterSpacing = 0.5.sp, modifier = Modifier.alpha(0.9f))
// Value: Text(value, fontSize = 24.sp, fontWeight = FontWeight.Bold)
// Hairline: HorizontalDivider(color = Color.White.copy(alpha = 0.2f))
```

### Notification

```kotlin
private fun statusNotification(): Notification {
    val kill = PendingIntent.getService(service, 1, Intent(service, service.javaClass).setAction(KillSwitch.ACTION),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val repost = PendingIntent.getService(service, 6, Intent(service, service.javaClass).setAction(KillSwitch.REPOST),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val text = statusText(stateLabel(HandsetState.bound.value, HandsetState.reconnecting.value, HandsetState.paused.value))
    val builder = Notification.Builder(service, CHANNEL)
        .setSmallIcon(R.drawable.ic_agent)
        .setContentTitle("Full Self Browsing")
        .setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text))
        .setColor(KILL_RED)            // 0xFFDC2626.toInt()
        .setColorized(true)
        .setContentIntent(openControls())
        .setDeleteIntent(repost)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .addAction(Notification.Action.Builder(Icon.createWithResource(service, R.drawable.ic_agent), "Kill", kill).build())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return builder.build()
}

internal fun stateLabel(bound: Boolean, reconnecting: Boolean, paused: Boolean) = when {
    !bound -> "Waiting for pairing"; reconnecting -> "Reconnecting to terminal"; paused -> "Paused"; else -> "Bound"
}
internal fun statusText(state: String) = "$state. Kill stops the agent and turns FSB off."
```

### Service `onStartCommand`

```kotlin
override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
        KillSwitch.ACTION -> stopAgent()
        KillSwitch.REPOST -> if (active === this) refreshNotification() else stopSelf()
        // 600's AppAccess.ACTION_GRANT / ACTION_DENY branches stay as they land
    }
    return START_STICKY
}
```

### Server stamp

```ts
// vendor/fsb/mcp/src/phone/adapt.ts -- port of FSB canonicalLabelFromClientInfo (mcp-tool-dispatcher.js:529)
export function phoneClientLabel(clientInfo: unknown): string | null {
  if (clientInfo === null || typeof clientInfo !== 'object') return null;
  const name = (clientInfo as { name?: unknown }).name;
  if (typeof name !== 'string') return null;
  const lower = name.toLowerCase();
  if (lower.includes('claude')) return 'Claude';
  if (lower.includes('codex')) return 'Codex';
  if (lower.includes('opencode')) return 'OpenCode';
  if (lower.includes('cursor')) return 'Cursor';
  if (lower.includes('antigravity')) return 'Antigravity';
  if (lower.includes('cline')) return 'Cline';
  return null;
}

/** The frame with any caller-supplied top-level client removed, and the hub's label added when there is one. */
export function stampPhoneClient<T extends Record<string, unknown>>(frame: T, client: string | null): T {
  const { client: _ignored, ...rest } = frame as Record<string, unknown>;
  return (client === null ? rest : { ...rest, client }) as T;
}
```

## State of the Art

| Old approach | Current approach | When changed | Impact |
|---|---|---|---|
| A single 1,568 px / 1,568-token rule for all Claude models | Two tiers; "Claude 4.7 and later" at 2,576 px / 4,784 tokens | Claude Opus 4.7 | The client default (Claude → opus-4-7) is high-resolution, so a 720x1600 screenshot costs 1,508 tokens, not 1,456 |
| Ongoing FGS notifications not dismissable | User-dismissable on Android 14+ (except when locked, etc.) | API 34 | Needs the delete-intent re-post |
| FGS notification shown at once | Deferred up to about 10 s on 12+ unless immediate or with actions | API 31 | `FOREGROUND_SERVICE_IMMEDIATE` behind an SDK guard |

**Prices, re-checked 2026-12-16 at https://platform.claude.com/docs/en/about-claude/pricing.md** [CITED]:

| Model | Price | Note |
|---|---|---|
| Opus 5.5 | $4 / $20 | |
| Opus 5 | $5 / $25 | |
| Opus 4.8 | $5 / $25 | |
| Sonnet 5.5 | $2 / $10 | |
| Sonnet 5 | $2 / $10 | Now listed as standard, no longer introductory |
| Haiku 5.5 | $0.10 / $0.50 | **Flag:** $0.50 / $2.50 for prompts over 100k tokens. The supplement should carry the base rate and note the long-prompt rate |
| Fable 5.2 | $8 / $40 | |

- All supplement prices are unchanged from the 2026-11-03 table.
- The vendored rows still match: Opus 4.7 / 4.6 / 4.5 at $5 / $25, Opus 4.1 at $15 / $75, Sonnet 4.6 / 4.5 at $3 / $15, Haiku 4.5 at $1 / $5.
- Model ids from the Vision page's front matter: `claude-fable-5-2`, `claude-opus-5-5`, `claude-opus-5`, `claude-opus-4-8`, `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-haiku-5-5`.
- Use supplement source date "2026-12-16".

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `notify()` on the running FGS id keeps the foreground flags and colorization after a swipe | Q5 | The re-posted notice is plain and dismissable again. Fallback: re-call `startForeground` from REPOST. Log in DEVICE-GAP |
| A2 | One UI honours `setColorized(true)` for a `connectedDevice` FGS notification | Q5 | Not red on the S24 Ultra. Cosmetic; log in DEVICE-GAP |
| A3 | Android's JPEG encoder places SOF within the first 12 KiB | Q3, Pitfall 7 | The fallback full decode costs a few ms per screenshot; still correct |
| A4 | `SharedPreferences.apply()` per result is cheap enough | Pitfall 6 | Add a 1-second throttle |
| A5 | Pricing direction: To agent and screenshots are model input; From agent is model output | D-03 cost, Open Questions | FSB's recorder uses the opposite naming (tool `in` = request), so FSB-parity numbers would differ |
| A6 | Non-Claude models (Codex → `gpt-5.5`, Antigravity → `gemini-3.1-pro`) use the Standard image tier | UsageMeter tiers | Image token estimates for those clients are rough |
| A7 | The MCP client sends the phone's 720-wide JPEG to the model unchanged | Meter | Some clients may downscale; the estimate stays an upper bound for images |
| A8 | Notifications with action buttons are exempt from the 12+ display delay | Q5 | Irrelevant once IMMEDIATE is set |

## Open Questions

1. **Which side is "input" for cost?**
   - Known: D-03 says "input tokens × input rate + output tokens × output rate". FSB's heuristic table names `in` as the tool request and `out` as the tool response (`read_page: in 80, out 2000`) and prices `tokensIn` at the input rate (`mcp-pricing.js:272`).
   - Unclear: whether the owner wants FSB parity or model-perspective accuracy.
   - Recommendation: the model perspective. Results and screenshots are what the model reads, so they are input; the agent's request text is what it wrote, so it is output. That means `cost = (textIn + imageTokens) × input + textOut × output`, with `textIn` = To agent and `textOut` = From agent. FSB's convention would bill a snapshot at the output rate, five times the input rate on Opus. Confirm with the owner if in doubt.
2. **Footnote when a range spans several models.**
   - Recommendation (discretion): name the single model if there is one, for example "Priced at Claude Opus 4.7 list price as of 14 May 2026." Otherwise write "Priced at each agent's default model list price as of <oldest source date>."
   - Use the date format "d MMM yyyy", the asset's `pricing_source_date` for asset rows, and "2026-12-16" for supplement rows.
3. **Pause / Resume while unbound on the panel.** Recommendation: show them only while bound.
4. **The emoji key in the asset.** The vendored JSON contains a `client_default_model` key that ends in an emoji character. D-03 says to copy it unchanged, and the no-emoji rule covers authored text. Keep it byte-identical; the parity test reads it as bytes. Flag it to the owner only if the no-emoji rule is meant to cover vendored data.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| JDK 17 | Gradle build | Yes | OpenJDK 17.0.15 (`java -version`); JDK 20 also installed | — |
| Android SDK | Build | Yes | `ANDROID_HOME` set; platforms 34, 35, 36, 37.2 (compileSdk 37 minor 2) | — |
| `local.properties` | — | No (none in bilbao or the worktree) | — | `ANDROID_HOME` is set, which Gradle uses |
| Node | Server tests | Yes | v25.9.0 (target 24; the tests passed on 25) | — |
| `tsx` / `tsc` in `vendor/fsb/mcp/node_modules` | Server tests, type check | Yes | `node_modules/.bin/tsc` present | — |
| Phone | Device checks | Not to be used | — | DEVICE-GAP rows |

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | JUnit 4.13.2 (Android unit tests, `isReturnDefaultValues = true`, `org.json` 20240303, `fsb.repo.root` system property); `node:test` via `tsx` for the server |
| Config file | `android/app/build.gradle.kts` (`checkForbidden` runs before `testDebugUnitTest`) |
| Quick run command | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.record.UsageMeterTest' --tests 'com.fullselfbrowsing.phone.shell.ShellScreenTest'` |
| Full suite command | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` and `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` (from the repo root) |
| Server type check | `vendor/fsb/mcp/node_modules/.bin/tsc --noEmit -p vendor/fsb/mcp` |

### Phase Requirements to Test Map

| Req | Behavior | Test Type | Automated Command | File Exists? |
|-----|----------|-----------|-------------------|-------------|
| D-01 | Routing table, Back rule | unit | `./gradlew :app:testDebugUnitTest --tests '*ShellScreenTest'` | No, Wave 0 |
| D-01 | Splash untouched | source pin | `--tests '*BrandFoldParityTest'` | Yes |
| D-02 | Formatters, "100.0%", binding text, range labels | unit | `--tests '*UsageMeterTest'` | No, Wave 0 |
| D-02 | Version centred, no space | source pin | `--tests '*PhoneDesignTest'` | Yes (extend) |
| D-03 | chars/4, Vision rows, buckets, prune, ranges, cost, unknown at $0 | unit | `--tests '*UsageMeterTest'` | No, Wave 0 |
| D-03 | Count only when `send()` is true; ping, pong and paired excluded | unit | `--tests '*BridgeClientTest'` | Yes (extend) |
| D-03 | Asset byte parity with the vendored server copy | unit | `--tests '*UsageMeterTest'` | No, Wave 0 |
| D-03 | Hub stamps `client` | node | `node --import tsx --test vendor/fsb/mcp/test/phone-adapt.test.ts vendor/fsb/mcp/test/phone-slot.test.ts` | Yes (extend) |
| D-04 | Kill, colorized, immediate, re-post, text | source pin plus unit | `--tests '*IndicatorTest'` (or `*AgentNotifierTest`) | Yes (extend) |
| D-04 | Ask only once, only on 33+, only while the service is off | unit | `--tests '*ShellScreenTest'` (`NotificationAsk.due`) | No, Wave 0 |
| D-04 | Colorization and re-post on a device | manual | DEVICE-GAP entry | n/a |

### Sampling Rate

- **Per task commit:** the quick run command for the touched tests, plus `node --import tsx --test` on the touched server test.
- **Per wave merge:** the full suite command.
- **Phase gate:** the full suite is green before `/gsd:verify-work`.

### Wave 0 Gaps

- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/record/UsageMeterTest.kt`
- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`
- [ ] `android/app/src/main/assets/` (directory does not exist yet)

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Pairing unchanged |
| V3 Session Management | no | Binding read-only (`readExpiresAt`, `readSecret` presence only; never display or log the secret) |
| V4 Access Control | yes | The Kill Switch still calls `stopAgent()`; REPOST only re-posts and never changes state; the permission ask is gated on the service being off |
| V5 Input Validation | yes | Agent-controlled `client` read top-level only, capped at 64, mapped to a known model id or "unknown" before storage; JPEG parser bounds-checked; JSON via `org.json` |
| V6 Cryptography | no | — |
| V8 Data Protection | yes | The meter stores counts only, with no request or result text; `phone-usage` is not secret, and backup exclusion is optional |

| Pattern | STRIDE | Mitigation |
|---------|--------|-----------|
| Agent sets its own `client` to pick a cheaper price | Tampering | The hub strips any caller-supplied top-level `client`, and `payload.visualSession.client` is allowlisted upstream. Impact is limited to the on-phone estimate |
| Agent floods distinct labels to grow prefs | DoS | Keys are model ids from the table or "unknown"; there are never free-form keys |
| Malformed image string crashes the bridge | DoS | `runCatching` around the hooks; the parser returns null on any defect |
| Swipe-away hides the kill control | Repudiation / Elevation | Delete-intent re-post; Volume down ×3 still works |
| Permission dialog used to trip a stop | DoS | The ask runs only while the service is off |
| Secret leakage via the meter | Information disclosure | The image and the text are measured by length only; nothing is persisted but integers |

## Sources

### Primary (HIGH confidence)

- Codebase at `2f74a70`: `ConsentActivity.kt`, `ControlPanel.kt`, `ProductUi.kt`, `FsbTokens.kt`, `HandsetState.kt`, `BridgeClient.kt`, `Envelope.kt`, `TokenStore.kt`, `AgentNotifier.kt`, `KillSwitch.kt`, `PhoneAccessibilityService.kt`, `ScreenshotGrab.kt`, `ScreenshotPolicy.kt`, `VisualSession.kt`, `AndroidManifest.xml`, `build.gradle.kts`, `check-forbidden.mjs`, the tests named above.
- The vendored server: `src/bridge.ts` (`_preparePhoneSend`, `AgentPlace`), `src/phone/adapt.ts`, `src/agent-scope.ts`, `src/runtime.ts`, `src/phone/device-session.ts`, `data/mcp-pricing-data.json`.
- Upstream FSB at `83b9b3bae` via `git show`: `extension/utils/mcp-pricing-data.json`, `mcp-pricing.js`, `mcp-metrics-recorder.js`, `extension/ws/mcp-tool-dispatcher.js`, `extension/ui/control_panel.html`, `options.css`, `options.js`, `extension/utils/analytics.js`, `extension/shared/fsb-ui-core.css`.
- 600 worktree at `ced0bce`: committed diff and PLAN.md (read-only).
- https://platform.claude.com/docs/en/build-with-claude/vision-coordinates.md: the resize rule and the reference code.
- https://platform.claude.com/docs/en/build-with-claude/vision.md: tiers and the example table.
- https://platform.claude.com/docs/en/about-claude/pricing.md: prices re-checked 2026-12-16.
- square/okhttp `WebSocket.kt` KDoc: the meaning of `send` returning true or false.
- developer.android.com: `Notification.Builder#setColorized`, `#setDeleteIntent`, `#setForegroundServiceBehavior`; Android 14 dismissable FGS notifications; the notification runtime permission.

### Secondary (MEDIUM confidence)

- AOSP behaviour of applying FGS flags to a `notify()` on the FGS id (search results).
- The FGS notification display delay on Android 12+ and its exemptions (secondary write-ups).

### Tertiary (LOW confidence)

- One UI rendering of colorized FGS notifications (no source found; device check).

## Metadata

**Confidence breakdown:**
- Code anchors and routing: HIGH. Read at `2f74a70`, and 600's committed diff was checked.
- Meter math: HIGH. The reference was quoted and ported, and every row was checked with a Python port.
- Client stamp: HIGH for "not stamped today" and the insertion point; MEDIUM for the absence of test fallout (two register sites checked).
- Notification: MEDIUM. The API facts are cited; One UI behaviour and the re-post flags are device checks.
- Pitfalls: HIGH for the no-go permission trap (code read in both worktrees).

**Research date:** 2026-12-16
**Valid until:** 600 lands. Re-anchor line numbers after the rebase; the prices hold about 30 days.

## Recommended task split

Three tasks, each for one fresh executor, run in this order. Task 2 depends on Task 1's meter API. Task 3 is independent of both, except for the shared `onStartCommand` and `ConsentActivity` edits, so run it last.

### Task 1: Meter, pricing asset and hub client stamp

**Files:**
- `record/UsageMeter.kt` and `record/UsageStore.kt` (new);
- `android/app/src/main/assets/mcp-pricing-data.json` (copied byte-for-byte from `git -C <fsb> show 83b9b3bae:extension/utils/mcp-pricing-data.json`; it must equal `vendor/fsb/mcp/data/mcp-pricing-data.json`, sha256 `082ec7a9...cb12`);
- `vendor/fsb/UPSTREAM.md` (a provenance line);
- `bridge/BridgeClient.kt` (`onInbound` and `onResultSent` hooks; both `send()` Booleans honoured; `mcp:ping` excluded; top-level `client` read);
- `PhoneAccessibilityService.kt` (`UsageMeter.install(this)` and the hook wiring inside the `bridge` lazy block);
- `vendor/fsb/mcp/src/phone/adapt.ts` (`phoneClientLabel`, `stampPhoneClient`);
- `vendor/fsb/mcp/src/bridge.ts` (`AgentPlace.client`, stamp in `_preparePhoneSend`).

**`UsageMeter` contents:**
- tiers, `resized`, `count`, `tierFor`, `jpegBounds`;
- `Pricing.parse` plus the supplement (source date 2026-12-16);
- client to model via `client_default_model`, with `priceAs` honoured when set;
- buckets keyed `d/<yyyy-MM-dd>/<model>`;
- prune days before today − 29;
- `totals(range)`;
- the formatters (`%,d`, `$%.4f`, `%.1f%%` / "100.0%"), `bindingValue` and `bindingCaption`;
- a `version: StateFlow<Long>`;
- a bounded `pending` id-to-model map.

**Tests:**
- `UsageMeterTest`: all Vision rows, with 2000x1500 Standard asserted at 1270x952 and a comment noting the docs table's 1269x952; the A4 row; the chars/4 rounding; buckets, prune and ranges; unknown at $0; asset byte parity.
- `BridgeClientTest`: send false means no count; ping, pong and paired are not metered.
- `phone-adapt.test.ts` and `phone-slot.test.ts`: the stamp.
- `tsc --noEmit`.

**Done when:** the full Android suite and the server suite are green.

### Task 2: Shell routing, Overview and version

**Files:**
- `shell/ShellScreen.kt` (new: `ShellScreen`, `shellScreen`, `backReturns`, `NotificationAsk.due`, a pure helper Task 3 uses);
- `shell/ConsentActivity.kt`:
  - `Shell()` becomes `when (shellScreen(...))`;
  - delete the Bound page;
  - the pairing row becomes "Accessibility settings" | "Control panel";
  - the new Back rule;
  - keep every BrandFoldParityTest pin and 600's `rulesRequest` effect.
- `shell/ControlPanel.kt`:
  - Overview reads HandsetState itself; the header is Bound / Paused / Reconnecting / Not paired;
  - the analytics card (`cssAngleBrush(135f)`, flat in dark, 18 dp, white ink);
  - tiles, breakdown and range chips (default 30 days), and the footnote;
  - the reconnecting text, Pause/Resume, and pair-failed with "Scan a fresh code" folded in;
  - "Pair a new terminal" or "Scan pairing QR";
  - a "Saved logins and cards" row that opens `VaultActivity` settings mode;
  - `KillSwitchButton` with its caption, visible via `LifecycleEventEffect(ON_RESUME)`;
  - remove "Agent controls", "Phone vault", the app-access tile and the Vol tile;
  - version `"▽" + versionName`, centred, mono, `0.4.em`.
- `shell/ProductUi.kt`: `cssAngleBrush`, and the Header dot for Reconnecting.
- `README.md:293`: Kill copy.

**Tests:** `ShellScreenTest` (16 rows plus Back); a `PhoneDesignTest` version pin; `BrandFoldParityTest` and `RecordingPlayerTest` stay green.

**Done when:** `./gradlew :app:testDebugUnitTest :app:assembleDebug` is green.

### Task 3: Kill notification and the one-time permission ask

**Files:**
- `indicator/AgentNotifier.kt`:
  - action "Kill";
  - `setColor(0xFFDC2626.toInt())`, `setColorized(true)`;
  - `FOREGROUND_SERVICE_IMMEDIATE` behind `SDK_INT >= S`;
  - BigText "<state>. Kill stops the agent and turns FSB off.";
  - `setDeleteIntent` with request code 6 and `KillSwitch.REPOST`;
  - pure `stateLabel` and `statusText`;
  - keep the channel id and importance.
- `indicator/KillSwitch.kt`: `REPOST`.
- `PhoneAccessibilityService.onStartCommand`: the REPOST branch next to 600's branches.
- `shell/ConsentActivity.kt`:
  - an activity-level `registerForActivityResult(RequestPermission())`;
  - an activity field `splashPlays`, set from `val splash`;
  - a Pairing-screen `LaunchedEffect` that waits `BrandFold.TOTAL_MS` when the splash plays, then asks once if `NotificationAsk.due(SDK_INT, granted, asked, PhoneAccessibilityService.active != null)`;
  - the flag stored in the `handset` prefs.
- `android/DEVICE-GAP.md`: rows for colorization on One UI and re-post after a swipe on Android 14+.

**Tests:** `IndicatorTest` source pins and pure-text tests, or `AgentNotifierTest` if IndicatorTest has uncommitted work elsewhere; `NotificationAsk.due` cases (SDK 32, granted, asked, service on).

**Done when:** the full Android suite is green and the forbidden scan is clean.
