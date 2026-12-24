---
quick_id: 261216-0bo
status: complete
date: 2026-12-16
commits:
  - 9d6e103
  - 841aca5
device_check: not-run
---

# Quick Task 261216-0bo: Allow regular screenshots inside the phone app

## What changed

- **`shell/RecentsPreview.kt`** (new): `Activity.blankRecentsPreview()` calls `setRecentsScreenshotEnabled(false)` from Android 13 (API 33). It keeps a screen's picture off its card in the recent apps screen, and leaves every other capture alone.
- **`ConsentActivity`, `PairScanActivity`, `ConfirmationActivity`, `ReplyGrantActivity`**:
  - `window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)` is replaced by `blankRecentsPreview()`, in the same place in `onCreate`;
  - the unused `WindowManager` imports are gone.

  The owner can now take a screenshot or a screen recording of:
  - the consent and pairing review screen;
  - the control panel;
  - session playback;
  - the pairing scan screen;
  - a confirmation sheet;
  - the reply-sharing screen.

  `adb exec-out screencap` can capture them too.
- **`VaultActivity`** keeps `FLAG_SECURE`, with a one-line comment on why: a password or card number is typed there. The username is in plain text there, and the model only ever sees it as `••••`.
- **The agent is unchanged.**
  - `deviceUiVisible()`, `sheetVisible`, `captureSink` and `stillRefusal()` still refuse its capture and its session stills while any of these screens is open.
  - The flag never governed the accessibility tree or gestures.
- **`android/DEVICE-GAP.md`**: the check to make by hand on a phone.

## Why the recent apps card stays blank

`press_key` with `recents` lets the agent open the recent apps screen and take a screenshot there (code review IN-64). The app's own refusal does not cover that card, and without `FLAG_SECURE` the card would show the app's last screen.

From Android 13, `blankRecentsPreview()` keeps it blank, as it was. On Android 11 and 12 the platform blanks the card only through `FLAG_SECURE`, which would block the owner too. So there the card shows the last of the four screens. None of them draws a token or a secret.

The vault's card stays blank on every version, through its flag. This matters because `VaultActivity` opened from the consent screen joins that task, where `excludeFromRecents` does not apply.

## Checks

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintRelease` (JDK 17): BUILD SUCCESSFUL.
  - 233 tests, 0 failures, 1 skipped. That is 4 more than before, all in `ScreenCaptureTest`.
  - Forbidden scan clean (12 needles).
  - Lint has one finding in a changed file, `UseKtx` at `PairScanActivity.kt:135` (`Uri.parse`). It is older than this change.
- `grep -rn "LayoutParams.FLAG_SECURE" android/app/src/main` lists only `VaultActivity.kt`.
- `ScreenCaptureTest` was shown to fail. With `FLAG_SECURE` put back on `ConsentActivity`, and `ConsentActivity.showing` taken out of `deviceUiVisible()`, two of its four tests failed:
  - `theVaultIsTheOnlyScreenTheOwnerCannotCapture`;
  - `theAgentsCaptureStillRefusesEveryScreen`.

  Both files were restored from the commit, and the suite and APK were built again from it: BUILD SUCCESSFUL.

## Device check: not run

The debug APK was built and not installed. The owner's phone was not touched.

The check, from `android/DEVICE-GAP.md`:

1. Take a screenshot with the power and volume down keys on:
   - the consent screen;
   - the control panel;
   - the scan screen;
   - a confirmation sheet.

   Each is saved.
2. On the vault screen the same keys are refused.
3. The app's card in the recent apps screen is blank on Android 13 and later.
4. `capture_screenshot` while the consent screen is open is still `capture_refused`.
