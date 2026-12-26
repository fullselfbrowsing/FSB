---
quick_id: 261216-fhw
status: complete
date: 2026-12-16
subsystem: android-shell
tags: [manifest, orientation, portrait]
key-files:
  created:
    - android/app/src/test/java/com/fullselfbrowsing/phone/ScreenOrientationTest.kt
  modified:
    - android/app/src/main/AndroidManifest.xml
    - README.md
    - android/DEVICE-GAP.md
---

# Quick task 261216-fhw: lock the FSB app to portrait

The app's four opaque screens are now fixed to `portrait` in the manifest. The approval sheet is left free so it never rotates the app the agent drives. A JUnit test pins both, and the device checks are logged.

## What changed

- **Manifest (D-01, D-02, D-04).** `android:screenOrientation="portrait"` is now on `shell.ConsentActivity` (pairing page and control panel), `shell.VaultActivity`, `shell.PairScanActivity` and `shell.ReplyGrantActivity`. `shell.ConfirmationActivity` has no `screenOrientation`. A one-line XML comment above it gives the reason. No `configChanges` was added and no Kotlin was touched. The packaged debug APK's manifest (from `aapt2 dump xmltree`) shows `screenOrientation=1` (portrait) on those four and none on ConfirmationActivity.
- **Test (D-05).** `ScreenOrientationTest` sits beside `PackageVisibilityTest` and `BackupRulesTest`. It reads the manifest through `fsb.repo.root` and parses it with a namespace-aware DOM parser (DOCTYPE refused), so XML comments are ignored. It has four tests:
  - `everyScreenButTheApprovalSheetIsPortrait`: the four named screens are present, and every `<activity>` except ConfirmationActivity declares exactly `portrait`.
  - `theApprovalSheetKeepsTheOrientationOfTheAppBehindIt`: ConfirmationActivity declares no `screenOrientation` and keeps its translucent theme, which is the reason it is exempt.
  - `aScreenAddedLaterWithoutPortraitFails`: the same check run on a copy of the manifest with two extra activities, one without the attribute and one with `sensorPortrait`. It reports both.
  - `nothingInTheCodeTurnsTheScreenOrHandlesARotationItself`: no activity declares `configChanges`, and no main Kotlin source sets `requestedOrientation` (D-04).
- **Docs (D-06).**
  - README, under "Put FSB on your phone": one line saying the app's own screens are portrait only and that the approval sheet leaves the app behind it alone.
  - `android/DEVICE-GAP.md`: a dated 261216-fhw section. It covers what changed, what was not checked (any phone, large screens, split screen and pop-up view, the camera preview held in portrait), and two checks to make by hand:
    - rotating each of the app's own screens keeps it portrait;
    - the approval sheet over a landscape app does not rotate that app.
  - The same section notes that check 5 under 261216-302 (rotation mid-splash) now applies to a fold only.

## Commits

| Commit | Message |
|--------|---------|
| 05ef86f | feat(quick-261216-fhw): keep the pairing page, control panel, vault, QR scan and reply-grant screens in portrait, and leave the approval sheet free so it never rotates the app the agent drives |
| f456903 | test(quick-261216-fhw): check that every screen but the approval sheet is portrait, that the sheet declares no orientation, and that a new screen without portrait fails |
| 4371f8c | docs(quick-261216-fhw): say the app's own screens are portrait only, and log the rotation checks still to make on a phone |

None has a trailer. Files were added by path.

## Tests

- `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks`: the forbidden scan was clean (12 needles). There were 727 tests in 77 classes, with 0 failures, 0 errors and 1 skipped (`LanInteropTest`, which was skipped before this task too). The total was 723 before this task, plus 4 new tests. The debug APK built.
- **Red proof, attribute removed.** `android:screenOrientation="portrait"` was removed from VaultActivity only, and the test was run with `--rerun`. Result: `4 tests completed, 2 failed`.
  - `everyScreenButTheApprovalSheetIsPortrait` failed: `expected:<[]> but was:<[VaultActivity]>`.
  - `aScreenAddedLaterWithoutPortraitFails` failed: `expected:<[NewActivity, FlipActivity]> but was:<[VaultActivity, NewActivity, FlipActivity]>`.
  - The file was restored from a copy. Its SHA-256 matched before and after (`806e38d5...b9092c952`), and `git diff --quiet` against HEAD passed.
- **Red proof, exception broken.** `portrait` was added to ConfirmationActivity and the test was run. Result: `4 tests completed, 1 failed` (`theApprovalSheetKeepsTheOrientationOfTheAppBehindIt`). The file was restored and matched HEAD again.

## The D-02 exception

`ConfirmationActivity` is a translucent sheet (`Theme.Translucent.NoTitleBar`, its own `approval` task affinity), shown over whatever app the agent is driving. A fixed orientation on it would rotate that app in the middle of an agent action, which would change its layout and invalidate the agent's `eN` refs. So the sheet declares no orientation and follows the app behind it. The XML comment above it says so, and the test fails if someone adds the attribute or makes the sheet opaque.

## D-03: large screens

No opt-out property was added. On Android 16 and later, an app that targets SDK 36 has its orientation requests ignored on displays whose smallest width is at least 600 dp, such as tablets and a foldable's inner screen, so these screens still rotate there. Phones honour the request, including the owner's S24 Ultra. The temporary opt-out property goes away with API 37, so adding it would only defer the same behaviour. Android also ignores a fixed orientation in split screen and pop-up view. Both points are recorded in DEVICE-GAP.

## Effect on 261216-cvu

Rotation no longer recreates the vault, the control panel or the other locked screens on a phone, so it can no longer drop a half-typed PIN or form there. Dark mode, font size, language, split-screen resizing and a fold still recreate them (D-04).

## Deviations from plan

None. The task was carried out as the CONTEXT decisions specify.

## Deferred (out of scope, not fixed)

- `testDebugUnitTest` does not declare the repository files its tests read through `fsb.repo.root` (the manifest, `res/xml`, sources, and docs) as task inputs. A change to only those files leaves the task UP-TO-DATE, so the repo-reading tests do not run again. The first red run here passed for that reason, and `--rerun` was needed. This gap was already there before this task and affects every such test. A fix would declare those paths as test inputs in `android/app/build.gradle.kts`.

## Device checks

Nothing was run on a phone or an emulator, and `adb` was not used. The hand checks are in `android/DEVICE-GAP.md` under the 261216-fhw section.

## Self-Check: PASSED

- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/ScreenOrientationTest.kt
- FOUND: 05ef86f, f456903, 4371f8c on `quick-261216-fhw`

## Review (orchestrator, inline)

I reviewed the diff (`5b5cf2f..4371f8c`) and found no issues.
- **Portrait screens:** exactly four activities carry `portrait`: ConsentActivity, VaultActivity, PairScanActivity and ReplyGrantActivity.
- **Approval sheet:** the translucent sheet declares no orientation, so it never rotates the app behind it.
- **Code:** no `configChanges`, and no `requestedOrientation` in the Kotlin.
- **Test:** `ScreenOrientationTest` parses the manifest with DOCTYPE refused, pins the exception, and fails on a new screen without `portrait`. The executor's red runs prove it.
- **Commits:** none has a trailer.

The deferred Gradle gap is real and older than this task. Tests that read repo files (the manifest, `res/xml`, docs) can be reported "up to date" when only those files change, so verifiers must use `--rerun-tasks`. That is worth a small quick task of its own.
