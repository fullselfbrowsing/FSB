---
phase: 74-compiler-parity-and-two-read-pilot
plan: 01
status: complete
requirements-completed: [PILOT-01, PILOT-02]
---

# Offline compilation and parity

The compiler was run twice across 1,308 registered reads. Both outputs matched and contained 375 schema-valid candidates. The compiler reports unsupported request shapes rather than activating them.

The two checked-in pilot definitions regenerate from their source handlers. CI verifies outgoing request, auth and result parity. Jira fixtures cover the default page size, the request for page two using the first response's cursor, and terminal and malformed cursor shapes. Wikipedia fixtures preserve escaped input and the complete parsed result.
