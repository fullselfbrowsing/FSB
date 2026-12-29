---
phase: 03-nearby-phone
plan: 10
one_liner: Nearby tools now route only to the phone, and the native action and perception paths preserve their tool contract.
requirements-completed: [TS-NEARBY, TS-TOOL-SURFACE, TS-GATES, TOOL-D20, TOOL-D21, TOOL-A10, TOOL-A12]
---

# Nearby audit corrections

Commit `df02801` gives phone-mode requests an explicit device-only transport and verifies that an attached Chrome extension never receives phone tool traffic. The native executor now displays local confirmation when it discovers a gate. Text and attribute reads resolve one current visible ref and mark its result. Window lists expose live handles, and switching resolves a handle to its package or returns a typed refusal.

Nearby Node tests passed in an isolated pairing store. Android JVM tests exercise the native gate, node masking and window-handle resolution. Physical acceptance remains in the device-gap log.
