---
task: 261216-tr0
slice: A (keyguard-entry and lockout-safety control flow)
reviewed: 2026-12-17T04:47:59Z
depth: deep
diff_base: 67de568..HEAD
files_reviewed: 7
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidKeyguardUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardUnlock.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidProtectedSession.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/session/WakeActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt
tests_reviewed_list:
  - android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/session/ProtectedSessionControllerTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/LockPinVaultTest.kt
findings:
  blocker: 3
  warning: 3
  info: 3
  total: 9
status: issues_found
---

# Quick task 261216-tr0 — Code Review A

**Scope:** The real-device-PIN keyguard auto-unlock control flow and its lockout-safety
guarantees. Review is read-only; no source was modified.

**Severity classes in this slice:** per the task brief, a wrong or wrong-length PIN submission,
or any submission that recurs across wakes toward the 13th-attempt permanent (factory-reset-only)
lock, is the highest-severity defect possible. Findings are ranked by that lens.

## Summary

The happy path (keypad present, correct PIN, single submission, settle-before-confirm,
breaker-on-timeout) is implemented and the controller-level one-submission-per-wake guard and the
two AUTHENTICATION_TIMEOUT breaker trips are correct and tested. However the **cross-wake circuit
breaker — the only thing bounding wrong attempts toward the permanent lock — has two escape paths
and a race** (BL-01, BL-02), and **the bouncer key entry has no way to know a digit actually
landed** (BL-03), so a short/wrong PIN can be submitted and counted. Each of the three BLOCKERs is,
on its own, a path toward the 13-attempt permanent lock. The test suite proves the controller's
happy-path wiring but does not exercise the adversarial end paths that the BLOCKERs live on.

Note: several BLOCKERs depend on real One UI bouncer behaviour that a JVM cannot reproduce (the
plan deliberately defers that to an on-device test). They are still ranked BLOCKER because the code
provides *no* defense and the failure consequence is irreversible.

---

## Critical / BLOCKER

### BL-01: A submitted-but-failed wake ended by interrupt / connectionLost / stop never trips the breaker

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt:370-371, 506-532, 679-695`

**Issue:** `submissionFailed()` (the cross-wake breaker trip) is wired into exactly two end points:
the `step()` AUTH_WAIT timeout (`tripBreakerIfSubmitted`, line 547) and `screenOff()` during the
wait (line 419). But `beginEnd()` can also terminate an `AWAITING_AUTHENTICATION` wake via other
paths, and none of them consult `submittedThisWake`:

- `interrupt(reason)` → `beginEnd(reason, null)` (line 371) works in `AWAITING_AUTHENTICATION`
  (`beginEnd` guard at line 680 admits that state). `connectionLost()` → `interrupt(CONNECTION_LOST)`
  is reachable during the up-to-20 s wait while the bouncer is shown (the agent's socket dropping is
  an expected, frequent event — "the agent's round trip is the slow part").
- `stop()` (line 506) moves straight to `STOPPED` with one lock and no trip. Per MEMORY
  ("Locked phone unpairs"), a no-go app, a lock, the volume chord or Kill stops the agent routinely;
  after the service is re-enabled a fresh wake retries the still-wrong PIN.

**Failure scenario:** Wake → screen on → `tryKeyguardUnlock` submits a wrong PIN,
`submittedThisWake = true`, device still locked. At t+3 s the agent's socket drops →
`connectionLost()` → `interrupt(CONNECTION_LOST)` → `beginEnd` → RELOCKING. The breaker is NOT
tripped. On the next wake `keyguard.enabled` is still true, so another wrong PIN is submitted. Each
reconnect/Resume cycle burns one more real attempt — unbounded across wakes, straight toward the
13th-attempt permanent lock. `stop()` + accessibility re-enable gives the same recurrence (the
`submittedThisWake` latch is in-memory and lost on restart; the persistent breaker was never set).

**Fix:** Make the trip a property of `beginEnd` for a submission wake, not of two call sites. e.g.
inside `beginEnd`, if `current == State.AWAITING_AUTHENTICATION && submittedThisWake`, capture a
`trip` flag and have every `startEnd`/`stop` caller invoke `keyguard.submissionFailed()` once
outside the lock. `stop()` must do the same before it returns. The invariant to enforce: *any*
transition out of a wake that submitted a PIN, to anything other than ACTIVE (unlocked), trips the
breaker exactly once.

---

### BL-02: `submittedThisWake` is latched after the physical submission, so a `screenOff` racing the in-flight attempt skips the trip

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/ProtectedSessionController.kt:614-628` and `:403-421`; `android/app/src/main/java/com/fullselfbrowsing/phone/session/AndroidProtectedSession.kt:155-162`

**Issue:** `tryKeyguardUnlock` correctly calls `keyguard.attempt()` *outside* the lock (class
invariant), then re-acquires the lock to set `submittedThisWake = true` (line 626). But the physical
PIN submission happens *inside* `attempt()` — the Nth digit auto-submits, or the confirm press fires
after a 600 ms `SETTLE_MS` sleep — i.e. up to ~0.6 s+ *before* the latch is set. `screenOff()` runs
on the **main thread** (the `ACTION_SCREEN_OFF` receiver in `AndroidProtectedSession`, registered
with no handler), while `attempt()` runs on the session HandlerThread. So `screenOff()` can take the
lock during the in-flight attempt, read `trip = submittedThisWake` as **false** (line 413), and end
the wake as AUTHENTICATION_TIMEOUT without tripping the breaker — even though a wrong PIN was just
submitted.

**Failure scenario:** This is exactly the condition the slice tries to defend against: the S24
bouncer self-dims at ~10 s and `FLAG_KEEP_SCREEN_ON` was added for it. A power-button press or any
screen-off during the ~0.6 s window between the physical submit and the latch → `screenOff()` sees
`submittedThisWake == false` → no trip → next wake retries. Toward 13.

**Fix:** Set the "a submission is in flight / has happened this wake" latch *under the lock before
releasing it to call `attempt()`*, and roll it back only on a definitively-no-press outcome. Because
`enter()` guarantees no submission on its NOT_READY paths and no press at all on UNAVAILABLE, a safe
shape is: mark `submittedThisWake = true` before the call, then if the outcome is NOT_READY reset it
under the lock (accepting that a NOT_READY which somehow raced an end over-trips — safe direction).
Cleaner: have `KeyguardAutoUnlock` signal "about to submit" through a callback the controller latches
synchronously, so every concurrent end sees it. The breaker must never depend on a latch written
after the keys are pressed.

---

### BL-03: The bouncer key entry cannot tell a digit landed — mis-matched chrome and unverified presses can submit a short/wrong PIN

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt:99-134, 202-263`

**Issue:** RESEARCH.md §lockout states the invariant "only ever submit a full, **correct-length**
PIN … never enter partial/guessed digits" and "require the digit NumPadKey / numeric-keypad nodes".
The implementation cannot uphold it, for two compounding reasons:

1. **Matching binds to lock-screen chrome.** `digitOf` (line 256) matches any node whose trimmed
   text/desc starts with a digit followed by a non-digit — so a 12-hour clock `"9:41"` matches digit
   `'9'`, a notification line `"1 new message"` matches `'1'`, `"5%"` matches `'5'`. The walk runs
   over the whole `com.android.systemui` bouncer window root, which on One UI contains the clock /
   date / notification header, and BFS visits those shallow nodes *before* the deeper keypad keys, so
   a stray node wins the digit slot (`!digits.containsKey`, line 223) and the real `NumPadKey` is
   dropped. `hasAllDigits()` still passes (the other nine real keys fill the rest). No `isClickable`
   and no class (`NumPadKey`/`Button`) gate is applied, even though the dump already reads
   `isClickable`.

2. **A "successful" press is not a landed digit.** `press()` (line 124) returns true if
   `performAction(ACTION_CLICK)` returns true (dispatch succeeded ≠ digit registered — a hardened
   keyguard may accept and ignore the click) OR if the `dispatchGesture` fallback `onCompleted` fires
   (the tap landed on screen ≠ on a key — e.g. tapping the clock node's bounds). Either way `entered`
   is incremented and the loop proceeds. There is no read-back of the PIN field length / dot count to
   confirm progress.

**Failure scenario:** On a real PIN whose digits include a chrome-displaced digit (e.g. the owner's
PIN contains `9`, bouncer clock is 12-hour `"9:41"`), the `'9'` slot points at the clock TextView;
`press` fails ACTION_CLICK (not clickable), gesture-taps the clock bounds, returns true, the field
gains no digit. The loop completes with one digit missing → a wrong, wrong-length value is confirmed
and submitted (auto-confirm fires on the last press, or the confirm node is pressed). That is a
counted failed attempt. Repeat across wakes (see BL-01/BL-02 for why it may not trip) → 13.

**Fix:** (a) Restrict digit/clear/confirm candidates to `node.isClickable` and, where available, the
`NumPadKey`/`Button` class or a keyguard resource-id, and prefer the numeric-keypad container
subtree rather than the whole systemui root. (b) Verify entry progress: read the entry field's
reported length (or dot/character count) and require it to grow by exactly one after each press;
on any mismatch, `clearEntry` and return NOT_READY without ever reaching the submit/confirm. This
also closes the "clear-first backspace silently ignored" variant (see WR-03).

---

## Warnings

### WR-01: `attempt()` returns on the first `com.android.systemui` window, so the bouncer may never be examined

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt:62-73`

**Issue:** The window loop does `return enter(...)` on the first window whose root package is
`com.android.systemui`. There are normally several systemui windows (status bar, nav bar, the
keyguard host). `service.windows` order is not guaranteed to put the bouncer first. If a non-bouncer
systemui window is iterated first, `enter()` finds no keypad, returns NOT_READY, and the loop
*returns* — the actual bouncer window later in the list is never walked. Auto-unlock then
non-deterministically never engages and silently falls back to manual (fail-safe, but the feature
appears broken). RESEARCH.md says "select the window whose root package is systemui (the bouncer)",
i.e. the one with the keypad, not merely the first systemui window.

**Fix:** When `enter()` returns NOT_READY, `continue` to the next window instead of returning; or
scan all systemui windows and act on the one whose subtree actually contains the numeric keypad
(all of 0–9). Keep returning SUBMITTED immediately.

### WR-02: `isConfirm` / `isClear` matchers are substring-loose and can bind to a label or the entry field

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt:265-276`

**Issue:** `isConfirm` matches `"enter"`/`"confirm"`/`"done"` as substrings of desc+text+id lowercased,
so an `"Enter PIN"` field label/hint matches as the confirm node; `isClear` matches `"clear"`/`"delete"`
likewise. With no `isClickable`/role gate, the shallow label can win over the real OK/backspace button
(BFS order). Pressing a mis-matched confirm (the field label/field) does not submit → the full PIN
sits entered-but-unsubmitted → `enter` still returns SUBMITTED → the breaker trips with the misleading
"the saved PIN did not unlock" reason even though nothing was ever submitted (fail-safe but breaks the
feature and misinforms the owner). On a keypad that both auto-submits *and* exposes an enabled Enter,
the post-settle confirm press (line 113-115) is a second submission on an already-cleared field; the
`confirm.isEnabled` guard is the only thing preventing an empty re-submit.

**Fix:** Gate confirm/clear candidates on `isClickable` and prefer a keyguard resource-id; exclude the
entry field / labels. For auto-submit keypads, only press confirm when a digit count is still present
in the field after the settle (ties to BL-03's entry read-back).

### WR-03: Tests prove the happy path but not the lockout-safety end paths; the breaker→enabled gate is unverified

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/session/ProtectedSessionControllerTest.kt:1105-1188`, `android/app/src/test/java/com/fullselfbrowsing/phone/session/KeyguardUnlockTest.kt` (whole)

**Issue:** The controller tests cover one-submission-per-wake, retry-until-ready, UNAVAILABLE-stops,
the timeout trip, never-submit-no-trip, and swipe-keyguard-no-attempt — all good. But:
- No test exercises the `screenOff()`-trips-breaker path with a *submitting* keyguard
  (`theScreenTurningOffDuringTheUnlockWait…` uses `KeyguardUnlock.OFF`), so neither the intended
  screenOff trip nor the BL-02 race is covered.
- No test asserts that after a trip the next wake does not attempt (the `enabled` gate on
  `breakerTripped`). `AndroidKeyguardUnlock.enabled` — the actual gate chaining debug + wakeForAgent
  + autoUnlock + has + !breakerTripped — has no unit test at all; the controller tests use a
  `FakeKeyguard` with a constant `enabled`.
- `KeyguardUnlockTest` is entirely source-string assertions (substring ordering), so the node-walk
  behaviour behind BL-03/WR-01/WR-02 (digit matching, window selection, press-success semantics) is
  not behaviourally tested. This is understandable (a JVM cannot run Android nodes) but means the
  highest-severity logic rests on an on-device test that is not in this slice.

**Fix:** Add controller tests for (1) submit-then-screenOff trips once, (2) submit-then-interrupt /
submit-then-stop trips once (will fail until BL-01 is fixed — that is the point), (3) a tripped
breaker makes the next wake attempt zero times given a keyguard whose `enabled` reflects the breaker.
Extract the digit/clear/confirm matcher and the entry-progress check into pure functions that take a
lightweight node model so they can be unit-tested off-device.

---

## Info

### IN-01: `attempt()` blocks the poll thread for ~600 ms+ and can overshoot the AUTH_WAIT deadline

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/session/KeyguardAutoUnlock.kt:109-116, 141-167`; `ProtectedSessionController.kt:545-565`

**Issue:** `tryKeyguardUnlock` → `attempt()` runs `SystemClock.sleep(SETTLE_MS=600ms)` plus up to
`GESTURE_WAIT_MS=1200ms` per gesture-fallback digit on the session poll thread. The AUTH_WAIT
deadline is only checked at the top of `step()`, so a long attempt delays the next poll and can
overshoot 20 s by roughly one attempt duration. The server-wait budget (`theWaitsFitInsideTheServersWait`)
has margin, so this is not a correctness defect, but it narrows the margin and stalls the one poll
thread. Consider shortening the per-attempt settle or moving the settle re-read to a subsequent poll.

### IN-02: `LockPinRow` holds the typed PIN in an immutable `String`, never zeroized

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt:85-94`

**Issue:** The vault and `KeyguardAutoUnlock` carefully keep the PIN as a `CharArray` and zero it,
but the Settings row captures `val pin = entry` (a `String`) and passes it to a coroutine; the
plaintext lingers in the heap until GC. Debug-only and low-risk, but inconsistent with the
secret-discipline the rest of the feature enforces.

### IN-03: No upper bound on the stored PIN length

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/LockPinRow.kt:96, 115`; `KeyguardAutoUnlock.kt:48`

**Issue:** `MIN_PIN = 4` gates Save but there is no maximum. Android device PINs are ≤16 digits and
`MAX_ENTRY = 16` is the clear-first budget. A stored PIN longer than the real device PIN (or >16)
can never match, so it burns exactly one real attempt then (ideally) trips the breaker — not a
recurrence by itself, but it wastes an irreplaceable attempt. Cap the field at 16 digits.

---

_Reviewed: 2026-12-17T04:47:59Z_
_Reviewer: Claude (gsd-code-reviewer), deep cross-file pass_
_Diff base: 67de568..HEAD (tr0 only)_
