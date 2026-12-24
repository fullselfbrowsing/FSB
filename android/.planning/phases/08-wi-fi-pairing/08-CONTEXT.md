# Phase 8: Wi-Fi pairing - Context

**Gathered:** 2026-12-11
**Status:** Ready for planning
**Source:** PRD Express Path (owner-approved implementation plan, 2026-12-11)

<domain>
## Phase Boundary

A phone and a computer on the same Wi-Fi pair by QR and work with no cable. This closes TS-LAN. The phase starts the existing separate listener in production with TLS, prints a Wi-Fi QR, and teaches the phone to dial a private address and trust only the certificate fingerprint in that QR.

This phase does not add relay fallback, automatic discovery of the computer, or a cable-free first install. It does not change the hub's loopback bind.

</domain>

<decisions>
## Implementation Decisions

### Transport
- **D-01:** The Wi-Fi connection is TLS (`wss://`). The server certificate is self-signed. The QR carries the certificate's SHA-256 fingerprint as `fp`, base64url, 43 characters. The phone trusts a server only when the leaf certificate's SHA-256 equals `fp`.
- **D-02:** The certificate is made by a small encoder in the vendored server. Node's `crypto` makes the P-256 key and the ECDSA SHA-256 signature. No new npm dependency and no `openssl` call.
- **D-03:** Key, certificate, and fingerprint live in `~/.fsb/lan-identity.json`, mode 0600, directory 0700. The file is created once with an exclusive create so two processes converge on one identity. It is not stored in `bridge-auth.json`.
- **D-04:** The hub stays loopback-only. `new WebSocketBridge({ host: '0.0.0.0' })` still throws `BRIDGE_NON_LOOPBACK_BIND`. The Wi-Fi listener is the separate `LanListener` on port 7227. The port was 7226 when this phase was planned; execution found that 7226 is `NATIVE_HOST_SERVICE_PORT` and the default `serve` port of the same server, held by any browser FSB install on the computer, so the listener moved to 7227 on 2026-12-11.

### Listener
- **D-05:** In `--phone` stdio mode the listener starts automatically on `0.0.0.0:7227` with TLS. `--no-lan` turns it off. On `EADDRINUSE` it retries every 5 seconds so a second process takes over when the first exits. It logs to stderr only, because stdout is the MCP channel.
- **D-06:** The listener refuses to start on a non-loopback host without TLS. It drops a peer whose address is not private or loopback before the upgrade. It caps sockets waiting for their first frame at 8. The existing first-frame handling, `consumePairingToken`, and `compareSecret` paths are reused unchanged.
- **D-07:** `sendAndWait` in `bridge.ts` sends to a locally attached phone socket and records it in `pendingTargets` whatever the bridge mode. A phone attached through the listener must receive calls when another process owns port 7225.

### Pairing commands
- **D-08:** `pair --phone` prints a 60-second Wi-Fi QR by default: `{"v":1,"purpose":"fsb-device-lan","token","exp","dial":"wss://<private IPv4>:7227","fp"}`. It prints the chosen address and warns when nothing answers on `127.0.0.1:7227`. `--usb` prints the existing loopback QR. `--host <ip>` overrides the address.
- **D-09:** The computer's address is the default-route address when it is private (10/8, 172.16/12, 192.168/16, 169.254/16), otherwise the first private IPv4 from `os.networkInterfaces()`.
- **D-10:** `install --phone` prints the Wi-Fi QR for a physical device when a private address exists. It keeps the loopback QR for `emulator-*` serials and for `--usb`. `adb reverse tcp:7225 tcp:7225` still runs.
- **D-11:** `issuePairingToken` takes optional `purpose` and `fp` and puts them in the QR payload. The stored token record keeps exactly `token`, `exp`, and `dial`.

### Phone
- **D-12:** `PairingPayload` accepts a new purpose `fsb-device-lan`. Its dial must be exactly `wss://<private IPv4>:<port>`, hand-parsed, with no hostname and no path. `fp` must match `[A-Za-z0-9_-]{43}`. A Wi-Fi dial is rejected under the other two purposes.
- **D-13:** A new `PinnedTls` supplies an `X509TrustManager` and a hostname verifier that both accept only a leaf certificate whose SHA-256 equals the pin. `DeviceSocket.open` gains a `pin` argument and `OkHttpDeviceSocket` builds a pinned client when it is set.
- **D-14:** A `fsb-device-lan` connection with no pin is never opened. The fingerprint is stored by `TokenStore` and `PendingPair` and restored on reconnect, so `device:auth` runs over the same pinned TLS.
- **D-15:** The consent screen names the computer's address for a Wi-Fi pairing. A pairing socket that closes before `device:paired` fires `onPairFailed`, and the phone shows "Could not reach the computer on this Wi-Fi. Scan a fresh code." The same message covers a Wi-Fi binding that keeps failing to reconnect.
- **D-16:** No change to `AndroidManifest.xml` or `network_security_config.xml`. The cleartext rule stays loopback-only.

### Address changes
- **D-17:** When the computer's address changes, the phone asks for a fresh QR. There is no automatic discovery in this phase.

### Records
- **D-18:** `docs/android-distribution.md` gains Wi-Fi pairing steps, the firewall prompt, `--usb`, and `--no-lan`. TS-LAN is marked done in `.planning/REQUIREMENTS.md` and the audit table only after verification passes.
- **D-19:** If no phone or emulator is available for the end-to-end check, the gap is logged in `android/DEVICE-GAP.md` and the phase continues.

### Claude's Discretion
- Internal shape of the certificate encoder, as long as Node's `crypto.X509Certificate` parses the result and it verifies against its own key.
- Exact wording of terminal output and phone copy beyond the quoted message, in sentence case with no emoji.
- How the phone decides a Wi-Fi binding "keeps failing" before it shows the rescan message.
- Test file layout, as long as the tests named under Specific Ideas exist.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope
- `.planning/ROADMAP.md` — Phase 8 goal and six success criteria
- `.planning/REQUIREMENTS.md` — TS-LAN
- `.planning/v1.0-MILESTONE-AUDIT.md` — the open TS-LAN gap this phase closes
- `.planning/PROJECT.md` — hub lock, repo boundary, no Co-Authored-By trailer

### Server code this phase edits
- `vendor/fsb/mcp/src/lan-listener.ts` — the existing listener and its first-frame handling
- `vendor/fsb/mcp/src/phone/pair-qr.ts` — `issuePairingToken`, `consumePairingToken`, `renderTerminal`
- `vendor/fsb/mcp/src/phone/install-phone.ts` — `installPhone`
- `vendor/fsb/mcp/src/index.ts` — `runStdioServer`, `runPair`, help text
- `vendor/fsb/mcp/src/bridge.ts` — `sendAndWait`, `attachAuthenticatedDevice`, `_registerDeviceClient`
- `vendor/fsb/mcp/src/bridge-auth.ts` — file-mode and atomic-write pattern for `~/.fsb`
- `vendor/fsb/mcp/test/lan-listener.test.ts`, `pair-qr.test.ts`, `install-phone.test.ts`, `bridge-test-home.ts` — test patterns and the redirected home directory

### Phone code this phase edits
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`, `ConsentCopy.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt`

</canonical_refs>

<specifics>
## Specific Ideas

New server files in `vendor/fsb/mcp/src/phone/`: `self-signed.ts` (`createSelfSignedCert()`), `lan-identity.ts` (`loadOrCreateLanIdentity()`), `lan-address.ts` (`pickLanAddress()`, `isPrivateIpv4()`), `lan-start.ts` (`startPhoneLan(bridge)`).

Certificate: P-256 key from `generateKeyPairSync`, minimal X.509 with a serial, `ecdsa-with-SHA256`, `CN=fsb-lan`, 10-year validity, public key from `publicKey.export({ type: 'spki', format: 'der' })`, signature from `crypto.sign('sha256', tbs, key)`.

Server tests, `node --test`:
- New `lan-tls.test.ts`: the certificate parses with `crypto.X509Certificate`, verifies against its own key, and gives a stable 43-character fingerprint. The identity file is 0600 and a second load returns the same fingerprint.
- `lan-listener.test.ts`: pair and auth over `wss://` with the fingerprint checked by the client. Start on `0.0.0.0` without TLS throws. A bridge in relay mode still delivers a call to a phone attached through the listener.
- `pair-qr.test.ts` and `install-phone.test.ts`: Wi-Fi payload fields. `--usb` and emulator serials keep the loopback QR.

Phone tests, JUnit 4 in `android/app/src/test/`:
- New `PairingPayloadTest`: accepts private `wss://` dials with a fingerprint. Rejects public IPs, hostnames, `ws://`, paths, a missing or malformed `fp`, and a Wi-Fi dial under the other two purposes.
- New `PinnedTlsTest`: a certificate fixture produced by the server encoder, certificate only with no private key, parses with `CertificateFactory`, matches its expected fingerprint, and fails against a different one.
- `BridgeClientTest`: the pin reaches the socket on pair and on reconnect. A Wi-Fi dial without a pin never opens. `onPairFailed` fires.

Verification commands:
- `npm run build --prefix vendor/fsb/mcp`
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`
- `cd android && ./gradlew :app:testDebugUnitTest`
- `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs`

Known limits to document: guest and corporate Wi-Fi often block device-to-device traffic. A full-tunnel VPN on the computer can hide the Wi-Fi address, and `--host` fixes it. Deleting `~/.fsb/lan-identity.json` forces every phone to pair again.

</specifics>

<deferred>
## Deferred Ideas

- Falling back to the relay when Wi-Fi fails. The phone stores one pairing, and holding two is separate work.
- Finding the computer automatically after its address changes.
- A cable-free first install. The APK still arrives by ADB or a manual sideload.
- Android's local-network permission, which applies only once `targetSdk` moves past 36.

</deferred>

---

*Phase: 08-wi-fi-pairing*
*Context gathered: 2026-12-11 via PRD Express Path*
