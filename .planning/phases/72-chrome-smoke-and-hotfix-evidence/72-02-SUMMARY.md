---
phase: 72-chrome-smoke-and-hotfix-evidence
plan: 02
status: complete
requirements-completed: [SMOKE-01, SMOKE-02]
---

# Packaged Chrome smoke runner

`scripts/capability-smoke.mjs` loads a local extension archive in disposable Chrome and calls the installed service worker's production capability bridge handler on each approved public tab. This exercises the actual dispatcher, router, tab origin checks, and fetch implementation. The CDP driver enters at the extension handler, after the MCP daemon and wire. The runner prints only normalized evidence with the archive SHA-256.

Three public reads passed in Chrome. Stack Overflow returned a fallback, which remains unresolved. [Run evidence](72-CHROME.ndjson).
