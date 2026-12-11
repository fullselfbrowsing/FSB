# Device gap

adb is not on PATH. The platform-tools binary at `~/Library/Android/sdk/platform-tools/adb` started and listed no emulator or device in state device.

The cross-app sequence is launcher, then a messaging app, then calendar.
status: not-run
The demo was not run.

Package presence was not checked. `pm list packages` is not a completed task. No emulator was started.

google-services.json is absent. FCM is not configured. A missing Firebase app is a visible notification, not a wake. The cross-app task was not run.

On 2026-12-11, SDK platform-tools ADB again listed zero devices. Pairing, biometric fills, live triggers, replay, and the signed APK installation were exercised with automated tests and harnesses where possible. No Pixel, Samsung, or logged-in third-party app was available for on-device acceptance. No Fly deployment was performed.

On 2026-12-11, after the Wi-Fi pairing work, SDK platform-tools ADB listed zero devices again. Wi-Fi pairing, the pinned reconnect after a server restart, and refusal of an altered fingerprint were not run on a phone. No emulator was started and the app was not installed or launched. The automated cover is `lan-tls.test.ts`, `lan-listener.test.ts`, `lan-start.test.ts`, `pair-qr.test.ts`, and `install-phone.test.ts` in `vendor/fsb/mcp/test`, the Android `PairingPayloadTest`, `PinnedTlsTest`, `BridgeClientTest`, and `ConsentShellTest`, and `scripts/check-lan-interop.mjs`, which ran the phone's Kotlin bridge client on the desktop JVM against the real listener on this computer's private address: a wrong fingerprint was refused, the right one paired, the client reconnected with its stored secret and fingerprint, and it answered a request from the server.

Not covered without a phone: Android's own TLS stack reading the server's certificate, the camera reading the denser Wi-Fi code from a terminal, the consent and failure wording on a screen, the computer's firewall prompt, and an access point between two real devices. The signed release candidate in `.context/release/` was built before this work and does not contain it. A debug APK was assembled from the current source and not installed.

On 2026-12-11, for session playback (Phase 9), `adb devices` listed zero devices. No emulator was started and the app was not installed or launched. These checks from `.planning/phases/09-session-playback/09-VALIDATION.md` were not run on a phone:

- No permission prompt appears while a session is recorded.
- The overlay animation in playback renders at 30 fps or better: after Watch, `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` shows a 90th-percentile frame time under 33 ms.
- Stills carry no frozen bead under the animated one.
- A password screen is recorded as a slate.
- An agent `capture_screenshot` right after an action succeeds.
- Bytes per session against the 2 to 3 MB estimate for a 30-action session.

The 30 fps condition is unmeasured. The player advances on the display's frame clock with `withFrameNanos`, and only the stage and the scrubber's track redraw each frame. That is the design for the display rate, not a measurement of it. The automated cover is `ScreenshotGateTest`, `SessionRecordingTest`, `RecordingStoreTest`, `RecordingTimelineTest`, `StoryboardTest`, `RecordingPlayerTest`, `IndicatorTest` and `SessionJournalTest` in `android/app/src/test`, `phone-surface.test.ts` in `vendor/fsb/mcp/test`, and the forbidden scan, which fails on any screen-recording reference.

On 2026-12-11, for quick task 261211-huo (three review fixes), `adb devices` listed zero devices. These were not run on a phone: deny the camera permission twice on the scan screen, tap "Open camera permission settings", open Permissions, allow the camera, return, and confirm the accessibility service is still on and pairing continues; and confirm the overlay pill fades in without a scale or bounce. The automated cover is `ConsentShellTest`, `SessionRecordingTest` and `IndicatorTest` in `android/app/src/test`.
