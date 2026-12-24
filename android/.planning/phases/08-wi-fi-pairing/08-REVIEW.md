---
phase: 08-wi-fi-pairing
status: clean
---

# Phase 8 review

Reviewed after execution: every source file the phase changed under `vendor/fsb/mcp/src` and `android/app/src/main`, the new script, and the docs. Fixes are in commit `fix(08): apply code review findings for Wi-Fi pairing`. The full automated set and the interop check were rerun after the fixes and pass.

## Fixed

| Finding | Where | Fix |
|---|---|---|
| A cable code could be redeemed over the Wi-Fi listener. A person who chose the cable on a network they do not trust had the code exposed to that network anyway if it was seen on a screen. | `lan-listener.ts`, `phone/pair-qr.ts` | The TLS listener accepts only tokens issued for a `wss://` dial. A refused attempt does not spend the token. |
| `LanListener.close()` waited for connections that had not finished a TLS handshake. With the default handshake timeout that was up to two minutes, during which a waiting server could not take over the port. Found by a new test, which failed until the fix. | `lan-listener.ts` | Raw connections are tracked and destroyed on close. |
| No bound on connections that never authenticate, and long default timeouts. | `lan-listener.ts` | 10-second handshake and header timeouts, at most 64 connections. |
| The first frame was decoded to a string before its size was checked. | `lan-listener.ts` | The byte length is checked first. |
| Virtual adapters on Windows (`vEthernet`, VMware, VirtualBox, ZeroTier, WireGuard) were not skipped when choosing the address. | `phone/lan-address.ts` | Names added, with a test. |
| A stored Wi-Fi binding with no fingerprint left the phone on "Reconnecting" with nothing to retry. | `PhoneAccessibilityService.kt` | It shows the scan-a-fresh-code message. |
| A test bound `0.0.0.0`, which can raise a firewall prompt on the machine running the tests. | `test/lan-listener.test.ts` | The test checks the refusal without binding. |

Found earlier in execution and recorded in the plan summaries: the planned port 7226 was the server's own HTTP port (moved to 7227), and a relay binding resumed after a failed Wi-Fi pairing kept the wrong session purpose.

## Left as is, with the reason

- **A hostile code.** A Wi-Fi code names any private address, so a code from someone else's screen pairs the phone with their computer if the person approves it. The consent screen names the address and the docs say to scan only a code from your own terminal. The relay and cable codes do not have this property because their dials are fixed.
- **Denial of service from the same network.** A device on the Wi-Fi can hold up to 64 connections for 10 seconds each. It cannot pair or read anything. Accepted for a listener on a home or office network.
- **The certificate is X.509 version 1 with no extensions.** The phone pins the exact bytes and validates nothing else. Node, OpenSSL, LibreSSL, and the JDK read it. Android's own TLS stack has not, because no device was available.
- **Reconnect backoff.** `BridgeClient.connect` resets the backoff index on every attempt, so every retry waits 2 seconds and the longer steps are never used. This predates the phase and affects all three transports. Left alone because changing it would slow reconnection over the cable. Worth a decision.

## Outside this phase, and it matters for trying the feature

The vendored server keeps pairing tokens and phone bindings in `~/.fsb/bridge-auth.json`, which a browser FSB install on the same account also owns. An installed browser FSB server (0.95.0) reads that file as invalid once the phone server has written to it. This has been true since Phase 2 and applies to the cable path too. It is recorded in the milestone audit, and `docs/android-distribution.md` gives a separate `HOME` as the interim arrangement. The durable fix is a separate file for phone state.
