---
phase: 73-recipe-runtime-and-typed-outcomes
plan: 02
status: complete
requirements-completed: [RUN-02, RUN-03]
---

# Bounded requests and typed failures

The shared fetch primitive limits streamed bytes, times out stalled reads, and makes v3 requests in an isolated world with native same-origin enforcement. The primitive keeps only Link and Retry-After headers for internal routing and pagination. A bounded raw result remains available when a v3 projection misses.

The router distinguishes login, policy, input, missing resource, retirement, throttling, timeout, network, size and shape outcomes. It preserves specific handler failures and uses the latest observed request status for generic failures. Transient vendor and network outcomes leave the operation eligible. MCP errors include normalized status and retry timing where available.
