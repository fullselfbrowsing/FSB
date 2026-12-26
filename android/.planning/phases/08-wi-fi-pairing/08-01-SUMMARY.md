---
phase: 08-wi-fi-pairing
plan: 01
one_liner: The phone-mode server opens a TLS listener on port 7227, and pair --phone prints a Wi-Fi code carrying the computer's address and certificate fingerprint.
requirements-completed: []
---

# Server side of Wi-Fi pairing

`fsb-mcp-server --phone` now opens a second listener for a phone on the same Wi-Fi. It serves TLS on `0.0.0.0:7227` with a self-signed certificate. `fsb-mcp-server pair --phone` prints a 60-second code whose payload is `{"v":1,"purpose":"fsb-device-lan","token","exp","dial":"wss://<private IPv4>:7227","fp":"<43 characters>"}`. The hub on 7225 is still loopback-only.

TS-LAN stays open until the phone half (08-02) and the phase verification land.

## What was built

- `src/phone/self-signed.ts`: a P-256 X.509 certificate encoded by hand with `node:crypto` only. Node, OpenSSL 3.6.2, and LibreSSL all parse and verify it. No dependency was added and nothing spawns `openssl`.
- `src/phone/lan-identity.ts`: `~/.fsb/lan-identity.json`, mode 0600 in a 0700 directory, created once through a hard link so two processes converge on one identity. A symlink, an unparsable file, or a key that does not match the certificate is refused and never overwritten.
- `src/lan-listener.ts`: serves TLS when given a key and certificate, and refuses a non-loopback host without them (`LAN_TLS_REQUIRED`). Peers that are not private or loopback are destroyed. At most 8 sockets wait for a first frame.
- `src/bridge.ts`: `sendAndWait` sends to a phone attached to this process whatever the bridge mode. Before this, a phone attached through the listener received nothing when another process owned port 7225.
- `src/phone/lan-address.ts`: `pickLanAddress`, `listLanAddresses`, `resolveLanAddress`, `isPrivateIpv4`.
- `src/phone/lan-start.ts`: `startPhoneLan` and `probeListener`. A second server process waits for the port and takes over when it is released. All logging goes to stderr.
- `src/phone/pair-qr.ts`: `issuePairingToken` takes `purpose` and `fp`. The stored record is still `token`, `exp`, `dial`.
- `src/index.ts`: `--phone` starts the listener unless `--no-lan` is given. `pair --phone` prints the Wi-Fi code, `--usb` prints the loopback code, `--host <ipv4>` overrides the address.

## Checks run

- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 59 of 59 pass. New: `lan-tls.test.ts` (7), `lan-start.test.ts` (5), 8 in `lan-listener.test.ts`, 6 in `pair-qr.test.ts`.
- The two delivery tests fail with the `bridge.ts` change reverted, and pass with it.
- `npm run build --prefix vendor/fsb/mcp` and `node scripts/check-repo-boundary.mjs` exit 0.
- Built CLI, each with `HOME` set to a new temporary directory: `pair --phone --usb` prints the code and "expires in 60 seconds"; `pair --phone --host 8.8.8.8` exits 1 and leaves the directory empty; `pair --phone --host 192.168.1.23` prints the address and writes `bridge-auth.json` and `lan-identity.json` at mode 0600.

## Deviations from the plan

1. **Port 7227, not 7226.** The plan and D-04, D-05, and D-08 named 7226. That is `NATIVE_HOST_SERVICE_PORT` and the default port of `fsb-mcp-server serve`, so any browser FSB install on the computer already holds it. It was found when the built CLI's probe of 7226 was answered by a running FSB HTTP server. Nothing in this repository uses 7227. `08-CONTEXT.md`, the three plans, and the roadmap were updated, and `lan-start.test.ts` now asserts the port differs from the hub, HTTP, and native host ports.
2. **Listener limits beyond D-06.** `ws` frames are capped at 16 MiB (the library default is 100 MiB), a first frame over 4096 bytes is rejected, the peer check also runs on the TCP connection before the TLS handshake, `close()` terminates attached sockets, and an accept error after startup no longer reaches an unhandled `error` event.
3. **Address choice is stricter than D-09.** Interfaces whose names mark a tunnel, VM bridge, or container network (`utun`, `bridge`, `docker`, `wg`, and similar) are skipped, and a default route owned by one of them is ignored. A full-tunnel VPN would otherwise put its own address in the code. Self-assigned 169.254 addresses are tried last.
4. **The code is drawn at half height when it would not fit.** The Wi-Fi payload renders 55 lines by 110 columns at full size. `renderTerminal` takes the window's rows and columns and switches to the half-block rendering (29 by 55) when the full one does not fit. Piped output is unchanged.
5. **The USB headline now reads "FSB device pairing over USB."** so the two codes are told apart.
6. **`startPhoneLan` returns `port()` and `settled` as well as `close()`.** Tests need them.
7. **`--host` is checked in `resolveLanAddress`**, shared with the installer change in 08-03, instead of inline in `runPair`.

## Not done here

- No phone or emulator was used. The listener has been exercised by Node TLS and WebSocket clients only.
- The macOS firewall prompt for an incoming connection to `node` has not been observed. It is documented in 08-03.
