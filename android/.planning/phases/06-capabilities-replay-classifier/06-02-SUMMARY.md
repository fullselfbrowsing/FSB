---
phase: 06-capabilities-replay-classifier
plan: 02
subsystem: recording
one_liner: The device stores redacted sessions and runs supported steps only after approval of a signed manifest.
requirements-completed: [RD-REPLAY, RD-DATAMARK, TOOL-D26, TOOL-D27, TOOL-D28, TOOL-D29, TOOL-D30]
---

# Phase 6 Plan 2

Both phone surfaces offer session list, detail, replay preview, replay request, and logs. The recorder persists fixed action summaries and permission-scoped targets on the device. Messaging steps store descriptions such as “Tapped Send” and need manual input. The replay envelope contains the `fsb-lattice-replay/v1` manifest, SHA-256 digest, and signature from a device-local key.

The on-phone card lists the signed steps and binds one approval to the manifest and connection generation. The runner applies live package, lock, pause, classifier, and target checks. It stops at the first manual or unavailable step.

Implementation is in `fa87efb`. JVM regressions cover altered manifests, unknown keys, cancellation and approval binding. The nearby protocol test confirms that a model-supplied confirmation or replacement steps do not reach the phone.
