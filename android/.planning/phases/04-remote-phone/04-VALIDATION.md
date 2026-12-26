---
phase: 04
slug: remote-phone
status: draft
nyquist_compliant: true
wave_0_complete: false
created: 2026-12-02
---

# Phase 4 — Validation Strategy

> Index of the automated commands already written in the phase plans. No extra research pass.

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `node --test` via `node --import tsx --test` for `deploy/fsb-server/test`. JUnit 4.13.2 for `android/`. |
| **Config file** | `deploy/fsb-server/package.json`. No second test runner. |
| **Quick run command** | `node --import tsx --test deploy/fsb-server/test/mount.test.ts` |
| **Full suite command** | `node --import tsx --test deploy/fsb-server/test/*.ts vendor/fsb/mcp/test/phone-surface.test.ts && node android/check-forbidden.mjs && node scripts/check-repo-boundary.mjs` |
| **Estimated runtime** | 180 seconds |

## Sampling Rate

- **After every task commit:** Run that task's automated command.
- **After every plan wave:** Run the plan's `<verification>` commands.
- **Before verify-work:** Full suite must be green.
- **Max feedback latency:** 180 seconds

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 04-01-01 | 01 | 1 | RD-REMOTE | T-04-01 | Forbidden paths are not the phone relay | unit | `test -f deploy/fsb-server/test/mount.test.ts` | ❌ W0 | ⬜ pending |
| 04-01-02 | 01 | 1 | RD-REMOTE | T-04-02 | Loopback harness, no body log, no /data write | unit | `node --import tsx --test deploy/fsb-server/test/mount.test.ts` | ❌ W0 | ⬜ pending |
| 04-01-03 | 01 | 1 | RD-DUMBPIPE-DOC | T-04-03 | Document is not imported and fly is not called | unit | `node --import tsx --test deploy/fsb-server/test/dumb-pipe.test.ts` | ❌ W0 | ⬜ pending |
| 04-02-01 | 02 | 2 | RD-OAUTH | T-04-05 | Foreign token, cookie, and device secret are 401 | unit | `test -f deploy/fsb-server/test/oauth.test.ts` | ❌ W0 | ⬜ pending |
| 04-02-02 | 02 | 2 | RD-OAUTH | T-04-06 | PKCE S256, no client_credentials, consent every connection | unit | `node --import tsx --test deploy/fsb-server/test/oauth.test.ts` | ❌ W0 | ⬜ pending |
| 04-02-03 | 02 | 2 | RD-OAUTH | T-04-05 | Resource metadata names /mcp | unit | `node --import tsx --test deploy/fsb-server/test/oauth.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-01 | 03 | 3 | RD-WIRES | T-04-10 | Both protocol shapes are named | unit | `test -f deploy/fsb-server/test/wires.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-02 | 03 | 3 | RD-WIRES | T-04-12 | SDK pin stays 1.29.0 | unit | `node --import tsx --test deploy/fsb-server/test/wires.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-03 | 03 | 3 | RD-WIRES | T-04-10 | Both arms share the tool list | unit | `node --import tsx --test deploy/fsb-server/test/wires.test.ts` | ❌ W0 | ⬜ pending |
| 04-04-01 | 04 | 4 | RD-DISCONNECT | T-04-13 | Close bound and log redaction are named | unit | `test -f deploy/fsb-server/test/disconnect.test.ts` | ❌ W0 | ⬜ pending |
| 04-04-02 | 04 | 4 | RD-DISCONNECT | T-04-16 | device_disconnected within 5 seconds | unit | `node --import tsx --test deploy/fsb-server/test/disconnect.test.ts` | ❌ W0 | ⬜ pending |
| 04-04-03 | 04 | 4 | RD-IDEMPOTENT | T-04-14 | Same handle does not gesture twice | unit | `node --import tsx --test deploy/fsb-server/test/idempotency.test.ts` | ❌ W0 | ⬜ pending |
| 04-05-01 | 05 | 5 | TOOL-A16 | T-04-18 | Handle and needs_provider are named | unit | `test -f deploy/fsb-server/test/long-action.test.ts` | ❌ W0 | ⬜ pending |
| 04-05-02 | 05 | 5 | RD-LONGACTION | T-04-17 | Nearby list stays hidden | unit | `node --import tsx --test deploy/fsb-server/test/long-action.test.ts vendor/fsb/mcp/test/phone-surface.test.ts` | ❌ W0 | ⬜ pending |
| 04-05-03 | 05 | 5 | RD-DIRECTORY | T-04-20 | remotes URL and annotations | unit | `node --import tsx --test deploy/fsb-server/test/directory.test.ts` | ❌ W0 | ⬜ pending |
| 04-06-01 | 06 | 6 | RD-FCM | T-04-23 | Wake policy tests exist | unit | `test -f android/app/src/test/java/com/fullselfbrowsing/phone/indicator/WakePolicyTest.kt` | ❌ W0 | ⬜ pending |
| 04-06-02 | 06 | 6 | RD-FGS | T-04-24 | connectedDevice stays, forbidden scan clean | unit | `node android/check-forbidden.mjs` | ✅ | ⬜ pending |
| 04-06-03 | 06 | 6 | RD-DASHBOARD | T-04-22 | /phone lists and revokes, /dashboard does not | unit | `node --import tsx --test deploy/fsb-server/test/phone-page.test.ts` | ❌ W0 | ⬜ pending |

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live cellular task on a phone | RD-REMOTE | No device is attached in this run | If adb lists no device, android/DEVICE-GAP.md records not-run. Do not claim the task ran. |
| Fly deploy of the mount | RD-REMOTE | This run must not deploy | Do not call fly. A missing binary is a gap line. |
