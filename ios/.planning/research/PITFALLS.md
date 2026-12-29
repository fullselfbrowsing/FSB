# Pitfalls Research

**Domain:** An on-phone XCUITest runner and a SwiftUI app that drive an iPhone over FSB's existing MCP contract, as the twin of the Android app (sideloaded, development-signed, same Wi-Fi only)
**Researched:** 2026-12-28
**Confidence:** MEDIUM

This file is for the roadmapper and the planners. `sources/architecture.md` already names the risks. Below they are made operational: what a phase must refuse to ship, how the failure shows itself early, and which of the fourteen phases owns the prevention.

Nothing has been run on an iPhone. Every statement about how an iPhone behaves comes from Apple's documentation, from other projects' maintainers and source, or from other people's reports. Each pitfall says which. Where this file reasons from those facts to a consequence nobody has reported, it says so.

Overall confidence is MEDIUM for one reason: the facts from Apple and from this repository are solid, but the facts that decide the project (the icon start, survival, typing, the app in front) rest on one project's source and a handful of reports, and Phase 1 has not happened.

## How to read the evidence

| Mark | Meaning |
|---|---|
| [A] | Apple's documentation, release notes or headers |
| [M] | A statement by a project's maintainers, in their docs, release notes, issue replies or source comments |
| [S] | Several independent reports |
| [1] | One report |
| [R] | Read in this repository on 2026-12-28 |
| [I] | Reasoned here from the facts cited beside it. Nobody has reported it. Treat it as a question for a device check |

iCTRL's own speed and reliability figures are the maintainers' measurements of their own product. They are cited as claims to test in Phase 1, never as evidence that FSB will reach them.

## Rechecks made on 2026-12-28

Three time-sensitive facts were read again from their primary pages.

**(a) Typing on a physical iPhone with iOS 27: no fix.**

- Apple forum thread 849249 was read on 2026-12-28. The first request was answered with HTTP 429, and a plain request was sent to Apple's human-check page, which was not pursued. A second request through the fetch tool returned the thread. Its title is "XCUITest text entry drops characters on physical iOS 27 devices since Xcode 27 GA (FB24932647)". It has two posts, both dated "Oct '26", 3 boosts and 516 views. Neither post is from Apple. No fix is named.
- The reply, from a second developer on iOS 27.0.1, adds three things the source document does not carry:
  - "A device reboot gives roughly 10 to 25 minutes of correct typing before the fault returns." [1]
  - Typing speed, locking and unlocking, and restarting the runner made no difference. [1]
  - A workaround that needs a Mac: mirror the iPhone's screen in QuickTime Player (File > New Movie Recording, with the iPhone as the camera) and leave QuickTime open. The writer calls it a stopgap. [1]
- Both posters quote the same log line: "testmanagerd: Failed to resolve displays. Defaulting to generic keyboard sender." [S, two people]
- Apple's release-notes index, read the same day, lists Xcode 27.3 as the newest. The 27.2 and 27.3 notes hold no fix for text entry from a UI test on a physical device. The fix numbered 181945323 in 27.2 is about keyboard and mouse input to older simulators in Device Hub, and the thread's author says it is a different fault. [A]
- Appium issue 23140, read the same day (closed as not planned on 2026-09-20, last comment 2026-11-18): its maintainers reproduced the keyboard hiding and returning at every XCTest text call on a physical iPhone SE on iOS 27.0 and on a 27.2 beta, in plain XCTest with no Appium code. In their tests the text itself arrived in full. Setting the value through the accessibility client failed. Taps on visible keys caused no hide. [M]

**(b) iCTRL: no newer release, one new known fault.**

- The newest release is v1.98.26, published 2026-12-24, which is the version the source document read. The repository was last pushed the same day. Read on 2026-12-28 through GitHub's public API.
- Open on that day: six issues (#13, #14, #16, #18, #19, #20) and three pull requests (#12, #15, #17).
- The v1.98.26 notes add facts the source document does not carry:
  - A known issue: "`double_tap` may not register as a double tap", seen in Safari's address bar on an iPhone 11. [M]
  - A fix for a runner crash on elements with infinite or null frames. [M]
  - Typing and dragging were tested on one phone only, an iPhone 11 on iOS 27.2. [M]
  - Touches on the foldable iPhone Duo's inner display were fixed, but split view there is "not fully verified". [M]
- Issue #18 is still open. Its reporter traced touches that returned success and did nothing to the phone's second display. The same person wrote that the "Automation Running" banner never appeared on that phone. [1]
- Issues #16 and #19 and pull request #12 report that free-account signing tools (SideStore 0.7.0, iLoader) refuse or mishandle the runner's nested test bundle. [S]

**(c) Appium's "run preinstalled WDA" guide: the Mac-side launch is off on iOS 27, and the icon start is not mentioned.**

- Read on 2026-12-28. The page carries the date 2026-10-28.
- "On iOS/tvOS 27+, this `devicectl` launch fallback is disabled." The reason given is that a runner launched by `devicectl` on that stack "never enters the background and never starts its HTTP server" (appium/appium#22636, whose report quotes "Failed to background test runner within 30.0s", error 10300). [M]
- A preinstalled runner on iOS 27 is started over RemoteXPC from the computer. With no tunnel the session "fails immediately". [M]
- The guide says nothing about starting the runner from its Home Screen icon. That route rests on iCTRL's README and source and on its users. [M] [1]
- The guide adds that the runner must not carry embedded `Frameworks/XC**` copies, and that a runner installed by an earlier `xcodebuild` session still has them and "can cause the runner process to exit before starting its HTTP server". [M]

## Where the source document needs correcting

None of these overturns the plan. Each changes a Phase 1 row or a later phase's design.

1. **S8 can pass falsely.** The thread's reply reports 10 to 25 minutes of correct typing after a restart. A typing test run soon after the phone restarts may pass and the same test may fail an hour later. S8 needs a run at least 40 minutes after a restart and a repeat at the end of S2's eight hours. (Pitfall 15.)
2. **"Until Phase 7 the pairing code reaches the runner from the Mac at launch" names no route that is expected to work.** The Mac-side launch that carries environment variables is `devicectl`, and S1 itself expects it to fail on iOS 27. If only the icon start works, nothing in the source says how the code gets in. Phase 1 must pick a route. (Pitfall 3.)
3. **"Group ids are derived from the team at build time" cannot hold for Phase 14's unsigned build.** Whoever signs it has a team that was not known when it was built. The ids must be set at signing time or read at run time. The same is true of FSB's own bundle ids, which own-app refusal depends on. (Pitfalls 23 and 26.)
4. **The stop rules leave out acting.** The source says any failure other than S1, S2, S8 and S16 "changes a later phase, not the decision". If S7 fails on both the public and the private path on the owner's phone, there is no product. This file treats that as a stop to bring to the owner. (Stop conditions, below.)
5. **The first-time cable may not be needed.** Xcode 27's release notes describe pairing an iPhone on iOS 27 from Device Hub "without requiring a cable" ("Pair Nearby Device…", 179418483). [A] This is pairing from the Mac. It is not the on-phone "Pair with app" row, for which this research also found no Apple page. S15 should record which pairing was used.
6. **"A free Apple ID gives three app slots (FSB needs two)" is true and tight.** A free-account signing tool that is itself a sideloaded app takes one of the three. [M, iCTRL README] None is left for any separate sideloaded helper, so Phase 13's mount has to live in FSB's own app, and Phase 14's docs must say that FSB fills the account.
7. **The server's package pattern is stricter than stated.** It rejects hyphens, as the source says, and it also rejects a segment that starts with a digit, and it accepts underscores. Apple allows letters, digits, hyphens and periods, and says bundle ids are case-insensitive. [A] [R, `mcp/src/phone/browser-entry.ts:33`]
8. **Counts.** The quoted literal `'android'` appears 50 times in 11 files under `mcp/src` (the source says about 45 sites), and three more places test the key prefix `'android-'`. Nine Kotlin test files name `mcp/src` directly (the source says ten; a helper may account for the tenth). [R]
9. **The banner.** The source says the banner cannot be hidden. One report says it never appeared on a foldable iPhone. [1] S3 must record what the owner's phone shows, and no design may assume either answer.
10. **Phase 1 has no row for system surfaces.** None of the sixteen rows asks what the runner can read of the things drawn over the app in front: a permission alert, a notification banner, the share sheet, the keyboard's suggestion bar. Reading, the one-time-code refusal and approvals all depend on the answer. This file calls the missing row S17. (Pitfalls 12, 13 and 18.)

## Stop conditions

A row here ends or pauses the whole project, not a phase. The first four are the source document's own stop rules. The rest are this file's recommendations, marked as such.

| Stop | What dies | Tested by | Pitfall |
|---|---|---|---|
| The runner does not start from its icon with no cable | The on-phone route. What remains is a Mac-attached product to bring back to the owner | S1 | 3 |
| The runner does not stay alive and answering | The same | S2 | 6, 7 |
| Typing fails by every method, at any time after a restart | Work stops until Apple fixes typing | S8, run late as well as early | 15 |
| The app in front is not always known from the system | Work stops: every rule is keyed on it | S16 | 10 |
| Recommended: touches fail on every path on the owner's phone model | Acting. Not in the source's stop rules | S7 | 17 |
| Recommended: no approval channel exists that only a person can use | Use outside tests, not the build. Guardrails cannot ship | S11, and the in-app fallback | 21, 22 |
| Policy, at any time: a plan signs for other people with the owner's team, or sends a build to the App Store, TestFlight, ad hoc or notarization | The owner's developer account | Review of every plan in Phases 3 and 14 | 34 |

## Critical Pitfalls

Thirty-eight pitfalls in eleven groups: process (1 to 2), the runner's life (3 to 9), reading (10 to 14), acting (15 to 20), guardrails (21 to 25), two processes (26 to 29), Swift 6 (30), parity (31 to 32), signing (33 to 34), the server and the repository (35 to 36), and later phases (37 to 38).

### Pitfall 1: A Phase 1 that measures a simulator, Xcode's harness, or a phone that has just restarted

**What goes wrong:**
`MEASUREMENTS.md` fills with rows that look like answers and are not about the product. Three ways it happens:

- A row is answered on a simulator. The simulator has no Local Network privacy, no hardware buttons, no disk image to mount and no passcode prompt, and the iOS 27 typing fault does not show there (Appium's maintainers: "Simulator: ok. Real device: this issue").
- A row is answered while Xcode runs the test (Product > Test) with a debugger attached. That build carries Xcode's scheme settings and bundled XCTest frameworks, and it was started by the Mac. The product is started by an icon tap with no Mac.
- The typing row is answered a few minutes after the phone restarted, inside the window in which typing is reported to work.

**Why it happens:**
The Mac half of Phase 1 comes first and produces green output. The Android spike did the same: it measured fixtures and no phone, and the first real phone tour on 2026-12-16 found the snapshot, scrolling, gesture waits and verification wrong after their phases were marked done. The fixes are the quick tasks of that day in Android's `STATE.md` (261216-0id, 261216-0s3, 261216-11l, 261216-2pi).

**How to avoid:**
- Every row in `MEASUREMENTS.md` carries: the phone's model, the iOS build, the runner's build id, how the runner was started (icon, Xcode, `devicectl`), whether a cable or debugger was attached, and minutes since the phone restarted.
- A row counts only if the runner was installed as it will ship (built for testing, XCTest frameworks removed, re-signed, installed as an app) and started from the icon with no cable and no debugger.
- A simulator row is written as "simulator, not evidence" or not written.
- S8 is run three times: within 5 minutes of a restart, at least 40 minutes after it, and at the end of S2's eight hours.
- An unanswered row says "Not checked". Phase 1 ends with a go or no-go only when S1, S2, S8 and S16 have device rows.

**Warning signs:**
- A row with no start method or no build id.
- "Works in Xcode" anywhere in the measurements.
- S8 answered once.
- The go or no-go is written before the owner's phone has been connected.

**Phase to address:** Phase 1.

**Source and confidence:** HIGH for the Android history (the source document's appendix and Android's `STATE.md`). [R] MEDIUM for the typing window. [1] HIGH that the simulator lacks Local Network privacy (TN3179: "The simulator doesn't support local network privacy"). [A]

---

### Pitfall 2: Phases closed before their device checks, a device log that cannot be counted, and two device plans at once

**What goes wrong:**
Each phase ends with tests green on the Mac and a list of checks "to make by hand". The list grows. Checks written for one design stay in the file after the design changes. Nobody can say how many are open. Then one session on the phone finds faults in three finished phases at once.

**Why it happens:**
Android's `DEVICE-GAP.md` is 1,240 lines. Most entries end "No phone or emulator was used". It has no status field, so open checks cannot be counted, and many checks carry later notes such as "Superseded on 2026-12-16" beside the original text. Android's Phase 13 was built in its own worktree beside Phase 12, and its entry records that no run had seen the two phases' flows together after the merge. On an iPhone the pressure is stronger: every runner start needs the owner present for the passcode, and nobody may touch the owner's iPhone unless asked.

**How to avoid:**
- `ios/DEVICE-GAP.md` is a table from its first commit: ID, phase, check, expected result, status (open, passed, failed, retired), date, phone model, iOS build, runner build id.
- A phase is not marked done while it has open checks, unless the owner says so in writing for named IDs.
- A change that alters what a check expects rewrites or retires that check in the same change. No "superseded" notes beside stale text.
- Each phase's device checks are written before the phase's code, batched into one session with the owner, with the build id to install.
- One device plan at a time. Two phases are never built side by side in worktrees if both end in device checks.
- Before any check through MCP, record which server build is the hub. A phone attaches to the hub, and an older hub left running on the Mac answers for a newer build.

**Warning signs:**
- A phase summary that says "device check pending".
- A check that names a screen or a word the app no longer has.
- A count of open checks that nobody can give in one command.
- Two plans in one wave that both install on a phone or a simulator.

**Phase to address:** Every phase. The table's layout is set in Phase 1.

**Source and confidence:** HIGH. Android's `DEVICE-GAP.md`, its `v1.0-MILESTONE-AUDIT.md` and the source document's appendix. [R]

---

### Pitfall 3: The icon is the only way in, and nothing says how the pairing code reaches the runner (STOP CONDITION: S1)

**What goes wrong:**
The plan builds Phases 3 to 6 on a runner that receives its pairing code "from the Mac at launch". On iOS 27 the Mac-side launch is the one Appium turned off, because a runner launched by `devicectl` does not go to the background and never starts serving. If the icon start is the only start that works, a launch from the Mac carries nothing, and the runner has no screen to type a code into.

A second form: S1 is answered with the build Xcode installed. Appium's guide says a runner installed by an `xcodebuild` session still carries bundled XCTest frameworks and can exit before it serves. iCTRL deletes those frameworks so the runner binds to the phone's own copy.

**Why it happens:**
`devicectl` can launch with environment variables, so it looks like the natural route. The Appium finding is about the launch, not about the variables.

**How to avoid:**
- S1 tests five things separately and records each: icon start of the shipped-shape build; icon start of an Xcode-installed build; `devicectl` launch; a start by opening the runner's link from another app (iCTRL's runner reads a launch link [M], and if this works the FSB app can offer a Start button); and whether the runner process stays alive after its first move to the background.
- Phase 1 also picks and tests the pairing-code route for Phases 3 to 6. Candidates, in order of preference:
  1. A link the owner opens on the phone (a custom URL scheme handled by the runner). iCTRL captures a launch URL in the runner. A link is not authenticated, so it may carry only the one-time pairing token, which is useless after 60 seconds and useless without the pinned certificate. It may never carry a command. (Pitfall 21.)
  2. The runner reads the QR itself in the short time it is in front. This needs a camera prompt and a screen in a process that has none by design.
  3. `xcodebuild test-without-building` with the code in the test run's environment, for development only. It needs the Mac and is not the shipped start.
- If none works, the app and its QR camera (Phase 7) move ahead of Phase 3. Say so in the roadmap as a branch.
- The icon start is the only supported start in every plan. No plan may depend on starting or restarting the runner from the Mac.

**Warning signs:**
- A Phase 3 plan step that runs `xcrun devicectl device process launch` to hand over a code.
- A runner that works when started from Xcode and exits when started from the icon.
- "Failed to background test runner within 30.0s" or error 10300 in the device log.

**Phase to address:** Phase 1 decides. Phase 3 builds on the decision.

**Source and confidence:** HIGH that Appium disabled the `devicectl` route on iOS 27 and why. [M, read 2026-12-28] MEDIUM that the icon start works: iCTRL's README and one user on iOS 27.2.1. [M] [1] The gap in the pairing-code route is reasoned here. [I]

---

### Pitfall 4: The first start has three system prompts, a passcode nobody can automate, and a self-suspend that kills the launch

**What goes wrong:**
On the first start iOS asks for three things: the passcode for UI automation, notifications, and Local Network. iCTRL's source records what goes wrong around them:

- The passcode prompt can interrupt XCTest's start-up so the test never runs. Its authors saw the prompt stay up for more than six minutes and found no safe way to restart the start-up from inside the process: a second attempt aborted with "shared symbolication service already set".
- A runner that sends itself to the background while the passcode prompt is up cancels the authorization and the launch dies. A lock check does not see this prompt, because the phone is unlocked while it shows.
- Shortening XCTest's state timeout before the test starts made "enabling automation mode" time out, and the runner exited by itself.

If the runner suspends before the Local Network alert is answered, its first dial is refused with no alert and no record (Pitfall 27). If notifications are refused, there are no approvals at all (Pitfall 22).

**Why it happens:**
A runner has no screen, so it wants to leave the foreground at once. The prompts are drawn by other processes and arrive in an order the runner does not control.

**How to avoid:**
- The runner stays in front until all three answers are in. It suspends only when its scene is active again and nothing covers it. iCTRL uses the scene's activation state (`foregroundInactive` means something is in front) because UIKit keeps it up to date without XCTest.
- No timeout or swizzle is applied before the test method has started.
- No in-process retry of XCTest's start-up. A dead start means an icon tap, and the app's setup page says so.
- The order of the first start is designed, not left to chance: passcode, then notifications, then the first dial for Local Network. Each has a sentence in the app's onboarding that tells the owner what will appear.
- Every start and restart of the runner is an owner action with the phone unlocked. No design restarts the runner unattended.

**Warning signs:**
- The runner's icon opens and closes within a second or two.
- "Timed out while enabling automation mode" in the device log.
- The phone never lists the runner under Settings > Privacy & Security > Local Network.
- A plan that says "the app restarts the runner when it finds it dead".

**Phase to address:** Phase 1 (S1, S3, S11, S13) observes. Phase 3 builds the start sequence. Phase 7 writes the onboarding around it.

**Source and confidence:** MEDIUM. iCTRL's source comments (`EarlyURLHook.m`, `QuiescenceDisabler.m`) and README. [M, one project] The passcode at the first automation after each start: Apple and several reports, per the source document. [A] [S]

---

### Pitfall 5: The developer disk image is lost at every restart, belongs to one iOS version, and needs the internet

**What goes wrong:**
The runner opens and closes at once, and nothing on the phone says why. The cause is that `testmanagerd` exists only while the developer disk image is mounted, and a restart unmounts it. On iOS 26.4 and later the image is fetched with a signing ticket from Apple for that phone, so the first mount needs the internet. An automatic iOS update overnight restarts the phone, changes the image it needs, and may move the phone ahead of what the installed Xcode knows.

**Why it happens:**
The mount happens silently when Xcode sees the phone, so during development it is never noticed. The source document records that the mount broke at iOS 26.4 and changed twice in December 2026.

**How to avoid:**
- The runner's self-test and the app's Overview name this state in words: "The developer disk image is not mounted. Connect to the Mac, or …". A dead runner with no reason is not acceptable.
- S15 writes down the exact steps and time after a restart, with the Mac near and with no cable.
- The README lists the iOS versions checked on a phone, with the date. The owner is told that automatic iOS updates will stop FSB until the Mac has remounted the image.
- S1 records the phone's iOS build beside the Xcode build. iCTRL's notes mention a test phone on iOS 27.4 while Apple's newest Xcode notes are for 27.3, so a phone ahead of Xcode is a case to expect.
- Nothing before Phase 13 promises a restart with no computer.

**Warning signs:**
- The runner worked yesterday and exits today, and the phone restarted in between.
- A README sentence such as "FSB survives a restart".
- A check that passed on one iOS point release is cited for another.

**Phase to address:** Phase 1 (S15). Phase 3 (the self-test's words). Phase 13 (the mount from the app). Phase 14 (docs).

**Source and confidence:** MEDIUM. iCTRL's README for the daemon and the unmount. [M] The source document's notes for iOS 26.4 and later. [1] [S]

---

### Pitfall 6: The runner dies quietly (STOP CONDITION: S2)

**What goes wrong:**
The runner is one test that never returns. Anything that ends the test or the process ends FSB until the owner taps the icon and enters the passcode. The ways to die that other projects have recorded or that follow from the platform:

- **An XCTest failure ends the test.** A failed interaction records a failure, and a test that stops at its first failure stops the runner. WebDriverAgent ships a failure-proof test case for this reason (recalled from training, not re-read today).
- **An Objective-C exception that Swift cannot catch.** iCTRL's source: reading `exists` threw inside XCTest on a background queue and killed the runner with SIGABRT, because "`try?` catches only Swift `throws`". Reading one undocumented property killed it with SIGBUS, which nothing can catch.
- **A Swift trap.** Integer overflow, a forced unwrap, an index out of range, or an actor-isolation check (Pitfall 30). Kotlin code that wraps on overflow becomes Swift code that crashes (Pitfall 31).
- **Odd values from the tree.** iCTRL v1.98.26 fixed a crash on elements with infinite or null frames.
- **Both volume buttons.** Holding them ends the XCTest session. FSB cannot intercept it, cannot clean up, and cannot delete the pairing.
- **Memory.** Full-resolution screenshots and large trees are the likely peaks. Not found in any report; a guess to measure.
- **A `testmanagerd` crash** shows as a stall of about 60 seconds.

**Why it happens:**
A test process is built to end. Everything in XCTest assumes a failure should stop work and be reported to a computer that is not there.

**How to avoid:**
- The test case is failure-proof from the first Phase 3 commit: failures are logged and never stop the test.
- Every XCUITest call goes through one small Objective-C function that catches exceptions and returns an error. Swift packages cannot mix Swift and Objective-C in one target, so `FSBAutomation` needs a second, Objective-C target for it. Plan that target.
- No private property is read in a loop. Each private call is named in `docs/`, has a check, and is tried once in the start-up self-test, where a crash is seen at start and not mid-task.
- Frames are checked for finite numbers before any arithmetic or JSON.
- Arithmetic ported from Kotlin uses wrapping operators where Kotlin wrapped, and the shared vectors include the overflow cases.
- The server learns of a death by the dropped socket. The phone's standing notification must not go on saying FSB is on: test what it shows after both volume buttons are held (S3).
- S2 is run with the shipped-shape build and includes: cable removal, app switches, lock and unlock, Low Power Mode, eight hours idle, a call into an app that then crashes, and holding both volume buttons.

**Warning signs:**
- The phone drops out of `list_browsers` with no close frame.
- A crash log under Settings > Privacy & Security > Analytics & Improvements > Analytics Data whose name starts with the runner's.
- The standing notification still present after the runner is gone.
- Any `try?` wrapped around an XCUITest call as its only protection.

**Phase to address:** Phase 1 (S2, S3). Phase 3 (failure-proof test, exception shim, self-test). Every later phase that adds a private call.

**Source and confidence:** MEDIUM. iCTRL's source comments and release notes for the exceptions, the signals and the frames. [M, one project] The volume buttons: maintainers, per the source document, and the banner's own text quoted in iCTRL issue #2 ("Hold both volume buttons to stop"). [M] Memory is a guess. [I]

---

### Pitfall 7: XCTest records the screen and fills the phone, and the scheme setting does not reach an icon start

**What goes wrong:**
Since Xcode 15 a UI test records the screen by default and keeps the video unless the test passes. A test that runs for hours and ends killed never passes. iCTRL's README reports tens of gigabytes of "System Data" left on phones by older runners, kept in `testmanagerd`'s own folder, untouched by a restart. Its way to clear them is a script run from a computer with the phone on a cable. The source document cites 60 to 86 GB on iOS 27.2.

The trap inside the trap: the obvious fix is the scheme or test plan setting that turns automatic capture off. iCTRL sets it, and also disables recording at run time in the runner. A scheme belongs to Xcode's harness. A runner started from its icon has no scheme. [I]

**Why it happens:**
The recording is invisible. It is not in the runner's container, so the app's storage figure does not show it.

**How to avoid:**
- Recording is turned off at run time at the top of the test, before anything else, and the self-test reports the result by name.
- S2 reads the phone's free space before and after the eight hours, and after a ten-minute scripted loop.
- This private call has no public fallback that is known. Say so in `docs/`. If the call is missing on some iOS version, the runner refuses to run for long and says why. It does not run on and fill the phone.
- Phase 1 asks one more question: does a test that returns normally free its recording? If yes, it is a public way out for a planned stop.
- The README tells anyone who ran an early build how to see and clear what it left.

**Warning signs:**
- Settings > General > iPhone Storage shows "System Data" growing by gigabytes a day.
- Free space falls while FSB is idle.
- The fix exists only in the `.xcscheme` or a test plan.

**Phase to address:** Phase 1 (S2). Phase 3 (the disabler and the self-test).

**Source and confidence:** MEDIUM. iCTRL's README and its project file. [M] The sizes: the source document. [M] That the scheme setting does not apply to an icon start is reasoned from iCTRL doing both. [I]

---

### Pitfall 8: A hung call cannot be cancelled, and the code around it makes that worse

**What goes wrong:**
An XCUITest call that hangs holds the only queue. Three mistakes turn one hang into a broken session:

- **The watchdog is on the main actor.** XCUI types are main-actor types and their calls block the main thread for seconds. A timer or task that needs the main actor cannot fire while the call it is meant to watch is running. The agent then waits out the server's 30 seconds.
- **Calls queued behind the hung call run later.** iCTRL's manual tells agents that queued calls "will still run later, so do not resend them". For FSB that is a tap the agent believes failed, landing minutes later on a different screen.
- **The call was aimed at an app that left the screen.** iCTRL's source: a live query against a backgrounded app waits out XCTest's own timeout, about 16 seconds, repeatedly. One tap ran for 97.9 seconds and stalled every call behind it. Issue #14 reports a tap that was still running eight minutes later, and the reset that was meant to run beside the queue also blocked.

**Why it happens:**
There is no cancel. The check that would avoid the hang (is the app still in front?) is itself slow and, on iOS 27, can lag by seconds (Pitfall 10).

**How to avoid:**
- The watchdog, the socket and the ping live off the main actor and never wait on it. The watchdog answers the agent well inside 30 seconds with a reply that says the action may still happen.
- When the watchdog fires, every call queued behind the hung one is answered "not run" and dropped. It is never run later.
- While an abandoned call is still inside XCTest, the runner accepts no call that touches the screen and opens no approval prompt (Pitfall 21). It answers with a named code.
- Before any live query, the runner checks that the target app is in front, with a short budget. A ref whose app is not in front is refused without a query.
- A gesture is never retried after a timeout or a dropped socket. This is Android's recorded rule, and it holds here for the same reason.
- If the abandoned call has not returned after a set time, the runner says it needs a restart, in the notification and to the agent. It does not pretend to be healthy.

**Warning signs:**
- A ping gap in the server's log while a tool call is open.
- Two taps where the agent sent one.
- A reply time of exactly the server's wait.
- Stalls of about 16 seconds, or of about 60 (a `testmanagerd` restart).

**Phase to address:** Phase 3 (queue, watchdog, ping off the main actor). Phase 5 (drop on timeout, no retry, the precheck).

**Source and confidence:** MEDIUM for the 16 seconds, the 97.9 seconds and issue #14. [M] [1] HIGH that a main-actor watchdog cannot fire while the main thread is blocked. HIGH for the no-retry rule as Android's recorded lesson. [R]

---

### Pitfall 9: Designing around a banner and a session whose behaviour one report describes

**What goes wrong:**
The plan's preferred runner lifetime opens the automation session at the first call and closes it 60 seconds after the visual session ends, so that iOS's banner shows only while FSB works. The evidence that a runner survives closing its session is one product's behaviour. [1] iCTRL never turns automation mode off. One report says the banner never appeared at all on a foldable iPhone. [1] If Phase 3 is built on open-and-close and closing kills the runner, every idle minute ends in an icon tap and a passcode.

**Why it happens:**
The banner is drawn by a system app (`com.apple.dt.AutomationModeUI`), not by the runner. [M, iCTRL issue #2] Nothing the runner does to its own windows changes it, and no public call opens or closes the session.

**How to avoid:**
- S3 answers, on the owner's phone, in words: when the banner is on screen; whether it covers anything the owner needs; whether closing and reopening the session leaves the runner alive, ten times in a row; what holding both volume buttons does to the runner, the session and the socket.
- Phase 3 builds the simple lifetime first: the session stays open while FSB is on, and the owner turns FSB off from its notification. Open-and-close is added only after S3 passes ten of ten.
- No screen, README line or site text promises that the banner is hidden or is shown only during work until S3 says so.
- The banner is not FSB's "agent is acting" signal. The standing notification is, because the banner's presence is not under FSB's control and not in screenshots.

**Warning signs:**
- A Phase 3 plan whose first task is session open and close.
- Copy that says "you will see iOS's banner only while FSB works".
- The runner dying 60 seconds after a task.

**Phase to address:** Phase 1 (S3) decides. Phase 3 builds. Phase 7 words the onboarding to match.

**Source and confidence:** LOW for open-and-close and for the missing banner. [1] each MEDIUM that the banner cannot be changed by the runner. [M]

---

### Pitfall 10: The app in front is unknown, late or taken from the wrong source (STOP CONDITION: S16)

**What goes wrong:**
Every rule in Safeguard, every vault match and every audit line is keyed on the app in front. On iOS 27 the runner cannot simply ask. iCTRL's source records:

- The private call that used to return the front app's bundle id returns nothing on iOS 27. The list of running apps "lists exactly one element, the app in front", with a process id and no bundle id.
- Its answer is to probe a list of known bundle ids until one matches the process id. An app that is not on the list has no name.
- An app's state "can lag: on iOS 27 it can keep saying 'foreground' for seconds after the home screen is up".
- Since iOS 26 the system will not list installed apps, so the list of bundle ids to probe has to come from somewhere else (Pitfall 14).

The failure that matters is not "unknown". It is a wrong answer: the runner believes a banking app is a notes app, or believes the previous app is still in front, and applies that app's rules to this app's screen.

**Why it happens:**
Android hands the engine a package name with every window. iOS hands a UI test nothing unless the test already holds an `XCUIApplication` for the right bundle id.

**How to avoid:**
- The identity comes only from the system: a process id from the accessibility layer, matched to an `XCUIApplication` the runner created itself. It never comes from the agent's arguments, from text on the screen, or from an app's display name.
- "Unknown" is a value. With an unknown app in front: reads return a refusal with a named code, actions are refused, the vault does not fill. Safeguard has no "unknown app" row to allow.
- The identity is re-read after every action that can change the app, and immediately before every guardrail decision and every vault fill. A cached identity older than the last action is not used.
- Two sources must agree (the process id match and the state of the matched app) before the identity is trusted. Disagreement is "unknown", not the older answer.
- The probe list is bounded and timed. S16 measures the cost with 50, 200 and 500 known ids and records the worst case, because the probe runs before every decision.
- S16's bar ("the front app is always known") is made countable: the right app, within a stated time, in 50 of 50 switches, including a switch to an app that is not on the list (expected answer: unknown), Home, the app switcher, a system alert on top, and a share sheet.

**Warning signs:**
- An audit line that names the previous app.
- A read whose header names one app and whose content is another's.
- A rule that fires one action late.
- Any code path where `nil` becomes a default app.

**Phase to address:** Phase 1 (S16) decides. Phase 4 builds the identity. Phase 6 keys every rule on it.

**Source and confidence:** MEDIUM. iCTRL's source comments (`ActionHandler.swift`, `ForegroundApp.m`). [M, one project] The fail-closed design is this document's recommendation. [I]

---

### Pitfall 11: Reading property by property, reading without a bound, and trusting the tree for web content

**What goes wrong:**
Four separate ways to get a read that is slow, wrong or fatal:

- **Property by property.** Each `exists`, `value`, `label` or `frame` on an `XCUIElement` is a round trip that re-resolves the query. iCTRL's source: probing each type with three properties "is up to nine walks", and a query with no match "makes XCTest retry it three times at about a second each". A snapshot built this way takes tens of seconds on a full screen.
- **No bound.** The public snapshot call takes the whole tree. On a long list or a web page it is slow and large, and the source document records a depth limit (50, or 62 with a setting) past which elements are simply missing, with no marker.
- **Web content.** Pages in Safari and in-app web views expose less than the page holds: no DOM ids, link targets only where the accessibility layer happens to carry them, text joined across elements.
- **Odd values.** Frames can be infinite or null (iCTRL v1.98.26 fixed a crash on exactly this). Labels can be megabytes of pasted text.

**Why it happens:**
The public API is built for a test that looks for one known element. FSB wants everything on the screen at once, which is the opposite shape.

**How to avoid:**
- One snapshot per read, taken as a single tree and walked in memory. No per-element property reads inside the walk.
- The snapshot is bounded by element count and by time. When a bound is hit, the reply says so in the same words Android uses, so the agent knows to scroll or narrow.
- A missing subtree past the depth limit is detected where it can be (a container with a child count and no children) and marked. S5 measures the depth on the owner's phone, on a web page and on a deliberately deep native screen.
- The limits are Android's, as the source's appendix lists them (150 elements, 12,000 characters, 4,096 nodes kept, 16,384 looked at), applied in the shared core so the two phones agree. A single label is capped before it enters JSON.
- S4 times reads on ten apps by the public call and by the private one. S5 records what a web page exposes. Phase 12 exists for the case where S5's answer is "not enough".
- No tool description promises link targets or page structure on iPhone until S5 says which.

**Warning signs:**
- A read that takes longer on a screen with more buttons than on one with more text.
- Elements near the bottom of a nested screen that taps can reach and reads cannot see.
- A reply that is valid JSON and several megabytes.
- `NaN` or `inf` in a frame.

**Phase to address:** Phase 1 (S4, S5). Phase 4. Phase 12 if S5 says so.

**Source and confidence:** MEDIUM. iCTRL's source and release notes. [M] The depth figures: the source document, from maintainers. [M] Thin web content: several reports, per the source document. [S]

---

### Pitfall 12: Calling an element visible because its frame is on the screen

**What goes wrong:**
The engine reports an element as visible and tappable. A tap at its centre lands on something else: a system alert, a notification banner, the keyboard, a sheet drawn by another process, or the element's own covered half. Cases to expect:

- **System alerts belong to SpringBoard**, not to the app in front. A snapshot of the front app does not contain them. The app's elements behind the alert still report their frames. The same holds for permission prompts, the "Open in app?" prompt, low-battery alerts and Control Centre.
- **Notification banners** cover the top of the screen for a few seconds. A tap aimed at a navigation bar lands on the banner and opens another app.
- **Sheets drawn by other processes** (the share sheet, the photo picker, Apple Pay, sign-in with a passkey) appear inside the app's window and belong to a system process. Their content may be absent from the app's tree, or present under a different owner.
- **The keyboard** covers the lower third. Elements under it keep their frames.
- **`isHittable`** is the public answer, and it is a live query per element (Pitfall 11) that can itself scroll the screen.

**Why it happens:**
A frame says where an element would be drawn. It does not say what is on top. Android's tree gave window layers and a "visible to user" flag; XCUITest gives neither in a snapshot.

**How to avoid:**
- Every read takes two snapshots where needed: the front app and SpringBoard. If SpringBoard holds an alert, a banner or a sheet, the read says so at the top and marks the app's elements as covered. The agent is told what is in front, in words.
- Visibility is computed in the walk: the frame intersected with the screen, with the keyboard's frame, and with any SpringBoard element in front. An element less than a stated fraction visible is listed as off-screen.
- Before a tap at a point, the runner checks what element is at that point now. If it is not the element the ref named, the tap is refused with a code that tells the agent to read again. This is the same check that protects approvals (Pitfall 21).
- System alerts are never pressed by the runner on its own account. XCTest's interruption monitors are not registered, and the automatic handling is checked off (Pitfall 18).
- The added row S17 lists which system surfaces the runner can read and which it cannot, by name, on the owner's phone: a permission alert, a notification banner, the share sheet, the keyboard's suggestion bar, Control Centre.

**Warning signs:**
- A tap that "succeeded" and the next read shows a different app.
- A read with no mention of an alert that a screenshot shows.
- An agent that types into the search field of a share sheet.

**Phase to address:** Phase 1 (the added row S17). Phase 4 (the two snapshots and the covered mark). Phase 5 (the check at the point).

**Source and confidence:** HIGH that system alerts belong to SpringBoard: Apple's own UI-testing guidance and every automation project. [A] [S] MEDIUM for remote sheets and banners. [S] The check at the point is this document's recommendation. [I]

---

### Pitfall 13: Secrets that the engine reads without knowing they are secrets

**What goes wrong:**
Android's engine relies on a password flag on each node. On iPhone the flag is an element type, and it is less reliable:

- **A secure field's value is a string of bullets, one for each character.** A mapper that passes the system's string through sends whatever iOS put there. Whether the masked form in a reply carries the length is a decision, and it has to be the same decision in the snapshot, the change report, the verifier, the audit list and the logs.
- **"Show password" swaps the element.** The secure field becomes an ordinary text field holding the password in clear. Its type changes, so any ref keyed on type changes, and the secret is now in an element nothing marks as secret.
- **One-time codes appear outside any field.** A message banner shows the code in SpringBoard's tree. The keyboard's suggestion bar offers it as a button whose label is the code. Neither is a secure field.
- **A screenshot cannot be masked by window.** Android can mark a window secure; a UI test's screenshot is the whole screen, including a visible password, a banner with a code, and the owner's notifications.
- **Custom fields.** Apps that draw their own PIN pads or card fields expose plain buttons and static text.
- **A locked phone.** What a read returns on the lock screen (notification previews, the owner's name, media titles) depends on the owner's settings.

**Why it happens:**
The accessibility layer reports what VoiceOver would say. It hides a password's characters and nothing else.

**How to avoid:**
- The mapper never passes a secure field's string through. It writes the masked form the shared vectors define, from the element's type alone, and says whether the field is empty. Phase 4 records whether that form carries the length. The two phones must match.
- An element that was a secure field in this session stays secret for the session, whatever its type becomes. The memory is keyed on position and container, not on type. The ref key for a field must not include the secure or plain type, or the swap breaks refs and loses the mark.
- Phase 6's one-time-code refusal also covers SpringBoard's banners and the keyboard's suggestion bar. The added row S17 records exactly what those two places expose on the owner's phone.
- A screenshot is refused while an element marked secret is on screen, as Android's device log records for a password field. Phase 6 decides in writing what happens while SpringBoard shows a banner. The refusal names the reason.
- S10 records what a read returns on the lock screen. Phase 6's lock reply is sent in place of the content, and the lock is checked before the snapshot, not after.
- No value of any field reaches `os_log`, a crash report or a test attachment. Attachments are off (Pitfall 7).

**Warning signs:**
- A secure field's raw string in a log, a crash report or a test attachment.
- A ref that stops resolving after the owner taps the eye icon.
- A six-digit number in an audit line.
- A screenshot that shows the status bar's notification text.

**Phase to address:** Phase 1 (S10, S17). Phase 4 (the secret mark and its memory). Phase 6 (the code refusal on SpringBoard's text). Phase 8 (fills).

**Source and confidence:** HIGH that a secure field reports bullets and that a UI-test screenshot is the whole screen. [A] MEDIUM for the type swap on "show password": common UIKit practice, not checked on a phone. [S] The banner and the suggestion bar are reasoned from SpringBoard owning both. [I, a question for S9]

---

### Pitfall 14: Features that assume the phone will list its apps

**What goes wrong:**
Since iOS 26 a UI test cannot list installed apps (iCTRL: "iOS 26+ won't list installed apps"). Four parts of the Android design assume it can: the Safeguard list of apps with a rule for each, the app list behind `list_tabs` and `open_tab`, the defaults that protect banking, password and authenticator apps before the owner has done anything, and the front-app probe of Pitfall 10.

A build that quietly shows an empty list, or only the apps opened so far, tells the owner that nothing is protected, or protects nothing while saying everything is.

**Why it happens:**
Android's package manager answers the question in one call. The iPhone answer is a catalogue FSB has to carry.

**How to avoid:**
- FSB ships a catalogue of bundle ids with a name and a category for each: Apple's own apps, and the well-known apps in the categories Android protects by default. The catalogue is a data file with a date and a test, not a list in code.
- The catalogue grows on the phone: an app the owner opens through FSB by name or id, and resolves, is added. The probe list of Pitfall 10 is this catalogue.
- An app that is not in the catalogue is "unknown" to the probe, and Pitfall 10's rule applies: FSB does not act in it. The owner adds it in Safeguard by opening it once while FSB watches, and the screen says so in plain words.
- Safeguard's screen says what the list is: "Apps FSB knows about", not "Your apps".
- Whether an app is installed is asked one id at a time and only when needed. A URL-scheme check from the app needs each scheme declared in `Info.plist` (iCTRL notes the key cannot be set through a build setting), and the limit on declared schemes is 50, so it is not a general answer.
- The default-protected categories are stated in the README as a list of app names, with the sentence that an app outside the list is not protected until the owner adds it. This is a real difference from Android and must be told.

**Warning signs:**
- A Safeguard screen with an empty list on a phone full of apps.
- `list_tabs` that returns only the app in front.
- A design note that says "enumerate installed apps".
- A banking app that FSB acts in on first run with no prompt.

**Phase to address:** Phase 1 (S16 sizes the probe). Phase 4 (the catalogue and `list_tabs`). Phase 6 (defaults). Phase 7 (the Safeguard screen's words).

**Source and confidence:** MEDIUM. iCTRL's source for the missing listing. [M, one project] The limit of 50 declared schemes is Apple's documented rule for `canOpenURL`, from training and not re-fetched today. [A, LOW until re-read]

---

### Pitfall 15: Typing on a physical iPhone with iOS 27 (STOP CONDITION: S8)

**What goes wrong:**
The public typing call drops characters on physical phones. The open Apple forum thread (849249, feedback FB24932647, read 2026-12-28) says only the first three or four characters arrive, 16 times of 16, on Xcode 27.0, 27.1 beta and 27.2 beta 2 with iOS 27.0, and that a restart "gives roughly 10 to 25 minutes of correct typing before the fault returns". There is no reply from Apple. Xcode 27.2 and 27.3's release notes hold no fix for physical phones; the one keyboard fix (181945323) is for simulators before iOS 18.

Appium's maintainers found a second effect on a physical phone (issue 23140, closed as not planned): every XCTest text call attaches a transient hardware keyboard, so the on-screen keyboard hides and reopens. In their test the text arrived in full. So the reports disagree on whether characters are lost, and agree that the keyboard is disturbed.

A test that passes once proves nothing. S8 as written (one pass of each method) can pass inside the window after a restart and fail for the owner an hour later.

**Why it happens:**
XCTest sends text as a hardware keyboard's events through `testmanagerd`. The thread's log line is "Failed to resolve displays. Defaulting to generic keyboard sender." Nothing in the runner's code is at fault, and nothing in it can fix the daemon.

**How to avoid:**
- S8 tests four methods, each at three times after a restart (Pitfall 1), each with the texts and the four kinds of field that the source's S8 row lists:
  1. The public `typeText`.
  2. Synthesized key events (the private event record).
  3. Taps on the on-screen keyboard's keys, found by reading the keyboard's own elements. Appium's maintainers saw no keyboard hide with taps on visible keys. This is slow, depends on the keyboard's language and layout, and cannot type what the layout lacks.
  4. Paste: the text goes to the pasteboard and a paste is performed. This shows iOS's paste permission prompt, puts the text where other apps and Handoff can read it (Pitfall 16), and must never be used for a secret without a decision recorded in Phase 8.
- Each method's result is verified by reading the field back, character for character. For a secure field only the fact that it is not empty can be read, so S8 also types into a secure field and checks the result by signing in to a test account.
- The stop rule is: no method types correctly at all three times. If only the slow method works, Phase 5 ships it and says so, and the speed is a known limit, not a stop.
- The QuickTime workaround in the thread (a Mac recording the phone's screen) is a diagnostic for Phase 1 only. It needs a Mac and a cable, so it cannot be the product's answer.
- Phase 5's typing reports what arrived. If the read-back differs from what was asked, the reply says so and gives the field's content. It never reports success on the strength of the call returning.
- The method is chosen at run time from the self-test, per iOS version, and the choice is in the self-test's output. Apple may fix this in a point release; the code must not need a rewrite when it does.

**Warning signs:**
- A field holding the first three or four characters of what was asked.
- The on-screen keyboard blinking at every typing call.
- "Defaulting to generic keyboard sender" in the device log.
- Typing that works in the morning's first test and fails after lunch.

**Phase to address:** Phase 1 (S8) decides. Phase 5 builds. Phase 8 decides what a secret may travel through.

**Source and confidence:** MEDIUM. One forum thread with one confirming reply. [1, read 2026-12-28] Appium's maintainers on a physical phone, with a different result. [M, read 2026-12-28] Apple's release notes for the absence of a fix. [A, read 2026-12-28] The two reports conflict on character loss; only a phone can settle it.

---

### Pitfall 16: Text in the field that is not the text asked for

**What goes wrong:**
Typing works and the result is still wrong:

- **Typing appends.** iCTRL's source: "Typing into a field that already has content APPENDS". Android's set-text replaced. A ported `type_text` that keeps Android's meaning must clear first.
- **Clearing is not one call.** iCTRL clears with Select All and delete, with a fallback of one backspace per character. Open issue #13 reports that clear left old text in a web page's text area. A field's placeholder can be reported as its value, so "the field is not empty" is not proof of content.
- **The keyboard changes the text.** Autocorrection, auto-capitalization, smart punctuation and text replacement act on typed characters. Whether they act on hardware-keyboard events differs from the on-screen keyboard and differs by setting. A password typed through a path that capitalizes its first letter is a failed sign-in, and after a few of them a locked account.
- **The cursor is where the last tap put it.** Typing into the middle of existing text is a silent error if the clear did not run.
- **Paste leaves the text behind.** The general pasteboard is readable by the next app the owner opens, and by the owner's other Apple devices through Handoff unless the item is marked local-only (`UIPasteboard`'s `localOnly` option) with an expiry.
- **A secret cannot be read back.** Verification of a filled password is "not empty" and nothing more.

**Why it happens:**
`typeText` is a keyboard, not a setter. Every keyboard feature the owner has turned on applies.

**How to avoid:**
- `type_text` keeps Android's contract: after the call the field holds exactly the text asked for, or the reply says what it holds. That means focus, clear, type, read back, compare.
- Clearing is verified by reading the field and by comparing against its placeholder. If the clear cannot be verified, the call stops and reports; it does not type on top.
- The read-back comparison uses the exact characters. Where the keyboard changed them, the reply shows both, and the agent decides.
- S8 records, for each typing method, whether autocorrection and auto-capitalization applied, with those settings on.
- A secret is typed by the method S8 found exact, never by paste unless Phase 8 records the decision, and then with a local-only item that expires in seconds and is cleared after the paste.
- A failed secret fill is never retried on its own. One wrong password per approval.

**Warning signs:**
- A field holding the old text followed by the new.
- A capital first letter the agent did not send.
- " -- " turned into a dash, or straight quotes turned curly.
- Text the agent typed appearing in the owner's Mac clipboard.

**Phase to address:** Phase 1 (S8 records the keyboard's effects). Phase 5 (`type_text`, clear). Phase 8 (secrets).

**Source and confidence:** MEDIUM for append and clear: iCTRL's source and issue #13. [M] [1] HIGH for the pasteboard option. [A, read 2026-12-28] The keyboard's effect on hardware-keyboard events is not established by any source read; it is a question for S8. [I]

---

### Pitfall 17: A gesture that reports success and does nothing (RECOMMENDED STOP CONDITION: S7)

**What goes wrong:**
The synthesized-event path returns no error and the screen does not change. Recorded cases:

- **A second display.** iCTRL issue #18: on a foldable iPhone "touches silently do nothing". The root cause was the second display; events went to the wrong one. Fixed in v1.98.26 for that phone, with split view "not fully verified".
- **SwiftUI lists.** iCTRL's source: XCTest's own element tap "works on SwiftUI Lists, where a synthesized event reports success but the tap never lands".
- **Home.** `press(.home)` "is a no-op on iOS 26 here".
- **Double tap.** Listed as a known issue in v1.98.26: it "may not register as a double tap".
- **Timing.** A tap sent while a transition is running lands on the old screen's element or on nothing.

The source document's stop rules cover starting, surviving, typing and identity. They do not cover acting. If neither tap path works on the owner's phone, there is no product, and the plan should say so.

**Why it happens:**
A synthesized event is handed to the system and the call returns when it has been sent, not when an app has handled it. Nothing comes back.

**How to avoid:**
- S7 becomes a stop condition at its own bar of 20 of 20: at least one tap path must land on a UIKit button, a SwiftUI list row, a web link in Safari and a keyboard key, on the owner's phone.
- Phase 5 has two tap paths (the element's own tap and a synthesized event at a point) and a written rule for which is used when, taken from S7's table. The element tap is the default where it works, because it is the public call.
- No action reports success on the strength of the call returning. Android's engine already compares the screen before and after; the port keeps that, and "no change" is reported as "no change", in Android's words.
- The self-test taps a known target in the runner's own window at start and checks the result, so a phone where touches go nowhere is named at start.
- Screen size and display are read at run time for every gesture. No coordinates are cached across a rotation, a fold or split view.
- Home, the app switcher and Back equivalents each have a verified method per iOS version, recorded in S7, and a check after the call that the front app changed.

**Warning signs:**
- A change report that is empty after a tap on a plain button.
- Taps that work in Settings and not in a SwiftUI app.
- An agent that taps the same element three times.
- A reply time for a tap that is too short to have included any wait.

**Phase to address:** Phase 1 (S7) decides. Phase 5 builds.

**Source and confidence:** MEDIUM. iCTRL's source, release notes and issue #18. [M] [1] Making S7 a stop condition is this document's recommendation. [I]

---

### Pitfall 18: Element taps that wait for seconds, and XCTest pressing an alert button nobody approved

**What goes wrong:**
Two behaviours of XCTest's own element calls, both by design:

- **Waiting for the app to be still.** Before an element call XCTest waits for the app to go quiet. iCTRL's source reports waits of "up to 60s on animation-heavy apps": a video, a spinner, a map, a feed that keeps loading. Every call pays it. iCTRL turns the wait off with a private hook; the public API has no switch.
- **Handling interruptions.** When an element call is blocked by an alert, XCTest can run interruption monitors, and since Xcode 11.4 it has a built-in handler that presses a button on some system alerts so the test can go on. In a test that is helpful. In FSB it is a permission prompt, or FSB's own approval, answered by a process acting for the agent with no owner involved.

**Why it happens:**
Both exist to make tests reliable. FSB is not a test; it is a remote hand, and a helpful default is an unapproved action.

**How to avoid:**
- The quiescence wait is turned off at start, by the private hook, and the self-test reports it. The public fallback is the synthesized-event path, which does not wait. S7 times an element tap on a screen with a running animation, with the hook on and off.
- With the wait off, FSB does its own settling. Android's figures are in the source's appendix: up to 1 s for a first change, 150 ms of quiet, a 3 s cap, a full read every 100 ms. An iPhone read is too slow to repeat every 100 ms, so S9's cheaper change signal has to exist before Phase 5 can settle at all.
- No interruption monitor is ever registered. A source test fails the build if `addUIInterruptionMonitor` appears anywhere in the runner.
- The added row S17 checks the built-in handler directly: with a system alert up, make an element call against the app behind it, and record whether any button was pressed. If one was, element calls are not made while SpringBoard shows an alert (Pitfall 12 already detects it), and that rule is in the action path, not in the agent's instructions.
- FSB's own approval prompt is covered by the stronger rule of Pitfall 21.

**Warning signs:**
- Taps that take seconds in a video app and milliseconds in Settings.
- A permission prompt that disappears without the owner touching it.
- "Wait for … to idle" in the device log.
- An app granted camera or location access that the owner does not remember granting.

**Phase to address:** Phase 1 (S7, S9, S17). Phase 3 (the hook and the source test). Phase 5.

**Source and confidence:** MEDIUM for the waits. iCTRL's source. [M] The built-in interruption handler is from Apple's WWDC 2020 session on handling interruptions in UI tests, recalled from training and not re-read today. [A, LOW until re-read] Whether it fires for a runner in the background is unknown and is a question for a phone. [I]

---

### Pitfall 19: Opening and leaving apps with calls that mean something else on iPhone

**What goes wrong:**
- **`launch()` kills the app first.** Apple's documentation: "If the application is already running, this call terminates the existing instance". An agent that "opens" Mail to look at a draft loses the draft's unsaved state. Android's open brings the app forward.
- **`activate()` throws on iOS 27.** iCTRL's source: "XCUIApplication.activate() throws immediately on iOS 27". Unhandled, that is an XCTest failure (Pitfall 6).
- **There is no Back.** Android's Back key has no equal. A swipe from the left edge works in most navigation stacks, does nothing in others, and in some apps opens a side menu.
- **Screen edges belong to the system.** A swipe that starts at the bottom edge goes Home or opens the app switcher. One from the top corner opens Control Centre or Notification Centre. A scroll gesture that starts too near an edge leaves the app.
- **Opening by URL asks the owner.** A universal link or a custom scheme can raise "Open in …?", which is a SpringBoard alert (Pitfall 12).
- **Scroll ends are not reported.** A swipe at the bottom of a list succeeds and moves nothing, or bounces. Android's device log records the cost of guessing: in the owner's test on 2026-12-21, `scroll_to_bottom` answered "at the bottom" one page down a long list, and the cause could only be traced on the phone.

**Why it happens:**
The names match Android's and the meanings do not.

**How to avoid:**
- `open_tab` and `switch_tab` never call `launch()` on a running app. The order is: check state, then the activation method S7 found to work on this iOS version, then a check that the front app is the one asked for (Pitfall 10). A cold start uses `launch()` only when the app is not running.
- Every activation call is inside the exception shim.
- "Back" is a tool with a stated meaning on iPhone: it presses the navigation bar's back button if the tree has one, else performs the edge swipe, and reports which. If neither changed the screen, it says so. The tool description for iPhone is different from Android's and the server serves the right one for the phone's kind.
- Every gesture's start and end are kept inside a margin from each edge, set from S7. Gestures that are meant to reach the system (Home, switcher) are separate, named tools.
- Scroll-to-end decides "at the end" from what moved after a swipe, as the source's mapping table says, with a cap on swipes and on time. It is checked on the phone, on a list of several hundred rows, before Phase 5 is done.

**Warning signs:**
- An app that restarts from its first screen whenever the agent opens it.
- Control Centre in a screenshot.
- A "back" that leaves the app.
- A scroll loop that stops after one swipe or never stops.

**Phase to address:** Phase 1 (S7). Phase 5 (gestures, back, scroll). Phase 10 (`open_tab`, `switch_tab` and the remaining tools).

**Source and confidence:** HIGH for `launch()`. [A, read 2026-12-28] MEDIUM for `activate()`. [M, one project] HIGH for the scroll-end lesson as Android's record. [R]

---

### Pitfall 20: The owner's hand and the agent's touch at the same time

**What goes wrong:**
The source document already says that touch to pause is "Not possible. Pause is a notification action and a button in the app." A UI test receives no touch reports from other apps. The pitfall is what follows from that. The agent can go on tapping while the owner is typing a message, and a synthesized tap can land on a key the owner's thumb is over, or on "Send".

The reverse also holds: the owner sees the phone act and grabs it, and their touch arrives in the middle of a multi-step gesture.

**Why it happens:**
The runner is a suspended test process. It sees the tree when it asks and nothing in between.

**How to avoid:**
- Nothing in the ported core may assume a touch report. A Kotlin path that starts from one is left out of the port by name, and Phase 5 states in writing what replaces it. The README says the same.
- What can be detected, cheaply, between actions: the front app changed with no action from FSB; the focused element or the keyboard's presence changed with no action from FSB; the phone locked. Each of these pauses the session and tells the agent the owner is using the phone. S9's cheap change signal is what makes this check affordable.
- The owner's stop is always one press away and does not depend on the runner being responsive: the standing notification's Stop action, and the hold on both volume buttons, which iOS provides and which FSB documents as the last resort.
- The app's onboarding tells the owner plainly: while FSB is working, the phone is in use; pick it up and FSB may not notice at once.
- The runner does not act unless its standing notification is posted. If posting fails, it refuses and says why.

**Warning signs:**
- A design note that says "pause on user touch" with no source for the touch.
- A message sent that mixes the owner's words and the agent's.
- Tests of the pause that pass only because the simulator had no second hand.

**Phase to address:** Phase 1 (S9). Phase 5 (the checks between actions). Phase 7 (onboarding words). Phase 14 (README).

**Source and confidence:** MEDIUM. That a UI test gets no touch reports from other apps follows from the public API having none; not found stated in one sentence by Apple. [I] That touch to pause is not possible on iPhone is the source document's own statement. [R]

---

### Pitfall 21: An approval the agent can press (RECOMMENDED STOP CONDITION, with Pitfall 22)

**What goes wrong:**
On Android the approval is FSB's own sheet. On iPhone it is a notification with Allow and Decline, drawn by SpringBoard, on the same screen the runner can touch. The source's rule is right: "While a prompt is open the runner sends no touches at all, so only a person can press Allow." The ways that rule can be true in the code and false on the phone:

- **A touch already in flight.** A gesture that the watchdog gave up on (Pitfall 8) is still inside XCTest. It lands after the prompt has opened, where the banner now is.
- **An old prompt still on the phone.** A notification that timed out stays in Notification Centre unless FSB removes it. Later, with no prompt open, the agent opens Notification Centre and presses Allow on it. If the runner accepts an answer by its kind and not by its prompt, that Allow is taken for the next prompt.
- **A second door.** If the fallback "screen in the app" can be reached by a link, the agent can open the link. iCTRL's README says of its own scheme: "Any app can open `ictrl://stop`, so it doesn't stop the server by itself".
- **The agent writes the prompt.** If the notification's text carries words the agent chose (a reason, an element's name read from the screen), the owner approves what the text says and the runner does something else.
- **A restart with an answer pending.** The runner dies with a prompt open. The owner presses Allow. The system delivers the answer to a new process that has no memory of the question.
- **A hand on the Mac.** The agent runs on the owner's Mac. Anything on the Mac that can operate the phone's screen is outside the runner's rule. This research did not establish whether Device Hub or iPhone Mirroring can press a notification button on a phone in this state. [I]

**Why it happens:**
The prompt and the agent's hands share one surface, and the button's press arrives as a callback with no proof of who pressed.

**How to avoid:**
- An Allow counts only if all of these hold, checked in one place:
  1. It carries the id of the prompt that is open now. Ids are random, single-use and never shown in any text the agent can read.
  2. The runner's count of input events sent has not moved since the prompt was posted.
  3. No abandoned call was inside XCTest when the prompt was posted. If one is, no prompt opens and the action is refused (Pitfall 8).
  4. It arrived inside the window and not sooner than the dead time Android uses (700 ms).
  5. The app in front and the target element still match when the action runs. The answer is used once.
- When a prompt closes for any reason, its notification is removed from Notification Centre, and the list of delivered notifications is checked for strays at start.
- Anything not understood is Decline: an unknown id, a late answer, a second answer, an answer after a restart. A new process starts with no approvals.
- While a prompt is open the runner refuses every tool that touches the screen, including reads that could scroll, and says why.
- The prompt's text is built by the runner from its own facts: the tool, the app's name from the catalogue, the effect. Text read from the screen appears only inside marks, capped, and never first.
- No approval, rule change, Pause, Stop or secret is accepted from a URL. A link may wake a process and nothing more.
- The Allow action is marked as needing an unlocked phone, and it does not bring the runner to the front, because that would change the app in front under the action.
- A source test fails the build if any path sends input without passing the supervisor and the prompt check. The source's Phase 5 exit already asks for this ("no tool is reachable without the supervisor in the path"). Write that test before the first gesture exists.
- If no channel passes these checks on the owner's phone, guardrails cannot ship and nothing is used outside tests. That is the stop.

**Warning signs:**
- An approval that is granted with the phone untouched.
- An Allow in the audit list with no prompt before it, or two Allows for one prompt.
- An approval notification still in Notification Centre an hour later.
- A prompt whose text the agent's own words can change.
- Any handler for an `fsb://` link that does more than open a screen.

**Phase to address:** Phase 1 (S11 proves the channel and what a stale notification does). Phase 3 (the input counter belongs to the queue). Phase 5 (the source test). Phase 6 (the gate).

**Source and confidence:** HIGH that a notification's Allow can require an unlocked phone (`UNNotificationActionOptions.authenticationRequired`, read 2026-12-28). [A] MEDIUM that link schemes are open to any app. [M] The stale prompt, the touch in flight and the Mac-side hand are reasoned here; none was found reported. [I]

---

### Pitfall 22: An approval the owner never sees, or cannot press in time

**What goes wrong:**
The agent's call is held open, the window closes, and the owner never knew. From the agent's side every approval times out. Causes, most likely first:

- **The buttons are hidden.** iCTRL's README has to tell its users: "Long-press a notification (or swipe left → View) to get its menu". An owner who taps the banner opens the runner, and gets a blank screen.
- **The window is short.** Android's is 20 s, and it cannot grow past the server's 30 s wait for the held call. On iPhone those seconds must cover: notice the banner, long-press, press Allow, and unlock if the phone is locked.
- **Focus and summaries.** A Focus mode silences the notification. A Scheduled Summary holds it for hours. Apple's Time Sensitive level "can break through system controls such as Notification Summary and Focus", but "the user can turn off the ability for time sensitive notification interruptions", and the source records that Time Sensitive Notifications are not available to a free account.
- **A locked phone.** Allow needs an unlock: "the system prompts the user to unlock the device. After unlocking, the system notifies your app of the selected action." If previews are hidden on the lock screen, the owner cannot read what is asked before unlocking.
- **Stacking.** The standing notification and the prompt are from one app and iOS groups them. The prompt can sit under the standing one.
- **A watch.** With a paired Apple Watch on the wrist and the phone locked, notifications go to the watch. What Allow does there is not known. [I]
- **Notifications were refused**, at the first start or later in Settings.

**Why it happens:**
Android's sheet is drawn over the app and cannot be missed. A notification competes with every other notification, under the owner's own settings.

**How to avoid:**
- S11 is run by the owner as a person, not by a script: ten approvals with the phone unlocked and in hand, ten with it locked, with a Focus on, and with a Scheduled Summary on. Record the seconds from post to answer. If the median with the phone in hand is over half the window, the design changes before Phase 6.
- The design change, if needed, is a pending answer: the held call returns "waiting for the owner" before the server's wait ends, and the approval, once given, is bound to the same tool, app and element and used by the agent's next identical call. This touches the server's contract, so decide it in Phase 2's planning, not in Phase 6.
- The prompt and the standing notification use different thread identifiers so they do not stack, and the prompt asks for the Time Sensitive level where the signing account allows it. The app's setup page shows which level this install has.
- Decline never needs an unlock. Allow always does.
- A tap on the banner itself is not an answer. It opens the fallback screen in the app, which shows the same prompt with the same id and the time left.
- Onboarding (Phase 7) shows the owner the long press on a practice prompt before the first real one, and checks the notification setting each time the app opens.
- A timed-out prompt tells the agent the owner did not answer, in Android's word for it, so the agent does not hammer.
- When notifications are off, the runner refuses every action that would need an approval, and says so to the agent and in the app.

**Warning signs:**
- Every approval in the audit list ends as a timeout.
- The owner says they never saw a prompt.
- Approvals work in the morning and not in the evening (a Focus schedule).
- The owner taps the banner and sees an empty screen.

**Phase to address:** Phase 1 (S11, timed by a person). Phase 2 (if a pending answer is needed). Phase 6. Phase 7 (onboarding and the practice prompt).

**Source and confidence:** HIGH for the Time Sensitive and unlock wording. [A, read 2026-12-28] MEDIUM for hidden actions. [M] The 20 s and 30 s figures: the source's appendix and Android's device log. [R] Stacking, the watch and the timing are reasoned here. [I]

---

### Pitfall 23: Rules keyed on an identity that changes

**What goes wrong:**
Safeguard's rules, the vault's matches and own-app refusal are all keyed on a bundle id. Four ways the key moves under them:

- **Case.** Apple: bundle ids are "case-insensitive". A rule stored for one spelling and looked up by another is no rule. The server's package pattern is also stricter than Apple's alphabet: it rejects hyphens and segments that start with a digit (`mcp/src/phone/browser-entry.ts:33`).
- **FSB's own ids are different on every phone but the owner's.** An explicit App ID is unique across all accounts, so whoever signs FSB for themselves must rename it. A refusal keyed on a constant protects the owner's install only.
- **The screen is not all one app.** A share sheet, a password sheet, a payment sheet or an in-app browser is drawn inside the app in front and belongs to another process, or shows a web page from anywhere. The app's rule and the app's saved login then apply to content the app did not make. On a foldable iPhone two apps can be in front at once; iCTRL's notes call split view there "not fully verified".
- **A bundle id is a claim.** On a phone that takes sideloaded apps, whoever signs an app chooses its id. [I]

**Why it happens:**
Android's package name is exact-case, fixed at build, and attached to each window. A bundle id is none of the three.

**How to avoid:**
- One function turns a bundle id into a key (lower case, checked against Apple's alphabet), and everything stores and compares keys: rules, vault entries (`iosapp://`), audit lines, the wire. A test feeds it mixed case, hyphens and a segment that starts with a digit.
- The server's pattern for an iPhone is Apple's, not Android's, chosen by the phone's kind (Pitfall 35).
- FSB's own ids are read at run time from the running bundles, never from a constant. The runner's id is the test host's, which is not the id in the project file; print both in the self-test.
- The identity is decided per target, not per screen. Before an action, the element's owning process is compared with the app in front where the tree shows it. Content from SpringBoard or a system sheet is "system", with its own rule, not the app's.
- A saved login is never typed into web content inside another app unless the page's address can be read from the tree and matches the entry. If it cannot be read, the fill is refused by name. Phase 8 decides this with S5's findings.
- The README says in one sentence that rules trust the id an app declares.

**Warning signs:**
- A rule that works for `com.example.App` and not for `com.example.app`.
- The agent can open and drive FSB's own app on a second person's install.
- A fill offered while the screen shows an in-app browser.
- A constant bundle id anywhere outside the project file and its tests.

**Phase to address:** Phase 2 (the server's pattern). Phase 4 (the key function, per-target identity). Phase 6 (rules, own-app refusal). Phase 8 (fills). Phase 14 (a second person's install).

**Source and confidence:** HIGH for case and alphabet. [A, read 2026-12-28] HIGH for the server's pattern. [R] MEDIUM for unique App IDs. [M, iCTRL README] The remote sheets and the claim are reasoned here. [I]

---

### Pitfall 24: The injection check and the one-time-code refusal meet text shaped by iOS

**What goes wrong:**
The checks port by translation and pass every shared vector, and the vectors were all captured from Android screens. On an iPhone the same content arrives in other shapes:

- **Joined labels.** A table cell is often one element whose label is its children's text joined with commas ("Alice, Your code is 482913, 3:42 PM"). A rule written for one string per node sees one long string with the sender, the body and the time in it.
- **Fields the app or a web page controls.** An element's identifier, its placeholder and its label are all set by whoever built the screen. An app's display name is set by its developer. All of it is untrusted, including what the header line prints.
- **FSB's own words.** When the runner reads SpringBoard (Pitfall 12) it reads FSB's standing notification and its open prompt. Text that FSB wrote comes back as screen content.
- **No field kind.** A snapshot gives a type, a label, a value, an identifier and a placeholder. It does not give the content type that tells iOS a field takes a one-time code. A refusal that depends on knowing the field's purpose has less to go on.
- **Language.** The source records that the effect classifier is an English word list. An iPhone's system buttons are in the phone's language.
- **Text that is not in the tree.** If a later phase adds text recognition for thin screens, as iCTRL does, that text arrives by a path the element checks never see.

**Why it happens:**
The vectors prove the port of the logic. They say nothing about the mapper that feeds it.

**How to avoid:**
- Phase 4 adds iPhone fixtures to the shared vectors: trees captured in Phase 1 from Settings, Messages and Mail on a test account, with joined labels, a code in a banner and a code in the keyboard's suggestion bar. No capture from the owner's own messages is committed.
- Every string that comes from the tree is inside the untrusted marks: label, value, placeholder, identifier. The app's name in the header comes from FSB's catalogue (Pitfall 14), not from the screen.
- FSB's own notifications are recognised by their owner and left out of reads, by name, with a line that says so.
- Phase 6 writes down, for iPhone, how a one-time-code field is recognised without a content type, and what is not recognised. The README repeats the second part.
- Phase 6 decides what the effect classifier does on a phone that is not in English, and the decision is tested with the phone's language set to two of the 14. This file takes no view on the list itself.
- Text recognition, if it is ever added, feeds the same checks as tree text or it is not added.

**Warning signs:**
- A vector suite with no fixture captured on an iPhone.
- A six-digit code in a snapshot of Messages.
- The agent quoting FSB's own prompt text back.
- A check that passes in English and is never run in another language.

**Phase to address:** Phase 1 (S4 keeps fixtures, S17 reads the banner and the suggestion bar). Phase 4 (marks, fixtures). Phase 6 (the checks).

**Source and confidence:** HIGH that the snapshot's fields are those five plus frame and state (the source's reading of Apple's header). [A] MEDIUM for joined labels: standard UIKit accessibility behaviour, not checked on a phone. [S] The rest is reasoned here. [I]

---

### Pitfall 25: The audit list and the rules, written by two processes

**What goes wrong:**
The app edits rules and shows the audit list. The runner decides and records. If both write one file, or one reads while the other writes, the result is a torn file, a lost line, or a rule the owner just set to Off that the runner has not seen.

iOS adds traps of its own:

- **A lock held at suspension kills the holder.** iOS ends a process that still holds a file or database lock in a shared container when it is suspended (termination code `0xdead10cc`). The app is suspended whenever the owner leaves it. This rules out a shared SQLite store written by the app.
- **Darwin notifications carry nothing and are not kept for a suspended process.** As a change signal they can only mean "read again".
- **A locked phone.** A file with complete protection cannot be read while the phone is locked, and a Keychain item marked "when unlocked" returns an error. The runner works on a locked phone. If "cannot read" is taken as "empty", the runner applies defaults, or believes it has no pairing.
- **Two versions.** The app and the runner are two installs. The owner can update one.

**Why it happens:**
On Android one process owns everything. Here the split is forced by the platform, and the source leaves the sharing method to S12.

**How to avoid:**
- Each file has one writer. The runner writes the audit list and its own state. The app writes the owner's choices. Neither opens the other's file for writing.
- Every write is a whole-file replace through a temporary file and a rename. No database, no lock held across an `await`.
- The runner checks the rules file's version (a counter in the file, or its change date) before every guardrail decision. A Darwin notification is only a hint to do it sooner.
- "Cannot read" is its own answer everywhere, and it means refuse. The pairing code path treats a Keychain "not available now" error as "try later", never as "not paired".
- Each file's protection class is chosen in writing: what the runner must read on a locked phone is "after first unlock"; nothing the runner needs is "complete".
- Each file carries a format version. A mismatch between the app and the runner is named in the Overview, with which one to reinstall.
- The Mac can post Darwin notifications to the phone with `devicectl`, so the signal must never carry meaning beyond "read again".
- If S12 fails, the runner owns all state and the app asks for it over loopback (Pitfall 28). Decide which world Phase 3 builds in before it starts.

**Warning signs:**
- The app crashes when the owner leaves it during an agent task.
- A rule change that takes effect one action late.
- An audit list shorter than the agent's own account of what it did.
- Defaults applied after the phone locks.
- "Not paired" after a restart, before the first unlock.

**Phase to address:** Phase 1 (S12). Phase 3 (state layout, protection classes). Phase 6 (audit, rules). Phase 7 (the app's side).

**Source and confidence:** MEDIUM for `0xdead10cc`: Apple's crash-report documentation, recalled from training and not re-read today. [A, to re-read] The source for `devicectl` posting notifications. [R] The rest follows from the two-process design. [I]

---

### Pitfall 26: Entitlements on a UI-test runner, and ids that signing rewrites

**What goes wrong:**
The shared folder is `nil`, the shared key cannot be found, and it works on the owner's phone.

- Apple's runner template grants only `get-task-allow`. An App Group and a shared Keychain group have to be added to the test host after the build and before signing (the source's finding). Whether Xcode's automatic signing will do that for a UI-test target is S12's question.
- An App Group cannot be attached to a wildcard App ID, so the runner needs its own explicit App ID and profile.
- Free-account signing tools rewrite ids. The group `group.x.y` becomes a different string on each signer's phone, and a constant in the code then asks for a group the build was not signed for.
- A Keychain group is prefixed by the team. A build re-signed under another identity cannot read the old items. iCTRL keeps its keys in a file for this reason: "Keys live in a sandbox file (not the Keychain), so OTA re-signing doesn't invalidate them".
- The owner's phone is signed by Xcode and never takes the rewritten path. Every other person's phone takes only that path.

**Why it happens:**
The plan's sentence, "Group ids are derived from the team at build time", cannot hold for an unsigned build: the team is not known until someone signs it.

**How to avoid:**
- The group id and the Keychain group are not constants. The signing script writes them into both bundles' `Info.plist` at signing time, and the code reads them at run time. A missing or empty value is a named state.
- The self-test reports, by name: the group folder is present or `nil`; a test item can be written to the Keychain group and read back by the other process; the ids each process sees.
- S12 has four parts, each recorded: Xcode automatic signing with both entitlements on the runner; a file shared both ways; a key shared both ways; and the same after a re-sign and reinstall over the top.
- S12 is also run once through a free-account signing tool before Phase 8 is planned, because that is how everyone else installs. It does not need the owner's team.
- The vault's key design waits for S12. If a re-sign loses Keychain items, the vault needs a stated way back (the exported file and its passphrase), and the app says so before the first entry is saved.
- If S12 fails, the fallback is decided once: the runner owns all state (Pitfall 28). Do not build both.

**Warning signs:**
- `containerURL(forSecurityApplicationGroupIdentifier:)` returns `nil`.
- Keychain error -34018 (missing entitlement).
- "Works when installed from Xcode" in a bug report.
- A group id as a string literal in Swift.
- The vault is empty after a reinstall.

**Phase to address:** Phase 1 (S12). Phase 3 (the read-at-run-time ids, the self-test). Phase 8 (the vault key). Phase 14 (the signing script).

**Source and confidence:** MEDIUM. The template's entitlements: the source's reading of Xcode 27.3. [R] Rewritten ids and the Keychain choice: iCTRL's README. [M] Wildcard App IDs and groups: Apple's rule, from the earlier research, not re-read today. [A] Whether Xcode will sign a runner with these entitlements is unknown. [I]

---

### Pitfall 27: The Local Network permission

**What goes wrong:**
The runner cannot reach the Mac, there is no alert, and nothing in Settings to switch on.

Apple's technote TN3179 gives the mechanics:

- The alert appears only for an app in the foreground. In the background with no answer yet, "the system denies that operation without presenting the local network alert. The system doesn't record that decision."
- Even in the foreground the system "may deny the operation immediately, before the user has responded to the alert". The first dial can fail while the alert is still on screen.
- A connection without access waits, with the reason `localNetworkDenied`.
- Sending multicast or broadcast needs a separate entitlement that Apple grants on request.
- The local network does not include "cellular (WWAN) or VPN" interfaces.
- "The simulator doesn't support local network privacy." A simulator pass says nothing.

The runner's whole design is to leave the foreground quickly, so the easy mistake is to suspend before the first dial has been answered.

**Why it happens:**
The permission belongs to the process that dials, which is the test host. The first dial happens after pairing, and pairing happens after the runner would like to be gone.

**How to avoid:**
- The first dial is made while the runner is in front, and the runner stays in front until the connection is ready or the owner has answered (Pitfall 4).
- A first failure is not a verdict. The dial is repeated with the bridge's backoff while the alert is up. It is never read as "pairing ended" or "wrong address".
- The connection's waiting state is read for its reason. `localNetworkDenied` becomes a sentence in the app and the notification that names the switch: Settings > Privacy & Security > Local Network.
- Finding the Mac again by its `.local` name goes through the system's resolver (a connection to the host name). FSB does not send its own multicast packets on iPhone, whatever the Kotlin does, because that needs the entitlement.
- A re-signed build with a new bundle id is a new app to iOS and asks again. The setup page expects that.
- Phase 13 uses a loopback VPN to mount the disk image. S13 or Phase 13 must check that the socket to the Mac still connects with that VPN on. [I]
- Every device check that involves the network is on a phone. The interop script against the real listener stays, and proves the protocol only.

**Warning signs:**
- The runner is missing from Settings > Privacy & Security > Local Network.
- The connection sits in "waiting" forever.
- Pairing works at once after the owner opens the runner by hand and not otherwise.
- A reconnect by name fails and by address works.

**Phase to address:** Phase 1 (S13). Phase 3 (the dial, the reason, the words). Phase 13 (the VPN).

**Source and confidence:** HIGH. Apple technote TN3179 and `NWPath.UnsatisfiedReason`, read 2026-12-28. [A] The VPN interaction is reasoned here. [I]

---

### Pitfall 28: The loopback fallback is a door for every app on the phone

**What goes wrong:**
If S12 fails, the app talks to the runner over 127.0.0.1. Loopback is outside the Local Network rules, so there is no prompt, and any app on the phone can connect to a loopback port. A web page can try as well, and the agent can open web pages.

- **Posing as the app.** Another app connects to the runner and asks for the audit list, changes a rule, or asks for a fill.
- **Posing as the runner.** The runner is dead. Another app binds the port. The FSB app connects and sends the owner's rules, or vault edits.
- **First contact.** With no shared file and no shared key, the two have nothing to prove themselves with the first time.
- **A wider bind.** A listener bound to all interfaces by mistake is on the Wi-Fi network, and the source's promise that the runner "dials out and never listens on the network" is broken.

**Why it happens:**
iCTRL's app does talk to its runner this way, with a key exchange and a key in its own Keychain, so it looks like a solved problem. The first contact is the unsolved part.

**How to avoid:**
- The runner listens, on 127.0.0.1 only. A test reads the bound address. The app never listens, because a suspended app stops serving.
- Both ends prove themselves on every connection with keys made at first contact. First contact is confirmed by the owner: the runner posts a notification with a short code and the owner types it into the app, once. Silent trust on first connection is not acceptable.
- Nothing is served before the handshake. A request with a web origin is refused.
- The port is chosen at start, and the app learns it through the confirmed first contact and a stored value, not from a fixed number another app can sit on.
- Links do not carry commands (Pitfall 21).
- Vault edits made in the app travel inside the authenticated channel and are encrypted to the runner's key. Phase 8 states whether that is acceptable to the owner before it is built.
- This is a fallback. If S12 passes, none of it is built.

**Warning signs:**
- A listener on `0.0.0.0` or `::`.
- The app accepting whatever answers on the port.
- A pairing between app and runner that needs no action from the owner.
- A fixed port number in the source.

**Phase to address:** Phase 1 (S12 decides whether this exists). Phase 3 (the listener). Phase 7 (first contact). Phase 8 (vault edits).

**Source and confidence:** MEDIUM. iCTRL's source for the pattern (`RunnerClient.swift`). [M] The source document for loopback being outside Local Network rules and for suspended listeners. [R] The attacks are reasoned here from loopback being open to all apps. [I]

---

### Pitfall 29: The runner's words come from a bundle that is not `Bundle.main`

**What goes wrong:**
The approval prompt reads "approval.allow.title". Or it is in English on a Japanese phone. Or the app asking for Local Network access is called "FSBRunnerUITests-Runner".

- In the runner's process, `Bundle.main` is Apple's test host. FSB's code and strings are in the nested test bundle and in package resource bundles. The default string lookups search `Bundle.main` and return the key.
- A notification whose text is given as a localization key is resolved by the system against the app's main bundle, which has no FSB strings.
- The languages a process may use are taken from its main bundle. A host that declares only English keeps the whole process in English, whatever the test bundle holds.
- The name under the icon, in the notification settings and in every permission alert is the host's. So are the purpose strings in those alerts. Changing them needs an edit to the host's `Info.plist` after the build and before signing.
- If the owner changes the phone's language, iOS restarts apps. For the runner that is a death that needs an icon tap.

**Why it happens:**
A UI test was never meant to speak to a person.

**How to avoid:**
- One lookup function in the shared code takes a bundle and a language list, and both processes use it. It never touches `Bundle.main` in the runner. iCTRL shares one such file between its two processes.
- The runner chooses the language itself from the phone's preferred languages and the 14 it carries, and loads that table directly.
- Notification titles, bodies and action titles are final text, resolved by the runner before posting.
- The build script's post-build step sets the host's display name and purpose strings, and adds the 14 languages for them or states that these few system-drawn strings are in English.
- A test in the runner's own target loads one key in each of the 14 languages and fails if any comes back as the key.
- Action titles are checked for length in all 14. iOS shortens long ones, and "Allow" and "Decline" must not shorten to the same thing.

**Warning signs:**
- A key with dots in it on screen.
- English text in the runner's notifications while the app is translated.
- An unfamiliar app name in a permission alert.
- A language check that covers the app target only.

**Phase to address:** Phase 3 (the lookup, the post-build edit). Phase 6 (prompt text). Phase 7 (the 14 languages and the check).

**Source and confidence:** MEDIUM. The host and the post-build edit: the source's reading of Xcode 27.3 and iCTRL's project file. [R] [M] Bundle lookup rules are long-standing Foundation behaviour, recalled from training and not re-read today. [A, to re-read] Not checked on a phone.

---

### Pitfall 30: Swift 6 concurrency in a process whose main thread blocks for seconds

**What goes wrong:**
Four faults, each seen by other people or following directly from the language rules:

- **A build setting that will not compile.** With the default actor isolation set to the main actor, an `XCTestCase` subclass fails with "Main actor-isolated initializer 'init()' has different actor isolation from nonisolated overridden declaration". The advice in the Swift forum thread (83418, last post 2026-08-28) is to set the default to `nonisolated` for the test target and mark the class `@MainActor`. Two compiler bugs on crashes when such objects are released (swiftlang/swift 84644 and 87316) had no fix announced in the thread.
- **A callback on the wrong queue.** Swift 6 checks isolation at run time. A closure written inside main-actor code and called by a system framework on its own queue stops the process (`_dispatch_assert_queue_fail`). The runner is full of such callbacks: the socket's state and receive handlers, the notification centre's delegate, timers, scene notifications. Each one is a way to die quietly (Pitfall 6).
- **Everything waits behind the screen call.** XCUI types belong to the main actor and their calls block it for seconds, or for minutes when hung. Anything else that needs the main actor waits: a ping, the watchdog (Pitfall 8), and worst, the owner's Decline or Stop if its handler hops to the main actor.
- **Objective-C exceptions.** XCTest raises them. Swift cannot catch them (Pitfall 6). A Swift package target cannot hold Objective-C beside Swift, so the catch needs its own target.

A fifth, smaller one: an `async` test method is, in the words of a Swift Testing maintainer in that thread, "invoked in an unspecified isolation domain". The source's `@MainActor func testRun() async throws` already states the isolation, and must keep stating it.

**Why it happens:**
New Xcode projects set main-actor defaults for app code (recalled from training, not re-read), and it reads well. The runner is the one target where the main actor is the slowest place in the process.

**How to avoid:**
- Default isolation is `nonisolated` for the UI-test target and for both packages. `@MainActor` appears only on the types that hold XCUI objects. The setting is in the checked-in project and a test reads it.
- The main actor does one thing: XCUI calls, one at a time. The socket, the ping, the watchdog, the notification delegate, the guardrail state and the audit writer are actors or queues of their own, and none of them awaits the main actor to do its job.
- Stop and Decline work while a screen call is hung. Their path is: delegate callback, then an actor, then the socket and a flag, with no main-actor hop. Stop's last resort is to end the process, which is the correct outcome for Stop.
- Every closure handed to a system framework is written in a nonisolated place and marked `@Sendable`. Delegate classes are not main-actor classes.
- Only values cross between actors. XCUI objects never leave the main actor. The mapper turns a snapshot into plain values there and returns them.
- A second, Objective-C target in `FSBAutomation` holds the exception catch.
- A Mac test blocks the main actor on purpose for 20 seconds through a fake gesture sink and checks that pings continue, the watchdog answers, and Stop is handled. This is the only cheap test of the design's central claim.
- No semaphores or blocking waits in async code. `nonisolated(unsafe)` and `@unchecked Sendable` are allowed only in listed files, and a check counts them.
- The runner uses XCTest, not Swift Testing. Xcode 27.3 added UI tests with Swift Testing (95593221); it is new, and a never-ending test has no reason to be its early user.
- The Phase 1 spike is built in Swift 6 mode with these settings, so the faults show in week one.

**Warning signs:**
- A crash log whose top frames are `_dispatch_assert_queue_fail` or `swift_task_isCurrentExecutor`.
- Pings that stop for exactly as long as a tool call runs.
- Stop that takes effect only after the current action ends.
- A build that broke after a new Xcode with no code change.
- `@preconcurrency` or `nonisolated(unsafe)` spreading through the runner.

**Phase to address:** Phase 1 (the spike's settings). Phase 3 (project settings, the actors, the Mac test, the shim). Phase 6 (Stop and Decline off the main actor).

**Source and confidence:** MEDIUM for the compile error and the release crashes: one forum thread with replies from people who work on Swift's testing libraries, read 2026-12-28. [M] MEDIUM for the run-time isolation crash: several Apple forum threads found by title in search, not each read. [S] HIGH that a blocked main actor delays everything isolated to it. The Xcode 27.3 note. [A]

---

### Pitfall 31: Kotlin and Swift agree in the tests and differ on real text

**What goes wrong:**
`Verifier` parses the snapshot text back to build the change report, so the Swift output has to match Kotlin's exactly. Translation line by line keeps the logic and changes the meaning of the standard library underneath it:

| Kotlin on Android | Swift | What breaks |
|---|---|---|
| `length`, `take`, `substring` count UTF-16 units | `count`, `prefix` count whole characters as a person sees them | The 12,000-character limit and every cut fall in different places for emoji, flags and combined letters |
| `==` compares code units | `==` treats differently composed forms of the same letter as equal | Content-keyed refs: two labels get one key on iPhone and two on Android |
| `mutableMapOf`, `setOf` keep insertion order | `Dictionary` and `Set` have no order, and it changes each run | Any text built by walking a map or a set |
| `String.hashCode()` is fixed by the language | `hashValue` is seeded per process | Any key or id built from a hash |
| `Int` arithmetic wraps on overflow | `+` and `*` stop the process on overflow | A hash loop ported as written kills the runner (Pitfall 6) |
| `Double.toString()` switches to `1.0E7` at ten million | Interpolation prints `10000000.0` and switches to an exponent much later, written `1e+16` | Any number in agent-facing text |
| `roundToInt()` rounds a half toward positive infinity | `rounded()` rounds a half away from zero | Negative coordinates and halves, which are common in points |
| On the JVM, where the Kotlin tests and the vectors run, `\d`, `\w` and case-insensitive matching are ASCII by default | The same are Unicode-wide in `NSRegularExpression` and Swift `Regex` | A pattern the vectors say does not match Arabic-Indic digits matches them on the iPhone |
| `split(",")` keeps empty pieces | `split(separator:)` drops them | Field counts in parsed lines |
| `trim()` uses Kotlin's whitespace list | `trimmingCharacters(in:)` uses another | Keys that differ by an invisible character |
| `String.format` uses the default locale | Interpolation uses none | Digits and separators on an Arabic or German phone |
| `elapsedRealtime` and `uptimeMillis` differ on sleep | `ContinuousClock` and `SuspendingClock` differ the same way | The 120 s lease, approval windows, the 60 s session end |
| JSON key order and the printing of whole doubles are the Kotlin library's choice | `JSONEncoder` has no fixed key order unless told, and prints a whole double as `1` | Byte comparisons of frames, and the server's exact-key checks |

Android pixels are whole numbers. iPhone points are fractions (thirds on most phones). Every place the grammar prints a coordinate or a size needs one rule.

**Why it happens:**
The shared vectors are made of the text people test with: English, short, no emoji, small numbers. Every row above gives the same answer on that text.

**How to avoid:**
- The vectors include, by rule: emoji with joiners, a flag, a letter in both composed and decomposed form, Korean, Arabic with Arabic-Indic digits, a label one unit over each limit, a label cut in the middle of a pair, negative and half coordinates, empty pieces in every split, and an overflowing hash.
- Kotlin generates the vectors and a Kotlin test fails if they change. The Swift tests only read them. Neither side may rewrite a vector to make itself pass.
- The core states one rule for each row above, in a short document beside the vectors, and has one helper for each: length and cut by UTF-16 unit, comparison by scalar, ordered containers only in output paths, the hash written out with wrapping operators, one number printer, one rounding function, patterns with explicit character sets, one split, one trim, one clock passed in.
- A check fails the build on `Dictionary` or `Set` iteration, `hashValue`, `String(format:`, `Date()` and `.count` on a string inside the output paths of `FSBPhoneCore`.
- Both test suites run under a default locale that is not English (Arabic and Turkish are the usual two that find faults), on the Mac and in CI.
- Frames are compared as parsed JSON, never as bytes.
- Every ported file records the Kotlin file and the commit it was ported from. A check in the iPhone job lists the Kotlin files that have changed since. Android's `main` moves daily; the source's rule "port what is on `main` when Phase 6 starts" needs a way to know what moved after.
- The mapper is not covered by any of this. Its fixtures are captured on an iPhone (Pitfall 24).

**Warning signs:**
- A change report that is empty or wrong only on screens with emoji or non-Latin text.
- Refs that differ between two reads of the same screen.
- A vector suite that passes on the first try.
- A test that fails one run in ten (an unordered container).
- A crash in arithmetic.

**Phase to address:** Phase 3 (the rules document, the helpers, the non-English test run). Phase 4 (snapshot vectors). Phase 5 (change reports, clocks). Phase 6 (decisions). Phase 8 (vault model).

**Source and confidence:** HIGH that `Verifier` parses the text back (the source's appendix). [R] MEDIUM for the Kotlin and Swift behaviours in the table: language and library documentation, recalled from training and not re-read today, so each row is a test to write, not a fact to rely on. The claim that the vectors will miss them is a judgment. [I]

---

### Pitfall 32: Fourteen languages through a converter

**What goes wrong:**
Android's resources hold 957 strings and 15 plurals in 14 languages, and the plan converts them with a script. Read in the repository on 2026-12-28:

- **Folder codes.** Android uses `in`, `iw`, `pt-rBR`, `zh-rCN` and `zh-rTW`. iOS wants `id`, `he`, `pt-BR`, `zh-Hans` and `zh-Hant`. A wrong code does not fail. That language quietly shows English.
- **Format marks.** The files use `%1$s` 56 times and `%1$d` 51 times, with `%2$s`, `%2$d` and `%3$d`. In a Swift format string `%s` with a Swift string is a crash, and `%d` reads 32 bits of a 64-bit number. They must become `%@` and `%lld`.
- **Plural forms.** Arabic has six, Russian four, Hebrew three in these files, and Spanish, French and Brazilian Portuguese carry `many`. A form iOS asks for and the file lacks falls back silently.
- **Android's escapes.** Backslash-apostrophe, `&amp;`, `<xliff:g>`, CDATA and inline markup mean nothing to iOS and show as typed.
- **Android's words.** Strings that name the accessibility service, the APK, a fingerprint or the volume chord are correct translations of the wrong sentence on an iPhone.
- **Xcode rewrites String Catalogs.** A build can reorder a `.xcstrings` file, add keys it finds in the source and mark others stale. A generated file that the IDE edits will fail a byte comparison on every developer's Mac.
- **Two bundles.** The runner needs its strings in its own bundle (Pitfall 29).

**Why it happens:**
"No established converter exists" (the source). The script is new code with 14 outputs, and nobody on the project reads all 14.

**How to avoid:**
- The script's `--check` fails on: any `%s` or `%d` left in an output; a placeholder count or order that differs from the English string; a plural form missing for a language, against a table in the script that says which forms each of the 14 needs; an Android escape left in an output; a language folder outside the fixed map of 14.
- `--check` compares meaning (keys, values, forms), not bytes, and generated entries are marked so Xcode does not treat them as its own. If that cannot be made stable, generate plain `.strings` and `.stringsdict` files, which Xcode does not rewrite. Decide in Phase 3 with a one-day trial, not in Phase 7.
- A list of keys whose Android wording is wrong on iPhone is made in Phase 7 by reading all 957 English strings once. Each gets an iPhone string in all 14 languages. The language check counts iPhone-only keys that are still English, and the phase is not done above zero.
- Numbers in text the agent reads are never localized (Pitfall 31). Numbers in text the owner reads are. The "days left" line of a 7-day signature is a shared vector in Arabic, Russian and Hebrew.
- The app is run once in Arabic and once in Hebrew for layout, with a bundle id and an English app name inside a sentence, before Phase 7 ends.
- The script is a Node script and CI runs Node 20; use nothing newer.

**Warning signs:**
- A percent sign or a backslash on screen.
- One language's screens in English.
- A crash when a string with a name in it is shown.
- A git diff of thousands of lines in the strings file after a build.
- "1 days".

**Phase to address:** Phase 3 (the format decision and a first converter, because Phase 6's prompts need text). Phase 7 (all 14, the iPhone wording, the check). Phase 14 (the READMEs).

**Source and confidence:** HIGH for the counts, codes and marks. [R] HIGH that `%s` with a Swift string is wrong in a format string. MEDIUM that Xcode rewrites catalogs: widely reported, recalled from training and not re-read today. [S]

---

### Pitfall 33: Signing a test bundle inside an app, for other people

**What goes wrong:**
The build installs and dies at launch, and the person who signed it has no log to read.

- The nested `.xctest` "has to be signed first, from the inside out, and it has to carry the runner's bundle id". Most signing tools "leave the `.xctest` alone. The package then installs fine and crashes the moment it launches". (iCTRL's README.)
- Two free-account tools refuse or mishandle it today: SideStore 0.7.0 ("extension … not found in targetAppBundle", iCTRL issues #16 and #19) and iLoader, which wants the test bundle's id to extend the app's (pull request #12).
- A distribution profile "installs but never launches". Only a development profile carries `get-task-allow`.
- A free account gives 7 days, 10 App IDs and three sideloaded apps on a phone, and a signing tool that lives on the phone is one of the three. FSB is two.
- An explicit App ID is unique across all accounts. The ids in the repository can be registered by one team. Everyone else renames, and every place that assumed the id breaks (Pitfalls 23 and 26).
- The checked-in project holds a team id. Each contributor's Xcode rewrites it, and the diff gets committed.
- A packaged build can carry the builder's provisioning profile, which iCTRL's notes describe as "your name, team id and device UDIDs".
- Appium and iCTRL both strip the XCTest frameworks from the runner so that it binds to the phone's copy. That copy follows the phone's iOS version, so private calls can vanish with an iOS update while the build is unchanged.

**Why it happens:**
Xcode does all of this correctly for the owner and shows none of it. Phase 14 is the first time anyone else signs.

**How to avoid:**
- The signing script signs inside-out and then verifies: each nested bundle has a signature, the ids are what the host expects, the entitlements are present, the profile is a development profile. It fails with a sentence, not a stack.
- Team and bundle-id prefix live in a local, untracked settings file with a checked-in example. The project file holds neither. CI builds with signing off.
- The release workflow checks its own output: no provisioning profile, no signature folder, no team id, no device id, no person's name anywhere in the package.
- The README names the signing tools that were tried, with their versions and the date, and says which fail and why. "Works with any signer" is never written.
- The app's Overview shows the days left on the signature, and a notification warns a day before.
- Phase 3 does a small part of Phase 14 early: build unsigned, sign with the script, install, start from the icon. S1 needs that shape anyway (Pitfall 3).
- The self-test's report of missing private calls (Pitfall 6) is what turns "broke after an iOS update" into a sentence.
- One question goes to the owner before Phase 14: the unsigned package contains Apple's test host program. The source already raises licence section 7.6 for the package. Whether Apple's host may be passed on inside it is a second question of the same kind. This is not legal advice. The alternative is a release of source and a build script.

**Warning signs:**
- "Installs, opens, closes."
- "mapped file has no cdhash" in a device log.
- A team id in `git diff`.
- A bug report that starts "I used" and names a signing tool.
- An install that worked for a week.

**Phase to address:** Phase 3 (local settings file, the early signing trial). Phase 14 (script, checks, README, the owner's decision).

**Source and confidence:** MEDIUM. iCTRL's README, issues and pull requests. [M] [S] Appium's guide. [M] Free-account limits: Apple, per the source. [A] The question about Apple's host is raised here, not answered. [I]

---

### Pitfall 34: The owner's developer account (STOP CONDITION, as policy)

**What goes wrong:**
Something done for convenience puts the owner's Apple Developer membership at risk, or publishes the owner's identity.

- A build signed by the owner's team is given to another person, or another person's phone is added to the owner's account. The source records the limits: development profiles are for the owner and Authorized Developers (licence section 2.1), other distribution to third parties is barred (7.6), 100 iPhones a year with slots that free only at renewal, and accounts closed over it.
- A build is uploaded to App Store Connect, TestFlight or notarization "to see what happens". It will be refused for private calls, and the upload itself is a record under section 3.3.1(A).
- The owner's signing certificate or an App Store Connect key is stored as a CI secret so that a workflow can sign. A workflow that can sign, in a public repository, is a way to lose the identity.
- The team id, a device id or the phone's name (which usually holds its owner's first name) is committed, or uploaded in a CI artifact such as a result bundle or a log.

A second matter belongs here because it has the same cause. A development-signed app is debuggable by design. The paired Mac can attach to it and can copy its container. The agent runs on that Mac. So:

- Anything in either app's container is readable from the Mac: the vault file, the audit list, a pairing secret kept in a file.
- A launch from the Mac can carry arguments and environment variables into the app.

**Why it happens:**
Signing for a friend is one checkbox. The debug entitlement is not a choice: without it the runner does not run.

**How to avoid:**
- Written into every plan of Phases 3 and 14, and checked at review: no artifact signed by the owner's team leaves the owner's Mac; no device is added for another person; no upload to any Apple distribution service.
- CI has no signing identity and no Apple account key, in any workflow, and builds with signing off. A test greps the workflows for the secret names that would mean otherwise.
- CI uploads no result bundles and no device logs. Artifacts are an allow-list.
- Nothing in a container is secret unless it is encrypted under a key that is in the Keychain, bound to this device and usable only while unlocked. The vault already works this way in the plan; the pairing secret and the loopback keys must as well.
- No launch argument or environment variable changes behaviour in a release build. Debug switches are compiled out.
- The README says, in the section on what FSB can and cannot protect, that a computer paired for development can read an app's files and attach to it, and that this comes with development signing.
- A tester is added only as an Authorized Developer, by the owner, by name.

**Warning signs:**
- A plan step that exports an IPA "for testing" signed by the owner's team.
- A CI secret whose name contains certificate, p12, provisioning or an Apple key id.
- A ten-character team id in a diff or a log.
- A secret in a plain file in the App Group folder.
- A launch argument such as `-skipApproval`.

**Phase to address:** Phase 3 (CI job, project settings, where secrets live). Phase 8 (the vault key). Phase 14 (release workflow, README). Review of every plan in between.

**Source and confidence:** HIGH for the licence sections and limits as the source records them from Apple's agreement. [A] HIGH that `get-task-allow` permits a debugger. [A] MEDIUM that the Mac can copy a development app's container with Apple's device tool: recalled from training, and the source lists what `devicectl` can do without naming file copy. [A, to re-read] Launch with environment variables: the source's check of this Mac. [R]

---

### Pitfall 35: The second phone kind is added in most places

**What goes wrong:**
The iPhone pairs and then half-exists: listed and not treated as a phone, or paired and never listed, with no error anywhere. Read in `mcp/src` on 2026-12-28:

- The quoted literal `'android'` appears 50 times in 11 files, 24 of them in `bridge.ts`.
- `BROWSER_KINDS` is `['chrome', 'safari', 'android']` and `PHONE_KEY_PREFIX` is `'android-'` (`browser-routing.ts:18-20`).
- `isPhoneBrowser` is `key.startsWith('android-')` (`phone/adapt.ts:30`), and `forget-phone.ts:22` requires the same prefix.
- `browser-entry.ts` returns no details unless `reply.kind === 'android'`, and checks the app's id against a package pattern that rejects hyphens.
- `parseRoster` and two sibling parsers in `bridge.ts` drop any entry whose kind fails `isBrowserKind`. This is how an older relay process loses an iPhone: silently.
- `bridge-auth.ts:61` accepts a state file only if its keys are exactly the known ones. Android's milestone audit records the earlier cost: a stock server read the file "as invalid once the phone server has written to it".

Mixed versions are the normal state, not an edge. Android's device log records a check that could not be run because "the hub that runs is an older one".

**Why it happens:**
The kind is a string compared in many places, and a missed comparison fails closed and quiet, which looks like "no phone".

**How to avoid:**
- Phase 2 starts by replacing the literals with one definition: the list of phone kinds, a function that says whether a key is a phone's, a function that gives a key's kind, and the app-id pattern for each kind. Then a test fails on any quoted `'android'`, `'android-'` or `'ios'` outside that file and an allow-list.
- Four combinations are tested with processes of both versions: new hub with new relay, new hub with old relay, old hub with new relay, and a downgrade after an iPhone has paired. For each, the expected result is written down, and "the iPhone is silently missing" is acceptable only if `pair_phone` or `list_browsers` says why.
- `pair_phone` for an iPhone checks the hub's version and says "restart the server" when the hub is older.
- An iPhone's pairing is stored where an older server does not look at all, so that an older server sees no phone, not an Android phone with an iPhone's id. The source's side file for the kind has the opposite effect on a downgrade ("an absent kind means `android`").
- The kind is fixed at pairing. A later `device:auth` that states another kind, or none where one was stored, is refused.
- The phone's tool wording is served by kind. Server tests pin the phone prompt today, so the change moves pins (Pitfall 36).
- The session journal's `source.device` gains its `ios` value in the same phase, and every consumer of it is listed. The project's notes say unknown labels can make the telemetry server drop a batch; that was not re-read today and must be checked before a new value is sent.
- Nine Kotlin test files read `mcp/src`. `npm test` does not run them. Phase 2 runs `./gradlew :app:testDebugUnitTest` before its push.

**Warning signs:**
- An iPhone that pairs and is missing from `list_browsers`.
- `forget_phone` refusing an `ios-` key.
- Diagnostics with no details for an iPhone.
- An app id with a hyphen refused as invalid.
- A new `=== 'android'` in a diff.

**Phase to address:** Phase 2. Phase 9 (journal). Phase 10 (wording for the remaining tools).

**Source and confidence:** HIGH. Read in the repository on 2026-12-28. [R] The storage recommendation is this document's. [I]

---

### Pitfall 36: The repository's own tripwires

**What goes wrong:**
A correct change turns CI red in a place that has nothing to do with phones, or turns it green without having run. Each of these was read in the repository on 2026-12-28:

- **A hash of `mcp/src/types.ts`.** `tests/extension-ui-locale.test.js` pins its sha256. Adding `'ios'` to `BrowserKind` (line 161) changes it.
- **The CI gate's `needs` line.** `tests/mcp-native-host-packaging.test.js:1082` matches the exact list of jobs, ending `changes, android]`. Adding an `ios` job breaks the match.
- **The gate's rule for skipped jobs.** The `all-green` job lets only `android` be skipped. A path-filtered `ios` job that is skipped fails every pull request that does not touch iPhone code.
- **Path lists kept twice.** The `changes` job and `android-app.yml` list the same paths by hand.
- **Six tracked build files** under `mcp/build`. A source change that alters one must be committed with its rebuilt file.
- **The test chain.** A new `npm test` command goes into the chain once and into `REFINEMENT_ROOT_TEST_COMMANDS` in `tests/delegation-phase-contract.test.js`. `npm test` stops at the first failure, and one suite binds port 7226, so a local server holding that port ends the run early.
- **Node 20 in CI.**
- **The deploy's allow-list.** `.dockerignore` ignores everything and re-admits named paths, `android/README.md` among them. Anything the site or its server reads from `ios/` is absent in production until it is added.
- **The site's phone redirect.** `tests/showcase-android-page.test.js` pins that an iPhone opening Home is sent to `/android`.
- **Planning files.** GSD writes to the root `.planning` unless `ios/.planning/` exists first.

And for the new macOS job: hosted runner images change under a fixed label, a new default Xcode brings new compiler errors with no code change (Pitfall 30), macOS minutes cost about ten times Linux, and a push cancels the run before it.

**Why it happens:**
The repository pins exact text on purpose. The pins are far from the files they guard.

**How to avoid:**
- Before editing any shipped file, run the search `AGENTS.md` gives (`grep -rl "<file name>" tests/`) and recompute each pin in the same commit, with the comment the tests' history uses.
- Phase 2's plan lists these by name as tasks: the `types.ts` hash, the `needs` regex, the `all-green` rule, both path lists, the build files.
- The `ios` job is added to `needs`, to the skip rule and to the pinned regex in one commit.
- The job selects its Xcode by version, prints it, and runs only when `ios/`, the server's phone code or the shared vectors change.
- Run the whole chain before the first push, with no local server on 7226, and read the end of the output to see that the last suite ran.
- Collect commits into one push.

**Warning signs:**
- A red test named for extension locales after a server change.
- `all-green` failing with every job green and one skipped.
- A test run that ends early with `EADDRINUSE`.
- A site page that works locally and lacks its iPhone content in production.

**Phase to address:** Phase 2 (server pins, CI gate). Phase 3 (the macOS job). Phase 14 (site, deploy list, redirect).

**Source and confidence:** HIGH. [R] Runner cost and image changes: the source and GitHub's runner-images repository as the source cites it. [M]

---

### Pitfall 37: Treating "restart with no computer" as ordinary work

**What goes wrong:**
Phase 13 is planned like the phases before it and turns out to be a second project. What iCTRL needs for the same result, by its own README: Wi-Fi, the internet at the first mount, a separate loopback VPN app, a pairing file in a special format made on a computer, a 215 MB compiled library, and a third-party mirror of Apple's disk image files.

- Every one of those is an outside dependency, and the owner's rule is that each library is asked for first.
- Apple's image files are Apple's. FSB cannot ship them, and a mirror FSB does not control can disappear.
- The pairing file is a credential for the phone's developer services. In the app's container the paired Mac can copy it (Pitfall 34).
- iOS allows one VPN at a time. An owner who uses a VPN loses it while the mount runs, and the socket to the Mac may not survive (Pitfall 27).
- iOS 27's "Pair with app" row was reported working on 27.2.1 and failing on an iPhone 11 with 27.0.1, and no Apple page for it was found.
- The mount "broke at iOS 26.4 and changed twice in December 2026" (the source's risks table).

**Why it happens:**
The row in the roadmap is one line long, and the exit check ("after a restart, FSB is back with no computer") sounds like a feature.

**How to avoid:**
- Phase 13 opens with its own device questions and its own go or no-go, like Phase 1. The roadmap flags it for research.
- Nothing in Phases 3 to 12 depends on it, and no text promises it. Until it ships, the setup page says that a restart needs the Mac.
- Each dependency is put to the owner with its licence, size and maintainer count before any code.
- The pairing file, if one is used, is kept under a device-only Keychain key and out of backups.
- The mount lives in FSB's own app. A free account has no slot for a separate sideloaded helper (correction 6 above).
- If it is not a go, the product still stands: the README states the restart steps, and S15 has already timed them.

**Warning signs:**
- A Phase 13 plan with no research step.
- A binary over 100 MB added to the repository or the build.
- A download address in the code that is not Apple's or the owner's.
- "Survives a restart" in any text before Phase 13 is done.

**Phase to address:** Phase 1 (S15 records the baseline). Phase 13.

**Source and confidence:** MEDIUM. iCTRL's README. [M] The source's notes on the pairing row. [S] One VPN at a time is long-standing iOS behaviour, recalled from training. [A, to re-read]

---

### Pitfall 38: A vault codec written by hand that opens the file and returns the wrong password

**What goes wrong:**
The plan writes its own KDBX codec, with its own ChaCha20, because the Swift libraries are one-maintainer or GPL. The format has a property that makes small mistakes silent: protected values are encrypted with one running keystream, in the order they appear in the document. A reader that skips one protected value it does not expect (in an entry's history, a custom field, the recycle bin) decrypts every later value with the wrong part of the stream. The file opens, its checks pass, and the passwords are wrong. A writer with the same fault writes a file that only it can read.

Around the codec:

- **Tests that prove the wrong thing.** The RFC 8439 vectors prove the cipher. They do not prove how the format derives its key and nonce.
- **A save that fails halfway** leaves no vault.
- **The key's Keychain attributes.** One wrong attribute lets the key sync to iCloud or go into a backup. One identity change loses it (Pitfall 26).
- **Typed fills.** A secret is typed through XCTest (Pitfalls 15 and 16). XCTest writes an activity log of what a test does. Whether the typed text appears in that log, or in the device's log that a paired Mac can read, on a runner started from its icon, is not known. [I]
- **Imports.** A file from another app is untrusted XML inside an encrypted wrapper, and may use Argon2, which is refused by name until a library is approved.

**Why it happens:**
The happy path works on the first file tried, which is a small file FSB wrote itself.

**How to avoid:**
- Round trips, both ways, before any screen exists: files written by Android's build and by KeePassXC open on iPhone with every value equal, and files written on iPhone open in both. The fixtures include history entries, custom protected fields, an attachment, a deleted entry, and non-Latin passwords. The repository already has a `kdbx-interop` CI job and fixtures under `android/app/src/test/resources/kdbx/`; the Swift codec joins that job.
- A test that reads a fixture whose third protected value is known, after two the model does not use.
- Every save writes a new file, opens it again, compares, and only then replaces the old one. One earlier copy is kept. Android's device log records the same order for its key wrap.
- The key's attributes are set in one function and a test reads them back: this device only, usable only while unlocked, not synchronized.
- The vault file, its index, the audit list, the pairing state and the recordings are excluded from backups, as Android's backup rules exclude them (`android/app/src/main/res/xml/backup_rules.xml`). On iOS the exclusion is a flag on the file, and replacing a file by rename can drop it. Put these files in one folder that carries the flag, and test the flag after a save.
- Phase 1 or Phase 8 types a marker string into a secure field and then searches the device's log from the Mac for it. If it is there, fills need another method or the README needs the sentence.
- The XML parser has external entities off and a size limit.
- A wrong-password fill is not retried (Pitfall 16), and the fill is refused when the app in front is not the entry's app at the moment of typing (Pitfalls 10 and 23).

**Warning signs:**
- Interop tests that use only files FSB wrote.
- One entry's password correct and the next one garbage.
- The vault present on a restored phone, or absent after a reinstall, with no message.
- A password in Console on the Mac.

**Phase to address:** Phase 1 (S12 for the key, the log search). Phase 8.

**Source and confidence:** MEDIUM. The codec plan and the fixtures: the source and the repository. [R] The keystream rule is the KDBX 4 format as its implementations document it, recalled from training and not re-read today. [S] The log question is raised here and has no source. [I]

---

## Technical Debt Patterns

Shortcuts that look reasonable in this project and what each costs later.

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Copying the Phase 1 spike into Phase 3 | Days saved | The spike has no supervisor in the path, no exception catch and no failure-proof test. The source gives `ios/spike/` an import ban for this reason | Never. Reuse the measurements, rewrite the code |
| A private call with no public twin behind the seam | The fast path, now | An iOS point release removes the call and the tool with it | Only with a self-test entry and a public mode. The screen-recording switch is the one known call with no public twin; it is named as such (Pitfall 7) |
| Constant bundle ids, group ids or ports | Works on the owner's phone | Fails for every other signer, and own-app refusal with it (Pitfalls 23, 26, 28) | Never outside the project file and tests |
| Leaving out the Objective-C exception catch "until it is needed" | One target fewer | The first exception in the field is a dead runner with no message (Pitfall 6) | Never |
| Using the tools "just on my own phone" before Phase 6 | An early demo | The source's rule is that nothing is used outside tests before guardrails | Never |
| A simulator run recorded as a device check | No owner time needed | False evidence that hides exactly the faults that stop the project (Pitfall 1) | Only to shake out code, and labelled as that |
| Making the ported core "more Swift" (new types, merged files) | Nicer code | The Kotlin file and the Swift file can no longer be compared line by line, and drift goes unseen (Pitfall 31) | In the device layer and the screens. Not in the ported files of `FSBPhoneCore` |
| Defaults when the shared rules file cannot be read | No crash | Rules silently off on a locked phone (Pitfall 25) | Never. Refuse |
| Hand-written strings in place of the converter | Phase 3 and 6 can show text | Fourteen languages drift from Android's source | For the few strings Phases 3 and 6 need, under keys the converter takes over in Phase 7 |
| Triggers that poll at a fixed short interval | Simple | Every poll is a read on the one queue: battery, heat, and agent calls that wait | Only with backoff and no poll while an agent call is queued |
| `nonisolated(unsafe)` or `@unchecked Sendable` to get past the compiler | It builds | A data race in a process that cannot afford a crash (Pitfall 30) | In listed files, counted by a check |
| Building both the App Group design and the loopback design | Either S12 answer is covered | Two state layers to secure and test | Never. S12 decides one |

## Integration Gotchas

Mistakes at the edges between FSB and something it does not own.

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| XCTest and `testmanagerd` | Treating them as a library that is simply there | They exist only while the disk image is mounted and follow the phone's iOS version. Probe at start and name what is missing (Pitfalls 5, 6) |
| `devicectl` | Using it to start the runner or hand it a pairing code | On iOS 27 a runner started that way never backgrounds. Use it for install and logs only (Pitfall 3) |
| Notifications from the runner | Localization keys, a delegate on the main actor, an action that brings the runner to the front, old prompts left in Notification Centre | Final text, a delegate off the main actor, background actions, removal on close (Pitfalls 21, 22, 29, 30) |
| Network.framework | Ignoring the waiting state; assuming URLSession's rules | Read the unsatisfied reason. The TLS check is the leaf-certificate hash in the verify block, with a test that a wrong fingerprint is refused (Pitfall 27) |
| The MCP server's hub | Testing a new build while an older hub is still running on the Mac | Record the hub's build before every check through MCP. Android's device log has a check blocked by exactly this (Pitfalls 2, 35) |
| The App Group folder | A database, or a lock held while the app is suspended | One writer per file, whole-file replace (Pitfall 25) |
| The Keychain | Reading "not available while locked" as "nothing stored". A key that syncs or enters a backup | Three answers: found, absent, try later. Attributes set in one tested function (Pitfalls 25, 38) |
| Free-account signing tools | Assuming any signer works | Two refuse or mishandle a nested test bundle today. Name the tools tried, with versions and dates (Pitfall 33) |
| KeePassXC and Android's vault | Testing only files FSB wrote | Round trips both ways with history, custom fields and attachments (Pitfall 38) |
| The microphone (Phase 11) | Starting a recording from the background | The source calls this contested. One device test on iOS 26.6.1 worked through `AudioRecordingIntent` with a Live Activity, and the runner cannot hold a Live Activity. Phase 11 needs its own device question before design |
| A Safari extension (Phase 12) | Assuming the app can message the extension | Apple: "You can't send messages from a containing iOS app to your web extension's JavaScript scripts". The extension must poll, and its background script's lifetime is unreliable (the source's findings) |
| Links, URL schemes and Shortcuts (Phase 10) | Assuming a capability runs silently | "Open in …?" is a SpringBoard alert (Pitfall 12), and any app can claim a scheme. Every capability is an approval |
| Photos (Phase 9) | Asking for the whole library | Add-only access, as the source says |
| The hosted macOS runner | Building with whatever Xcode is the default | Select the version, print it, and expect compiler errors to change with it (Pitfalls 30, 36) |

## Performance Traps

"Scale" here is one phone. What grows is the size of a screen, the length of a session and the hours the runner stays up.

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Reading properties element by element | Reads of ten seconds and more | One snapshot, walked in memory (Pitfall 11) | Any screen with more than a few dozen elements |
| Android's settle loop, a full read every 100 ms | Every action takes seconds; the phone warms | S9's cheap change signal first (Pitfall 18) | At once. iCTRL reports a median of 416 ms for its private read and gives the public one a 2 s budget |
| The front-app probe over a growing catalogue | Every decision gets slower over weeks | Bound it, try recent apps first, measure at 50, 200 and 500 ids (Pitfall 10) | Hundreds of ids |
| XCTest's wait for a quiet app | Taps of 4 to 60 s in apps that animate | Turn the wait off, or use the event path (Pitfall 18) | Any video, map or feed |
| Calls against an app that left the screen | Stalls of 16 s, one after another | Check the front app before every live query (Pitfall 8) | The first time the owner switches apps mid-task |
| Screen recording left on | "System Data" grows by gigabytes | Pitfall 7 | Within hours |
| Full-size screenshots | Slow frames, memory peaks | Android's short-edge setting and JPEG, as the source says | Every screenshot on a large phone |
| A still after every action (Phase 9) | Storage and battery fall in long sessions; actions queue behind stills | Each still is a call on the one queue. Budget them, and enforce the retention and size limits Android has | Sessions of hundreds of actions |
| Trigger polling (Phase 10) | Idle battery drain; agent calls answered late | Backoff; no poll while a call waits | More than a few triggers |
| Reconnecting in a tight loop when Local Network is off | Heat, a full log | Read the reason, stop, tell the owner (Pitfall 27) | The first denial |
| A ping every 25 s for eight hours | Unknown. Battery and heat were "not found" by the source | S14 gives numbers. The server reaps at 90 s, which bounds any longer interval | S14 decides |

## Security Mistakes

Specific to an agent with hands on a personal phone, development-signed, next to a Mac where the agent also runs.

| Mistake | Risk | Prevention |
|---------|------|------------|
| Accepting an Allow by its kind, not by the open prompt's id | The agent presses a stale prompt in Notification Centre | Pitfall 21 |
| Sending input while a prompt is open, or with an abandoned gesture still in flight | The agent's own touch lands on Allow | Pitfalls 8, 21 |
| Agent-chosen words first in a prompt | The owner approves a sentence, the runner does something else | Runner-built text; screen text marked and capped (Pitfall 21) |
| A command, approval or secret accepted from a link | Any app, web page or the agent can send it | Links only wake (Pitfalls 3, 21, 28) |
| A loopback service with no proof of who is calling | Any app reads the audit list or changes a rule | Pitfall 28 |
| Taking the app's identity from the agent, the screen or a cached value | Rules for one app applied to another | System sources only, re-read before each decision, unknown means refuse (Pitfall 10) |
| An unknown app treated as allowed | Apps outside the catalogue are unprotected | Pitfalls 10, 14 |
| XCTest's own alert handling left on | A permission granted with no owner | Pitfall 18 |
| A secret in a plain file in a container | The paired Mac can copy the container, and the agent has a shell there | Keychain-wrapped, device-only (Pitfall 34) |
| A typed secret in a log | Readable from the Mac | The marker test in Pitfall 38 |
| A secret on the general pasteboard | Other apps and the owner's other devices | No paste for secrets, or a local-only item that expires (Pitfall 16) |
| Filling a saved login into web content inside another app | The app's login typed into a page from anywhere | Refuse unless the page's address is readable and matches (Pitfall 23) |
| A pairing token carried by a link in Phases 3 to 6 | Another app that claims the same scheme receives it | One-time, 60 s, useless without the pinned certificate. Remove the route when Phase 7's camera exists (Pitfall 3) |
| Launch arguments or environment switches in a release build | The Mac changes the app's behaviour at launch | Compiled out (Pitfall 34) |
| A signing identity in CI | Loss of the owner's developer identity | Pitfall 34 |
| A screenshot taken while a banner from another app is up | Another app's message goes to the agent | Phase 6 decides and tests (Pitfall 13) |

## UX Pitfalls

The owner is the only user. Most of these are about the first hour and the first restart.

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| The runner's icon opens a blank screen that vanishes | The owner thinks it crashed, and taps again | One plain sentence on that screen, and the standing notification as proof it is running |
| Two icons with similar names | The owner opens the wrong one | Distinct names and marks. If S1 finds that a link from the app starts the runner (Pitfall 3), "Start" becomes a button in the app |
| A system prompt asks for the passcode with Apple's words | It looks like phishing | Onboarding shows the prompt before it appears (Pitfall 4) |
| A permission alert names an app the owner never heard of | The owner taps Don't Allow | Set the host's display name after the build (Pitfall 29) |
| A promise about iOS's banner | The banner stays, and the owner feels misled | Promise nothing until S3 (Pitfall 9) |
| After a restart nothing works and nothing says why | The owner gives up | Name the state: disk image, icon tap, passcode (Pitfall 5) |
| Approval buttons behind a long press | Every approval times out | A practice prompt in onboarding (Pitfall 22) |
| Safeguard titled as if it listed the phone's apps | The owner believes unlisted apps are covered | "Apps FSB knows about", and how to add one (Pitfall 14) |
| A 7-day signature with no warning | FSB stops on day eight | Days left on the Overview, a notice the day before (Pitfall 33) |
| Android's onboarding copied step for step | Steps that do not exist on iPhone, and missing ones that do | Build the flow from the source's setup list. Detect each step's state where iOS allows and name the one that is missing |
| Android's words in iPhone strings | Instructions for settings that are not there | The iPhone wording list (Pitfall 32) |
| Stop that waits for the current action | The owner watches the phone keep going | Stop off the main actor, and teach the volume buttons (Pitfalls 20, 30) |
| The owner picks up the phone mid-task | Mixed input, a sent message | Say it in onboarding; pause on the signs that can be seen (Pitfall 20) |

## "Looks Done But Isn't" Checklist

Each line is a claim a phase will want to make, what is usually missing behind it, and the check.

- [ ] **Phase 1 measurements:** Often missing the start method, the build id and the minutes since restart. Verify every row has all three and none says "simulator".
- [ ] **The runner survives:** Often tested from Xcode with a cable. Verify the shipped-shape build, started from the icon, for eight hours, with free space read before and after.
- [ ] **Typing works:** Often tested once, soon after a restart. Verify three times after a restart, with the field read back, and a secure field proved by a sign-in.
- [ ] **Taps work:** Often judged by the call returning. Verify by the screen changing, on a SwiftUI list as well as a UIKit button.
- [ ] **Reads are complete:** Often missing what SpringBoard has drawn on top. Verify a read with a permission alert up says so.
- [ ] **Secure fields are masked:** Often true until "show password" is tapped. Verify the mask after the swap.
- [ ] **The app in front is known:** Often tested only on apps FSB opened. Verify an app outside the catalogue reads as unknown and is refused, and the identity is right after Home.
- [ ] **Approvals work:** Often tested by a person pressing Allow at once. Verify a stale notification does nothing, an answer after a runner restart is a decline, and the locked-phone and Focus cases are timed.
- [ ] **Stop works:** Often tested while idle. Verify during a hung call.
- [ ] **The phone connects:** Often tested on an install that already had Local Network access. Verify a fresh install, and that a denial produces the sentence that names the switch.
- [ ] **Rules are shared:** Often missing the locked phone and the killed app. Verify a rule change is seen before the next action, and an unreadable file refuses.
- [ ] **Fourteen languages:** Often true of the app only. Verify the runner's notifications in all 14, zero iPhone-only keys in English, and no key shown as text.
- [ ] **Vectors pass:** Often on English text only. Verify the vectors were generated by Kotlin, include the cases in Pitfall 31, and pass under a non-English default locale.
- [ ] **The server knows `ios`:** Often missing mixed versions. Verify old hub with new relay, `forget_phone` on an `ios-` key, the Kotlin tests, and every recomputed pin.
- [ ] **Anyone can install it:** Often only the owner has. Verify a second person, a free account, a named signing tool, and a package with no identity in it.
- [ ] **The vault works:** Often on FSB's own files. Verify both directions with Android and KeePassXC, the backup flag after a save, and what happens after a reinstall.
- [ ] **Sessions record:** Often missing limits. Verify the storage cap, and that no still is kept of a screen with a secret mark.
- [ ] **Docs are done:** Often missing the limits. Verify the README lists the iOS versions checked on a phone with dates, the restart steps, the signing tools tried, and what FSB cannot protect.
- [ ] **The phase is done:** Often with device checks pending. Verify `ios/DEVICE-GAP.md` has no open row for the phase, or the owner's written leave for the named rows.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| S1 or S2 fails (3, 6) | HIGH | The on-phone route ends. Bring the Mac-attached product to the owner as a new decision. Keep `FSBPhoneCore` and the server work, which serve either route |
| Typing fails by every method (15) | HIGH | Stop, as the source says. Re-run S8 on each new Xcode and iOS release, and keep the row dated |
| S7 fails on every path (17) | HIGH | Bring to the owner. A read-only product is possible and is a different product |
| No safe approval channel (21, 22) | HIGH | Move approvals to a screen in the app, and accept that opening it changes the app in front, so the held action is refused and asked again. If that also fails the checks, do not ship guardrails or anything after them |
| S12 fails (26) | HIGH | The runner owns all state; build Pitfall 28's channel. Replan Phases 3, 7 and 8 around it before starting Phase 3 |
| Storage filled by recordings (7) | MEDIUM | iCTRL clears them with a script run from a computer over a cable. Write FSB's steps in the README before anyone runs an early build |
| A private call disappears with an iOS update (5, 6, 33) | MEDIUM | The self-test names it. Switch that seam to its public mode, update the README's list of checked versions |
| A hung call (8) | LOW | Answer the agent, drop what is queued, refuse screen calls, and ask for an icon tap if it does not return |
| The runner died (6) | LOW | Icon tap and passcode. Read the crash log from the phone's analytics data, and add its cause to the self-test |
| Local Network refused (27) | LOW | The switch in Settings. If the runner is not listed, delete and reinstall it |
| A missed `'android'` literal ships (35) | MEDIUM | A server patch release. Older hubs stay in the field, so the message from `pair_phone` matters more than the fix |
| Parity drift found late (31) | MEDIUM | Regenerate vectors from Kotlin, fix the Swift helper, add the case. If `Verifier` disagreed, treat change reports from that build as wrong |
| Ids rewritten by a signing tool (26) | MEDIUM | The signing script writes the ids. Existing installs lose their shared state on reinstall; say so |
| The vault key is lost after a re-sign (26, 38) | HIGH without an export, LOW with one | Restore from the exported file. This is why the export exists before the first entry is saved |
| The owner's team id or a device id is committed (34) | MEDIUM | Remove it going forward. Whether to rewrite history is the owner's decision |
| A build signed by the owner's team has left the owner's hands (34) | HIGH | The owner revokes the certificate and removes the device. Stop work until the owner says otherwise |
| CI is red on a pin (36) | LOW | Recompute in the same commit, with the reason in the comment |
| A phase was closed with device checks open (2) | MEDIUM | Reopen it. Run the checks in one session before the next phase's device checks are written |

## Pitfall-to-Phase Mapping

By pitfall. "Verification" is what shows that the prevention worked.

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1. Phase 1 that measures the wrong thing | 1 | Every `MEASUREMENTS.md` row has phone, iOS build, runner build, start method, cable state and minutes since restart |
| 2. Phases closed before device checks | All; table set up in 1 | `ios/DEVICE-GAP.md` is a table with a status column; open rows per phase can be counted in one command |
| 3. Icon start and the pairing-code route (STOP) | 1, then 3 | S1 has five start methods recorded; a pairing-code route is chosen and tried on the phone |
| 4. First start: three prompts | 1, 3, 7 | A fresh install reaches "paired" with each prompt answered, three times in a row |
| 5. Disk image lost at restart | 1, 3, 13, 14 | After a restart the self-test names the missing mount; S15's steps are in the README |
| 6. The runner dies quietly (STOP) | 1, 3 | S2 passes on the shipped-shape build; a thrown exception in a test double is caught and reported |
| 7. Screen recording fills the phone | 1, 3 | Free space before and after eight hours differs by megabytes |
| 8. Calls that cannot be cancelled | 3, 5 | The Mac test with a blocked main actor; a queued call behind a hang is answered "not run" |
| 9. The banner and the session | 1, 3, 7 | S3 written in words; open-and-close passes ten of ten or is not built |
| 10. The app in front (STOP) | 1, 4, 6 | S16 on listed and unlisted apps; unknown is refused |
| 11. Reads: bounds, speed, web content | 1, 4, 12 | S4 and S5 numbers; a deep fixture and a huge label in the vectors |
| 12. Visible is not on top | 1 (S17), 4, 5 | A read with an alert up says so; a tap at a covered point is refused |
| 13. Secrets the engine does not know | 1 (S10, S17), 4, 6, 8 | Mask holds after "show password"; banner and suggestion-bar codes are refused |
| 14. No app list | 1, 4, 6, 7 | Safeguard shows the catalogue with honest wording; an unlisted app is refused |
| 15. Typing on iOS 27 (STOP) | 1, 5, 8 | S8 at three times after a restart; the method chosen by the self-test |
| 16. Text that is not the text asked | 1, 5, 8 | `type_text` replies with what the field holds; a clear that cannot be verified stops |
| 17. Gestures that do nothing (recommended STOP) | 1, 5 | S7 at 20 of 20 on four kinds of target; the start-up self-tap |
| 18. Settling and XCTest's alert handling | 1 (S7, S9, S17), 3, 5 | Tap time on an animated screen; no button pressed on an alert by an element call |
| 19. Opening and leaving apps | 1, 5, 10 | `open_tab` on a running app keeps its state; scroll-to-end on a list of hundreds |
| 20. Owner and agent at once | 1 (S9), 5, 7, 14 | A front-app change with no FSB action pauses the session |
| 21. An approval the agent can press (recommended STOP) | 1 (S11), 3, 5, 6 | Stale notification, in-flight gesture and restart cases all end as decline |
| 22. An approval the owner never sees | 1 (S11), 2, 6, 7 | S11 timed by a person in four conditions |
| 23. Rules on a changing identity | 2, 4, 6, 8, 14 | Mixed-case and hyphenated ids; own-app refusal on a renamed install |
| 24. Checks on iPhone-shaped text | 1, 4, 6 | iPhone-captured fixtures in the vectors; a code in a joined label is caught |
| 25. Two writers | 1 (S12), 3, 6, 7 | Rule change seen before the next action; locked phone refuses |
| 26. Entitlements and rewritten ids | 1 (S12), 3, 8, 14 | S12's four parts, plus one run through a free-account tool |
| 27. Local Network | 1 (S13), 3, 13 | Fresh install connects; a denial shows the sentence |
| 28. Loopback fallback | 1 (S12), 3, 7, 8 | Built only if S12 fails; bind address test; first contact needs the owner |
| 29. Strings outside `Bundle.main` | 3, 6, 7 | A runner-target test loads one key in 14 languages |
| 30. Swift 6 concurrency | 1, 3, 6 | The blocked-main-actor test; project settings read by a test |
| 31. Kotlin and Swift text | 3, 4, 5, 6, 8 | Vectors with the listed cases, generated by Kotlin, run under a non-English locale |
| 32. Fourteen languages | 3, 7, 14 | `--check` passes; zero iPhone-only keys in English |
| 33. Signing for others | 3, 14 | The early signing trial in Phase 3; a second person's install in Phase 14 |
| 34. The owner's account (STOP, policy) | 3, 8, 14, and plan review | No signing identity in CI; package scan; secrets only under Keychain keys |
| 35. The second phone kind | 2, 9, 10 | The literal test; four version combinations |
| 36. Repository tripwires | 2, 3, 14 | Full chain green before the first push, last suite seen |
| 37. Restart with no computer | 1 (S15), 13 | Phase 13 has its own go or no-go |
| 38. The vault codec | 1, 8 | Round trips with Android and KeePassXC; the marker test for logs |

By phase, for the roadmapper.

| Phase | Pitfalls it must handle | What changes in the phase as the source wrote it |
|---|---|---|
| 1 Device test | 1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17, 18, 21, 22, 26, 27, 30, 37 | S1 records five start methods and a pairing-code route. S2 reads free space and uses the shipped-shape build. S7 becomes a stop. S8 runs at three times after a restart. S11 is timed by a person and tries a stale notification. S12 has four parts. S16's bar is made countable. A new row S17 covers system surfaces. The spike is built in Swift 6 mode. `ios/DEVICE-GAP.md` gets its table |
| 2 Second phone kind | 22, 23, 35, 36 | Starts by gathering the kind literals in one place. Decides whether approvals need a pending answer. Tests four version combinations. Lists the pins as tasks |
| 3 Runner and bridge | 3, 4, 5, 6, 7, 8, 9, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 36 | The heaviest phase for pitfalls. Adds: the exception catch target, the input counter, the blocked-main-actor test, run-time ids, a local settings file, an early signing trial, the strings format decision, the parity rules document |
| 4 Read | 10, 11, 12, 13, 14, 23, 24, 31 | Adds: the SpringBoard snapshot, the catalogue, the secret mark's memory, iPhone fixtures |
| 5 Act | 8, 12, 15, 16, 17, 18, 19, 20, 21, 31 | Adds: the check at the point, drop-on-timeout, the source test that no input skips the supervisor |
| 6 Guardrails | 10, 13, 14, 18, 21, 22, 23, 24, 25, 29, 30, 31 | Likely needs deeper research: the approval channel is new design, not a port |
| 7 The app | 4, 9, 14, 20, 22, 25, 28, 29, 32 | Onboarding is written from the iPhone setup list, with a practice prompt |
| 8 Vault | 13, 15, 16, 23, 26, 28, 31, 34, 38 | Waits on S12. Likely needs deeper research on the key and on typed secrets |
| 9 Sessions | 35 (journal value), performance rows | Standard patterns |
| 10 Remaining tools | 19, 35, integration rows for links and triggers | Standard patterns, with every capability an approval |
| 11 Voice | Integration row for the microphone | Needs its own device question first |
| 12 Safari pages | 11 | Needs its own research, as the source says |
| 13 Restart with no computer | 5, 27, 37 | Needs its own research and its own go or no-go |
| 14 Install, docs, site, release | 5, 20, 23, 26, 32, 33, 34, 36 | A second person's install is the real test of Pitfalls 23, 26 and 33. Two questions go to the owner first: licence section 7.6, and Apple's host inside the package |

## Sources

Read on 2026-12-28 unless a line says otherwise. Dates are those shown on the page.

**Apple** (HIGH unless noted)
- developer.apple.com/forums/thread/849249, "XCUITest text entry drops characters on physical iOS 27 devices since Xcode 27 GA (FB24932647)". Two posts, both "Oct '26". One report with one confirmation. MEDIUM.
- Xcode release notes: 27, 27.1, 27.2, 27.3 (the newest listed). Items 181945323, 182553164, 182695157, 95593221, 187479559, 179418483, 168107814.
- Technote TN3179, "Understanding local network privacy". `NWPath.UnsatisfiedReason.localNetworkDenied`.
- `UNNotificationInterruptionLevel.timeSensitive`; `UNNotificationActionOptions.authenticationRequired`.
- `UIPasteboard.OptionsKey.localOnly`.
- `XCUIApplication.launch()`.
- `CFBundleIdentifier`.
- Recalled from training and not re-read today, so LOW until re-read: the built-in interruption handling in UI tests (WWDC 2020); the `0xdead10cc` termination code; the limit on declared URL schemes for `canOpenURL`; bundle localization lookup rules; one VPN at a time; the backup-exclusion flag being dropped when a file is replaced; `devicectl` copying an app's container; Xcode's template default for actor isolation.

**Maintainers** (MEDIUM: statements about their own projects)
- github.com/OpenMinis/iCTRL: release v1.98.26 (2026-12-24) and its notes; README; `SKILL.md`; `project.yml`; source comments in `ActionHandler.swift`, `ForegroundApp.m`, `EarlyURLHook.m`, `LockStateMonitor.m`, `QuiescenceDisabler.m`, `RunnerClient.swift`; issues 2, 13, 14, 16, 18, 19, 20; pull requests 12, 15, 17. The source was read from a local copy made for the earlier research; nothing was built or run. One project.
- appium.github.io/appium-xcuitest-driver, "Run Preinstalled WebDriverAgentRunner" (page dated 2026-10-28).
- github.com/appium/appium issues 23140 (closed 2026-09-20, last comment 2026-11-18), 23139 (closed 2026-11-06), 22636 (closed 2026-08-20).
- forums.swift.org thread 83418, "XCTestCase compiler error with Swift 6.2 default actor isolation MainActor" (2025-11-26 to 2026-08-28); swiftlang/swift issues 84644 and 87316 as cited there.

**This repository** (HIGH)
- `ios/.planning/PROJECT.md`, `ios/.planning/sources/architecture.md`, `ios/AGENTS.md`, `AGENTS.md`.
- `android/.planning/research/PITFALLS.md`, `android/DEVICE-GAP.md`, `android/.planning/STATE.md`, `android/.planning/v1.0-MILESTONE-AUDIT.md`. Used for process lessons only, as those documents record them.
- `mcp/src/types.ts`, `browser-routing.ts`, `bridge.ts`, `bridge-auth.ts`, `phone/adapt.ts`, `phone/browser-entry.ts`, `phone/forget-phone.ts`.
- `tests/extension-ui-locale.test.js`, `tests/mcp-native-host-packaging.test.js`, `tests/delegation-phase-contract.test.js`, `tests/showcase-android-page.test.js`.
- `.github/workflows/ci.yml`, `.dockerignore`, `mcp/package.json`.
- `android/app/src/main/res/values*` (string and plural counts, folder codes, format marks), `android/app/src/main/res/xml/backup_rules.xml`.

**Not found, or not settled**
- No Apple statement on the typing fault, and no fix in any release note.
- No Apple page for iOS 27's on-phone "Pair with app".
- No source for whether an icon-started runner can close and reopen its automation session, beyond one product's behaviour.
- No source for battery or heat.
- No source for whether XCTest logs typed text where a paired Mac can read it.
- No source for whether Xcode's automatic signing will give a UI-test runner an App Group and a Keychain group.
- The two typing reports disagree on whether characters are lost.

---
*Pitfalls research for: FSB for iPhone, an on-phone XCUITest runner and SwiftUI app, as the twin of the Android app*
*Researched: 2026-12-28*
