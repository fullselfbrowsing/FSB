---
phase: 04-remote-phone
plan: 06
subsystem: ui
tags: [android, pairing, fcm, consent]

requires:
  - phase: 04-05
    provides: Remote long-action tools and the relay dial contract
provides:
  - Relay QR purpose and allowlisted dials
  - Consent label from the QR display name
  - Wake policy that does not fake a Firebase wake
  - GET /phone list and revoke
affects: []

tech-stack:
  added: []
  patterns: [purpose and dial checked together, visible notification when Firebase is missing]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/WakePolicy.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/indicator/WakePolicyTest.kt
    - deploy/fsb-server/src/phone-page.ts
    - deploy/fsb-server/test/phone-page.test.ts
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt
    - android/DEVICE-GAP.md

key-decisions:
  - "A relay bind shows the QR display name. Nearby stays Nearby terminal."
  - "openPair and openAuth use the stored dial, not a hardcoded loopback, when the bind is a relay bind."
  - "Missing google-services.json is a gap line. FCM was not claimed to wake the phone."

patterns-established:
  - "Purpose and dial are checked together. Cleartext is rejected except loopback device dials."
  - "GET /phone is the connected-agents page. GET /dashboard is not."

requirements-completed: [RD-FGS, RD-FCM, RD-DASHBOARD]

duration: 12min
completed: 2026-12-02
---

# Phase 4 Plan 06: Phone Consent and Connected Agents Summary

**A relay QR names the remote agent, a missing Firebase setup is a visible notification, and /phone can revoke the socket**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-02T15:59:10Z
- **Completed:** 2026-12-02T16:11:00Z
- **Tasks:** 3
- **Files modified:** 16

## Accomplishments

- `fsb-device-relay` accepts the two wss hosts and loopback `/device` dials. Cleartext to the Fly host is rejected. A nearby purpose cannot use the relay dial.
- Consent shows the QR display name for a relay bind and stays `Nearby terminal` for nearby. Product accent stays `#ff6b35`. Overlay accent stays `#ff8c00`. `dynamicColor` stays false.
- A relay-purpose session accepts `mcp:start-task`, `stop_task`, and `get_task_status`, returns `needs_provider`, and does not gesture. Nearby still returns `TOOL_ABSENT`.
- `GET /phone` lists a binding and revoke closes the socket. The QR does not contain the MCP access token or the 60-day secret. `/dashboard` is not that page.
- `google-services.json` is absent. That gap is logged. The cross-app task was not run.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing phone, wake, and page tests** - included in `3320e09` and `4adc514` (test)
2. **Task 2: Relay pairing, consent name, and wake policy** - `3320e09` (feat)
3. **Task 3: Connected-agents page and gap log** - `4adc514` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt` - Relay purpose and allowlisted dials
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt` - Stored dial, relay long-action status
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt` - Label by purpose
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/WakePolicy.kt` - Priority decision with no payload
- `deploy/fsb-server/src/phone-page.ts` - Connected-agents page on product tokens
- `android/DEVICE-GAP.md` - Missing Firebase and not-run cross-app task

## Decisions Made

- The foreground type stays `connectedDevice`. `dataSync`, `android:process`, and `isAccessibilityTool` were not added.
- The Fly host was not added to `network_security_config.xml`.
- `adb` remains absent. The existing not-run reason was kept.

## Deviations from Plan

None - plan executed as specified, with tests committed alongside the code they verify because the JVM suite was the gate.

## Issues Encountered

None. `fly` is on PATH and was not called. `adb` is absent. `google-services.json` is absent.

## User Setup Required

None for the harness. A live phone still needs `adb` and a signed install. FCM still needs `google-services.json`, which is not in the repo.

## Next Phase Readiness

Phase 4 plans 01 through 06 are complete. No deploy ran. Ready for verification. Do not fly deploy.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/indicator/WakePolicy.kt
- FOUND: deploy/fsb-server/src/phone-page.ts
- FOUND: 3320e09
- FOUND: 4adc514

## Verification

- `cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew :app:testDebugUnitTest --offline --tests com.fullselfbrowsing.phone.indicator.WakePolicyTest --tests com.fullselfbrowsing.phone.bridge.BridgeClientTest --tests com.fullselfbrowsing.phone.shell.ConsentShellTest` — BUILD SUCCESSFUL
- `node --import tsx --test deploy/fsb-server/test/phone-page.test.ts deploy/fsb-server/test/mount.test.ts deploy/fsb-server/test/oauth.test.ts deploy/fsb-server/test/wires.test.ts deploy/fsb-server/test/disconnect.test.ts deploy/fsb-server/test/idempotency.test.ts deploy/fsb-server/test/long-action.test.ts` — 24 pass
- `node android/check-forbidden.mjs` — clean
- `node scripts/check-repo-boundary.mjs` — exit 0

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
