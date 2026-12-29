# Spike harness

This directory is not a Gradle module and must not be imported by the app. The app's tests read its fixtures.

No device is required. Nothing here is a phone install.

```
node android/spike/run.mjs
# --fixture views rewrites MEASUREMENTS.md. Use it only with SPIKE_ROOT set.
# Without SPIKE_ROOT it refuses once the nine-row table exists.
node android/spike/page/serve.mjs
node android/spike/check.mjs
node --test android/spike/test/skeleton.test.mjs android/spike/test/measurements.test.mjs android/spike/test/boundary.test.mjs
```
