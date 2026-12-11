# Phase 74 Compiler parity and two-read pilot

**Mode** Autonomous

<domain>

Generate recipe candidates offline and validate two migrations through the normal router. Fixture parity supports the implementation. Browser evidence is collected in the final verification pass.

</domain>

<decisions>

- Start with simple same-origin GET handlers. Record unsupported methods, auth, request transforms, and multi-step reads explicitly.
- Use Wikipedia article sections as the public pilot. Its existing request is fully expressible by the v3 binder. The featured feed needs a date path transform and stays on the verified handler.
- Keep Jira issue search as a fixture-tested candidate. Jira Cloud access is unavailable. Use a supported app with an existing authorized account for the live pagination pilot and preserve the separate second-page gate.
- Keep both legacy handlers available. Treat compiled candidates as unverified until parity and browser evidence are present.

</decisions>
