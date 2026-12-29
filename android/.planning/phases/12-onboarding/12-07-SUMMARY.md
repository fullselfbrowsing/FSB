---
phase: 12-onboarding
plan: 07
subsystem: phone-app
tags: [kotlin, compose, onboarding, pairing, motion, saved-state, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01: Onboarding (pair, go, next, back, skip, pairing, expire), PairState, OnboardingFlow (startAt, restored, link, paired, expired, ADVANCE_MS, GRACE_MS). 12-02: ObMotion, ObTransition, ObItem (always, selected). 12-03: OnboardingHost (update, next, back, press, haptic, calm, leaving), rememberOnboardingHost, OnboardingScreen, rememberFlight, Modifier.flies, ObPaneTitle, LocalObActive, ObMark. 12-04: ObGo with GoState, ObBack, ObSkip, ObNav, ObEyebrow, ObHeading, ObLead, ObMessage with ObTone, FactList and ObFact (AnnotatedString caption), ObGlyph, ObIcon, ObSizes, obText. 12-05: OnboardingModel (scanned, flow, allow, paired, forget), PairStep. 12-06: OnboardingCopy (Allow's words, fsbNamed, lostFirewall, NODE, USB, expiresIn)"
  - phase: 11-redesign
    provides: "indicator/CssMotion.kt (CubicBezier, Keyframes, skiaRadius, shadowSigma, FloatTransition, ColorTransition); ProductUi.kt LeftToRight; ConsentActivity.kt secondsRemaining; PendingPair.save; HandsetState (bound, bindingVersion, pairFailed, onboarded); PhoneAccessibilityService (active, pauseLatch, beginPair)"
provides:
  - "PhoneAccessibilityService.beginPair returns Boolean: false for a dial not allowed or a token already used, true once the pairing request is open"
  - "ObMotion: WIRE_MS/WIRE_TRAVEL/wireShift, NODE (250 ms ease), ACCEPT_MS/ACCEPT_CURVE/ACCEPT_PERSPECTIVE/ACCEPT_Z/ACCEPT_AT/accept"
  - "OnboardingParts.kt: ObFoot(label, item, onClick), the .foot slot, with ObSkip now sharing a private SkipButton"
  - "OnboardingAllow.kt: FlowSizes, AllowStep(host, model, actions) and PairFlow(flow, link, wifi, calm, modifier)"
  - "OnboardingScreen.kt: OnboardingPages(entry, model, actions, focusReady, backLeaves), the one route 12-08 draws"
affects: [12-08, 12-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A CSS grid with fr and auto tracks is a custom MeasurePolicy with explicit intrinsics, placed relative, so the plane's intrinsic fit can measure it"
    - "Motion that redraws every frame (the wire dashes, the core's border and halo) sits in its own graphicsLayer, so the card's dot grid is never re-recorded"
    - "A CSS box-shadow transitioning to none is one amount driving the blur and the alpha together"
    - "An inline code span inside a translated sentence is placed through a U+FFFC marker in the format argument, with LRI and PDI isolates around it"
    - "Saved state for a flow that holds a secret is a step and a flag only; everything else lives in the ViewModel and is rebuilt from the step after process death"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt

key-decisions:
  - "The core node's words turn bad at once while its border and halo take 250 ms ease, because line 213 lists .nbox and not .node"
  - "The .foot is its own flight item (k .8) through a new ObFoot part, and a tap presses the foot, the item that holds the button, as the design's door does"
  - "The firewall caption's code span is built in OnboardingAllow.kt, since 12-04's ObFact caption is already an AnnotatedString"
  - "Paired and Lost are read whenever the pair is Busy, as the design's pairNow does; the countdown and the 900 ms advance run only while Allow is current"
  - "beginPair answers true once openPair has run, even when a Wi-Fi socket could not open: that path already reports pairFailed, which shows Lost"
  - "The onboarded flag is written by a snapshotFlow collector on arrival at Done, so OnboardingPages does not recompose on every flow change"
  - "The live wires move only while the Allow plane is in focus, and resume from where they stood"

patterns-established:
  - "Allow pins: OnboardingWiringTest reads OnboardingScreen.kt, OnboardingAllow.kt and the service's beginPair without comments, and pins the two saved values, the forget hook, Skip's routing, the pane title and the format-string name"
  - "Flow parity: OnboardingParityTest parses each FlowSizes value from its rule in Main.html lines 106-116, and the wire, node and accept motion from lines 202-233"

requirements-completed: []

# Metrics
duration: 22min
completed: 2026-12-22
---

# Phase 12 Plan 07: Allow and OnboardingPages Summary

**Allow pairs only on the person's tap, shows the computer's address, FSB and this phone in the design's Flow row, and OnboardingPages puts all five steps on one stage, saving only the step and the skip flag.**
- **Pairing.** One tap sends the code through `beginPair`, or through PendingPair while the service is still starting. A used token or an expired code shows Expired, a cable pairing with no answer by the expiry plus 5 s shows Expired, and an unreachable Wi-Fi computer shows Lost.
- **Motion.** The wire dashes, the core node's cut, and the card's one-time accept follow the CSS. They stand still when calm.
- **Saved state.** The code never enters saved state. After process death a saved Allow comes back as Pair.

## Performance

- **Duration:** about 22 min
- **Started:** 2026-12-22T17:45Z
- **Completed:** 2026-12-22T18:07Z
- **Tasks:** 2 of 2
- **Files:** 1 created, 7 modified

## Accomplishments

### The Allow step and beginPair's answer (Task 1)

- **beginPair.** It returns `Boolean`. Both early returns (a dial not allowed, a token already used) are `return false`. It returns `true` after `bridge.openPair(token)`. The service's other caller, and ConsentActivity's old review page, ignore the result.
- **ObMotion:**
  - `wireShift(elapsedMs, calm)` is `obWire`: 0 to 10 dp over 600 ms, linear, repeating. It is 0 when calm.
  - `accept(elapsedMs, calm)` is `obAccept`: the scale `1 / (1 - z / 700)` of `perspective(700px) translateZ(z)`. z runs 0, 30, 0 at 0, .45 and 1, eased by `cubic-bezier(.3,.6,.3,1)` in each interval, and peaks at 1.0448. It is 1 outside the 500 ms run and when calm.
  - `NODE` is line 213's 250 ms `ease`, for the core box's border and halo.
- **ObFoot.** This is `.foot` (line 79): a box at least 48 high that is itself the flight item. It holds a `.skip` button, or nothing once paired, so the column does not move. ObSkip now shares the same private `SkipButton`, with its modifiers in the same order.
- **AllowStep:**
  - **Text.** While asking: the eyebrow "Code Scanned / Wi-Fi" or "/ USB", "Pair with this computer?", and the Wi-Fi or USB lead. While Lost: the Lost eyebrow, heading and lead.
  - **The Flow row** at k .3. It is `always`, and becomes the door once paired.
  - **The facts** at .42, .49 and .56. The asking set or the Lost set, at the design's icon sizes. The firewall caption's `node` is mono 12 and isolated left to right.
  - **The `.say` slot** at .63:
    - Idle: the countdown, which is not a live region.
    - Busy: "Pairing request sent."
    - Expired: the `bad` message.
    - Done and Lost: empty.
  - **The controls.** Back at .7, the primary button at .75, the foot at .8. The states swap at once, per the plan's table.
  - **Pane title.** One title for the plane, by state: "Pair with this computer?" or "Can't find the computer".
  - **Timers and effects:**
    - The countdown ticks every second while Allow is current and the pair waits. `OnboardingFlow.expired` ends Idle at the expiry and Busy 5 s after it.
    - Busy with a newer binding becomes Done, with a haptic. Busy with `pairFailed` becomes Lost.
    - Done moves on 900 ms later if both still hold.
    - Allow with no code goes to Pair.
- **PairFlow:**
  - **The card.** 20 dp above, padding 20, 10 and 15 (plus the 1 dp border drawn over it), radius 16, `card` fill and a `line` border.
  - **The dot grid.** `ghost` dots of radius 1, fading to the same colour at alpha 0 by 1.2 (UD-27). One dot is centred in each 14 dp tile, starting from the padding box's top-start, clipped to the card.
  - **The grid.** A custom `MeasurePolicy` for `1fr 34 auto 34 1fr`, with its own intrinsics. The core takes its own width. The computer and the phone are centred in what is left, and overflow evenly (UD-23). The wires are 47 x 2 at 25 down, reaching 13 into the node columns. Everything is placed relative, so right to left the computer is at the start (R-5).
  - **The nodes.** 56 x 52 boxes with an `edge` border, radius 12, on `bg`, with the laptop or the mobile icon in `ink`. The labels are mono 11/15 on one line. The address is drawn in `LeftToRight`.
  - **The core.** A 66 x 52 box with a 2 dp border, its colour a `ColorTransition` from `primary` to `bad`. The `halo` is drawn under the fill with one amount driving its blur and alpha. The wordmark is at 20 in `ink`, and the label is in `hot`, or `bad` when cut.
  - **The wires.** 5 dp dashes and 5 dp gaps. Idle wires are `rail` at .7. Live wires are `primary` and move from the computer toward the phone, mirrored right to left.
  - **The accept.** It plays once on entering Done, as a scale about the card's centre inside the flight layer, and never when calm.
  - **TalkBack.** Each node is one item: the address or "Computer", `fsbNamed(label)`, and "This phone". The wires are hidden.

### OnboardingPages and the pins (Task 2)

- **Saved state.** `rememberSaveable` holds only `savedStep` (from `entry`) and `savedSkipped`.
- **The host's start**, in order:
  1. `model.flow`;
  2. `startAt(entry, fsbOn)`, when nothing else was saved;
  3. `restored(savedStep, savedSkipped, fsbOn)`.

  Either way the stage is at rest at that step (UD-20).
- **Effects:**
  - Every flow change goes to `model.flow` and the two saved values.
  - Arriving at Done writes `HandsetState.onboarded(context)` (D-18).
  - `rememberFsbOn()` keeps `flow.on` current (D-14).
  - A `leaving` hook calls `model.forget()` from Allow to Pair. That covers Back, Don't pair and Scan a fresh code.
- **Skip (UD-25).** With a binding, Skip calls the activity's `skip`. Otherwise it is the skipped Done.
- **The planes.** Welcome, Access, Pair, Allow and Done map to their step bodies.
- **OnboardingWiringTest `pagesKeepOnlySafeValuesAndWriteTheFlagAtDone`:**
  - the Pages pins, the forget hook's condition and Skip's routing;
  - exactly the two saved lines, and no `rememberSaveable` line naming `scanned`, `token`, `ParsedQr` or `frozen`;
  - `beginPair`'s `): Boolean` and `return true`;
  - Allow's single pane title, both titles, `fsbNamed(` and no `"FSB, ` in code.
- **OnboardingParityTest `allowMetricsAndMotionAreTheCss`.** It pins every FlowSizes value against its rule in Main.html lines 106-116. It also pins the plan's substrings, the cut rule, line 116's reach, and line 213's `.nbox` transitions. ObMotion's wire, node and accept constants are checked against lines 202, 207, 223 and 233.

## Task Commits

1. **Task 1: beginPair's result, and the Allow step:** `fe3cd6d` (feat)
2. **Task 2: OnboardingPages, the five steps on one stage, with their pins:** `4ecb36a` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingAllow.kt` (created): FlowSizes, AllowStep and PairFlow, with the private grid policy, nodes, core, wires, card drawing and facts.
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`: `beginPair` returns `Boolean`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingMotion.kt`: the wire, node and accept motion.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt`: ObFoot, and the shared SkipButton.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt`: OnboardingPages, and the `rememberSaveable` and `LocalContext` imports.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingMotionTest.kt`: `theWireMovesTenEverySixHundredAndStandsWhenCalm` and `theFlowAcceptsOnceUnderItsPerspectiveAndNotWhenCalm`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt`: `allowMetricsAndMotionAreTheCss`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`: `pagesKeepOnlySafeValuesAndWriteTheFlagAtDone`.

## Decisions Made

- **Core label colour.**
  - The plan said "the colours animate over 250 ms EASE". Line 213 transitions `.nbox`'s border-color and box-shadow only, and `.node` has no transition.
  - So the border and halo take 250 ms `ease`, and the words turn `bad` at once (D-05: the design wins).
- **The foot.** The design's `.foot` is the flight item (`data-di="0.8"`), not its button, and it keeps 48 dp when empty. It became a Parts component, `ObFoot`, beside `ObSkip`. A tap presses the foot item, the closest match to the design's door, `itemOf(press.el)`.
- **The firewall caption.** 12-04's `ObFact` caption is already an `AnnotatedString`, so ObFact was not widened.
  - The span is built from `lostFirewall("\uFFFC")`, so each language keeps its own word order around `node`.
  - If the marker is ever missing, it falls back to the plain sentence.
- **Wordmark.** `ObMark(..., described = true)` is kept as planned. The node's `clearAndSetSemantics` already makes the node one item named through `fsbNamed`.
- **When the effects run.**
  - Paired and Lost are read whenever the pair is Busy, as in the design's `pairNow`.
  - The countdown, the guard and the 900 ms advance run only while Allow is current.
  - The countdown is the plan's plain 1,000 ms tick, so the expiry can be noticed up to a second late. Tapping Allow pairing in that second still checks `now > exp` first.
- **beginPair after openPair.** It answers `true` once `openPair` has run. A Wi-Fi socket with no fingerprint calls `onPairFailed` inside `openPair`, so Allow shows Lost, not Expired.
- **The onboarded flag.** Arrival at Done is collected with `snapshotFlow`, not read in OnboardingPages' body, so the route does not recompose on every flow change. It still writes once per arrival.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] OnboardingParts.kt changed for the foot, not the fact caption**
- **Found during:** Task 1
- **Issue:**
  - The plan allowed a Parts change only if the fact caption needed it. It does not: the caption is already an `AnnotatedString`.
  - Allow's `.foot` slot (k .8, at least 48 high, empty once paired) had no part. `ObSkip` is its own flight item, has no least height, and cannot be empty.
- **Fix:**
  - Added `ObFoot(label: String?, item, onClick)` beside `ObSkip`.
  - Both now draw through one private `SkipButton`. ObSkip's modifier order is unchanged: padding, fillMaxWidth, heightIn, flies, obClick.
- **Files modified:** OnboardingParts.kt
- **Commit:** fe3cd6d

**2. [Rule 1 - Design parity] The core label's colour does not animate**
- **Found during:** Task 1
- **Issue:** The plan's "the colours animate over 250 ms" would ease the words too, but the CSS gives `.node` no transition.
- **Fix:** Only the box's border and halo run on `ObMotion.NODE`. The words swap at once.
- **Files modified:** OnboardingAllow.kt
- **Commit:** fe3cd6d

### Additions within scope

- **More FlowSizes than the plan listed.** `BORDER`, `DOT`, `DOT_FADE`, `NBOX_RADIUS`, `CORE_BORDER`, `MARK` and `WIRE_H` were added, each with its line, and the parity test pins them.
- **Pins beyond the plan's list:**
  - **The wiring test:** the exact two saved lines, the forget hook's condition and Skip's routing.
  - **The parity test:** the cut rule, line 116 and line 213's transitions.

## Issues Encountered

- **"Don't pair" while Busy does not cancel the request already sent.** The step goes back to Pair, and `model.forget()` clears the sent version, so a late binding cannot mark this Allow as paired. The request itself is still in flight. If the computer accepts, the phone is paired and the service writes the onboarded flag, while the onboarding shows Pair. The old review page had no cancel either. Cancelling is a change to the service and the bridge, an architectural change under Rule 4, so it was not made. It is flagged for the owner and 12-10.
- **No other issues.** Each guarded Gradle run compiled, tested and assembled fresh: the test XML timestamps and the APK time were checked.

## Verification

- **Task 1.** `./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.Onboarding*' --tests 'com.fullselfbrowsing.phone.vault.VaultSafetyTest' :app:assembleDebug`: green.
  - Onboarding suites: Camera 26, Copy 4, Flow 34, Frames 4, Model 9, Motion 20, Parity 11 and Wiring 8.
  - VaultSafetyTest: 31.
- **Full build.** `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`: green, run twice, the second time after the non-vacuity check.
  - 146 suites and 1678 tests: 1 skipped, 0 failures, 0 errors. The skip is the existing `LanInteropTest` case, which runs only through `scripts/check-lan-interop.mjs`.
  - That is 4 more than 12-05's 1674: two motion tests, one parity test and one wiring test.
  - The onboarding suites are now Motion 20, Parity 12 and Wiring 9.
- **Repo checks.**
  - `node android/check-forbidden.mjs`: clean, 12 needles.
  - `node scripts/check-repo-boundary.mjs`: exit 0.
- **Acceptance greps:**
  - `return false` in `beginPair`: 2.
  - `PendingPair.save(`, `pauseLatch.clearFromResumeControl()`, `secondsRemaining(`, `OnboardingFlow.expired(` and `model.paired(` in OnboardingAllow.kt: 5.
  - `ACTION_ACCESSIBILITY_SETTINGS`, `startActivity(`, `rememberSaveable` and `BoxWithConstraints` in OnboardingAllow.kt: 0.
  - `ObPaneTitle(`: 1. `fsbNamed(`: 1. `"FSB, ` outside comments: 0.
  - `rememberSaveable` lines naming `scanned`, `token`, `ParsedQr` or `frozen` in OnboardingScreen.kt: 0.
  - `internal fun OnboardingPages`: 1.
- **Non-vacuity.** Two pins were broken on purpose: `FlowSizes.CORE_W` was set to 67, and the forget hook was widened to any step after Allow.
  - Exactly the two new tests failed: `allowMetricsAndMotionAreTheCss` (expected 66.0, was 67.0) and `pagesKeepOnlySafeValuesAndWriteTheFlagAtDone`.
  - Both files were restored with `git checkout --`, and the full suite was re-run green.
- **Devices.** The app was not installed or run on a device or emulator, as the run notes ask. That check is 12-10.

## Known Stubs

None blocks this plan's goal, which is the Allow step and the one stage.
- **Not routed yet.** Nothing calls `OnboardingPages` yet. 12-08 routes ConsentActivity to it and builds the `OnboardingActions`.

## Threat Flags

None new. No network endpoint, auth path or schema was added, and the token goes only where `authorizePair()` already sent it. The plan's mitigations are in place:
- **T-12-22.** `allow()` is called only from the primary button's click while the pair is Idle. `obClick` is inert off the plane in focus, and no timer, swipe or effect calls it.
- **T-12-23.** Over Wi-Fi the computer node shows `lanHost(dial)`, and over USB it shows "Computer". The Wi-Fi socket still trusts only the code's fingerprint.
- **T-12-24.** A used token makes `beginPair` return false, and the step shows Expired. An expired code is refused by `model.allow` before any call.
- **T-12-25.** With no running service, the code goes to `PendingPair.save`, which validates it and writes the existing backup-excluded file.
- **T-12-26.** Only `savedStep` and `savedSkipped` are saved, pinned line for line. After process death a saved Allow comes back as Pair.
- **T-12-27.** Busy runs out at the code's expiry plus `GRACE_MS` and shows Expired.

## For 12-10 (device and design check)

1. **The states.** Check the Flow row against Allow, AllowUsb, AllowPairing, AllowPaired, AllowExpired and AllowLost, dark and light, including the dot grid's phase and the core's halo blur, which is a BlurMaskFilter in a hardware layer.
2. **Motion.**
   - The dashes move 10 dp every 600 ms from the computer toward the phone.
   - The accept plays once on Paired, with a haptic, and the flight to Done goes through the row 900 ms later.
   - The cut takes 250 ms.
   - Under Remove animations, none of these play.
3. **Right to left.** The computer is at the start, the dashes move away from it, and the address reads left to right.
4. **TalkBack.**
   - Three node items, with the core named through `onboarding_fsb_named`.
   - The countdown is not announced, while "Pairing request sent." and the button's label are.
   - The plane's title follows Lost.
5. **Real pairings.**
   - A USB code and a Wi-Fi code pair, and land on Done.
   - A used code shows Expired at once.
   - A silent USB computer shows Expired at the expiry plus 5 s.
   - An unreachable Wi-Fi computer shows Lost.
6. **Rebuilds.** Rotating on Allow keeps the code and the state. After process death on Allow, the onboarding comes back on Pair with nothing read.
7. **Don't pair while Busy.** Check what the known limitation above does on a real computer.

## Next Phase Readiness

**For 12-08 (ConsentActivity):**
- **The route.** Call `OnboardingPages(entry, model, actions, focusReady = !splashOn, backLeaves = fromPanel)`, with one `OnboardingModel` per activity from `viewModel()`.
- **Resetting the model.** `model.flow` wins over `entry` when the stage is rebuilt. `close()` must call `model.reset()` before the onboarding is opened again, as the 12-08 plan already does.
- **Skip.** OnboardingPages wraps `actions.skip`. The activity's `skip` is called only on a phone with a binding, and should go back to the panel (UD-25). Without a binding, Skip is the skipped Done, and Done's Explore calls `actions.explore`.
- **No settings from Allow.** Allow never opens Accessibility settings. Access turned FSB on before it.

---
*Phase: 12-onboarding*
*Completed: 2026-12-22*

## Self-Check: PASSED

- FOUND: OnboardingAllow.kt, PhoneAccessibilityService.kt, OnboardingParts.kt, OnboardingMotion.kt, OnboardingScreen.kt, OnboardingMotionTest.kt, OnboardingParityTest.kt and OnboardingWiringTest.kt
- FOUND: commits fe3cd6d and 4ecb36a
- No Co-Authored-By trailer in this plan's commits. STATE.md and ROADMAP.md are unchanged by this plan.
