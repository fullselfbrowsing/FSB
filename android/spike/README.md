# Spike harness

This directory is not a Gradle module and must not be imported by android/ or vendor/fsb/.

No device is required. Nothing here is a phone install.

```
node spike/run.mjs
# --fixture views rewrites MEASUREMENTS.md. Use it only with SPIKE_ROOT set.
# Without SPIKE_ROOT it refuses once the nine-row table exists.
node spike/page/serve.mjs
node spike/check.mjs
node --test spike/test/skeleton.test.mjs spike/test/measurements.test.mjs spike/test/boundary.test.mjs
```
