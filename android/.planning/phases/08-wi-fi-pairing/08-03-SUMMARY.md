---
phase: 08-wi-fi-pairing
plan: 03
one_liner: install --phone ends on a Wi-Fi code for a connected phone, the docs cover Wi-Fi pairing, and the full automated set passes with the device gap recorded.
requirements-completed: [TS-LAN]
---

# Installer default, docs, and close-out

## What was built

- `src/phone/install-phone.ts`: after `adb install` and `adb reverse`, a physical phone gets a Wi-Fi code (`fsb-device-lan`, `wss://<address>:7227`, `fp`). An emulator, `--usb`, a computer with no private address, and an unreadable identity file get the cable code, each with a line that says so. A `--host` that is not a private IPv4 address exits 2 before adb is called. The installer warns when nothing is listening on 7227.
- `docs/android-distribution.md`: a "Pair over Wi-Fi" section with the steps, how the phone knows it reached the right computer, the flags, and what to check when it does not connect.
- `android/DEVICE-GAP.md`: a dated paragraph. `adb devices` listed nothing, so nothing ran on a phone.
- `.planning/v1.0-MILESTONE-AUDIT.md`: the TS-LAN row now says what exists and that on-device acceptance remains.

## Checks run

- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 71 of 71 pass.
- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintVitalRelease`: exit 0. 104 tests, 0 failures, 1 skipped (the interop test outside its script).
- `node --import tsx scripts/check-lan-interop.mjs`: passes.
- `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs`: exit 0.
- No commit in this phase carries a Co-Authored-By trailer. Nothing was pushed.

## Deviations from the plan

1. **`LAN_PORT` moved to `phone/lan-address.ts`** and is re-exported from `lan-start.ts`, so the installer does not load the listener to learn the port.
2. **The installer probes the listener** and prints the same warning as `pair --phone`. Not in the plan.
3. **A fallback for an unreadable identity file** was added beside the planned no-address fallback.
4. **The docs carry a warning the plan did not foresee.** The phone server and a browser FSB install share `~/.fsb/bridge-auth.json`. An installed browser FSB server (0.95.0) was checked against a file the phone server had written, in a temporary directory, and read it as invalid. The first draft of the docs said Wi-Fi pairing works beside a running browser install. That sentence was replaced with the hazard and a separate `HOME` as the interim arrangement. The hazard dates from Phase 2 and is recorded in the milestone audit.
5. **A debug APK was assembled** to confirm the app packages. It was not installed.

## Not done

- No phone or emulator. See `android/DEVICE-GAP.md` for what that leaves uncovered.
- The stdio server was not started. On this computer it would have connected to the browser FSB hub that is running on port 7225. The call from `runStdioServer` to `startPhoneLan` is six lines and was checked by reading and by the type check; `startPhoneLan` itself is tested.
- The signed release candidate in `.context/release/` predates this phase. It was not rebuilt or re-signed.
