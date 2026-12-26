# Phase 6: Capabilities, replay, classifier

**Status:** Ready for planning
**Mode:** Autonomous

<domain>
The phone resolves enumerated Android capabilities, serves sanitized session history and verifies approved replay, and disconnects when local screen classification flags or cannot clear an input.
</domain>

<decisions>
- Keep the descriptor fields used by the FSB catalog. Build a small Android catalog explicitly keyed by package.
- Resolve and verify the target package before classifying a capability. Keep deep links package-scoped. Treat every RemoteInput invocation as a send.
- Accept Android-owned reply actions only through a legitimate local handoff. The app has no notification-listener service. Report a typed unavailable status when the app has no supported reply action.
- Store descriptions and stable locators for permitted replay steps. Remove message bodies and typed text at capture. A single on-phone card lists the recorded steps and shows where manual input is required.
- Sign the manifest with a device-local Android Keystore key. Bind approval to the exact manifest and reject tampering. Run replayed steps through the normal action checks.
- Classify untrusted tree text on the phone with a small deterministic classifier. Flag and uncertain outcomes both stop the agent and explain what happened. Keep scoring and coverage stated in verification.
</decisions>

<code_context>
Use the nearby and remote phone tool descriptors, package resolver, action supervisor, confirmation UI, tree projection, and Kotlin SessionRecorder. Keep session summaries package scoped and respect the no-go, lock, pairing, pause, and trusted UI boundaries.
</code_context>
