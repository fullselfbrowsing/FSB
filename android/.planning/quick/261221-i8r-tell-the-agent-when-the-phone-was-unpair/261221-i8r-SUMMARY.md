---
quick_id: 261221-i8r
status: complete
date: 2026-12-21
commits:
  - 9be2790
  - 37fa637
  - 414e0cb
  - 4a93f34
---

# Quick Task 261221-i8r: tell the agent when the phone was unpaired or killed

## What changed

- **The phone says why.** Just before it closes its connection, the app sends one last frame, `device:unpaired`, with a reason and the time: `owner_unpaired`, `owner_stopped`, `locked`, `advanced_protection` or `screen_injection`. A stop now closes the socket instead of cutting it off, so that frame and the answers before it get out. Neither waits, and nothing that arrives after a Kill is run. A lost connection still says nothing.
- **The server keeps it.** The frame is taken only from the socket the phone's slot holds. The pairing ends at once in `~/.fsb/phone-auth.json` with `endedBy`, the slot closes, and the same secret opens nothing. The record goes at the next pairing, or a day later.
- **The agent is told at its next call.** What happened on the phone, that there is nothing to diagnose, and to pair again with `pair_phone`. A call the phone had not answered says it may have run. A phone never gets the advice about a browser extension. `list_browsers` has two new reasons, `unpaired_on_phone` and `stopped_on_phone`, and no longer promises that a phone that is merely away comes back.

Two things the plan did not name are covered as well: with the phone the only thing attached, every tool answered "Open Chrome/Edge/Brave" once it left; and a call to a phone's old name after it paired again now says that it has a new one.

## Not done

- **Nothing was run on a phone or an emulator, and no MCP client was asked.** The five checks are in `android/DEVICE-GAP.md`, "Unpair and Kill reach the agent".
- **Not upstream.** The plan meant PR 212's branch, but PR 212 merged into FSB's `main` on 2026-12-21 and npm's 1.0.0 is out without this. It needs a pull request of its own, which waits for the owner. A published server ignores the frame and works as before.
- **The README does not mention it,** because it installs the published server.
- **The owner's global install and the dead pairings were left alone.** An older server process cannot read the pairing file while an `endedBy` record is in it, so every MCP client has to be restarted after the install is refreshed.

## Checks

- Server: 530 tests, none failed. Android: 1,542 tests, none failed, 1 skipped as before (`LanInteropTest`, which the script below runs). Type check, lint, the debug build, `android/check-forbidden.mjs`, `scripts/check-repo-boundary.mjs` and `scripts/check-readme.mjs` pass.
- `scripts/check-lan-interop.mjs` now also stops the phone's own client as Kill does and checks that the reason reaches the server before the socket closes. It passes.
- Review: inline, over the whole diff. It found one gap in the tests, an ended pairing whose expiry has not passed, and no fault in the code. Seven deliberate breaks each failed a test.
