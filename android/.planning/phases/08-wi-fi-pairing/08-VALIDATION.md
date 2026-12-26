---
phase: 08-wi-fi-pairing
slug: wi-fi-pairing
status: draft
nyquist_compliant: true
wave_0_complete: true
created: 2026-12-11
---

# Phase 8 validation

Tests are written beside the code in each task. There is no TDD gate and no new test framework.

## Test infrastructure

| Property | Value |
|----------|-------|
| Server framework | `node --test` with `tsx`, already used by `vendor/fsb/mcp/test/` |
| Phone framework | JUnit 4.13.2 JVM tests, already used by `android/app/src/test/` |
| Quick server run | `node --import tsx --test vendor/fsb/mcp/test/lan-tls.test.ts vendor/fsb/mcp/test/lan-listener.test.ts vendor/fsb/mcp/test/lan-start.test.ts vendor/fsb/mcp/test/pair-qr.test.ts vendor/fsb/mcp/test/install-phone.test.ts` |
| Quick phone run | `cd android && ./gradlew :app:testDebugUnitTest --tests '*PairingPayloadTest' --tests '*PinnedTlsTest' --tests '*BridgeClientTest'` |
| Full run | `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` and `cd android && ./gradlew :app:testDebugUnitTest` |

Existing infrastructure covers the phase. No Wave 0 install is needed.

## Sampling

- After every task: that task's `<automated>` command.
- After every plan: the full run for the side that plan touched.
- Before verification: both full runs, `npm run build --prefix vendor/fsb/mcp`, `node android/check-forbidden.mjs`, and `node scripts/check-repo-boundary.mjs`.

## Per-task map

| Task | Decisions | Threats | Proof | Command |
|------|-----------|---------|-------|---------|
| 08-01-1 | D-01, D-02, D-03 | T-08-01, T-08-06 | Real TLS handshake with the generated certificate; file mode and second-load fingerprint | `node --import tsx --test vendor/fsb/mcp/test/lan-tls.test.ts` |
| 08-01-2 | D-04, D-06, D-07 | T-08-02 to T-08-05 | wss pair and auth; plain start off loopback rejects; peer filter; cap; delivery in relay and disconnected modes | `node --import tsx --test vendor/fsb/mcp/test/lan-listener.test.ts` |
| 08-01-3 | D-05, D-08, D-09, D-11 | T-08-07, T-08-08 | Listener start, retry, and stderr-only logging; Wi-Fi payload fields; address choice | `node --import tsx --test vendor/fsb/mcp/test/lan-start.test.ts vendor/fsb/mcp/test/pair-qr.test.ts` |
| 08-02-1 | D-12, D-14, D-16 | T-08-09, T-08-11 | Accept and reject table for the Wi-Fi dial; fingerprint round trip | `./gradlew :app:testDebugUnitTest --tests '*PairingPayloadTest'` |
| 08-02-2 | D-13, D-14 | T-08-10, T-08-12, T-08-13 | Java parses the server's certificate; pin match and mismatch; no pin, no socket | `./gradlew :app:testDebugUnitTest --tests '*PinnedTlsTest' --tests '*BridgeClientTest'` |
| 08-02-3 | D-15, D-17 | T-08-14 | Consent wording and the exact failure sentence | `./gradlew :app:testDebugUnitTest` |
| 08-03-1 | D-10 | T-08-16 | Installer QR choice for phone, emulator, `--usb`, and no address | `node --import tsx --test vendor/fsb/mcp/test/install-phone.test.ts` |
| 08-03-2 | D-18 | T-08-17 | Section and flag names present in the document | `grep` checks in the task |
| 08-03-3 | D-18, D-19 | T-08-18 | Both full runs, build, forbidden scan, repo boundary | The task's verify command |

## Manual-only checks

| Behavior | Why manual | Steps |
|----------|------------|-------|
| A real phone pairs over Wi-Fi and is driven with no cable | Needs a phone or emulator and a running app | Start the server with `--phone`, run `pair --phone`, scan, unplug USB, call `get_page_snapshot` |
| The phone reconnects after the server restarts | Same | Stop and start the server and wait for the phone to return |
| A QR with an altered `fp` is refused on the phone | Same | Change one character of `fp` and scan |
| Conscrypt accepts the hand-encoded certificate | Android's TLS stack is not on the JVM test path | Covered by the first check when it runs |

If no device is available these are logged in `android/DEVICE-GAP.md` and the phase continues.

## Sign-off

- [x] Every task has an automated verify command.
- [x] No three consecutive tasks lack automated proof.
- [x] No watch-mode flags.
- [x] Existing test infrastructure is enough.
