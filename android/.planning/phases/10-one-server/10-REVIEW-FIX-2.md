---
phase: 10-one-server
fixed_at: 2026-12-12T14:36:31Z
review_path: .planning/phases/10-one-server/10-REVIEW-2.md
iteration: 2
findings_in_scope: 5
fixed: 5
skipped: 0
status: all_fixed
---

# Phase 10: Code Review Fix Report, iteration 2

**Fixed at:** 2026-12-12T14:36:31Z
**Source review:** .planning/phases/10-one-server/10-REVIEW-2.md
**Iteration:** 2

**Summary:**
- Findings in scope: 5 (2 warnings, 3 info; scope "all")
- Fixed: 5
- Skipped: 0

The work was done in place on branch `LakshmanTurlapati/lakshmanturlapati/one-server-phone-as-browser`, as the orchestrator instructed. No worktree, branch, recovery sentinel or merge was made. There is one commit per finding, with no trailer. Each code fix has a test, and each test was run against the code before its fix and failed there. For WR-101 and WR-102 the tests were written and run before the fix. For IN-101, IN-102 and IN-103 the changed source file was swapped for its committed version from a scratch copy, the test was run, and the file was restored and checked with `cmp`.

## Fixed Issues

### WR-101: A reconnecting phone's agents are refused AGENT_CAP_REACHED by their own stale places

**Status:** fixed: requires human verification (a logic fix to the cap bookkeeping)
**Commit:** 8cae9fc
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`
**Applied fix:** In `_attachDevice`, when the same device's slot is about to be replaced, `_releasePhoneClaims` runs on the slot being replaced before `_registerExtensionClient` replaces it. This is the review's first option, placed in our phone code rather than in upstream's `_registerExtensionClient`, so no upstream line changed. The replaced slot's `agentIds` is cleared there, so the old socket's later `'close'` finds nothing to release and cannot take a place from the new slot. `_releasePhoneClaims` also still skips any id another slot holds.

**Other paths checked, as the orchestrator asked.** Every place that removes a slot was read: replacement, the slot's own close handler, `_takeListenerPhones`, `_closeLocalPhones`, `_closeUnpairedPhone`, the reaper and `_closeHubSockets`. Only `_closeHubSockets` had the same defect. On a hub that gives up its port (`_abandonHub`, `disconnect`), it cleared the hub-port phones from `slots` and closed them gracefully, and their places were given back only when each socket finished closing, up to 30 s for a half-open one. It now releases the places of every android slot it closed. This runs after the listener phones are back in the map, so an agent that is also registered on a kept phone keeps its place. The other paths release at once, or close by `terminate()`.

**Tests (phone-slot.test.ts, "sends to a phone"):**
- "a phone that comes back while its old socket is still closing gives its agents' places back at once, and the old socket's close takes none of the new one's". This is the reviewer's reproduction: cap 1, one call through `AgentScope` and `sendAgentScopedBridgeMessage`, the old client socket paused so it never answers the close, and the same device attached again. It asserts that the next call reaches the phone, registering under a new id, and that `claimedAgentIds()` is then that id alone. After the old socket finishes closing, the id still holds its place and a third call needs no new registration. Before the fix this failed with `refused: AGENT_CAP_REACHED`.
- "a hub that gives up its port gives back at once the places held on the phones that came in by that port, and a phone it keeps keeps its own". Cap 2, one hub-port phone that is half open and one listener phone, with an agent on both. The hub loses its port, and a new agent then fits on the kept phone. Before the fix the stale place was still claimed.

**Departure:** None from the review's first option. The `_closeHubSockets` path is an addition found by the requested audit.

### WR-102: A `tcp:7225 tcp:7225` tunnel from an earlier build keeps the hub exposed with no warning

**Status:** fixed
**Commit:** deeb3f2
**Files modified:** `vendor/fsb/mcp/src/phone/hub-port-notice.ts` (new), `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`, `docs/android-distribution.md`, `android/DEVICE-GAP.md`
**Applied fix:** A new small module, `phone/hub-port-notice.ts`, holds the line and a once-per-process flag (`noteHubPortPhone`, plus `resetHubPortPhoneNotice` for tests). The bridge calls it in one place, at the end of a successful `_attachDevice` with `cameIn === 'hub-port'`. That covers both hub-port ways in, `device:auth` and `device:pair`. A listener's phone (`cameIn === 'listener'`) and a browser never reach the call, so with no phone nothing changes from upstream. The line names the hub port and the fixed adb arguments, built from `PHONE_LOOPBACK_PORT`, `CABLE_PORT` and `CABLE_REVERSE`. It contains nothing that came from a phone. It says the phone came in on the hub port through a cable mapping an earlier build set up, that any app on that phone can reach this port, and that `pair_phone` with mode usb or `install --phone` moves the cable to port 7228, because the new `adb reverse tcp:7225 tcp:7228` replaces the old mapping. D-55 is unchanged: the hub port's device paths still work.

The docs changed as asked. `docs/android-distribution.md` has an upgrade paragraph after the "Do not run `adb reverse tcp:7225 tcp:7225` by hand" paragraph. It explains the leftover mapping and the one stderr line, says to run `adb reverse --list` after an upgrade, and says how to replace the mapping. In `android/DEVICE-GAP.md`, the Phase 10 entry gains a three-step by-hand check for after an upgrade: `adb reverse --list` still shows `tcp:7225 tcp:7225`, the one stderr line appears, then `pair_phone` usb or `install --phone` and `adb reverse --list` shows `tcp:7225 tcp:7228`. It also names the test that stands in for those steps.

**Test (phone-slot.test.ts, "phone slot entry"):** "the first phone on the hub port writes one stderr line per process about the old cable mapping, with no secret and no device id, and a browser or a listener's phone writes none". A browser and a listener's phone write nothing. The first hub-port phone writes the line. A second hub-port phone, a hub-port pairing, the first phone coming back, and a phone on a second bridge in the same process write nothing more. The test asserts the exact text and its parts. No device secret, device id, pairing code, `device:paired` secret or id, or session secret appears in it, and neither does `android-` or `fsb-device://`. With the bridge call disabled the test failed (0 lines, 1 expected).

**Departure:** The once-per-process flag is in a module of its own, not a bridge instance field (the review's sketch). That makes it one line per process, as the orchestrator asked, whatever the number of bridges. The review's optional idea, that `install --phone` should remove a `tcp:7225 tcp:7225` entry itself, was not done: the orchestrator did not ask for it, and `adb reverse tcp:7225 tcp:7228` already replaces that mapping.

### IN-101: Stale lock takeover in withPhoneFileLock is not ownership-checked

**Status:** fixed: requires human verification (locking logic)
**Commit:** 6493255
**Files modified:** `vendor/fsb/mcp/src/phone/phone-auth.ts`, `vendor/fsb/mcp/test/phone-auth.test.ts`
**Applied fix:** Every write is still synchronous.
- **Taking the lock.** Each write mints a random token. It makes the lock with the same exclusive create as before (`O_CREAT|O_EXCL|O_NOFOLLOW`, mode 0600) and writes the token into it.
- **Taking over a stale lock.** The lock is renamed to a unique `phone-auth.lock.<hex>.aside` name in the same directory, and only then is the moved file looked at. If it is still stale it is removed. If it is fresh, it is a lock another waiter made since this one looked, and it is put back with `linkSync`, which does not overwrite a lock made in between. Where links are not supported it goes back with `rename`. Only one of two waiters can move the stale file. The other finds nothing there, or finds the first waiter's fresh lock and puts it back.
- **Releasing.** A write removes the lock only while it still holds its own token. When the lock is old enough to be taken over at any moment (half the stale time or more), it is first moved aside and its token read again, so a takeover between the look and the removal cannot lose the new writer's lock.

**Departure:** The orchestrator's example was "rename a fresh lock over the stale one". That was not used, because two waiters that both judged the lock stale could each rename their own lock over it, and both would then run. The rename-aside-and-check form above is the review's own suggestion, and it does not have that problem. Three existing constraints shaped the design: the normal path still does exactly one `openSync` on the lock path (pair-qr.test.ts hooks it), and does no rename (a phone-auth test counts renames). An empty lock file left by an earlier build is still honoured.

**Remaining limit:** A put-back fails when a third writer makes a lock in the microseconds the lock path is empty. That needs a stale lock and three writers at once.

**Tests (phone-auth.test.ts, "the phone state file"):**
- "a lock holds a token of the write that made it, and a write whose lock was taken over while it ran leaves the new lock in place". This is the slow-holder case.
- "of two waiters on a stale lock only one takes it over: the other finds the lock the first made since, leaves it, and waits". `lstatSync` is hooked so the other waiter takes the lock between this waiter's look and its action. The test expects `PHONE_FILE_BUSY` and the other waiter's lock still there. Before the fix the write wrongly went through and deleted the other lock.
- "a write whose lock is taken over between its last look and its removal leaves the new lock in place". This is the release window.

All three failed on the code before the fix. All existing lock tests pass unchanged.

### IN-102: LanListener.holdsSockets counts sockets that have proved nothing

**Status:** fixed
**Commit:** 72db482
**Files modified:** `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/src/phone/lan-start.ts` (doc comment only), `vendor/fsb/mcp/test/listener-idle.test.ts`
**Applied fix:** `LanListener` keeps a set of the sockets it handed to the hub. A socket is added only when `attachAuthenticatedDevice` returned true: on `device:pair`, also only while the socket is still open, and on `device:auth`. It is removed on close and cleared in `close()`. `holdsSockets()` is now true only for a socket in that set that is still `OPEN`. A socket still waiting to send its first frame, one refused and still closing, and a phone socket the hub has replaced or closed are not counted. The method keeps its name, so `lan-start.ts` and the existing tests did not change. Only the interface comment in `lan-start.ts` was updated.

**Test (listener-idle.test.ts):** "a socket that has proved nothing does not keep a listener open", one test each for the cable and the Wi-Fi (TLS) listener. A stored pairing opens the listener. Two strangers then connect: one sends nothing, and one is refused for `relay:hello` with its stream paused, so the listener's side stays closing. `holdsSockets()` is false. While the pairing is good the listener stays open. Once the pairing has run out, `closeIfUnneeded()` closes it and the port is released. Both tests failed before the fix ("neither is a phone on the listener"). The existing positive cases still pass: a phone attached through a listener keeps it open (listener-idle.test.ts), and a paired phone is counted (cable-listener.test.ts).

**Departure:** None.

### IN-103: A serve or http start refused for phone keys names the wrong remedy when the cause is a corrupt file

**Status:** fixed
**Commit:** cca1983
**Files modified:** `vendor/fsb/mcp/src/phone/phone-auth.ts`, `vendor/fsb/mcp/test/phone-auth.test.ts`, `docs/android-distribution.md`
**Applied fix:** A new export, `phoneKeysRemainLine(result)`, picks the line from what the move answered, and `migratePhoneStateAtStart` says that line. Each line begins "Phone pairing state is still in ~/.fsb/bridge-auth.json:", then names the cause, then says that serve and http do not start while it is, then gives the advice for that cause:
- the phone file could not be written (`PHONE_KEYS_REMAIN_LINE`, still exported);
- the phone file is there and this build cannot read it (move it aside);
- another FSB process held the phone file the whole time (start again in a moment);
- the shared file is not in the shape an earlier build wrote (remove the `devices`, `pairingTokens` and `fsbAgentCap` keys and pair again);
- the shared file could not be rewritten;
- another program kept changing the shared file;
- a general line for a move that threw, or keys put back while it ran.

No line carries a value from either file. The doc sentence in Known limits now says that the line names the cause and the advice for it.

**Test (phone-auth.test.ts):** "the line said when phone keys stay behind names what kept them there, and carries no value from either file". It runs the start call for five real causes: an unreadable phone file, a directory at the phone path, a lock held throughout, a shared file not of the old shape, and a shared-file rename that fails. For each it checks the exact line, one line, the cause and advice text, no credential or session value, the serve refusal, that stdio still starts, and that all five lines differ. It failed on the old single line.

**Existing assertions changed (they pinned the defect):** three assertions in phone-auth.test.ts expected the old single line `[PHONE_KEYS_REMAIN_LINE]`:
- for `shared-file-invalid` ("the start-of-process call moves phone keys ... and is silent otherwise");
- for `shared-file-changed` ("the start-of-process call never throws ...");
- for a move that threw (the same test).

They now expect `phoneKeysRemainLine(...)` for that cause. The first also asserts that the cause is named and that "phone-auth.json can be written" is absent. The two assertions for `phone-file-unwritable` still expect `PHONE_KEYS_REMAIN_LINE` unchanged. No assertion was weakened or deleted.

**Departure:** None.

## Notes for the orchestrator

- Test count went from 422 to 431: two tests for WR-101, one for WR-102, three for IN-101, two for IN-102 and one for IN-103.
- `android/DEVICE-GAP.md` and `docs/android-distribution.md` were edited, as WR-102 and IN-103 needed. Nothing under `android/app` changed.
- Pre-existing, not from this work: running `tsc` on `test/phone-slot.test.ts` by itself reports 7 type errors at lines 406 to 423, in an older test (`Property 'key' does not exist on type 'never'`). Test files are not in the package's tsconfig, and none of the new test code has a type error.

## Command results, as run (Node v25.9.0)

- `npm run build --prefix vendor/fsb/mcp`: exit 0. It wrote no tracked file.
- `node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`: 431 tests in 43 suites, 431 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo. Exit 0, and the run ended by itself after about 11 s.
- `node --import tsx --test deploy/fsb-server/test/*.test.ts`: 34 tests in 9 suites, 34 pass, 0 fail, exit 0.
- `node scripts/check-repo-boundary.mjs`: exit 0. `--self-test`: exit 0.
- `cmp` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/`: `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts` and `tools/annotations.ts` are byte-equal.
- `diff` of `runtime.ts` against upstream: the four added lines only, the two imports for `registerPairPhoneTool` and `registerPhonePrompts` and their two calls.
- `git diff --stat f09e60c..HEAD -- vendor/fsb/mcp/test/hub-stock.test.ts vendor/fsb/mcp/test/phone-surface.test.ts vendor/fsb/mcp/src/phone/recording-tools.ts android/app`: empty.
- `git status --short` before this report was written: empty. After it, only this report is untracked.
- `git log --format=%B f09e60c..HEAD | grep -ci "co-authored-by\|generated with"`: 0.
- Nothing touched the real `~/.fsb` or ports 7225 to 7228. The built CLI, the MCP server, adb, an emulator and the Android app were not run. Scratch copies used to run the tests against the code before each fix were in `mktemp -d` directories outside the repository, and were removed.

---

_Fixed: 2026-12-12T14:36:31Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_
