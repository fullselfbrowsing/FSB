# Phase 5: Vault, triggers, memory

**Status:** Ready for planning
**Mode:** Autonomous

<domain>
The connected phone fills locally saved entries after biometric authorization, watches live accessibility changes, and returns package-scoped memory and guides.
</domain>

<decisions>
- Bind saved vault entries to an Android package and fill only a verified live target in that foreground package. Expose opaque IDs and masked metadata.
- Use per-operation Keystore authorization. Payment fill also needs on-phone confirmation. Missing, hidden, stale, or disallowed nodes hand control back to the user.
- Observe accessibility content changes for a stable locator with a bounded watch lifetime and concurrency.
- Derive local memory from sanitized recorder outcomes. Rank by keyword overlap and recency.
- Guide packages are Android Settings, Clock, Calculator, Calendar, Contacts, Photos, Files, Maps, YouTube, Google Play, Keep, and Google Messages. Existing no-go controls still apply.
</decisions>

<code_context>
Reuse the bridge envelopes, RefTable, LiveTree, SafetySupervisor, ConfirmationGate, SessionRecorder, and phone tool registration. Keep extension callers on their current schemas.
</code_context>
