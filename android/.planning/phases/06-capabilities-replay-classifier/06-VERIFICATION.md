---
phase: 06-capabilities-replay-classifier
status: passed
score: 5/5 roadmap checks
---

# Phase 6 verification

| Roadmap check | Evidence |
|---|---|
| Resolve package before capability policy | Capability unit tests and relay dispatch exercise explicit resolution and fail-closed classification. A RemoteInput send requires an authentic local grant and exact reply approval. |
| Platform privilege boundary | Android forbidden scan and manifest inspection pass. The capability uses scoped intents and app-granted reply actions. |
| Redacted signed replay after one approval | Replay journal tests verify signature, signer, and message-body exclusion. Approval tests cover wrong manifest, expiry, and changed connection. The protected confirmation card displays recorded steps and the runner verifies current package and target. |
| Classifier flags and disables | Classifier tests cover flagged, ambiguous, and benign content. Both flagged and unsure states route to a self-disable and visible explanation. |
| Untrusted content marking | Capability echo fields and session action text are marked. Existing snapshot and masking regressions pass. |

Verified 62 Android JVM tests and 63 Node tests, the MCP production build, forbidden flag scan and repository boundary. ADB reported zero devices. Live app launches, Android Keystore signing, display of the replay card, shortcut-host availability and cooperative RemoteInput dispatch remain hardware checks.
