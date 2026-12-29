---
phase: 06-capabilities-replay-classifier
plan: 01
subsystem: safety
tags: [android, capability, confirmation, injection]
requires:
  - phase: 05-vault-triggers-memory
    provides: Shared phone MCP descriptors and device-side confirmation
provides:
  - Package-resolved Android capability discovery and approval
  - One-use reply actions shared by a cooperating Android app
  - Local screen classification and visible agent shutdown
affects: [06-02, 07-distribution-record]
tech-stack:
  added: []
  patterns: [creator-verified Android PendingIntent handoff, device-local screen classification]
key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityCatalog.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/capability/ReplyGrant.kt
    - docs/phone-capabilities.md
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/safety/InjectionHook.kt
    - vendor/fsb/mcp/src/phone/parity-tools.ts
key-decisions:
  - Require on-device approval for each capability and bind it to the resolved target, foreground window, and connection generation.
  - Support Android shortcuts when the operating system provides shortcut-host permission and replies only through an explicit handoff from the source app.
  - Shut down on both a classifier flag and an uncertain result. Report a static explanation in a separate device notification.
requirements-completed: [RD-CATALOG, TOOL-A27, TOOL-A28, RD-CLASSIFIER, RD-DATAMARK]
completed: 2026-12-11
---

# Phase 6 Plan 1

Nearby and remote agents can discover package-scoped Android capabilities. The handset resolves and classifies each target, obtains approval, and rechecks the live state before dispatch.

- The phone catalog includes Wi-Fi and display settings intents, a package-bound Maps deep link, permitted Android app shortcuts, and a cooperating app's local reply grant. Capability descriptions use the same untrusted-content marking as other phone data.
- The reply handoff requires a visible user action and a same-profile, creator-verified mutable broadcast PendingIntent. The short-lived, single-use grant is scoped to a connection. The send gate shows the destination app and exact message. The result omits the message.
- Local classification checks screen content before output and action. A flag or ambiguous result disables the service, schedules cancellation, and shows a notification plus a toast. The classification fixtures include a screen that the prior hook cleared.

Implementation, integration, and tests are in commit `87036b8`. Android passed 58 JVM tests and the manifest scan. The vendored MCP build passed. All 63 Node tests passed with serial test execution. The repo-boundary check passed.

ADB reported zero devices. Actual Android intent opening, shortcut-host availability, the reply handoff with a cooperating app, and the displayed stop notification remain device checks. Reply handoff support starts at Android 12, where the receiver can check PendingIntent mutability and action type.

## Threat flags

The reply handoff is an exported activity. It verifies the caller package and UID against the PendingIntent creator. The app accepts only a mutable broadcast action from the current Android user, outside blocked packages. It requires a visible local sharing action before registration and a separate connection-bound confirmation before sending.

## Self-check

Implementation commit, created files, named test suites, and the capability integration documentation were checked in the workspace.
