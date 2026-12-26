# Phase 4: Remote phone - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

The same phone task can run through the existing Fly app `fsb-server`. This phase adds the relay, OAuth resource server, disconnect and idempotency behavior, the long-action tools, and the mount record. It does not `fly deploy`, does not create a Fly app, and does not implement the dumb-pipe alternative.

</domain>

<decisions>
## Implementation Decisions

### Relay
- **D-01:** The relay is added to the existing Express 4 app that already runs as `fsb-server`. No second `fly.toml` app name. No `fly deploy` in this run. A missing Fly credential is a logged gap.
- **D-02:** The phone still speaks `{id, type, payload}` on an outbound WebSocket. It is not an MCP peer. The MCP client hits HTTPS. One endpoint serves legacy Streamable HTTP and the 2026-07-28 stateless shape, modern-first.
- **D-03:** The relay does not persist trees, screenshots, or message bodies. It does not write screen content to `/data`. Logs from the harness contain no snapshot body and no image bytes.

### Auth
- **D-04:** OAuth 2.1 resource server on that same process. PKCE S256. Protected-resource metadata. Audience binding. User consent on every connection. No `client_credentials`. Tokens not issued for this server are rejected. A session cookie is not authentication.
- **D-05:** The phone's device credential is not the client's MCP access token. Raw secrets still do not cross the socket.

### Tools
- **D-06:** `run_task`, `stop_task`, and `get_task_status` are advertised only on the remote surface. Nearby-only stdio keeps them hidden and does not fake them. `run_task` returns a handle. A retry of the same handle returns the stored result and does not gesture twice.
- **D-07:** A dropped phone socket fails the in-flight call with `device_disconnected` inside the client timeout.

### Phone
- **D-08:** The outbound socket stays in the accessibility-service process. Foreground type stays `connectedDevice`. Never `dataSync`. Never `isAccessibilityTool`.
- **D-09:** The consent screen names the remote agent. It reuses the Phase 3 tokens. Product accent `#ff6b35`. Overlay accent `#ff8c00`. No Material You.
- **D-10:** FCM, if present, checks priority and falls back to a visible notification. It does not carry tool payloads. A missing FCM setup is a logged gap, not a fake wake.

### Claude's Discretion
- How the local relay harness stands in for Fly, as long as it speaks the same envelope and does not deploy.
- The shape of the connected-agents page, as long as it lists bindings and can revoke one, and uses the existing tokens.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

- `.planning/ROADMAP.md` — Phase 4 goal and success criteria
- `.planning/REQUIREMENTS.md` — RD-REMOTE, RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT, RD-LONGACTION, RD-FGS, RD-FCM, RD-DASHBOARD, RD-DIRECTORY, RD-DUMBPIPE-DOC, TOOL-A16, TOOL-A17, TOOL-A18
- `.planning/PROJECT.md` — relay host, no deploy, no new Fly app
- `.planning/research/STACK.md` — Express 4, v2 MCP packages at the front door only, oidc-provider
- `android/DEVICE-GAP.md` — a missing device is a gap, not a success

</canonical_refs>

<specifics>
## Specific Ideas

The dumb-pipe alternative is a short document, not a build. Do not open `/ws`, `/api/pair`, or `/dashboard` as the phone relay. Do not import `spike/` from `android/`.

</specifics>

<deferred>
## Deferred Ideas

- Keystore vault, live-observe triggers, and package-keyed memory — Phase 5.
- A Play listing, `isAccessibilityTool`, and a new Fly app — out of the milestone.

</deferred>

---

*Phase: 04-remote-phone*
*Context gathered: 2026-12-02*
