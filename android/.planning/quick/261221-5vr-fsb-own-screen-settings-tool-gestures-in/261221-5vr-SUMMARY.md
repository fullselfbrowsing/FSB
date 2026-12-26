---
quick_id: 261221-5vr
status: complete
date: 2026-12-21
commits:
  - f8a876c
---

# Quick Task 261221-5vr: FSB's own screen, the settings tool, gestures in a session, and one agent at a time

Second of three tasks from the UAT on the owner's S24 Ultra. Kotlin, plus one line in the server's own phone allowlist. No upstream file changed. The work was done inline, with no spawned agents.

## What changed

| Part | Change |
|------|--------|
| Leaving FSB's app | `shell/OwnScreen.kt`: the agent may leave the control panel once nobody has touched it for 15 seconds, with Home, the four tab tools and `list_tabs`. Every other call, and every other FSB screen, refuses as before. |
| Not opening it | `own_app` for FSB's own package in `open_tab`, `navigate` and `switch_tab`. |
| Resume agent | Both buttons send the app to the background. |
| `settings` | `shell/AgentSettings.kt` answers in upstream's shapes. Five settings are writable; the rest, with the app rules, are read-only. `'settings'` joined `PHONE_ALLOWLIST`. |
| Gestures in a session | A gesture is refused as `gesture_blocked` and the session goes on. `scroll` with an amount uses the list's own scroll action: the exact amount on Android 15 where the list takes one, else pages. |
| One agent at a time | `session/DriverLease.kt`: the first call that acts takes the phone, and another agent is answered `phone_in_use` until the task ends, two quiet minutes pass, or the connection drops. |

This amends D-04 of quick task 261216-j18, under which a gesture ended the session and locked the phone. `gesture_required` is only read now, from an end an older build stored.

## What the review changed

- **A listing with no agent's name passes the lease.** The server sends `list_credentials`, `list_payment_methods`, `get_logs`, `search_memory` and the session lists without a name for every agent. Counted as another agent's, the holder's own `list_credentials` would have been refused. They read nothing on the screen, and the protected session already lets them pass.
- **Another agent's `list_tabs` no longer ends a session.** The lease lets it through, and the session would then have locked the phone on it.
- A Vault tab behind its PIN counts as the control panel, since it shows nothing of the vault. An open one holds every call.
- `settings` also reads `testLock`, which the plan's list left out.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug`: 1334 tests, 0 failures, 1 skipped (`LanInteropTest`, as before). The forbidden scan was clean.
- The server's suite: 504 of 504. One test drives the real `settings` tool against a fake phone.
- **Red proofs:** eight deliberate breaks, one for each part, failed 18 tests. The files were restored and compared.

The phone checks run after the third task, on one build. They are in `android/DEVICE-GAP.md`.
