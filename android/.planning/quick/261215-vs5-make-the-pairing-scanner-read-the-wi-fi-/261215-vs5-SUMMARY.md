---
quick_id: 261215-vs5
status: complete
date: 2026-12-15
commits:
  - f36aafd
  - 1ddcea3
---

# Quick Task 261215-vs5: Make the pairing scanner read the Wi-Fi pairing QR

The FSB app's scanner now reads 1080p camera frames instead of 640 x 480, looks for QR codes only, and says so on screen when ML Kit keeps failing. `pair_phone` draws its image at 10 pixels a module instead of 4. The planning and edits were done inline, with no spawned agents, in a scratch worktree that reached this branch as a fast-forward. The on-device check is still open.

## How it was found

- On 2026-12-15 the owner asked a chat to pair their phone. `pair_phone` showed a Wi-Fi code inline, and the owner pointed the app's scanner at the Mac screen. The phone is a Galaxy S24 Ultra on Android 17.
- The owner reported that the camera preview was live and the orange line swept, but no text ever appeared under the camera square.
- A code that decodes but is expired or invalid shows "This pairing code is invalid or expired." So ML Kit never decoded this one.

## Cause

- **A dense code drawn small.**
  - The Wi-Fi payload is 192 bytes of JSON, with a 43-character token and a 43-character certificate fingerprint.
  - In byte mode at error correction M that is a version 10 QR, 57 modules wide.
  - Drawn at qrcode's default of 4 pixels a module, the image is 260 pixels, about 5 cm on the Mac screen.
- **Low-resolution frames.**
  - `ImageAnalysis` had no resolution setting, so CameraX analyzed 640 x 480.
  - ML Kit needs about 4 pixels a module, which means holding the phone about 8 cm from the screen. That is closer than the S24 Ultra's main camera focuses.
- **No failure listener.** An ML Kit error on every frame would also have looked like this.

Ruled out:
- the ML Kit native library, which is in the debug APK for arm64;
- payload parsing, since `PairingPayloadTest` parses this exact shape;
- the camera itself, since the preview was live.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| f36aafd | `ImageAnalysis` asks for 1920 x 1080 frames: a `ResolutionSelector` with 16:9 and `FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER`, already in CameraX 1.7.0. The ML Kit client reads `FORMAT_QR_CODE` only. A failure listener logs under `FsbPairScan`, with the exception class only, on the first failure and the 30th. After 30 failures in a row the screen shows "The scanner could not read the camera. Close this screen and try again." A successful frame resets the count and clears that message. | `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt` |
| 1ddcea3 | The exported `PAIRING_IMAGE_OPTIONS` (`scale: 10`, `margin: 4`) draws the image. A Wi-Fi code grows from 260 to 650 pixels. The call passes a copy, because qrcode writes a `color` field into the options it is given. The tests compare against the same options and check the image is at least 500 pixels wide. | `vendor/fsb/mcp/src/phone/pair-tool.ts`, `vendor/fsb/mcp/test/pair-phone.test.ts` |

Unchanged:
- the payload and its 60-second lifetime;
- the text code;
- the terminal rendering of `pair --phone`.

## Verification

- **Android** (`./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintRelease`):
  - 203 tests, 0 failures, 1 skipped;
  - the forbidden-text scan is clean;
  - release lint raises no new issue. The one warning in this file, `UseKtx` on `Uri.parse`, was already there.
- **Vendored server**:
  - `npm run build` passes, including the native-host boundary check.
  - `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`: 437 of 437 pass.
- **Repo boundary** (`scripts/check-repo-boundary.mjs`): passes.

## Still open: the device check

This needs the owner and the phone.
1. Turn Wireless debugging on, then `adb install -r` the new debug APK. Installing over the old build keeps the app's data.
2. Refresh the global server: `npm pack` in `vendor/fsb/mcp`, then `npm install -g` of the tarball. The Chrome helper needs its uninstall and reinstall, because the version stays 1.0.0.
3. Open the app's scanner first, then ask a new chat for `pair_phone`, so the 60 seconds are not spent opening the app.
4. The code should read within a couple of seconds from 15 to 20 cm away. `adb logcat -s FsbPairScan` shows any ML Kit failure.

If it still does not read, the next step is ML Kit auto-zoom (`ZoomSuggestionOptions` driving `cameraControl.setZoomRatio`). It is held back because it needs the scanner built after the camera binds.
