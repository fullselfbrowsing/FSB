---
phase: 04-remote-phone
plan: 07
subsystem: relay
tags: [oauth, pairing, websocket, idempotency]
requires:
  - phase: 04-04
    provides: Device socket relay and bounded retry handling
  - phase: 04-06
    provides: Android relay pairing and connected-agents dashboard
provides:
  - Grant-scoped pair tokens, device dispatch, revocation, and task handles
  - Replacement socket isolation and screen-free retry receipts
  - Browser pairing QR and trusted public HTTPS and WSS configuration
affects: [05-vault-triggers-memory, 06-capabilities-replay-classifier]
tech-stack:
  added: [qrcode 1.5.4 in the relay harness]
  patterns: [OAuth grant ownership, socket-bound waiters, bounded mutation receipts]
key-files:
  created:
    - deploy/fsb-server/src/relay-urls.ts
  modified:
    - deploy/fsb-server/src/front-door.ts
    - deploy/fsb-server/src/oauth.ts
    - deploy/fsb-server/src/phone-page.ts
    - vendor/fsb/mcp/src/relay/device-hub.ts
    - vendor/fsb/mcp/src/relay/dispatch.ts
    - vendor/fsb/mcp/src/relay/idempotency.ts
    - vendor/fsb/mcp/src/relay/long-action.ts
key-decisions:
  - Scope pairing to both the OAuth client and its grant. A new grant pairs again.
  - Keep the dashboard bearer in browser tab memory.
  - Preserve core mutation outcome for a retry and discard response payloads.
requirements-completed: [RD-OAUTH, RD-DISCONNECT, RD-IDEMPOTENT, RD-DASHBOARD]
completed: 2026-12-11
---

# Phase 4 Plan 7 Relay Integration Summary

The relay routes only to the phone approved for the requesting authorization grant, and a replacement socket remains routable when the prior socket closes.

The dashboard renders an actual QR and offers grant-scoped revocation with a bearer supplied by the operator. Its issuer, resource, and dial come from an explicitly selected public origin or the loopback harness port. Mutation retries share an in-flight call or use a bounded result receipt. Screen reads fetch fresh results.

The relay sends a stop message only for a handle owned by the requesting grant. A phone task still reports `needs_provider` until a provider-backed runner exists.

## Commit and verification

- `82cc12a` implements the relay, dashboard, and regression tests.
- All 34 deploy relay tests passed. They exercise grant isolation, actual QR image generation, reconnect during socket replacement, retry privacy, and scoped task stop.
- Vendored TypeScript compilation, repository boundary check, and diff whitespace check passed.

## Remaining verification

The public Fly service was not deployed or exercised. The harness uses development OAuth signing keys and an in-memory adapter. The mount guide records the production owner identity and credential configuration still needed. Hardware acceptance and the provider-backed task runner remain outside this correction.

## Self-check

The implementation commit, the scoped relay tests, and the mount instructions are present.
