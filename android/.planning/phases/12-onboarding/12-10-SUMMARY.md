---
phase: 12-onboarding
plan: 10
subsystem: phone-app
tags: [kotlin, compose, android-emulator, design-check, device-gap, records]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "12-01 to 12-09: the onboarding's five steps on one stage, its flights, Pair's camera, Allow, the routing through it, and the old pairing pages deleted"
provides:
  - "The onboarding checked on the Android 15 emulator at 384 x 832 and 360 x 640 dp, in dark and light, against the owner's pictures (captures in .context/onboarding-check/, git-ignored)"
  - "CSS's line box for tight headings (cssLineBox, CssLines) and CSS's letter spacing for spaced text (ObSpacing.lead, cssSpacing, cssSpacedBox), used by the eyebrows, headings, tag, cue, rail label, group labels and the FSB mark"
  - "Resting planes that draw again once their centre is measured (ObItem.restAt)"
  - "android/DEVICE-GAP.md, Phase 12: what ran on the emulator, the phone checks, and what is left as it is"
  - "Phase 12 notes under TS-CONSENT and OS-PHONE; ROADMAP at 10/10; STATE with the outcome and twelve owner flags"
affects: [12-review, 12-verification]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A layout modifier reports CSS's box (lines times the line height) and lifts the text by the padding Compose adds, so a heading's height matches the design"
    - "Letter spacing is placed from a share measured once at run time with android.graphics.Paint, not from an assumed half"

key-files:
  created:
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingTypeTest.kt
    - .planning/phases/12-onboarding/deferred-items.md
    - .planning/phases/12-onboarding/12-10-SUMMARY.md
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingParts.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingScreen.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingSteps.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OnboardingCamera.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCameraTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt
    - android/DEVICE-GAP.md
    - .planning/REQUIREMENTS.md
    - .planning/ROADMAP.md
    - .planning/STATE.md

key-decisions:
  - "Android 15 puts none of a line's letter spacing before its first letter (measured: the large wordmark sat 5 px left and its B 6 px right until the shift used the measured share). The share is measured once at run time, so another Android version gets its own"
  - "Differences the pictures do not settle (the 360 x 640 dp sizes, the cue's fill in right-to-left languages) are left as they are and raised as owner flags"
  - "DEVICE-GAP's cable step says adb reverse tcp:7225 tcp:7228, not the plan's tcp:7225 tcp:7225, which docs/android-distribution.md forbids"
  - "STATE.md carries twelve owner flags: the plan's six, the orchestrator's four, and two found here"

patterns-established:
  - "An emulator check saves every setting it changes in restore.txt first, restores them before each stop, and reads wm size and wm density before stopping"

requirements-completed: []

# Metrics
duration: 86min
completed: 2026-12-22
---

# Phase 12 Plan 10: Emulator check and records Summary

**The onboarding compared state by state with the owner's pictures on the Android 15 emulator, in dark and light, at 384 x 832 and 360 x 640 dp. Headings now keep CSS's line box, spaced letters and the FSB mark's B sit within 1 px of CSS, and resting planes draw at their measured centre. The emulator was restored and stopped, and the records were written, with twelve owner flags.**

## Performance

- **Duration:** about 86 min
- **Started:** 2026-12-22T18:46Z
- **Completed:** 2026-12-22T20:12Z
- **Tasks:** 3
- **Files modified:** 12 tracked files, plus this SUMMARY

## Device

- **Serial:** `emulator-5584`, AVD `Medium_Phone_API_35` (Android 15, API 35).
- **Rule that picked it:** none was running. `adb devices -l` at the start printed only `List of devices attached`, with nothing under it. This plan started the AVD on its own port, `-port 5584 -no-snapshot-save -no-window -no-audio -no-boot-anim -camera-back virtualscene`, with the made-up codes as virtual-scene posters.
- **Restart for P7:** stopped after a full restore, then started again with `-camera-back none`. That boot was a cold boot, because `default_boot` does not load with another camera set up. It was restored again and stopped.
- **Never touched:** no physical device was attached at any point, and nothing was sent to the S24. The owner's server (pid 21104 on 7225 and 7228) was not reached: no `adb reverse` or `adb forward` was set (`reverse --list` and `forward --list` were empty), and no `pair_phone` call was made.

## Accomplishments

- Every state the emulator can reach was captured in dark and light: 18 in each, all 768 x 1664. Each was montaged beside its picture in `compare/`, with an RMSE line in `rmse.txt` (76 lines).
- Fixed what differed (commit 78d15d5):
  - **Headings.** They keep CSS's line box. Compose 1.13 pads a tight line back to the font's height, so H2 drew 71 px tall where CSS draws 68.
  - **Spaced letters.** They sit where CSS puts them: the eyebrow, tag, cue, rail label and Done's group labels. Android 15 adds no spacing before a line's first letter, where 12-03 assumed half.
  - **The FSB mark.** The B is placed from CSS's end of the S, within 1 px at 24 and 224 px.
  - **Resting planes.** A plane resting away from focus kept a centre of 0 until something else drew. It now draws once its centre is measured.
- **Small phone.** At 360 x 640 dp all five steps fit and none scrolls (`scrollable="true"` count 0 on each).
- **Motion.** The flights were compared frame by frame against the motion pictures: Get started, Code read, a half swipe, a swipe before FSB is on, and a thumb on the rail. With Remove animations, Get started cross-fades.
- **Ways in.** Every way in routes as decided (below), and Settings > Unpair lands on Overview.
- **Restore.** The emulator was restored exactly, read before each stop, then stopped.
- **Records.** DEVICE-GAP.md has a Phase 12 section, REQUIREMENTS.md two notes, ROADMAP 10/10, and STATE the outcome and twelve owner flags. The memory note has its sentence.

## Task Commits

1. **Task 1: every state at 384 x 832 dp, in dark and light** - `78d15d5` (fix)
2. **Task 2: the small phone, the flights, Remove animations, the ways in, then the restore.** No commit. It changed no tracked file: its captures are in the ignored `.context/onboarding-check/`, and the suite and assembleDebug were already green on 78d15d5.
3. **Task 3: the records** - `2ebcfa0` (docs)

## The states (Task 1, and P7 from Task 2)

RMSE is ImageMagick's normalised RMSE against the picture. "Before" is the build at 12-09, "after" is 78d15d5. Light was captured after the fixes only.

| Id | Picture | Result | Dark before | Dark after | Light |
|----|---------|--------|-------------|------------|-------|
| W1 | 02 1 Welcome | captured | .0692 | .0611 | .0590 |
| W1 | 01 Onboarding live | captured | .0689 | .0603 | .0589 |
| A1 | 03 2 Access | captured | .1095 | .0672 | .0677 |
| A2 | 02 Swiped on too early | captured | .1115 | .0689 | .0698 |
| A3 | 01 FSB is on | captured | .0939 | .0663 | .0553 |
| P1 | 04 3 Pair | captured | .0914 | .0543 | .0548 |
| P2 | 02 Looking | captured, live camera | .2295 | .2957 | .2956 |
| P3 | 03 Code read | captured, frozen frame | .3135 | .3054 | .3056 |
| P4 | 04 Invalid or expired code | captured, live camera | .3141 | .3090 | .3093 |
| P5 | 05 Camera not allowed | captured | .0970 | .0541 | .0548 |
| P6 | 06 Camera turned off for FSB | captured | .0980 | .0561 | .0567 |
| P7 | 07 Camera failed | captured on the `-camera-back none` boot | - | .0524 | .0529 |
| L1 | 05 4 Allow (Wi-Fi) | captured | .0904 | .0756 | .0759 |
| L2 | 01 Over the USB cable | captured | .0896 | .0748 | .0746 |
| L3 | 02 Pairing | captured over the cable; over Wi-Fi logged, since the refused dial ends it at once | .0952 | .0807 | .0808 |
| L4 | 03 Paired | logged: needs a computer that accepts | - | - | - |
| L5 | 04 Code expired | captured (a spent cable code) | .0966 | .0814 | .0813 |
| L6 | 05 Computer out of reach | captured | .0892 | .0769 | .0769 |
| D1 | 06 5 Done | logged: needs a real pairing | - | - | - |
| D2 | 01 FSB opened | part: the glow on the skipped Done; after a pairing, logged | .1693 | .1614 | .1569 |
| D3 | 02 Setup skipped | captured | .0864 | .0560 | .0531 |

- **Alignment after the fixes.** Every band is within 1 px. Before them, Access and Pair sat 4 px low from the lead down, and Allow's eyebrow was 2 dp high and its facts 1.5 dp low. The large wordmark went from F -5 / B +6 px to F -1 / S -1 / B +1 px, and the header mark's B is within 1 px. The tag's first and last letters are within 1 px, and the cue within 1 px (it was 3).
- **Not differences:**
  - the live camera, the frozen frame and the countdown's figures;
  - the rolling agent name;
  - the Notifications switch's real state;
  - "Granted" against "Off" on the skipped Done, which shows the real state;
  - Android's own pages. Open settings opened `Settings$AccessibilitySettingsActivity`, App info opened `.spa.SpaActivity`, and the camera question is `GrantPermissionsActivity`.
- **Left:** Android rounds each letter's advance to a whole pixel, so the 23-letter eyebrow drifts to about +5 px by its end.

## Task 2 results

**Small phone (720 x 1376, density 320, so 360 x 640 dp inside 48 px bars; dark; `small/07 Small phone 360 x 640/`):**

| Step | RMSE | Drawn at | Picture | Scrolls |
|------|------|----------|---------|---------|
| 01 Welcome | .2094 | about .96 (headline in three lines, two in the picture) | .923 | no |
| 02 Access | .1440 | about .77 | .731 | no |
| 03 Pair | .1172 | about .74 | .726 | no |
| 04 Allow (Wi-Fi) | .1640 | about .78 | .741 | no |
| 05 Done (skipped) | .1764 | 1.0 | .843 (a paired Done) | no |

`fitSize` picks the largest scale that fits. The small pictures are drawn smaller, with room left, by a rule that could not be derived, so this was left as it is and raised as owner flag 11.

**Motion (`motion/`, 20 PNGs):**
- **Get started (01-05).** RMSE .1428, .1044, .0339, .0463 and .1173.
- **Code read (09-13).** RMSE .307, .341, .238, .136 and .162. The camera content makes these high.
- **Half swipe (06), .0594.** The cue warms and lifts, as the design's script `cue()` does. The still picture leaves `--cue` unset.
- **Swipe not allowed yet (07).** .0256 after release with the nudge, and .0360 while held, with no nudge.
- **Thumb on the rail (08), .0660.** The label is within 1-2 px.
- **Remove animations.** Get started cross-fades in about 0.3 s, with no scale, blur or move (`remove-animations-fade-1.png`, `-2.png`). The scales were set back afterwards.

**The ways in:**
1. Skip, then Explore FSB, shows Overview. A new launch, also after a force-stop, opens on Overview.
2. With FSB on, the unpaired Overview's Scan pairing QR opens the onboarding at Pair (`ways-in-scan-fsb-on.png`).
3. With FSB off, it opens at Access (`ways-in-scan-fsb-off.png`). Back goes to Welcome, and Back again returns to Overview.
4. Help > Guided setup opens at Welcome, and Back from Welcome returns to Help.
5. Settings > Unpair lands on Overview, not Settings and not the onboarding (`unpair-overview.png`), and a cold launch afterwards opens on Overview (`unpair-relaunch-overview.png`).
   - The made-up binding was planted with `run-as`.
   - Settings offered Unpair and named the terminal.
   - After Unpair, `run-as com.fullselfbrowsing.phone ls files` listed only `profileInstalled`, after `rm -f files/fsb-device-session`, read before any stop.

**After the restore, read before each stop:**
- `wm size`: `Physical size: 1080x2400`, no override. `wm density`: `Physical density: 420`, no override. Both match `restore.txt`.
- Night mode `no`.
- `animator_duration_scale` null, `transition_animation_scale` 1.0, `window_animation_scale` 1.0.
- `enabled_accessibility_services` null and `accessibility_enabled` 0.
- `font_scale` 1.0 and `screen_off_timeout` 2147483647.
- The app is uninstalled, as it was at the start.
- No `/sdcard/ob-*` file is left.

Then `adb -s emulator-5584 emu kill`, and `adb devices -l` listed nothing.

## The 12-03 checks the orchestrator asked for

1. **Plane fade where content overlaps.** A light recording of Get started showed no visible difference. Blurred items already draw offscreen.
2. **Letter spacing on the tag and the cue.** Fixed in 78d15d5. Both are within 1 px.
3. **The B in the mark.** Fixed. It is within 1 px of the Welcome PNG, at 24 and 224 px.
4. **The cue's fill in right-to-left.** In Hebrew (`rtl/`) the rail mirrors to the left, and the fill grows from the physical left. That matches the design's `.cf{position:absolute;left:0}`, so it was left as it is and raised as owner flag 12.
5. **The glow's per-frame cost,** logged for the Samsung. On the software renderer, Welcome at rest drew 271 frames in 5 s (median 42 ms, 12.9% janky), and 299 in 5 s on a second read (median 26 ms, 1.67% janky): the 16 s drift redraws every frame. With Remove animations it drew 0 frames. Get started drew 217 frames, with a median of 32 ms, a 99th percentile of 250 ms, and 23.96% janky.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Letter spacing placed from an assumed half**
- **Found during:** Task 1
- **Issue:** 12-03 assumed Android puts half of the spacing before each glyph. Android 15 puts none before a line's first letter. That left the tag, the cue and the rail label off, and the large wordmark F -5 / B +6 px.
- **Fix:** `ObSpacing.lead` measures the share once with `android.graphics.Paint`. `cssSpacing` and `cssSpacedBox` place the text from it, and the mark's S end is `text.width + (1 - 2 lead) spacing`.
- **Files modified:** OnboardingParts.kt, OnboardingScreen.kt, OnboardingSteps.kt, OnboardingTypeTest.kt, OnboardingWiringTest.kt (the B pin moved with the code)
- **Commit:** 78d15d5

**2. [Rule 1 - Bug] Tight headings drew taller than CSS's box**
- **Found during:** Task 1
- **Issue:** `LineHeightStyle(Center, Trim.None)` pads a line below the font's height back up. H2 30/34 drew 71 px tall at density 2 where CSS draws 68, which moved everything below it down.
- **Fix:** `cssLineBox` reports lines times the line height, and lifts the text by the top padding.
- **Files modified:** OnboardingParts.kt, OnboardingTypeTest.kt
- **Commit:** 78d15d5

**3. [Rule 1 - Bug] Resting planes kept a centre of 0**
- **Found during:** Task 1
- **Issue:** `rest()` measured a plane after its layers first drew, and nothing drew it again.
- **Fix:** `ObItem.restAt` reports a change, and `tick` draws again.
- **Files modified:** OnboardingScreen.kt, OnboardingCamera.kt, OnboardingCameraTest.kt
- **Commit:** 78d15d5

**4. [Rule 2 - Security] The cable step in DEVICE-GAP**
- **Found during:** Task 3
- **Issue:** The plan's step 1 says `adb reverse tcp:7225 tcp:7225`. docs/android-distribution.md forbids that by hand: it maps the phone's port to the hub itself, which any app on the phone could then dial.
- **Fix:** The step says `adb reverse tcp:7225 tcp:7228`, which `pair_phone` with `mode: "usb"` sets up, and warns against the other.
- **Files modified:** android/DEVICE-GAP.md
- **Commit:** 2ebcfa0

### Other deviations

- **Owner flags: twelve, not six.** The plan's verify expects `grep -c '^- Phase 12 owner flag: '` to print 6. The orchestrator asked for four more, (a) to (d), as lines of the same form, and this plan found two more: the small-phone sizes and the cue's fill in right-to-left. The count of 6 is superseded, and every other Task 3 check passes.
- **P7.** It was run, not logged, on a second boot of the emulator with `-camera-back none`, with a full restore before each stop.
- **Aiming the virtual camera.** The camera was pointed at the poster with the emulator's `Walk_to_image_room` macro and a gRPC `setPhysicalModel` rotation, and posters were swapped with `adb emu virtualscene-image`.
- **Frame timing.** The software renderer's recording timestamps jitter, so the flight frames were matched to the pictures by content. Code read's t0 is the flight's start, about 1.1 s after the corners turn green, since the step waits 900 ms first.
- **`screen_off_timeout`.** It was set to 1800000 before its value was saved. It was put back to 2147483647, the value the emulator sets at boot, and is the same on the second boot.
- **io.openwhisper.** Its overlay bubble ran from the AVD's snapshot, and was force-stopped on the first boot for clean captures. No setting was changed.
- **`am force-stop` turns FSB's accessibility service off on the emulator.** It was turned on again through settings, on the emulator only.
- **Light** was captured after the fixes only, so it has no "before" column.
- **The Unpair check.** The panel reads the binding when it is composed, so the activity was started again (`-f 0x10008000`) after the file was planted. The planted dial, the emulator's own 127.0.0.1:7225, reached nothing: no reverse, no forward, and nothing listening there. The panel showed Reconnecting until Unpair.
- **The memory sentence** names the last code commit, 78d15d5.
- **Hebrew** was added to check the cue in right-to-left, and then reset with `pm clear`.

## Owner flags (raised in STATE.md, nothing changed for them)

1. Done after Skip says "Tap Pair on Overview", but the unpaired Overview's button reads "Scan pairing QR".
2. The README's pairing-page captures, in all 14 languages, still show the old pairing page.
3. German says "WLAN" outside the onboarding, while the onboarding keeps "Wi-Fi" (D-21).
4. UD-25: Skip on a phone with a binding returns to the panel rather than showing "Set up later.". There is no picture for it.
5. The Allow facts replace TS-CONSENT's "... or the default, to Off or Ask", and Pair no longer names `fsb-mcp-server pair --phone`.
6. A failed Wi-Fi pairing no longer shows a line on the unpaired Overview, only on Allow's "Can't find the computer" (12-08).
7. The title-case eyebrows read unusually in Spanish, French, Portuguese, Russian and Vietnamese (12-06).
8. The new French and Korean strings use curly quotes where older ones are straight, and the Arabic pair phrase uses guillemets (12-06).
9. "Don't pair" during an in-flight request cannot cancel it. If the computer accepts, the phone is paired while the onboarding shows Pair (12-07).
10. Android's words on Access follow stock Android, and Samsung names some differently, for example German "Eingabehilfe". This is logged for the S24 (12-06).
11. At 360 x 640 dp the steps are drawn larger than the small pictures, and Welcome's headline takes three lines.
12. In right-to-left languages the cue's fill still grows from the left, as the design's CSS has it.

## Deferred Issues

- **Docs.** The pairing steps in `docs/android-distribution.md` (lines 33 and 37) and the README's step still describe the Review page or the old first run. They are listed in `deferred-items.md` and belong with owner flag 2.
- **ROADMAP.md line 11** carries an emoji from before this phase. It is outside this plan's files and the plan's emoji check, and was not touched.

## Known Stubs

None. This plan's code changes only place text and planes, and no value it adds reaches the screen empty.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug`: 1669 tests, 0 failures, 0 errors (1 skipped, as before). Build successful. This ran after Task 1 and again after Task 2.
- **Captures.** `dark/` and `light/` hold 18 PNGs each, all 768 x 1664. `small/` holds 5 at 720 x 1280, and `motion/` 20. `rmse.txt` has 76 lines. `git status --short .context` printed nothing.
- **Task 3 checks:**
  - `grep -c '^## Phase 12' android/DEVICE-GAP.md` printed 1, and `grep -c 'Phase 12 note' .planning/REQUIREMENTS.md` printed 2.
  - The TS-CONSENT and OS-PHONE status lines are both still `[x]` (count 2).
  - ROADMAP lists `12-10-PLAN.md` and shows `| 12. Onboarding | 10/10` twice.
  - STATE has "Phase 12 outcome". The `Scan pairing QR`, `WLAN` and `UD-25` matches number 3, and the owner flags 12 (see Deviations).
  - The emoji scan of DEVICE-GAP, STATE and REQUIREMENTS printed 0.
  - `node android/check-forbidden.mjs` was clean (12 needles), and `node scripts/check-repo-boundary.mjs` passed.
  - The memory note names DEVICE-GAP.md.

## Next Phase Readiness

All ten Phase 12 plans are executed. Next are the deep code review and its fixes, then the verifier, through `/gsd-execute-phase` (D-04). The phase then waits for the owner's phone checks in android/DEVICE-GAP.md, "Phase 12: the onboarding", and for the owner's answers to the twelve flags.

## Self-Check: PASSED

- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingTypeTest.kt
- FOUND: .planning/phases/12-onboarding/deferred-items.md
- FOUND: android/DEVICE-GAP.md section "## Phase 12: the onboarding"
- FOUND: commit 78d15d5 (Task 1)
- FOUND: commit 2ebcfa0 (Task 3)
