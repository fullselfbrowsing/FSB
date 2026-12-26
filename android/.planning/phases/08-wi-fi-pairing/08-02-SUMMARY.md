---
phase: 08-wi-fi-pairing
plan: 02
one_liner: The phone accepts a Wi-Fi pairing code only for a private address with a fingerprint, and opens that socket only to the certificate the fingerprint names.
requirements-completed: []
---

# Phone side of Wi-Fi pairing

The phone now takes a third kind of pairing code, purpose `fsb-device-lan`. Its dial must be exactly `wss://<private IPv4>:<port>` and it must carry a 43-character `fp`. The consent screen names the address. The socket is opened through a client that trusts one certificate: the one whose SHA-256 equals `fp`. The fingerprint is stored with the binding and used for every reconnect.

`AndroidManifest.xml` and `network_security_config.xml` are unchanged. Cleartext is still loopback-only.

## What was built

- `bridge/PairingPayload.kt`: the `LAN` purpose, `lanHost`, and the fingerprint rule. The dial is parsed by hand with ASCII digits only, so no name is resolved and no URL parser decides what the host is.
- `bridge/PendingPair.kt`, `bridge/TokenStore.kt`: an `fp` line. A pending Wi-Fi pair without a valid fingerprint is dropped.
- `bridge/PinnedTls.kt`: `PinnedTls.matches`, `PinnedTrustManager`, and `PinnedTls.client`. Server trust and the hostname check both compare the leaf certificate's SHA-256 with the pin in constant time. Client certificates are refused.
- `bridge/BridgeClient.kt`: `DeviceSocket.open` takes a pin. A Wi-Fi dial with no valid pin opens nothing. The cable and the relay are never pinned, even when a fingerprint is left over from an earlier scan. `onPairFailed` fires once when a pairing attempt ends without `device:paired`. `onReconnectStalled` fires once after five drops in a row.
- `PhoneAccessibilityService.kt`, `shell/ConsentActivity.kt`, `shell/ConsentCopy.kt`, `shell/HandsetState.kt`: the fingerprint reaches `beginPair`; the task line reads "A nearby coding agent over Wi-Fi at <address>."; a failed Wi-Fi pairing and a Wi-Fi binding that keeps failing to reconnect show "Could not reach the computer on this Wi-Fi. Scan a fresh code." with a "Scan a fresh code" button.

## Checks run

- `cd android && ./gradlew :app:testDebugUnitTest`: 104 tests in 20 classes, 0 failures, 1 skipped (the interop test, which runs only from its script). New: `PairingPayloadTest` (7), `PinnedTlsTest` (4), 7 in `BridgeClientTest`, 4 in `ConsentShellTest`.
- `PinnedTlsTest` reads `lan-cert-fixture.pem`, a certificate made by the server's encoder, with Java's `CertificateFactory` and gets the fingerprint the server reports. It also runs a real TLS handshake through OkHttp against a throwaway server: the right pin connects, a wrong pin and no pin are refused.
- `node --import tsx scripts/check-lan-interop.mjs` passes. It runs the Kotlin `BridgeClient` on the JVM against the real Node listener on this computer's private address: a wrong fingerprint is refused, the right one pairs, the client reconnects with the stored secret and fingerprint, and it answers a request sent by a bridge that never bound the hub port.
- `./gradlew :app:lintVitalRelease`, `node android/check-forbidden.mjs`, and `node scripts/check-repo-boundary.mjs` exit 0.
- `grep -rl "PRIVATE KEY" android/app/src` prints nothing.

## Deviations from the plan

1. **The pin rule follows the dial, not `sessionPurpose`.** The plan had `connect` refuse when the session purpose is LAN and the pin is blank. The client now asks whether the address being dialled is a Wi-Fi address. After a failed Wi-Fi pairing the client resumes an older binding, and `sessionPurpose` then names the new purpose while the stored dial is the old one. Keying on the dial pins exactly the Wi-Fi sockets in that case too.
2. **`openPair` and `openAuth` return `WebSocket?`.** They return null when the socket is refused for lack of a pin.
3. **A scheduled reconnect restores `sessionPurpose` from the stored binding.** Without this, a relay binding resumed after a failed Wi-Fi pairing would lose its relay task tools until the service restarts.
4. **`onReconnectStalled` replaces "the backoff has reached its last step" (D-17).** `connect` resets the backoff index on every attempt, so the last step is never reached; every retry waits 2 seconds. That reset predates this phase and was left alone, because changing it would slow reconnection over the cable. The stall signal counts consecutive drops instead.
5. **An interop check was added**: `scripts/check-lan-interop.mjs` and `LanInteropTest`. Not in the plan. It is the closest check to a real phone that runs without one.
6. **The consent screen shows the failure on the bound page as well**, for a phone that already has a binding when a Wi-Fi pairing fails.

## Not done here

- Nothing ran on a phone or an emulator. The TLS stack exercised is the JDK's, not Android's Conscrypt. That gap is recorded in 08-03.
- A failed pairing over the cable or the relay still shows "Pairing request sent." The new sentence is about Wi-Fi and is shown for Wi-Fi only.
