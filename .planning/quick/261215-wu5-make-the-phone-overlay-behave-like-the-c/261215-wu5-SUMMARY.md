---
quick_id: 261215-wu5
status: complete
date: 2026-12-15
commits:
  - f9e7221
device_check: passed
---

# Quick Task 261215-wu5: Make the phone overlay behave like the Chrome extension

## What changed

- **`indicator/VisualSession.kt`** (new). This is the extension's implicit MCP visual session, with no Android dependency.
  - `VisualCall.of(raw)` reads the server's `visualSession` sidecar from `mcp:execute-action`. It needs both `visualReason` and `client`, and caps them at 300 and 64 characters.
  - The first call starts the session with that client. Each call replaces the status and moves the end to 60 s after it.
  - `is_final` ends the session once the action is over.
  - The status folds 2.6 s after it last changed, not while an action runs, and opens again for a new status.
  - A task result freezes the `M:SS` timer, shows "Done" with a check mark (or the result text in its colour), holds 3 s and clears.
  - The glow is thinking while a session runs and acting while an action runs, and absent otherwise.
- **`indicator/OverlayBadge.kt`**: rewritten to draw only that state.
  - The pill and the glow are `GONE` between sessions, and no frame loop runs.
  - The pill shows the client in mono capitals and the timer. The reason is the status line, at most two lines.
  - The ring is in the tone colour, and a result track shows on a final state. The pill wraps its content up to 248 dp.
  - It sits clear of the status bar, or the navigation bar when set to the bottom.
  - The `Chronometer`, the pairing label as the title, and the "Ready for the next action" line are gone.
  - The glow fades in over 600 ms and out over 500 ms.
- **No Stop on the pill, and taps pass through it.** The extension's MCP pill has no Stop. The plan first kept one as a phone safety rail. Then the phone's log showed the always-on pill's Stop had ended the owner's pairing:
  - at 23:42:59 a WhatsApp call came in;
  - at 23:43:03 and 23:43:05 two taps landed on the FSB pill window over the call banner;
  - at 23:43:07 the agent stopped with "You stopped the agent." and the secret was deleted.

  The notification's Stop and the three-press volume chord remain the kill switch.
- **`indicator/FeedbackPainter.kt`**: the bead runs from the state's first colour to its second, with its ends fading.
  - Acting runs from `#ff6600` to `#ff8c00`.
  - Thinking runs from `#ff8c00` to `#f59e0b`.
  - Session playback uses the same painter.
- **`act/ActionExecutor.kt`**: ticks the session before the safety decision. One `finally` ends the action, and ends the session when the call was final.
- **`PhoneAccessibilityService.kt`, `vault/VaultController.kt`**:
  - task status maps to done, partial or error;
  - the vault maps to done or stopped;
  - a result with no session up changes nothing, as `complete_task` without a session does in the extension;
  - `stopAgent` ends the session.
- **`.planning/REQUIREMENTS.md` TS-INDICATOR and `.planning/PROJECT.md`**: reworded at the owner's request. The overlay follows the extension's visual session, and the persistent notification is the while-bound indicator.

## Checks

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintRelease`: BUILD SUCCESSFUL.
  - 229 tests, 0 failures, 1 skipped. That is 26 more than before: 24 in `VisualSessionTest` and 2 in `IndicatorTest`.
  - Forbidden scan clean (12 needles).
  - Lint has no finding in a changed file; the rest are older warnings.
- Installed on the owner's Galaxy S24 Ultra over Wireless debugging with `adb install -r`: Success.

## Device check: passed

The owner's Galaxy S24 Ultra was checked on 2026-12-15 after a new Wi-Fi pairing (`android-lwgpmyes`), with screenshots taken through `adb exec-out screencap`.

The phone's earlier pairing had been revoked by the accidental Stop above, three minutes before the first install. The accessibility service had turned itself off as designed. The owner turned it back on and paired again.

- **Idle**, on the home screen with no agent working: no pill and no glow. Two frames 2 s apart differ only in a home-screen widget's own clock.
- **`open_tab app://com.sec.android.app.popupcalculator`** with `visual_reason` "Opening the calculator to check the overlay" and `client` "Claude":
  - right after it, the pill showed the wordmark, "CLAUDE", "0:01" and the reason on two lines, below the status bar;
  - the edge glow was up with its bead at the top left.
- **4 s later:** the pill had folded to its top line at "0:06", and the bead had moved down the left edge.
- **`press_key home` with `is_final: true`:**
  - 1 s later the pill and glow were gone;
  - 4 s later the frame was identical to the 1 s one outside the widget's clock, with no orange on the edge;
  - nothing is drawn between sessions.

The 60 s end with no final call, a task result's "Done" hold, and pause were not checked on the device. The unit tests cover them.
