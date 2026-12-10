# Phase 74 Compiler parity and two-read pilot

**Mode** Autonomous

<domain>

Generate recipe candidates offline and validate two migrations through the normal router. Activation for the rest of the catalog depends on public and account-backed browser results.

</domain>

<decisions>

- Start with simple same-origin GET handlers. Record unsupported methods, auth, request transforms, and multi-step reads explicitly.
- Use Wikipedia article sections as the public pilot. Its existing request is fully expressible by the v3 binder. The featured feed needs a date path transform and stays on the verified handler.
- Use Jira issue search as the paginated pilot. Preserve the current default, cursor contract, and projected output. Treat the actual signed-in second page as an independent gate.
- Keep both legacy handlers available. Treat compiled candidates as unverified until parity and browser evidence are present.

</decisions>
