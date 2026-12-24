---
phase: 07-distribution-record
plan: 02
one_liner: The rebuilt APK declares the Android connected-device foreground-service network prerequisite.
requirements-completed: [RD-FGS, RD-RELEASE]
---

# APK rebuilt after milestone audit

The connected-device service on Android 14 and later requires an additional prerequisite. The APK declares Android's normal network-state permission for its network connection. The release build, vital lint, zip alignment, package permissions check, and v2 and v3 signature verification passed.

The final APK at `.context/release/fsb-for-android-0.1.0.apk` was built with Android source through `1b47d6c`. SHA-256 is `07e3c8daa718522d17283d892a904745ea6bd7863963519c4ec37ca18fe5237d`. The same local signing identity signs this replacement candidate. This supersedes the initial checksum in 07-01-SUMMARY.md.

[Android connected-device foreground service prerequisites](https://developer.android.com/develop/background-work/services/fgs/service-types#connected-device)
