---
phase: 12-onboarding
verified: 2026-12-23T01:08:12Z
status: human_needed
score: 53/54 must-haves verified
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 52/54
  gaps_closed:
    - "An Unpair, from Settings or from the computer, lands on Overview from any tab and never opens the onboarding (D-02) (truth 08-3, VG-01): the computer's end of a connected binding now moves HandsetState.unpairs (3fdf17a)"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Owner's decision on VG-01's limit. The computer's `pair --phone --forget` lands the phone on Overview only while the phone is connected. A phone forgotten while offline goes on reconnecting until it is unpaired on the phone. On its reconnect the computer refuses the secret with the same close it gives a slow handshake: 1008 'authentication failed' on the hub, and 1008 'Pairing token rejected' on the Wi-Fi and cable listeners. So the phone cannot tell a forget from a network fault."
    expected: "The owner accepts this as the phone's limit, or asks for a server change. That change would be its own pull request to FSB main: a close reason naming a binding the computer no longer holds, which the phone would then take as an Unpair."
    why_human: "A product decision. Closing it needs a server change, which is outside this phase and needs the owner's approval."
  - test: "The pictures in light after the review, and the Get started flight. On the Android 15 emulator at 384 x 832 dp in light, capture each of these and compare it with its light PNG: Welcome, Access off and on, Pair, the camera states, Allow over Wi-Fi and USB, Pairing, Expired, Lost, the skipped Done, and the lit skipped Done after Explore FSB. Then record Get started and compare its frames with Through1-5."
    expected: "Each is within a few thousandths of its 12-10 light RMSE in .context/onboarding-check/rmse.txt. The lit wordmark's letter edges match 12-10's within a level or two (WR-03 now draws them in ink and tints them). Get started's frames match Through1-5 as they did in 12-10."
    why_human: "A visual comparison. Both emulator runs after the review were dark only. The motion frames have not been compared again since RG-01 changed what holds the planes."
  - test: "A real pairing over the cable and over the same Wi-Fi, with a code from `pair_phone` on the owner's computer. For the cable, `pair_phone` mode usb maps `adb reverse tcp:7225 tcp:7228`; never map 7225 to 7225. On the paired Done, tap Explore FSB. Once, press Back within 1.4 s instead. At 360 x 640 dp, look at the paired Done."
    expected: "The code is read inside Pair. Allow names the link and the computer. Paired plays its accept and the CONFIRM haptic, and 900 ms later Done shows Connection, Computer, Access and Paired until. Explore FSB lights the wordmark and opens Overview 1.4 s later. With Back inside 1.4 s, Done flies away still reading 'FSB is running' over its setup (DF-01), and the panel does not open. A Done reached again offers Explore FSB. At 360 x 640 the paired Done is drawn at about .843, as its picture is. This is the first sight of L4, D1 and D2, and of L3 over Wi-Fi."
    why_human: "Needs a terminal printing real codes and a real computer. The emulator cannot reach a paired state."
  - test: "Codes the computer refuses, and a computer out of reach. Let a code expire on Allow. Scan a code another phone already used, or one spent before the computer restarted. Pair over Wi-Fi with the computer on another network, or behind a firewall that blocks node."
    expected: "The expired code and the refused codes show 'This code expired' at once, over the cable and over Wi-Fi (IN-54). Scan a fresh code goes back to Pair. The computer out of reach shows 'Can't find the computer', with its three facts."
    why_human: "Needs a real computer and network."
  - test: "Withdrawing a pairing against a real computer (CR-51, X-01, D-24). Tap Allow pairing. While Pairing shows, leave Allow for Pair in each way: Don't pair, Back, a swipe down, Up, PageUp or Shift+Space, and the rail's Pair tick. Also send a pairing and leave by Scan a fresh code after 'This code expired', and by Back from 'Can't find the computer'. Repeat on a phone that was already paired. Then, from a paired Allow, press Back."
    expected: "No binding from that code is stored on the phone. The computer's list_browsers does not list it, except in D-24's window: a computer that stored the binding just before the phone's close reached it lists that binding until it expires. A phone paired before reconnects with its old binding. Back from a paired Allow keeps its binding."
    why_human: "Needs a computer and real sockets. The emulator checked only the phone's side."
  - test: "The computer's Unpair while the phone is connected (VG-01), over the cable and over Wi-Fi. Run `pair --phone --forget` on the computer, then make one agent call to the phone. Do this from each tab (Overview, Sessions, Safeguard, Vault and Settings), from the recording player and Help, and once while the onboarding shows over the panel (opened from Overview's Pair). Then pair again. Finally, restart the server while a paired phone is connected."
    expected: "The phone lands at the agent's call, because the computer closes the phone at its next send to it, with 1008 'Pairing ended'. The phone then unpairs as its own Unpair does: the panel lands on Overview, the card shows the phone unpaired, and the onboarding does not open. Nothing is sent to the computer. If the onboarding was showing, the panel lands on Overview once the onboarding closes. A new pairing from Pair works. After the server restart, the phone reconnects with its binding and stays paired."
    why_human: "Needs a real computer and a paired phone. The service's handler is pinned only as source text in ShellScreenTest."
  - test: "A phone forgotten while it is offline. Turn Wi-Fi off, or pull the cable, run `pair --phone --forget`, wait, then bring the phone back within reach of the computer. Then Unpair in Settings."
    expected: "While it cannot reach the computer, over Wi-Fi the Overview shows the computer unreachable after five failed dials, and over the cable the header reads Reconnecting. Once it reaches the computer again, the computer refuses its secret and the phone dials again every 2 s. The header mostly reads Reconnecting, and no Unreachable card shows, because each socket opens before it is refused and the open clears that flag. DEVICE-GAP item 9 says the Overview shows the computer unreachable over Wi-Fi. That holds only while the phone cannot reach the computer. The Unpair in Settings lands on Overview."
    why_human: "Needs a real computer and network."
  - test: "Pairing edge cases (WR-52, IN-56). From a paired Done, press Back, and tap the rail's Pair tick. Pause the agent, then re-pair with a used code, and then with a fresh one."
    expected: "From the paired Done, Allow and Pair each stay, and neither flies forward by itself. The Pause stays for the used code, and ends once a fresh pairing goes out."
    why_human: "Needs a paired phone and a live service."
  - test: "The camera question beyond the emulator (WR-54, WR-55, WR-56, IN-55). (a) From Shut, tap Open settings and go Home from App info. With an agent connected, call tools during the next ten minutes and after them. On another try, come back to FSB before ten minutes. (b) Start a scan while another app holds the camera, then free the camera and tap Try again. (c) Tap the agent notification while the camera prompt is open, on Pair with a code read, and on Allow while Pairing. Do the same with the stopped notification. Install this build over an older one that shows the notification, then tap it. (d) Turn the camera off in App info first, then refuse it once in the prompt."
    expected: "(a) For up to 10 minutes the agent is refused with FSB's own-screen words, and after that it is not. Coming back closes the question at once. (b) Pair shows 'Could not start the camera.' with Try again, and Try again binds the camera once it is free. (c) Over the prompt, the prompt closes and Pair shows Allow camera, not Open settings. Otherwise the onboarding keeps its step, its code and its pairing, and the agent stays refused while it shows. After the update, the tap does not start the screen again. (d) Pair shows Open settings."
    why_human: "Needs Android's permission controller over time, another app holding the camera, a live agent, and an older build installed."
  - test: "The agent refused while the onboarding shows (D-20). With an agent connected, call tools while each of the five steps shows, and while the camera question shows."
    expected: "Each call is refused with FSB's own-screen words. panelShown stays false."
    why_human: "Needs a live agent session."
  - test: "Android 11 and 12 (API 30 to 32). Run the five steps on API 30. On API 30 to 32, read a code (Found) or a bad one (Bad), open Recents, and try a screenshot. Then tap Scan again, or let the flight to Allow land."
    expected: "Everything works on API 30. Nothing is blurred there: a blurred plane or item fades instead, to nothing at a blur of 8, and the camera has no blur-in. While the frozen frame is held, the Recents card is blank and the screenshot is refused (IN-58). After Scan again, or once the flight lands, screenshots work. On API 33 and later nothing changes."
    why_human: "No API 30 to 32 image is installed."
  - test: "On the S24 (One UI, Android 17), only when the owner says so. Check the fonts and the 600 and 800 weights, the headline's fit and the step heights. Check the restricted settings ('Switch blocked?') and App info, the haptics on Code read and Paired, and the camera's blur-in. Measure the glow's cost with `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` on Welcome at rest and during Get started. Check Samsung's wording on Access in each language."
    expected: "Each looks and behaves as the design shows. Any difference is written down."
    why_human: "The owner's phone. Device checks log and continue (CLAUDE.md)."
  - test: "TalkBack and the largest text. Go through the five steps with TalkBack. Then use the largest text at 360 x 640 dp. Then use TalkBack in a window shorter than the design's smallest size."
    expected: "The rail's words, the cue and the focus after each flight are right. In the finder only the camera message is read, and Allow does not announce the countdown. The steps fit, or scroll as D-10 says. In the short window, TalkBack's 'show on screen' can still stop a control under the cue, which SB-01 left as it is. Write down where it does."
    why_human: "Screen-reader output and the system font scale."
  - test: "Other ways in, rebuilds and process death. Tap Pair again on the Stopped screen, with FSB on and with it off. Unpair in Settings with a real binding. Make a Safeguard request on a phone not yet onboarded. Switch dark mode while Allow shows. Kill the process on Allow."
    expected: "Pair again opens Pair, or Access with FSB off. The Unpair lands on Overview, and the computer stops listing the phone. The Safeguard request opens Safeguard. The code and the state survive the dark-mode switch. After the kill, the onboarding comes back on Pair with nothing read."
    why_human: "Device lifecycle and a live service."
  - test: "Translations. Have native speakers check the 13 translations of the 102 onboarding strings."
    expected: "The wording is natural, and the product names (Claude Code, Cursor, USB, Wi-Fi and the rest) are unchanged."
    why_human: "Language quality."
---

# Phase 12: Onboarding Verification Report

**Phase goal:** A new install opens on the owner's onboarding of 22 December 2026, built 1:1: Welcome, Access, Pair, Allow and Done on one z-axis, in light and dark. Every later pairing goes through the same steps.
**Verified:** 2026-12-23T01:08:12Z
**Status:** human_needed. No code gap remains against the plans or the decisions. 15 checks remain. They need a real phone, a real computer or a person, and one of them is the owner's decision on VG-01's limit.
**Re-verification:** Yes, after gap closure. The previous report (2026-12-22T22:56:53Z, at `699bb84`) had one partial gap, VG-01 on truth 08-3.
**Code:** HEAD `ed57e65`. The last code commit is `204dd25`. The four commits after it (`649de2c`, `15d65b7`, `d072d0b` and `ed57e65`) change only `12-REVIEW-FIX.md`, `android/DEVICE-GAP.md` and `12-CONTEXT.md`.

What changed since the last report:

- **VG-01 is closed in code.** The computer has one way to say a binding has ended: it closes the phone's socket with 1008 "Pairing ended" (`_closeUnpairedPhone`, called from `_preparePhoneSend`). On the phone's current socket, opened with the binding's secret, the bridge now treats that exact close as an Unpair: it runs the service's own `unpair()` once, sends nothing, and schedules no retry. `HandsetState.unpairs` moves, so the panel lands on Overview, and `onboarded` stays set. Every other close still reconnects. I traced the link from the vendored server to the panel, and checked the four tests that pin it.
- **The emulator found three defects in code my last report had passed.**
  - **RG-01.** Touch did nothing on any step after Welcome. My report had marked SC2 and truth 03-2 VERIFIED on code evidence, `verticalScroll(enabled = live)`, and that was the defect.
  - **SB-01.** In the scroll fallback, a focused control stopped half under the gesture bar.
  - **DF-01.** Back from a skipped Done flashed the paired Done's words.
  - All three are fixed. The second emulator run passed all five checks by touch, on an APK byte-identical to the gate's build of `204dd25`.
- **What is left** waits on a real phone, a real computer or a person. One item is the light theme after the review, which no emulator run has covered.

## Goal Achievement

### Observable Truths

#### Roadmap success criteria (the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC1 | Each step and state matches the design's picture on a 384 x 832 dp screen in light and dark, and all five steps fit a 360 x 640 dp phone without scrolling | UNCERTAIN (human, items 2 and 3) | **Fit:** at 360 x 640, all five steps fit without scrolling. On the emulator after the review, they are drawn at the pictures' scales: Welcome .923 with its headline on two lines, Access .733 to .736, Pair .729, Allow .741, and the skipped Done .923 (`review/RESULTS.md`, check 1). **Dark:** matches after the review at 360 x 640 and at 384 x 832. The RMSE is the same as 12-10's to within .001 on every state compared, and the run at `204dd25` matches the run at `e1d6c33` to within .0002 (`review2/rmse.txt`). **Not covered after the review:** the light set (12-10 compared it before the review), and the paired states L4, D1 and D2, which the emulator cannot reach. |
| SC2 | The steps move by their buttons, a vertical swipe and the step rail, flying through what was pressed or scanned; with Reduce Motion they fade | VERIFIED | **Code:** the plane in focus is the only one with `verticalScroll`. Every other plane gets `heldScroll`, a layout node and a clip with no pointer, key, focus or semantics node (`OnboardingScreen.kt` 562, 974-1012). Every control is `obClick`, which returns the modifier unchanged off the live plane. **Emulator, by touch, build `204dd25`** (`review2/RESULTS.md`, check 1, 34 rows): every button on all five steps acted. Swipes moved both ways, and a forward swipe on Access with FSB off nudged and stayed. The rail's ticks acted. **Fades:** 12-10's Remove-animations run, with `OnboardingMotionTest` (20) and `OnboardingCameraTest` (27). |
| SC3 | Access holds until FSB is on; Pair reads the code with the camera inside the step; Allow pairs and shows Paired, a computer out of reach, or an expired code; Done shows the setup, or that it was skipped | VERIFIED (Paired and the paired Done are in human item 3) | **Emulator, by touch:** Access held until FSB was on. The finder read the USB and Wi-Fi codes. Allow showed Pairing, then Lost for the Wi-Fi code, whose computer was not there. The skipped Done showed. **Code:** the Paired path is `answered()`, then `bindingVersion`, then the 900 ms advance. `OnboardingFlowTest` (41) and `OnboardingWiringTest` (16) pass. |
| SC4 | The onboarding shows until it is done or skipped, and after that the app opens on Overview; Overview's Pair, Pair again and Guided setup open the onboarding, and the old scan screen and review page are gone | VERIFIED | Explore FSB opened Overview on the emulator. Overview's Scan pairing QR opened Pair. Guided setup is from 12-10's run. Pair again is `open(OnboardingFlow.entry(false, fsbOn(...)), panelBehind = false)`, pinned by `ShellScreenTest`. `PairScanActivity.kt` is gone and is not in the manifest. |
| SC5 | Every word is in English and 13 more languages | VERIFIED | All 14 `values*/strings.xml` have 102 `onboarding_*` keys and 809 keys in all. Nothing since `e1d6c33` changed a string. `LanguagesTest` (14) passes. |

#### Plan must-haves

Truth 08-3, the previous gap, was checked in full: it exists, is substantive, is wired, and data flows through it. The others got a regression check. Each row whose code changed since `e1d6c33` was checked again against the code, and every other row was checked against its pinning suite in this run.

| # | Truth (short) | Status | Evidence |
|---|---------------|--------|----------|
| 01-1 | The palette holds Main.html's and LiveLight.html's variables | VERIFIED | `OnboardingParityTest` (12) passes. Unchanged. |
| 01-2 | 24 drawables, 23 credited CC BY 4.0, all in PROVENANCE | VERIFIED | `LicencesTest` (13) passes. Unchanged. |
| 01-3 | The state machine moves as the design's Component does | VERIFIED | `OnboardingFlowTest` (41) passes. `OnboardingFlow.kt` is unchanged. |
| 01-4 | A stored binding counts as onboarded once and for good; any pairing writes the flag | VERIFIED | `HandsetStateTest` (12) passes. VG-01 changed only the KDoc of `unpaired()`, which still leaves `onboarded` alone. |
| 01-5 | The steps draw at the Small exports' scales (as amended, D-10 and CR-01) | VERIFIED | `OneScreenTest` (10) passes. The emulator measured .923, .733-.736, .729, .741 and .923 for the skipped Done. |
| 02-1 | The flight engine reproduces `camera()` | VERIFIED | `OnboardingFramesTest` (4) and `OnboardingCameraTest` (27) pass. Unchanged. |
| 02-2 | A drag settles as `camera()` settles it | VERIFIED | Unchanged. The emulator's nudge (check 1, row 2) came back to rest by 2.7 s. |
| 02-3 | With animations off, flights are fades | VERIFIED | `OnboardingMotionTest` (20) passes. Unchanged. |
| 02-4 | The rail and the cue say what the design's script says | VERIFIED | `OnboardingCopyTest` (4) passes. Unchanged. |
| 03-1 | Steps move by swipe, rail and keys; a blocked move nudges for 2.2 s | VERIFIED | Taps, swipes, ticks and the nudge all worked by touch on the emulator. The keys are unchanged (`inputAndBackFollowTheDesign`). |
| 03-2 | Only the current plane takes touches, semantics and focus, with its pane title; planes shrink to fit and scroll only when they cannot | VERIFIED (re-checked after RG-01) | Off focus, a plane has `inert()` and `heldScroll`, so it takes no touch. The live plane alone has `semantics { paneTitle }` and `verticalScroll`. `OnboardingWiringTest.noPlaneOffFocusTakesATouch` lists every touch-taker in the onboarding files. My own grep found no others: no Material widget, `pointerInput`, `toggleable` or `selectable` beyond the stage's swipe, the rail and `obClick`, and the scanner's `AndroidView` is composed only while live. The short window (348 x 312 dp) scrolled Welcome, Access, Pair and Allow by touch, and taps acted on a scrolled plane (`review2`, check 4). My last report cited `verticalScroll(enabled = live)` as evidence here, and that was RG-01. |
| 03-3 | Animations off is read on every resume; flights fade, no bloom, loops stop | VERIFIED | Unchanged. The bloom returns early under calm (`return@onDrawBehind`). |
| 03-4 | The header, glow, bloom, rail and cue draw at the UI-SPEC metrics in both palettes | VERIFIED in dark; light is human item 2 | Dark after the review matches 12-10 within .001 RMSE, and the lit mark's letter edges are within 1/255 (`review/RESULTS.md`, check 7). The glow's `drawWithCache` captures `soft`, so a palette change rebuilds it. |
| 03-5 | Back moves to the step before; from Welcome it leaves only when opened from the panel (D-19) | VERIFIED | Unchanged. The emulator's Back after Explore FSB went to Welcome, and the panel stayed shut. |
| 04-1 | Welcome draws as designed | VERIFIED | Unchanged. |
| 04-2 | Access holds until FSB is on, reads it again on resume, opens Accessibility settings and App info; its Notifications switch asks as Settings does | VERIFIED | On the emulator, Open settings opened Android's Accessibility list, and Access showed "FSB is on" on return. The code is unchanged. |
| 04-3 | Done shows the setup or the skip; Explore FSB lights the wordmark over 1.4 s, then Overview | VERIFIED (re-checked after DF-01) | `DoneStep` draws from `DoneHeld` (`OnboardingSteps.kt` 443-482): the flow's look while Done is the step, and the last look it had as the step otherwise. `ExploreHold` still goes by the flow. `OnboardingFlowTest.aDoneLeftKeepsWhatItShowedUntilItIsTheStepAgain` runs the real flow through it. On the emulator, every departure frame read "Set up later.", and no frame read "You're all set" (OCR of 103 frames). |
| 04-4 | Every part reads OnboardingPalette and ObSizes; no Android screen is drawn | VERIFIED | Unchanged. |
| 04-5 | Welcome, Access and Done name their planes through ObPaneTitle | VERIFIED | Done's title now follows the held look. Only the live plane announces it. |
| 05-1 | The agent bar rolls nine agents every 1.8 s while idle | VERIFIED | Unchanged. |
| 05-2 | The camera runs inside the finder only while Pair is current and live | VERIFIED | Unchanged. The emulator's virtual camera read both codes. |
| 05-3 | A valid code freezes, turns green and flies 900 ms later; a bad one recoils; failures show Fail | VERIFIED | Unchanged. |
| 05-4 | A refused camera shows Allow camera, then Open settings to App info | VERIFIED | On the emulator, dismissing gave Allow camera, and two refusals gave Open settings (`review/RESULTS.md`, check 6). |
| 05-5 | The token lives only in OnboardingModel; the raw QR is never drawn or logged; the frame is released | VERIFIED | Unchanged. |
| 06-1 | 102 onboarding keys in all 14 folders | VERIFIED | Counted at HEAD. |
| 06-2 | No task ends with an English-only key | VERIFIED | No string changed since `e1d6c33`. |
| 06-3 | Product names stay; never WLAN | VERIFIED | Unchanged. |
| 06-4 | OnboardingCopy gives the words through `words(R.string.onboarding_*)` | VERIFIED | Unchanged. |
| 07-1 | Allow shows the link, the address and the countdown | VERIFIED | The emulator showed "Code Scanned / USB" and "/ Wi-Fi" with 10.0.2.2. |
| 07-2 | Allow calls `beginPair` or saves a pending pair; Pairing; Paired; Done 900 ms later | VERIFIED (Paired is in human item 3) | The emulator showed Pairing with the spinner. WR-51 was checked there: with FSB off, Allow pairing goes to Access. |
| 07-3 | Expired, Lost, and every way back to Pair forgets the code (as amended, D-24) | VERIFIED | On the emulator, Don't pair during Pairing gave Pair and left no files, and Back from Lost withdrew. `BridgePairWithdrawTest` (3) and `OnboardingLeaveTest` (3) pass. |
| 07-4 | One stage; the step survives rebuilds, never the token; onboarded is written at Done | VERIFIED | Unchanged. The hold is in memory only (DF-01), so a recreated Done shows the flow. |
| 07-5 | TalkBack names Allow, or Can't find the computer while Lost | VERIFIED | Unchanged. |
| 08-1 | The shell's three screens in order | VERIFIED | `ShellScreenTest` (17) passes. |
| 08-2 | A first run holds the onboarding until Done; then Overview | VERIFIED | Unchanged. On the emulator, Explore FSB opened Overview. |
| 08-3 | An Unpair, from Settings or from the computer, lands on Overview from any tab and never opens the onboarding | VERIFIED (the computer's Unpair while the phone is connected; the offline case is human item 1) | The full trace is below. An Unpair made on the phone, from Settings or by the service, and the computer's end of a connected binding all reach `HandsetState.unpaired()`. The panel's `LaunchedEffect(unpairs)` then lands on Overview, and `onboarded` stays set. A phone forgotten while offline cannot be told by the computer's reconnect refusal, which is the same close a slow handshake gets. Closing that case needs a server change, which this phase puts out of scope. |
| 08-4 | Overview's Pair, the scan button and Pair again open at Pair or Access; Guided setup at Welcome | VERIFIED | Overview's Scan pairing QR opened Pair on the emulator. |
| 08-5 | `awaitingCameraPermission` guards the service while the camera question shows (as amended, D-20) | VERIFIED | The guard lines moved to `PhoneAccessibilityService.kt` 1595, 1613 and 1624 (VG-01 added lines above them). Unchanged otherwise. On the emulator, two quick taps on Scan code opened one question. |
| 08-6 | PairScanActivity, the pairing page, the Review page and the automatic notification ask are gone | VERIFIED | Absent from the code and the manifest. |
| 09-1 | The deleted pages' copy is gone | VERIFIED | Unchanged. |
| 09-2 | The 25 keys are gone from all 14 folders | VERIFIED | Unchanged. |
| 09-3 | `onboarding_*` (102) and the kept keys are intact | VERIFIED | 102 and 809 in each folder. |
| 09-4 | `FACT_TAPS_TEXT` names authenticator apps and Safeguard | VERIFIED | `RulesCopyTest` (14) passes. |
| 10-1 | Every reachable step and state was compared at 384 x 832 dp in dark and light | VERIFIED before the review; dark again after it | Light after the review is human item 2. |
| 10-2 | All five steps fit 360 x 640 dp without scrolling | VERIFIED | Measured again on the emulator after the review. |
| 10-3 | The Get started flight matches its five frames; animations off fades | VERIFIED (12-10) | The frames have not been compared again since RG-01. That is in human item 2. |
| 10-4 | On the emulator every way in opens at the right step, Back follows D-19, Done leads to Overview, Settings > Unpair lands on Overview | VERIFIED | 12-10, plus the two runs after the review, by touch. |
| 10-5 | The emulator was restored, and nothing ran on the S24 | VERIFIED | Both runs after the review read their settings back, uninstalled the app and killed the emulator (`review/restore.txt`, `review2/restore.txt`). No adb reverse or forward was used, and no physical device was touched. |
| 10-6 | DEVICE-GAP has a Phase 12 section; STATE, ROADMAP and REQUIREMENTS record the phase | VERIFIED, with W1 to W3 | DEVICE-GAP was brought up to the review (`15d65b7`, `ed57e65`). STATE.md is still from 12-10 (W3). |

**Score:** 53 of 54 must-haves verified: the 5 roadmap criteria plus 49 plan truths. SC1 waits on a person, for the light theme and the paired states. Truth 08-3 is verified within what the phone can know, and its offline limit is the owner's decision (human item 1).

#### Truth 08-3 in full (the closed gap)

| Level | Result | Evidence |
|-------|--------|----------|
| The signal exists | Yes | `vendor/fsb/mcp/src/bridge.ts`: `_preparePhoneSend` (2753-2766) calls `_closeUnpairedPhone` (3115-3121) for a binding that is not live, and that closes the phone with `slot.socket.close(1008, 'Pairing ended')`. An unreadable binding file returns early and keeps the phone. Over Wi-Fi and the cable, the listener hands the hub the phone's real socket (`lan-listener.ts` 309 and 334, `attachAuthenticatedDevice`), so the code and the reason arrive unchanged. |
| Substantive | Yes | `OkHttpDeviceSocket` passes the code and the reason from `onClosing` and `onClosed` (892-899), and neither from `onFailure` (901). `BridgeClient.onClosed` (475-492) runs `endSession()` first, which sets `dropped`. Then, only for the current socket, opened with the binding's secret (`authOpenGeneration == generation`), with exactly 1008 and "Pairing ended", it calls `bindingEnded()` (604-611). That stops the ping, cancels a retry, resets the backoff and the stall count, and calls `onBindingEnded` once. OkHttp delivers the close a second time, and that delivery finds `dropped` set and returns. |
| Wired | Yes | `PhoneAccessibilityService.kt` 313-316: `client.onBindingEnded = { debugLog.event("unpaired by the computer"); unpair() }`. `unpair()` (1153-1176) ends a gesture in flight. That is non-blocking: `cancelInFlight` is atomic and posts its UI work to the main thread. It then posts the rest: `bridge.unbind()` (which sends nothing, as the socket has dropped), the secret and the pending pair deleted, the session closed, then `HandsetState.unpaired()` (95-104), which runs `unpairs.update { it + 1 }` and leaves `onboarded` alone. |
| Data flows | Yes | `ConsentActivity.kt` 171 collects `HandsetState.unpairs` and passes it to `ControlPanel` (237). `LaunchedEffect(unpairs)` (`ControlPanel.kt` 98-105) sets `watching = null`, `helping = false` and `tab = "Overview"` when `unpairedSince(unpairs, unpairsSeen)` is true. That effect sits above the player's early return. `shellScreen(..., onboarded \|\| bound, ...)` stays Panel. |
| Tests | Pass | `BridgeBindingEndedTest` (4) drives the real `BridgeClient` through fake sockets. It checks the end reported once with nothing sent and no retry, with Reconnect automatically on and off. It checks that ten other closes, a socket that never opened and a pairing socket are all drops. It checks that a socket no longer current is ignored: after `unbind()`, after `shutDown(OWNER_STOPPED)`, and after a re-pair. It also pins the server's close in `bridge.ts`. `ShellScreenTest.theComputerEndingTheBindingMovesTheCount` runs the real bridge into the real `HandsetState` and the shell's rule. It pins the service's two links as text, since the service cannot be built in a JVM test. |
| Not the phone's own close | Yes | The phone's own Unpair and Stop also bring back a "Pairing ended" close from the server (`notePairingEnd`, `bridge.ts` 2704). By then `unbind()` or `shutDown()` has nulled `socket`, so `webSocket !== socket`, and nothing is read. The test pins both. After `device:paired`, the client dials again with `openAuth` (`BridgeClient.kt` 518-525), so the live session is always an auth socket, never the pairing one. |
| The limit | Server-bound | On a reconnect after an offline forget, the hub refuses the secret with 1008 "authentication failed" (`bridge.ts` 2422), the same close as its handshake timeout (2390). The Wi-Fi and cable listeners refuse an unknown secret with 1008 "Pairing token rejected" (`lan-listener.ts` 334 and 382-385), the same close as their 4-second timeout. The phone cannot tell a forget from a network fault without a server change. |

### Decision Coverage (D-01 to D-24)

| Decision | Status | Evidence |
|----------|--------|----------|
| D-01 Re-pairing reuses the onboarding | Met | The entry points are unchanged. Overview's Scan pairing QR opened Pair on the emulator. |
| D-02 Shown until done or skipped; an Unpair lands on Overview, not the onboarding | Met | An Unpair from Settings, by the service, or by the computer while connected lands on Overview, and `onboarded` stays set. An offline forget never opens the onboarding either: the phone stays on the panel and keeps reconnecting (human items 1 and 7). |
| D-03 Explore FSB | Met | On the emulator: "FSB is running" with the lit mark, then Overview about 1.7 to 1.8 s after the tap on the software renderer. The hold is 1.4 s. |
| D-04 Review, fixes and verifier | Met | 12-REVIEW-FIX.md: 30 of 30 fixed, in 4 passes over 3 iterations. This is the second verification. |
| D-05 1:1 with the HTML | Met in dark after the review; light is human item 2 | DF-01 departs on purpose from a prototype artefact. Main.html's Back from a skipped Done drops that Done's nodes at once and flashes the paired "more" line. The app flies the skipped Done away as it was (12-REVIEW-FIX.md, DF-01). |
| D-06 Fonts | Met | Unchanged. |
| D-07 Palette | Met | Unchanged. |
| D-08 Motion 1:1 | Met | Unchanged. DF-01 keeps "FSB is running" on a departing Done, as the design's `go()`, which never clears `opened`, also does. |
| D-09 Reduced motion | Met | Unchanged. |
| D-10 No scrolling (as amended by CR-01) | Met | The scales were measured on the emulator. Below the smallest size, every step scrolls by touch, and focus brings a control into the band between the header and the cue (SB-01). |
| D-11 Android's own screens | Met | On the emulator, Open settings and the camera question are Android's own. |
| D-12 to D-17 State machine and the five steps | Met | See the 01, 04, 05 and 07 rows. |
| D-18 Stopped, Onboarding and Panel | Met | Unchanged. |
| D-19 Back | Met | Back after Explore FSB stayed in the onboarding on the emulator, by key and by gesture. |
| D-20 The service's guards (as amended) | Met | D-20 now records WR-53, WR-54 and WR-56 (`d072d0b`), which answers my last report's W5. |
| D-21 Languages | Met | No words changed. The new log event "unpaired by the computer" stays English, as logs do. |
| D-22 Records | Met, with W1 and W2 | DEVICE-GAP was updated. No commit from `85d2997` to HEAD (89 commits) carries a Co-Authored-By trailer. No file changed since `e1d6c33` has an emoji. |
| D-23 Devices | Met | Two more emulator runs, both restored. The S24 was not touched. |
| D-24 Don't pair withdraws | Met in code and on the phone's side | The computer's side is human item 5. VG-01 does not touch the withdraw path. |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt` | Stage, planes, swipe, rail, keys, glow, bloom, header; RG-01's `heldScroll`; SB-01's `PlaneInView` | VERIFIED | 1286 lines. Wired from `ConsentActivity.Shell()`. |
| `.../shell/OnboardingSteps.kt` | Welcome, Access and Done; DF-01's `DoneLook` and `DoneHeld` | VERIFIED | 783 lines. |
| `.../shell/OnboardingFlow.kt`, `OnboardingCamera.kt`, `OnboardingMotion.kt` | State machine and flight engine | VERIFIED | 287, 527 and 400 lines. Unchanged. |
| `.../shell/OnboardingPair.kt`, `OnboardingAllow.kt`, `OnboardingScanner.kt`, `OnboardingModel.kt` | Pair and Allow, the camera, the token holder | VERIFIED | 368, 652, 545 and 140 lines. Unchanged. |
| `.../shell/OnboardingParts.kt`, `OnboardingPalette.kt`, `OnboardingCopy.kt` | Parts, palette, words | VERIFIED | Unchanged. |
| `.../bridge/BridgeClient.kt` | VG-01: the close reason, `BINDING_ENDED_CODE` and `BINDING_ENDED_REASON`, `onBindingEnded`, `bindingEnded()` | VERIFIED | See the trace under truth 08-3. |
| `.../PhoneAccessibilityService.kt` | VG-01: `onBindingEnded` runs `unpair()` | VERIFIED | Lines 313-316. |
| `.../shell/ShellScreen.kt`, `HandsetState.kt`, `ControlPanel.kt`, `ConsentActivity.kt` | Routing, flags, entry points, the Unpair landing | VERIFIED | The VG-01 changes here are comments only. The landing code is as 12-08 built it. |
| `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeBindingEndedTest.kt` | VG-01's bridge tests | VERIFIED | 268 lines, 4 tests, all passing. |
| `.../shell/PairScanActivity.kt` | Deleted | VERIFIED (absent) | |
| `android/app/src/main/res/values*/strings.xml` | 102 onboarding keys in each of 14 folders | VERIFIED | |
| `android/DEVICE-GAP.md` (Phase 12) | Phone checks and the emulator results | VERIFIED, with W1 and W2 | |

### Key Link Verification

The tool `gsd-sdk query verify.key-links` cannot resolve 12-08's symbol-named sources ("Source file not found" for all four), so each link was checked by hand.

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `ConsentActivity.Shell()` | `OnboardingPages` | `ShellScreen.Onboarding` | WIRED | `OnboardingPages(` appears once in `ConsentActivity.kt`. |
| `PhoneAccessibilityService` | `ConsentActivity.awaitingCameraPermission` | `privateSurfaceWords`, `ownScreen`, `deviceUiVisible` | WIRED | Lines 1595, 1613 and 1624. |
| ConsentActivity's camera launcher | `OnboardingModel.cameraAnswered` | the RequestPermission result | WIRED | 2 matches. |
| `ControlPanel` | `HandsetState.unpairs` | `LaunchedEffect(unpairs)` through `unpairedSince` | WIRED | `ControlPanel.kt` 98-105. |
| The server's `_closeUnpairedPhone` | `BridgeClient.onClosed` | 1008 "Pairing ended" on the phone's own socket | WIRED | Pinned in `BridgeBindingEndedTest.theComputerStillClosesAnEndedBindingWithThisCodeAndReason`. |
| `BridgeClient.bindingEnded()` | the service's `unpair()` | `onBindingEnded` | WIRED | `PhoneAccessibilityService.kt` 313-316. |
| The service's `unpair()` | `HandsetState.unpaired()` | the observation thread | WIRED | The only callers of `unpaired()` are the service (1170) and `SettingsActions.kt` 43. The service's `unpair()` is run by `SettingsActions.kt` 35, by `cancelPair` (1189) and by `onBindingEnded` (315). |
| The live plane | `verticalScroll` | `if (live) Modifier.verticalScroll(...) else Modifier.heldScroll(...)` | WIRED | `OnboardingScreen.kt` 562. |
| The plane's `Layout` | `PlaneInView` | `CompositionLocalProvider(LocalBringIntoViewSpec provides inView)` | WIRED | `OnboardingScreen.kt` 538. |
| `DoneStep` | `DoneHeld` | `held.look(current, now)` and `SideEffect { held.drawn(current, now) }` | WIRED | `OnboardingSteps.kt` 480-482. |

### Data-Flow Trace (Level 4)

| Artifact | Data variable | Source | Produces real data | Status |
|----------|---------------|--------|--------------------|--------|
| ControlPanel landing | `unpairs` | `HandsetState.unpairs`, moved by Settings, the service's Unpair, and the computer's end of a connected binding | Yes | FLOWING (the offline forget is human item 1) |
| DoneStep | `look` (skipped, on, opened, setup) | the flow while Done is the step; otherwise the last look it had as the step | Yes | FLOWING |
| DoneStep setup rows | purpose, dial, expiry | `TokenStore` read on IO, keyed on `bindingVersion` | Yes | FLOWING |
| AllowStep pair state | `pair`, `bound`, `version`, `refused`, `failed` | `HandsetState` flows written by `BridgeClient` | Yes | FLOWING |
| AccessStep on/off | `flow.on` | `rememberFsbOn()` | Yes | FLOWING (the emulator showed the change on return from Settings) |
| PairStep scan | `scan`, `model.frozen` | CameraX through the ML Kit QR reader | Yes | FLOWING (the emulator's virtual camera read both codes) |

### Behavioral Spot-Checks

The app was not run, and no emulator or phone was touched (the orchestrator's rule). The emulator evidence below comes from the orchestrator's runs, read from disk.

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| The unit suite at the code under verification | Summed the 154 result XMLs in `android/app/build/test-results/testDebugUnitTest/` | 1714 tests, 0 failures, 0 errors, 1 skipped (`LanInteropTest`). Every file is stamped 18:19:02 local, 32 s after `204dd25` (18:18:30). Only docs changed after it. | PASS |
| The new tests are in that run | Read the result XMLs | `BridgeBindingEndedTest` 4/4; `ShellScreenTest` 17 including `theComputerEndingTheBindingMovesTheCount`; `OnboardingWiringTest` 16 including `noPlaneOffFocusTakesATouch`; `OnboardingPlaneTest` 4; `OnboardingFlowTest` 41 including `aDoneLeftKeepsWhatItShowedUntilItIsTheStepAgain` | PASS |
| Release lint on the current sources | `./gradlew :app:lintVitalRelease` (my run) | `compileReleaseKotlin` and `lintVitalAnalyzeRelease` ran: "BUILD SUCCESSFUL", exit 0. The orchestrator's last lint log (16:39) predated the four code commits. | PASS |
| Forbidden needles | `node android/check-forbidden.mjs` (my run) | "forbidden scan clean (12 needles)", exit 0 | PASS |
| Repo boundary | `node scripts/check-repo-boundary.mjs` (my run; it writes only temp-dir fixtures) | exit 0, and `git status` stays clean | PASS |
| The emulator tested the build under verification | `cmp` of `/tmp/p12-tools/app-debug-204dd25.apk` against `android/app/build/outputs/apk/debug/app-debug.apk` | Identical, sha256 `7378ed1f...`, as `review2/RESULTS.md` names | PASS |
| WR-05 (no jump) on the emulator | Compared node bounds in `review2/ui/09-access-partway.xml` and `12-access-return.xml` | All five nodes have the same bounds before and after the flight there and back | PASS |
| Vendored server and scripts untouched | `git diff 85d2997..HEAD -- vendor scripts` | empty | PASS |
| Commit trailers | `git log --format=%B 85d2997..HEAD` | 0 Co-Authored-By in 89 commits | PASS |

### Probe Execution

| Probe | Command | Result | Status |
|-------|---------|--------|--------|
| none declared | `find scripts -path '*/tests/probe-*.sh'` and a grep of the plans and summaries | No probes exist or are declared | SKIPPED |

### Requirements Coverage

| Requirement | Source plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| (none new) | Every plan has `requirements: []` | The contract is the design and D-01 to D-24 | n/a | REQUIREMENTS.md has no traceability row for Phase 12, so no requirement is orphaned. |
| TS-CONSENT (note, line 68) | 12-09 | "names what will run, the task, allowed packages, and duration" | Noted, owner flag | Unchanged since the last report. |
| OS-PHONE (note, line 100) | 12-05 | "The pairing screen names fsb-mcp-server pair --phone and asking the agent to pair" | Noted, owner flag | Unchanged since the last report. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| 12 code files changed since `e1d6c33` | n/a | TBD, FIXME, XXX, TODO, HACK or PLACEHOLDER | none found | |
| `OnboardingScreen.kt` | 988-1012 | A plane never in focus keeps `ScrollState.maxValue` at `Int.MAX_VALUE` until its scroll measures it. The stage swipe reads it for the plane in focus (`swipe`, 937). | Info | Only a touch in the first frame after a step change is affected: it is left to the plane, not the stage. Documented under RG-01. |
| `OnboardingScreen.kt` | 1098-1106 | `PlaneInView` covers focus scrolling, not TalkBack's "show on screen". | Info | In windows smaller than the design's smallest size, TalkBack can leave a control under the cue. Documented under SB-01, and in human item 13. |
| `BridgeClient.kt` | 497-498 | `connect()` resets `backoffIndex` at every dial (since `b6d209d`, Phase 3), and `onAuthSocketOpened` clears `unreachable` at every open. | Info (predates the phase) | A binding the computer refuses after the socket opens is dialled again every 2 s, and never reads as unreachable. This matters only for VG-01's offline case (human item 7). |
| `BridgeClient.kt` | 604-611 | `onBindingEnded` runs under the client's lock on OkHttp's thread. | Info (checked) | The service's handler does not block there: `cancelInFlight` is atomic and posts to the main thread, and the rest is posted to the observation thread. |
| `OnboardingScanner.kt` | 515-517 | Any `CameraState` error latches Fail, recoverable ones included (WR-55). | Warning (unchanged) | Human item 9 (b). |
| `OnboardingAllow.kt` | 213 | `code == null` is always false there. | Info (unchanged) | Harmless. |
| `.planning/ROADMAP.md` | 11 | An emoji in the milestone line | Info (predates the phase) | Not Phase 12's. |

### Warnings (not gaps)

- **W1. DEVICE-GAP item 9 says too much about an offline phone.** It says such a phone, once forgotten, shows the computer unreachable over Wi-Fi. That holds only while the phone cannot reach the computer. Once it can, each socket opens before the refusal, and the open clears `unreachable`. The phone then dials every 2 s with no Unreachable card. 12-REVIEW-FIX.md's VG-01 device check says the same. Human item 7 gives the behaviour the code has. Correct the record's wording.
- **W2. DEVICE-GAP is missing some of 12-REVIEW-FIX's device checks:**
  - VG-01's case while the onboarding shows over the panel, and its server restart;
  - DF-01's Explore and Back on a paired Done;
  - WR-54's early return;
  - WR-56's stopped notification, and the tap after an update;
  - IN-55's camera turned off in App info first.

  All of them are in this report's human list, so 12-HUMAN-UAT.md will carry them.
- **W3. STATE.md is still stale.** It was last changed at 12-10 (`4630652`). Lines 8, 30, 32 and 256 still say the review and the verifier come next. Owner flags 193 ("Don't pair ... cannot cancel") and 195 (360 x 640 "at the largest size") are answered by D-24 and CR-01. That is the orchestrator's to update.
- **W4. D-24's accepted window.** It is unchanged: a binding the computer stored just before the phone's close reached it is listed until it expires.
- **W5. Some tests pin source text, not behaviour, because there is no Robolectric:**
  - RG-01's guard, which the emulator's touch run backs;
  - VG-01's two service links, which have no end-to-end run until human item 6;
  - parts of WR-53, WR-55 and WR-56;
  - IN-59.
- **W6. Calibration: my last report missed RG-01.** It marked SC2 and truth 03-2 VERIFIED on code-only evidence. The code it cited, `verticalScroll(enabled = live)`, was the defect: a disabled scroll keeps its drag and overscroll pointer nodes. Every control after Welcome was dead to touch. Both are now verified by the emulator's touch run on the exact build.
- **My last report's warnings, now answered:**
  - W3 (the 12-08 summary): both claims carry a VG-01 note.
  - W5 (D-20): D-20 is amended.
  - W1 (DEVICE-GAP after the review): mostly answered, with what is left in the new W1 and W2.

### Disconfirmation Pass

- **Partly met:**
  - Truth 08-3's computer half reaches only a connected phone, which is a limit set by the server.
  - SC1 in light after the review.
  - SC3's Paired path has not been run end to end.
- **Tests that pass without exercising the stated behaviour:**
  - `noPlaneOffFocusTakesATouch` is source text. It cannot prove Compose's hit test, and the emulator did.
  - `theComputerEndingTheBindingMovesTheCount` stands in for the service with `onBindingEnded = { HandsetState.unpaired() }`, and pins the real handler as text.
  - `aScrollingPlaneEndsWithItsLastControlOverTheBarsAndTheCue` measures a stand-in column, not a real step.
- **Error paths without a behavioural test:**
  - A phone forgotten while offline. It has no handling, by design.
  - `onBindingEnded` landing just as a pairing starts, which `unpair()`'s unbind would end. That window is accepted in 12-REVIEW-FIX.md.
  - A recreated activity while Done is off focus. It shows the flow, since the hold is in memory only.

### Human Verification Required

None of these can run here. They need a real phone, a real computer, an API 30 to 32 image, the owner's S24, an emulator run in light, or a person's judgement. The orchestrator's rule and D-23 forbid touching a device in this run.

#### 1. The owner's decision on VG-01's limit

**Test:** Decide on the computer's `pair --phone --forget` for a phone that is offline at the time.
- While connected, the phone lands on Overview.
- Forgotten while offline, it goes on reconnecting until it is unpaired on the phone.
- On its reconnect the computer refuses the secret with the same close a slow handshake gets: 1008 "authentication failed" on the hub, and 1008 "Pairing token rejected" on the Wi-Fi and cable listeners.

**Expected:** Either the owner accepts this as the phone's limit, or asks for a server change. That change would be its own pull request to FSB main: a close reason for a binding the computer no longer holds, which the phone would take as an Unpair.
**Why human:** A product decision. The server is outside this phase, and any server change needs the owner's approval.

#### 2. The pictures in light after the review, and the Get started flight

**Test:** On the Android 15 emulator at 384 x 832 dp in light, capture each of these and compare it with its light PNG:
- Welcome, and Access off and on;
- Pair, and the camera states;
- Allow over Wi-Fi and USB, Pairing, Expired and Lost;
- the skipped Done, and the lit skipped Done after Explore FSB.

Then record Get started and compare its frames with Through1-5.
**Expected:**
- Each capture is within a few thousandths of its 12-10 light line in `.context/onboarding-check/rmse.txt`.
- The lit wordmark's letter edges match within a level or two (WR-03).
- Get started's frames match Through1-5 as in 12-10.

**Why human:** A visual comparison. Both emulator runs after the review were dark only, and the motion frames have not been compared again since RG-01.

#### 3. A real pairing over the cable and over Wi-Fi

**Test:** Pair with a real `pair_phone` code over the cable and over the same Wi-Fi. For the cable, `pair_phone` mode usb maps `adb reverse tcp:7225 tcp:7228`; never map 7225 to 7225. Then:
- on the paired Done, tap Explore FSB;
- once, press Back within 1.4 s instead;
- at 360 x 640 dp, look at the paired Done.

**Expected:**
- Paired plays its accept and the CONFIRM haptic, and 900 ms later Done shows Connection, Computer, Access and Paired until.
- Explore FSB lights the wordmark, then opens Overview 1.4 s later.
- After Back inside 1.4 s, Done flies away still reading "FSB is running" over its setup, and the panel does not open. A Done reached again offers Explore FSB.
- At 360 x 640 the paired Done is drawn at about .843.
- This is the first sight of L4, D1 and D2, and of L3 over Wi-Fi.

**Why human:** Needs a terminal printing real codes and a real computer.

#### 4. Codes the computer refuses, and a computer out of reach

**Test:**
- Let a code expire on Allow.
- Scan a code already used, either by another phone or before the computer restarted.
- Pair over Wi-Fi with the computer out of reach.

**Expected:**
- The expired code and the refused codes show "This code expired" at once, over the cable and over Wi-Fi (IN-54), and Scan a fresh code returns to Pair.
- The computer out of reach shows "Can't find the computer" with its three facts.

**Why human:** Needs a real computer and network.

#### 5. Withdrawing a pairing against a real computer (CR-51, X-01, D-24)

**Test:** While Pairing shows, leave Allow for Pair in each way:
- Don't pair, Back, a swipe down, Up, PageUp or Shift+Space, and the rail's Pair tick;
- Scan a fresh code after "This code expired", with the pairing sent;
- Back from "Can't find the computer".

Repeat on a phone that was already paired. Then press Back on a paired Allow.
**Expected:**
- No binding from that code is stored on the phone.
- The computer's `list_browsers` does not list it, except in D-24's window.
- A phone paired before reconnects with its old binding.
- Back on a paired Allow keeps the binding.

**Why human:** Needs a computer and real sockets.

#### 6. The computer's Unpair while the phone is connected (VG-01)

**Test:** Over the cable and over Wi-Fi, run `pair --phone --forget`, then make one agent call to the phone. Do this:
- from each tab, the player and Help;
- once while the onboarding shows over the panel.

Then pair again. Finally, restart the server while a paired phone is connected.
**Expected:**
- At the agent's call, the panel lands on Overview with the phone unpaired, and the onboarding does not open. Nothing is sent to the computer.
- With the onboarding showing, the panel lands on Overview once the onboarding closes.
- A new pairing works.
- After the server restart, the phone reconnects and stays paired.

**Why human:** Needs a real computer and a paired phone. The service's link is pinned only as text.

#### 7. A phone forgotten while it is offline

**Test:** With Wi-Fi off or the cable out, run `pair --phone --forget`, then bring the phone back within reach. Then Unpair in Settings.
**Expected:**
- While it cannot reach the computer, the Unreachable card shows after five failed dials over Wi-Fi, and over the cable the header reads Reconnecting.
- Once the phone reaches the computer again, it dials every 2 s, the header mostly reads Reconnecting, and no Unreachable card shows (see W1).
- The Unpair in Settings lands on Overview.

**Why human:** Needs a real computer and network.

#### 8. Pairing edge cases (WR-52, IN-56)

**Test:**
- From a paired Done, press Back, and tap the rail's Pair tick.
- Pause the agent, then re-pair with a used code, and then with a fresh one.

**Expected:**
- Allow and Pair each stay, and neither flies forward by itself.
- The Pause stays for the used code, and ends once the fresh pairing goes out.

**Why human:** Needs a paired phone and a live service.

#### 9. The camera question beyond the emulator (WR-54, WR-55, WR-56, IN-55)

**Test:**
- (a) Go from Shut to App info, then Home, and call tools during the next 10 minutes and after them. On another try, come back to FSB before 10 minutes.
- (b) Scan while another app holds the camera. Free the camera and tap Try again.
- (c) Tap the agent notification over the camera prompt, on Pair with a code read, and on Allow while Pairing. Do the same with the stopped notification. Tap the notification after installing this build over an older one.
- (d) Turn the camera off in App info first, then refuse it once in the prompt.

**Expected:**
- (a) The agent is refused with FSB's own-screen words for up to 10 minutes, and not after. Coming back closes the question at once.
- (b) Pair shows "Could not start the camera." with Try again, and Try again binds the camera.
- (c) Over the prompt, the prompt closes and Pair shows Allow camera. Otherwise the step, the code and the pairing are kept, and the agent stays refused. After the update the screen does not start again.
- (d) Open settings.

**Why human:** Needs the permission controller over time, another app holding the camera, a live agent, and an older build installed.

#### 10. The agent refused while the onboarding shows (D-20)

**Test:** Call tools while each step shows, and while the camera question shows.
**Expected:** Each call is refused with FSB's own-screen words, and `panelShown` stays false.
**Why human:** Needs a live agent session.

#### 11. Android 11 and 12 (API 30 to 32)

**Test:**
- Run the five steps on API 30.
- On API 30 to 32, read a code (Found) or a bad one (Bad), open Recents, and try a screenshot. Then tap Scan again, or let the flight to Allow land.

**Expected:**
- On API 30 everything works, and nothing is blurred. A blurred item fades instead, to nothing at a blur of 8, and the camera has no blur-in.
- While the frozen frame is held, the Recents card is blank and the screenshot is refused (IN-58). Afterwards, screenshots work.
- On API 33 and later nothing changes.

**Why human:** No API 30 to 32 image is installed.

#### 12. On the S24 (One UI, Android 17), only when the owner says so

**Test:** Check:
- the fonts and the 600 and 800 weights, the headline's fit and the step heights;
- the restricted settings and App info;
- the haptics on Code read and Paired;
- the camera's blur-in;
- the glow's cost, with `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` on Welcome at rest and during Get started;
- Samsung's wording on Access in each language.

**Expected:** Each looks and behaves as the design shows. Any difference is written down.
**Why human:** The owner's phone. Device checks log and continue (CLAUDE.md).

#### 13. TalkBack and the largest text

**Test:** Go through the five steps with TalkBack. Then use the largest text at 360 x 640 dp. Then use TalkBack in a window shorter than the design's smallest size.
**Expected:**
- The rail's words, the cue and the focus after each flight are right.
- In the finder only the camera message is read, and Allow does not announce the countdown.
- The steps fit, or scroll as D-10 says.
- Where TalkBack's "show on screen" leaves a control under the cue in the short window, it is written down (SB-01).

**Why human:** Screen-reader output and the system font scale.

#### 14. Other ways in, rebuilds and process death

**Test:**
- Tap Pair again on the Stopped screen, with FSB on and off.
- Unpair in Settings with a real binding.
- Make a Safeguard request on a phone not yet onboarded.
- Switch dark mode on Allow.
- Kill the process on Allow.

**Expected:**
- Pair again opens Pair, or Access with FSB off.
- The Unpair lands on Overview, and the computer stops listing the phone.
- The Safeguard request opens Safeguard.
- The code and the state survive the dark-mode switch.
- After the kill, the onboarding comes back on Pair with nothing read.

**Why human:** Device lifecycle and a live service.

#### 15. Translations

**Test:** Have native speakers check the 13 translations of the 102 onboarding strings.
**Expected:** The wording is natural, and the product names are unchanged.
**Why human:** Language quality.

### On VG-01's Limit

My last report suggested an override for the whole computer half. That is no longer needed: the computer half is built for a connected phone, and truth 08-3 is verified. What is left is the offline case, and no phone-side code can close it safely. If the phone took the reconnect's refusal as an Unpair, a slow handshake would delete a good binding. If the owner accepts the limit, nothing in the code changes: the 12-08 summary, the comment on `unpairedSince` and DEVICE-GAP item 9 already say the computer's Unpair reaches a connected phone (item 9's wording on Wi-Fi needs W1's correction). If the owner does not accept it, the fix is a server change, made as a pull request to FSB main, with the owner's approval.

### Gaps Summary

There is no gap left against the plans or the decisions.
- **VG-01 is closed.** The computer's end of a connected binding now unpairs the phone, and the panel lands on Overview with `onboarded` kept. Every other close still reconnects. I traced each step from the vendored server's close to the panel, and checked the four tests that pin it.
- **The emulator's three defects are fixed.** RG-01, SB-01 and DF-01 are the defects the emulator found after my last report. RG-01 was one that report had passed. The second emulator run checked all three by touch, on the exact build.
- **The gate is green.** It is 1714 tests with 0 failures, release lint (re-run here), the forbidden scan and the repo boundary.

The phase waits on 15 human checks. One is the owner's decision on the offline case. One is an emulator run in light. The rest need the owner's phone, a real computer, an API 30 to 32 image, TalkBack, or native speakers. Three records need refreshing: DEVICE-GAP item 9's wording on Wi-Fi (W1), the device checks it is missing (W2), and STATE.md (W3).

---

_Verified: 2026-12-23T01:08:12Z_
_Verifier: Claude (gsd-verifier)_
