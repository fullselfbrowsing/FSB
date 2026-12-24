---
phase: 05-vault-triggers-memory
plan: 01
subsystem: auth
tags: [android-keystore, biometrics, vault, phone-mcp]
requires:
  - phase: 04-remote-phone
    provides: Authenticated device envelopes on the nearby hub and remote relay
provides:
  - Package-scoped encrypted login and card entries
  - Local biometric authorization and a payment confirmation gate
  - Vault tools with opaque wire arguments on both phone surfaces
affects: [05-02, 06-capabilities-replay-classifier]
tech-stack:
  added: []
  patterns: [AES-GCM with Android Keystore, auth-per-operation BiometricPrompt, typed phone tool descriptors]
key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/PhoneVault.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultActivity.kt
    - vendor/fsb/mcp/src/phone/parity-tools.ts
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt
    - deploy/fsb-server/src/front-door.ts
key-decisions:
  - Use the Android platform biometric prompt on the API 30 minimum.
  - Bind fills to both the saved package and the foreground window at authorization.
  - Suppress screenshots for the active service lifetime after a vault value reaches an app.
requirements-completed: [RD-VAULT, TOOL-A23, TOOL-A24, TOOL-A25, TOOL-A26]
---

# Phase 5 Plan 1 Vault Summary

**The phone decrypts package-bound entries for an approved live field. Nearby and remote fill requests carry opaque IDs and field refs.**

## Accomplishments

- Added a local vault screen for saving and removing entries. Each AES-GCM operation requires strong biometric authorization through the platform prompt. Vault lists disclose IDs, package names, and masked values.
- A login fill uses the password ref and an optional username ref. A payment fill uses a card-number ref and requires the existing on-phone confirmation. Hidden, sensitive, stale, OTP-like, and changed targets stop with a manual-entry result. A disconnect cancels pending authorization.
- Redaction covers embedded vault values and formatted card numbers in both projectors and recorder summaries. The vault surface blocks remote reads and actions while visible.

## Task Commits

1. Phone tool schemas, allowlisted wire payloads, and nearby and remote regressions in `31a2a2d`.
2. Android vault, management UI, confirmation, and redaction in `71197e6`.

## Verification

- Android JVM suite passed 45 tests. The forbidden API scan passed.
- Nearby phone surface suite passed 4 tests. The relay suite passed 30 tests. Both surfaces exercised payloads with extra password and OTP fields and verified the phone-bound request contained only the ID and ref.
- ADB listed zero devices. Strong biometric interaction, live checkout and login fields, and the rendered confirmation screen remain device checks.
- The full TypeScript emit still reports the Phase 4 baseline errors in the LAN listener import, relay source import suffixes, and tool registration overload. The executing phone suites use the installed TypeScript runner.

## Integration

Phone tools share the descriptor array in `vendor/fsb/mcp/src/phone/parity-tools.ts`. Android routes them through `BridgeClient.phoneToolHandler`. Later tool handlers that consume accessibility values can reuse `TypedSecrets.redactVault`.

## Self-Check: PASSED

Both implementation commits, the scoped tests, and all listed files exist.
