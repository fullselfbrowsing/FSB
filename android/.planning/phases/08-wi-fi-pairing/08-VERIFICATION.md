---
phase: 08-wi-fi-pairing
status: passed
score: 6/6 roadmap checks
---

# Phase 8 verification

Goal: a phone and a computer on the same Wi-Fi pair and work with no cable, through a separate authenticated listener, with the hub still loopback-only (TS-LAN).

| Roadmap check | Evidence |
|---|---|
| 1. `--phone` starts the separate TLS listener on port 7227 unless `--no-lan` is passed, and a non-loopback hub bind still throws. | `index.ts` calls `startPhoneLan` when `flags.phone === true && flags['no-lan'] !== true`. `lan-start.test.ts` covers the TLS listener, the certificate it presents, release of the port, waiting for a held port, takeover, and stderr-only logging. `lan-listener.test.ts` asserts `new WebSocketBridge({ host: '0.0.0.0' })` throws `BRIDGE_NON_LOOPBACK_BIND`. `bridge.ts` constructor is unchanged. The stdio server itself was not started; see below. |
| 2. The listener refuses a non-loopback host without TLS and drops a peer that is not private or loopback before the upgrade. | `lan-listener.test.ts`: `LAN_TLS_REQUIRED` for `0.0.0.0` and for a private address; a refused peer is destroyed and no frame is read; the private and loopback address table. |
| 3. `pair --phone` prints a 60-second code with purpose `fsb-device-lan`, a `wss://` dial on a private IPv4 address, and the certificate fingerprint. `--usb` prints the loopback code. | `pair-qr.test.ts` runs the CLI: `--host 192.168.1.23` stores a token with dial `wss://192.168.1.23:7227` and creates the identity file at mode 0600; `--usb` stores `ws://127.0.0.1:7225`; a public `--host` exits 1 and writes nothing. The built CLI gave the same results under a temporary `HOME`. |
| 4. The phone accepts that code only for a private IPv4 `wss://` dial with a well-formed fingerprint, completes TLS only when the certificate matches, and never opens a Wi-Fi dial without one. | `PairingPayloadTest`: 6 accepted dials, 39 refused ones, the fingerprint rule, and the other two purposes. `PinnedTlsTest`: Java reads the server encoder's certificate and computes the server's fingerprint; a real TLS handshake through OkHttp connects with the right pin and is refused with a wrong pin and with none. `BridgeClientTest`: the pin reaches the pairing socket, the auth socket, and a scheduled reconnect; a Wi-Fi dial with no pin opens nothing; the cable and relay are never pinned. |
| 5. A phone attached through the listener receives calls when another process owns port 7225, and reconnects with `device:auth` over the same pinned TLS after the server restarts. | `lan-listener.test.ts`: delivery from a bridge that never connected and from a bridge in relay mode, both failing with the `bridge.ts` change reverted; reconnect to a second server started from the files under `~/.fsb`, same certificate, same device id, and an answered request. `scripts/check-lan-interop.mjs`: the Kotlin client pairs with the real listener, reconnects with its stored secret and fingerprint, and answers a request from a bridge that never bound the hub port. |
| 6. With no phone or emulator, the gap is logged and the automated checks still pass. | `adb devices` listed nothing. `android/DEVICE-GAP.md` has a paragraph dated 2026-12-11 naming what ran instead and what no automated check covers. |

## Decisions

D-01 to D-19 hold, with these recorded changes: the port is 7227 where D-04, D-05, and D-08 said 7226; D-09's address choice also skips tunnel and virtual interfaces; D-17's signal is five drops in a row, because the backoff never reaches its last step. No dependency was added (`package.json`, `package-lock.json`, and `build.gradle.kts` are unchanged). No code spawns `openssl`. `AndroidManifest.xml` and `res/` are unchanged. No discovery, broadcast, or NsdManager code was added.

## Final runs

- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 71 of 71.
- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintVitalRelease`: exit 0; 104 tests, 0 failures, 1 skipped.
- `node --import tsx scripts/check-lan-interop.mjs`: passed.
- `node android/check-forbidden.mjs`, `node scripts/check-repo-boundary.mjs`: exit 0.
- Code review: `08-REVIEW.md`, status clean after fixes.

## Not verified

- Nothing ran on a phone. Android's TLS stack, the camera scan of the Wi-Fi code, the on-screen wording, the firewall prompt, and a real access point are uncovered.
- The stdio server was not started, because on this computer it would have connected to a running browser FSB hub. The wiring from `--phone` to `startPhoneLan` was checked by reading and by the type check.
- The relay tests under `deploy/fsb-server` were not run. Their dependencies are not installed in this worktree and no file they import was changed.

## Carried forward

- The signed release candidate predates this phase and needs a rebuild before a phone can use Wi-Fi pairing from a release build.
- Phone state and browser FSB state share `~/.fsb/bridge-auth.json`. See `08-REVIEW.md` and the milestone audit.
