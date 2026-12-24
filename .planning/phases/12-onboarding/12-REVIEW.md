---
phase: 12-onboarding
reviewed: 2026-12-22T20:41:00Z
depth: deep
diff_base: 85d2997
files_reviewed: 56
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCamera.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPalette.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OneScreen.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCameraTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFramesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingTypeTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScanner.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsActions.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpScreen.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/Dates.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt
  - android/app/src/main/AndroidManifest.xml
  - android/app/src/main/res/values/strings.xml
  - android/app/src/main/res/values-de/strings.xml
  - android/app/src/main/res/values-ar/strings.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/HandsetStateTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PairCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LanguagesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ScreenCaptureTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/ScreenOrientationTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSafetyTest.kt
findings:
  critical: 3
  warning: 11
  info: 11
  total: 25
status: issues_found
---

# Phase 12: Code Review Report

**Reviewed:** 2026-12-22T20:41:00Z
**Depth:** deep
**Files Reviewed:** 56
**Status:** issues_found

## Summary

The review ran in two halves, side by side, over the diff from `85d2997` to `4630652`. The stage half covers the
stage, the flight engine, motion, drawing and words; its IDs start at 01. The pairing half covers pairing, routing,
security and lifecycle; its IDs start at 51. Neither reviewer built or ran anything. The 24 icon drawables and 11 of
the 14 string files were left to their tests (`OnboardingParityTest`, `LanguagesTest`); English, German and Arabic
were read.

In all: 3 critical, 11 warnings and 11 info items.
- **CR-01 (K-1):** small phones draw each step at the wrong scale.
- **CR-02:** the scroll fallback crushes four steps instead of scrolling.
- **CR-51 (K-2):** "Don't pair" does not withdraw a pairing in flight.

### Stage, flight engine, motion, drawing and words

Reviewed the onboarding's stage (`OnboardingScreen.kt`), its flight engine (`OnboardingCamera.kt`), motion
(`OnboardingMotion.kt`), the shared parts and the Welcome, Access and Done steps, the flow, palette and words, and
`OneScreen.fitSize` as the onboarding uses it. Also reviewed the nine test files that sit next to them. The reference
was `design/fsb/onboarding/html/Main.html` (CSS lines 13-234, script from 458), the five Small pages and
`12-UI-SPEC.md`. Pairing, routing, security and lifecycle files were left to the other half (below).

The flight engine itself is a faithful port, and so are most of the drawing details. Every constant and formula in
`Depth`/`ObCamera` matches `camera()`. The glow's transform order, the bloom, the wordmark geometry, the rail's RTL
placement, the swipe slop, the key handling, the frame timebase, and the calm and API 30 branches all check out.

The defects are in what surrounds the engine:

- **K-1 is real, and the proposed reading does not fix it.** With the design's own font, the brief's reading
  (natural height at the design width) misses Access and Allow by one wrapped line each. A different rule reproduces
  all five Small pages: measure the column at the phone's own width, then cap the scale at the width ratio (CR-01).
- **The scroll fallback crushes four steps.** UI-SPEC step 4 promises a scroll when nothing fits. Instead, Welcome,
  Access, Pair and Allow are squeezed to the window height, and their lower content is measured at zero height
  (CR-02).
- **Smaller defects:** Explore FSB's hold outlives Done. The large wordmark recomposes every frame while it lights
  up. The glow and the bloom build a new shader every frame. A scrolled plane loses its offset at each flight. The
  fit test cannot fail, and two wiring pins hold the bugs in place.

### Pairing, routing, security and lifecycle

This is one half of the Phase 12 review: pairing, routing, security and lifecycle. The stage, motion and drawing files
(OnboardingScreen, OnboardingMotion, ObCamera, OnboardingParts, the palette and the step drawing) belong to the other
reviewer. They were read here only for what the reviewed code calls: the `leaving` hooks and `stepActions` in
`OnboardingPages`, `fsbOn()`, and the Done step's binding readout. Callees outside the list were traced at deep depth:
`OnboardingFlow.kt`, `BridgeClient.kt`, `KillSwitch.kt`, `AgentNotifier.kt`, `RecentsPreview.kt`, the server's
`vendor/fsb/mcp/src/bridge.ts` (`_acceptDevicePair`, `_forgetUnheldBinding`, `_handlePhoneMessage`), and the design's
`design/fsb/onboarding/html/Main.html`. Activity-result dispatch was checked against the androidx.activity 1.13.0
bytecode on this machine. Nothing was built or run.

Checks that passed:
- The token stays out of Intents, Bundles, saved state and the system log. `ParsedQr` lives only in the
  `OnboardingModel` ViewModel. `rememberSaveable` holds only the step and the skip flag. The scanner logs error class
  names only. `fsb-pending-pair` is excluded from backup and from device transfer.
- Codes are checked when read: expired codes, disallowed dials and a Wi-Fi code with no fingerprint are refused at
  `PairingPayload.parse`. A token this process has already used is refused at `beginPair` and shows Expired.
- R-1 holds. `pairFailed` is set only when the session purpose is LAN (PhoneAccessibilityService.kt:296-302). Busy
  expires at expiry plus 5 s. A stale socket is shut out by the bridge's generation check.
- A configuration change keeps the model, the flow and `sent`. After process death, a saved Allow comes back as Pair
  with nothing read.
- An Unpair from Settings lands on Overview through `unpairs`, and `onboarded` stays set.
- The German and Arabic files match English in format arguments (`%1$s`, `%2$d`, `%3$d`) and in the star marks
  (`*autonomous*`, `*App info*`).

The main defect is K-2, which is confirmed and rated BLOCKER (CR-51). "Don't pair" and every other way off a pairing
in flight drop only the screen's memory of it. A `device:paired` that arrives afterwards is stored and goes live as a
60-day binding while the onboarding shows Pair. The other findings are lifecycle and guard problems:
- Allow with FSB switched off.
- Back from a paired Done bounces back to Done.
- A double tap on the camera question.
- The camera guard flag has no time limit.
- A camera that never opens never reaches Fail.
- The agent notification recreates the activity, which discards the onboarding and clears `showing`.

## K-2 assessment: "Don't pair" while Busy

**Classification: BLOCKER (CR-51).** The trace:

1. "Don't pair" shows for both Idle and Busy, and its tap is `host.back()` (OnboardingAllow.kt:253-258), as in the
   design (Main.html:350 and 655, `deciding` is idle or busy).
2. `back()` from Allow is a move to Pair, which resets `pair` to Idle (OnboardingFlow.kt:79-82). The one leaving hook
   calls `model.forget()` (OnboardingScreen.kt:341-342). `forget()` clears `scanned`, `frozen`, `sent` and
   `pairFailed` (OnboardingModel.kt:106-111), and that is all. Nothing reaches the service, the bridge or the
   `fsb-pending-pair` file.
3. The pairing socket that `beginPair` opened is still the bridge's current `socket`, and its generation is unchanged
   (BridgeClient.kt:389-393, 434-463).
4. A `device:paired` that arrives later passes `webSocket === socket` (BridgeClient.kt:449) and
   `withSession(generation)` (BridgeClient.kt:486). It then runs `store.write(secret, ...)`, `onPaired()` and
   `openAuth()` (BridgeClient.kt:487-490).
5. `onPaired` runs `HandsetState.paired` (PhoneAccessibilityService.kt:321-329). That sets `onboarded`, sets `bound`,
   and bumps `bindingVersion` (HandsetState.kt:57-68).
6. The onboarding ignores it. AllowStep's binding effect returns unless `pair == Busy` (OnboardingAllow.kt:217), and
   `model.paired()` is false anyway because `sent` is -1 (OnboardingModel.kt:103). Pair still shows "Scan code".
7. The shell keeps the onboarding because `opened` wins (ShellScreen.kt:19). The agent's calls are refused only while
   `ConsentActivity.showing`. Once FSB leaves the front, the computer the person declined has a live 60-day binding.
8. If the person scans the same QR again, it now reads "This code expired" (`PairingPayload.consume`).

The server never asks a human. `_acceptDevicePair` spends any valid token, stores the binding, attaches the socket and
sends `device:paired` straight away (bridge.ts:2467-2516).

The windows are real but short:
- **Cable:** usually milliseconds.
- **Wi-Fi:** seconds. No timeouts are set (BridgeClient.kt:785-787), so OkHttp's default 10 s connect and 10 s read
  timeouts apply, and the computer's firewall prompt can add more.
- **PendingPair path:** until the service connects. If FSB is off (WR-51), that is until FSB is turned on, within the
  code's 60 s life.

The design itself cancels here. In the prototype, `pairNow`'s timer returns once `pair` is no longer busy
(Main.html:630), and `go()` from Allow to Pair sets `pair: 'idle'` (Main.html:603). So the port departs from the
source of truth, not only from the label.

**What the existing code supports without new protocol.** Both options do. Neither needs a new frame.

- **(a) Treat it as paired and move to Done.** This is UI only. `bound` and `bindingVersion` are already published.
  It needs `sent` kept through Don't pair (a separate field that `forget()` leaves alone) and a watcher that is not
  gated on Busy. The service and the bridge stay as they are. The catch is that it contradicts the button: the person
  said no and ends up paired.
- **(b) Drop the late binding.** The bridge already has the fence. `unbind()` bumps the generation and nulls `socket`,
  so a late `device:paired` fails `webSocket === socket` and `withSession` and writes nothing. This is the A-IN-01
  guarantee that Unpair relies on. For a pairing socket, `authedSocket()` is null, so `unbind()` sends no frame. The
  service already deletes `PendingPair.FILE` in `unpair()`. `reconnectNow()` redials a binding that existed before
  this pairing, which `connect()` had ended.

  What is missing is a scoped entry point, about 15 lines:
  - `unpair()` cannot be used: it revokes a binding from before.
  - `unbind()` on its own cannot be used either. If the pairing has already finished, the current socket is the new
    auth socket, and `unbind()` would send `owner_unpaired` without revoking the stored secret.

  Server side, a binding nobody holds is removed by `_forgetUnheldBinding` when the phone was gone before
  `device:paired` was written. Otherwise it stays listed until it expires. The phone can also end it with the existing
  `device:unpaired` frame, which `_handlePhoneMessage` accepts from the socket the slot holds (bridge.ts:2700-2705).
  After `_attachDevice` (bridge.ts:2503), that socket is the pairing socket.

**Recommendation: (b)**, because it keeps the design's screen and makes the button true. If the binding has already
landed when the tap comes (`bindingVersion > sent`), run the existing `unpair()`. That sends `owner_unpaired` and
revokes the secret, which is still honest to "Don't pair". Add (a)'s detector for the exits where the person did not
decline, so the onboarding never shows Pair or Expired over a live binding. Those exits are Busy turning Expired, and
the rail away from Allow followed by Skip. CR-51 has the code.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Steps on a phone narrower than 384 dp are drawn at the wrong scale (K-1), and the reading in the brief breaks on Access and Allow

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:962-966` (`PlanePolicy`), through `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OneScreen.kt:34-49` (`fitSize`, which stays as it is)

**Issue:** `PlanePolicy` sizes each column with `fitSize(space, width, smallest)`. That function has no width term:
it returns 1 whenever the column fits at the phone's width. When the column does not fit, it searches upward for the
largest scale at which the column still fits once laid out wider. The design's Small pages do neither.

**Method.** I measured each step at 360 x 640: space 498 (456 on Done), column width 288 on Welcome and Done and 300
on the other three, design widths 312 and 324 (paddings from Main.html lines 25-26 and 127).

- Widths came from the design's own font, `design/fsb/onboarding/html/assets/Roboto.ttf`, instanced at each weight
  with its kerning.
- Heights were summed through the CSS on Main.html lines 13-141, with greedy line breaking. `balance` and `pretty`
  never add a line.
- No browser was run.

| Step | Picture | Rule below (height at the phone's width) | Brief's reading (height at 312/324) | `fitSize` today | Emulator (K-1) |
|------|---------|------------------------------------------|--------------------------------------|-----------------|----------------|
| Welcome | .923 | .923 (width cap; 522 high at 288) | .923 (460 at 312) | .954 | .96 |
| Access | .731 | .736 (677 at 300) | .751 (663 at 324) | .767 | .77 |
| Pair | .726 | .729 (683 at 300) | .729 (683 at 324) | .746 | .74 |
| Allow | .741 | .742 (671 at 300) | .782 (637 at 324) | .782 | .78 |
| Done, paired | .843 | .846 (539) | .846 | .846 | not drawn |
| Done, skipped | no picture | .923 (422.5 at 288) | .923 | 1.000 | 1.0 |

The model also reproduces the emulator's K-1 numbers through `fitSize`, so the same measurements hold on both sides.

**Where the brief's reading breaks:**

- **Access.** At 324, the Notifications caption "A Kill button while your agent works" (197.8 px at 12.5 px) fits
  in the 208.2 px its `.tog` row leaves. The column is therefore 663 high, and the reading gives .751. The picture's
  min-height of 681.3 (498 / .731) needs that caption on two lines. That happens only at the phone's own 300, where
  the row leaves 184.2 px and the column is 677 high.
- **Allow.** "Pair with this computer?" (308.1 px at 30 px, weight 800, -.03em) fits on one line at 324. The column
  is 637 high, and the reading gives .782, which is also today's wrong answer. The picture's 672.1 needs the heading
  on two lines, as it is at 300 (671).

**The rule that reproduces all five pictures.** It matches within 1 to 4 px of height: Access 677 against 681.3,
Pair 683 against 686, Done 539 against 540.9, Allow 671 against 672.1. Welcome is bound by width.

`s = min(1, Wc / Wd, Hc / column.minIntrinsicHeight(Wc))`

- The column is measured at the phone's own column width, unscaled.
- The scale is never larger than the phone's share of the design width.
- The column is then laid out at `Wc / s`, with min height `Hc / s`, and drawn from the top-left as today.

This is `fitSize`'s first estimate (`space / tallest`) without its upward search, plus the width cap.

Two of the K-1 rows need explaining:

- **Pair separates the rule from `fitSize`, though not from the brief's reading.** From about 401 px, the note "Both devices should be on
  the same network or connected with USB." (380.4 px) fits on one line. The page is 18 px shorter there, so the
  search climbs to .746.
- **The skipped Done's .843 is not its picture.** The K-1 table's .843 belongs to the paired Done:
  `SmallDone.html` reads "FSB is ready. Here's your setup." The skipped Done is 422.5 high at 288 and fits, so the
  rule draws it at the width's share, .923. No picture shows a step that fits unscaled at 288 or 300, so the pictures
  do not settle whether the cap also applies to a step that already fits. Applying it always lays every step out at
  the design's own width on a narrower phone, as the Welcome picture does.

The spec contradicts itself in the same way: `12-UI-SPEC.md` line 309 prescribes `fitSize`, while its check table
(lines 316-326) holds the pictures' values, which `fitSize` cannot produce.

**Fix:** Add a new function next to `PlanePolicy`. `OneScreen.fitSize` and the Overview stay unchanged.

```kotlin
/** The frame the design draws on (`.ob{width:384px}`, Main.html line 13). */
private val DESIGN_WIDTH = 384.dp

/**
 * The size to draw a step's column at, as the design's Small pages draw it (D-10): its height at the phone's own column
 * [width], unscaled, as a share of [space], and never a larger share than [width] is of [designWidth]. Below [smallest],
 * the Overview's fit, which is null when only a scroll helps.
 */
internal fun planeScale(space: Int, width: Int, designWidth: Int, smallest: Float, least: (width: Int) -> Int): Float? {
    val byWidth = minOf(1f, width.toFloat() / designWidth)
    val size = minOf(byWidth, space.toFloat() / least(width).coerceAtLeast(1))
    return if (size >= smallest) size else fitSize(space, width, smallest, least)
}

// PlanePolicy.measure
val design = (DESIGN_WIDTH - pads.start - pads.end).roundToPx()   // 312 on Welcome and Done, 324 between
val size = column?.let { body -> planeScale(space, width, design, smallest) { body.minIntrinsicHeight(it) } }
val body = column?.measure(
    if (size == null) /* CR-02 */ ...
    // roundToInt: 288 / (288f / 312) can come out at 311.99, and toInt() lays Welcome out a pixel narrower than the design.
    else Constraints.fixed((width / size).roundToInt(), (space / size).roundToInt()),
)
```

Then make three follow-up changes:

- Change `12-UI-SPEC.md` step 2 to the formula above.
- Change the `OnboardingWiringTest.kt:51` pin to `planeScale(space, width, design, smallest)`.
- Replace `OneScreenTest.kt:69-79` with a test whose heights depend on the width. The heights at 288 and 300 are the
  pictures' own (Hc / s). The drops at wider widths are where the measured wraps change.

```kotlin
@Test
fun onboardingStepsScaleAsTheSmallPagesDraw() {
    // 360 x 640 at density 1: space 498 (456 on Done), width 288 on Welcome and Done and 300 between, against 312 and 324.
    assertEquals(.923f, planeScale(498, 288, 312, .6f) { if (it >= 312) 460 else 522 }!!, .002f)
    assertEquals(.731f, planeScale(498, 300, 324, .6f) { when { it >= 400 -> 639; it >= 314 -> 663; else -> 681 } }!!, .002f)
    assertEquals(.726f, planeScale(498, 300, 324, .6f) { if (it >= 402) 668 else 686 }!!, .002f)
    assertEquals(.741f, planeScale(498, 300, 324, .6f) { if (it >= 309) 638 else 672 }!!, .002f)
    assertEquals(.843f, planeScale(456, 288, 312, .6f) { 541 }!!, .002f)
    // Skipped, Done fits at 288 and is still drawn at the width's share.
    assertEquals(.923f, planeScale(456, 288, 312, .6f) { 423 }!!, .002f)
    // The design's own 384 x 832, and a wider phone: full size.
    assertEquals(1f, planeScale(690, 324, 324, .6f) { 663 }!!, 0f)
    assertEquals(1f, planeScale(690, 351, 324, .6f) { 640 }!!, 0f)
    // Too tall even at the smallest: null, and the plane scrolls.
    assertNull(planeScale(300, 300, 324, .6f) { 1000 })
}
```

This test fails on today's code. `fitSize` gives .954, .751, .746, .781 and 1.0 for the first four cases and the
skipped Done. The paired Done (.843) passes either way. After the fix, check the five steps on a 360 x 640 emulator
against `design/fsb/onboarding/screens/dark/07 Small phone 360 x 640/`.

### CR-02: When nothing fits, Welcome, Access, Pair and Allow are crushed instead of scrolling

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:963-967`

The weighted bodies are at `OnboardingSteps.kt:154-156` and `195-197`, `OnboardingPair.kt:203-205`, and
`OnboardingAllow.kt:260-262`.

**Issue:** When the fit returns null, `PlanePolicy` measures the column with
`Constraints(minWidth = width, maxWidth = width, minHeight = space)`. Its max height is unbounded, so the plane can
scroll. But Welcome, Access, Pair and Allow put their `.body` in `Column(Modifier.weight(1f))`.

A Compose `Column` with an unbounded max height divides space among weighted children using its *min* height less
its fixed children (`RowColumnMeasurePolicy`: `targetSpace = mainAxisMin` when `mainAxisMax` is `Infinity`). The same
rule makes a weight inside `verticalScroll` collapse to nothing. As a result:

1. The body is forced to `space - nav - skip`.
2. The body's children are measured against what remains, so everything past that point is measured 0 high and draws
   nothing (`BasicText` clips at its bounds).
3. The column ends up exactly `space` tall. The plane never grows past the view, `scrolls[i].maxValue` stays 0, and
   nothing scrolls.

This happens whenever even .5 to .6 does not fit. The activity is resizeable, so split screen, Samsung's pop-up view
and freeform windows all reach it. The consequences:

- On Allow, the three facts the person is agreeing to disappear while Allow pairing stays on screen.
- On Pair, the finder and its camera preview are squeezed toward nothing.
- UI-SPEC step 4 (line 314) promises "the plane scrolls at full size", and that does not happen.

Done is unaffected because its body is not weighted.

**Fix:** In the fallback, give the column the height its content needs, so the weighted body gets its own height.

```kotlin
val body = column?.measure(
    if (size == null) {
        // A Column's weights share its least height when its most is unbounded: give it the height its content needs.
        Constraints(minWidth = width, maxWidth = width, minHeight = maxOf(space, column.minIntrinsicHeight(width)))
    } else Constraints.fixed((width / size).roundToInt(), (space / size).roundToInt()),
)
```

Check it in a small window, such as split screen at about 360 x 300 dp: Access and Allow should scroll to their last
card, and Pair should show its whole finder.

### CR-51: "Don't pair" and every other exit from a pairing in flight leave it running; a late binding goes live while the onboarding shows Pair

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:253-258`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt:105-111`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:341-342`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:187-189` and `:216-224`, `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:448-449` and `:481-491`, `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:622-624`

**Issue:** The full trace is in the K-2 assessment above. In short, the explicit refusal control does not refuse.
Every route from Allow back to Pair while Busy runs only `model.forget()`: "Don't pair", system Back, a swipe,
Up/PageUp/Shift+Space, and the rail's Pair tick. The pairing socket stays current, so a late `device:paired` writes
the secret, runs `HandsetState.paired` and opens an authenticated session. A code waiting in `fsb-pending-pair` is
never deleted, so the next `onServiceConnected` pairs with it anyway (PhoneAccessibilityService.kt:622-624). Only
`unpair()` and `SettingsActions` delete that file.

The same gap shows on other exits:
- Busy turning Expired (OnboardingAllow.kt:203-204) does not settle the pairing. A Wi-Fi socket still connecting can
  then land a binding under "This code expired".
- Leaving Allow by the rail to Access or Welcome and then tapping Skip runs `stepActions.skip` with `bound` still
  false (OnboardingScreen.kt:348). That gives the skipped Done ("Set up later", not paired) while the effect at
  OnboardingAllow.kt:216-224, which still runs because every plane is composed, marks the pairing Done behind it.

Two tests pin the current behaviour:
- `OnboardingModelTest.forgetAndResetDropTheCode` (OnboardingModelTest.kt:154-155).
- The source pin at OnboardingWiringTest.kt:250-251.

**Fix:** Withdraw the pairing when the person declines it. Use the bridge's existing generation fence and no new
frame.

```kotlin
// BridgeClient: remember which generation a pairing opened, so only that socket can be withdrawn.
private var pairingGeneration = -1L   // in connect(): if (pairingPurpose != null) pairingGeneration = generation

/** Withdraws a pairing still in flight. A device:paired that lands later is not read (the A-IN-01 fence). */
@Synchronized
fun cancelPair(): Boolean {
    if (terminated || dropped || pairingGeneration != connectionGeneration) return false
    unbind()        // the generation moves on; authedSocket() is null for a pairing socket, so nothing is sent
    reconnectNow()  // a binding stored before this pairing dials again
    return true
}

// PhoneAccessibilityService
internal fun cancelPair(sentVersion: Long) {
    File(filesDir, PendingPair.FILE).delete()
    observationHandler.post {
        // Already landed: end it as Unpair does, with the existing owner_unpaired frame.
        if (!bridge.cancelPair() && HandsetState.bindingVersion.value > sentVersion) unpair()
    }
}

// OnboardingModel
fun withdraw(cancel: (sentVersion: Long) -> Unit) { if (sent >= 0L) cancel(sent); forget() }

// OnboardingPages' leaving hook (hooks run before `flow` changes, so host.flow.pair is still the old state)
{ from, to ->
    if (from == ObStep.Allow && to == ObStep.Pair) {
        if (host.flow.pair == PairState.Busy) model.withdraw { v ->
            PhoneAccessibilityService.active?.cancelPair(v) ?: File(context.filesDir, PendingPair.FILE).delete()
        } else model.forget()
    }
}
```

For the exits where the person did not decline, show the truth instead. Let the binding effect also accept
`PairState.Expired` (`sent` is still kept there). When a pairing completes on a skipped Done, clear `skipped` so Done
reads the binding, or cancel on Skip the same way. Update the two pinning tests so they assert that the withdraw
happens.

## Warnings

### WR-01: Explore FSB opens the panel 1.4 s later even after the person has left Done

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt:453`, `493-501`; `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingFlow.kt:74-84`

**Issue:** `ExploreHold` is keyed only on `flow.opened`. Every plane stays composed, and `move()` copies `opened` into
the next step. After Explore FSB, the 1.4 s delay keeps running even if the person leaves Done by any of these routes:

- System Back (the `BackHandler` at `OnboardingScreen.kt:451` is enabled on Done)
- a swipe down
- a rail tick
- Up, Page Up or Shift+Space

`actions.explore()` then opens the panel over Allow, or over Welcome when leaving from a skipped Done. A Done reached
again before then still says "FSB is running" with the wordmark lit, and its button does nothing: `open()` returns an
equal state, so `update` returns early. This is the same shape as WR-52 in the pairing half, a flag that `move()`
keeps. From a paired Done, the two combine: Allow flies back to Done after 900 ms, and the panel opens at 1.4 s.

**Fix:** Cancel the hold when Done stops being the step, and close Explore on every move.

```kotlin
// DoneStep: the key turns false the moment the step changes, which cancels the delay.
ExploreHold(flow.opened && flow.step == ObStep.Done, actions)

// Onboarding.move()
return copy(step = target, nudge = null, scan = nextScan, pair = nextPair, skipped = skipped, opened = false)
```

Add a flow test: `assertFalse(Onboarding(step = ObStep.Done).open().back().opened)`.

### WR-02: The onboarding's fit test cannot fail, and two wiring pins hold the bugs in place

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OneScreenTest.kt:69-79`; `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt:48`, `51`

**Issue:** `onboardingSmallPagesFitAsDrawn` passes each step a height that ignores the width and equals the picture's
min-height (Hc / s). `fitSize` therefore returns Hc / height = s by construction. The test would pass for any fit that
divides the space by a constant height, and it does pass while the stage draws .954, .767, .746, .782 and 1.0.

Its Welcome height is not Welcome's height. Welcome is 460 high at 312 and 522 at 288. The test's 539 is only
498 / .923, the column's fill.

`OnboardingWiringTest` then pins two pieces of source text:

- line 51: `fitSize(space, width, smallest)`, the call behind CR-01
- line 48: `if (live) Modifier.verticalScroll(scrolls[i]) else Modifier`, the toggle behind WR-05

Neither pin can catch a wrong scale or a lost scroll offset, and both must change with the fixes.

**Fix:** Replace the test with the width-dependent one in CR-01. Change the pins to
`planeScale(space, width, design, smallest)` and `verticalScroll(scrolls[i], enabled = live)`.

### WR-03: The large wordmark's light-up recomposes Done's mark every frame for 1.4 s

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt:638-649`, `675`

**Issue:** `lit.floatValue` is read in composition, as `ObMark`'s colour argument, and the light-up loop writes it on
every frame. As a result, `VastMark` recomposes on each frame of the 1.4 s light-up, and `ObMark` with it. Each frame
builds a new `TextStyle`, a new `ColorFilter.tint` for the B, and new draw lambdas.

The halo two lines above (line 671) already reads `lit` in draw, as the rest of the stage does with its animated
values (Pattern 1).

**Fix:** Draw the mark in one colour and tint it in draw, so the value is read only there:

```kotlin
Box(
    Modifier
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            drawRect(Color(CssMotion.mix(dim, bright, lit.floatValue)), blendMode = BlendMode.SrcIn)
        },
) { ObMark(224.dp, Color.White, described = false) }
```

### WR-04: The glow and the bloom build a new gradient shader every frame

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:553-583` (Glow), `596-605` (Bloom)

**Issue:**

- **Glow.** It runs `withFrameMillis` forever while not calm. On every frame its `drawBehind` builds a new
  `Brush.radialGradient`, which becomes a new native `RadialGradient` shader when applied. It also builds a new
  `GlowPose` and a copied colour.
- **Bloom.** It builds a new gradient on every frame of every flight.

This is steady allocation at 60 to 120 frames a second for as long as the onboarding is on screen. Neither gradient
changes from frame to frame: only its transform does.

**Fix:** Build each brush once per size in `drawWithCache`, and move it with the transform:

```kotlin
Spacer(
    Modifier.fillMaxSize().windowInsetsPadding(insets).drawWithCache {
        val width = size.width * 1.2f
        val height = size.height * 1.28f
        val left = -.1f * size.width
        val top = -.14f * size.height
        val middle = Offset(left + width / 2f, top + height / 2f)
        val focus = Offset(left + .5f * width, top + .14f * height)
        val rx = .62f * width
        val ry = .41f * height
        val fill = Brush.radialGradient(0f to soft, .7f to soft.copy(alpha = 0f), center = focus, radius = rx)
        onDrawBehind {
            val pose = ObMotion.glowDrift(drift.longValue, calm)
            val shift = styles.glowShift.value(styles.clock.longValue) * width
            withTransform({
                translate(shift + pose.dx(width), pose.dy(height))
                scale(pose.scale, pose.scale, middle)
            }) {
                clipRect(left, top, left + width, top + height) {
                    scale(1f, ry / rx, focus) { drawCircle(fill, rx, focus, alpha = pose.alpha) }
                }
            }
        }
    },
)
```

For the bloom, cache one gradient at its full radius (430 dp) centred at the origin. Draw it with
`translate(middle.x, middle.y)` and then `scale(.3f + .9f * v, .3f + .9f * v, Offset.Zero)`.

### WR-05: A plane's scroll offset is dropped and restored at the start of each flight

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:519`

**Issue:** `.then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier)` removes the scroll from the plane being
left at the moment the step changes, as its flight starts. Any plane that was scrolled is affected: Done in the
fallback today, and every step once CR-02 is fixed.

1. The plane jumps back to offset 0 mid-flight.
2. `onGloballyPositioned` gives every item on it a new rest centre (`OnboardingHost.rest`), so the flight is drawn
   from where the items were not.
3. Coming back, the scroll is attached again at the old `ScrollState` value, and the plane jumps the other way.

While a plane is not in focus, its `ScrollState.maxValue` also goes stale. `swipe()` reads that stale value for the
one layout pass after the plane becomes current.

**Fix:** Keep the scroll on every plane and let only the plane in focus use it:

```kotlin
.verticalScroll(scrolls[i], enabled = live)
```

The scroll's own semantics on a plane not in focus are still cleared by `inert()`, which comes before it in the chain.

### WR-51: Allow with FSB switched off saves a code nobody will send, shows Pairing, then "This code expired"

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:179-191`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingModel.kt:79-97`

**Issue:** `allow()` treats a missing service as one about to start, per the model's comment ("Access already turned
FSB on"). It writes `fsb-pending-pair` and returns Busy. But `on` can turn false after Access was passed:
- Kill on the agent notification runs `stopAgent`, then `KillSwitch.revoke { disableSelf() }`.
- The person switches FSB off.
- A protection stop in `onServiceConnected`.
- A Pair restored after process death. `OnboardingFlow.restored` keeps Pair whatever `on` is, and `needs(Pair)` does
  not look at `on`.

`host.flow.on` is kept current (OnboardingScreen.kt:337-340), but Allow never reads it. The person sees "Pairing",
then "This code expired" at expiry plus 5 s, with no route back to Access. Every fresh code goes the same way.

The old `authorizePair()` opened Accessibility settings in this case (85d2997 ConsentActivity.kt:347-351), and D-16
says Allow "runs what authorizePair() does now". The saved code is also a CR-51 vector: if FSB is turned on within its
life, it pairs even after "Don't pair".

**Fix:**
```kotlin
fun allow() {
    val running = PhoneAccessibilityService.active
    if (running == null && !fsbOn(context)) {
        // FSB went off after Access: nothing would send the code. Access asks for it again (D-14).
        host.update { it.copy(on = false).go(ObStep.Access) }
        return
    }
    // ... as now
}
```

### WR-52: Back from a paired Done (and the rail to Pair or Allow) flies back to Done by itself

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:226-233`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt:157-165`

**Issue:** The 900 ms advance is keyed on the state alone: `current && pair == Done`, and `current && scan == Found`.
`back()` from a paired Done moves to Allow, and `move()` keeps `pair = Done` (OnboardingFlow.kt:74-83, 96-98). So
`advancing` turns true and Allow calls `next()` 900 ms later.

The rail's Pair tick from Done keeps `scan = Found`, because `move()` resets the scan only when it is not Found or
when the move is Allow to Pair. Pair then advances to Allow, and Allow advances to Done, about 1.8 s in all.

Back is effectively trapped on Done unless it is pressed twice within 900 ms, which goes against D-19 ("Back moves to
the step before"). The design arms these timers once, at the read and at the pairing (Main.html:626, 630). A return
visit does not re-arm them.

**Fix:** Arm the advance on the transition instead of the state. For example, add a flag that `found()` and
`pairing(Done)` set and that every `move()` clears:

```kotlin
// Onboarding
val advance: Boolean = false
fun found() = copy(scan = ScanState.Found, pair = PairState.Idle, advance = true)
fun pairing(state: PairState) = copy(pair = state, advance = state == PairState.Done)
// in move(): copy(..., advance = false)

// AllowStep / PairStep
val advancing = current && pair == PairState.Done && flow.advance
```

### WR-53: A second tap before the camera prompt appears is answered at once as a cancellation; the guard flag clears and Pair shows Shut under the real prompt

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:253-263` and `:60-64`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingPair.kt:114-116` and `:195-201`

**Issue:** `requestCamera()` has no guard for a question already in flight, and the Pair buttons have no debounce.
Scan code, Allow camera, Scan again and Try again all call `askCamera`.

A second launch before the prompt's window appears goes through `ActivityCompat.requestPermissions`. With
`mHasCurrentPermissionsRequest` set, `Activity.requestPermissions` answers at once with empty arrays ("Can request
only one set of permissions at a time"). The androidx.activity 1.13.0 registry records the key once per `launch()` and
removes one per result, so that empty answer reaches the callback as `false` while the window still has focus. Then:
- `awaitingCameraPermission` clears (line 62) for the whole life of the real prompt.
- `cameraAnswered(false, forGood = !rationale)` is posted. On a first ask the rationale is false, so Pair switches to
  Shut ("Open settings", App info) under the prompt.

D-20's refusal then rests on `showing` alone, which holds only while the prompt is a translucent window over
ConsentActivity. The real answer does arrive later and corrects the state.

**Fix:** Ignore an ask while one is open, with a per-instance flag so a stale static cannot block it:

```kotlin
private var cameraAsking = false

internal fun requestCamera() {
    if (cameraAsking) return   // Android answers a second request at once as a cancellation
    cameraAsking = true
    permissionResultReceived = false
    awaitingCameraPermission = true
    try {
        cameraPermission.launch(Manifest.permission.CAMERA)
    } catch (_: RuntimeException) {
        cameraAsking = false
        // ... as now
    }
}
// first line of the cameraPermission callback: cameraAsking = false
```

### WR-54: The camera guard flag has no time limit; leaving FSB from App info or from a pending prompt refuses the agent until FSB has focus again

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:271-280`, `:314-318`, `:328-331`, `:368-375`; `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:286-288` and `:1587-1590`

**Issue:** Shut's "Open settings" sets `awaitingCameraPermission` and opens App info. The comment says the flag "clears
only by focus". If the person goes Home or switches apps from App info, or leaves while a prompt is pending, the flag
stays true until ConsentActivity's window gets focus again or the activity is destroyed. That can be hours.

All that time, `deviceUiVisible()` is true although no FSB screen shows:
- `privateSurfaceVisible` refuses the agent's calls with the own-screen words.
- `canObserveScreen()` is false, so triggers stop observing.
- `platformSink.surfaceProtected` refuses actions.

The sibling flag, `awaitingNotificationPermission`, has a 10-minute cap (`NotificationAsk.open` with `OPEN_MS`) for
exactly this failure. The camera flag kept the old rule (D-20), but it now lives on the app's long-lived main activity
instead of the short-lived PairScanActivity. The task asked for a guard that cannot get stuck either way; this one
gets stuck closed.

**Fix:** Store an open time and read the flag through a cap, as the notification ask does:

```kotlin
@Volatile private var cameraAskOpenedAt = 0L
internal val awaitingCameraPermission: Boolean
    get() = cameraAskOpenedAt > 0L && SystemClock.elapsedRealtime() - cameraAskOpenedAt < NotificationAsk.OPEN_MS
// set: cameraAskOpenedAt = SystemClock.elapsedRealtime(); every clear: cameraAskOpenedAt = 0L;
// carry the open time through onSaveInstanceState as NOTIFICATION_ASK does (lines 78 and 323).
```

### WR-55: A camera that binds but never opens (in use, disabled by policy, fatal error) never reaches Fail; Pair stays on "Looking for a code"

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScanner.kt:492-511` (and `:462-471`)

**Issue:** Only an exception from `bindToLifecycle` calls `failed()`. Frame failures need frames. CameraX reports
these errors through `camera.cameraInfo.cameraState`, after a bind that succeeded:
- `ERROR_CAMERA_IN_USE`
- `ERROR_MAX_CAMERAS_IN_USE`
- `ERROR_CAMERA_DISABLED` (device policy)
- `ERROR_CAMERA_FATAL_ERROR`
- `ERROR_STREAM_CONFIG`

No frame ever reaches `analyse`, so `frameFailed` never runs, and the finder stays Live. Live's button does nothing
(OnboardingPair.kt:197), so there is no Try again. P7, "A camera that did not start" (OnboardingPair.kt:151), cannot be
reached for these cases.

**Fix:** Observe the camera's state and fail on an error. Remove the observer in `onDispose`.

```kotlin
val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, group.build())
val watch = Observer<CameraState> { state ->
    if (state.error != null && !gone.get() && latched.compareAndSet(false, true)) failed()
}
camera.cameraInfo.cameraState.observe(owner, watch)
stopWatching = { camera.cameraInfo.cameraState.removeObserver(watch) }
```

A first-frame watchdog would also work, for example `failed()` if no frame is analysed within 5 s of the bind. Try
again then rebinds when Fail goes back to Live.

### WR-56: The agent notification recreates ConsentActivity: an open onboarding is discarded, and the old instance's onStop clears `showing` while the new one is in front

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt:121-123`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:292-312`

**Issue:** `openControls()` sends `FLAG_ACTIVITY_CLEAR_TOP` without `FLAG_ACTIVITY_SINGLE_TOP` to a standard-launch
activity. Android forces `NEW_TASK` for a sender that is not an activity. For the default launch mode without
SINGLE_TOP, CLEAR_TOP is documented to finish the existing ConsentActivity and create a new one. Two things follow:

1. **The onboarding is lost.** The new instance starts with no saved state. An onboarding opened from the panel is
   gone (`opened` is false, so the panel shows), and a first run restarts at Welcome. The old ViewModel is cleared, so
   a Busy pairing loses `sent`. This notification is posted whenever the service runs, which is from Access onward, so
   it is within reach on Pair and Allow.
2. **`showing` goes false.** When FSB is in front at the tap, the transition order is: new `onStart` sets
   `showing = true` (line 295), then old `onStop` sets `showing = false` (line 307). FSB's screen is in front with
   `showing` false. `deviceUiVisible()` and `ownScreen()` lose D-20's refusal until the next `onStart`.

`RequestNotifier.openRules` and the service's `openRules` already use `NEW_TASK | CLEAR_TOP | SINGLE_TOP`.
AppAccessStopsTest.kt:25-28 pins the unconditional clear. The intent predates this phase, but the onboarding and its
pairing now live in this activity.

**Fix:**
```kotlin
private fun openControls(): PendingIntent = PendingIntent.getActivity(service, 2,
    Intent(service, ConsentActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
```

Also count started instances, so one instance's `onStop` cannot hide another:

```kotlin
private val started = java.util.concurrent.atomic.AtomicInteger()
internal val showing: Boolean get() = started.get() > 0
// onStart: started.incrementAndGet(); onStop: started.decrementAndGet()
```

## Info

### IN-01: The fit measures H2 and Done headings taller than they are laid out

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt:196-201`

**Issue:** During intrinsic measurement, Compose gives a `layout {}` modifier a placeable whose alignment lines are
`Unspecified`. `CssLines.box` therefore returns null, and `minIntrinsicHeight` reports Compose's padded height rather
than the CSS line box. The fit measures each H2 about 1.2 dp taller (30 sp on a 34 sp line) and Done's heading about
2.5 dp taller (38 on 42) than they are laid out. Every scale comes out a few thousandths small, including under
CR-01's rule.

**Fix:** Make `cssLineBox` a `LayoutModifierNode` that overrides `minIntrinsicHeight` and `maxIntrinsicHeight`. It
should subtract the overhang that `measure` removes: the style's font height (from `Paint.fontMetrics` at its size)
less the line height, when positive.

### IN-02: `cssShadow` duplicates `obShadow`

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt:785-796`; `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt:294-305`

**Issue:** The private `cssShadow` is a line-for-line copy of `obShadow`. A later fix to one, such as a shadow spread
or a RenderEffect shadow, will miss the other.

**Fix:** Delete `cssShadow` and call `obShadow(palette.lift, 8.dp)` in `RailLabel`.

### IN-51: The onboarded migration asks only for a secret, but Unpair and Kill strip only the secret; its comment says Unpair deletes the binding

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt:45-47`

**Issue:** `KillSwitch.revoke` removes only the `secret=` line. The device id, dial, purpose and expiry stay. A phone
that paired and was then unpaired before this build therefore gets the first-run onboarding on upgrade. The owner's
S24 is "FSB off and unpaired", so it would. This matches D-18's letter ("an upgraded, paired phone"), but not D-02's
"an Unpair lands on Overview". The comment's reason, "an Unpair deletes the binding", is wrong.

**Fix:** Use `TokenStore(c.filesDir).readDeviceId() != null`, which means the phone has ever paired, or correct the
comment to say only a live binding counts.

### IN-52: Comments say an Unpair "from the computer" moves `unpairs`; only the phone's own Unpair does

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt:26-29`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:95-97`

**Issue:** `HandsetState.unpaired()` is called only from `PhoneAccessibilityService.unpair()` (line 1151) and
`SettingsActions` (line 43). When a computer forgets the phone, the phone just fails to reconnect and ends up
`unreachable`. The panel does not move to Overview.

**Fix:** Drop "or from the computer", or wire the reconnect's auth refusal to `unpaired()`.

### IN-53: Binding and Unpair counters are read-modify-write across threads

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt:67`, `:89-90`

**Issue:** `paired()` runs on OkHttp's reader thread. `unpaired()` runs on the observation thread or a worker.
`value = value + 1` can lose an increment. A lost `bindingVersion` bump would leave Allow on Busy over a real binding.

**Fix:** `bindingVersion.update { it + 1 }` and `unpairs.update { it + 1 }` (kotlinx.coroutines.flow.update).

### IN-54: A Wi-Fi code the computer refuses reads as "Can't find the computer"

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:296-302`, `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:452-458` and `:810-821`

**Issue:** The computer closes the socket with its own close code ("Pairing token rejected") in several cases:
- a token spent before a process restart, so the in-memory `consume` set is empty;
- a token used by another phone;
- a cable code sent to the LAN port.

Every close and failure of a LAN pairing socket becomes `pairFailed`, which shows Lost ("No answer", check the Wi-Fi).
D-16 shows "This code expired" for a used token only when the local check catches it. The remedy offered, Scan a fresh
code, is still right.

**Fix:** Pass the close code through `SocketEvents.onClosed`. Treat the server's refusal code as Expired, and keep
`pairFailed` for failures where nothing answered.

### IN-55: A dismissed first camera prompt is treated as refused for good

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:63`

**Issue:** On Android 11 and later, dismissing the prompt (a tap outside it, or Back) returns denied, and
`shouldShowRequestPermissionRationale` stays false. So `forGood` is true and Pair offers App info where Android would
simply ask again. The heuristic predates this phase (PairScanActivity line 101).

**Fix:** Remember a first explicit denial (rationale true after a result) in prefs. Treat "denied, no rationale" as
for good only after that.

### IN-56: Allow pairing clears the owner's Pause before it knows the code will be sent

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:182-185`

**Issue:** `pauseLatch.clearFromResumeControl()` runs before `beginPair` checks the dial and the used-token set. A
re-pair over a bound, paused phone with a code already used shows Expired, but the old binding's agent has been
resumed. The order predates this phase. What is new is that a code that was not sent is now visible to the person, as
Expired.

**Fix:** Clear the latch only when `beginPair` returns true, or inside `beginPair` after `consume()`.

### IN-57: The pending code is written on the main thread with no catch

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt:187-189`, `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt:27-30`

**Issue:** `File.writeText` throws an IOException on a full or read-only disk. Thrown from a click, it ends the process
the accessibility service shares. The camera ask avoids exactly this (review B-IN-05, ConsentActivity.kt:248-250).

**Fix:** Wrap the save in `runCatching`, and answer `PairState.Expired` or a toast when the write fails.

### IN-58: On Android 11 and 12 the recents snapshot can keep the frozen code frame

**Files:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RecentsPreview.kt:15-17`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt:82`

**Issue:** `setRecentsScreenshotEnabled(false)` is API 33 or later only. With minSdk 30, the task snapshot taken on
Pair while Found or Bad holds the QR, a live token for up to 60 s if Allow was not tapped, after T-12-18 has released
the frame in memory. The risk is low: the token is single use and short lived. The gap predates this phase.

**Fix:** On API 30-32, set `FLAG_SECURE` while the finder holds a frozen frame. FSB's own screens already refuse
screenshots.

### IN-59: The tests pin source text, not behaviour, and two of them enshrine CR-51

**Files:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingModelTest.kt:154-155`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt:250-251`, `android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt:25-28`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt:76-99`

**Issue:**
- The camera-flag tests check where strings sit in the source, so they cannot catch WR-53 or WR-54.
- AppAccessStopsTest loops over a one-item list and pins the unconditional `showing = false` that WR-56 needs changed.
- OnboardingModelTest and OnboardingWiringTest assert that Don't pair only forgets.
- No test drives the bridge through a declined pairing.

**Fix:** Add a `BridgeClient` test with a fake `DeviceSocket`: open a pairing, cancel it, then deliver `device:paired`,
and assert `store.write` and `onPaired` were not called. Add a flow test showing that Back from a paired Done stays on
Allow. Replace the source pins that WR-53, WR-54 and WR-56 change with behaviour tests.

## Checked and found correct (stage half)

- **`Depth` and `ObCamera` against `camera()` (Main.html lines 458-581).** Base, perspective, forward and back
  durations, hop, spread, soft flights, delays, z and look, the door and vanishing point, the drag hold and settle,
  and calm fades all match.
- **The glow and the bloom.** The glow's transforms match CSS: `scale() translate()` inside, and the `translate`
  property outside, scaled by the pose. The bloom's centre, radius and opacity on the vanishing point also match, and
  the frames test replays these.
- **The wordmark geometry.** It matches UI-SPEC "Wordmark geometry".
- **RTL.** The rail mirrors, the tick sits 6 from the end, and the label sits on the start side.
- **Input.** The 7 dp drag in the Main pass lets a control's click be cancelled by consumption in the Final pass.
  Multi-touch is ignored. The rail's slide consumes its moves. Keys follow `onKey`.
- **Frame timing.** `withFrameNanos` and `System.nanoTime()` share a clock. `Transitioned.value` handles a frame
  before `startAt`. `frameDt` clamps. The frame clock pauses at ON_STOP.
- **Reduced motion.** Flights fade, the bloom is off, and the glow, spinner, pulse, knob, light-up and cue lift all
  honour calm.
- **API 30.** The blur is built only behind the S gate, and `api30Alpha` takes its place below it.
- **Tests.** The frames and parity tests count what they compare, so a missing page, bloom or icon fails.

---

_Reviewed: 2026-12-22T20:41:00Z_
_Reviewer: Claude (gsd-code-reviewer), two reviewers, one per half_
_Depth: deep_
