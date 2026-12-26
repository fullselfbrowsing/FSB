---
phase: 07-distribution-record
plan: 01
subsystem: distribution
one_liner: A signed Android release candidate verifies under signature schemes v2 and v3.
requirements-completed: [RD-RELEASE, RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION]
---

# Phase 7 Plan 1

The launcher now opens the QR scanner, requests camera access, and asks the person to approve the named agent. The approved dial is used for a fresh pair even if there is an older binding, and an expired queued approval is discarded. A local resume control clears the user-touch pause when the person requests it.

The ADB guide documents Restricted Settings, explicit serial selection, and reverse forwarding after restart. It separates Android developer verification from the Play Protect pilot and records the decision to keep this autonomous build off Play.

The release candidate for source commit `253508b` is `.context/release/fsb-for-android-0.1.0.apk`. The checksum is `469d5965943146649532278caf04ed0d0e04c4831e4750262cf0935a7be4c7e5`. It uses a new local signing identity stored outside the repository. Developer registration and publishing remain account-owner actions. No device was connected.
