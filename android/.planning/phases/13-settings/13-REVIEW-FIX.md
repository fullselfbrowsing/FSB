---
phase: 13-settings
fixed_at: 2026-12-23T01:03:27Z
review_path: .planning/phases/13-settings/13-REVIEW.md
iteration: 1
findings_in_scope: 9
fixed: 9
skipped: 0
status: all_fixed
---

# Phase 13: Code Review Fix Report

**Fixed at:** 2026-12-23T01:03:27Z
**Source review:** .planning/phases/13-settings/13-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 9 (2 Warning, 7 Info; fix scope "all")
- Fixed: 9
- Skipped: 0

All fixes were made and committed in the `wt-settings` worktree on `LakshmanTurlapati/settings-redesign`, as the orchestrator asked. No separate `/tmp` worktree was used. No commit has a Co-Authored-By trailer. The vendored server was not touched.

Final checks, all passing:
- `./gradlew :app:testDebugUnitTest :app:assembleDebug` on JDK 17:
  - 1786 tests;
  - 0 failures and 0 errors;
  - 1 test skipped, as before these fixes.
- `node android/check-forbidden.mjs`: clean.
- `node scripts/check-repo-boundary.mjs`: exit 0.

Each behavioural fix has a new unit test. For WR-01, IN-01 and IN-03, the new test was also run against the unfixed source, where it failed, then against the fix, where it passed.

## Fixed Issues

### WR-01: Leaving Settings during a handshake sends `mcp:ping` before `device:auth`, and the hub closes the socket

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt`
**Commit:** e754ace
**Status:** fixed: requires human verification
**Applied fix:**
- **New `openedSocket`.** It is set inside `SocketEvents.onOpen`, under the client's lock, and only while the socket is still current. That covers auth and pairing sockets alike. It is cleared in `resetRoundTrip` together with `authedPingSocket`.
- **`tick()`** now returns first thing for any socket that is not `openedSocket`, at any rate. So no `mcp:ping` can ever be queued ahead of `device:auth` or `device:pair`.
- **`restartPing()`** still restarts the authenticated socket as before. A socket still in its handshake, or a pairing socket, is now put on the current interval, a full interval away. It skips this when the socket has dropped or the client was shut down. So the 2 s task from the dial no longer carries on once the watch ends.
- **New tests:**
  - `noPingGoesAheadOfTheFirstFrameWhenTheWatchEndsDuringTheHandshake`: the reviewer's sequence. Fast watch, `openAuth`, slow watch, tick, and no ping. After `onOpen`, the slow ping goes out.
  - `aPairingSocketIsPingedOnlyAfterItsFirstFrame`.
  - `aSocketInItsHandshakeGoesBackToTheSlowRateWhenTheWatchEnds`: uses the real scheduler and checks `restartPing`.
- **Human check:** a slow Wi-Fi handshake with the owner leaving Settings mid-dial is still worth trying on a real phone.

### WR-02: Nearby terminal closes itself before the binding has been read

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPagesTest.kt`
**Commit:** 88f62c1
**Status:** fixed: requires human verification
**Applied fix:**
- **The close decision** is now a pure function, `terminalCloses(state, bindingRead)`. It is true only for Not paired once the panel's `binding` read has landed.
- **`TerminalPage`** now runs `LaunchedEffect(closes) { if (closes) back() }`, with `closes = terminalCloses(state, binding != null)`.
  - FSB off with the page restored after a recreation stays open: Not paired until the read lands, then FsbOff.
  - A binding forgotten from the terminal's side still closes the page, because the binding has been read by then.
- **Test:** `theTerminalPageDoesNotCloseBeforeTheBindingIsRead` walks the recreation sequence through `OverviewCopy.pairedButOff` and `connectionCard`, before and after the read. The page's source check is updated.
- **Not changed:** for the frame or two before the read, the header and the home card still say "Not paired", exactly as Overview's header does.
- **Human check:** rotate the phone, or switch dark mode, on Nearby terminal with FSB off.

### IN-01: `SettingsWrites`' lock does not cover the agent's `settings` writes, and the KDoc says it does

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentSettings.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWritesTest.kt`
**Commit:** 370871f
**Status:** fixed: requires human verification
**Applied fix:**
- **The shared lock.** `SettingsWrites.lock` is now `internal`. `AgentSettings.write` now does its fresh read, its compare and its whole-store save inside `synchronized(SettingsWrites.lock)`. The agent's write and the owner's write can no longer undo each other.
- **The tool's semantics are unchanged.** It reads and writes the same keys and values, and returns the same answers and refusals. It still runs none of the Settings followers. The only change is the lock. This is why the fix was applied rather than deferred under the project rule for IN-01.
- **Lock order:** client lock, then `AgentSettings`, then `SettingsWrites.lock`. Nothing done under `SettingsWrites.lock` takes the client's lock.
- **KDocs** of both files are reworded.
- **Test:** `anAgentWriteWaitsForAnOwnersWriteAndBothStay`. The owner's write is held between its read and its save. The agent's `screenshotPx` write must wait, and both values must stay. A source check pins the read and the save inside the lock.

### IN-02: The home card shows the loopback address and "USB cable" before the binding record is read

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionCard.kt`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionCardTest.kt`
**Commit:** 02b83d9
**Status:** fixed
**Applied fix:** the reviewer's alternative, leaving line 2 empty until `stored != null`.
- **New `read` input.** `cardLine2`, `cardLine2Text`, `cardLines` and `cardLabel` take it, defaulting to true.
- **While not read**, line 2 is empty, and the TalkBack name leaves it out. Not paired still says "No pairing is stored on this phone.".
- **How it is passed:** `ConnectionCard` and `SettingsTab` take `dialRead`, and `SettingsHost` passes `stored != null`.
- **Why the read was not hoisted:** `SettingsHostTest` pins it in `SettingsHost`, so it stays there. Entering the tab therefore shows an empty line 2 for a frame instead of a wrong address.
- **Test:** `lineTwoWaitsForTheRecord`.

### IN-03: A pong racing a reset can publish a stale round trip after a reconnect or Unpair

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt`
**Commit:** a7823b5
**Status:** fixed: requires human verification
**Applied fix:**
- **The answer** is published inside `roundTripLock`. The pong's `onRoundTrip(ms)` runs there only while `inFlight` is set and the socket's generation is still the current one.
- **The reset** `resetRoundTrip()` also publishes its null inside that lock. Answers and resets therefore reach `HandsetState` in the order they happened.
- **The generation check** moved inside the lock, so a late pong from a replaced socket can never consume the new connection's timed ping.
- **`onRoundTrip`'s KDoc and `roundTripLock`'s KDoc** now state the real threads and locks. `onRoundTrip` must not block, and must not take the client's or the ping's lock. This covers IN-04's first point too.
- **Test:** `aResetWhileAnAnswerIsPublishedEndsOnTheReset`. The answer's publish is held while `unbind()` runs on another thread, and the recorded sequence must end on null.

### IN-04: KDoc claims that do not hold

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt`; the `onRoundTrip` part is in `BridgeClient.kt`, commit a7823b5.
**Commit:** 95f8efa
**Status:** fixed
**Applied fix:**
- **`settingsWrite`'s KDoc** now says what callers really pass:
  - `scope` is the page's own `rememberCoroutineScope()`, cancelled when the page leaves;
  - the write finishes only because it starts undispatched and runs in `NonCancellable`;
  - the block holds the application's context alone.
- **Price as** is no longer described as going through `settingsWrite`. It runs the same launch inline around `UsageMeter.savePriceAs`.
- **`onRoundTrip`'s KDoc** was rewritten in the IN-03 commit, because that fix changed the very contract it describes.

### IN-05: The licence notice the user sees says "from the owner's design"

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt`
**Commit:** e1b88a6
**Status:** fixed
**Applied fix:**
- **Where the words live:** the notice is English-only by design. It is legal text in `OpenSourceLicences.kt`, not in any `strings.xml`. That file is the only place in the app that holds it.
- **The new notices:**
  - With the vault glyph: "Icons by Fonticons, Inc.: the onboarding and Settings icons, and the vault icon, from 6.6.0. https://fontawesome.com/license/free".
  - Without it: "Icons by Fonticons, Inc.: the onboarding and Settings icons. https://fontawesome.com/license/free".
- **Test:** `LicencesTest` pins both strings exactly, and fails if either notice contains "owner".

### IN-06: Export logs holds the Activity inside a non-cancellable IO copy

**Files modified:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PrivacyPages.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/PrivacyPagesTest.kt`
**Commit:** 06afee5
**Status:** fixed
**Applied fix:**
- **The copy** now uses `app.contentResolver.openOutputStream(uri, "wt")` and `DebugLog.of(app)`.
- **Test:** `exportRunsOffMainAndIsNotCancelled` now asserts that the non-cancellable block holds no `context.` and no `(context)`.

### IN-07: Small naming and dead-state leftovers

**Files modified:** `android/app/src/main/res/drawable/ic_flask.xml` renamed to `android/app/src/main/res/drawable/ic_magnifier.xml`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt`, `design/fsb/PROVENANCE.md`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsParityTest.kt`
**Commit:** 516cb31
**Status:** fixed
**Applied fix:**
- **The search icon:**
  - `ic_flask` is renamed to `ic_magnifier` with `git mv`, so its content and credit comment are unchanged.
  - Price as's search field and Help's research post now use `R.drawable.ic_magnifier`.
  - `PROVENANCE.md` lists `ic_magnifier`, in alphabetical order.
  - The new `theSearchIconIsTheMagnifier` test checks four things: `ic_flask` is gone; the path is `SettingsPriceAs.html`'s 16 x 16 magnifier; the credit line is intact; and both callers and `PROVENANCE.md` name it.
- **The unused scroll:** `places` is now built from the tabs other than Settings. `ShellScreenTest` is updated and asserts that nothing reads a Settings place.
- **Left as they are:** the historical planning documents (13-UI-SPEC, 13-09 and 13-11 plans, 13-RESEARCH, 13-PATTERNS, 13-09-SUMMARY) still name `ic_flask` as it was when they were written.
- **For the next merge:** the parent tree's Phase 12 branch still has `HelpScreen.kt` using `ic_flask`. This branch deletes that file, but the next merge back should confirm that nothing in Phase 12's later work adds a new `ic_flask` reference.

---

_Fixed: 2026-12-23T01:03:27Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
