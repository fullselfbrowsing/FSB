---
phase: 07-distribution-record
status: passed
score: 5/5 roadmap checks
---

# Phase 7 verification

| Roadmap check | Evidence |
|---|---|
| Signed release candidate | The Android release build including vital lint passed. Build Tools 36.0.0 verified v3 for the APK's declared SDK range and v2 when restricted to API 24–27 for the signature check. This APK requires API 30. Zip alignment and SHA-256 validation passed. There is no signing key in git. |
| Default ADB installation | The guide covers the explicit serial, the Restricted Settings tap, pairing consent, and restoring the reverse tunnel after restart. The installer refuses an unauthorized serial. |
| Distinct country lists | The guide cites Google's separate Play Protect pilot announcement and Android developer verification timeline. Google's FAQ confirms that ADB installs are exempt from verification. |
| Limited distribution and Play | On 2026-12-11, Google's FAQ listed up to 20 devices. The guide links to the live cap. The decision keeps this autonomous APK off Play. |
| Account and repository boundary | No verified developer account was created. The local signed APK exists. The upstream repository boundary scan passed. |

The compiled MCP command responds normally. The final Android and serial Node runs each passed 64 tests. ADB reported zero devices and the APK was not installed on hardware.

The verified package is `com.fullselfbrowsing.phone` with version `0.1.0`, version code 1, minimum SDK 30, and target SDK 36. Local certificate SHA-256 is `7e340aa6de8fe4c005da65471e4edef3de6435849d3eef8fcb5bb274faf88abc`. No external publication was performed.
