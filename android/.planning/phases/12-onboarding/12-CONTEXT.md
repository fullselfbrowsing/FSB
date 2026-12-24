# Phase 12: Onboarding - Context

**Gathered:** 2026-12-22
**Status:** Ready for planning
**Source:** PRD Express Path (the owner's approved plan of 2026-12-22, `/Users/lakshmanturlapati/.claude/plans/system-instruction-you-are-working-iridescent-prism.md`)

<domain>
## Phase boundary

A new install opens on the pairing page (`ConsentActivity.PairingPage`); its Scan opens `PairScanActivity`, and a scanned code comes back to the Review page. The owner redesigned those first screens as an onboarding and wants it built 1:1: five steps, Welcome, Access, Pair, Allow and Done, set on one z-axis, with flights through what you pressed or scanned, a vertical swipe, the buttons, and a step rail at the right edge. Access holds you until FSB's switch is on. No step scrolls; on a small phone each shrinks to fit. Reduce Motion turns the flights into fades. Light and dark. 74 screens: 46 dark, 28 light.

The design is vendored in `design/fsb/onboarding/` (commit `b74e761`). `html/Main.html` (dark) and `html/LiveLight.html` (light) play the whole onboarding; their script is the behaviour the app follows: `camera()` is the flight engine, `Component` the steps' state.

In scope: the five steps and every state the design draws, the flights, the rail, the swipe, the shrink to fit, the camera inside the Pair step, the pairing on Allow, the routing that decides when the onboarding shows, the removal of the old pairing page, scan screen and review page, and the words in 14 languages.

Out of scope: the Stopped screen, the Overview and every other tab, which stay on the 2026-12-21 design (`design/fsb/phone/`); the server; the README.
</domain>

<decisions>
## Implementation decisions

### The owner's answers (2026-12-22)
- **D-01 Re-pairing reuses the onboarding.** Overview's Pair (and the unpaired Overview's scan button) and the Stopped screen's Pair again open the onboarding at Pair, or at Access when FSB is off in Accessibility. Help > Guided setup opens it at Welcome. `PairScanActivity` and the Review page are deleted, so the app has one pairing look.
- **D-02 Shown until done or skipped.** The app opens on the onboarding on every launch until the person reaches Done (paired) or taps Skip setup for now. After that it opens on Overview, paired or not, and an Unpair lands on Overview, not on the onboarding. A phone that already has a binding never sees it.
- **D-03 Explore FSB** on Done shows the design's "FSB opened" state (the button becomes "FSB is running", the big wordmark and its halo light up over 1.4 s), then moves on to Overview.
- **D-04 The work runs as this GSD phase**, with a deep code review and its fixes, and the verifier.

### Fidelity
- **D-05 1:1 with the HTML.** Every size, colour, radius, shadow, gap, word, icon and timing comes from `design/fsb/onboarding/html/`. One CSS px is one dp; font sizes are sp. Each state in `screens.csv` has its own page, and its PNG is the picture to match.
- **D-06 Fonts.** The design's Roboto is the system sans and its Droid Sans Mono is `FontFamily.Monospace`, as everywhere else in the app (CLAUDE.md); nothing new is bundled. Poppins 100 and 900 draw the wordmark (`R.font.poppins_100`, `R.font.poppins_900`, `wordmarkFonts()`), and the B is `ic_agent`, the same path as the design's.
- **D-07 Palette.** The onboarding uses the design's own two variable sets (`.ob` in `Main.html` and `LiveLight.html`): dark `#000000` / `#f1f5f9`, light `#ffffff` / `#0f172a` with hot `#c04418`, not the app's `#fffdfb` light. It follows the app's appearance (System, Light, Dark) as every screen does.
- **D-08 Motion 1:1.** `camera()` is ported with its constants and curves: perspective 1200, BASE .12, forward 594 ms, back 522 ms, +109 ms for each extra hop (up to 3), spread 188 ms; a soft flight (after a drag) 406 ms, spread 80, `out` ease; the `inOut` cubic otherwise; the door (the pressed button, or the element marked `data-door="always"`: the finder on Pair, the flow on Allow) flies further and fades between -.25 and -.75; the vanishing point follows at .265 per 16.67 ms frame; a held drag follows at BASE / (1 + .9 k); the cue lifts and warms, and the bloom grows, with sin(pi |p|) of the plane's lead element. The finder's recoil, the pairing's accept and the name glitch are copied too: the app's no-bounce rule does not cover the onboarding (CLAUDE.md, Phase 12 line).
- **D-09 Reduced motion** (`ValueAnimator.areAnimatorsEnabled()` false, as `BrandFold.reducedMotion` reads it): the flights become fades (opacity 1 - 1.6 |d|, no z), and the looping and decorative animations stop: glow drift, beam, wire, switch pulse, spinner, name roll, glitch, recoil, accept, camera blur-in.
- **D-10 No scrolling.** Each step is laid out at the design's metrics inside the safe-drawing insets (layer padding 68/36/74/24 dp, `mid` 68/36/74/36, `end` 68/36/116/36; the column's height is what is left) and drawn smaller when it does not fit: laid out wider and scaled from its top left, exactly as the 360 x 640 exports are (Welcome .923 at 312 dp wide, Allow .741 at 404.9 dp). Use `fitSize()` from `OneScreen.kt`. Only a step that does not fit at the smallest size `OneScreen` allows scrolls, as the Overview does. Amended by the code review (CR-01, 2026-12-22): `fitSize()` cannot draw the Small pages' scales, so each step's scale is `planeScale()` beside `PlanePolicy`. That is `min(1, Wc / Wd, Hc / minIntrinsicHeight(Wc))`: the column's height at the phone's own width, never more than the phone's share of the design's width. `fitSize()` is used only below the smallest size, and it stays the Overview's fit.

### Not drawn by the app
- **D-11 Android's own screens.** The design's "In Android's settings" group (the Accessibility list, FSB's switch page, the "full control" question, Restricted setting, App info) and the camera and notification permission questions are Android's; the app opens them and never draws them. The "Restricted settings allowed" toast is left out: Android never tells an app that this was allowed, so it has no honest trigger. The live pages' stand-in picture (`agent-qr-code.webp`) becomes the camera's live preview.

### The steps
- **D-12 State machine.** `Component` is ported as plain Kotlin: steps `welcome, access, scan, allow, done` (shown as Welcome, Access, Pair, Allow, Done); `needs` (Access needs FSB on, Pair needs a code read, Allow needs the pairing done); `may`, `reach`, `go` (going to Pair resets a scan that was not read; going from Allow back to Pair resets the scan, the pair and the clock); `next` (or the nudge "Turn on FSB to continue", "Scan a code to continue", "Allow pairing to continue" for 2.2 s in the cue); `back` (from a skipped Done back to Welcome); skip (to Done, skipped). The rail's ticks: now (18 dp, orange), past (opacity .9), not reached (.4, disabled), with the spoken labels "Welcome, step 1 of 5", "Go to Access", "Back to Welcome", "Pair, not reached yet".
- **D-13 Welcome.** As drawn: the headline with its gradient word, three features, Get started (the door), Skip setup for now.
- **D-14 Access.** Open settings opens `Settings.ACTION_ACCESSIBILITY_SETTINGS`; App info in the "Switch blocked?" line opens `ACTION_APPLICATION_DETAILS_SETTINGS`. FSB counts as on when `PhoneAccessibilityService` is active or `NotificationAsk.serviceEnabled` finds it in `ENABLED_ACCESSIBILITY_SERVICES` (a service not bound yet), read again when the app resumes. On, the step shows "FSB is on", the switch on, and Continue; it does not move on by itself. The Notifications switch asks as the Settings tab's switch does (`NotificationAsk.askFromSettings`: the system question once, then the app's notification settings), and shows on when the permission is granted and notifications are enabled. The old automatic ask on the pairing page (`AskForNotificationsOnce`, `NotificationAsk.due`) goes.
- **D-15 Pair.** CameraX and ML Kit move from `PairScanActivity` into the finder: `PreviewView` in COMPATIBLE mode, so the flights can scale and fade it; 1080p analysis, QR only, the failed-frame counter and `PairingPayload.parse`. The camera runs only while Pair is the step in focus and a scan is on. States: idle (the ghost QR), live ("Looking for a code", the beam, the blur-in from 7 to 0 and scale 1.14 to 1 when the preview streams), found (corners green and tilted, "Code read", haptic, then after 900 ms the flight through the finder to Allow), bad (an invalid or expired code: the recoil, "This code doesn't work. Ask for a new one.", Scan again), fail (the camera did not start, or no frame can be read: "Could not start the camera.", Try again), off (camera refused: "Allow camera"), shut (refused for good: "Open settings" to App info). The agent bar rolls through the design's nine agents every 1.8 s while idle, with the monogram's glitch.
- **D-16 Allow.** The QR says how: purpose `LAN` with `lanHost(dial)` is Wi-Fi and its address; anything else is USB and "Computer". The countdown is the code's own expiry (`secondsRemaining`, the existing m:ss words). Allow pairing runs what `authorizePair()` does now: `beginPair` on the service, or `PendingPair` when the service is not running; then Pairing (the spinner, the live wires). A new binding (`HandsetState.bindingVersion` with `bound`) shows Paired (haptic, the accept), then after 900 ms Done. `HandsetState.pairFailed` shows the computer out of reach ("Can't find the computer", the cut core, "No answer", the three facts, Skip setup for now). The code expiring, or a token already used (`beginPair` returns before sending), shows "This code expired. Ask for a new one." and Scan a fresh code. Don't pair goes back to Pair.
- **D-17 Done.** Paired: Connection (Wi-Fi or USB), Computer (the address, or "Computer" over USB), Access (Granted), Paired until (the binding's `TokenStore.readExpiresAt`, as a short date in the app's language). Skipped: "Set up later.", Computer Not paired, Access Granted or Off. The version line is the app's `versionName`, in the design's spacing (.3em); `VersionLine` itself stays as `PhoneDesignTest` pins it.

### Routing and guards
- **D-18 The shell's screens become Stopped, Onboarding and Panel.** An `onboarded` flag lives in the "handset" prefs; reaching Done (paired or skipped) sets it, and so does any pairing; a stored binding counts as onboarded, so an upgraded, paired phone goes straight to Overview. The Stopped screen stays as it is.
- **D-19 Back.** Back moves to the step before, as the design's back does. From the first step, Back returns to the panel when the onboarding was opened from it, and otherwise leaves the app.
- **D-20 The service's guards keep their meaning.** While the camera permission is being asked, agent requests are refused, as `PairScanActivity.awaitingCameraPermission` does now; the flag moves to `ConsentActivity`'s companion with the same open and close rules. The onboarding is FSB's own screen and not the panel, so `panelShown` stays false while it shows. `PhoneAccessibilityService` drops its `PairScanActivity` references. Amended by the code review (WR-53, WR-54, WR-56, 2026-12-22). The flag now lives on FSB's long-lived main screen, so it also ends by itself after `NotificationAsk.OPEN_MS` (10 minutes), as the notification question's flag does. A second ask while the prompt is out is ignored. `showing` counts started screens, so one screen's stop cannot hide another.

### Words, records, device
- **D-21 Languages.** Every word goes in `values/strings.xml` and the 13 other folders, and `LanguagesTest` passes. Product names stay as they are: Claude Code, Claude Desktop, Cursor, VS Code, Antigravity, Codex, Gemini CLI, OpenCode, Cline, node, USB, Wi-Fi. What the agent receives, audit codes and logs stay English. The strings only the deleted pages used are deleted in all 14 folders.
- **D-22 Records.** The new icons are converted from the HTML's SVGs into `res/drawable/` (Font Awesome Free ones credited in their first comment, CC BY 4.0) and named in `design/fsb/PROVENANCE.md`. `android/DEVICE-GAP.md` gets a Phase 12 section. No Co-Authored-By trailer, no emoji.
- **D-23 Devices.** The plan's approval allows installing and running the debug build on the Android 15 emulator (AVD `Medium_Phone_API_35`), sized so the area inside the system bars is 384 x 832 dp at 2x, and 360 x 640 dp for the small set, to compare with the PNGs. The owner's S24 is used only when the owner says so.
- **D-24 Don't pair withdraws (code review CR-51, 2026-12-22).** Leaving Allow for Pair while a pairing is in flight withdraws it, whether by Don't pair, Back, a swipe, a key or the rail: all of them pass the stage's one leave hook before the step changes. The bridge closes only the pairing's own socket and moves past its generation, so its fence drops a `device:paired` that lands later; the saved `fsb-pending-pair` code is deleted, which is the whole withdraw when the service is not running; and a binding from before connects again. A binding that has already landed is ended the way Unpair ends one. There is no new frame and no server change, so one window stays: a computer that stored the binding before the phone's close reached it lists that binding until it expires. The design's prototype cancels here too (`Main.html` lines 603 and 630). Other exits show the truth: a binding that lands after the code expired, or while a skipped Done shows, brings the paired Done. Skip does not withdraw. Scan a fresh code after the code expired, and Back from the Lost state, withdraw too (code review X-01, 2026-12-22): every way from Allow to Pair withdraws a pairing that was sent and is not done, since a slow answer, or a computer whose clock is behind the phone's, can still land its binding after the phone shows Expired, and only a paired Allow just forgets its code.

### Claude's Discretion
- File split and names (suggested: `OnboardingFlow.kt`, `OnboardingCamera.kt`, `OnboardingScreen.kt`, `OnboardingSteps.kt`, `OnboardingScanner.kt`, `OnboardingCopy.kt`, all in the flat `shell` package), and how the flight engine is held in Compose (suggested: per-element depth read in a `graphicsLayer` block from a `withFrameNanos` loop, scale P / (P - z) about the vanishing point through `TransformOrigin`, `RenderEffect` blur and saturation on API 31 and later and none on API 30).
- Haptic constants, the hardware-key handling (arrows, Page Up/Down, Space), `systemGestureExclusion` on the rail, and the drag threshold in px for 7 CSS px.
- The translations' wording, including the phrase the person says to the agent ("Pair my phone's FSB"), which is translated.
- Test layout: pure functions tested against values worked out from the JS; the routing and the state machine tested as `ShellScreenTest` and `PanelHold` are now.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### The design
- `design/fsb/onboarding/html/Main.html` - the live onboarding, dark: CSS lines 8-235 (the `.ob` variables and every class), markup 241-451, script 453-679 (`camera()` and `Component`)
- `design/fsb/onboarding/html/LiveLight.html` - the same, light (only the variables and `data-theme` differ)
- `design/fsb/onboarding/screens.csv` - each screen, its page (`html/<Name>.html`) and its PNG
- `design/fsb/onboarding/html/<Name>.html` - one state per page, with every value inline: Welcome, Access, AccessOn, AccessNudge, AskNotifications, Scan, AskCamera, ScanLooking, ScanRead, ScanOld, ScanNoCamera, ScanCameraOff, ScanFailed, Allow, AllowUsb, AllowPairing, AllowPaired, AllowExpired, AllowLost, Done, DoneOpen, DoneSkipped, Through1-5, SwipeHalf, SwipeBlocked, RailSlide, Code1-5, Small* (and `*Light`)
- `design/fsb/onboarding/README.md` - the design's own notes
- `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/onboarding-design/FSB for Android onboarding/screens/` - the PNGs at 2x, by theme and page (local only, not in git)
- `design/fsb/PROVENANCE.md` - "Onboarding design" and "Phone app design" sections
- `design/fsb/phone/` - the 2026-12-21 design, which the Stopped screen and the tabs keep

### The code it replaces and reuses
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt` - the shell, `PairingPage`, `authorizePair()`, the notification ask, `showing`, `panelShown`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt` - the camera and ML Kit code to move, and `awaitingCameraPermission`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ShellScreen.kt` - `shellScreen`, `PanelHold`, `backReturns`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt` - `bound`, `pairFailed`, `bindingVersion`, `unpairs`, the "handset" prefs
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt` - `askFromSettings`, `serviceEnabled`, `open`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OneScreen.kt` - `fitSize()`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt` - `Wordmark`, `wordmarkFonts`, `cssAngleBrush`, `FsbProductTheme`, `VersionLine`
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/CssMotion.kt` - `CubicBezier`, `Keyframes`, `CssMotion.TEXT_IN` (= cubic-bezier(.16,1,.3,1))
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/BrandFold.kt` and `BrandFoldSplash.kt` - reduced motion, and the splash that plays over the first screen
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt`, `ShellCopy.kt`, `Words.kt`, `Dates.kt` - words and dates
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewTab.kt`, `ControlPanel.kt`, `HelpScreen.kt` - the Pair button, `guide`, Guided setup
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - `beginPair`, `onPaired`, `onPairFailed`, and the guards that read `PairScanActivity` and `ConsentActivity` (around lines 744-765 and 1554-1584)
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt`, `PendingPair.kt`, `TokenStore.kt` - the code, the pending pair, the binding's expiry
- `android/app/src/main/AndroidManifest.xml` - `PairScanActivity`'s entry
- `android/app/src/main/res/values*/strings.xml` - the words, 14 folders

### Tests that pin today's behaviour
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`, `ConsentShellTest.kt`, `PairCopyTest.kt`, `NotificationAskTest.kt`, `HandsetStateTest.kt`, `OneScreenTest.kt`, `LanguagesTest.kt`, `PhoneDesignTest.kt`, `LicencesTest.kt`

### Records
- `android/DEVICE-GAP.md` - phone checks, a section per phase
- `CLAUDE.md` - the design and motion rules, with the Phase 12 line
</canonical_refs>

<specifics>
## Specific Ideas

- Timings to copy: nudge 2.2 s; auto-advance 900 ms after a code read and after Paired; name roll every 1.8 s, letters settle by 460 ms, done at 560 ms, 34 ms ticks; glitch 560 ms in 12 steps; beam 1.8 s alternate over 200 dp; wire dash 600 ms linear; switch hint pulse 1.9 s; spinner 1 s; glow drift 16 s and a 1.6 s shift with progress; cue fill .7 s with cubic-bezier(.16,1,.3,1); vast glow 1.4 s; camera blur .7 s after .15 s and scale 1.1 s; recoil .55 s; accept .5 s; system-style fades .22 s; light-theme inactive layers to .3 over .35 s; switches and buttons .25 s.
- The opacity, blur and saturation of a plane at depth d (from `apply` in the script): ahead (d >= 0) opacity 1 - .91 d up to d = 1, then .09 - .18 (d - 1); blur min(12 d, 16); saturation 1 - .7 min(d, 1). Past (d < 0) opacity 1 + 1.55 d, blur min(-14 d, 12). The door: opacity 1 - (-d - .25) / .5, blur min(-10 d, 8). Depth z: ahead -900 d; past min(-820 d, 760); the door min(-1500 d, 1000).
- The agents in the bar, in order: Claude Code (CC), Claude Desktop (CD), Cursor (Cu), VS Code (VS), Antigravity (Ag), Codex (Cx), Gemini CLI (Ge), OpenCode (Oc), Cline (Cl).
- The drag: g = (start y - y) / (half the stage's height), held to -1..1 where a move is allowed and to -0.15..0.15 where it is not; a release past .1 moves, and a blocked forward release says the nudge.
- The rail slide: the step under the finger, as `floor((y - top) / height * 5)`, with its label beside the tick, a tap of haptics, and the move.
- Known mismatch to flag, not to change: Done (skipped) says "Tap Pair on Overview", while the unpaired Overview's button reads "Scan pairing QR" (2026-12-21 design).

</specifics>

<deferred>
## Deferred Ideas

- The README's screenshots of the pairing page go out of date; retaking them is a later task.
- The "Restricted settings allowed" toast, if Android ever offers a way to know.
- The Overview's unpaired wording against Done's "Tap Pair on Overview", for the owner to decide.

</deferred>

---

*Phase: 12-onboarding*
*Context gathered: 2026-12-22 via PRD Express Path*
