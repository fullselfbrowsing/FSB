---
phase: 13-settings
plan: 14
subsystem: phone-app
tags: [kotlin, compose, emulator, design-parity, settings, round-trip, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "The whole new Settings tab: home, Nearby terminal, the six pages, menus, confirms, Price as, Help, Legal and licences (13-02 to 13-12); the old tab's code gone (13-13)"
provides:
  - "Every Settings picture the emulator can reach, 33 per theme plus the FSB-off home, captured at 384 dp and compared side by side in dark and light, with an RMSE line each (.context/settings-check, git-ignored)"
  - "Binding expires on Nearby terminal reads \"14 Feb (55 d left)\" as SettingsTerminalUsb.html line 78 draws it (fix 5d0ab80)"
  - "Measured: 2 s pings while the home card or Nearby terminal shows, 25 s elsewhere and in the background; the trace moves, goes grey and red, and stands still with Remove animations; a language change relaunches the activity and keeps the Language page"
  - "The list of what only a real phone can check, for 13-15's DEVICE-GAP section"
affects: [13-15, 13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Emulator design check: wm density 320 and wm size 768x(2H+96) give 384 x H dp inside the bars; crop 768x2H+0+48; side by side with magick +append (montage needs Ghostscript)"
    - "No uiautomator dump while FSB is bound: it connects UiAutomation, which unbinds FSB and drops its socket; screencaps and known coordinates instead"
    - "Putting animator_duration_scale back to null: put 1.0 first, then delete; a delete alone leaves the window manager's scale at its last value"

key-files:
  created: []
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt

key-decisions:
  - "Binding expires on Nearby terminal gives the day and what is left, \"14 Feb (55 d left)\", as the HTML draws it, and no longer wraps the Overview tile's \"until 14 Feb\" caption; the Overview caption keeps its own until"
  - "Border widths stay at the HTML's 1.5 dp (pill picture, switch borders) although the PNGs show 1 dp: Chrome floors CSS borders when it renders, and the UI-SPEC says the HTML's number wins"
  - "02/12 Price as loading is logged as not reachable rather than forced: UsageMeter installs at service start and on Overview, so the skeleton never shows on the emulator"

patterns-established:
  - "One design check per theme, each picture with a montage under compare/<theme>/ and a <theme>/ line in rmse.txt; a fix recaptures and keeps the before value on the same line"

requirements-completed: []

# Metrics
duration: 45min
completed: 2026-12-22
---

# Phase 13 Plan 14: Settings checked on the emulator against the owner's design pictures

**All 33 reachable Settings pictures per theme, plus the FSB-off home, compared side by side in dark and light on a read-only Android 15 emulator. One real difference was found and fixed: Binding expires now reads "14 Feb (55 d left)". The 2 s round trip, the trace, Remove animations and a language change all behave as decided.**

## Performance

- **Duration:** about 45 min (S1 check 17:46, emulator gone 18:24 CST)
- **Started:** 2026-12-22T23:40Z (about)
- **Completed:** 2026-12-23T00:25Z (about)
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- 68 captures (34 dark, 34 light), all 768 px wide, each with a side-by-side montage and an RMSE line in `.context/settings-check/rmse.txt` in the bilbao checkout (git-ignored, `check-ignore` passed).
- The dark pass found one real difference, the Binding expires row on three pictures. It was fixed in `SettingsCopy.bindingExpires` with a test beside it, then reinstalled and recaptured.
- The light pass found no difference of its own. The share of differing pixels per page (fuzz 8%) is nearly equal in the two themes, for example Appearance 0.0391 light against 0.0394 dark and Not paired 0.0093 against 0.0090.
- The live round trip, the trace, Remove animations and a language change were checked, and the emulator was put back exactly as restore.txt saved it, then killed.

## Task Commits

1. **Task 1: Set up the emulator and the throwaway terminal, then the whole dark pass, compared and fixed.** One fix commit: `5d0ab80` (fix), "draw Binding expires as the facts card does, without until".
2. **Task 2: The whole light pass, compared and fixed; the live round trip, trace, Remove animations and a language; then the emulator as it was.** No commit. No light-only difference needed code; its captures and logs are git-ignored scratch.

**Plan metadata:** see the docs commit for this SUMMARY.

## Setup and safety

- **S1, the Phase 12 precondition, held at 17:46:**
  - `adb devices -l` listed nothing, and no qemu or emulator process was running.
  - `git cat-file -e` found `12-10-SUMMARY.md` on `LakshmanTurlapati/lakshmanturlapati/check-gsd-progress`, so Phase 12's emulator check was done.
  - Port 5590 was free.
- **The instance:** the plan's own AVD `Medium_Phone_API_35` on port 5590, started `-read-only`, serial `emulator-5590`, with a logcat marker held on it.
  - Every adb command went through a wrapper (`tools/e.sh`) that always passes `-s emulator-5590` and refuses any other serial.
  - No other device or emulator appeared during the run.
  - Nothing touched the owner's S24, the Mac's FSB hub on 7225, any MCP server or `pair_phone`.
- **The throwaway terminal:**
  - It ran on Node built-ins on 127.0.0.1:7391 (`FAKE_PORT`, free by `lsof`, never 7225) and answered `mcp:ping` with `mcp:pong`.
  - The emulator reached it through `adb -s emulator-5590 reverse tcp:7225 tcp:7391`, the only reverse.
  - A cable binding was planted with `run-as` (`deviceId android-3f2a9c1d`, 55 days left).
- **Network:** wifi and data were off (`svc wifi/data disable`) from setup to the restore, with `restore.txt` saved first.
- **Restore:** at the end every value matched `restore.txt`: wm size and density reset, night mode no, window and transition scale 1.0, animator scale null, accessibility services null and off, wifi and data on. Then the reverse was removed, the terminal stopped, the app cleared and the emulator killed with `emu kill`.
  - Afterwards `adb devices -l` was empty, nothing listened on 7391, 5590 or 5591, and the emulator and marker pids were gone.

## The comparison

The design pictures are each 768 px wide, with the 80 dp tab bar included. The frame was set per picture height: 832, 932, 1066, 1128 or 1585 dp. RMSE is normalized; dark shows before and after the fix where the picture was recaptured.

Some differences hold on every picture and are not repeated in the table:
- sample values (ms, name, date, header status);
- the cable address where the pictures show Wi-Fi;
- the theme chosen (System here);
- line wraps from the HTML's hard `<br>` not being copied;
- 1 dp text-width differences.

### 01 Settings

| Picture | Dark | Light | Outcome |
|---|---|---|---|
| 01 Settings | 0.0486 | 0.0482 | Matches. Wordmark about 1 dp larger (logged). |
| 02 Nearby terminal | 0.0611, then 0.0603 | 0.0606 | **Fixed** in 5d0ab80, Binding expires. "This phone" shows `android-android3` from the planted id's shape (logged). |
| 03 Appearance | 0.0552 | 0.0528 | Matches. Pill picture border 1.5 dp against 1 dp (logged). |
| 04 Language | 0.0587 | 0.0567 | Matches. Arabic and CJK fallback fonts (logged, D-07). |
| 05 Agent and safety | 0.1135 | 0.1095 | Screenshot detail card (D-02, logged); Price as and Open accessibility settings checked in a scrolled shot. |
| 06 Session replay | 0.0465 | 0.0469 | Matches. |
| 07 Privacy and data | 0.0984 | 0.0979 | Install ID card (D-02, D-39, logged). |
| 08 Developer | 0.0651 | 0.0609 | No Experimental group (D-03, logged). |
| 09 Help | 0.0683 | 0.0691 | Matches. Line wraps. |
| 10 Legal | 0.0739 | 0.0704 | No Blocked row (D-03, logged). |
| 11 Blocked services | none | none | Not built (D-03), not captured. |
| 12 Open-source licences | 0.1006 | 0.1011 | Matches. Line wraps and text widths. |
| 13 Licence text | 0.1576 | 0.1495 | Matches. Wraps in the long licence body move every line below. |

### 02 Settings menus dialogs and states

| Picture | Dark | Light | Outcome |
|---|---|---|---|
| 01 Paired over USB | 0.0482 | 0.0486 | Matches. |
| 02 Terminal over USB | 0.0592, then 0.0584 | 0.0587 | **Fixed** in 5d0ab80, Binding expires. |
| 03 Reconnecting | 0.0462 | 0.0455 | Matches, including the grey trace. |
| 04 Disconnected | 0.0492 | 0.0482 | Matches, including the red trace. |
| 05 Terminal disconnected | 0.0608, then 0.0601 | 0.0600 | **Fixed** in 5d0ab80, Binding expires. |
| 06 Not paired | 0.0387 | 0.0382 | Matches. |
| 07 Approval timeout menu | 0.1080 | 0.1041 | The menu matches. The Agent page under it carries the D-02 card. |
| 08 Detail menu | 0.0434 | 0.0452 | Matches. No "more storage" item. |
| 09 Keep recordings menu | 0.0365 | 0.0371 | Matches. |
| 10 Storage limit menu | 0.0386 | 0.0392 | Matches. |
| 11 Price as | 0.0741 | 0.0737 | Matches. |
| 12 Price as loading | none | none | Not reachable (logged, see below). |
| 13 Price as a model | 0.1114 | 0.1074 | Matches. The Agent page carries the D-02 card, so Price as sits lower. |
| 14 Unpair | 0.0655 | 0.0636 | Matches. |
| 15 Unpair FSB off | 0.0698 | 0.0676 | Matches. |
| 16 Delete recordings | 0.0435 | 0.0425 | Matches. |
| 17 Reset metrics | 0.0431 | 0.0421 | Matches. |
| 18 Clear memory | 0.0497 | 0.0481 | Matches. |
| 19 Notifications off | 0.0482 | 0.0488 | Matches. |
| 20 Agent and safety notifications off | 0.1136 | 0.1108 | Matches, apart from the D-02 card. |
| 21 Debug mode on | 0.0636 | 0.0593 | No Experimental group (D-03, logged). |
| 22 Settings debug mode on | 0.0481 | 0.0488 | Matches. |
| FSB-off home (no picture) | 0.0497 | 0.0496 | Against 02/01. Matches D-38: grid only, stored address and transport, no ms, header "FSB off". |

### Fixed

- **Binding expires** (01/02, 02/02, 02/05):
  - The app drew "until 15 Feb (54 d left)" where `SettingsTerminalUsb.html` line 78 draws "14 Feb (55 d left)".
  - `SettingsCopy.bindingExpires` had wrapped the Overview tile's "until" caption. It now formats the day and puts it in the existing `settings_expires_left` string. It shows a day exactly when the tile shows its caption; Expired and the dash stay.
  - `SettingsCopyTest` pins "14 Feb (59 d left)" and keeps the Overview caption's own "until 14 Feb".
  - No string resource was edited. Commit `5d0ab80`.

### Logged, not fixed

- **Border widths:** the pill picture and switch borders are 1.5 dp in the HTML and 1 dp in the PNGs, because Chrome floors CSS borders when it renders. The UI-SPEC's rule that the HTML's number wins applies, so the app keeps 1.5 dp.
- **Fonts:** the Arabic and CJK names on Language draw in the system fallback fonts. D-07 allows no bundled fonts.
- **Deliberate differences from the pictures:**
  - the Screenshot detail card on Agent and safety (D-02);
  - the Install ID card on Privacy and data (D-02, D-39);
  - no Experimental group on Developer and no Blocked row on Legal (D-03).
  - 01/11 Blocked services is not built (D-03).
- **02/12 Price as loading:** not reachable. UsageMeter installs at service start and on Overview, so the skeleton never shows. It is left for a real phone rather than faked.
- **Wordmark:** about 1 dp larger. `Wordmark()` in ProductUi.kt draws the B as the shared `ic_agent` icon and was reused unchanged.
- **Text widths and line wraps:** the Pair, Reconnect and On badges differ by 1 dp. The hard `<br>` of the HTML is not copied, and sub-pixel text widths move the right margin.
- **Sample state:** the pictures use a Wi-Fi address, another name and date and an explicit theme; the emulator ran a cable binding on System. The "This phone" value `android-android3` comes from the planted id's shape; real ids are 16 bytes of base64url (`mintDeviceId` in `vendor/fsb/mcp/src/phone/device-session.ts`).

## Behaviour checked

- **Menus:**
  - Back closes them and the page stays; a tap outside closes them; an item tap saves and closes (10 s saved, then 20 s set back).
  - The Detail menu has no "more storage".
  - Choosing a model in Price as saves and goes back ("Claude Opus 4.7" showed, then the default was set again).
- **Confirms:** Back and Cancel close them, and the binding stays. The FSB-off Unpair body shows when FSB is off.
- **Round trip (D-15), light pass, pings as the terminal received them:**

  | Phase | Length | Pings | Interval |
  |---|---|---|---|
  | Settings home | 20.2 s | 11 | 1999 to 2001 ms |
  | Overview tab | 60.1 s | 3 | 24959 ms after leaving, then 25002 ms; the third is the instant ping on return, 10171 ms later |
  | Settings home again | 20.1 s | 10 | about 2000 ms |
  | Home key (background) | 60.1 s | 2 | 25626 ms after leaving, then 25001 ms |

  - The card showed the round trip while bound (1 to 8 ms on loopback).
  - Only the home card and Nearby terminal hold the 2 s ping (`ConnectionCard`'s `LifecycleStartEffect`). Opening Agent at about 18:22:40 stopped it. Back to home gave an instant ping at 18:22:56.8, and opening Language 1 s later went back to 25 s, with the next ping at 18:23:22.9.
- **Trace (D-16, D-11):**
  - With animations on, two captures 1 s apart differ in the trace box (AE 9454, 7.9%).
  - With all three scales at 0, and the app sent Home and brought back, captures 1 s and 2 s apart are identical (AE 0). The still frame matches the design, and the ms kept updating.
  - Grey while reconnecting and red once disconnected, in both themes.
- **Remove animations:**
  - With the scales at 0, a switch burst (frames about 50 ms apart) was final from frame 2. The Approval timeout menu was absent in frame 1 and full size from frame 2, with no scale-in.
  - With the scales back at 1.0, the same switch burst shows a mid-way frame 2 (3796 px off the final frame).
- **Language (D-19, D-29):**
  - Choosing Deutsch relaunched `ConsentActivity`: `wm_relaunch_resume_activity` at 18:23:00.004, destroy then create in the same process. The words were German (Sprache, Gekoppelt, Einstellungen, Überblick), and the Language page stayed open with Deutsch checked.
  - Choosing "Same as phone" relaunched it again. English came back, the page stayed, Same as phone was checked, and `cmd locale get-app-locales` printed `[]`.
  - The header stayed Bound throughout, and the 25 s pings kept their schedule with no re-dial.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Binding expires did not match the picture**
- **Found during:** Task 1 (dark 01/02, 02/02, 02/05)
- **Issue:** "until 15 Feb (54 d left)" where the HTML has "14 Feb (55 d left)"
- **Fix:** `SettingsCopy.bindingExpires` formats the day itself instead of wrapping the Overview caption. The fix is in `SettingsCopy.kt` and its test, which are not in the plan's file list: the words are composed there, not in the page that draws them. No string resource was edited.
- **Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt`
- **Commit:** 5d0ab80

**2. [Rule 3 - Blocking] `magick montage` needs Ghostscript, which is not installed**
- **Fix:** the side-by-side is built with `magick <picture> <capture> +append`, the same pair at the same scale.

**3. [Rule 3 - Blocking] Another app's floating overlay on the AVD**
- **Issue:** `io.openwhisper` drew a mic overlay over the captures.
- **Fix:** `am force-stop io.openwhisper` in both passes. The AVD ran `-read-only`, so nothing of this persists.

**4. [Rule 3 - Blocking] uiautomator dumps unbind FSB**
- **Issue:** the plan allowed taps from a `uiautomator dump`, but a dump connects UiAutomation, which suppresses other accessibility services. FSB was unbound, its socket dropped, and the phone re-dialled afterwards.
- **Fix:** while bound, only screencaps and coordinates from the UI-SPEC's dp times 2 plus the bar.

**5. [Rule 3 - Blocking] Taps missed after a resize**
- **Issue:** at 832 dp the Developer row and the Settings tab sit behind or past the tab bar, so taps went to Safeguard or the launcher.
- **Fix:** navigate at 932 dp, then resize for the capture. Developer, Legal and Help were recaptured.

**6. [Rule 3 - Blocking] The adb transport reset at about 18:18 CST during raw screencap bursts**
- **Issue:** the transport id moved from 1331 to 1332, the logcat marker died and the reverse was dropped. Meanwhile the emulator's own 7225 led nowhere; the Mac's 7225 was never dialled.
- **Fix:** the reverse was added again to 7391 only, a new marker was started (run.txt updated), and the phone re-dialled.

**7. [Rule 1 - Bug] The animator scale did not come back with a plain delete**
- **Issue:** `settings delete global animator_duration_scale` leaves the window manager's live scale at its last value, 0. The setting read null while the trace still stood still.
- **Fix:** `settings put ... 1.0` (the trace moved again, AE 9380), then `settings delete`, so it reads null as saved. The restore used the same order.

Smaller slips, all harmless: a stray tap at 1,1 on the launcher, and a Back that left Agent before a burst, so one tap opened Legal.

**Total deviations:** 7 (1 code fix, 6 to the method of the check). **Impact:** the only code change is the Binding expires words. Nothing else in the app changed.

## Issues Encountered

None beyond the deviations above. Task 2 needed no code, so it has no commit of its own.

## For 13-15: only a real phone can check these

These go in the Phase 13 section of `android/DEVICE-GAP.md`:
1. The round trip against a real FSB server over Wi-Fi (LAN listener) and over the cable (`adb reverse` to the Mac's 7225). The emulator used a throwaway terminal on 7391.
2. The Wi-Fi form of the Nearby terminal page (the address and transport as the pictures draw them).
3. TalkBack on the new pages, menus and confirms.
4. A Samsung (One UI), and the owner's S24 on Android 17: menus, confirms, the language relaunch and the 2 s round trip.
5. 02/12 Price as loading: the skeleton, on a fresh install before UsageMeter has a price.
6. A real device id's name in "This phone".
7. The Arabic and CJK fallback fonts on a real phone's system fonts.

## Next Phase Readiness

- 13-15 can write the DEVICE-GAP section from this SUMMARY and `.context/settings-check/` (rmse.txt, notes.txt, pings.log, trace/).
- The full unit suite and assembleDebug pass on the branch.
- The emulator is gone and the bilbao checkout was not touched outside its git-ignored `.context/settings-check/`.

## Self-Check: PASSED

- FOUND: `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsCopy.kt`
- FOUND: `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt`
- FOUND: commit `5d0ab80`
- FOUND: 34 dark and 34 light captures, all 768 wide, with 68 montages and 68 RMSE lines
- FOUND: Task 1 and Task 2 verify commands passed (Task 2 after the restore: suite and assembleDebug exit 0, FAKE_PORT closed, serial gone)
