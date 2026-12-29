# Quick task 261216-fhw: lock the FSB app to portrait

## The ask (owner, 2026-12-16, verbatim)

"also disable autorotation (while in FSB ap) FSB app itse'f doesn't support landscape mode thanks."

## Decisions (orchestrator, binding)

- **D-01. Portrait screens.** Every opaque FSB screen is fixed to portrait with `android:screenOrientation="portrait"` in `android/app/src/main/AndroidManifest.xml`:
  - `shell.ConsentActivity` (launcher: pairing page and control panel)
  - `shell.VaultActivity`
  - `shell.PairScanActivity` (camera QR scan)
  - `shell.ReplyGrantActivity`

  Use `portrait`, not `sensorPortrait` or `userPortrait`, so the screen never flips.
- **D-02. The approval sheet stays free.** `shell.ConfirmationActivity` is a translucent sheet shown over whatever app the agent is driving. Fixing its orientation would rotate that app behind it in the middle of an agent action, which changes the app's layout and invalidates the agent's refs. It gets no `screenOrientation`.
  - Add a one-line XML comment beside it saying why.
  - The test pins this exception, so it cannot drift.
- **D-03. Large screens.** No opt-out property. On Android 16 and later, an app that targets SDK 36 has orientation requests ignored on displays at least 600 dp wide, such as tablets and the inner screen of a foldable. Phones, including the owner's S24 Ultra, honour them. The temporary opt-out property is going away with API 37, so it is not added. Record this in the SUMMARY and in DEVICE-GAP.
- **D-04. No code-side rotation handling.** No `configChanges` and no `requestedOrientation` in Kotlin. Other configuration changes, such as dark mode, font size, language and split-screen resizing, still recreate activities as before.
- **D-05. Test.** Add a JUnit test beside the existing manifest tests in `android/app/src/test/java/com/fullselfbrowsing/phone/`, in the style of `PackageVisibilityTest` or `BackupRulesTest`, which already read the manifest. It must check that:
  - every `<activity>` except `ConfirmationActivity` declares `android:screenOrientation="portrait"`;
  - `ConfirmationActivity` declares none;
  - a new activity added later without the attribute fails the test.
- **D-06. Docs.**
  - Add one README line saying the app's own screens are portrait only.
  - Add a dated section in `android/DEVICE-GAP.md` with the device checks:
    - rotating the phone on the pairing page, panel, vault, QR scan and reply-grant screens keeps them portrait;
    - the approval sheet over a landscape app does not rotate it;
    - behaviour on a large screen is out of scope.
- **D-07. Rules.**
  - Commit messages: `feat|test|docs(quick-261216-fhw): <plain sentence>`.
  - No Co-Authored-By or any other trailer.
  - Never write the substring made of "data" followed by "Sync".
  - No emoji. No QUERY_ALL_PACKAGES. Do not touch `indicator/OverlayBadge.kt`. Never `git add -A`.
  - Nothing is run on a phone, and adb is not used.

## Effect on other work

Quick task 261216-cvu (the Vault tab) has been planned. One of its owner calls was "a rotation drops half-typed PINs and forms". Once this task lands, rotation no longer happens on those screens. The other configuration changes in D-04 still can.
